import type { AddressInfo } from "node:net";
import { basisProjector, EntropyAttestation, HcsLedgerMessage, LudersReport, MockQuantumCore, WOTS, X402_PRICE_USDC6, X402_ROUTES } from "@ghostdesk/shared";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { FacilitatorClient } from "@x402/core/server";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { FakeHedera } from "./fake";
import { createX402GatewayRouter, type GatewayDeps, type SignalSeller } from "./gateway";
import { MemoryJournal } from "./journal";

const USDC = "0.0.429274";
const FEE_PAYER = "0.0.10571514";
const CEO_AGENT = 0;
const HASH = `0x${"ab".repeat(32)}`;
const ADDR = `0x${"cd".repeat(20)}`;
const signalPath = (label: string) => X402_ROUTES.SIGNAL.replace(":label", label);

/** Facilitator stand-in: settles unless `settleFails`, and counts what it was asked to do. */
class FakeFacilitator implements FacilitatorClient {
  settles = 0;
  verifies = 0;
  settleFails = false;
  constructor(readonly payer: string) {}
  async getSupported() {
    return { kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet" as const, extra: { feePayer: FEE_PAYER } }], extensions: [], signers: {} };
  }
  async verify() {
    this.verifies++;
    return { isValid: true, payer: this.payer };
  }
  async settle() {
    this.settles++;
    if (this.settleFails) return { success: false, errorReason: "insufficient_funds", transaction: "", network: "hedera:testnet" as const };
    return { success: true, payer: this.payer, transaction: `${this.payer}@1765000000.00000000${this.settles}`, network: "hedera:testnet" as const };
  }
}

const relay = {
  intent: { agentId: 7, leafIndex: 5, target: ADDR, spendAmount: "500000", minProfit: "1", deadline: 1_765_000_600, data: "0x", intentHash: HASH },
  policy: { maxSpendUsdc: "500000", allowedTarget: ADDR, expiry: 1_765_003_600 },
  signature: `0x${"ef".repeat(WOTS.SIG_BYTES)}`,
  proof: Array.from({ length: WOTS.TREE_HEIGHT }, () => HASH),
};
const attestation = EntropyAttestation.parse({
  entropyWad: "693147180559945309", relativeEntWad: "0", toxicityScore: 12, mpsCommitmentHash: HASH,
  timestamp: 1_765_000_000, signer: ADDR, signature: `0x${"12".repeat(65)}`,
});

/** A fresh Lüders report, and the stale one a repeat of the same measurement gives. */
async function ludersReports() {
  const q = new MockQuantumCore();
  const p = basisProjector(1);
  const fresh = LudersReport.parse(await q.ludersCollapse((await q.entropy(basisProjector(0), 1)).rho, p));
  const stale = LudersReport.parse(await q.ludersCollapse(fresh.rho, p));
  expect([fresh.isStaleSlaViolation, stale.isStaleSlaViolation]).toEqual([false, true]);
  return { fresh, stale };
}

let close: (() => void) | undefined;
afterEach(() => close?.());

async function setup(overrides: Partial<GatewayDeps> = {}, reports?: { signal?: LudersReport; collapse?: LudersReport }) {
  const h = new FakeHedera(1_000_000n);
  const payer = (await h.createAccount(h.generateWorkerKey().publicKeyDer)).accountId;
  const { topicId } = await h.createTopic("ledger");
  const facilitator = new FakeFacilitator(payer);
  const { fresh } = await ludersReports();
  const calls: string[] = [];
  const errors: Error[] = [];
  const penalized: number[] = [];
  const sellers = new Map<string, SignalSeller>([["seller-g0", { agentId: 9, priceUsdc6: X402_PRICE_USDC6.SIGNAL_MIN }]]);
  const router = await createX402GatewayRouter({
    network: "testnet", usdcTokenId: USDC, facilitator, ceoAgentId: CEO_AGENT,
    ledger: { port: h, journal: new MemoryJournal(), topicId, clockSec: () => 1_765_000_000, options: { sleep: async () => {} } },
    heartbeat: async (req) => { calls.push("heartbeat"); return { agentId: req.agentId, leaseUntil: 1_765_000_060 }; },
    sponsorGas: async () => { calls.push("sponsorGas"); return { evmTx: HASH as `0x${string}` }; },
    entropyCollapse: async () => { calls.push("entropyCollapse"); return { report: reports?.collapse ?? fresh, attestation }; },
    signalSeller: async (label) => sellers.get(label) ?? null,
    querySignal: async (s) => { calls.push(`querySignal:${s.agentId}`); return reports?.signal ?? fresh; },
    penalizeSeller: async (agentId) => { penalized.push(agentId); },
    reportError: (e) => errors.push(e),
    ...overrides,
  });
  const app = express().use(router);
  const server = app.listen(0);
  close = () => server.close();
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, payment?: string) => fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(payment ? { "payment-signature": payment } : {}) },
    body: JSON.stringify(body),
  });
  /** Pays exactly what the gateway quoted for `path`. */
  const pay = async (path: string, body: unknown) => {
    const quote = decodePaymentRequiredHeader((await post(path, body)).headers.get("payment-required") ?? "");
    const accepted = quote.accepts[0];
    if (!accepted) throw new Error("no quote");
    return post(path, body, encodePaymentSignatureHeader({ x402Version: 2, accepted, payload: { transaction: "signed-transfer" } }));
  };
  const ledger = () => (h.topics.get(topicId) ?? []).map((m) => HcsLedgerMessage.parse(JSON.parse(new TextDecoder().decode(m))));
  return { h, payer, facilitator, calls, errors, penalized, sellers, post, pay, ledger };
}

describe("x402 gateway: payment", () => {
  it("quotes 402 with the route's USDC price, paid to the CEO, and does no work unpaid", async () => {
    const { h, post, calls } = await setup();
    const res = await post(X402_ROUTES.HEARTBEAT, { agentId: 7 });
    expect(res.status).toBe(402);
    const quote = decodePaymentRequiredHeader(res.headers.get("payment-required") ?? "");
    expect(quote.accepts).toHaveLength(1);
    expect(quote.accepts[0]).toMatchObject({
      scheme: "exact", network: "hedera:testnet", payTo: h.ceoAccountId, asset: USDC,
      amount: X402_PRICE_USDC6.HEARTBEAT.toString(), extra: { feePayer: FEE_PAYER, paymentFlow: "upfront" },
    });
    expect(calls).toEqual([]);
  });

  it("settles before the handler, then runs it once and logs X402_PAYMENT", async () => {
    const { h, pay, facilitator, calls, ledger } = await setup();
    const res = await pay(X402_ROUTES.HEARTBEAT, { agentId: 7 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ agentId: 7, leaseUntil: 1_765_000_060 });
    expect(facilitator.settles).toBe(1);
    expect(calls).toEqual(["heartbeat"]);
    const receipt = decodePaymentResponseHeader(res.headers.get("payment-response") ?? "");
    expect(receipt).toMatchObject({ success: true, transaction: `${facilitator.payer}@1765000000.000000001` });
    expect(ledger()).toEqual([{
      v: 1, ts: 1_765_000_000, agentId: 7, type: "X402_PAYMENT", route: X402_ROUTES.HEARTBEAT,
      amountUsdc: X402_PRICE_USDC6.HEARTBEAT.toString(), payTo: h.ceoAccountId, hederaTx: receipt.transaction,
    }]);
  });

  it("does no work when settlement fails", async () => {
    const { pay, facilitator, calls, ledger } = await setup();
    facilitator.settleFails = true;
    const res = await pay(X402_ROUTES.GAS_SPONSOR, relay);
    expect(res.status).toBe(402);
    expect(facilitator.settles).toBe(1);
    expect(calls).toEqual([]);
    expect(ledger()).toEqual([]);
  });

  it("sponsors gas for a paid relay and logs it under the intent's agent", async () => {
    const { pay, calls, ledger } = await setup();
    const res = await pay(X402_ROUTES.GAS_SPONSOR, relay);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ evmTx: HASH });
    expect(calls).toEqual(["sponsorGas"]);
    expect(ledger()[0]).toMatchObject({ agentId: 7, route: X402_ROUTES.GAS_SPONSOR, amountUsdc: X402_PRICE_USDC6.GAS_SPONSOR.toString() });
  });

  it("refuses a malformed body before quoting or charging", async () => {
    const { post, facilitator } = await setup();
    const res = await post(X402_ROUTES.GAS_SPONSOR, { ...relay, proof: relay.proof.slice(1) });
    expect(res.status).toBe(400);
    expect(res.headers.get("payment-required")).toBeNull();
    expect(facilitator.settles + facilitator.verifies).toBe(0);
  });

  it("reports a handler that fails after settlement and returns the receipt", async () => {
    const { pay, errors, ledger } = await setup({ heartbeat: async () => { throw new Error("lease store down"); } });
    const res = await pay(X402_ROUTES.HEARTBEAT, { agentId: 7 });
    expect(res.status).toBe(500);
    expect(res.headers.get("payment-response")).not.toBeNull();
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(/heartbeat failed after settling .*lease store down/)]);
    expect(ledger()).toEqual([]);
  });

  it("still serves a paid call when the ledger write fails, and reports it", async () => {
    const h = new FakeHedera(0n);
    const { pay, errors, calls } = await setup({ ledger: { port: h, journal: new MemoryJournal(), topicId: "0.0.404", clockSec: () => 1 } });
    const res = await pay(X402_ROUTES.HEARTBEAT, { agentId: 7 });
    expect(res.status).toBe(200);
    expect(calls).toEqual(["heartbeat"]);
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(/ledger write/)]);
  });
});

describe("x402 gateway: Lüders routes (decision 013)", () => {
  it("sells an attested entropy collapse without a refund when the query revealed something", async () => {
    const { h, pay, calls, ledger } = await setup();
    const before = await h.usdcBalance(h.ceoAccountId);
    const res = await pay(X402_ROUTES.ENTROPY_COLLAPSE, { agentId: 7, basis: 1 });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.attestation.mpsCommitmentHash).toBe(HASH);
    expect(body.report.isStaleSlaViolation).toBe(false);
    expect(body.refund).toBeUndefined();
    expect(calls).toEqual(["entropyCollapse"]);
    expect(ledger().map((m) => m.type)).toEqual(["X402_PAYMENT"]);
    expect(await h.usdcBalance(h.ceoAccountId)).toBe(before);
  });

  it("refunds a stale entropy collapse in full from the CEO and logs LUDERS_REFUND under the CEO, without a penalty", async () => {
    const { stale } = await ludersReports();
    const { h, payer, pay, penalized, ledger } = await setup({}, { collapse: stale });
    const res = await pay(X402_ROUTES.ENTROPY_COLLAPSE, { agentId: 7, basis: 1 });
    expect(res.status).toBe(200);
    const { refund } = await res.json();
    expect(refund).toMatchObject({ amountUsdc6: X402_PRICE_USDC6.ENTROPY_COLLAPSE.toString() });
    expect(await h.usdcBalance(payer)).toBe(X402_PRICE_USDC6.ENTROPY_COLLAPSE);
    expect(penalized).toEqual([]);
    expect(ledger().at(-1)).toEqual({
      v: 1, ts: 1_765_000_000, agentId: CEO_AGENT, type: "LUDERS_REFUND", route: X402_ROUTES.ENTROPY_COLLAPSE,
      payer, refundedUsdc: X402_PRICE_USDC6.ENTROPY_COLLAPSE.toString(), deltaS: stale.deltaS, hederaTx: refund.hederaTx,
    });
  });

  it("prices a signal at its seller's ask and 404s an unknown or malformed label before quoting", async () => {
    const { post, facilitator } = await setup();
    const quote = decodePaymentRequiredHeader((await post(signalPath("seller-g0"), { basis: 2 })).headers.get("payment-required") ?? "");
    expect(quote.accepts[0]?.amount).toBe(X402_PRICE_USDC6.SIGNAL_MIN.toString());
    expect((await post(signalPath("nobody"), { basis: 2 })).status).toBe(404);
    expect((await post(signalPath("Not_A_Label"), { basis: 2 })).status).toBe(404);
    expect(facilitator.settles + facilitator.verifies).toBe(0);
  });

  it("refunds a stale signal and penalizes its seller", async () => {
    const { stale } = await ludersReports();
    const { payer, h, pay, calls, penalized, ledger } = await setup({}, { signal: stale });
    const res = await pay(signalPath("seller-g0"), { basis: 2 });
    expect(res.status).toBe(200);
    expect((await res.json()).refund).not.toBeNull();
    expect(calls).toEqual(["querySignal:9"]);
    expect(penalized).toEqual([9]);
    expect(await h.usdcBalance(payer)).toBe(X402_PRICE_USDC6.SIGNAL_MIN);
    expect(ledger().map((m) => [m.type, m.agentId])).toEqual([["X402_PAYMENT", 9], ["LUDERS_REFUND", 9]]);
  });

  it("refuses to quote a seller asking outside the signal price band", async () => {
    const { post, sellers } = await setup();
    sellers.set("greedy", { agentId: 10, priceUsdc6: X402_PRICE_USDC6.SIGNAL_MAX + 1n });
    expect((await post(signalPath("greedy"), { basis: 0 })).status).toBe(500);
  });

  it("reports a refund it cannot make, and answers refund: null", async () => {
    const { stale } = await ludersReports();
    const { h, pay, errors } = await setup({}, { signal: stale });
    h.accounts.get(h.ceoAccountId)!.usdc6 = 0n; // the CEO cannot cover the refund
    const res = await pay(signalPath("seller-g0"), { basis: 2 });
    expect(res.status).toBe(200);
    expect((await res.json()).refund).toBeNull();
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(/refund of/)]);
  });
});
