import type { AddressInfo } from "node:net";
import { HcsLedgerMessage, WOTS, X402_PRICE_USDC6, X402_ROUTES } from "@ghostdesk/shared";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { FacilitatorClient } from "@x402/core/server";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { FakeHedera } from "./fake";
import { createX402GatewayRouter, type GatewayDeps } from "./gateway";

const CEO = "0.0.1001";
const USDC = "0.0.429274";
const PAYER = "0.0.7007";
const FEE_PAYER = "0.0.10571514";
const HASH = `0x${"ab".repeat(32)}`;
const ADDR = `0x${"cd".repeat(20)}`;

/** Facilitator stand-in: settles unless `settleFails`, and counts what it was asked to do. */
class FakeFacilitator implements FacilitatorClient {
  settles = 0;
  verifies = 0;
  settleFails = false;
  async getSupported() {
    return { kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet" as const, extra: { feePayer: FEE_PAYER } }], extensions: [], signers: {} };
  }
  async verify() {
    this.verifies++;
    return { isValid: true, payer: PAYER };
  }
  async settle() {
    this.settles++;
    if (this.settleFails) return { success: false, errorReason: "insufficient_funds", transaction: "", network: "hedera:testnet" as const };
    return { success: true, payer: PAYER, transaction: `${PAYER}@1765000000.00000000${this.settles}`, network: "hedera:testnet" as const };
  }
}

const relay = {
  intent: { agentId: 7, leafIndex: 5, target: ADDR, spendAmount: "500000", minProfit: "1", deadline: 1_765_000_600, data: "0x", intentHash: HASH },
  policy: { maxSpendUsdc: "500000", allowedTarget: ADDR, expiry: 1_765_003_600 },
  signature: `0x${"ef".repeat(WOTS.SIG_BYTES)}`,
  proof: Array.from({ length: WOTS.TREE_HEIGHT }, () => HASH),
};

let close: (() => void) | undefined;
afterEach(() => close?.());

async function setup(overrides: Partial<GatewayDeps> = {}) {
  const h = new FakeHedera(0n);
  const { topicId } = await h.createTopic("ledger");
  const facilitator = new FakeFacilitator();
  const calls: string[] = [];
  const errors: Error[] = [];
  const router = await createX402GatewayRouter({
    network: "testnet", payTo: CEO, usdcTokenId: USDC, facilitator,
    ledger: { port: h, topicId, clockSec: () => 1_765_000_000 },
    heartbeat: async (req) => { calls.push("heartbeat"); return { agentId: req.agentId, leaseUntil: 1_765_000_060 }; },
    sponsorGas: async () => { calls.push("sponsorGas"); return { evmTx: HASH as `0x${string}` }; },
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
  return { facilitator, calls, errors, post, pay, ledger };
}

describe("x402 gateway", () => {
  it("quotes 402 with the route's USDC price, paid to the CEO, and does no work unpaid", async () => {
    const { post, calls } = await setup();
    const res = await post(X402_ROUTES.HEARTBEAT, { agentId: 7 });
    expect(res.status).toBe(402);
    const quote = decodePaymentRequiredHeader(res.headers.get("payment-required") ?? "");
    expect(quote.accepts).toHaveLength(1);
    expect(quote.accepts[0]).toMatchObject({
      scheme: "exact", network: "hedera:testnet", payTo: CEO, asset: USDC,
      amount: X402_PRICE_USDC6.HEARTBEAT.toString(), extra: { feePayer: FEE_PAYER, paymentFlow: "upfront" },
    });
    expect(calls).toEqual([]);
  });

  it("settles before the handler, then runs it once and logs X402_PAYMENT", async () => {
    const { pay, facilitator, calls, ledger } = await setup();
    const res = await pay(X402_ROUTES.HEARTBEAT, { agentId: 7 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ agentId: 7, leaseUntil: 1_765_000_060 });
    expect(facilitator.settles).toBe(1);
    expect(calls).toEqual(["heartbeat"]);
    const receipt = decodePaymentResponseHeader(res.headers.get("payment-response") ?? "");
    expect(receipt).toMatchObject({ success: true, transaction: `${PAYER}@1765000000.000000001` });
    expect(ledger()).toEqual([{
      v: 1, ts: 1_765_000_000, agentId: 7, type: "X402_PAYMENT", route: X402_ROUTES.HEARTBEAT,
      amountUsdc: X402_PRICE_USDC6.HEARTBEAT.toString(), payTo: CEO, hederaTx: receipt.transaction,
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
    expect(ledger()).toHaveLength(1);
  });

  it("still serves a paid call when the ledger write fails, and reports it", async () => {
    const h = new FakeHedera(0n);
    const { pay, errors, calls } = await setup({ ledger: { port: h, topicId: "0.0.404", clockSec: () => 1 } });
    const res = await pay(X402_ROUTES.HEARTBEAT, { agentId: 7 });
    expect(res.status).toBe(200);
    expect(calls).toEqual(["heartbeat"]);
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(/ledger write/)]);
  });
});
