import { seededRng } from "@ghostdesk/metabolic-core";
import { BUDGET, CREDIT, DAEMON, ENS_RECORDS as K, LOAN, METABOLIC, SPAWN, type AgentGenome } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { pocpKey, runEpoch, SEED_USDC6, type EpochDeps } from "../src/epoch";
import { MarketDesk } from "../src/market";
import { genesis, spawnAgent } from "../src/spawn";
import type { TickOutcome } from "../src/worker";
import { rig } from "./fakes";

const genome = (label: string, role: AgentGenome["role"]): AgentGenome => ({
  version: 1, role, label, generation: 1, parentAgentId: null,
  params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "500000", heartbeatMs: 5_000 },
});
const EPOCH_SEC = DAEMON.EPOCH_MS / 1000;

async function firm(...genomes: AgentGenome[]) {
  const r = rig();
  let now = 1_000;
  const ticks: number[] = [];
  const errors: string[] = [];
  let spent = 0;
  const d: EpochDeps = {
    ...r.deps,
    nowSec: () => now,
    ledger: { ...r.deps.ledger, clockSec: () => now },
    market: new MarketDesk(),
    tickWorker: async (a): Promise<TickOutcome> => (ticks.push(a.agentId), { kind: "IDLE", why: "ROLE" }),
    spendUsd: async () => ({ gasUsd: 0, llmUsd: spent }),
    rng: seededRng(7),
    epochMs: DAEMON.EPOCH_MS,
    reportError: (step, id, e) => errors.push(`${step}/${id}: ${e.message}`),
  };
  await genesis(d, await d.quantum.labCmosFrames());
  const agents = [];
  for (const g of genomes) agents.push(await spawnAgent(d, g));
  const epoch = async () => {
    const out = await runEpoch(d);
    now += EPOCH_SEC;
    r.hedera.advanceTo(now);
    return out;
  };
  return { r, d, agents, epoch, ticks, errors, spend: (usd: number) => (spent = usd), at: () => now };
}

describe("epoch loop", () => {
  it("tells the console what each worker decided, holding included", async () => {
    const { r, d, agents: [a], epoch } = await firm(genome("backrun-g1", "BACKRUN"));
    d.tickWorker = async (): Promise<TickOutcome> => ({ kind: "IDLE", why: "NO_GAP" });
    await epoch();
    expect(r.events).toContainEqual(expect.objectContaining({ type: "WORKER_DECISION", agentId: a!.agentId, outcome: "IDLE", detail: expect.stringContaining("no price gap") }));
  });

  it("ticks the market and workers, scores every agent, and tells HCS and ENS only when the standing changes", async () => {
    const { r, agents: [a], epoch, ticks, errors } = await firm(genome("backrun-g1", "BACKRUN"));
    await epoch();
    const firstScore = r.store.agent(a!.agentId)?.creditScore;
    await epoch();
    expect(errors).toEqual([]);
    expect(ticks).toEqual([a!.agentId, a!.agentId]);
    expect(r.events.filter((e) => e.type === "ENTROPY_TICK")).toHaveLength(2);
    expect(r.events.filter((e) => e.type === "CREDIT_UPDATED")).toHaveLength(2);
    expect(r.hcs().filter((m) => m.type === "CREDIT_UPDATE")).toHaveLength(1);
    expect(await r.ens.readTexts("backrun-g1.ghostdesk.eth", [K.CREDIT_SCORE])).toEqual({ [K.CREDIT_SCORE]: String(firstScore) });
  });

  it("guillotines a drawdown and respawns its lineage's next generation, once", async () => {
    const { r, agents: [a], epoch, errors } = await firm(genome("backrun-g1", "BACKRUN"));
    await epoch();
    r.evm.balances.set(a!.agentId, 0n);
    await epoch();
    await epoch();
    expect(errors).toEqual([]);
    expect(r.store.agent(a!.agentId)?.status).toBe("TERMINATED");
    expect(await r.ens.subnameOwner("backrun-g1")).toBeNull();
    expect(r.evm.frozen.has(a!.agentId)).toBe(true);
    expect(await r.evm.agentUri(a!.agentId)).toBeNull();
    expect(r.hcs().filter((m) => m.type === "GUILLOTINE")).toHaveLength(1);
    expect(r.events).toContainEqual({ type: "GUILLOTINE", agentId: a!.agentId, reason: "DRAWDOWN" });
    const child = r.store.agentByLabel("backrun-g2");
    expect(child).toMatchObject({ status: "ACTIVE", genome: { generation: 2, parentAgentId: a!.agentId, role: "BACKRUN" } });
  });

  it("guillotines a clone-frozen agent", async () => {
    const { r, agents: [a], epoch } = await firm(genome("sniper-g1", "COHERENCE_SNIPER"));
    r.store.updateAgent(a!.agentId, { status: "CLONE_FROZEN" });
    await epoch();
    expect(r.events).toContainEqual({ type: "GUILLOTINE", agentId: a!.agentId, reason: "CLONE" });
    expect(r.store.agentByLabel("sniper-g2")?.status).toBe("ACTIVE");
  });

  it("lends from a Prime LENDER to a struggling sibling, and a missed repayment spreads contagion", async () => {
    const { r, d, agents: [lender, borrower], epoch, errors, at } = await firm(genome("lender-g1", "LENDER"), genome("calm-g1", "CALM_MM"));
    const [l, b] = [lender!.agentId, borrower!.agentId];
    for (const tier of ["AA", "AAA"]) await d.store.put(pocpKey(l, tier), "1");
    r.evm.balances.set(l, 2n * SEED_USDC6);
    // Decision 016: a full vault does not help; the borrower's operating wallet is down to a quarter of its seed.
    const borrowerAccount = (await r.store.workerAccounts().get(b))!.accountId!;
    r.hedera.accounts.get(borrowerAccount)!.usdc6 = SPAWN.HEDERA_SEED_USDC6 / 4n;
    for (let i = 0; i < METABOLIC.FITNESS_WINDOW_EPOCHS && r.store.openLoans().length === 0; i++) await epoch();
    expect(errors).toEqual([]);
    const [loan] = r.store.openLoans();
    expect(loan).toMatchObject({ lenderAgentId: l, borrowerAgentId: b, maturity: loan!.openedAt + LOAN.TERM_SEC });
    expect(r.hcs().filter((m) => m.type === "LOAN_OPENED")).toHaveLength(1);

    r.hedera.accounts.get(borrowerAccount)!.usdc6 = 0n;
    while (at() <= loan!.maturity + EPOCH_SEC) await epoch();
    // The defaulted loan closes; a borrower on probation that owes nothing may be lent to again (decision 015 §4).
    expect(r.store.openLoans().map((o) => o.scheduleId)).not.toContain(loan!.scheduleId);
    expect(r.hcs().map((m) => m.type)).toEqual(expect.arrayContaining(["LOAN_DEFAULTED", "CONTAGION"]));
    const hit = r.hcs().find((m) => m.type === "CONTAGION");
    expect(hit).toMatchObject({ agentId: b, lenderAgentId: l });
    expect(await r.store.tally("penalty", b)).toBe(CREDIT.DEFAULT_PENALTY);
    if (hit?.type !== "CONTAGION") throw new Error("no CONTAGION");
    expect(await r.store.tally("penalty", l)).toBe(hit.lenderScoreBefore - hit.lenderScoreAfter);
    expect(await r.store.tally("spread", l)).toBe(hit.spreadTighteningBps);
  });

  it("goes Eco/Demo past the budget: no worker ticks, BUDGET_MODE once", async () => {
    const { r, epoch, ticks, spend } = await firm(genome("backrun-g1", "BACKRUN"));
    spend(BUDGET.EXTERNAL_SPEND_CAP_USD + 0.01);
    await epoch();
    await epoch();
    expect(ticks).toEqual([]);
    expect(r.hcs().filter((m) => m.type === "BUDGET_MODE")).toHaveLength(1);
    expect(r.events.filter((e) => e.type === "BUDGET_MODE")).toHaveLength(1);
  });

  it("reports one agent's failure and still runs the rest of the epoch", async () => {
    const { r, d, epoch, errors } = await firm(genome("backrun-g1", "BACKRUN"));
    d.tickWorker = async () => { throw new Error("heartbeat refused"); };
    await epoch();
    expect(errors).toEqual([expect.stringMatching(/^tick\/\d+: heartbeat refused$/)]);
    expect(r.events.filter((e) => e.type === "CREDIT_UPDATED")).toHaveLength(1);
  });
});
