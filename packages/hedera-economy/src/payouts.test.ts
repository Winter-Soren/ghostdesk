import { HcsLedgerMessage } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { MemoryWorkerAccountStore, provisionWorkerAccount } from "./accounts";
import { FakeHedera } from "./fake";
import { MemoryJournal } from "./journal";
import { guillotineSweep, PAYOUT_CAP_USDC6, performancePayout, type LedgerContext } from "./payouts";

const EVM_TX = `0x${"ab".repeat(32)}` as const;
const setup = async () => {
  const h = new FakeHedera(10_000_000n);
  const journal = new MemoryJournal();
  const worker = await provisionWorkerAccount(h, new MemoryWorkerAccountStore(), journal, 9, 300_000n);
  const { topicId } = await h.createTopic("ledger");
  const ctx: LedgerContext = { port: h, journal, topicId, clockSec: () => 1_900_000_000, options: { sleep: async () => {} } };
  const ledger = () => (h.topics.get(topicId) ?? []).map((m) => HcsLedgerMessage.parse(JSON.parse(new TextDecoder().decode(m))));
  const transfers = () => h.txs.filter((t) => t.kind === "TRANSFER").length;
  return { h, worker, ctx, ledger, transfers };
};

describe("performance payout", () => {
  it("caps each payout at $0.05 and pays once per MevRebated log", async () => {
    const { h, worker, ctx, ledger, transfers } = await setup();
    expect(PAYOUT_CAP_USDC6).toBe(50_000n);
    const req = { agentId: 9, accountId: worker.accountId, requestedUsdc6: 1_000_000n, evmTx: EVM_TX, logIndex: 3 };
    const paid = await performancePayout(ctx, req);
    expect(paid?.amountUsdc6).toBe(PAYOUT_CAP_USDC6);
    const before = transfers();
    expect(await performancePayout(ctx, req)).toEqual(paid);
    expect(transfers()).toBe(before);
    expect(await h.usdcBalance(worker.accountId)).toBe(300_000n + PAYOUT_CAP_USDC6);
    expect(ledger().at(-1)).toMatchObject({ type: "PERFORMANCE_PAYOUT", amountUsdc: "50000", evmTx: EVM_TX, hederaTx: paid?.txId });
    // Another log index in the same tx is another payout; a small one is paid in full.
    expect((await performancePayout(ctx, { ...req, logIndex: 4, requestedUsdc6: 1_234n }))?.amountUsdc6).toBe(1_234n);
  });

  it("pays nothing for zero and refuses a negative amount", async () => {
    const { worker, ctx } = await setup();
    const req = { agentId: 9, accountId: worker.accountId, evmTx: EVM_TX, logIndex: 0 };
    expect(await performancePayout(ctx, { ...req, requestedUsdc6: 0n })).toBeNull();
    await expect(performancePayout(ctx, { ...req, requestedUsdc6: -1n })).rejects.toThrow(/negative/);
  });
});

describe("guillotine sweep", () => {
  it("returns every USDC base unit to the CEO once, and logs GUILLOTINE", async () => {
    const { h, worker, ctx, ledger, transfers } = await setup();
    const ceoBefore = await h.usdcBalance(h.ceoAccountId);
    const swept = await guillotineSweep(ctx, worker, "DRAWDOWN");
    expect(swept.sweptUsdc6).toBe(300_000n);
    expect(await h.usdcBalance(worker.accountId)).toBe(0n);
    expect(await h.usdcBalance(h.ceoAccountId)).toBe(ceoBefore + 300_000n);
    const before = transfers();
    expect(await guillotineSweep(ctx, worker, "DRAWDOWN")).toEqual(swept); // the retry remembers what it swept
    expect(transfers()).toBe(before);
    expect(ledger().at(-1)).toMatchObject({ type: "GUILLOTINE", reason: "DRAWDOWN", sweptUsdc: "300000", hederaTx: swept.txId });
  });

  it("survives a crash after the sweep landed", async () => {
    const { h, worker, ctx, transfers } = await setup();
    h.crashAfter = "transferUsdc";
    await expect(guillotineSweep(ctx, worker, "FITNESS")).rejects.toThrow(/crash/);
    const before = transfers();
    expect((await guillotineSweep(ctx, worker, "FITNESS")).sweptUsdc6).toBe(300_000n);
    expect(transfers()).toBe(before);
  });

  it("logs an empty account without a transaction", async () => {
    const { h, worker, ctx, ledger } = await setup();
    await guillotineSweep(ctx, worker, "CREDIT_D");
    const fresh = await provisionWorkerAccount(h, new MemoryWorkerAccountStore(), ctx.journal, 10, 1n);
    await guillotineSweep(ctx, fresh, "CREDIT_D");
    const r = await guillotineSweep({ ...ctx, journal: new MemoryJournal() }, worker, "CREDIT_D");
    expect(r).toEqual({ txId: null, sweptUsdc6: 0n });
    expect(ledger().at(-1)).toMatchObject({ sweptUsdc: "0", hederaTx: "none" });
  });
});
