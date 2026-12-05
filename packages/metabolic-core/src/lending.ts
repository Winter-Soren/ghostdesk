// Revolving credit lines, sibling micro-loans and default contagion (decisions 007, 010). Money is usdc6 bigint.
import { CONTAGION, CREDIT, REBATE, type ContagionEvent } from "@ghostdesk/shared";
import { creditTerms, isPrime } from "./credit";

export interface CreditLine {
  limitUsdc6: bigint;
  outstandingUsdc6: bigint;
}

export interface Loan {
  lenderAgentId: number;
  borrowerAgentId: number;
  principalUsdc6: bigint;
  aprBps: number;
  openedAt: number;
  maturity: number;
}

const BPS = BigInt(REBATE.BPS_DENOMINATOR);
const YEAR = BigInt(CREDIT.APR_YEAR_SEC);

/** Simple interest on `outstanding` over `elapsedSec`, floored to whole usdc6. */
export function interestUsdc6(outstandingUsdc6: bigint, aprBps: number, elapsedSec: number): bigint {
  if (elapsedSec < 0 || !Number.isInteger(elapsedSec)) throw new Error(`lending: elapsed must be whole seconds ≥ 0, got ${elapsedSec}`);
  return (outstandingUsdc6 * BigInt(aprBps) * BigInt(elapsedSec)) / (BPS * YEAR);
}

/** The revolving x402 line a score earns, keeping what is already drawn. */
export const creditLine = (score: number, outstandingUsdc6 = 0n): CreditLine => ({ limitUsdc6: creditTerms(score).lineUsdc6, outstandingUsdc6 });

/** Draws `amount`; refuses (throws) rather than clips anything past the available headroom. */
export function draw(line: CreditLine, amountUsdc6: bigint): CreditLine {
  if (amountUsdc6 <= 0n) throw new Error(`lending: draw must be positive, got ${amountUsdc6}`);
  const available = line.limitUsdc6 - line.outstandingUsdc6;
  if (amountUsdc6 > available) throw new Error(`lending: draw ${amountUsdc6} exceeds available ${available} usdc6`);
  return { ...line, outstandingUsdc6: line.outstandingUsdc6 + amountUsdc6 };
}

/** Repays up to what is owed; returns the line and the unused change. */
export function repay(line: CreditLine, amountUsdc6: bigint): { line: CreditLine; changeUsdc6: bigint } {
  if (amountUsdc6 < 0n) throw new Error(`lending: repay must be ≥ 0, got ${amountUsdc6}`);
  const paid = amountUsdc6 < line.outstandingUsdc6 ? amountUsdc6 : line.outstandingUsdc6;
  return { line: { ...line, outstandingUsdc6: line.outstandingUsdc6 - paid }, changeUsdc6: amountUsdc6 - paid };
}

/** The bureau's U factor: 1 − outstanding / limit; a zero limit counts as fully used. */
export function utilizationFactor(line: CreditLine): number {
  if (line.limitUsdc6 <= 0n) return 0;
  return Math.max(0, 1 - Number(line.outstandingUsdc6) / Number(line.limitUsdc6));
}

/**
 * A sibling micro-loan. Only a Prime lender may lend; the borrower's tier sets the APR, plus any spread the lender
 * carries from earlier contagion; the principal may not exceed the borrower's own line.
 */
export function openLoan(args: {
  lenderAgentId: number;
  lenderScore: number;
  lenderSpreadBps?: number;
  borrowerAgentId: number;
  borrowerScore: number;
  principalUsdc6: bigint;
  openedAt: number;
  termSec: number;
}): Loan {
  if (!isPrime(args.lenderScore)) throw new Error(`lending: lender ${args.lenderAgentId} is not Prime (score ${args.lenderScore})`);
  if (args.lenderAgentId === args.borrowerAgentId) throw new Error("lending: an agent cannot lend to itself");
  const borrower = creditTerms(args.borrowerScore);
  if (args.principalUsdc6 <= 0n || args.principalUsdc6 > borrower.lineUsdc6) {
    throw new Error(`lending: principal ${args.principalUsdc6} outside borrower's ${borrower.tier} line ${borrower.lineUsdc6} usdc6`);
  }
  if (args.termSec <= 0) throw new Error(`lending: term must be positive, got ${args.termSec}`);
  return {
    lenderAgentId: args.lenderAgentId,
    borrowerAgentId: args.borrowerAgentId,
    principalUsdc6: args.principalUsdc6,
    aprBps: borrower.aprBps + (args.lenderSpreadBps ?? 0),
    openedAt: args.openedAt,
    maturity: args.openedAt + args.termSec,
  };
}

/** Principal plus interest to maturity: what the scheduled repayment (M3.14) must move. */
export const amountDueUsdc6 = (loan: Loan): bigint =>
  loan.principalUsdc6 + interestUsdc6(loan.principalUsdc6, loan.aprBps, loan.maturity - loan.openedAt);

/**
 * The borrower defaulted with `outstandingUsdc6` still owed: the lender writes it off, its score dips and its
 * spreads tighten, both scaled by writtenOff / the lender's own line and capped at 1.
 */
export function contagion(loan: Loan, outstandingUsdc6: bigint, lenderScore: number): ContagionEvent {
  const lenderLine = creditTerms(lenderScore).lineUsdc6;
  const share = lenderLine === 0n ? 1 : Math.min(1, Number(outstandingUsdc6) / Number(lenderLine));
  return {
    borrowerAgentId: loan.borrowerAgentId,
    lenderAgentId: loan.lenderAgentId,
    writtenOffUsdc: outstandingUsdc6.toString(),
    lenderScoreBefore: lenderScore,
    lenderScoreAfter: Math.max(CREDIT.MIN_SCORE, lenderScore - Math.round(CONTAGION.LENDER_SCORE_DIP_MAX * share)),
    spreadTighteningBps: Math.round(CONTAGION.SPREAD_TIGHTENING_BPS_MAX * share),
  };
}
