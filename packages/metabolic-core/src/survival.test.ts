import { describe, expect, it } from "vitest";
import { passesRoiGate, survivalMode } from "./survival";

describe("ROI gate", () => {
  it("pays for compute only when p_win · E[ΔΠ] beats 1.5 × cost", () => {
    // 0.5 · 3,000 = 1,500 = 1.5 · 1,000: equal is not enough.
    expect(passesRoiGate(0.5, 3_000n, 1_000n)).toBe(false);
    expect(passesRoiGate(0.5, 3_002n, 1_000n)).toBe(true);
    expect(passesRoiGate(1, 0n, 0n)).toBe(false);
    expect(passesRoiGate(0, 10n ** 12n, 1n)).toBe(false);
  });

  it("rejects a p_win outside 0..1", () => {
    expect(() => passesRoiGate(1.2, 1n, 1n)).toThrow(/pWin/);
    expect(() => passesRoiGate(Number.NaN, 1n, 1n)).toThrow(/pWin/);
  });
});

describe("survival modes", () => {
  const seed = 1_000_000n;
  it("enters each band at its lower edge", () => {
    const mode = (b: bigint) => survivalMode(b, seed);
    expect([1_200_000n, 1_199_999n, 500_000n, 499_999n, 150_000n, 149_999n, 0n].map(mode)).toEqual([
      "APEX_PREDATOR",
      "HOMEOSTASIS",
      "HOMEOSTASIS",
      "AUSTERITY",
      "AUSTERITY",
      "HIBERNATION",
      "HIBERNATION",
    ]);
  });

  it("fails loud on a zero seed and hibernates a negative balance", () => {
    expect(() => survivalMode(1n, 0n)).toThrow(/seed/);
    expect(survivalMode(-1n, seed)).toBe("HIBERNATION");
  });
});
