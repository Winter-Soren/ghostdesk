import { describe, expect, it } from "vitest";
import vector from "../entropy-test-vector.json" with { type: "json" };
import {
  BUDGET,
  CREDIT,
  DAEMON,
  LOAN,
  SPAWN,
  CREDIT_TIERS,
  GHOST_GAS,
  METABOLIC,
  MPS_ACTIONS,
  MPS_BANDS,
  POCP,
  QUANTUM,
  REBATE,
  ROLE_TRAITS,
  STRATEGY_ROLES,
  CONTAGION,
  SYSTEM_ONE,
  SURVIVAL,
  SURVIVAL_MODES,
  WOTS,
  X402_PRICE_USDC6,
  X402_ROUTES,
} from "./constants";

describe("constants", () => {
  it("pins WOTS+ and budget invariants", () => {
    expect(WOTS.L).toBe(WOTS.L1 + WOTS.L2);
    expect(WOTS.SIG_BYTES).toBe(2144);
    expect(2 ** WOTS.TREE_HEIGHT).toBe(WOTS.LEAVES);
    expect(BUDGET.EXTERNAL_SPEND_CAP_USD).toBeLessThan(BUDGET.TOTAL_USD);
  });

  it("pins hook-fee constants to the Rust-generated entropy vector", () => {
    const c = vector.constants;
    expect(BigInt(c.wad)).toBe(QUANTUM.WAD);
    expect(BigInt(c.ln4Wad)).toBe(QUANTUM.LN_4_WAD);
    expect([c.baseFeePips, c.feeSpanPips, c.primeFeeDivisor]).toEqual([REBATE.BASE_FEE_PIPS, REBATE.FEE_SPAN_PIPS, REBATE.PRIME_FEE_DIVISOR]);
    expect([c.baseRebateBps, c.baseRebateBps + c.rebateSpanBps]).toEqual([REBATE.BASE_BPS, REBATE.MAX_BPS]);
    expect([c.rebalancingFeePips, c.staleFallbackFeePips, c.ilReserveBps, c.bpsDenominator]).toEqual([
      REBATE.REBALANCING_FEE_PIPS,
      REBATE.STALE_FALLBACK_FEE_PIPS,
      REBATE.IL_RESERVE_BPS,
      REBATE.BPS_DENOMINATOR,
    ]);
  });

  it("orders MPS bands highest first and names every action once", () => {
    expect(MPS_BANDS.map((b) => b.action)).toEqual([...MPS_ACTIONS]);
    expect(MPS_BANDS[2].minToxicity).toBe(0);
  });
});

describe("system-1 escalation constants (decision 007)", () => {
  it("escalates below 0.65 confidence", () => {
    expect(SYSTEM_ONE).toEqual({ ESCALATE_BELOW_CONFIDENCE: 0.65, FULL_CONFIDENCE_BAND_DISTANCE: 10 });
  });
});

describe("lending and contagion constants (decision 010)", () => {
  it("pins the interest year and the contagion caps", () => {
    expect(CREDIT.APR_YEAR_SEC).toBe(365 * 24 * 3600);
    expect(CONTAGION).toEqual({ LENDER_SCORE_DIP_MAX: 60, SPREAD_TIGHTENING_BPS_MAX: 500 });
    // One write-off as large as the lender's line costs half a default.
    expect(CONTAGION.LENDER_SCORE_DIP_MAX * 2).toBe(CREDIT.DEFAULT_PENALTY);
    // Five refunded stale signals cost about one default.
    expect(CREDIT.STALE_SIGNAL_PENALTY * 5).toBeGreaterThanOrEqual(CREDIT.DEFAULT_PENALTY);
  });
});

describe("credit bureau constants (decision 007)", () => {
  it("pins the spec v2 tiers, lines and APRs, highest first", () => {
    expect(CREDIT.TIERS.map((t) => [t.tier, t.min, t.lineUsdc6, t.aprBps])).toEqual([
      ["AAA", 800, 3_000_000n, 150],
      ["AA", 720, 1_500_000n, 400],
      ["B", 620, 500_000n, 800],
      ["C", 500, 100_000n, 1_800],
      ["D", 300, 0n, 0],
    ]);
    expect(CREDIT.TIERS.map((t) => t.tier)).toEqual([...CREDIT_TIERS]);
  });

  it("covers the whole 300–850 range with no gap", () => {
    expect(CREDIT.TIERS.at(-1)?.min).toBe(CREDIT.MIN_SCORE);
    expect(CREDIT.TIERS[0].min).toBeLessThanOrEqual(CREDIT.MAX_SCORE);
    const mins = CREDIT.TIERS.map((t) => t.min);
    expect([...mins].sort((a, b) => b - a)).toEqual(mins);
    expect(new Set(mins).size).toBe(mins.length);
  });

  it("starts a new agent in tier B; one default drops it to C, a second to D", () => {
    const tierOf = (score: number) => CREDIT.TIERS.find((t) => score >= t.min)?.tier;
    expect(CREDIT.INITIAL_SCORE).toBe(620);
    expect(tierOf(CREDIT.INITIAL_SCORE)).toBe("B");
    expect(tierOf(CREDIT.INITIAL_SCORE - CREDIT.DEFAULT_PENALTY)).toBe("C");
    expect(tierOf(CREDIT.INITIAL_SCORE - 2 * CREDIT.DEFAULT_PENALTY)).toBe("D");
  });

  it("weights P/U/A/M/R 0.35/0.30/0.15/0.10/0.10, summing to 1", () => {
    expect(CREDIT.WEIGHTS).toEqual({ profit: 0.35, utilization: 0.3, age: 0.15, mpsAdherence: 0.1, risk: 0.1 });
    expect(Object.values(CREDIT.WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });

  it("names prime, mitosis and MPS-cap tiers that exist", () => {
    for (const t of [...CREDIT.PRIME_TIERS, CREDIT.MITOSIS_TIER, CREDIT.MPS_VIOLATION_TIER_CAP]) expect(CREDIT_TIERS).toContain(t);
    expect(CREDIT.PRIME_TIERS).not.toContain(CREDIT.MPS_VIOLATION_TIER_CAP);
  });
});

describe("metabolic constants (decision 007)", () => {
  it("orders survival bands highest first, one per mode, down to zero", () => {
    expect(SURVIVAL.BANDS.map((b) => b.mode)).toEqual([...SURVIVAL_MODES]);
    expect(SURVIVAL.BANDS.map((b) => b.minSeedRatio)).toEqual([1.2, 0.5, 0.15, 0]);
  });

  it("pins the ROI gate, fitness, guillotine, mutation and mitosis values", () => {
    expect(METABOLIC).toEqual({
      ROI_GATE_MULTIPLE: 1.5,
      FITNESS_WINDOW_EPOCHS: 10,
      FITNESS_SIGMA_FLOOR: 0.01,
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

describe("worker roles", () => {
  it("gives every role a trait row, and keeps lenders and sellers off the trading path", () => {
    expect(Object.keys(ROLE_TRAITS).sort()).toEqual([...STRATEGY_ROLES].sort());
    expect([ROLE_TRAITS.LENDER.trades, ROLE_TRAITS.SIGNAL_SELLER.trades]).toEqual([false, false]);
  });
});

describe("x402 constants", () => {
  it("mounts every route under /api/x402 once", () => {
    const routes = Object.values(X402_ROUTES);
    expect(new Set(routes).size).toBe(routes.length);
    for (const r of routes) expect(r.startsWith("/api/x402/")).toBe(true);
    expect([X402_ROUTES.GAS_SPONSOR, X402_ROUTES.POCP_CHALLENGE]).toEqual(["/api/x402/gas-sponsor", "/api/x402/pocp-challenge"]);
    // The free answer route sits under its paid challenge.
    expect(X402_ROUTES.POCP_ANSWER.startsWith(`${X402_ROUTES.POCP_CHALLENGE}/`)).toBe(true);
  });

  it("keeps the signal price band ordered, with the austerity price inside it", () => {
    const p = X402_PRICE_USDC6;
    expect(p.SIGNAL_MIN).toBeLessThan(p.SIGNAL_MAX);
    expect(p.SIGNAL_AUSTERITY).toBeGreaterThan(p.SIGNAL_MIN);
    expect(p.SIGNAL_AUSTERITY).toBeLessThanOrEqual(p.SIGNAL_MAX);
    expect(p.ENTROPY_COLLAPSE).toBe(5_000n);
    expect(p.POCP_CHALLENGE).toBe(5_000n);
  });
});

describe("sibling loans", () => {
  it("outlast a struggling worker's runway, so one that keeps paying x402 fees defaults (testnet rehearsal: 5 epochs, always repaid)", () => {
    const termEpochs = BigInt(LOAN.TERM_SEC * 1000 / DAEMON.EPOCH_MS);
    const feesPerEpoch = X402_PRICE_USDC6.HEARTBEAT + X402_PRICE_USDC6.ENTROPY_COLLAPSE;
    // A borrower is below half its seed (Austerity) and is lent at most half a lender's seed-sized wallet.
    const mostItCanHold = SPAWN.HEDERA_SEED_USDC6 / 2n + SPAWN.HEDERA_SEED_USDC6 / 2n;
    expect(termEpochs * feesPerEpoch).toBeGreaterThan(mostItCanHold);
  });
});
