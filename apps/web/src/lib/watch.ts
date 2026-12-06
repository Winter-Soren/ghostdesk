// The Watch Command view model: folds the projection (live daemon or SIM sandbox) into what each panel draws.
// Pure, so every panel shows the same facts the HCS ledger carries, and nothing here invents data.
import { CREDIT, DAEMON, PROJECT, WOTS, deployments, type AgentGenome } from "@ghostdesk/shared";
import type { Activity, ActivityKind, Intervention } from "@/components/gd/ActivityTimeline";
import type { AgentRecord } from "@/components/gd/AgentTable";
import type { AgentSummary } from "@/components/gd/AgentRow";
import type { Directive } from "@/components/gd/DirectiveFeed";
import type { GraphLink, GraphObject } from "@/components/gd/LinkChart";
import type { PolicyCheck } from "@/components/gd/PolicyChecklist";
import type { Thought, ThoughtKind } from "@/components/gd/ReasoningFeed";
import type { Status } from "@/components/gd/useTokens";
import { clock, tierOf, usd } from "./format";
import { hubName, type AgentView, type Projection, type TapeKind, type TapeRow } from "./projection";

/** Leaves burned past this share of the 64-leaf vault put the agent under review: rotation is due. */
const LEAF_WARN_SHARE = 0.75;
/** The timeline and directives look back this far; the behaviour matrix this many epochs. */
export const TIMELINE_MIN = 10;
export const MATRIX_EPOCHS = 16;
const DIRECTIVES = 30;
const LOG_LINES = 40;
const SEC_PER_MIN = 60;
const EPOCH_SEC = DAEMON.EPOCH_MS / 1000;
/** A ledger row is an instant; the timeline draws it this wide so it can be seen and hovered. */
const ROW_WIDTH_MIN = 0.25;

const CEO_ID = "ceo";
export const agentKey = (agentId: number) => `a${agentId}`;
const short = (a: AgentView) => a.genome.label;
export const roleName = (role: AgentGenome["role"]) => role.charAt(0) + role.slice(1).toLowerCase().replaceAll("_", " ");
const isUnderReview = (a: AgentView) =>
  a.credit !== undefined && (a.credit.tier === "C" || a.credit.tier === "D" || a.credit.survivalMode === "AUSTERITY" || a.credit.survivalMode === "HIBERNATION");

/** Standing in the room: frozen vaults are suspended, defaulted and guillotined agents are terminated. */
export function standing(a: AgentView): Status {
  if (a.status === "CLONE_FROZEN") return "SUSPENDED";
  if (a.status !== "ACTIVE") return "TERMINATED";
  return isUnderReview(a) || a.leavesBurned / WOTS.LEAVES >= LEAF_WARN_SHARE ? "REVIEW" : "ACTIVE";
}

const VIOLATIONS: readonly TapeKind[] = ["LOAN_DEFAULT", "CONTAGION", "GUILLOTINE_FIRED", "CLONE_FROZEN"];
const WARNINGS: readonly TapeKind[] = ["LUDERS_REFUND"];
const usdOf = (r: TapeRow) => (r.pnl6 === undefined ? "" : usd(r.pnl6 < 0n ? -r.pnl6 : r.pnl6));

/** One ledger row as a watch-log sentence, number included. */
export function describe(r: TapeRow, name: (id: number | undefined) => string): string {
  switch (r.kind) {
    case "SPAWN": return `Hired: ${r.note ?? ""}.`;
    case "V4_HOOK_BACKRUN": return `Backrun paid ${usdOf(r)} on Hedera.`;
    case "X402_LLM": return `Bought System-2 for ${usdOf(r)}.`;
    case "X402_QUANTUM_HIRE": return `Bought an entropy collapse for ${usdOf(r)}.`;
    case "X402_HEARTBEAT": return `Heartbeat ${usdOf(r)}.`;
    case "X402_EXTERNAL_SALE": return `Bought a signal for ${usdOf(r)}.`;
    case "X402_PAYMENT": return `Paid ${usdOf(r)} for ${r.note ?? "x402"}.`;
    case "SEED_FUNDING": return `Seeded ${usdOf(r)}.`;
    case "LUDERS_REFUND": return `Stale answer refunded ${usdOf(r)} (${r.note ?? ""}).`;
    case "MICRO_LOAN": return `Lent ${usdOf(r)} to ${name(r.toAgentId)}.`;
    case "LOAN_REPAY": return `Repaid ${usdOf(r)} to ${name(r.toAgentId)}.`;
    case "LOAN_DEFAULT": return `Defaulted: ${r.note ?? ""}.`;
    case "CONTAGION": return `Wrote off ${usdOf(r)} from ${name(r.toAgentId)}; ${r.note ?? ""}.`;
    case "MITOSIS_BIRTH": return `Split: ${r.note ?? "child"} born.`;
    case "MITOSIS_ROYALTY": return `Royalty ${usdOf(r)} to parent.`;
    case "CREDIT_UPDATE": return `Score ${r.note ?? ""}.`;
    case "GUILLOTINE_FIRED": return `Guillotine (${r.note ?? ""}). ${usdOf(r)} swept to the CEO.`;
    case "CLONE_FROZEN": return `Vault frozen: ${r.note ?? "leaf replayed"}.`;
    case "BUDGET_MODE": return `Budget breaker: ${r.note ?? ""}.`;
    case "PHOTON_GENESIS": return `Photon Genesis sealed the master seed (${r.note ?? ""}).`;
  }
}

export function nameOf(p: Pick<Projection, "agents">) {
  return (id: number | undefined) => (id === undefined ? "firm" : (p.agents[id]?.genome.label ?? hubName(id) ?? `#${id}`));
}

/** Agents in roster order: alive first by score, then the fallen. */
export function roster(p: Pick<Projection, "agents">): AgentView[] {
  const rank = (a: AgentView) => (a.status === "ACTIVE" ? 0 : 1);
  return Object.values(p.agents).sort((a, b) => rank(a) - rank(b) || (b.credit?.score ?? 0) - (a.credit?.score ?? 0) || a.agentId - b.agentId);
}

const lastRowOf = (p: Pick<Projection, "tape">, agentId: number) => p.tape.find((r) => r.agentId === agentId || r.toAgentId === agentId);
/** An agent the bureau has not scored yet stands at the initial score, as the daemon seeds it. */
const scoreOf = (a: AgentView) => a.credit?.score ?? CREDIT.INITIAL_SCORE;
const gradeOf = (a: AgentView) => a.credit?.tier ?? tierOf(scoreOf(a));

export function summaries(p: Pick<Projection, "agents" | "tape">): AgentSummary[] {
  const name = nameOf(p);
  return roster(p).map((a) => {
    const last = lastRowOf(p, a.agentId);
    return {
      id: agentKey(a.agentId), ens: a.ensName, role: roleName(a.genome.role), badge: `GD-${a.agentId}`, grade: gradeOf(a),
      score: scoreOf(a), status: standing(a),
      doing: a.status !== "ACTIVE" ? `Out: ${a.reason ?? a.status.toLowerCase()}` : last ? describe(last, name) : "Waiting for its first epoch",
    };
  });
}

export function records(p: Pick<Projection, "agents" | "tape">): AgentRecord[] {
  const name = nameOf(p);
  return roster(p).map((a) => {
    const last = lastRowOf(p, a.agentId);
    return {
      id: agentKey(a.agentId), ens: a.ensName, role: roleName(a.genome.role), status: standing(a), grade: gradeOf(a),
      score: scoreOf(a), balance: usd(a.balance6, { digits: 2 }), mode: a.credit?.survivalMode.toLowerCase().replace("_", " ") ?? "—",
      creditLine: a.credit ? `${usd(BigInt(a.credit.outstandingUsdc), { digits: 2 })} / ${usd(BigInt(a.credit.creditLimitUsdc), { digits: 2 })}` : "—",
      leaves: `${a.leavesBurned}/${WOTS.LEAVES}`, last: last ? describe(last, name) : "—",
    };
  });
}

const STATUS_TOKEN: Record<Status, string> = { ACTIVE: "status-duty", REVIEW: "status-review", SUSPENDED: "status-suspended", TERMINATED: "status-terminated" };
const SUPERVISION: Record<Status, string> = { ACTIVE: "Supervises", REVIEW: "On notice", SUSPENDED: "Froze", TERMINATED: "Guillotined" };
const SERVICE_OF: Partial<Record<TapeKind, string>> = { X402_LLM: "/llm", X402_QUANTUM_HIRE: "/entropy-collapse", X402_EXTERNAL_SALE: "/signal" };

/** Link analysis: the CEO, its agents, the contracts and services they touch, and the money between them. */
export function graph(p: Pick<Projection, "agents" | "tape" | "loans" | "tethers">, hcsTopicId: string | null): { objects: GraphObject[]; links: GraphLink[] } {
  const agents = roster(p);
  const c = deployments.evm.contracts;
  const objects: GraphObject[] = [
    { id: CEO_ID, kind: "ceo", label: `ceo.${PROJECT.ENS_PARENT}` },
    { id: "ens", kind: "ens", label: PROJECT.ENS_PARENT },
    { id: "hook", kind: "contract", label: "EntropyRebateHook" },
    { id: "vault", kind: "contract", label: "QAgentMerkleVault" },
    ...(c.ERC8004Registries ? [{ id: "reg", kind: "contract" as const, label: "ERC8004Registries" }] : []),
    { id: "hcs", kind: "ledger", label: hcsTopicId ? `HCS ${hcsTopicId}` : "HCS ledger" },
    ...agents.map((a): GraphObject => ({
      id: agentKey(a.agentId), kind: "agent", label: short(a), sublabel: `${roleName(a.genome.role)} · ${gradeOf(a)}`,
      statusToken: STATUS_TOKEN[standing(a)], terminated: a.status !== "ACTIVE",
    })),
  ];
  const links: GraphLink[] = [
    { from: CEO_ID, to: "ens", kind: "chain", label: "Owns" },
    { from: CEO_ID, to: "hcs", kind: "chain", label: "Logs" },
    ...(c.ERC8004Registries ? [{ from: CEO_ID, to: "reg", kind: "chain" as const, label: "Registers" }] : []),
    ...agents.map((a): GraphLink => ({ from: CEO_ID, to: agentKey(a.agentId), kind: "supervision", label: SUPERVISION[standing(a)] })),
  ];
  // Aggregate the tape per (agent, counterparty) so a busy agent draws one labelled edge, not a hundred.
  const tally = new Map<string, { link: GraphLink; n: number; sum6: bigint }>();
  const add = (from: string, to: string, kind: GraphLink["kind"], what: string, amount6: bigint) => {
    const key = `${from}|${to}|${what}`;
    const t = tally.get(key) ?? { link: { from, to, kind }, n: 0, sum6: 0n };
    t.n += 1;
    t.sum6 += amount6 < 0n ? -amount6 : amount6;
    t.link.label = `${what} ${usd(t.sum6, { digits: 3 })}${t.n > 1 ? ` ×${t.n}` : ""}`;
    tally.set(key, t);
  };
  for (const r of p.tape) {
    if (r.agentId === undefined || !p.agents[r.agentId]) continue;
    const from = agentKey(r.agentId);
    const service = SERVICE_OF[r.kind];
    if (service) {
      if (!objects.some((o) => o.id === service)) objects.push({ id: service, kind: "service", label: `x402 ${service}` });
      add(from, service, "x402", "Paid", r.pnl6 ?? 0n);
    } else if (r.kind === "V4_HOOK_BACKRUN") add(from, "hook", "chain", "Backrun", r.pnl6 ?? 0n);
    else if (r.kind === "CLONE_FROZEN") add(from, "vault", "chain", "Replay frozen", 0n);
  }
  links.push(...[...tally.values()].map((t) => t.link));
  for (const [key, outstanding6] of Object.entries(p.loans)) {
    const [lender, borrower] = key.split(":").map(Number);
    if (outstanding6 > 0n && p.agents[lender!] && p.agents[borrower!]) {
      links.push({ from: agentKey(lender!), to: agentKey(borrower!), kind: "loan", label: `Loan ${usd(outstanding6, { digits: 2 })}` });
    }
  }
  for (const [parent, child] of p.tethers) {
    if (p.agents[parent] && p.agents[child]) links.push({ from: agentKey(parent), to: agentKey(child), kind: "chain", label: "Mitosis" });
  }
  return { objects, links };
}

const ACTIVITY: Partial<Record<TapeKind, ActivityKind>> = {
  V4_HOOK_BACKRUN: "trade", MITOSIS_BIRTH: "trade",
  X402_QUANTUM_HIRE: "x402", X402_HEARTBEAT: "x402", X402_EXTERNAL_SALE: "x402", X402_PAYMENT: "x402", SEED_FUNDING: "x402", MITOSIS_ROYALTY: "x402",
  X402_LLM: "llm",
  MICRO_LOAN: "loan", LOAN_REPAY: "loan",
  LOAN_DEFAULT: "violation", CONTAGION: "violation", LUDERS_REFUND: "violation", CLONE_FROZEN: "violation", GUILLOTINE_FIRED: "violation",
};
const INTERVENTION: Partial<Record<TapeKind, string>> = { GUILLOTINE_FIRED: "GUILLOTINE", CLONE_FROZEN: "FREEZE" };

/** The ledger's newest timestamp: the views measure "minutes ago" from the firm's clock, not the browser's. */
export const nowOf = (p: Pick<Projection, "tape" | "tick">) => Math.max(p.tape[0]?.ts ?? 0, p.tick?.ts ?? 0);

/** One lane per agent: each ledger row in the last TIMELINE_MIN minutes, and the CEO's interventions as flags. */
export function timeline(p: Pick<Projection, "agents" | "tape" | "tick">): { lanes: string[]; activity: Activity[]; interventions: Intervention[] } {
  const now = nowOf(p);
  const minutesAgo = (ts: number) => (ts - now) / SEC_PER_MIN;
  const recent = p.tape.filter((r) => r.agentId !== undefined && p.agents[r.agentId] && minutesAgo(r.ts) >= -TIMELINE_MIN);
  const lanes = roster(p).map(short).filter((l) => recent.some((r) => p.agents[r.agentId!]!.genome.label === l));
  const activity: Activity[] = [];
  const interventions: Intervention[] = [];
  const name = nameOf(p);
  for (const r of recent) {
    const lane = p.agents[r.agentId!]!.genome.label;
    const kind = ACTIVITY[r.kind];
    const at = minutesAgo(r.ts);
    if (kind) activity.push({ lane, start: at - ROW_WIDTH_MIN, end: at, kind, label: describe(r, name) });
    const flag = INTERVENTION[r.kind] ?? (r.kind === "CREDIT_UPDATE" && /AUSTERITY|HIBERNATION/.test(r.note ?? "") ? r.note!.split(" ").at(-1) : undefined);
    if (flag) interventions.push({ lane, at, label: flag });
  }
  return { lanes, activity, interventions };
}

const CEO_SPEAKS: readonly TapeKind[] = ["SPAWN", "V4_HOOK_BACKRUN", "CREDIT_UPDATE", "GUILLOTINE_FIRED", "CLONE_FROZEN", "BUDGET_MODE", "LUDERS_REFUND"];

/** The radio between the CEO and its agents: the CEO's acts out, the agents' payments and loans in. Oldest first. */
export function directives(p: Pick<Projection, "agents" | "tape">): Directive[] {
  const name = nameOf(p);
  return p.tape.slice(0, DIRECTIVES).reverse().map((r) => ({
    from: CEO_SPEAKS.includes(r.kind) || r.agentId === undefined ? "ceo" : "agent",
    agent: name(r.agentId),
    body: describe(r, name),
    at: clock(r.ts),
  }));
}

const THOUGHT: Partial<Record<TapeKind, ThoughtKind>> = {
  X402_LLM: "s2", X402_QUANTUM_HIRE: "tool", X402_HEARTBEAT: "tool", X402_EXTERNAL_SALE: "tool", X402_PAYMENT: "tool",
  V4_HOOK_BACKRUN: "ok", LOAN_REPAY: "ok", MICRO_LOAN: "ok",
  LOAN_DEFAULT: "bad", CONTAGION: "bad", LUDERS_REFUND: "bad", CLONE_FROZEN: "bad", GUILLOTINE_FIRED: "bad",
};

/** The selected agent's log, newest at the bottom: every ledger row that names it. */
export function agentLog(p: Pick<Projection, "agents" | "tape">, agentId: number): Thought[] {
  const name = nameOf(p);
  const rows: Thought[] = p.tape.filter((r) => r.agentId === agentId || r.toAgentId === agentId).slice(0, LOG_LINES).reverse()
    .map((r) => ({ at: clock(r.ts), kind: THOUGHT[r.kind] ?? "s1", text: describe(r, name) }));
  const d = p.agents[agentId]?.decision;
  return d ? [...rows, { at: clock(d.ts), kind: d.outcome === "BLOCKED" ? "bad" : d.outcome === "EXECUTED" ? "ok" : "s1", text: d.detail }] : rows;
}

/** Agents × the last MATRIX_EPOCHS epochs (labelled −15 … 0, 0 the current one): 0 clean, 1 active, 2 warning, 3 violation, null when not alive. */
export function behaviour(p: Pick<Projection, "agents" | "tape" | "tick">): { agents: string[]; firstEpoch: number; cells: (number | null)[][] } {
  const lastEpoch = Math.floor(nowOf(p) / EPOCH_SEC);
  const firstEpoch = lastEpoch - MATRIX_EPOCHS + 1;
  const agents = roster(p);
  const cells = agents.map((a) => {
    const rows = p.tape.filter((r) => r.agentId === a.agentId);
    const born = rows.find((r) => r.kind === "SPAWN")?.ts;
    const died = a.diedAt ?? rows.find((r) => r.kind === "GUILLOTINE_FIRED")?.ts;
    return Array.from({ length: MATRIX_EPOCHS }, (_, j) => {
      const epoch = firstEpoch + j;
      if ((born !== undefined && epoch < Math.floor(born / EPOCH_SEC)) || (died !== undefined && epoch > Math.floor(died / EPOCH_SEC))) return null;
      const inEpoch = rows.filter((r) => Math.floor(r.ts / EPOCH_SEC) === epoch);
      if (inEpoch.some((r) => VIOLATIONS.includes(r.kind))) return 3;
      if (inEpoch.some((r) => WARNINGS.includes(r.kind))) return 2;
      return inEpoch.length > 0 ? 1 : 0;
    });
  });
  return { agents: agents.map(short), firstEpoch: 1 - MATRIX_EPOCHS, cells };
}

/** The checks the CEO holds an agent to, each with its number. */
export function policyChecks(a: AgentView): PolicyCheck[] {
  const c = a.credit;
  const leafShare = a.leavesBurned / WOTS.LEAVES;
  const outstanding6 = c ? BigInt(c.outstandingUsdc) : 0n;
  const limit6 = c ? BigInt(c.creditLimitUsdc) : 0n;
  return [
    { name: "ENS status", result: a.status === "ACTIVE" ? "ok" : "fail", value: a.status },
    { name: "Credit tier", result: !c ? "warn" : c.tier === "D" ? "fail" : c.tier === "C" ? "warn" : "ok", value: c ? `${c.tier} ${c.score}` : "not scored yet" },
    { name: "Survival mode", result: !c ? "warn" : c.survivalMode === "AUSTERITY" || c.survivalMode === "HIBERNATION" ? "warn" : "ok", value: c?.survivalMode.toLowerCase().replace("_", " ") ?? "—" },
    { name: "Credit line", result: limit6 > 0n && outstanding6 > limit6 ? "fail" : outstanding6 > 0n ? "warn" : "ok", value: `${usd(outstanding6, { digits: 2 })} of ${usd(limit6, { digits: 2 })}` },
    { name: "WOTS+ leaves", result: leafShare >= 1 ? "fail" : leafShare >= LEAF_WARN_SHARE ? "warn" : "ok", value: `${a.leavesBurned} of ${WOTS.LEAVES} burned` },
  ];
}

export const radarFactors = (a: AgentView): [number, number, number, number, number] | undefined => {
  const f = a.credit?.factors;
  return f && [f.profit, f.utilization, f.age, f.mpsAdherence, f.risk];
};

const CASE_KINDS: readonly TapeKind[] = ["CLONE_FROZEN", "LOAN_DEFAULT", "GUILLOTINE_FIRED"];
const CASE_TITLE: Partial<Record<TapeKind, string>> = {
  CLONE_FROZEN: "Cloned key replayed a burned leaf", LOAN_DEFAULT: "Missed a scheduled repayment", GUILLOTINE_FIRED: "Guillotined",
};

/** The newest incident the firm opened on its own, with the agent's last ledger rows up to it as evidence. */
export function latestCase(p: Pick<Projection, "agents" | "tape">) {
  const hit = p.tape.find((r) => CASE_KINDS.includes(r.kind) && r.agentId !== undefined);
  if (!hit) return undefined;
  const name = nameOf(p);
  const evidence = p.tape.filter((r) => r.id <= hit.id && (r.agentId === hit.agentId || r.toAgentId === hit.agentId)).slice(0, 4).reverse()
    .map((r) => ({ at: clock(r.ts), text: describe(r, name), hit: r.id === hit.id }));
  return { id: `#${String(hit.id).padStart(4, "0")}`, agentId: hit.agentId!, title: CASE_TITLE[hit.kind]!, where: `${name(hit.agentId)} · ${hit.note ?? hit.kind}`, evidence };
}

/** The freeze hash comes from the HCS tape. Later steps require the daemon's completed retirement. */
export function cloneIncident(p: Pick<Projection, "agents" | "tape">) {
  const freeze = p.tape.find((row) => row.kind === "CLONE_FROZEN" && row.evmTx && row.agentId !== undefined);
  if (!freeze?.evmTx || freeze.agentId === undefined || freeze.leafIndex === undefined) return undefined;
  const worker = p.agents[freeze.agentId];
  const retired = worker?.diedAt !== undefined;
  const sweep = retired ? p.tape.find((row) => row.kind === "GUILLOTINE_FIRED" && row.agentId === freeze.agentId && row.id > freeze.id) : undefined;
  const successor = retired && worker?.replacedBy !== undefined ? p.agents[worker.replacedBy] : undefined;
  return {
    agentId: freeze.agentId,
    leafIndex: freeze.leafIndex,
    worker: worker?.genome.label ?? `GD-${freeze.agentId}`,
    ...(worker && { ensName: worker.ensName }),
    freezeTx: freeze.evmTx,
    retired,
    ...(sweep?.hederaTx && { sweepTx: sweep.hederaTx }),
    ...(successor && { successor: successor.genome.label }),
  };
}

export type CloneIncident = NonNullable<ReturnType<typeof cloneIncident>>;
