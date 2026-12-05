import { BUDGET } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { budgetMode, mitosis, royaltyUsdc6 } from "./mitosis";

describe("mitosis", () => {
  const seed = 1_000_000n;
  it("splits off a seed-sized child at 2× seed for an AAA agent", () => {
    expect(mitosis(800, 2_000_000n, seed, 3)).toEqual({ childSeedUsdc6: seed, parentBalanceAfterUsdc6: 1_000_000n });
    expect(mitosis(800, 1_999_999n, seed, 3)).toBeNull();
  });

  it("needs tier AAA and a free worker slot", () => {
    expect(mitosis(799, 5_000_000n, seed, 3)).toBeNull();
    expect(mitosis(850, 5_000_000n, seed, BUDGET.MAX_CONCURRENT_WORKERS)).toBeNull();
    expect(mitosis(850, 5_000_000n, seed, BUDGET.MAX_CONCURRENT_WORKERS - 1)).not.toBeNull();
    expect(() => mitosis(850, 1n, 0n, 0)).toThrow(/seed/);
  });

  it("pays the parent 10% of each child payout, floored", () => {
    expect([royaltyUsdc6(50_000n), royaltyUsdc6(9n)]).toEqual([5_000n, 0n]);
  });
});

describe("budget breaker", () => {
  it("trips at exactly $6.50 of gas + LLM spend", () => {
    expect(budgetMode(3.25, 3.25)).toBe("ECO_DEMO");
    expect(budgetMode(6.499999, 0)).toBe("NORMAL");
    expect(budgetMode(6.5, 0)).toBe("ECO_DEMO");
    // Float sums that land a hair under 6.5 still trip.
    expect(budgetMode(0.1 + 0.2 + 3.2, 3)).toBe("ECO_DEMO");
    expect(budgetMode(0, 0)).toBe("NORMAL");
  });

  it("rejects negative or NaN spend", () => {
    expect(() => budgetMode(-0.01, 0)).toThrow();
    expect(() => budgetMode(Number.NaN, 0)).toThrow();
  });
});
