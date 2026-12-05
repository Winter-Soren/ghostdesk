// Scheduled loan repayments (M3.14): the repayment is a HIP-423 schedule that the network runs at maturity by
// itself; the mirror node then says whether it paid. A failed or missing execution is a default (decision 012 §6).
import { HEDERA } from "@ghostdesk/shared";
import type { LedgerContext } from "./payouts";
import { publishLedgerMessage } from "./ledger";
import type { Secret } from "./secret";
import { submitOnce } from "./transfer-once";

export interface RepaymentLoan {
  lenderAgentId: number;
  lenderAccountId: string;
  borrower: { agentId: number; accountId: string; privateKey: Secret };
  principalUsdc6: bigint;
  aprBps: number;
  /** metabolic-core `amountDueUsdc6(loan)`: principal plus interest to maturity. */
  amountDueUsdc6: bigint;
  openedAt: number;
  maturity: number;
}

/** Schedules borrower → lender of amountDue at maturity (CEO pays the fee), once per loan, and logs LOAN_OPENED. */
export async function scheduleRepayment(ctx: LedgerContext, loan: RepaymentLoan, nowSec: number): Promise<{ scheduleId: string; txId: string }> {
  if (loan.amountDueUsdc6 <= 0n) throw new Error(`loans: amount due must be positive, got ${loan.amountDueUsdc6}`);
  if (loan.maturity <= nowSec || loan.maturity - nowSec > HEDERA.SCHEDULE_MAX_FUTURE_SEC) {
    throw new Error(`loans: maturity ${loan.maturity} must be in (now, now + ${HEDERA.SCHEDULE_MAX_FUTURE_SEC}s]`);
  }
  const key = `loan:${loan.borrower.agentId}:${loan.lenderAgentId}:${loan.openedAt}`;
  const { txId, entityId } = await submitOnce(ctx.port, ctx.journal, `schedule:${key}`, (id) =>
    ctx.port.scheduleUsdcTransfer({
      txId: id,
      from: loan.borrower.accountId,
      to: loan.lenderAccountId,
      amountUsdc6: loan.amountDueUsdc6,
      signers: [loan.borrower.privateKey],
      memo: `ghostdesk repay ${key}`,
      executeAtSec: loan.maturity,
    }), ctx.options);
  if (!entityId) throw new Error(`loans: schedule ${txId} created no schedule id`);
  await publishLedgerMessage(ctx.port, ctx.topicId, {
    v: 1,
    ts: ctx.clockSec(),
    agentId: loan.borrower.agentId,
    type: "LOAN_OPENED",
    lenderAgentId: loan.lenderAgentId,
    principalUsdc: loan.principalUsdc6.toString(),
    aprBps: loan.aprBps,
    maturity: loan.maturity,
    scheduleId: entityId,
    hederaTx: txId,
  });
  return { scheduleId: entityId, txId };
}

export type RepaymentResult = { state: "PENDING" } | { state: "REPAID"; txId: string } | { state: "DEFAULTED"; result: string };

/**
 * Asks how a repayment schedule ended. REPAID logs LOAN_REPAID; DEFAULTED logs LOAN_DEFAULTED, and the caller applies
 * metabolic-core `applyDefault` and `contagion`. Each is logged once per schedule, however often this is polled.
 */
export async function settleRepayment(
  ctx: LedgerContext,
  loan: Pick<RepaymentLoan, "lenderAgentId" | "amountDueUsdc6"> & { borrowerAgentId: number; scheduleId: string },
  nowSec: number,
): Promise<RepaymentResult> {
  const outcome = await ctx.port.scheduleOutcome(loan.scheduleId, nowSec);
  if (outcome.state === "PENDING") return outcome;
  const result: RepaymentResult = outcome.state === "EXECUTED" ? { state: "REPAID", txId: outcome.txId } : { state: "DEFAULTED", result: outcome.result };
  const loggedKey = `loan-settled:${loan.scheduleId}`;
  if (await ctx.journal.get(loggedKey)) return result;
  const base = { v: 1 as const, ts: ctx.clockSec(), agentId: loan.borrowerAgentId, lenderAgentId: loan.lenderAgentId, scheduleId: loan.scheduleId };
  await publishLedgerMessage(
    ctx.port,
    ctx.topicId,
    result.state === "REPAID"
      ? { ...base, type: "LOAN_REPAID", repaidUsdc: loan.amountDueUsdc6.toString(), hederaTx: result.txId }
      : { ...base, type: "LOAN_DEFAULTED", outstandingUsdc: loan.amountDueUsdc6.toString() },
  );
  await ctx.journal.put(loggedKey, result.state);
  return result;
}
