import type { SystemOne } from "@ghostdesk/metabolic-core";
import { BUDGET, MockQuantumCore, type AgentGenome, type AgentStatus, type EntropyReport, type HcsLedgerMessage } from "@ghostdesk/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { Fleet, FleetFullError } from "../src/fleet";
import { marketAtStress } from "../src/market";
import { WorkerRuntime, type WorkerPorts } from "../src/worker";

const HOOK = "0xcA2F45f103d12CCF69F59a35A5D620936dc989c5";
const SEED = 10_000_000n;
const LEAF_CAP = 2_000_000n;
const quantum = new MockQuantumCore();
let calm: EntropyReport;
beforeAll(async () => {
  calm = await quantum.marketEntropy(marketAtStress(0));
});

const genome = (role: AgentGenome["role"]): AgentGenome => ({
  version: 1, role, label: `${role.toLowerCase().replace("_", "-")}-g1`, generation: 1, parentAgentId: null,
  params: { riskAppetite: 0.5, toxicityThreshold: 70, maxSlippageBps: 50, maxSpendUsdcPerLeaf: String(LEAF_CAP), heartbeatMs: 5_000 },
});
const systemOne = (confidence: number, abstain = false): SystemOne => ({
  decide: async () => ({ decision: { action: "BACKRUN", confidence, sizeBps: 2_000 }, abstain }),
});

function rig(role: AgentGenome["role"], opts: { confidence?: number; balance?: bigint; operating?: bigint; status?: AgentStatus; systemTwo?: "BACKRUN" | "PASS" | null; roomUsdc6?: bigint } = {}) {
  const log: HcsLedgerMessage[] = [];
  const executed: unknown[] = [];
  const calls = { heartbeats: 0, systemTwo: 0 };
  let now = 1_000;
  const ports: WorkerPorts = {
    quantum,
    systemOne: systemOne(opts.confidence ?? 0.95),
    buySystemTwo: async () => {
      calls.systemTwo++;
      const a = opts.systemTwo === undefined ? "BACKRUN" : opts.systemTwo;
      return a === null ? null : { action: a, confidence: 0.9, sizeBps: 1_000 };
    },
    payHeartbeat: async () => (calls.heartbeats++, now + 60),
    firewall: {
      quantum,
      agentStatus: async () => opts.status ?? "ACTIVE",
      leafPolicy: async () => ({ maxSpendUsdc: String(LEAF_CAP), allowedTarget: HOOK, expiry: now + 3_600 }),
    },
    vaultBalanceUsdc6: async () => opts.balance ?? SEED,
    operatingBalanceUsdc6: async () => opts.operating ?? SEED,
    backrunRoomUsdc6: async (max) => opts.roomUsdc6 ?? max,
    execute: async (p) => void executed.push(p),
    log: async (m) => void log.push(m),
    nowSec: () => now,
  };
  const worker = new WorkerRuntime({ agentId: 5, genome: genome(role), operatingSeedUsdc6: SEED, target: HOOK, leafCapUsdc6: LEAF_CAP }, ports, 0, 64);
  return { worker, log, executed, calls, advance: (s: number) => (now += s) };
}

describe("WorkerRuntime: one runtime, behaviour from the genome", () => {
  it("keeps its own lease paid (once per lease), whatever its role", async () => {
    const r = rig("LENDER");
    expect(await r.worker.tick(calm, marketAtStress(0))).toEqual({ kind: "IDLE", why: "ROLE" });
    await r.worker.tick(calm, marketAtStress(0));
    expect(r.calls.heartbeats).toBe(1);
    r.advance(61);
    await r.worker.tick(calm, marketAtStress(0));
    expect(r.calls.heartbeats).toBe(2);
  });

  it("a confident BACKRUN passes Stage 2 and spends one leaf, capped by the leaf policy", async () => {
    const r = rig("BACKRUN");
    const out = await r.worker.tick(calm, marketAtStress(0));
    expect(out.kind).toBe("EXECUTED");
    if (out.kind !== "EXECUTED") return;
    expect([out.proposal.brain, out.proposal.leafIndex, out.proposal.spendAmountUsdc]).toEqual(["SYSTEM_ONE", 0, "2000000"]);
    expect(r.worker.nextLeafIndex).toBe(1);
    expect(r.calls.systemTwo).toBe(0);
  });

  it("Stage 2 blocks a non-ACTIVE agent: HALLUCINATION_BLOCKED on HCS, no execution, the leaf is kept", async () => {
    const r = rig("HIGH_BETA", { status: "DEFAULTED" });
    expect(await r.worker.tick(calm, marketAtStress(0))).toEqual({ kind: "BLOCKED", failedChecks: ["ENS_STATUS"] });
    expect(r.log.map((m) => m.type)).toEqual(["HALLUCINATION_BLOCKED"]);
    expect([r.executed.length, r.worker.nextLeafIndex]).toEqual([0, 0]);
  });

  it("an unsure System-1 buys System-2 while the agent can afford it, and fails closed to PASS in AUSTERITY (a dry operating wallet, however full the vault)", async () => {
    const rich = rig("BACKRUN", { confidence: 0.55 });
    const out = await rich.worker.tick(calm, marketAtStress(0));
    expect([out.kind, rich.calls.systemTwo]).toEqual(["EXECUTED", 1]);
    if (out.kind === "EXECUTED") expect(out.proposal.brain).toBe("SYSTEM_TWO");

    const poor = rig("BACKRUN", { confidence: 0.55, operating: SEED / 5n });
    expect(await poor.worker.tick(calm, marketAtStress(0))).toEqual({ kind: "PASS", brain: "SYSTEM_ONE" });
    expect(poor.calls.systemTwo).toBe(0);
  });

  it("System-2 selling nothing (no upstream, Eco mode) means PASS", async () => {
    const r = rig("BACKRUN", { confidence: 0.55, systemTwo: null });
    expect(await r.worker.tick(calm, marketAtStress(0))).toEqual({ kind: "PASS", brain: "SYSTEM_TWO" });
  });

  it("CALM_MM sits out a pre-crash alert; a broke or leafless worker idles", async () => {
    expect(await rig("CALM_MM").worker.tick({ ...calm, preCrashAlert: true }, marketAtStress(1))).toEqual({ kind: "IDLE", why: "CALM_ONLY" });
    expect(await rig("BACKRUN", { balance: 0n }).worker.tick(calm, marketAtStress(0))).toEqual({ kind: "IDLE", why: "BROKE" });
    const spent = rig("BACKRUN");
    spent.worker.nextLeafIndex = 64;
    expect(await spent.worker.tick(calm, marketAtStress(0))).toEqual({ kind: "IDLE", why: "NO_LEAVES" });
  });

  it("never spends past the route's profitable room", async () => {
    const out = await rig("BACKRUN", { roomUsdc6: 700_000n }).worker.tick(calm, marketAtStress(0));
    expect(out.kind === "EXECUTED" && out.proposal.spendAmountUsdc).toBe("700000");
  });

  it("a trader holds on a closed gap before buying System-2 or spending a leaf", async () => {
    const closed = rig("BACKRUN", { confidence: 0.5, roomUsdc6: 0n });
    expect(await closed.worker.tick(calm, marketAtStress(0))).toEqual({ kind: "IDLE", why: "NO_GAP" });
    expect([closed.calls.systemTwo, closed.executed.length, closed.worker.nextLeafIndex]).toEqual([0, 0, 0]);
  });
});

describe("Fleet", () => {
  it(`holds at most ${BUDGET.MAX_CONCURRENT_WORKERS} workers and ignores a duplicate add`, () => {
    const fleet = new Fleet();
    const make = (agentId: number) => ({ id: { agentId } }) as WorkerRuntime;
    for (let i = 1; i <= BUDGET.MAX_CONCURRENT_WORKERS; i++) fleet.add(make(i));
    fleet.add(make(1));
    expect(() => fleet.add(make(99))).toThrow(FleetFullError);
    fleet.remove(1);
    expect(fleet.hasRoom()).toBe(true);
  });
});
