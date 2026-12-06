// Pure projection of the ceo-daemon WsEvent stream into what the terminal renders.
// Balances, burned leaves, loans and the graveyard are folded from ledger messages, so the
// same reducer serves the live daemon and the in-browser sandbox.
import { PROJECT, WOTS, X402_ROUTES, type AgentGenome, type AgentStatus, type CreditProfile, type EntropyReport, type HcsLedgerMessage, type Hex, type WsEvent } from "@ghostdesk/shared";
import { usd } from "./format";
import { DEFAULT_REASON_PREFIX, SANDBOX, SANDBOX_ROUTES } from "./params";

export type { AgentStatus };

export interface AgentView {
  agentId: number;
  ensName: string;
  genome: AgentGenome;
  status: AgentStatus;
  hederaAccount?: string;
  balance6: bigint;
  leavesBurned: number;
  credit?: CreditProfile;
  reason?: string;
  sweptUsdc6?: bigint;
  replacedBy?: number;
  diedAt?: number;
  /** The worker's latest per-epoch decision, holding included. */
  decision?: { ts: number; outcome: "IDLE" | "PASS" | "BLOCKED" | "EXECUTED"; detail: string };
}

export type TapeKind =
  | "PHOTON_GENESIS"
  | "SPAWN"
  | "SEED_FUNDING"
  | "X402_QUANTUM_HIRE"
  | "X402_LLM"
  | "X402_HEARTBEAT"
  | "X402_EXTERNAL_SALE"
  | "X402_PAYMENT"
  | "LUDERS_REFUND"
  | "V4_HOOK_BACKRUN"
  | "MICRO_LOAN"
  | "LOAN_REPAY"
  | "LOAN_DEFAULT"
  | "CONTAGION"
  | "MITOSIS_BIRTH"
  | "MITOSIS_ROYALTY"
  | "CREDIT_UPDATE"
  | "GUILLOTINE_FIRED"
  | "CLONE_FROZEN"
  | "BUDGET_MODE";

export interface TapeRow {
  id: number;
  ts: number;
  kind: TapeKind;
  agentId?: number;
  /** Counterparty agent, when the ledger names one (payee, child, borrower). */
  toAgentId?: number;
  /** Signed from `agentId`'s side: debits negative. */
  pnl6?: bigint;
  entropy?: number;
  hederaTx?: string;
  evmTx?: Hex;
  leafIndex?: number;
  note?: string;
}

export interface EntropyPoint {
  ts: number;
  entropy: number;
  shannon: number;
  coherenceGap: number;
}

export interface Contagion {
  lenderId: number;
  borrowerId: number;
  badDebt6: bigint;
  ts: number;
}

export interface Projection {
  agents: Record<number, AgentView>;
  /** Hedera account → agentId, from SPAWN messages. */
  accounts: Record<string, number>;
  /** Newest first. */
  tape: TapeRow[];
  entropy: EntropyPoint[];
  tick?: { ts: number; report: EntropyReport; toxicityScore: number };
  budget: { mode: "NORMAL" | "ECO_DEMO"; spentUsd: number };
  genesis?: { fanoFactor: number; minEntropyBits: number; vaultRoot: Hex };
  /** Outstanding principal by `${lenderId}:${borrowerId}`. */
  loans: Record<string, bigint>;
  contagion: Contagion[];
  /** Mitosis parent → child. */
  tethers: [number, number][];
  sla?: "FRESH" | "AUTO_REFUND";
  /** ΔS of the last Lüders query: |S(ρ) − S(ρ')|; ≈ 0 means it revealed nothing and was refunded. */
  deltaS?: number;
  /** EntropyRebateHook IL insurance reserve, USDC base units. */
  ilReserve6?: bigint;
  /** Proposals the deterministic policy firewall refused (HCS HALLUCINATION_BLOCKED). */
  hallucinationsBlocked: number;
  nextRowId: number;
}

export const TAPE_ROWS = 160;
export const ENTROPY_POINTS = 90;

export const emptyProjection = (): Projection => ({
  agents: {},
  accounts: {},
  tape: [],
  entropy: [],
  budget: { mode: "NORMAL", spentUsd: 0 },
  loans: {},
  contagion: [],
  tethers: [],
  hallucinationsBlocked: 0,
  nextRowId: 0,
});

export const loanKey = (lenderId: number, borrowerId: number) => `${lenderId}:${borrowerId}`;

export function hubName(agentId: number): string | undefined {
  if (agentId === SANDBOX.CEO_AGENT_ID) return `ceo.${PROJECT.ENS_PARENT}`;
  if (agentId === SANDBOX.QPU_AGENT_ID) return `${PROJECT.QPU_LABEL}.${PROJECT.ENS_PARENT}`;
  return undefined;
}

const SIGNAL_ROUTE = new RegExp(`^${X402_ROUTES.SIGNAL.replace(":label", "[a-z0-9-]+")}$`);

/** Names an X402_PAYMENT by its route. */
export function paymentKind(route: string): TapeKind {
  switch (route) {
    case X402_ROUTES.ENTROPY_COLLAPSE:
      return "X402_QUANTUM_HIRE";
    case X402_ROUTES.LLM:
      return "X402_LLM";
    case X402_ROUTES.HEARTBEAT:
      return "X402_HEARTBEAT";
    case SANDBOX_ROUTES.SEED:
      return "SEED_FUNDING";
    case SANDBOX_ROUTES.ROYALTY:
      return "MITOSIS_ROYALTY";
    default:
      return SIGNAL_ROUTE.test(route) ? "X402_EXTERNAL_SALE" : "X402_PAYMENT";
  }
}

const isDead = (a: AgentView | undefined) => a !== undefined && a.status !== "ACTIVE";

/** The daemon's tier-D guillotine reason; the sandbox prefixes its defaults with DEFAULT_REASON_PREFIX. */
const CREDIT_D_REASON = "CREDIT_D";

function statusAfterGuillotine(a: AgentView, reason: string): AgentStatus {
  if (a.status === "CLONE_FROZEN") return a.status;
  return reason.startsWith(DEFAULT_REASON_PREFIX) || reason === CREDIT_D_REASON ? "DEFAULTED" : "TERMINATED";
}

function patchAgent(p: Projection, agentId: number, patch: (a: AgentView) => Partial<AgentView>): Record<number, AgentView> {
  const a = p.agents[agentId];
  return a ? { ...p.agents, [agentId]: { ...a, ...patch(a) } } : p.agents;
}

function credit(agents: Record<number, AgentView>, agentId: number | undefined, delta6: bigint) {
  const a = agentId === undefined ? undefined : agents[agentId];
  if (a) agents[a.agentId] = { ...a, balance6: a.balance6 + delta6 };
}

function pushRow<P extends Projection>(p: P, row: Omit<TapeRow, "id" | "entropy">): P {
  const full: TapeRow = { ...row, id: p.nextRowId, ...(p.tick && { entropy: p.tick.report.entropy }) };
  return { ...p, tape: [full, ...p.tape].slice(0, TAPE_ROWS), nextRowId: p.nextRowId + 1 };
}

function applyLedger<P extends Projection>(p: P, m: HcsLedgerMessage): P {
  switch (m.type) {
    case "SPAWN":
      return pushRow(
        { ...p, accounts: { ...p.accounts, [m.hederaAccount]: m.agentId }, agents: patchAgent(p, m.agentId, () => ({ hederaAccount: m.hederaAccount })) },
        { ts: m.ts, kind: "SPAWN", agentId: m.agentId, note: `${m.genome.role} gen ${m.genome.generation}` },
      );
    case "X402_PAYMENT": {
      const amount6 = BigInt(m.amountUsdc);
      const payee = p.accounts[m.payTo];
      const agents = { ...p.agents };
      credit(agents, m.agentId, -amount6);
      credit(agents, payee, amount6);
      return pushRow(
        { ...p, agents },
        { ts: m.ts, kind: paymentKind(m.route), agentId: m.agentId, ...(payee !== undefined && { toAgentId: payee }), pnl6: -amount6, hederaTx: m.hederaTx, note: m.route },
      );
    }
    case "LOAN_OPENED": {
      const principal6 = BigInt(m.principalUsdc);
      const agents = { ...p.agents };
      credit(agents, m.lenderAgentId, -principal6);
      credit(agents, m.agentId, principal6);
      const key = loanKey(m.lenderAgentId, m.agentId);
      return pushRow(
        { ...p, agents, loans: { ...p.loans, [key]: (p.loans[key] ?? 0n) + principal6 } },
        { ts: m.ts, kind: "MICRO_LOAN", agentId: m.lenderAgentId, toAgentId: m.agentId, pnl6: -principal6, hederaTx: m.hederaTx, note: `${m.aprBps} bps APR, schedule ${m.scheduleId}` },
      );
    }
    case "LOAN_REPAID": {
      const repaid6 = BigInt(m.repaidUsdc);
      const agents = { ...p.agents };
      credit(agents, m.agentId, -repaid6);
      credit(agents, m.lenderAgentId, repaid6);
      return pushRow(
        { ...p, agents, loans: { ...p.loans, [loanKey(m.lenderAgentId, m.agentId)]: 0n } },
        { ts: m.ts, kind: "LOAN_REPAY", agentId: m.agentId, toAgentId: m.lenderAgentId, pnl6: -repaid6, hederaTx: m.hederaTx, note: `schedule ${m.scheduleId}` },
      );
    }
    case "LOAN_DEFAULTED":
      return pushRow(p, { ts: m.ts, kind: "LOAN_DEFAULT", agentId: m.agentId, toAgentId: m.lenderAgentId, note: `${usd(BigInt(m.outstandingUsdc))} unpaid, schedule ${m.scheduleId}` });
    case "CONTAGION": {
      const badDebt6 = BigInt(m.writtenOffUsdc);
      const contagion = [...p.contagion, { lenderId: m.lenderAgentId, borrowerId: m.agentId, badDebt6, ts: m.ts }];
      return pushRow(
        { ...p, contagion, loans: { ...p.loans, [loanKey(m.lenderAgentId, m.agentId)]: 0n } },
        { ts: m.ts, kind: "CONTAGION", agentId: m.lenderAgentId, toAgentId: m.agentId, pnl6: -badDebt6, note: `score ${m.lenderScoreBefore}→${m.lenderScoreAfter}, spreads +${m.spreadTighteningBps} bps` },
      );
    }
    case "LUDERS_REFUND": {
      const refund6 = BigInt(m.refundedUsdc);
      const payer = p.accounts[m.payer];
      const agents = { ...p.agents };
      credit(agents, payer, refund6);
      credit(agents, m.agentId, -refund6);
      return pushRow(
        { ...p, agents, sla: "AUTO_REFUND" },
        { ts: m.ts, kind: "LUDERS_REFUND", agentId: payer ?? m.agentId, toAgentId: m.agentId, pnl6: refund6, ...(m.hederaTx && { hederaTx: m.hederaTx }), note: `ΔS ${m.deltaS.toFixed(4)}` },
      );
    }
    case "PERFORMANCE_PAYOUT": {
      const amount6 = BigInt(m.amountUsdc);
      const agents = patchAgent(p, m.agentId, (a) => ({ balance6: a.balance6 + amount6, leavesBurned: Math.min(WOTS.LEAVES, a.leavesBurned + 1) }));
      return pushRow({ ...p, agents }, { ts: m.ts, kind: "V4_HOOK_BACKRUN", agentId: m.agentId, pnl6: amount6, hederaTx: m.hederaTx, evmTx: m.evmTx });
    }
    case "CREDIT_UPDATE":
      return pushRow(p, { ts: m.ts, kind: "CREDIT_UPDATE", agentId: m.agentId, note: `${m.score} ${m.tier} ${m.survivalMode}` });
    case "GUILLOTINE": {
      const swept6 = BigInt(m.sweptUsdc);
      const agents = patchAgent(p, m.agentId, () => ({ balance6: 0n, sweptUsdc6: swept6, leavesBurned: WOTS.LEAVES }));
      return pushRow({ ...p, agents }, { ts: m.ts, kind: "GUILLOTINE_FIRED", agentId: m.agentId, pnl6: -swept6, hederaTx: m.hederaTx, note: m.reason });
    }
    case "MITOSIS":
      return pushRow(
        { ...p, tethers: [...p.tethers, [m.agentId, m.childAgentId]] },
        { ts: m.ts, kind: "MITOSIS_BIRTH", agentId: m.agentId, toAgentId: m.childAgentId, note: m.childGenome.label },
      );
    case "CLONE_FROZEN":
      return pushRow(p, { ts: m.ts, kind: "CLONE_FROZEN", agentId: m.agentId, evmTx: m.evmTx, leafIndex: m.leafIndex, note: `leaf ${m.leafIndex} replayed` });
    case "BUDGET_MODE":
      return pushRow(p, { ts: m.ts, kind: "BUDGET_MODE", note: `${m.mode} at $${m.spentUsd.toFixed(2)}` });
    // PHOTON_GENESIS on the WsEvent stream already makes the genesis row.
    case "GENESIS":
      return p;
    case "HALLUCINATION_BLOCKED":
      return { ...p, hallucinationsBlocked: p.hallucinationsBlocked + 1 };
    // shortcut: PoCP results and gas credits stay off the tape; add rows if judges ask for them.
    case "POCP_RESULT":
    case "GAS_CREDIT":
      return p;
  }
}

/** Folds one validated event into the projection. Never mutates `p`. */
export function applyEvent<P extends Projection>(p: P, e: WsEvent): P {
  switch (e.type) {
    case "AGENT_SPAWNED": {
      const parent = e.genome.parentAgentId === null ? undefined : p.agents[e.genome.parentAgentId];
      const agents: Record<number, AgentView> = {
        ...p.agents,
        [e.agentId]: { agentId: e.agentId, ensName: e.ensName, genome: e.genome, status: "ACTIVE", balance6: 0n, leavesBurned: 0 },
      };
      if (parent && isDead(parent)) agents[parent.agentId] = { ...parent, replacedBy: e.agentId };
      return { ...p, agents };
    }
    case "CREDIT_UPDATED":
      return { ...p, agents: patchAgent(p, e.profile.agentId, () => ({ credit: e.profile })) };
    case "ENTROPY_TICK": {
      const point = { ts: e.ts, entropy: e.report.entropy, shannon: e.report.shannon, coherenceGap: e.report.coherenceGap };
      return { ...p, tick: { ts: e.ts, report: e.report, toxicityScore: e.toxicityScore }, entropy: [...p.entropy, point].slice(-ENTROPY_POINTS) };
    }
    case "HCS_MESSAGE":
      return applyLedger(p, e.message);
    case "PHOTON_GENESIS":
      return pushRow(
        { ...p, genesis: { fanoFactor: e.fanoFactor, minEntropyBits: e.minEntropyBits, vaultRoot: e.vaultRoot } },
        { ts: p.tick?.ts ?? 0, kind: "PHOTON_GENESIS", note: `F=${e.fanoFactor.toFixed(3)} H∞=${e.minEntropyBits.toFixed(0)} bits` },
      );
    case "GUILLOTINE": {
      const victim = p.agents[e.agentId];
      if (!victim) return p;
      const status = statusAfterGuillotine(victim, e.reason);
      return { ...p, agents: { ...p.agents, [e.agentId]: { ...victim, status, reason: e.reason, diedAt: p.tick?.ts ?? 0 } } };
    }
    case "CLONE_FROZEN":
      return { ...p, agents: patchAgent(p, e.agentId, () => ({ status: "CLONE_FROZEN" })) };
    case "BUDGET_MODE":
      return { ...p, budget: { mode: e.mode, spentUsd: e.spentUsd } };
    case "AGENT_BALANCE":
      return { ...p, agents: patchAgent(p, e.agentId, () => ({ balance6: BigInt(e.hederaUsdc) + BigInt(e.vaultUsdc) })) };
    case "LUDERS_QUERY":
      return { ...p, sla: e.isStaleSlaViolation ? "AUTO_REFUND" : "FRESH", deltaS: e.deltaS };
    case "IL_RESERVE":
      return { ...p, ilReserve6: BigInt(e.reserveUsdc) };
    case "WORKER_DECISION":
      return { ...p, agents: patchAgent(p, e.agentId, () => ({ decision: { ts: e.ts, outcome: e.outcome, detail: e.detail } })) };
    case "RFQ":
      return p;
  }
}
