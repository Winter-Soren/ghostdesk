import { describe, expect, it } from "vitest";
import { WOTS } from "./constants";
import { AgentGenome, AgentStatus, ContagionEvent, HcsLedgerMessage, SystemOneDecision, TradeProposal, WotsRelayRequest, WsEvent } from "./schemas";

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
const base = { v: 1, ts: 1_765_000_000, agentId: 7 } as const;

const proposal = {
  agentId: 7, brain: "SYSTEM_ONE", action: "BACKRUN", sizeBps: 2_500, pWin: 0.71,
  spendAmountUsdc: "500000", expectedProfitUsdc: "12000", costUsdc: "1500",
  toxicityScore: 38, mpsCommitmentHash: HASH, target: ADDR, leafIndex: 5,
} as const;

const contagion = { lenderAgentId: 2, writtenOffUsdc: "250000", lenderScoreBefore: 780, lenderScoreAfter: 745, spreadTighteningBps: 50 } as const;

/** One valid example per spec v2 ledger type (decision 007). */
const v2Ledger = [
  { ...base, type: "GENESIS", vaultRoot: HASH, minEntropyBits: 1024 },
  { ...base, type: "LOAN_OPENED", lenderAgentId: 2, principalUsdc: "250000", aprBps: 400, maturity: 1_765_000_600, scheduleId: "0.0.5005", hederaTx: "0.0.42@1765000000.000000001" },
  { ...base, type: "LOAN_REPAID", lenderAgentId: 2, scheduleId: "0.0.5005", repaidUsdc: "251000", hederaTx: "0.0.42@1765000600.000000001" },
  { ...base, type: "LOAN_DEFAULTED", lenderAgentId: 2, scheduleId: "0.0.5005", outstandingUsdc: "250000" },
  { ...base, type: "LUDERS_REFUND", route: "/api/x402/entropy-collapse", payer: "0.0.9001", refundedUsdc: "0", deltaS: 0, hederaTx: null },
  { ...base, type: "HALLUCINATION_BLOCKED", brain: "SYSTEM_TWO", failedChecks: ["ROI_GATE", "LEAF_CAP"] },
  { ...base, type: "POCP_RESULT", targetTier: "AA", passed: true, latencyMs: 41 },
  { ...base, type: "GAS_CREDIT", chain: "HEDERA", feeUsdc: "1000", sponsoredTx: "0.0.42@1765000000.000000002" },
  { ...base, type: "CONTAGION", ...contagion },
] as const;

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

  it("round-trips every v2 ledger type", () => {
    for (const msg of v2Ledger) expect(HcsLedgerMessage.parse(msg)).toEqual(msg);
  });

  it("fits every v2 ledger example in one 1024-byte HCS message", () => {
    for (const msg of v2Ledger) expect(new TextEncoder().encode(JSON.stringify(msg)).length).toBeLessThan(1024);
  });

  it("rejects a blocked hallucination with no failed check", () => {
    expect(HcsLedgerMessage.safeParse({ ...base, type: "HALLUCINATION_BLOCKED", brain: "SYSTEM_ONE", failedChecks: [] }).success).toBe(false);
  });

  it("requires the vault root on spawn and accepts the new live events", () => {
    const spawned = { type: "AGENT_SPAWNED", agentId: 7, ensName: "backrun-g0.ghostdesk.eth", genome };
    expect(WsEvent.safeParse(spawned).success).toBe(false);
    expect(WsEvent.safeParse({ ...spawned, vaultRoot: HASH }).success).toBe(true);
    for (const e of [
      { type: "AGENT_BALANCE", agentId: 7, hederaUsdc: "1500000", vaultUsdc: "250000" },
      { type: "LUDERS_QUERY", agentId: 7, deltaS: 0.31, isStaleSlaViolation: false },
      { type: "IL_RESERVE", ts: 1_765_000_000, reserveUsdc: "42000" },
      { type: "RFQ", rfqId: "whale-1", outcome: "AWARDED", quotes: 2, agentId: 3, edgeBps: 40 },
      { type: "RFQ", rfqId: "whale-2", outcome: "FALLBACK", quotes: 0, agentId: null, edgeBps: null },
    ]) expect(WsEvent.parse(e)).toEqual(e);
  });

  it("names the four agent statuses", () => {
    expect(AgentStatus.options).toEqual(["ACTIVE", "CLONE_FROZEN", "DEFAULTED", "TERMINATED"]);
  });
});

describe("WotsRelayRequest", () => {
  const relay = {
    intent: { agentId: 7, leafIndex: 5, target: ADDR, spendAmount: "500000", minProfit: "1", deadline: 1_765_000_600, data: "0x", intentHash: HASH },
    policy: { maxSpendUsdc: "500000", allowedTarget: ADDR, expiry: 1_765_003_600 },
    signature: `0x${"ef".repeat(WOTS.SIG_BYTES)}`,
    proof: Array.from({ length: WOTS.TREE_HEIGHT }, () => HASH),
  };

  it("round-trips a relay request", () => {
    expect(WotsRelayRequest.parse(relay)).toEqual(relay);
  });

  it("rejects a short signature and a proof of the wrong depth", () => {
    expect(WotsRelayRequest.safeParse({ ...relay, signature: `0x${"ef".repeat(WOTS.SIG_BYTES - 1)}` }).success).toBe(false);
    expect(WotsRelayRequest.safeParse({ ...relay, proof: relay.proof.slice(1) }).success).toBe(false);
  });
});
