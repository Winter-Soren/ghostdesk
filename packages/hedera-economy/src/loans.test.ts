import { HcsLedgerMessage } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { MemoryWorkerAccountStore, provisionWorkerAccount } from "./accounts";
import { FakeHedera } from "./fake";
import { MemoryJournal } from "./journal";
import { scheduleRepayment, settleRepayment } from "./loans";
import type { LedgerContext } from "./payouts";

const NOW = 1_900_000_000;
const DUE = 105_000n;
const setup = async (borrowerSeed: bigint) => {
  const h = new FakeHedera(10_000_000n);
  const journal = new MemoryJournal();
  const store = new MemoryWorkerAccountStore();
  const lender = await provisionWorkerAccount(h, store, journal, 1, 500_000n);
  const borrower = await provisionWorkerAccount(h, store, journal, 2, borrowerSeed);
  const { topicId } = await h.createTopic("ledger");
  const ctx: LedgerContext = { port: h, journal, topicId, clockSec: () => NOW, options: { sleep: async () => {} } };
  const loan = { lenderAgentId: 1, lenderAccountId: lender.accountId, borrower, principalUsdc6: 100_000n, aprBps: 800, amountDueUsdc6: DUE, openedAt: NOW, maturity: NOW + 600 };
  const ledger = () => (h.topics.get(topicId) ?? []).map((m) => HcsLedgerMessage.parse(JSON.parse(new TextDecoder().decode(m))));
  return { h, ctx, loan, lender, borrower, ledger };
};

describe("scheduled loan repayment", () => {
  it("schedules once per loan, repays at maturity, and logs LOAN_OPENED then LOAN_REPAID once", async () => {
    const { h, ctx, loan, lender, ledger } = await setup(200_000n);
    const opened = await scheduleRepayment(ctx, loan, NOW);
    expect(await scheduleRepayment(ctx, loan, NOW)).toEqual(opened);
    expect(h.schedules.size).toBe(1);
    expect(ledger().at(-1)).toMatchObject({ type: "LOAN_OPENED", agentId: 2, lenderAgentId: 1, principalUsdc: "100000", maturity: NOW + 600, scheduleId: opened.scheduleId });

    const ref = { borrowerAgentId: 2, lenderAgentId: 1, amountDueUsdc6: DUE, scheduleId: opened.scheduleId };
    expect(await settleRepayment(ctx, ref, NOW)).toEqual({ state: "PENDING" });
    h.advanceTo(NOW + 600);
    expect((await settleRepayment(ctx, ref, NOW + 601)).state).toBe("REPAID");
    await settleRepayment(ctx, ref, NOW + 700);
    expect(ledger().filter((m) => m.type === "LOAN_REPAID")).toHaveLength(1);
    expect(await h.usdcBalance(lender.accountId)).toBe(500_000n + DUE);
  });

  it("defaults when the borrower cannot pay at maturity", async () => {
    const { h, ctx, loan, ledger } = await setup(50_000n);
    const { scheduleId } = await scheduleRepayment(ctx, loan, NOW);
    h.advanceTo(NOW + 600);
    const r = await settleRepayment(ctx, { borrowerAgentId: 2, lenderAgentId: 1, amountDueUsdc6: DUE, scheduleId }, NOW + 601);
    expect(r).toEqual({ state: "DEFAULTED", result: "INSUFFICIENT_TOKEN_BALANCE" });
    expect(ledger().at(-1)).toMatchObject({ type: "LOAN_DEFAULTED", outstandingUsdc: "105000", scheduleId });
  });

  it("survives a crash after the schedule was created", async () => {
    const { h, ctx, loan } = await setup(200_000n);
    h.crashAfter = "scheduleUsdcTransfer";
    await expect(scheduleRepayment(ctx, loan, NOW)).rejects.toThrow(/crash/);
    await scheduleRepayment(ctx, loan, NOW);
    expect(h.schedules.size).toBe(1);
  });

  it("refuses a past or too-distant maturity and a zero amount", async () => {
    const { ctx, loan } = await setup(200_000n);
    await expect(scheduleRepayment(ctx, { ...loan, maturity: NOW }, NOW)).rejects.toThrow(/maturity/);
    await expect(scheduleRepayment(ctx, { ...loan, maturity: NOW + 5_356_801 }, NOW)).rejects.toThrow(/maturity/);
    await expect(scheduleRepayment(ctx, { ...loan, amountDueUsdc6: 0n }, NOW)).rejects.toThrow(/positive/);
  });
});
