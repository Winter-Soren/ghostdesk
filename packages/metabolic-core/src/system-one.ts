// System-1 → System-2 dual brain (decision 007 §3). System-1 sits behind a port; the default is a deterministic rule
// model on the Rust MPS action bands ($0, microseconds). Escalation never rests on raw confidence alone.
import {
  MPS_BANDS,
  REBATE,
  SYSTEM_ONE,
  type EntropyReport,
  type MpsRisk,
  type AgentGenome,
  type SystemOneDecision,
} from "@ghostdesk/shared";
import { passesRoiGate, type SurvivalMode } from "./survival";

export interface SystemOneInput {
  mps: MpsRisk;
  entropy: Pick<EntropyReport, "preCrashAlert">;
  genome: Pick<AgentGenome["params"], "riskAppetite" | "toxicityThreshold">;
}

export interface SystemOneOutput {
  decision: SystemOneDecision;
  /** The model declines to decide (e.g. a herding crash it was not built for); the router must not trust it. */
  abstain: boolean;
}

/** The port: the rule model below, or an optional Laya sidecar adapter (M3.19), behind the same shape. */
export interface SystemOne {
  decide(input: SystemOneInput): Promise<SystemOneOutput>;
}

const band = (action: MpsRisk["recommendedAction"]) => MPS_BANDS.find((b) => b.action === action) ?? MPS_BANDS[0];

/**
 * HALT → PASS; HEDGE_ONLY → HEDGE; ALLOW_AGGRESSIVE → BACKRUN unless toxicity reaches the genome's own threshold.
 * Size is the band's max aggression scaled by risk appetite. Confidence grows with distance from the nearest band
 * edge: a score sitting on an edge is a coin flip. It abstains from trading into a pre-crash alert.
 */
export const ruleSystemOne: SystemOne = {
  async decide({ mps, entropy, genome }) {
    const b = band(mps.recommendedAction);
    const action =
      b.action === "HALT_AND_REBATE_95" ? "PASS" : b.action === "HEDGE_ONLY" || mps.toxicityScore >= genome.toxicityThreshold ? "HEDGE" : "BACKRUN";
    const edges = MPS_BANDS.map((x) => x.minToxicity).filter((m) => m > 0);
    const distance = Math.min(...edges.map((e) => Math.abs(mps.toxicityScore - e)));
    const confidence = 0.5 + 0.5 * Math.min(1, distance / SYSTEM_ONE.FULL_CONFIDENCE_BAND_DISTANCE);
    const sizeBps = action === "PASS" ? 0 : Math.round(b.maxBidAggression * genome.riskAppetite * REBATE.BPS_DENOMINATOR);
    return { decision: { action, confidence, sizeBps }, abstain: entropy.preCrashAlert && action !== "PASS" };
  },
};

export type Route = { brain: "SYSTEM_ONE"; decision: SystemOneDecision } | { brain: "SYSTEM_TWO" };

const PASS: SystemOneDecision = { action: "PASS", confidence: 1, sizeBps: 0 };

/**
 * Escalate to the System-2 LLM when System-1 abstains or is unsure, but only if the agent's survival mode allows LLM
 * spend and the trade's expected value clears the ROI gate against the LLM's price. Otherwise an unsure System-1
 * fails closed to PASS.
 */
export function routeDecision(
  out: SystemOneOutput,
  mode: SurvivalMode,
  expectedProfitUsdc6: bigint,
  llmCostUsdc6: bigint,
): Route {
  const unsure = out.abstain || out.decision.confidence < SYSTEM_ONE.ESCALATE_BELOW_CONFIDENCE;
  if (!unsure) return { brain: "SYSTEM_ONE", decision: out.decision };
  const mayPay = mode === "APEX_PREDATOR" || mode === "HOMEOSTASIS";
  if (mayPay && passesRoiGate(out.decision.confidence, expectedProfitUsdc6, llmCostUsdc6)) return { brain: "SYSTEM_TWO" };
  return { brain: "SYSTEM_ONE", decision: PASS };
}
