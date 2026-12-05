import { CREDIT, MarketState, MockQuantumCore, POCP } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { seededRng } from "./mutation";
import { gateUpgrade, gradePocp, pocpChallenge, pocpExpected, type PocpAnswer } from "./pocp";

const quantum = new MockQuantumCore();
const T0 = 1_000_000;
const challenge = (seed = 7) => pocpChallenge(seededRng(seed), T0);
const answerTo = async (c = challenge()): Promise<PocpAnswer> => {
  const { recommendedAction, mpsCommitmentHash } = await pocpExpected(c, quantum);
  return { recommendedAction, mpsCommitmentHash };
};

describe("PoCP challenge", () => {
  it("is a schema-valid market, reproducible from its seed and different across seeds", () => {
    for (let seed = 0; seed < 50; seed++) {
      const c = challenge(seed);
      expect(MarketState.parse(c.market)).toEqual(c.market);
      expect(c.swapSizeNorm).toBeGreaterThanOrEqual(0);
      expect(c.swapSizeNorm).toBeLessThan(1);
    }
    expect(challenge(1)).toEqual(challenge(1));
    expect(challenge(1).market).not.toEqual(challenge(2).market);
  });
});

describe("PoCP grader", () => {
  it("passes the right answer at the deadline and fails it one millisecond late", async () => {
    const c = challenge();
    const a = await answerTo(c);
    expect(await gradePocp(c, a, T0 + POCP.DEADLINE_MS, quantum)).toEqual({ passed: true, latencyMs: POCP.DEADLINE_MS });
    expect((await gradePocp(c, a, T0 + POCP.DEADLINE_MS + 1, quantum)).passed).toBe(false);
  });

  it("fails a wrong hash, a wrong posture, a replayed answer and a clock that runs backwards", async () => {
    const c = challenge();
    const a = await answerTo(c);
    const other = a.recommendedAction === "HEDGE_ONLY" ? "ALLOW_AGGRESSIVE" : "HEDGE_ONLY";
    const fails = [
      [{ ...a, mpsCommitmentHash: `0x${"11".repeat(32)}` }, T0],
      [{ ...a, recommendedAction: other }, T0],
      [await answerTo(challenge(8)), T0],
      [a, T0 - 1],
    ] as const;
    for (const [answer, at] of fails) expect((await gradePocp(c, answer, at, quantum)).passed).toBe(false);
  });
});

describe("upgrade gate", () => {
  const [AAA, AA, B] = CREDIT.TIERS.map((t) => t.min);
  it("stops an unproven agent one point below the next Prime tier", () => {
    expect(gateUpgrade(B!, 840, false)).toBe(AA! - 1);
    expect(gateUpgrade(AA!, 840, false)).toBe(AAA! - 1);
  });
  it("lets a proven agent through, and never blocks moves within a held tier, below Prime or down", () => {
    expect(gateUpgrade(B!, 840, true)).toBe(840);
    expect(gateUpgrade(AAA!, 850, false)).toBe(850);
    expect(gateUpgrade(500, 700, false)).toBe(700);
    expect(gateUpgrade(AAA!, 600, false)).toBe(600);
  });
  it("rejects a non-integer score", () => {
    expect(() => gateUpgrade(B!, Number.NaN, true)).toThrow(/integer/);
  });
});
