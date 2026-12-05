import { describe, expect, it } from "vitest";
import { AgentGenome, AgentStatus, ContagionEvent, HcsLedgerMessage, SystemOneDecision, TradeProposal } from "./schemas";

const genome = {
  version: 1, role: "BACKRUN", label: "backrun-g0", generation: 0, parentAgentId: null,
  params: { riskAppetite: 0.4, toxicityThreshold: 70, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "50000", heartbeatMs: 60000 },
} as const;

describe("schemas", () => {
  it("round-trips a genome and rejects an unknown role", () => {
    expect(AgentGenome.parse(genome)).toEqual(genome);
    expect(AgentGenome.safeParse({ ...genome, role: "ARB" }).success).toBe(false);
  });

  it("discriminates HCS ledger messages", () => {
    const msg = { v: 1, ts: 1, agentId: 1, type: "SPAWN", ensName: "backrun-g0.ghostdesk.eth", hederaAccount: "0.0.1234", genome };
    expect(HcsLedgerMessage.parse(msg).type).toBe("SPAWN");
    expect(HcsLedgerMessage.safeParse({ ...msg, type: "NOPE" }).success).toBe(false);
  });
});

const HASH = `0x${"ab".repeat(32)}`;
const ADDR = `0x${"cd".repeat(20)}`;

const proposal = {
  agentId: 7, brain: "SYSTEM_ONE", action: "BACKRUN", sizeBps: 2_500, pWin: 0.71,
  spendAmountUsdc: "500000", expectedProfitUsdc: "12000", costUsdc: "1500",
  toxicityScore: 38, mpsCommitmentHash: HASH, target: ADDR, leafIndex: 5,
} as const;

const contagion = { lenderAgentId: 2, writtenOffUsdc: "250000", lenderScoreBefore: 780, lenderScoreAfter: 745, spreadTighteningBps: 50 } as const;

describe("spec v2 schemas", () => {
  it("round-trips a trade proposal and a System-1 decision", () => {
    expect(TradeProposal.parse(proposal)).toEqual(proposal);
    const decision = { action: "HEDGE", confidence: 0.64, sizeBps: 1_000 } as const;
    expect(SystemOneDecision.parse(decision)).toEqual(decision);
  });

  it("rejects proposals the firewall could not reason about", () => {
    expect(TradeProposal.safeParse({ ...proposal, pWin: 1.2 }).success).toBe(false);
    expect(TradeProposal.safeParse({ ...proposal, sizeBps: 10_001 }).success).toBe(false);
    expect(TradeProposal.safeParse({ ...proposal, spendAmountUsdc: "-1" }).success).toBe(false);
    expect(TradeProposal.safeParse({ ...proposal, leafIndex: 64 }).success).toBe(false);
    expect(SystemOneDecision.safeParse({ action: "YOLO", confidence: 0.9, sizeBps: 1 }).success).toBe(false);
  });

  it("keeps contagion scores inside 300–850", () => {
    const event = { borrowerAgentId: 7, ...contagion };
    expect(ContagionEvent.parse(event)).toEqual(event);
    expect(ContagionEvent.safeParse({ ...event, lenderScoreAfter: 299 }).success).toBe(false);
  });

  it("names the four agent statuses", () => {
    expect(AgentStatus.options).toEqual(["ACTIVE", "CLONE_FROZEN", "DEFAULTED", "TERMINATED"]);
  });
});
