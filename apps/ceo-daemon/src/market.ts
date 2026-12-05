// The CEO's view of the market: a stress level in [0, 1] between the calm and herding regimes. A whale shock sets it
// to 1; each epoch it decays by DAEMON.STRESS_DECAY. Pure: stress in, MarketState out.
import { DAEMON, MARKET_REGIMES, type MarketState } from "@ghostdesk/shared";

const CALM = MARKET_REGIMES[0];
const HERDING = MARKET_REGIMES[MARKET_REGIMES.length - 1]!;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function marketAtStress(stress: number): MarketState {
  const t = Math.min(1, Math.max(0, stress));
  const upper = (v: number) => [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i < j ? v : 0))) as MarketState["orderFlowCorr"];
  // The whale drains pool 0 first; the others follow at half the skew.
  const imbalance = (i: number) => lerp(CALM.imbalance, HERDING.imbalance, i === 0 ? t : t / 2);
  return {
    poolImbalances: [imbalance(0), imbalance(1), imbalance(2), imbalance(3)],
    orderFlowCorr: upper(lerp(CALM.corr, HERDING.corr, t)),
    orderFlowPhase: upper(lerp(CALM.phase, HERDING.phase, t)),
    liquidityTempB: 1,
  };
}

export class MarketDesk {
  stress = 0;

  state(): MarketState {
    return marketAtStress(this.stress);
  }

  whaleShock(): void {
    this.stress = 1;
  }

  /** One epoch passes. */
  decay(): void {
    this.stress *= 1 - DAEMON.STRESS_DECAY;
  }
}
