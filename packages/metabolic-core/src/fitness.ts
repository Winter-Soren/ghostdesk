// Sharpe-drawdown fitness and the guillotine's triggers (decision 007).
import { METABOLIC } from "@ghostdesk/shared";
import { creditTerms } from "./credit";

export interface Fitness {
  /** F = μ / (σ + floor) − weight · DD; null until a full FITNESS_WINDOW_EPOCHS of returns (probation, decision 016). */
  fitness: number | null;
  /** Worst peak-to-trough fall in the window, as a share of seed. */
  drawdownSeedRatio: number;
}

export type GuillotineReason = "FITNESS" | "DRAWDOWN" | "CREDIT_D";

/**
 * Fitness over the last FITNESS_WINDOW_EPOCHS epochs. `balancesUsdc6` is the end-of-epoch balance, oldest first;
 * returns and drawdown are measured as shares of the seed W₀ so agents of any size compare.
 */
export function fitness(balancesUsdc6: readonly bigint[], seedUsdc6: bigint): Fitness {
  if (seedUsdc6 <= 0n) throw new Error(`fitness: seed must be positive, got ${seedUsdc6}`);
  const window = balancesUsdc6.slice(-(METABOLIC.FITNESS_WINDOW_EPOCHS + 1)).map((b) => Number(b) / Number(seedUsdc6));
  let peak = window[0] ?? 0;
  let drawdownSeedRatio = 0;
  for (const b of window) {
    peak = Math.max(peak, b);
    drawdownSeedRatio = Math.max(drawdownSeedRatio, peak - b);
  }
  const returns = window.slice(1).map((b, i) => b - window[i]!);
  if (returns.length < METABOLIC.FITNESS_WINDOW_EPOCHS) return { fitness: null, drawdownSeedRatio };
  const mean = returns.reduce((a, r) => a + r, 0) / returns.length;
  const sigma = Math.sqrt(returns.reduce((a, r) => a + (r - mean) ** 2, 0) / returns.length);
  return {
    fitness: mean / (sigma + METABOLIC.FITNESS_SIGMA_FLOOR) - METABOLIC.FITNESS_DRAWDOWN_WEIGHT * drawdownSeedRatio,
    drawdownSeedRatio,
  };
}

/** Why the CEO must guillotine this agent now, or null. Credit tier D is checked first: it is final. */
export function guillotineReason(f: Fitness, score: number): GuillotineReason | null {
  if (creditTerms(score).tier === "D") return "CREDIT_D";
  if (f.drawdownSeedRatio > METABOLIC.GUILLOTINE_DRAWDOWN_SEED_RATIO) return "DRAWDOWN";
  if (f.fitness !== null && f.fitness < METABOLIC.GUILLOTINE_FITNESS) return "FITNESS";
  return null;
}
