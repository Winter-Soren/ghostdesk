import { HcsLedgerMessage, MockQuantumCore, type AgentStatus, type LeafPolicy, type TradeProposal } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { hallucinationBlocked, stage2Firewall, type FirewallPorts } from "./firewall";

const target = `0x${"ab".repeat(20)}` as const;
const now = 1_900_000_000;
const proposal: TradeProposal = {
  agentId: 3,
  brain: "SYSTEM_TWO",
  action: "BACKRUN",
  sizeBps: 4_000, // 0.40 aggression: inside HEDGE_ONLY (≤ 0.5) and ALLOW_AGGRESSIVE
  pWin: 0.6,
  spendAmountUsdc: "40000",
  expectedProfitUsdc: "10000",
  costUsdc: "1000",
  toxicityScore: 50,
  mpsCommitmentHash: `0x${"11".repeat(32)}`,
  target,
  leafIndex: 5,
};

function ports(status: AgentStatus = "ACTIVE", leaf: LeafPolicy | null = { maxSpendUsdc: "50000", allowedTarget: target, expiry: now + 60 }): FirewallPorts {
  return { quantum: new MockQuantumCore(), agentStatus: async () => status, leafPolicy: async () => leaf };
}

describe("stage-2 policy firewall", () => {
  it("approves a proposal that passes all four checks", async () => {
    expect(await stage2Firewall(proposal, now, ports())).toEqual({ approved: true });
  });

  it("names every failed check, not just the first", async () => {
    const hallucinated = { ...proposal, pWin: 0.1, sizeBps: 9_000, toxicityScore: 90, spendAmountUsdc: "60000" };
    expect(await stage2Firewall(hallucinated, now, ports("DEFAULTED"))).toEqual({
      approved: false,
      failedChecks: ["ROI_GATE", "MPS_BOUND", "ENS_STATUS", "LEAF_CAP"],
    });
  });

  it("blocks each check on its own", async () => {
    const one = async (p: TradeProposal, f = ports()) => {
      const v = await stage2Firewall(p, now, f);
      return v.approved ? [] : v.failedChecks;
    };
    expect(await one({ ...proposal, costUsdc: "4000" })).toEqual(["ROI_GATE"]);
    expect(await one({ ...proposal, toxicityScore: 80 })).toEqual(["MPS_BOUND"]); // HALT band caps aggression at 0.15
    expect(await one(proposal, ports("CLONE_FROZEN"))).toEqual(["ENS_STATUS"]);
    expect(await one(proposal, ports("ACTIVE", null))).toEqual(["LEAF_CAP"]); // burned leaf
    expect(await one({ ...proposal, target: `0x${"cd".repeat(20)}` })).toEqual(["LEAF_CAP"]);
    expect(await one(proposal, ports("ACTIVE", { maxSpendUsdc: "50000", allowedTarget: target, expiry: now - 1 }))).toEqual(["LEAF_CAP"]);
  });

  it("lets a PASS through without spending a check", async () => {
    expect(await stage2Firewall({ ...proposal, action: "PASS", pWin: 0 }, now, ports("TERMINATED", null))).toEqual({ approved: true });
  });

  it("records a block as a schema-valid HCS message", () => {
    const msg = hallucinationBlocked(proposal, ["ROI_GATE"], now);
    expect(HcsLedgerMessage.parse(msg)).toEqual(msg);
    expect(msg).toMatchObject({ type: "HALLUCINATION_BLOCKED", brain: "SYSTEM_TWO", agentId: 3 });
  });
});
