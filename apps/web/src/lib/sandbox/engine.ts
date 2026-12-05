// WasmSandboxEngine: the firm, simulated in the browser while ceo-daemon is offline.
// Every quantum and crypto value is real (crates/quantum-core via wasm): S(ρ), hook fees,
// MPS toxicity, Lüders ΔS and the stale-SLA refund, WOTS+ vault roots and the clone's
// signature. The economy around them (who acts, prices, credit scoring) is a stand-in for
// metabolic-core (M3.3–M3.6) and the daemon's epoch loop (M4.11), emitted as schema-valid WsEvents.
import {
  AgentGenome,
  BUDGET,
  CREDIT,
  METABOLIC,
  QUANTUM,
  WOTS,
  WsEvent,
  X402_ROUTES,
  basisProjector,
  requireContract,
  type CreditProfile,
  type EntropyReport,
  type HcsLedgerMessage,
  type Hex,
  type IQuantumCore,
  type LeafPolicy,
  type MarketState,
  type Matrix4,
  type PhotonSeed,
} from "@ghostdesk/shared";
import { contagion } from "@ghostdesk/metabolic-core";
import { keccak256, stringToHex } from "viem";
import { ensName, isPrime, survivalModeOf, tierOf } from "../format";
import { DEFAULT_REASON_PREFIX, SANDBOX, SANDBOX_ROUTES } from "../params";

export interface EnsRecords {
  "pq-wots-root": Hex;
}

export interface SandboxPorts {
  core: IQuantumCore;
  emit: (event: WsEvent) => void;
  /** Mirrors what ens-fleet would write as text records on the worker's subname. */
  publishEnsRecords: (agentId: number, records: EnsRecords) => void;
  /** Uniform in [0, 1). Injected so tests replay a run exactly. */
  random: () => number;
  /** Unix milliseconds. */
  now: () => number;
}

type StrategyRole = AgentGenome["role"];

export interface SpawnSpec {
  label: string;
  role: StrategyRole;
  riskAppetite: number;
  toxicityThreshold: number;
  maxSlippageBps: number;
  seedUsdc6: bigint;
}

interface Worker {
  agentId: number;
  genome: AgentGenome;
  account: string;
  seed6: bigint;
  balance6: bigint;
  policies: LeafPolicy[];
  root: Hex;
  leavesUsed: number;
  epochs: number;
  onTime: number;
  missed: number;
  /** Ticks at which this worker drew credit; frequent draws lower the risk factor. */
  draws: number[];
  /** Open sibling loans this worker owes, each with its own (sandbox) repayment schedule. */
  loans: { lenderId: number; principal6: bigint; scheduleId: string; openedAt: number }[];
  /** The post-measurement ρ of this worker's last Lüders query. */
  lastQuery?: { rho: Matrix4; book: number };
  alive: boolean;
}

/** An HcsLedgerMessage before the ledger stamps `v` and `ts` (distributes over the union). */
type LedgerBody = HcsLedgerMessage extends infer M ? (M extends HcsLedgerMessage ? Omit<M, "v" | "ts"> : never) : never;

const TRADERS: ReadonlySet<StrategyRole> = new Set(["BACKRUN", "COHERENCE_SNIPER", "CALM_MM", "HIGH_BETA"]);
/** Leaf policies stay valid this long after genesis. */
export const LEAF_EXPIRY_SEC = 30 * 24 * 3600;

/** 64 leaf policies: every leaf may only pay the rebate hook, capped per leaf, until `expiry`. */
export function leafPolicies(maxSpendUsdc: string, expiry: number): LeafPolicy[] {
  const allowedTarget = requireContract("EntropyRebateHook");
  return Array.from({ length: WOTS.LEAVES }, () => ({ maxSpendUsdc, allowedTarget, expiry }));
}
const HEARTBEAT_MS = 60_000;
const BPS = 10_000n;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class WasmSandboxEngine {
  private readonly workers = new Map<number, Worker>();
  private tick = 0;
  private sequence = 0;
  private nextAgentId: number = SANDBOX.QPU_AGENT_ID + 1;
  private masterSeed: Hex | undefined;
  private leafExpiry = 0;
  private shockStart: number | undefined;
  private shockBorrower: number | undefined;
  private spentUsd = 0;
  private mode: "NORMAL" | "ECO_DEMO" = "NORMAL";
  private report: EntropyReport | undefined;
  private toxicity = 0;
  /** After a default the lender only extends credit to PRIME borrowers. */
  private creditTightened = false;

  constructor(private readonly ports: SandboxPorts) {}

  get isGenesisDone() {
    return this.masterSeed !== undefined;
  }

  get activeCount() {
    return [...this.workers.values()].filter((w) => w.alive).length;
  }

  /**
   * Boots the firm from a photon seed: the CEO vault, then the initial parametric fleet.
   * `leafExpiry` (unix s) is shared by every vault so a caller can preview the CEO root.
   */
  async genesis(seed: PhotonSeed, leafExpiry = this.nowSec() + LEAF_EXPIRY_SEC): Promise<void> {
    if (this.masterSeed) throw new Error("sandbox: genesis already ran; reload to start a new firm");
    this.masterSeed = seed.masterSeed;
    this.leafExpiry = leafExpiry;
    const ceoVault = await this.ports.core.buildWotsVault(seed.masterSeed, SANDBOX.CEO_AGENT_ID, this.policies(SANDBOX.PAYOUT_CAP_USDC6.toString()));
    this.emit({ type: "PHOTON_GENESIS", fanoFactor: seed.fanoFactor, minEntropyBits: seed.minEntropyBits, vaultRoot: ceoVault.root });
    for (const w of SANDBOX.INITIAL_FLEET) {
      await this.spawn({ ...w, ...SANDBOX.GENOME_DEFAULTS, seedUsdc6: SANDBOX.SEED_USDC6 });
    }
  }

  /** Mints a worker: genome → real WOTS+ sub-vault → ENS records → seed transfer. */
  async spawn(spec: SpawnSpec, lineage?: { parentAgentId: number; generation: number; fundedBy: number }): Promise<number> {
    const masterSeed = this.requireGenesis();
    if (this.activeCount >= BUDGET.MAX_CONCURRENT_WORKERS) throw new Error(`sandbox: fleet is at MAX_CONCURRENT_WORKERS (${BUDGET.MAX_CONCURRENT_WORKERS})`);
    if ([...this.workers.values()].some((w) => w.genome.label === spec.label)) throw new Error(`sandbox: ${ensName(spec.label)} already exists`);
    const genome = AgentGenome.parse({
      version: 1,
      role: spec.role,
      label: spec.label,
      generation: lineage?.generation ?? 0,
      parentAgentId: lineage?.parentAgentId ?? null,
      params: {
        riskAppetite: spec.riskAppetite,
        toxicityThreshold: spec.toxicityThreshold,
        maxSlippageBps: spec.maxSlippageBps,
        maxSpendUsdcPerLeaf: SANDBOX.MICRO_LOAN_USDC6.toString(),
        heartbeatMs: HEARTBEAT_MS,
      },
    });
    const agentId = this.nextAgentId++;
    const policies = this.policies(genome.params.maxSpendUsdcPerLeaf);
    const { root } = await this.ports.core.buildWotsVault(masterSeed, agentId, policies);
    const account = this.account(agentId);
    const worker: Worker = {
      agentId,
      genome,
      account,
      seed6: spec.seedUsdc6,
      balance6: 0n,
      policies,
      root,
      leavesUsed: 0,
      epochs: 0,
      onTime: 0,
      missed: 0,
      draws: [],
      loans: [],
      alive: true,
    };
    this.workers.set(agentId, worker);
    this.emit({ type: "AGENT_SPAWNED", agentId, ensName: ensName(genome.label), genome, vaultRoot: root });
    this.ledger({ type: "SPAWN", agentId, ensName: ensName(genome.label), hederaAccount: account, genome });
    this.ports.publishEnsRecords(agentId, { "pq-wots-root": root });
    const funder = lineage ? this.workers.get(lineage.fundedBy) : undefined;
    if (funder) this.transfer(funder, worker, spec.seedUsdc6, SANDBOX_ROUTES.SEED);
    else this.pay(SANDBOX.CEO_AGENT_ID, worker, spec.seedUsdc6, SANDBOX_ROUTES.SEED);
    return agentId;
  }

  /** One market tick: real entropy + MPS, then every worker acts; every TICKS_PER_EPOCH ticks an epoch closes. */
  async step(): Promise<void> {
    this.tick++;
    const market = this.market();
    const report = await this.ports.core.marketEntropy(market);
    const swapSizeNorm = this.shockPhase() === undefined ? 0.1 + 0.2 * this.ports.random() : 0.9;
    const poolImbalance = Math.min(1, Math.max(...market.poolImbalances.map(Math.abs)));
    const risk = await this.ports.core.mpsRisk({ swapSizeNorm, poolImbalance, entropy: report.entropy, coherenceGap: report.coherenceGap });
    this.report = report;
    this.toxicity = risk.toxicityScore;
    this.emit({ type: "ENTROPY_TICK", ts: this.nowSec(), report, toxicityScore: risk.toxicityScore });
    if (!this.masterSeed) return;

    for (const w of this.alive()) {
      if (TRADERS.has(w.genome.role)) await this.trade(w, report);
      else if (w.genome.role === "LENDER") this.lend(w);
    }
    await this.shockBurn();
    this.repayLoans();
    if (this.tick % SANDBOX.TICKS_PER_EPOCH === 0) await this.epoch();
  }

  /** $50K toxic whale: order flow couples (S plunges), then pools skew (Shannon follows), the most aggressive borrower blows up. */
  injectWhale(): void {
    this.requireGenesis();
    this.shockStart = this.tick;
    const borrower = this.alive()
      .filter((w) => w.genome.role !== "LENDER")
      .sort((a, b) => b.genome.params.riskAppetite - a.genome.params.riskAppetite)[0];
    this.shockBorrower = borrower?.agentId;
    const lender = this.alive().find((w) => w.genome.role === "LENDER");
    if (borrower && lender) {
      // The degen levers up into the shock before it defaults.
      this.draw(lender, borrower);
      this.draw(lender, borrower);
    }
  }

  /**
   * A cloned container signs a new intent with an already-burned leaf. The WOTS+ signature
   * is valid (real wasm sign + verify), but the vault's burn bitmap freezes it in the same tx.
   */
  async cloneAttack(): Promise<{ agentId: number; leafIndex: number; signatureValid: boolean }> {
    const masterSeed = this.requireGenesis();
    const victim = [...this.alive()].sort((a, b) => b.leavesUsed - a.leavesUsed)[0];
    if (!victim) throw new Error("sandbox: no active worker to clone");
    const leafIndex = Math.max(0, victim.leavesUsed - 1);
    const policy = victim.policies[leafIndex];
    if (!policy) throw new Error(`sandbox: leaf ${leafIndex} has no policy`);
    const cloneIntent = keccak256(stringToHex(`clone:${victim.agentId}:${leafIndex}:${this.tick}`));
    const sig = await this.ports.core.wotsSign(masterSeed, victim.agentId, victim.policies, leafIndex, cloneIntent);
    const signatureValid = await this.ports.core.wotsVerify(victim.root, victim.agentId, leafIndex, policy, cloneIntent, sig);
    this.ledger({ type: "CLONE_FROZEN", agentId: victim.agentId, leafIndex, evmTx: this.evmTx("freeze") });
    this.emit({ type: "CLONE_FROZEN", agentId: victim.agentId, leafIndex });
    await this.guillotine(victim, `CLONE_FROZEN: leaf ${leafIndex} replayed with a ${signatureValid ? "valid" : "invalid"} WOTS+ signature`);
    return { agentId: victim.agentId, leafIndex, signatureValid };
  }

  // ── Market ──────────────────────────────────────────────────

  private shockPhase(): number | undefined {
    if (this.shockStart === undefined) return undefined;
    const t = this.tick - this.shockStart - 1;
    return t >= 0 && t < SANDBOX.SHOCK.TOTAL_TICKS ? t : undefined;
  }

  /** Calm: weak random coupling, balanced pools. Shock: coupling ramps, then one pool drains. */
  private market(): MarketState {
    const { CALM, SHOCK } = SANDBOX;
    const t = this.shockPhase();
    const decay = (from: number) => (t === undefined ? 0 : t < from ? 1 : 1 - (t - from) / (SHOCK.TOTAL_TICKS - from));
    const coupling = t === undefined ? 0 : t < SHOCK.RAMP_TICKS ? (t + 1) / SHOCK.RAMP_TICKS : decay(SHOCK.SKEW_TICKS);
    const skew = t === undefined || t < SHOCK.RAMP_TICKS ? 0 : t < SHOCK.SKEW_TICKS ? (t - SHOCK.RAMP_TICKS + 1) / (SHOCK.SKEW_TICKS - SHOCK.RAMP_TICKS) : decay(SHOCK.SKEW_TICKS);
    const rand = this.ports.random;
    const imbalance = (i: number) => lerp((rand() - 0.5) * 2 * CALM.IMBALANCE, i === 0 ? 0 : 0.5, skew * CALM.SKEW);
    const row = (f: (i: number, j: number) => number) =>
      [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i < j ? f(i, j) : 0))) as MarketState["orderFlowCorr"];
    return {
      poolImbalances: [imbalance(0), imbalance(1), imbalance(2), imbalance(3)],
      orderFlowCorr: row(() => Math.min(QUANTUM.MAX_ORDER_FLOW_CORR, lerp(CALM.CORR + CALM.CORR_JITTER * rand(), CALM.SHOCK_CORR, coupling))),
      // Herding aligns the lead-lag phases; calm flow has them scattered.
      orderFlowPhase: row((i, j) => lerp((rand() - 0.5) * Math.PI, 0.2 * (j - i), coupling)),
      liquidityTempB: lerp(CALM.TEMP_B, CALM.SHOCK_TEMP_B, coupling),
    };
  }

  // ── Worker behaviour ────────────────────────────────────────

  private async trade(w: Worker, report: EntropyReport) {
    const rand = this.ports.random;
    if (rand() >= SANDBOX.ACT_PROBABILITY) return;
    await this.quantumHire(w, report);
    this.payFirm(w, SANDBOX.PRICE_USDC6.LLM, X402_ROUTES.LLM);
    this.spentUsd += SANDBOX.EXTERNAL_USD_PER_LLM_CALL;
    const seller = this.alive().find((s) => s.genome.role === "SIGNAL_SELLER");
    if (seller && rand() < SANDBOX.SIGNAL_BUY_PROBABILITY) this.transfer(w, seller, SANDBOX.PRICE_USDC6.SIGNAL, X402_ROUTES.SIGNAL.replace(":label", seller.genome.label));

    const toxic = this.toxicity >= w.genome.params.toxicityThreshold;
    const wants =
      w.genome.role === "HIGH_BETA" ||
      (w.genome.role === "COHERENCE_SNIPER" ? report.coherenceGap > QUANTUM.PRE_CRASH_COHERENCE_GAP : w.genome.role === "CALM_MM" ? !report.preCrashAlert : !toxic);
    if (!wants || rand() >= w.genome.params.riskAppetite || w.leavesUsed >= WOTS.LEAVES - 1) return;
    // Backrun profit grows with the hook's collapse ratio (the same curve that raises the rebate).
    const collapse = Number(BigInt(report.collapseRatioWad) / 10n ** 12n) / 1e6;
    const payout6 = BigInt(Math.floor(Number(SANDBOX.PAYOUT_CAP_USDC6) * (0.25 + 0.75 * collapse) * (0.4 + 0.6 * rand())));
    w.leavesUsed++;
    w.balance6 += payout6;
    this.ledger({ type: "PERFORMANCE_PAYOUT", agentId: w.agentId, amountUsdc: payout6.toString(), evmTx: this.evmTx("backrun"), hederaTx: this.hederaTx() });
    // Only a mitosis child has a living parent; a respawn's parent was guillotined.
    const parent = w.genome.parentAgentId === null ? undefined : this.workers.get(w.genome.parentAgentId);
    if (parent?.alive) this.transfer(w, parent, (payout6 * BigInt(METABOLIC.MITOSIS_ROYALTY_BPS)) / BPS, SANDBOX_ROUTES.ROYALTY);
  }

  /** Pays the QPU for a Lüders query; a re-query of its own cached post-state is stale and refunded. */
  private async quantumHire(w: Worker, report: EntropyReport) {
    const stale = w.lastQuery !== undefined && this.ports.random() < SANDBOX.STALE_REQUERY_PROBABILITY;
    const book = stale && w.lastQuery ? w.lastQuery.book : Math.floor(this.ports.random() * QUANTUM.DIM);
    const rho = stale && w.lastQuery ? w.lastQuery.rho : report.rho;
    const luders = await this.ports.core.ludersCollapse(rho, basisProjector(book));
    w.lastQuery = { rho: luders.rho, book };
    const price6 = SANDBOX.PRICE_USDC6.ENTROPY_COLLAPSE;
    this.payFirm(w, price6, X402_ROUTES.ENTROPY_COLLAPSE, SANDBOX.QPU_AGENT_ID);
    this.emit({ type: "LUDERS_QUERY", agentId: w.agentId, deltaS: luders.deltaS, isStaleSlaViolation: luders.isStaleSlaViolation });
    // x402 SLA (decision 013): a query that revealed nothing (ΔS ≈ 0) is refunded by the seller.
    if (luders.isStaleSlaViolation) {
      w.balance6 += price6;
      this.ledger({ type: "LUDERS_REFUND", agentId: SANDBOX.QPU_AGENT_ID, route: X402_ROUTES.ENTROPY_COLLAPSE, payer: w.account, refundedUsdc: price6.toString(), deltaS: luders.deltaS, hederaTx: this.hederaTx() });
    }
  }

  private lend(lender: Worker) {
    for (const b of this.alive()) {
      if (b === lender || b.agentId === this.shockBorrower || b.loans.length > 0) continue;
      const lowOnCash = this.ratio(b) < SANDBOX.BORROW_BELOW_RATIO;
      const prime = isPrime(this.score(b) ?? CREDIT.MIN_SCORE);
      if (lowOnCash && (!this.creditTightened || prime)) this.draw(lender, b);
    }
  }

  private draw(lender: Worker, borrower: Worker) {
    const amount6 = SANDBOX.MICRO_LOAN_USDC6;
    if (lender.balance6 < amount6) return;
    lender.balance6 -= amount6;
    borrower.balance6 += amount6;
    const loan = { lenderId: lender.agentId, principal6: amount6, scheduleId: this.account(SANDBOX.SCHEDULE_ID_BASE + this.sequence), openedAt: this.nowSec() };
    borrower.loans.push(loan);
    borrower.draws.push(this.tick);
    this.ledger({
      type: "LOAN_OPENED", agentId: borrower.agentId, lenderAgentId: lender.agentId, principalUsdc: amount6.toString(), aprBps: SANDBOX.LOAN_SPREAD_BPS,
      maturity: loan.openedAt + SANDBOX.LOAN_TERM_SEC, scheduleId: loan.scheduleId, hederaTx: this.hederaTx(),
    });
  }

  private repayLoans() {
    for (const b of this.alive()) {
      // A worker caught in the shock burns cash; it does not service debt.
      if (b.agentId === this.shockBorrower) continue;
      for (const loan of [...b.loans]) {
        const lender = this.workers.get(loan.lenderId);
        const due6 = loan.principal6 + (loan.principal6 * BigInt(SANDBOX.LOAN_SPREAD_BPS)) / BPS;
        if (!lender?.alive || b.balance6 < due6 + b.seed6 / 2n) continue;
        b.balance6 -= due6;
        lender.balance6 += due6;
        b.loans.splice(b.loans.indexOf(loan), 1);
        b.onTime++;
        this.ledger({ type: "LOAN_REPAID", agentId: b.agentId, lenderAgentId: lender.agentId, scheduleId: loan.scheduleId, repaidUsdc: due6.toString(), hederaTx: this.hederaTx() });
      }
    }
  }

  /** Every loan the defaulter still owes is written off by its lender: metabolic-core's contagion, on the ledger. */
  private defaultLoans(b: Worker) {
    for (const loan of b.loans) {
      const lender = this.workers.get(loan.lenderId);
      this.ledger({ type: "LOAN_DEFAULTED", agentId: b.agentId, lenderAgentId: loan.lenderId, scheduleId: loan.scheduleId, outstandingUsdc: loan.principal6.toString() });
      const hit = contagion(
        { lenderAgentId: loan.lenderId, borrowerAgentId: b.agentId, principalUsdc6: loan.principal6, aprBps: SANDBOX.LOAN_SPREAD_BPS, openedAt: loan.openedAt, maturity: loan.openedAt + SANDBOX.LOAN_TERM_SEC },
        loan.principal6,
        (lender && this.score(lender)) ?? CREDIT.INITIAL_SCORE,
      );
      const { borrowerAgentId: _borrower, ...rest } = hit;
      this.ledger({ type: "CONTAGION", agentId: b.agentId, ...rest });
    }
    b.loans = [];
  }

  /** During the shock the borrower panic-buys surge-priced reasoning until it defaults. */
  private async shockBurn() {
    const w = this.shockBorrower === undefined ? undefined : this.workers.get(this.shockBorrower);
    if (!w?.alive || this.shockPhase() === undefined) return;
    const burn6 = BigInt(Math.floor(Number(w.balance6) * SANDBOX.SHOCK.BURN_FRACTION));
    if (burn6 > 0n) this.payFirm(w, burn6, X402_ROUTES.LLM);
    w.missed++;
    const debt6 = this.debt6(w);
    if (this.ratio(w) < SANDBOX.BROKE_RATIO) {
      this.creditTightened = this.creditTightened || debt6 > 0n;
      await this.guillotine(w, `${DEFAULT_REASON_PREFIX}: whale shock, $${(Number(debt6) / 1e6).toFixed(2)} credit line written off`);
      this.shockBorrower = undefined;
    }
  }

  // ── Epoch: heartbeat, credit, survival, guillotine, mitosis ──

  private async epoch() {
    for (const w of this.alive()) {
      w.epochs++;
      if (w.balance6 >= SANDBOX.PRICE_USDC6.HEARTBEAT) {
        this.payFirm(w, SANDBOX.PRICE_USDC6.HEARTBEAT, X402_ROUTES.HEARTBEAT);
        w.onTime++;
      } else w.missed++;
      const profile = this.creditProfile(w);
      this.emit({ type: "CREDIT_UPDATED", profile });
      this.ledger({ type: "CREDIT_UPDATE", agentId: w.agentId, score: profile.score, tier: profile.tier, survivalMode: profile.survivalMode });
      if (profile.tier === "D" || this.ratio(w) < SANDBOX.BROKE_RATIO) {
        const debt6 = this.debt6(w);
        await this.guillotine(w, debt6 > 0n ? `${DEFAULT_REASON_PREFIX}: score ${profile.score}, insolvent` : `INSOLVENT: score ${profile.score}`);
      }
    }
    for (const parent of this.alive()) {
      if (this.ratio(parent) >= METABOLIC.MITOSIS_SEED_RATIO && this.activeCount < BUDGET.MAX_CONCURRENT_WORKERS) await this.mitosis(parent);
    }
    const mode = this.spentUsd > BUDGET.EXTERNAL_SPEND_CAP_USD ? "ECO_DEMO" : "NORMAL";
    if (mode !== this.mode) this.ledger({ type: "BUDGET_MODE", agentId: SANDBOX.CEO_AGENT_ID, mode, spentUsd: this.spentUsd });
    this.mode = mode;
    this.emit({ type: "BUDGET_MODE", mode, spentUsd: this.spentUsd });
  }

  private async mitosis(parent: Worker) {
    const label = this.nextLabel(parent.genome.label, parent.genome.generation + 1);
    const seed6 = parent.balance6 / 2n;
    const childId = await this.spawn(
      { label, role: parent.genome.role, riskAppetite: parent.genome.params.riskAppetite, toxicityThreshold: parent.genome.params.toxicityThreshold, maxSlippageBps: parent.genome.params.maxSlippageBps, seedUsdc6: seed6 },
      { parentAgentId: parent.agentId, generation: parent.genome.generation + 1, fundedBy: parent.agentId },
    );
    const child = this.workers.get(childId);
    if (child) this.ledger({ type: "MITOSIS", agentId: parent.agentId, childAgentId: childId, childGenome: child.genome });
  }

  /** Burns all 64 leaves, sweeps USDC to the CEO, revokes the subname, then respawns gen + 1. */
  private async guillotine(w: Worker, reason: string) {
    if (!w.alive) return;
    w.alive = false;
    const swept6 = w.balance6 > 0n ? w.balance6 : 0n;
    w.balance6 = 0n;
    w.leavesUsed = WOTS.LEAVES;
    this.defaultLoans(w);
    this.emit({ type: "GUILLOTINE", agentId: w.agentId, reason });
    this.ledger({ type: "GUILLOTINE", agentId: w.agentId, reason, sweptUsdc: swept6.toString(), hederaTx: this.hederaTx() });
    if (this.activeCount >= BUDGET.MAX_CONCURRENT_WORKERS) return;
    const generation = w.genome.generation + 1;
    await this.spawn(
      { label: this.nextLabel(w.genome.label, generation), role: w.genome.role, riskAppetite: Math.max(0.1, w.genome.params.riskAppetite * 0.7), toxicityThreshold: w.genome.params.toxicityThreshold, maxSlippageBps: w.genome.params.maxSlippageBps, seedUsdc6: w.seed6 },
      { parentAgentId: w.agentId, generation, fundedBy: SANDBOX.CEO_AGENT_ID },
    );
  }

  // ── Credit bureau stand-in (M3.3 owns the real one) ─────────

  private creditProfile(w: Worker): CreditProfile {
    const debt6 = this.debt6(w);
    const limit6 = w.seed6;
    const recentDraws = w.draws.filter((t) => this.tick - t < SANDBOX.TICKS_PER_EPOCH * 3).length;
    const r = this.ratio(w);
    const factors = {
      profit: Math.min(1, r / SANDBOX.SOLVENT_RATIO),
      utilization: 1 - Math.min(1, Number(debt6) / Number(limit6 || 1n)),
      age: Math.min(1, w.epochs / SANDBOX.FULL_HISTORY_EPOCHS),
      // shortcut: sandbox workers never break their committed MPS bounds; metabolic-core (M3.3) checks it for real.
      mpsAdherence: 1,
      risk: ((w.onTime + 1) / (w.onTime + w.missed * 3 + 1)) * (1 - Math.min(1, recentDraws / 3) / 2),
    };
    const weighted = (Object.keys(factors) as (keyof typeof factors)[]).reduce((s, k) => s + CREDIT.WEIGHTS[k] * factors[k], 0);
    const score = Math.round(CREDIT.MIN_SCORE + (CREDIT.MAX_SCORE - CREDIT.MIN_SCORE) * weighted);
    return {
      agentId: w.agentId,
      score,
      tier: tierOf(score),
      factors,
      creditLimitUsdc: limit6.toString(),
      outstandingUsdc: debt6.toString(),
      survivalMode: survivalModeOf(r),
      updatedAt: this.nowSec(),
    };
  }

  private score(w: Worker) {
    return w.epochs > 0 ? this.creditProfile(w).score : undefined;
  }

  // ── Ledger plumbing ─────────────────────────────────────────

  private emit(event: WsEvent) {
    // Same schema the daemon is held to: anything the sandbox emits must parse.
    this.ports.emit(WsEvent.parse(event));
  }

  private ledger(message: LedgerBody) {
    this.emit({ type: "HCS_MESSAGE", sequence: this.sequence++, message: { v: 1, ts: this.nowSec(), ...message } as HcsLedgerMessage });
  }

  /** Worker → firm hub (CEO gateway or QPU). */
  private payFirm(w: Worker, amount6: bigint, route: string, hub: number = SANDBOX.CEO_AGENT_ID) {
    const charged6 = amount6 > w.balance6 ? w.balance6 : amount6;
    w.balance6 -= charged6;
    if (charged6 < amount6) w.missed++;
    this.ledger({ type: "X402_PAYMENT", agentId: w.agentId, route, amountUsdc: charged6.toString(), payTo: this.account(hub), hederaTx: this.hederaTx() });
  }

  /** Firm hub → worker. */
  private pay(hub: number, to: Worker, amount6: bigint, route: string) {
    to.balance6 += amount6;
    this.ledger({ type: "X402_PAYMENT", agentId: hub, route, amountUsdc: amount6.toString(), payTo: to.account, hederaTx: this.hederaTx() });
  }

  private transfer(from: Worker, to: Worker, amount6: bigint, route: string) {
    if (amount6 <= 0n || from.balance6 < amount6) return;
    from.balance6 -= amount6;
    to.balance6 += amount6;
    this.ledger({ type: "X402_PAYMENT", agentId: from.agentId, route, amountUsdc: amount6.toString(), payTo: to.account, hederaTx: this.hederaTx() });
  }

  private policies(maxSpendUsdc: string): LeafPolicy[] {
    return leafPolicies(maxSpendUsdc, this.leafExpiry);
  }

  private nextLabel(label: string, generation: number) {
    const base = label.replace(/-g\d+(-\d+)?$/, "");
    const taken = new Set([...this.workers.values()].map((w) => w.genome.label));
    let candidate = `${base}-g${generation}`;
    for (let n = 2; taken.has(candidate); n++) candidate = `${base}-g${generation}-${n}`;
    return candidate;
  }

  private debt6(w: Worker) {
    return w.loans.reduce((sum, l) => sum + l.principal6, 0n);
  }

  private ratio(w: Worker) {
    return Number(w.balance6) / Number(w.seed6 || 1n);
  }

  private alive() {
    return [...this.workers.values()].filter((w) => w.alive);
  }

  private requireGenesis(): Hex {
    if (!this.masterSeed) throw new Error("sandbox: run Photon Genesis first");
    return this.masterSeed;
  }

  private nowSec() {
    return Math.floor(this.ports.now() / 1000);
  }

  // Sandbox ids: shaped like the real ones, never sent anywhere. The UI marks them SIM.
  private account(agentId: number) {
    return `0.0.${SANDBOX.HEDERA_ACCOUNT_BASE + agentId}`;
  }

  private hederaTx() {
    const ms = this.ports.now();
    return `${this.account(SANDBOX.CEO_AGENT_ID)}@${Math.floor(ms / 1000)}.${String((ms % 1000) * 1_000_000 + this.sequence).padStart(9, "0")}`;
  }

  private evmTx(kind: string): Hex {
    return keccak256(stringToHex(`sandbox:${kind}:${this.sequence}:${this.tick}`));
  }
}
