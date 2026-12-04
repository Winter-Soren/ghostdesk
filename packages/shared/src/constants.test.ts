import { describe, expect, it } from "vitest";
import vector from "../entropy-test-vector.json" with { type: "json" };
import { BUDGET, CREDIT, MPS_ACTIONS, MPS_BANDS, QUANTUM, REBATE, WOTS } from "./constants";

describe("constants", () => {
  it("pins WOTS+ and budget invariants", () => {
    expect(WOTS.L).toBe(WOTS.L1 + WOTS.L2);
    expect(WOTS.SIG_BYTES).toBe(2144);
    expect(2 ** WOTS.TREE_HEIGHT).toBe(WOTS.LEAVES);
    expect(BUDGET.EXTERNAL_SPEND_CAP_USD).toBeLessThan(BUDGET.TOTAL_USD);
    expect(Object.values(CREDIT.WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it("pins hook-fee constants to the Rust-generated entropy vector", () => {
    const c = vector.constants;
    expect(BigInt(c.wad)).toBe(QUANTUM.WAD);
    expect(BigInt(c.ln4Wad)).toBe(QUANTUM.LN_4_WAD);
    expect([c.baseFeePips, c.feeSpanPips, c.primeFeeDivisor]).toEqual([REBATE.BASE_FEE_PIPS, REBATE.FEE_SPAN_PIPS, REBATE.PRIME_FEE_DIVISOR]);
    expect([c.baseRebateBps, c.baseRebateBps + c.rebateSpanBps]).toEqual([REBATE.BASE_BPS, REBATE.MAX_BPS]);
  });

  it("orders MPS bands highest first and names every action once", () => {
    expect(MPS_BANDS.map((b) => b.action)).toEqual([...MPS_ACTIONS]);
    expect(MPS_BANDS[2].minToxicity).toBe(0);
  });
});

