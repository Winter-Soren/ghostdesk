// Stage-2 policy firewall: every proposal, from System-1 or System-2, passes these checks before a WOTS+ leaf is
// signed. Deterministic code, no solver (decision 008).
import {
  REBATE,
  type AgentStatus,
  type HcsLedgerMessage,
  type IQuantumCore,
  type LeafPolicy,
  type TradeProposal,
} from "@ghostdesk/shared";
import { passesRoiGate } from "./survival";

type HallucinationBlocked = Extract<HcsLedgerMessage, { type: "HALLUCINATION_BLOCKED" }>;
export type PolicyCheck = HallucinationBlocked["failedChecks"][number];

/** What the firewall needs from outside: the quantum core, ENS and the agent's WOTS+ leaf book. */
export interface FirewallPorts {
  quantum: Pick<IQuantumCore, "verifyMpsAdherence">;
  /** The agent's ENS `agent-status` record (5 s TTL, M4.3). */
  agentStatus(agentId: number): Promise<AgentStatus>;
  /** The policy behind an unburned leaf, or null if the leaf is burned or unknown. */
  leafPolicy(agentId: number, leafIndex: number): Promise<LeafPolicy | null>;
}

export type FirewallVerdict = { approved: true } | { approved: false; failedChecks: [PolicyCheck, ...PolicyCheck[]] };

/**
 * Runs every check (not just until the first failure), so a block names everything that was wrong. A PASS proposal
 * spends nothing and is always approved. `p` must already be parsed with `TradeProposal` at the boundary.
 */
export async function stage2Firewall(p: TradeProposal, nowSec: number, ports: FirewallPorts): Promise<FirewallVerdict> {
  if (p.action === "PASS") return { approved: true };
  const spend = BigInt(p.spendAmountUsdc);
  const [mpsOk, status, leaf] = await Promise.all([
    ports.quantum.verifyMpsAdherence(p.toxicityScore, p.sizeBps / REBATE.BPS_DENOMINATOR),
    ports.agentStatus(p.agentId),
    ports.leafPolicy(p.agentId, p.leafIndex),
  ]);
  const failed: PolicyCheck[] = [];
  if (!passesRoiGate(p.pWin, BigInt(p.expectedProfitUsdc), BigInt(p.costUsdc))) failed.push("ROI_GATE");
  if (!mpsOk) failed.push("MPS_BOUND");
  if (status !== "ACTIVE") failed.push("ENS_STATUS");
  const leafOk =
    leaf !== null &&
    spend <= BigInt(leaf.maxSpendUsdc) &&
    leaf.allowedTarget.toLowerCase() === p.target.toLowerCase() &&
    nowSec <= leaf.expiry;
  if (!leafOk) failed.push("LEAF_CAP");
  const [first, ...rest] = failed;
  return first === undefined ? { approved: true } : { approved: false, failedChecks: [first, ...rest] };
}

/** The HCS record of a blocked proposal. */
export function hallucinationBlocked(p: TradeProposal, failedChecks: [PolicyCheck, ...PolicyCheck[]], ts: number): HallucinationBlocked {
  return { v: 1, ts, agentId: p.agentId, type: "HALLUCINATION_BLOCKED", brain: p.brain, failedChecks };
}
