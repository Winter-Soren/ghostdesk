import { describe, expect, it } from "vitest";
import vector from "../entropy-test-vector.json" with { type: "json" };
import { BUDGET, CREDIT, GHOST_GAS, METABOLIC, MPS_ACTIONS, MPS_BANDS, POCP, QUANTUM, REBATE, WOTS, X402_PRICE_USDC6, X402_ROUTES } from "./constants";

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

describe("metabolic constants (decision 007)", () => {
  it("pins the ROI gate, fitness, guillotine, mutation and mitosis values", () => {
    expect(METABOLIC).toEqual({
      ROI_GATE_MULTIPLE: 1.5,
      FITNESS_WINDOW_EPOCHS: 10,
      FITNESS_SIGMA_FLOOR: 1e-4,
      FITNESS_DRAWDOWN_WEIGHT: 0.5,
      GUILLOTINE_FITNESS: -0.25,
      GUILLOTINE_DRAWDOWN_SEED_RATIO: 0.15,
      MUTATION_SIGMA: 0.05,
      MITOSIS_SEED_RATIO: 2,
      MITOSIS_ROYALTY_BPS: 1_000,
    });
  });

  it("pins the PoCP deadline and the Ghost Gas fee range", () => {
    expect(POCP.DEADLINE_MS).toBe(500);
    expect([GHOST_GAS.CREDIT_FEE_MIN_USDC6, GHOST_GAS.CREDIT_FEE_MAX_USDC6]).toEqual([1_000n, 10_000n]);
  });
});

describe("x402 constants", () => {
  it("mounts every route under /api/x402 once", () => {
    const routes = Object.values(X402_ROUTES);
    expect(new Set(routes).size).toBe(routes.length);
    for (const r of routes) expect(r.startsWith("/api/x402/")).toBe(true);
    expect([X402_ROUTES.GAS_SPONSOR, X402_ROUTES.POCP_CHALLENGE]).toEqual(["/api/x402/gas-sponsor", "/api/x402/pocp-challenge"]);
  });

  it("keeps the signal price band ordered, with the austerity price inside it", () => {
    const p = X402_PRICE_USDC6;
    expect(p.SIGNAL_MIN).toBeLessThan(p.SIGNAL_MAX);
    expect(p.SIGNAL_AUSTERITY).toBeGreaterThan(p.SIGNAL_MIN);
    expect(p.SIGNAL_AUSTERITY).toBeLessThanOrEqual(p.SIGNAL_MAX);
    expect(p.ENTROPY_COLLAPSE).toBe(5_000n);
  });
});
