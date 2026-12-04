import { describe, expect, it } from "vitest";
import { AgentGenome, HcsLedgerMessage } from "./schemas";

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
