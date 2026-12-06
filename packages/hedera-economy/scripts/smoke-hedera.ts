// M3.18 live smoke: one real $0.005 x402 call on the Hedera network HEDERA_NETWORK names, and its HCS receipt.
// A fresh worker account (seeded by the CEO with exactly the price) pays /entropy-collapse through Blocky402. The
// gateway settles first, the real wasm core collapses a calm market state and the qpuSigner attests the market, and the
// payment is logged as X402_PAYMENT on the ledger topic, then read back from the mirror node.
// Run from the repo root: pnpm --filter @ghostdesk/hedera-economy smoke:hedera (needs .env and hedera:setup, see README).
import type { AddressInfo } from "node:net";
import { basisProjector, deployments, requireContract, X402_PRICE_USDC6, X402_ROUTES, type MarketState } from "@ghostdesk/shared";
import { loadQuantumCore } from "@ghostdesk/quantum-core";
import { createQpuSigner } from "@ghostdesk/quantum-core/qpu-signer";
import { x402Client } from "@x402/core/client";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import express from "express";
import {
  createHieroPort,
  createMirrorClient,
  createX402GatewayRouter,
  ensureLedgerTopic,
  guillotineSweep,
  loadHederaConfig,
  MemoryJournal,
  MemoryWorkerAccountStore,
  parsePrivateKey,
  provisionWorkerAccount,
  readLedger,
  type LedgerContext,
} from "../src/index";

/** Not an ERC-8004 agent: an id far above any the fleet mints, so the smoke's ledger rows are easy to tell apart. */
const SMOKE_AGENT_ID = 900_001;
const PRICE_USDC6 = X402_PRICE_USDC6.ENTROPY_COLLAPSE;
const MIRROR_POLL_MS = 3_000;
const MIRROR_POLLS = 20;
/** A calm, diverse market (the entropy vector's first regime). */
const CALM_MARKET: MarketState = {
  poolImbalances: [0.05, 0.05, 0.05, 0.05],
  orderFlowCorr: [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i < j ? 0.1 : 0))) as MarketState["orderFlowCorr"],
  orderFlowPhase: [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i < j ? 0.4 : 0))) as MarketState["orderFlowPhase"],
  liquidityTempB: 1,
};

const ceoEvmKey = process.env.CEO_EVM_PRIVATE_KEY;
if (!ceoEvmKey) throw new Error("smoke: missing CEO_EVM_PRIVATE_KEY (see .env.example)");
const config = loadHederaConfig(process.env);
const mirror = createMirrorClient(config.mirrorNodeUrl);
const port = createHieroPort(config, mirror);
const journal = new MemoryJournal();
const nowSec = () => Math.floor(Date.now() / 1000);
const hashscan = (kind: "transaction" | "topic" | "account", id: string) => `https://hashscan.io/${config.network}/${kind}/${id}`;

const topicId = await ensureLedgerTopic(port, journal, config.hcsTopicId);
const ctx: LedgerContext = { port, journal, topicId, clockSec: nowSec };
const { lastSequence: before } = await readLedger(mirror, topicId, 0);
console.log(`ledger topic ${topicId}  ${hashscan("topic", topicId)}`);
if (!config.hcsTopicId) console.log(`new topic: record it as hedera.${config.network}.hcsTopicId in packages/shared/deployments.json`);

const core = await loadQuantumCore();
const qpuSigner = createQpuSigner(core, {
  ceoPrivateKey: ceoEvmKey as `0x${string}`,
  chainId: deployments.evm.chainId,
  verifyingContract: requireContract("EntropyRebateHook"),
});
const notInSmoke = async (): Promise<never> => { throw new Error("smoke: route not exercised"); };
const router = await createX402GatewayRouter({
  network: config.network,
  usdcTokenId: config.usdcTokenId,
  facilitator: new HTTPFacilitatorClient({ url: config.facilitatorUrl }),
  ledger: ctx,
  ceoAgentId: 0,
  entropyCollapse: async (req) => {
    const market = await core.marketEntropy(CALM_MARKET);
    const report = await core.ludersCollapse(market.rho, basisProjector(req.basis));
    // The market's S(ρ): the rank-1 post-collapse state is pure (S = 0) and would pin the hook at its max fee.
    const attestation = await qpuSigner.attest(market, { swapSizeNorm: 0.1, poolImbalance: CALM_MARKET.poolImbalances[0] }, nowSec());
    return { report, attestation };
  },
  heartbeat: notInSmoke, sponsorGas: notInSmoke, signalSeller: async () => null, querySignal: notInSmoke, penalizeSeller: notInSmoke,
  systemTwo: null, ecoMode: () => true,
  pocp: { challenge: () => { throw new Error("smoke: no pocp"); }, grade: notInSmoke, nowMs: Date.now, recordResult: notInSmoke },
  reportError: (e) => console.error(`smoke: ${e.message}`),
});
const server = express().use(router).listen(0);
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${X402_ROUTES.ENTROPY_COLLAPSE}`;

// shortcut: the worker's key lives only in memory; a crash between seeding and paying strands at most PRICE_USDC6.
const worker = await provisionWorkerAccount(port, new MemoryWorkerAccountStore(), journal, SMOKE_AGENT_ID, PRICE_USDC6);
if (!worker.accountId) throw new Error("smoke: worker account was not created");
console.log(`worker ${worker.accountId} seeded with ${PRICE_USDC6} usdc6  ${hashscan("account", worker.accountId)}`);
try {
  const payer = new x402Client().register(`hedera:${config.network}`, new ExactHederaScheme(createClientHederaSigner(worker.accountId, parsePrivateKey(worker.privateKey))));
  const res = await wrapFetchWithPayment(fetch, payer)(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ agentId: SMOKE_AGENT_ID, basis: 1 }),
  });
  const body = (await res.json()) as { attestation?: { signer: string }; report?: { deltaS: number } };
  if (res.status !== 200) throw new Error(`smoke: gateway answered ${res.status}: ${JSON.stringify(body)}`);
  console.log(`paid call ok: ΔS ${body.report?.deltaS}, attested by ${body.attestation?.signer}`);

  for (let i = 0; i < MIRROR_POLLS; i++) {
    const page = await readLedger(mirror, topicId, before);
    const receipt = page.entries.find((e) => e.message.type === "X402_PAYMENT" && e.message.agentId === SMOKE_AGENT_ID);
    if (receipt && receipt.message.type === "X402_PAYMENT") {
      console.log(`x402 payment  ${hashscan("transaction", receipt.message.hederaTx)}`);
      console.log(`HCS receipt #${receipt.sequenceNumber} at ${receipt.consensusTimestamp}  ${hashscan("topic", topicId)}`);
      break;
    }
    if (i === MIRROR_POLLS - 1) throw new Error("smoke: the X402_PAYMENT receipt never reached the mirror node");
    await new Promise((r) => setTimeout(r, MIRROR_POLL_MS));
  }
} finally {
  // Whatever happened, return the worker's USDC to the CEO.
  await guillotineSweep(ctx, { agentId: SMOKE_AGENT_ID, accountId: worker.accountId, privateKey: worker.privateKey }, "SMOKE_DONE");
  server.close();
}
