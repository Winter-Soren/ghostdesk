import { GHOST_GAS, HcsLedgerMessage } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { MemoryWorkerAccountStore, provisionWorkerAccount } from "./accounts";
import { FakeHedera } from "./fake";
import { gasCreditUsdc6, HederaGhostGas } from "./ghost-gas";
import { tinybarToUsd } from "./hiero";
import { MemoryJournal } from "./journal";

const setup = async () => {
  const h = new FakeHedera(10_000_000n);
  const journal = new MemoryJournal();
  const worker = await provisionWorkerAccount(h, new MemoryWorkerAccountStore(), journal, 5, 1_000_000n);
  const { topicId } = await h.createTopic("ledger");
  const gas = new HederaGhostGas(h, journal, topicId, () => 1_900_000_000, { sleep: async () => {} });
  const ledger = () => (h.topics.get(topicId) ?? []).map((m) => HcsLedgerMessage.parse(JSON.parse(new TextDecoder().decode(m))));
  return { h, worker, gas, ledger };
};

describe("gas credit", () => {
  it("rounds the fee up to whole usdc6 and clamps it to the Ghost Gas band", () => {
    expect(gasCreditUsdc6(null)).toBe(GHOST_GAS.CREDIT_FEE_MIN_USDC6);
    expect(gasCreditUsdc6(0)).toBe(GHOST_GAS.CREDIT_FEE_MIN_USDC6);
    expect(gasCreditUsdc6(0.0042001)).toBe(4_201n);
    expect(gasCreditUsdc6(1)).toBe(GHOST_GAS.CREDIT_FEE_MAX_USDC6);
    expect(() => gasCreditUsdc6(Number.NaN)).toThrow();
  });

  it("prices tinybars at the mirror node's exchange rate", () => {
    // 135829 cents per 30000 HBAR (the 2026-12-05 mainnet rate): 220865 tinybar ≈ $0.0001.
    expect(tinybarToUsd(220_865, { cent_equivalent: 135_829, hbar_equivalent: 30_000 })).toBeCloseTo(0.0001, 6);
  });
});

describe("Hedera Ghost Gas", () => {
  it("moves the worker's USDC, takes the gas credit in the same transaction, and logs GAS_CREDIT", async () => {
    const { h, worker, gas, ledger } = await setup();
    const ceoBefore = await h.usdcBalance(h.ceoAccountId);
    const r = await gas.send("x402:1", { worker, to: h.ceoAccountId, amountUsdc6: 5_000n, memo: "x402 entropy-collapse" });
    expect(r.gasCreditUsdc6).toBe(GHOST_GAS.CREDIT_FEE_MIN_USDC6); // first send: no fee seen yet
    expect(await h.usdcBalance(worker.accountId)).toBe(1_000_000n - 5_000n - r.gasCreditUsdc6);
    expect(await h.usdcBalance(h.ceoAccountId)).toBe(ceoBefore + 5_000n + r.gasCreditUsdc6);
    expect(h.txs.filter((t) => t.txId === r.txId)).toHaveLength(1);
    expect(ledger().at(-1)).toMatchObject({ type: "GAS_CREDIT", agentId: 5, chain: "HEDERA", feeUsdc: "1000", sponsoredTx: r.txId });
  });

  it("prices the next credit from the last real fee, and a retry charges the first price once", async () => {
    const { h, worker, gas } = await setup();
    h.feeUsd = 0.0042;
    await gas.send("a", { worker, to: h.ceoAccountId, amountUsdc6: 1n, memo: "" });
    h.feeUsd = 0.009;
    const second = await gas.send("b", { worker, to: h.ceoAccountId, amountUsdc6: 1n, memo: "" });
    expect(second.gasCreditUsdc6).toBe(4_200n);
    const before = await h.usdcBalance(worker.accountId);
    expect((await gas.send("b", { worker, to: h.ceoAccountId, amountUsdc6: 1n, memo: "" })).gasCreditUsdc6).toBe(4_200n);
    expect(await h.usdcBalance(worker.accountId)).toBe(before);
  });

  it("refuses when the worker cannot cover amount plus credit", async () => {
    const { worker, gas, h } = await setup();
    await expect(gas.send("big", { worker, to: h.ceoAccountId, amountUsdc6: 999_500n, memo: "" })).rejects.toThrow(/INSUFFICIENT/);
  });
});
