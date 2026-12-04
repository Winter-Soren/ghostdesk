import { describe, expect, it } from "vitest";
import { BUDGET, CREDIT, WOTS } from "./constants";

describe("constants", () => {
  it("pins WOTS+ and budget invariants", () => {
    expect(WOTS.L).toBe(WOTS.L1 + WOTS.L2);
    expect(WOTS.SIG_BYTES).toBe(2144);
    expect(2 ** WOTS.TREE_HEIGHT).toBe(WOTS.LEAVES);
    expect(BUDGET.EXTERNAL_SPEND_CAP_USD).toBeLessThan(BUDGET.TOTAL_USD);
    expect(Object.values(CREDIT.WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
});

