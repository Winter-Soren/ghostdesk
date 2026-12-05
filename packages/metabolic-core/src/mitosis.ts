// Mitosis and the hard budget breaker (decision 007, AGENTS.md §3.7).
import { BUDGET, CREDIT, METABOLIC, REBATE } from "@ghostdesk/shared";
import { creditTerms } from "./credit";

export interface MitosisSplit {
  /** The child starts with the parent's own seed W₀. */
  childSeedUsdc6: bigint;
  parentBalanceAfterUsdc6: bigint;
}

/**
 * An AAA agent at ≥ MITOSIS_SEED_RATIO × seed funds one child out of its balance, if the fleet has room.
 * Returns null when it should not divide.
 */
export function mitosis(score: number, balanceUsdc6: bigint, seedUsdc6: bigint, liveWorkers: number): MitosisSplit | null {
  if (seedUsdc6 <= 0n) throw new Error(`mitosis: seed must be positive, got ${seedUsdc6}`);
  if (creditTerms(score).tier !== CREDIT.MITOSIS_TIER || liveWorkers >= BUDGET.MAX_CONCURRENT_WORKERS) return null;
  if (balanceUsdc6 < seedUsdc6 * BigInt(METABOLIC.MITOSIS_SEED_RATIO)) return null;
  return { childSeedUsdc6: seedUsdc6, parentBalanceAfterUsdc6: balanceUsdc6 - seedUsdc6 };
}

/** The parent's share of a child's performance payout, floored. */
export const royaltyUsdc6 = (payoutUsdc6: bigint): bigint =>
  (payoutUsdc6 * BigInt(METABOLIC.MITOSIS_ROYALTY_BPS)) / BigInt(REBATE.BPS_DENOMINATOR);

export type BudgetMode = "NORMAL" | "ECO_DEMO";

/**
 * Real-money breaker: once external gas + LLM spend reaches EXTERNAL_SPEND_CAP_USD the daemon goes Eco/Demo.
 * Spend is a float estimate, so it is compared in whole micro-dollars: 0.1 + 0.2 must not miss the cap.
 */
export function budgetMode(externalGasUsd: number, llmApiUsd: number): BudgetMode {
  if (!(externalGasUsd >= 0 && llmApiUsd >= 0)) throw new Error(`budget: spend must be ≥ 0, got ${externalGasUsd}, ${llmApiUsd}`);
  const micro = (usd: number) => Math.round(usd * 1e6);
  return micro(externalGasUsd) + micro(llmApiUsd) >= micro(BUDGET.EXTERNAL_SPEND_CAP_USD) ? "ECO_DEMO" : "NORMAL";
}
