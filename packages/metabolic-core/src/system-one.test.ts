import { SystemOneDecision, X402_PRICE_USDC6, type MpsRisk } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { routeDecision, ruleSystemOne, type SystemOneOutput } from "./system-one";

const hash = `0x${"00".repeat(32)}` as const;
const mps = (toxicityScore: number, recommendedAction: MpsRisk["recommendedAction"]): MpsRisk => ({ toxicityScore, recommendedAction, mpsCommitmentHash: hash });
const genome = { riskAppetite: 0.5, toxicityThreshold: 30 };
const calm = { preCrashAlert: false };
const decide = (m: MpsRisk, entropy = calm) => ruleSystemOne.decide({ mps: m, entropy, genome });

describe("rule System-1", () => {
  it("maps the MPS bands to typed, schema-valid decisions", async () => {
    const halt = await decide(mps(90, "HALT_AND_REBATE_95"));
    const hedge = await decide(mps(60, "HEDGE_ONLY"));
    const backrun = await decide(mps(10, "ALLOW_AGGRESSIVE"));
    expect([halt, hedge, backrun].map((o) => [o.decision.action, o.decision.sizeBps])).toEqual([
      ["PASS", 0],
      ["HEDGE", 2_500], // band max 0.5 × appetite 0.5
      ["BACKRUN", 5_000], // band max 1 × appetite 0.5
    ]);
    for (const o of [halt, hedge, backrun]) expect(SystemOneDecision.parse(o.decision)).toEqual(o.decision);
  });

  it("hedges below the aggressive band once toxicity reaches the genome's own threshold", async () => {
    expect((await decide(mps(30, "ALLOW_AGGRESSIVE"))).decision.action).toBe("HEDGE");
    expect((await decide(mps(29, "ALLOW_AGGRESSIVE"))).decision.action).toBe("BACKRUN");
  });

  it("is a coin flip on a band edge and sure 10 points away", async () => {
    expect((await decide(mps(45, "HEDGE_ONLY"))).decision.confidence).toBe(0.5);
    expect((await decide(mps(40, "ALLOW_AGGRESSIVE"))).decision.confidence).toBe(0.75);
    expect((await decide(mps(10, "ALLOW_AGGRESSIVE"))).decision.confidence).toBe(1);
  });

  it("abstains from trading into a pre-crash alert, but not from passing", async () => {
    expect((await decide(mps(10, "ALLOW_AGGRESSIVE"), { preCrashAlert: true })).abstain).toBe(true);
    expect((await decide(mps(90, "HALT_AND_REBATE_95"), { preCrashAlert: true })).abstain).toBe(false);
  });
});

describe("escalation router", () => {
  const llm = X402_PRICE_USDC6.LLM_FRONTIER;
  const out = (confidence: number, abstain = false): SystemOneOutput => ({ decision: { action: "BACKRUN", confidence, sizeBps: 5_000 }, abstain });

  it("keeps a confident System-1 decision", () => {
    expect(routeDecision(out(0.9), "HOMEOSTASIS", 100_000n, llm)).toEqual({ brain: "SYSTEM_ONE", decision: out(0.9).decision });
  });

  it("escalates when unsure or abstaining, if the mode and the ROI gate allow the LLM", () => {
    expect(routeDecision(out(0.6), "HOMEOSTASIS", 100_000n, llm).brain).toBe("SYSTEM_TWO");
    expect(routeDecision(out(0.9, true), "APEX_PREDATOR", 100_000n, llm).brain).toBe("SYSTEM_TWO");
  });

  it("fails closed to PASS when it may not or should not pay for the LLM", () => {
    const pass = { brain: "SYSTEM_ONE", decision: { action: "PASS", confidence: 1, sizeBps: 0 } };
    expect(routeDecision(out(0.6), "AUSTERITY", 100_000n, llm)).toEqual(pass);
    expect(routeDecision(out(0.6), "HIBERNATION", 100_000n, llm)).toEqual(pass);
    // 0.6 · 10,000 = 6,000 < 1.5 · 8,000: the trade is not worth an LLM call.
    expect(routeDecision(out(0.6), "HOMEOSTASIS", 10_000n, llm)).toEqual(pass);
  });
});
