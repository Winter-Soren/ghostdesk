// ROI gate and adaptive survival modes (decision 007).
import { METABOLIC, SURVIVAL, type SURVIVAL_MODES } from "@ghostdesk/shared";

export type SurvivalMode = (typeof SURVIVAL_MODES)[number];

/**
 * Spend on compute only if p_win · E[ΔΠ] > ROI_GATE_MULTIPLE · cost. An estimate, so plain numbers: usdc6
 * amounts stay exact in a double below 2^53 (≈ $9B).
 */
export function passesRoiGate(pWin: number, expectedProfitUsdc6: bigint, costUsdc6: bigint): boolean {
  if (!(pWin >= 0 && pWin <= 1)) throw new Error(`roi: pWin must be 0..1, got ${pWin}`);
  return pWin * Number(expectedProfitUsdc6) > METABOLIC.ROI_GATE_MULTIPLE * Number(costUsdc6);
}

/** The highest band whose minSeedRatio the balance / seed ratio reaches. */
export function survivalMode(balanceUsdc6: bigint, seedUsdc6: bigint): SurvivalMode {
  if (seedUsdc6 <= 0n) throw new Error(`survival: seed must be positive, got ${seedUsdc6}`);
  const ratio = Number(balanceUsdc6) / Number(seedUsdc6);
  // The last band starts at 0, so only a negative balance falls through; it hibernates too.
  return (SURVIVAL.BANDS.find((b) => ratio >= b.minSeedRatio) ?? SURVIVAL.BANDS[SURVIVAL.BANDS.length - 1]!).mode;
}
