import { CREDIT } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { applyDefault, applyStaleSignal, creditScore, creditTerms, isPrime, type CreditFactors } from "./credit";

const all = (v: number): CreditFactors => ({ profit: v, utilization: v, age: v, mpsAdherence: v, risk: v });

describe("credit bureau", () => {
  it("spans 300 to 850 and stays inside it", () => {
    expect(creditScore(all(0), false)).toBe(CREDIT.MIN_SCORE);
    expect(creditScore(all(1), false)).toBe(CREDIT.MAX_SCORE);
    // Weights sum to 1, so a uniform 0.5 lands mid-range.
    expect(creditScore(all(0.5), false)).toBe(575);
  });

  it("weights profit 0.35, utilization 0.30, age 0.15, MPS adherence 0.10, risk 0.10", () => {
    const only = (k: keyof CreditFactors) => creditScore({ ...all(0), [k]: 1 }, false) - CREDIT.MIN_SCORE;
    expect([only("profit"), only("utilization"), only("age"), only("mpsAdherence"), only("risk")]).toEqual([193, 165, 83, 55, 55]);
  });

  it("puts every tier edge on the right side", () => {
    const tier = (s: number) => creditTerms(s).tier;
    expect([800, 799, 720, 719, 620, 619, 500, 499, 300].map(tier)).toEqual(["AAA", "AA", "AA", "B", "B", "C", "C", "D", "D"]);
    expect(creditTerms(850)).toMatchObject({ lineUsdc6: 3_000_000n, aprBps: 150 });
    expect(creditTerms(499)).toMatchObject({ lineUsdc6: 0n, aprBps: 0 });
    expect([isPrime(720), isPrime(719)]).toEqual([true, false]);
  });

  it("caps an MPS violator at tier B however profitable", () => {
    const capped = creditScore(all(1), true);
    expect(capped).toBe(719);
    expect(creditTerms(capped).tier).toBe("B");
    // Below the cap the violation changes nothing.
    expect(creditScore(all(0.2), true)).toBe(creditScore(all(0.2), false));
  });

  it("starts at B and walks down C, D on defaults, never below 300", () => {
    const once = applyDefault(CREDIT.INITIAL_SCORE);
    expect([creditTerms(CREDIT.INITIAL_SCORE).tier, creditTerms(once).tier, creditTerms(applyDefault(once)).tier]).toEqual(["B", "C", "D"]);
    expect(applyDefault(CREDIT.MIN_SCORE + 1)).toBe(CREDIT.MIN_SCORE);
  });

  it("charges a stale signal's seller a smaller penalty, never below 300", () => {
    expect(applyStaleSignal(CREDIT.INITIAL_SCORE)).toBe(CREDIT.INITIAL_SCORE - CREDIT.STALE_SIGNAL_PENALTY);
    expect(applyStaleSignal(CREDIT.MIN_SCORE)).toBe(CREDIT.MIN_SCORE);
  });

  it("rejects factors outside 0..1 and non-integer scores", () => {
    expect(() => creditScore({ ...all(0.5), profit: 1.01 }, false)).toThrow();
    expect(() => creditScore({ ...all(0.5), risk: Number.NaN }, false)).toThrow();
    expect(() => creditTerms(700.5)).toThrow(/integer/);
  });
});
