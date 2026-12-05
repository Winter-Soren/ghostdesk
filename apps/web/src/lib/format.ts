import { CREDIT, HEDERA, PROJECT, REBATE, SURVIVAL, type CreditProfile } from "@ghostdesk/shared";

const USDC6 = 10 ** HEDERA.USDC_DECIMALS;
/** Pips are millionths: 500 pips = 0.05%. */
const PIPS_PER_PERCENT = 10_000;

export const ensName = (label: string) => `${label}.${PROJECT.ENS_PARENT}`;

/** USDC base units → "$1.234"; `signed` adds an explicit + for credits. */
export function usd(amount6: bigint, { signed = false, digits = 3 } = {}): string {
  const value = Number(amount6) / USDC6;
  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  return `${sign}$${Math.abs(value).toFixed(digits)}`;
}

export const pipsPct = (pips: number) => `${(pips / PIPS_PER_PERCENT).toFixed(2)}%`;
export const bpsPct = (bps: number) => `${((bps / REBATE.BPS_DENOMINATOR) * 100).toFixed(1)}%`;
export const short = (hex: string, keep = 6) => (hex.length > 2 * keep + 2 ? `${hex.slice(0, keep + 2)}…${hex.slice(-keep)}` : hex);
export const clock = (unixSec: number) => new Date(unixSec * 1000).toISOString().slice(11, 19);

type CreditTier = CreditProfile["tier"];
type SurvivalMode = CreditProfile["survivalMode"];

/** 300–850 score → AAA…D; scores below the floor still read as D. */
export const tierOf = (score: number): CreditTier => CREDIT.TIERS.find((t) => score >= t.min)?.tier ?? "D";
export const isPrime = (score: number) => (CREDIT.PRIME_TIERS as readonly CreditTier[]).includes(tierOf(score));
/** Balance / seed → survival mode, from the shared bands. */
export const survivalModeOf = (seedRatio: number): SurvivalMode =>
  SURVIVAL.BANDS.find((b) => seedRatio >= b.minSeedRatio)?.mode ?? "HIBERNATION";
