// The bureau's epoch score (decision 015 §3): five measured factors, sticky penalty points, then the PoCP gate.
// Pure: values in, values out.
import { creditLine, creditScore, creditTerms, gateUpgrade, utilizationFactor, type CreditFactors } from "@ghostdesk/metabolic-core";
import { CREDIT, METABOLIC } from "@ghostdesk/shared";

export interface ScoreInput {
  previousScore: number;
  balanceUsdc6: bigint;
  seedUsdc6: bigint;
  drawdownSeedRatio: number;
  /** What the agent still owes on open loans. */
  owedUsdc6: bigint;
  ageEpochs: number;
  mpsViolation: boolean;
  penaltyPoints: number;
  /** Prime tiers whose PoCP this agent has passed. */
  passedPocp: readonly string[];
}

const unit = (x: number) => Math.min(1, Math.max(0, x));

export function epochScore(i: ScoreInput): { score: number; factors: CreditFactors } {
  const factors: CreditFactors = {
    profit: unit(Number(i.balanceUsdc6) / Number(i.seedUsdc6) / METABOLIC.MITOSIS_SEED_RATIO),
    utilization: utilizationFactor(creditLine(i.previousScore, i.owedUsdc6)),
    age: unit(i.ageEpochs / METABOLIC.FITNESS_WINDOW_EPOCHS),
    mpsAdherence: i.mpsViolation ? 0 : 1,
    risk: unit(1 - i.drawdownSeedRatio / METABOLIC.GUILLOTINE_DRAWDOWN_SEED_RATIO),
  };
  const raw = Math.max(CREDIT.MIN_SCORE, creditScore(factors, i.mpsViolation) - i.penaltyPoints);
  return { score: gateUpgrade(i.previousScore, raw, i.passedPocp.includes(creditTerms(raw).tier)), factors };
}
