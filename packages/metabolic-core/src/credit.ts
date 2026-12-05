// 300–850 five-factor credit bureau (decision 007). Pure: values in, values out.
import { CREDIT, CreditProfile } from "@ghostdesk/shared";

export type CreditFactors = CreditProfile["factors"];
type CreditTier = CreditProfile["tier"];
export type CreditTerms = (typeof CREDIT.TIERS)[number];

const tierRow = (tier: CreditTier): CreditTerms => {
  const row = CREDIT.TIERS.find((t) => t.tier === tier);
  if (!row) throw new Error(`credit: unknown tier ${tier}`);
  return row;
};
const capTier = tierRow(CREDIT.MPS_VIOLATION_TIER_CAP);
/** The highest score the MPS-violation cap allows: one below the tier above the cap. */
const capMaxScore = CREDIT.TIERS[CREDIT.TIERS.indexOf(capTier) - 1]!.min - 1;

/**
 * score = clamp(MIN + (MAX − MIN) · Σ weight · factor), rounded. An agent that broke its committed MPS
 * bounds is capped at tier B however profitable it is. Factors outside 0..1 (or NaN) throw.
 */
export function creditScore(factors: CreditFactors, mpsViolation: boolean): number {
  const f = CreditProfile.shape.factors.parse(factors);
  const weighted = (Object.keys(CREDIT.WEIGHTS) as (keyof CreditFactors)[]).reduce((sum, k) => sum + CREDIT.WEIGHTS[k] * f[k], 0);
  const score = Math.round(CREDIT.MIN_SCORE + (CREDIT.MAX_SCORE - CREDIT.MIN_SCORE) * weighted);
  const clamped = Math.min(CREDIT.MAX_SCORE, Math.max(CREDIT.MIN_SCORE, score));
  return mpsViolation ? Math.min(clamped, capMaxScore) : clamped;
}

/** The tier, revolving x402 line and APR a score earns. */
export function creditTerms(score: number): CreditTerms {
  if (!Number.isInteger(score)) throw new Error(`credit: score must be an integer, got ${score}`);
  return CREDIT.TIERS.find((t) => score >= t.min) ?? tierRow("D");
}

/** A failed scheduled repayment costs DEFAULT_PENALTY points, floored at MIN_SCORE. */
export const applyDefault = (score: number): number => Math.max(CREDIT.MIN_SCORE, score - CREDIT.DEFAULT_PENALTY);

/** A refunded stale signal (Lüders ΔS ≈ 0) costs its seller STALE_SIGNAL_PENALTY points, floored at MIN_SCORE. */
export const applyStaleSignal = (score: number): number => Math.max(CREDIT.MIN_SCORE, score - CREDIT.STALE_SIGNAL_PENALTY);

export const isPrime = (score: number): boolean => (CREDIT.PRIME_TIERS as readonly CreditTier[]).includes(creditTerms(score).tier);
