import { DAEMON, X402_ROUTES, type HcsLedgerMessage, type WsEvent } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { applyEvent, emptyProjection, type Projection } from "./projection";
import { agentLog, behaviour, cloneIncident, directives, graph, latestCase, policyChecks, records, standing, summaries, timeline } from "./watch";

const genome = (label: string, role: "BACKRUN" | "LENDER") => ({
  version: 1, role, label, generation: 0, parentAgentId: null,
  params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "50000", heartbeatMs: DAEMON.EPOCH_MS },
}) as const;
const T0 = 1_900_000_000;
const EPOCH = DAEMON.EPOCH_MS / 1000;
const TX = `0x${"ab".repeat(32)}` as const;
let sequence = 0;
const hcs = (message: Record<string, unknown>): WsEvent => ({ type: "HCS_MESSAGE", sequence: ++sequence, message: { v: 1, ...message } as HcsLedgerMessage });
const fold = (events: WsEvent[]) => events.reduce<Projection>(applyEvent, emptyProjection());

/** A lender and a backrunner: a payout, an x402 buy, a loan, then a clone replay freezes the borrower. */
const story = fold([
  { type: "AGENT_SPAWNED", agentId: 1, ensName: "lender-g0.ghostdesk.eth", genome: genome("lender-g0", "LENDER"), vaultRoot: TX },
  { type: "AGENT_SPAWNED", agentId: 2, ensName: "backrun-g0.ghostdesk.eth", genome: genome("backrun-g0", "BACKRUN"), vaultRoot: TX },
  hcs({ ts: T0, agentId: 2, type: "SPAWN", ensName: "backrun-g0.ghostdesk.eth", hederaAccount: "0.0.8", genome: genome("backrun-g0", "BACKRUN") }),
  hcs({ ts: T0 + EPOCH, agentId: 2, type: "PERFORMANCE_PAYOUT", amountUsdc: "3377", evmTx: TX, hederaTx: "0.0.7@1.2" }),
  hcs({ ts: T0 + 2 * EPOCH, agentId: 2, type: "X402_PAYMENT", route: X402_ROUTES.LLM, amountUsdc: "8000", payTo: "0.0.7", hederaTx: "0.0.8@1.3" }),
  hcs({ ts: T0 + 3 * EPOCH, agentId: 2, type: "LOAN_OPENED", lenderAgentId: 1, principalUsdc: "21250", aprBps: 400, maturity: T0 + 9 * EPOCH, scheduleId: "0.0.90", hederaTx: "0.0.1@1.4" }),
  hcs({ ts: T0 + 4 * EPOCH, agentId: 2, type: "CLONE_FROZEN", leafIndex: 5, evmTx: TX }),
  { type: "CLONE_FROZEN", agentId: 2, leafIndex: 5 },
]);

describe("watch command view model", () => {
  it("ends an agent's log with its latest decision, holding included", () => {
    const held = applyEvent(story, { type: "WORKER_DECISION", agentId: 2, ts: T0 + 5 * EPOCH, outcome: "IDLE", detail: "Holding: no price gap between the pools to backrun." });
    expect(agentLog(held, 2).at(-1)).toMatchObject({ kind: "s1", text: expect.stringContaining("Holding") });
  });

  it("puts a frozen vault under suspension and keeps a scored, healthy agent on duty", () => {
    expect(standing(story.agents[2]!)).toBe("SUSPENDED");
    expect(standing(story.agents[1]!)).toBe("ACTIVE");
    const austere = applyEvent(story, { type: "CREDIT_UPDATED", profile: {
      agentId: 1, score: 560, tier: "C", factors: { profit: 0.2, utilization: 0.5, age: 0.3, mpsAdherence: 1, risk: 0.4 },
      creditLimitUsdc: "100000", outstandingUsdc: "0", survivalMode: "AUSTERITY", updatedAt: T0,
    } });
    expect(standing(austere.agents[1]!)).toBe("REVIEW");
  });

  it("says what each agent did last, with the number, and grades an unscored agent at the initial score", () => {
    const [lender, backrun] = [summaries(story).find((s) => s.id === "a1")!, summaries(story).find((s) => s.id === "a2")!];
    expect(lender).toMatchObject({ grade: "B", score: 620, doing: "Lent $0.021 to backrun-g0." });
    expect(backrun.status).toBe("SUSPENDED");
    expect(records(story).find((r) => r.id === "a2")).toMatchObject({ leaves: "1/64", creditLine: "—" });
  });

  it("draws the loan, the x402 buy and the backrun as edges, never an edge to an unknown agent", () => {
    const { objects, links } = graph(story, "0.0.11748657");
    expect(objects.map((o) => o.id)).toEqual(expect.arrayContaining(["ceo", "a1", "a2", "/llm", "hook"]));
    expect(links).toEqual(expect.arrayContaining([
      { from: "a1", to: "a2", kind: "loan", label: "Loan $0.02" },
      { from: "a2", to: "/llm", kind: "x402", label: "Paid $0.008" },
      { from: "a2", to: "hook", kind: "chain", label: "Backrun $0.003" },
      { from: "ceo", to: "a2", kind: "supervision", label: "Froze" },
    ]));
    const ids = new Set(objects.map((o) => o.id));
    expect(links.every((l) => ids.has(l.from) && ids.has(l.to))).toBe(true);
  });

  it("opens a case on the clone replay with the agent's rows before it as evidence", () => {
    const kase = latestCase(story)!;
    expect(kase).toMatchObject({ agentId: 2, title: "Cloned key replayed a burned leaf" });
    expect(kase.evidence.at(-1)).toMatchObject({ hit: true });
    expect(kase.evidence.filter((e) => e.hit)).toHaveLength(1);
    expect(latestCase(emptyProjection())).toBeUndefined();
  });

  it("plays a Testnet freeze and shows retirement and replacement only after the daemon reports them", () => {
    expect(cloneIncident(emptyProjection())).toBeUndefined();
    expect(cloneIncident(story)).toEqual({ agentId: 2, leafIndex: 5, worker: "backrun-g0", ensName: "backrun-g0.ghostdesk.eth", freezeTx: TX, retired: false });
    const successor = applyEvent(story, { type: "AGENT_SPAWNED", agentId: 3, ensName: "backrun-g1.ghostdesk.eth", genome: { ...genome("backrun-g1", "BACKRUN"), generation: 1, parentAgentId: 2 }, vaultRoot: TX });
    const sweep = hcs({ ts: T0 + 5 * EPOCH, agentId: 2, type: "GUILLOTINE", sweptUsdc: "100", reason: "CLONE_FROZEN", hederaTx: "0.0.1@9.5" });
    const partial = applyEvent(successor, sweep);
    expect(cloneIncident(partial)).toMatchObject({ retired: false });
    expect(cloneIncident(partial)?.successor).toBeUndefined();
    const complete = applyEvent(partial, { type: "GUILLOTINE", agentId: 2, reason: "CLONE_FROZEN" });
    expect(cloneIncident(complete)).toMatchObject({ retired: true, successor: "backrun-g1", sweepTx: "0.0.1@9.5" });
  });

  it("marks the freeze as a violation in its epoch and a flag on the timeline, measured from the ledger's clock", () => {
    const m = behaviour(story);
    const row = m.cells[m.agents.indexOf("backrun-g0")]!;
    // Spawn, payout, x402 buy: active. The loan row is the lender's, so the borrower's own epoch stays clean. Then the freeze.
    expect(row.slice(-5)).toEqual([1, 1, 1, 0, 3]);
    expect(row.at(-6)).toBeNull();
    const t = timeline(story);
    expect(t.interventions).toContainEqual(expect.objectContaining({ lane: "backrun-g0", label: "FREEZE", at: 0 }));
  });

  it("speaks for the CEO on payouts and freezes, and for the agent on its own payments", () => {
    const d = directives(story);
    expect(d.at(-1)).toMatchObject({ from: "ceo", agent: "backrun-g0" });
    expect(d.find((x) => String(x.body).startsWith("Bought System-2"))).toMatchObject({ from: "agent" });
    expect(agentLog(story, 2).map((t) => t.kind)).toEqual(["s1", "ok", "s2", "ok", "bad"]);
  });

  it("fails the ENS and leaf checks for a frozen agent with a spent vault", () => {
    const spent = { ...story.agents[2]!, leavesBurned: 64 };
    const checks = Object.fromEntries(policyChecks(spent).map((c) => [c.name, c.result]));
    expect(checks).toMatchObject({ "ENS status": "fail", "WOTS+ leaves": "fail", "Credit tier": "warn" });
  });
});
