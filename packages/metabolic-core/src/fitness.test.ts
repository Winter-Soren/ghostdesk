import { describe, expect, it } from "vitest";
import { fitness, guillotineReason } from "./fitness";

const seed = 1_000_000n;
const usdc = (xs: number[]) => xs.map((x) => BigInt(Math.round(x * 1e6)));

describe("fitness", () => {
  it("is μ / (σ + 0.01) − 0.5 · DD on returns as shares of seed", () => {
    // Returns +0.02, −0.01, +0.02: μ = 0.01, σ = √(0.0002), DD = 0.01.
    const f = fitness(usdc([1, 1.02, 1.01, 1.03]), seed);
    expect(f.drawdownSeedRatio).toBeCloseTo(0.01, 12);
    expect(f.fitness).toBeCloseTo(0.01 / (Math.sqrt(0.0002) + 0.01) - 0.005, 9);
  });

  it("only scores the last 10 epochs", () => {
    const crashThenSteady = usdc([1, 0.5, ...Array.from({ length: 10 }, (_, i) => 0.5 + 0.01 * (i + 1))]);
    expect(fitness(crashThenSteady, seed).drawdownSeedRatio).toBe(0);
  });

  it("keeps an idle agent that paid one heartbeat (testnet rehearsal: the lender died for 0.0005 USDC)", () => {
    const f = fitness([1_050_000n, 1_049_500n, 1_049_500n], 1_050_000n);
    expect(guillotineReason(f, 696)).toBeNull();
  });

  it("guillotines an agent that bleeds its x402 fees every epoch with no income", () => {
    const f = fitness([1_050_000n, 1_042_500n, 1_035_000n], 1_050_000n);
    expect(guillotineReason(f, 696)).toBe("FITNESS");
  });

  it("has no fitness before two returns", () => {
    expect(fitness([], seed).fitness).toBeNull();
    expect(fitness(usdc([1, 1.1]), seed).fitness).toBeNull();
  });
});

describe("guillotine", () => {
  const healthy = { fitness: 1, drawdownSeedRatio: 0 };
  it("fires on tier D first, then drawdown over 15% of seed, then fitness under −0.25", () => {
    expect(guillotineReason(healthy, 499)).toBe("CREDIT_D");
    expect(guillotineReason({ fitness: -9, drawdownSeedRatio: 0.5 }, 499)).toBe("CREDIT_D");
    expect(guillotineReason({ fitness: 1, drawdownSeedRatio: 0.150001 }, 700)).toBe("DRAWDOWN");
    expect(guillotineReason({ fitness: 1, drawdownSeedRatio: 0.15 }, 700)).toBeNull();
    expect(guillotineReason({ fitness: -0.2501, drawdownSeedRatio: 0 }, 700)).toBe("FITNESS");
    expect(guillotineReason({ fitness: -0.25, drawdownSeedRatio: 0 }, 700)).toBeNull();
    expect(guillotineReason({ fitness: null, drawdownSeedRatio: 0 }, 620)).toBeNull();
  });
});
