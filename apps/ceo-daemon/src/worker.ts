// The one parametric WorkerRuntime (AGENTS.md §3.2): everything role-specific comes from the AgentGenome and
// ROLE_TRAITS. Each epoch a worker keeps its compute lease paid, then runs Stage 1 (System-1, escalating to a paid
// System-2 only when metabolic-core's router allows) and Stage 2 (the deterministic policy firewall) before a leaf
// may sign anything.
import type { LlmTier, SystemTwoInput } from "@ghostdesk/hedera-economy";
import { hallucinationBlocked, routeDecision, stage2Firewall, survivalMode, type FirewallPorts, type SystemOne } from "@ghostdesk/metabolic-core";
import {
  REBATE,
  ROLE_TRAITS,
  TradeProposal,
  WORKER,
  X402_PRICE_USDC6,
  type AgentGenome,
  type EntropyReport,
  type HcsLedgerMessage,
  type IQuantumCore,
  type MarketState,
  type SystemOneDecision,
} from "@ghostdesk/shared";
import type { Address } from "viem";

export interface WorkerPorts {
  quantum: Pick<IQuantumCore, "mpsRisk" | "verifyMpsAdherence">;
  systemOne: SystemOne;
  /** Buys a System-2 decision over x402 (the worker pays /api/x402/llm), or null when /llm sells nothing. */
  buySystemTwo(tier: LlmTier, input: SystemTwoInput): Promise<SystemOneDecision | null>;
  /** Pays /api/x402/heartbeat from the worker's own Hedera account; returns the new lease end (unix s). */
  payHeartbeat(): Promise<number>;
  firewall: FirewallPorts;
  /** The worker's spendable USDC in its EVM vault: trading capital its leaves may only spend on the hook. */
  vaultBalanceUsdc6(): Promise<bigint>;
  /** The worker's Hedera USDC: the operating wallet every x402 call is paid from (decision 016). */
  operatingBalanceUsdc6(): Promise<bigint>;
  /** The most profitable backrun spend up to `maxSpendUsdc6`, or 0n when none pays: read for free before anything is bought. */
  backrunRoomUsdc6(maxSpendUsdc6: bigint): Promise<bigint>;
  /** Signs the proposal with its leaf and relays it (M4.8). */
  execute(proposal: TradeProposal): Promise<void>;
  log(message: HcsLedgerMessage): Promise<void>;
  nowSec(): number;
}

export interface WorkerIdentity {
  agentId: number;
  genome: AgentGenome;
  /** What the operating wallet was seeded with; survival modes are measured against it (decision 016). */
  operatingSeedUsdc6: bigint;
  /** The hook every leaf is allowed to call. */
  target: Address;
  /** Per-leaf spend cap (the policy every leaf was built with). */
  leafCapUsdc6: bigint;
}

export type TickOutcome =
  | { kind: "IDLE"; why: "ROLE" | "CALM_ONLY" | "NO_COHERENCE" | "NO_LEAVES" | "BROKE" | "NO_GAP" }
  | { kind: "PASS"; brain: TradeProposal["brain"] }
  | { kind: "BLOCKED"; failedChecks: string[] }
  | { kind: "EXECUTED"; proposal: TradeProposal };

const IDLE_WHY: Record<Extract<TickOutcome, { kind: "IDLE" }>["why"], string> = {
  ROLE: "this role does not trade",
  CALM_ONLY: "pre-crash alert, a calm-only role stands down",
  NO_COHERENCE: "no coherence gap to read",
  NO_LEAVES: "no WOTS+ leaves left",
  BROKE: "vault is empty",
  NO_GAP: "no price gap between the pools to backrun",
};

/** A tick as one line for the console. */
export function describeTick(out: TickOutcome): { outcome: TickOutcome["kind"]; detail: string } {
  switch (out.kind) {
    case "IDLE": return { outcome: out.kind, detail: `Holding: ${IDLE_WHY[out.why]}.` };
    case "PASS": return { outcome: out.kind, detail: `Passed on the trade (${out.brain === "SYSTEM_TWO" ? "LLM" : "rules"} brain).` };
    case "BLOCKED": return { outcome: out.kind, detail: `Firewall blocked the trade: ${out.failedChecks.join(", ")}.` };
    case "EXECUTED": return { outcome: out.kind, detail: `Backrun sent on leaf ${out.proposal.leafIndex}.` };
  }
}

export class WorkerRuntime {
  leaseUntil = 0;

  constructor(
    readonly id: WorkerIdentity,
    private readonly ports: WorkerPorts,
    /** The next unburned WOTS+ leaf; the caller persists it. */
    public nextLeafIndex: number,
    private readonly leaves: number,
  ) {}

  /** One epoch. Throws only on infrastructure failure (the epoch loop logs it); every decision is an outcome. */
  async tick(report: EntropyReport, market: MarketState): Promise<TickOutcome> {
    const p = this.ports;
    if (this.leaseUntil <= p.nowSec()) this.leaseUntil = await p.payHeartbeat();

    const traits = ROLE_TRAITS[this.id.genome.role];
    if (!traits.trades) return { kind: "IDLE", why: "ROLE" };
    if (traits.calmOnly && report.preCrashAlert) return { kind: "IDLE", why: "CALM_ONLY" };
    if (report.coherenceGap < traits.minCoherenceGap) return { kind: "IDLE", why: "NO_COHERENCE" };
    if (this.nextLeafIndex >= this.leaves) return { kind: "IDLE", why: "NO_LEAVES" };
    const balance = await p.vaultBalanceUsdc6();
    if (balance === 0n) return { kind: "IDLE", why: "BROKE" };
    // A losing round trip reverts on chain after the worker has paid for the attestation and the gas: hold for free.
    const room = await p.backrunRoomUsdc6(balance < this.id.leafCapUsdc6 ? balance : this.id.leafCapUsdc6);
    if (room === 0n) return { kind: "IDLE", why: "NO_GAP" };

    const params = this.id.genome.params;
    const mps = await p.quantum.mpsRisk({
      swapSizeNorm: params.riskAppetite,
      poolImbalance: Math.min(1, Math.abs(market.poolImbalances[0])),
      entropy: report.entropy,
      coherenceGap: report.coherenceGap,
    });
    const s1 = await p.systemOne.decide({ mps, entropy: report, genome: params });
    const mode = survivalMode(await p.operatingBalanceUsdc6(), this.id.operatingSeedUsdc6);
    const tier: LlmTier = mode === "APEX_PREDATOR" ? "FRONTIER" : "FAST";
    const llmCost = tier === "FRONTIER" ? X402_PRICE_USDC6.LLM_FRONTIER : X402_PRICE_USDC6.LLM_FAST;
    // Never past the room: a bigger spend pushes the pools past the gap and the trip loses.
    const spendFor = (sizeBps: number) => {
      const wanted = (balance * BigInt(sizeBps)) / BigInt(REBATE.BPS_DENOMINATOR);
      return wanted < room ? wanted : room;
    };
    const edge = (spend: bigint) => (spend * BigInt(WORKER.EXPECTED_EDGE_BPS)) / BigInt(REBATE.BPS_DENOMINATOR);

    const route = routeDecision(s1, mode, edge(spendFor(s1.decision.sizeBps)), llmCost);
    let decision = route.brain === "SYSTEM_ONE" ? route.decision : null;
    let cost = X402_PRICE_USDC6.GAS_SPONSOR;
    if (route.brain === "SYSTEM_TWO") {
      decision = await p.buySystemTwo(tier, {
        toxicityScore: mps.toxicityScore,
        recommendedAction: mps.recommendedAction,
        preCrashAlert: report.preCrashAlert,
        riskAppetite: params.riskAppetite,
        systemOne: s1.decision,
      });
      cost += llmCost;
    }
    if (!decision || decision.action === "PASS") return { kind: "PASS", brain: route.brain };

    const spend = spendFor(decision.sizeBps);
    const proposal = TradeProposal.parse({
      agentId: this.id.agentId,
      brain: route.brain,
      action: decision.action,
      sizeBps: decision.sizeBps,
      pWin: decision.confidence,
      spendAmountUsdc: spend.toString(),
      expectedProfitUsdc: edge(spend).toString(),
      costUsdc: cost.toString(),
      toxicityScore: mps.toxicityScore,
      mpsCommitmentHash: mps.mpsCommitmentHash,
      target: this.id.target,
      leafIndex: this.nextLeafIndex,
    });
    const verdict = await stage2Firewall(proposal, p.nowSec(), p.firewall);
    if (!verdict.approved) {
      await p.log(hallucinationBlocked(proposal, verdict.failedChecks, p.nowSec()));
      return { kind: "BLOCKED", failedChecks: verdict.failedChecks };
    }
    await p.execute(proposal);
    this.nextLeafIndex += 1;
    return { kind: "EXECUTED", proposal };
  }
}
