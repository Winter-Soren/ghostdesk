// ceo-daemon entry point: load config (fails at boot naming every bad variable), open the sealed state db, then serve
// the x402 gateway, the control API and the WsEvent stream on CEO_DAEMON_PORT.
// Run from the repo root: pnpm --filter @ghostdesk/ceo-daemon start (needs .env, see README).
import { createHieroPort, createMirrorClient, createSystemTwo, createX402GatewayRouter, ensureLedgerTopic, type LedgerContext } from "@ghostdesk/hedera-economy";
import { budgetMode, gradePocp, pocpChallenge, seededRng } from "@ghostdesk/metabolic-core";
import { loadQuantumCore } from "@ghostdesk/quantum-core";
import { createQpuSigner } from "@ghostdesk/quantum-core/qpu-signer";
import { BUDGET, DAEMON, deployments, requireContract, X402_PRICE_USDC6 } from "@ghostdesk/shared";
import { createEnsFirewall, createViemEnsPort, requireFleet } from "@ghostdesk/ens-fleet";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { createPublicClient, createWalletClient, http } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { WsBus } from "./bus";
import { loadDaemonConfig } from "./config";
import { MarketDesk } from "./market";
import { ceoEvmFetch, PAID_CALL_TIMEOUT_MS, workerPayer, type PayGateway } from "./payer";
import { stateDbKey } from "./sealed";
import { pollRebates } from "./clearing";
import { attestedCollapse } from "./collapse";
import { createControlRouter } from "./control";
import { createDesk } from "./desk";
import { pocpKey, runEpoch } from "./epoch";
import { createViemEvmPort } from "./evm";
import { relay } from "./relayer";
import { createDaemonServer } from "./server";
import { Store } from "./store";

const config = loadDaemonConfig(process.env);
const catalog = new Store(config.dbPath, stateDbKey(config.ceoEvmKey));
const canReinitialize = config.dbPath !== ":memory:" && config.hedera.network === "testnet" && config.ens.profile === "sepolia";
const LLM_SPEND_KEY = "budget/llmUsdc6";
type NewFirm = ReturnType<Store["newFirm"]>;

const nowSec = () => Math.floor(Date.now() / 1000);
const core = await loadQuantumCore();
const qpu = createQpuSigner(core, { ceoPrivateKey: config.ceoEvmKey, chainId: deployments.evm.chainId, verifyingContract: requireContract("EntropyRebateHook") });
const mirror = createMirrorClient(config.hedera.mirrorNodeUrl);
const hedera = createHieroPort(config.hedera, mirror);
const evm = createViemEvmPort(config.evm.rpcUrl, config.ceoEvm).port;
const ensChain = config.ens.profile === "sepolia" ? sepolia : mainnet;
const ensTransport = http(config.ens.rpcUrl);
const ens = createViemEnsPort({
  publicClient: createPublicClient({ chain: ensChain, transport: ensTransport }),
  walletClient: createWalletClient({ account: config.ceoEvm, chain: ensChain, transport: ensTransport }),
  ethRegistry: config.ens.deployment.external.ETHRegistry,
  parentLabel: config.ens.parentLabel,
  ...requireFleet(config.ens),
});

let exiting = false;
let stopFirm: (() => void) | undefined;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    exiting = true;
    stopFirm?.();
  });
}

let active = catalog;
try {
  active = canReinitialize ? await catalog.activeFirm() : catalog;
  while (!exiting) {
    const next = await serveFirm(active);
    if (!next) break;
    try {
      // A demo restart cannot replenish the funded provider's budget.
      await next.store.put(LLM_SPEND_KEY, (await active.get(LLM_SPEND_KEY)) ?? "0");
      await catalog.activateFirm(next.id);
    } catch (error) {
      next.store.close();
      throw error;
    }
    if (active !== catalog) active.close();
    active = next.store;
  }
} finally {
  if (active !== catalog) active.close();
  catalog.close();
}
if (exiting) process.exit(0);

async function serveFirm(store: Store): Promise<NewFirm | undefined> {
  const bus = new WsBus();
  const market = new MarketDesk();
  const topicId = await ensureLedgerTopic(hedera, store, store === catalog ? config.hedera.hcsTopicId : null);
  const ledger: LedgerContext = { port: hedera, journal: store, topicId, clockSec: nowSec };
  const relayDeps = { evm, ens, store, ledger, bus, parent: config.ens.parent, nowSec };
  const rng = seededRng(Date.now() >>> 0);
  const logError = (at: string, agentId: number | null, e: Error) => console.error(JSON.stringify({ level: "error", at, agentId, message: e.message }));

  // The breaker's real spend (decision 015 §6): each System-2 call sold, at its x402 price. Base Sepolia gas is free.
  const llmSpendUsd = async () => Number((await store.get(LLM_SPEND_KEY)) ?? "0") / 1e6;
  let ecoDemo = budgetMode(0, await llmSpendUsd()) === "ECO_DEMO";
  // An x402 upstream is paid from the CEO EVM wallet; a keyed provider bills its LLM_KEY_* over plain fetch.
  const upstream = config.llm && createSystemTwo(config.llm, config.llm.provider === "x402" ? ceoEvmFetch(config.ceoEvm) : fetch, PAID_CALL_TIMEOUT_MS);
  const systemTwo: typeof upstream = upstream && (async (tier, input) => {
    const decision = await upstream(tier, input);
    const spent = BigInt((await store.get(LLM_SPEND_KEY)) ?? "0") + (tier === "FRONTIER" ? X402_PRICE_USDC6.LLM_FRONTIER : X402_PRICE_USDC6.LLM_FAST);
    await store.put(LLM_SPEND_KEY, spent.toString());
    ecoDemo = budgetMode(0, Number(spent) / 1e6) === "ECO_DEMO";
    return decision;
  });

  const notWired = (what: string) => async (): Promise<never> => {
    throw new Error(`ceo-daemon: ${what} is not wired in this build`);
  };
  const gateway = await createX402GatewayRouter({
    network: config.hedera.network,
    usdcTokenId: config.hedera.usdcTokenId,
    facilitator: new HTTPFacilitatorClient({ url: config.hedera.facilitatorUrl }),
    ledger,
    ceoAgentId: 0,
    heartbeat: async ({ agentId }) => {
      const leaseUntil = nowSec() + DAEMON.HEARTBEAT_LEASE_SEC;
      await store.put(`lease/${agentId}`, String(leaseUntil));
      return { agentId, leaseUntil };
    },
    entropyCollapse: (req) => attestedCollapse(core, qpu, market.state(), req.basis, nowSec()),
    sponsorGas: async (req) => ({ evmTx: (await relay(relayDeps, req)).tx }),
    signalSeller: async () => null,
    querySignal: notWired("signal selling"),
    penalizeSeller: notWired("signal selling"),
    systemTwo,
    ecoMode: () => ecoDemo,
    pocp: {
      challenge: () => pocpChallenge(rng, Date.now()),
      grade: (c, answer, receivedAtMs) => gradePocp(c, answer, receivedAtMs, core),
      nowMs: Date.now,
      recordResult: async (agentId, tier, passed) => {
        if (passed) await store.put(pocpKey(agentId, tier), "1");
      },
    },
    reportError: (e) => logError("gateway", null, e),
  });

  const payers = new Map<number, PayGateway>();
  const gatewayUrl = `http://127.0.0.1:${config.port}`;
  const desk = createDesk({
    quantum: core,
    store,
    evm,
    ens: createEnsFirewall(ens, config.ens.parent, Date.now),
    ledger,
    route: deployments.evm.pools,
    async payer(agentId) {
      const known = payers.get(agentId);
      if (known) return known;
      const worker = await store.workerAccounts().get(agentId);
      if (!worker) throw new Error(`ceo-daemon: agent ${agentId} has no Hedera account`);
      const pay = workerPayer(gatewayUrl, config.hedera.network, worker);
      payers.set(agentId, pay);
      return pay;
    },
    nowSec,
  });

  const spawnDeps = {
    quantum: core, evm, ens, ledger, store, bus, ceo: config.ceoEvm.address, parent: config.ens.parent, publicUrl: config.publicUrl, nowSec,
    hasRoom: () => store.liveAgents().length < BUDGET.MAX_CONCURRENT_WORKERS,
  };
  let drain: (next?: NewFirm) => void;
  const control = createControlRouter({
    spawn: spawnDeps, relay: relayDeps, market, desk, route: deployments.evm.pools,
    card: { url: config.publicUrl, hederaNetwork: config.hedera.network, hcsTopicId: topicId },
    nowMs: Date.now,
    ...(canReinitialize && {
      async prepareReset() {
        const next = catalog.newFirm();
        try {
          await ensureLedgerTopic(hedera, next.store, null);
          return () => drain(next);
        } catch (error) {
          next.store.close();
          throw error;
        }
      },
    }),
  });

  // One epoch at a time: overlapping epochs could pay a rebate or guillotine an agent twice before either records it.
  let epochInFlight: Promise<void> | undefined;
  const epochs = setInterval(() => {
    if (epochInFlight) return;
    epochInFlight = runEpoch({
      ...spawnDeps,
      market,
      tickWorker: desk.tickWorker,
      spendUsd: async () => ({ gasUsd: 0, llmUsd: await llmSpendUsd() }),
      rng,
      epochMs: DAEMON.EPOCH_MS,
      reportError: (step, agentId, e) => logError(`epoch/${step}`, agentId, e),
    })
      .catch((e: Error) => logError("epoch", null, e))
      .then(async () => { await pollRebates({ evm, store, ledger, isolatedRun: store !== catalog }); })
      .catch((e: Error) => logError("clearing", null, e))
      .finally(() => { epochInFlight = undefined; });
  }, DAEMON.EPOCH_MS);

  const server = createDaemonServer({ bus, routers: [gateway, control], health: () => ({ topicId, network: config.hedera.network, canReinitialize }), corsOrigin: "*" });
  return new Promise<NewFirm | undefined>((resolve, reject) => {
    let draining = false;
    drain = (next) => {
      if (draining) {
        next?.store.close();
        return;
      }
      draining = true;
      clearInterval(epochs);
      server.closeEventStream();
      const closed = new Promise<void>((done, fail) => server.close((error) => error ? fail(error) : done()));
      void Promise.all([closed, epochInFlight]).then(() => resolve(next), (error: unknown) => {
        next?.store.close();
        reject(error);
      });
    };
    stopFirm = () => drain();
    server.once("error", (error) => {
      clearInterval(epochs);
      reject(error);
    });
    server.listen(config.port, () => {
      console.log(JSON.stringify({ level: "info", msg: "ceo-daemon up", port: config.port, topicId, llm: config.llm ? { provider: config.llm.provider, models: config.llm.models } : "off" }));
      if (exiting) drain();
    });
  });
}
