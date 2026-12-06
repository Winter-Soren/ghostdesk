// One epoch of the firm (decision 015): market tick → workers tick → loans settle → every agent is scored →
// guillotine + respawn → new loans. Each per-agent step is isolated: one failure is reported and the epoch goes on.
import { guillotineSweep, scheduleRepayment, settleRepayment, transferOnce } from "@ghostdesk/hedera-economy";
import { revokeSubname } from "@ghostdesk/ens-fleet";
import {
  amountDueUsdc6,
  budgetMode,
  contagion,
  creditTerms,
  fitness,
  guillotineReason,
  isPrime,
  mutateGenome,
  openLoan,
  survivalMode,
  type BudgetMode,
  type Fitness,
  type Rng,
  type SurvivalMode,
} from "@ghostdesk/metabolic-core";
import { CREDIT, ENS_RECORDS, LOAN, METABOLIC, SPAWN, type EntropyReport, type MarketState } from "@ghostdesk/shared";
import { logOnce } from "./ledger";
import type { MarketDesk } from "./market";
import { epochScore } from "./scoring";
import { spawnAgent, type SpawnDeps } from "./spawn";
import type { AgentRow, LoanRow } from "./store";
import { describeTick, type TickOutcome } from "./worker";

export const SEED_USDC6 = SPAWN.VAULT_SEED_USDC6 + SPAWN.HEDERA_SEED_USDC6;

/** Set when the agent passes `tier`'s PoCP (the gateway's recordResult). */
export const pocpKey = (agentId: number, tier: string) => `pocp/${agentId}/${tier}`;

export interface EpochDeps extends SpawnDeps {
  market: MarketDesk;
  /** Ticks one live worker; the desk owns the runtimes. */
  tickWorker(agent: AgentRow, report: EntropyReport, market: MarketState): Promise<TickOutcome>;
  /** Real external spend so far (decision 015 §6). */
  spendUsd(): Promise<{ gasUsd: number; llmUsd: number }>;
  rng: Rng;
  epochMs: number;
  reportError(step: string, agentId: number | null, error: Error): void;
}

interface Scored {
  agent: AgentRow;
  score: number;
  mode: SurvivalMode;
  fitness: Fitness;
}

export async function runEpoch(d: EpochDeps): Promise<{ mode: BudgetMode; scored: Scored[] }> {
  const guarded = async <T>(step: string, agentId: number | null, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      d.reportError(step, agentId, e as Error);
      return null;
    }
  };

  d.market.decay();
  const market = d.market.state();
  const report = await d.quantum.marketEntropy(market);
  const { toxicityScore } = await d.quantum.mpsRisk({ swapSizeNorm: 0, poolImbalance: Math.min(1, Math.abs(market.poolImbalances[0])), entropy: report.entropy, coherenceGap: report.coherenceGap });
  d.bus.publish({ type: "ENTROPY_TICK", ts: d.nowSec(), report, toxicityScore });

  const spend = await d.spendUsd();
  const mode = budgetMode(spend.gasUsd, spend.llmUsd);
  if (mode === "ECO_DEMO") {
    const spentUsd = spend.gasUsd + spend.llmUsd;
    await guarded("budget", null, () => logOnce(d.ledger, "budget/ECO_DEMO", { v: 1, ts: d.nowSec(), agentId: SPAWN.CEO_AGENT_ID, type: "BUDGET_MODE", mode, spentUsd }));
    if (!(await d.store.get("budget/announced"))) {
      d.bus.publish({ type: "BUDGET_MODE", mode, spentUsd });
      await d.store.put("budget/announced", "1");
    }
  }

  // Eco/Demo: no worker may spend on LLM or gas; the bureau keeps running on Hedera fees alone.
  if (mode === "NORMAL") {
    for (const agent of d.store.liveAgents().filter((a) => a.status === "ACTIVE")) {
      const out = await guarded("tick", agent.agentId, () => d.tickWorker(agent, report, market));
      if (out) d.bus.publish({ type: "WORKER_DECISION", agentId: agent.agentId, ts: d.nowSec(), ...describeTick(out) });
      if (out?.kind === "BLOCKED" && out.failedChecks.includes("MPS_BOUND")) await d.store.addTally("mpsViolations", agent.agentId, 1);
    }
  }

  for (const loan of d.store.openLoans()) await guarded("settle", loan.borrowerAgentId, () => settleLoan(d, loan));

  const scored: Scored[] = [];
  for (const agent of d.store.liveAgents()) {
    const s = await guarded("score", agent.agentId, () => scoreAgent(d, agent));
    if (s) scored.push(s);
  }
  for (const s of scored) {
    const reason = s.agent.status === "CLONE_FROZEN" ? "CLONE" : guillotineReason(s.fitness, s.score);
    if (reason) await guarded("guillotine", s.agent.agentId, () => guillotine(d, s, reason, scored));
  }
  await guarded("lend", null, () => openLoans(d, scored.filter((s) => d.store.agent(s.agent.agentId)?.status === "ACTIVE")));
  return { mode, scored };
}

async function settleLoan(d: EpochDeps, loan: LoanRow): Promise<void> {
  if (d.nowSec() < loan.maturity) return;
  const r = await settleRepayment(d.ledger, { ...loan }, d.nowSec());
  if (r.state === "PENDING") return;
  if (r.state === "REPAID") return d.store.closeLoan(loan.scheduleId, "REPAID");
  const lenderScore = d.store.agent(loan.lenderAgentId)?.creditScore ?? CREDIT.MIN_SCORE;
  const c = contagion(loan, loan.amountDueUsdc6, lenderScore);
  await d.store.addTally("penalty", loan.borrowerAgentId, CREDIT.DEFAULT_PENALTY);
  await d.store.addTally("penalty", loan.lenderAgentId, c.lenderScoreBefore - c.lenderScoreAfter);
  await d.store.addTally("spread", loan.lenderAgentId, c.spreadTighteningBps);
  d.store.closeLoan(loan.scheduleId, "DEFAULTED");
  const { borrowerAgentId, ...rest } = c;
  await logOnce(d.ledger, `contagion/${loan.scheduleId}`, { v: 1, ts: d.nowSec(), agentId: borrowerAgentId, type: "CONTAGION", ...rest });
}

async function scoreAgent(d: EpochDeps, agent: AgentRow): Promise<Scored> {
  const id = agent.agentId;
  const worker = await d.store.workerAccounts().get(id);
  const hederaUsdc6 = worker?.accountId ? await d.ledger.port.usdcBalance(worker.accountId) : 0n;
  const vaultUsdc6 = await d.evm.vaultBalanceUsdc6(id);
  const balanceUsdc6 = hederaUsdc6 + vaultUsdc6;
  const history = await d.store.pushBalance(id, balanceUsdc6, METABOLIC.FITNESS_WINDOW_EPOCHS + 1);
  const fit = fitness(history, SEED_USDC6);
  const owedUsdc6 = d.store.openLoans().filter((l) => l.borrowerAgentId === id).reduce((sum, l) => sum + l.amountDueUsdc6, 0n);
  const passedPocp: string[] = [];
  for (const tier of CREDIT.PRIME_TIERS) if (await d.store.get(pocpKey(id, tier))) passedPocp.push(tier);
  const { score, factors } = epochScore({
    previousScore: agent.creditScore,
    balanceUsdc6,
    seedUsdc6: SEED_USDC6,
    drawdownSeedRatio: fit.drawdownSeedRatio,
    owedUsdc6,
    ageEpochs: ((d.nowSec() - agent.spawnedAt) * 1000) / d.epochMs,
    mpsViolation: (await d.store.tally("mpsViolations", id)) > 0,
    penaltyPoints: await d.store.tally("penalty", id),
    passedPocp,
  });
  // Decision 016: the mode follows the operating wallet, since vault capital can only pay the hook.
  const mode = survivalMode(hederaUsdc6, SPAWN.HEDERA_SEED_USDC6);
  const terms = creditTerms(score);
  d.store.updateAgent(id, { creditScore: score });
  d.bus.publish({ type: "AGENT_BALANCE", agentId: id, hederaUsdc: hederaUsdc6.toString(), vaultUsdc: vaultUsdc6.toString() });
  d.bus.publish({
    type: "CREDIT_UPDATED",
    profile: { agentId: id, score, tier: terms.tier, factors, creditLimitUsdc: terms.lineUsdc6.toString(), outstandingUsdc: owedUsdc6.toString(), survivalMode: mode, updatedAt: d.nowSec() },
  });
  // HCS and ENS hear only about a new tier or survival mode: every epoch would flood the topic and wait on L1 blocks.
  const standing = `${terms.tier}/${mode}`;
  if ((await d.store.get(`standing/${id}`)) !== standing) {
    await logOnce(d.ledger, `credit/${id}/${d.nowSec()}`, { v: 1, ts: d.nowSec(), agentId: id, type: "CREDIT_UPDATE", score, tier: terms.tier, survivalMode: mode });
    await d.ens.writeTexts(`${agent.label}.${d.parent}`, { [ENS_RECORDS.CREDIT_SCORE]: String(score) });
    await d.store.put(`standing/${id}`, standing);
  }
  return { agent: { ...agent, creditScore: score }, score, mode, fitness: fit };
}

/** Decision 015 §5. Every step checks first, so a retried guillotine finishes what a failed one started. */
async function guillotine(d: EpochDeps, s: Scored, reason: string, scored: readonly Scored[]): Promise<void> {
  const { agent } = s;
  const id = agent.agentId;
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const key = `guillotine/${id}/${name}`;
    if (await d.store.get(key)) return;
    await fn();
    await d.store.put(key, "1");
  };
  await revokeSubname(d.ens, agent.label, d.parent);
  await step("vault", () => d.evm.guillotineVault(id));
  if (await d.evm.agentUri(id)) await d.evm.retire(id);
  const worker = await d.store.workerAccounts().get(id);
  if (worker?.accountId) {
    const { accountId, privateKey } = worker;
    await step("sweep", () => guillotineSweep(d.ledger, { agentId: id, accountId, privateKey }, reason));
  }

  // The child takes the victim's slot, so it is spawned before the victim leaves the live set.
  const kin = scored.filter((o) => o.agent.genome.role === agent.genome.role && o.agent.agentId !== id && o.agent.status === "ACTIVE");
  const fittest = kin.reduce<Scored | null>((best, o) => ((o.fitness.fitness ?? -Infinity) > (best?.fitness.fitness ?? -Infinity) ? o : best), null)?.agent ?? agent;
  const childLabel = `${agent.label.replace(/-g\d+$/, "")}-g${agent.genome.generation + 1}`;
  await spawnAgent({ ...d, hasRoom: () => true }, mutateGenome(fittest.genome, fittest.agentId, childLabel, d.rng));

  d.store.updateAgent(id, { status: reason === "CREDIT_D" ? "DEFAULTED" : "TERMINATED" });
  d.bus.publish({ type: "GUILLOTINE", agentId: id, reason });
}

/** Decision 015 §4: each Prime LENDER with no open loan lends to the first struggling sibling that owes nothing. */
async function openLoans(d: EpochDeps, scored: readonly Scored[]): Promise<void> {
  const open = d.store.openLoans();
  const lenders = scored.filter((s) => s.agent.genome.role === "LENDER" && isPrime(s.score) && !open.some((l) => l.lenderAgentId === s.agent.agentId));
  const borrowers = scored.filter((s) => s.agent.genome.role !== "LENDER" && (s.mode === "AUSTERITY" || s.mode === "HIBERNATION") && !open.some((l) => l.borrowerAgentId === s.agent.agentId));
  const accounts = d.store.workerAccounts();
  for (const lender of lenders) {
    const borrower = borrowers.shift();
    if (!borrower) return;
    const [la, ba] = [await accounts.get(lender.agent.agentId), await accounts.get(borrower.agent.agentId)];
    if (!la?.accountId || !ba?.accountId) continue;
    const half = (await d.ledger.port.usdcBalance(la.accountId)) / 2n;
    const line = creditTerms(borrower.score).lineUsdc6;
    const principalUsdc6 = line < half ? line : half;
    if (principalUsdc6 <= 0n) continue;
    const now = d.nowSec();
    const loan = openLoan({
      lenderAgentId: lender.agent.agentId,
      lenderScore: lender.score,
      lenderSpreadBps: await d.store.tally("spread", lender.agent.agentId),
      borrowerAgentId: borrower.agent.agentId,
      borrowerScore: borrower.score,
      principalUsdc6,
      openedAt: now,
      termSec: LOAN.TERM_SEC,
    });
    // shortcut: a crash between this transfer and insertLoan lends again next epoch (a new openedAt); bounded by
    // halving the lender's balance each time. Persist a pending loan first if that ever matters.
    await transferOnce(d.ledger.port, d.ledger.journal, `loan-principal:${loan.lenderAgentId}:${loan.borrowerAgentId}:${now}`, {
      from: la.accountId, to: ba.accountId, amountUsdc6: principalUsdc6, signers: [la.privateKey], memo: `ghostdesk loan ${loan.lenderAgentId}->${loan.borrowerAgentId}`,
    }, d.ledger.options);
    const amountDue = amountDueUsdc6(loan);
    const { scheduleId } = await scheduleRepayment(d.ledger, {
      lenderAgentId: loan.lenderAgentId,
      lenderAccountId: la.accountId,
      borrower: { agentId: ba.agentId, accountId: ba.accountId, privateKey: ba.privateKey },
      principalUsdc6,
      aprBps: loan.aprBps,
      amountDueUsdc6: amountDue,
      openedAt: loan.openedAt,
      maturity: loan.maturity,
    }, now);
    d.store.insertLoan({ ...loan, scheduleId, amountDueUsdc6: amountDue, state: "OPEN" });
  }
}
