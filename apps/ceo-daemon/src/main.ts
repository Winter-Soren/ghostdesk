// ceo-daemon entry point: load config (fails at boot naming every bad variable), open the sealed state db, then serve
// the x402 gateway, the control API and the WsEvent stream on CEO_DAEMON_PORT.
// Run from the repo root: pnpm --filter @ghostdesk/ceo-daemon start (needs .env, see README).
import { createHieroPort, createMirrorClient, createX402GatewayRouter, createX402SystemTwo, ensureLedgerTopic, type LedgerContext } from "@ghostdesk/hedera-economy";
import { loadQuantumCore } from "@ghostdesk/quantum-core";
import { createQpuSigner } from "@ghostdesk/quantum-core/qpu-signer";
import { basisProjector, DAEMON, deployments, requireContract } from "@ghostdesk/shared";
import { createViemEnsPort, requireFleet } from "@ghostdesk/ens-fleet";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { createPublicClient, createWalletClient, http } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { WsBus } from "./bus";
import { loadDaemonConfig } from "./config";
import { MarketDesk } from "./market";
import { ceoEvmFetch, PAID_CALL_TIMEOUT_MS } from "./payer";
import { stateDbKey } from "./sealed";
import { pollRebates } from "./clearing";
import { createViemEvmPort } from "./evm";
import { relay } from "./relayer";
import { createDaemonServer } from "./server";
import { Store } from "./store";

const config = loadDaemonConfig(process.env);
const store = new Store(config.dbPath, stateDbKey(config.ceoEvmKey));
const nowSec = () => Math.floor(Date.now() / 1000);
const bus = new WsBus();
const market = new MarketDesk();

const core = await loadQuantumCore();
const qpu = createQpuSigner(core, { ceoPrivateKey: config.ceoEvmKey, chainId: deployments.evm.chainId, verifyingContract: requireContract("EntropyRebateHook") });
const mirror = createMirrorClient(config.hedera.mirrorNodeUrl);
const hedera = createHieroPort(config.hedera, mirror);
const topicId = await ensureLedgerTopic(hedera, store, config.hedera.hcsTopicId);
const ledger: LedgerContext = { port: hedera, journal: store, topicId, clockSec: nowSec };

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
const relayDeps = { evm, ens, store, ledger, bus, parent: config.ens.parent, nowSec };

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
  entropyCollapse: async (req) => {
    const m = market.state();
    const report = await core.ludersCollapse((await core.marketEntropy(m)).rho, basisProjector(req.basis));
    return { report, attestation: await qpu.attest(report, { swapSizeNorm: 0, poolImbalance: m.poolImbalances[0] }, nowSec()) };
  },
  sponsorGas: async (req) => ({ evmTx: (await relay(relayDeps, req)).tx }),
  signalSeller: async () => null,
  querySignal: notWired("signal selling"),
  penalizeSeller: notWired("signal selling"),
  systemTwo: config.llm ? createX402SystemTwo({ ...config.llm, fetch: ceoEvmFetch(config.ceoEvm), timeoutMs: PAID_CALL_TIMEOUT_MS }) : null,
  ecoMode: () => true,
  pocp: { challenge: () => { throw new Error("ceo-daemon: pocp is not wired in this build"); }, grade: notWired("pocp"), nowMs: Date.now, recordResult: notWired("pocp") },
  reportError: (e) => console.error(JSON.stringify({ level: "error", at: "gateway", message: e.message })),
});

// shortcut: the clearing desk polls on its own timer; the epoch loop (M4.11) takes it over.
// One poll at a time: two overlapping polls could both pay a rebate before either marks it cleared.
let clearingBusy = false;
const clearing = setInterval(() => {
  if (clearingBusy) return;
  clearingBusy = true;
  pollRebates({ evm, store, ledger })
    .catch((e: Error) => console.error(JSON.stringify({ level: "error", at: "clearing", message: e.message })))
    .finally(() => (clearingBusy = false));
}, DAEMON.EPOCH_MS);

const server = createDaemonServer({ bus, routers: [gateway], health: () => ({ topicId, network: config.hedera.network }), corsOrigin: "*" });
server.listen(config.port, () => console.log(JSON.stringify({ level: "info", msg: "ceo-daemon up", port: config.port, topicId })));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => (clearInterval(clearing), server.close(() => (store.close(), process.exit(0)))));
}
