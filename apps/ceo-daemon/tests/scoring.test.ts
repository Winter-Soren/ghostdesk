import { creditTerms } from "@ghostdesk/metabolic-core";
import { CREDIT } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { epochScore, type ScoreInput } from "../src/scoring";

const healthy: ScoreInput = {
  previousScore: 700, balanceUsdc6: 2_000_000n, seedUsdc6: 1_000_000n, drawdownSeedRatio: 0, owedUsdc6: 0n,
  ageEpochs: 10, mpsViolation: false, penaltyPoints: 0, passedPocp: [],
};

describe("epoch score", () => {
  it("scores a doubled, mature, clean agent at the top, but holds it below Prime until it passes PoCP", () => {
    expect(epochScore({ ...healthy, passedPocp: ["AAA"] }).score).toBe(CREDIT.MAX_SCORE);
    expect(creditTerms(epochScore(healthy).score).tier).toBe("B");
  });

  it("maps balance, debt, age and drawdown into 0..1 factors", () => {
    const { factors } = epochScore({ ...healthy, balanceUsdc6: 500_000n, owedUsdc6: 250_000n, ageEpochs: 5, drawdownSeedRatio: 0.3 });
    expect(factors).toEqual({ profit: 0.25, utilization: 0.5, age: 0.5, mpsAdherence: 1, risk: 0 });
  });

  it("caps an MPS violator at tier B and subtracts sticky penalties down to the floor", () => {
    expect(creditTerms(epochScore({ ...healthy, mpsViolation: true, passedPocp: ["AAA", "AA"] }).score).tier).toBe("B");
    expect(epochScore({ ...healthy, penaltyPoints: 10_000 }).score).toBe(CREDIT.MIN_SCORE);
  });
});
