// SQLite state at GHOSTDESK_DB_PATH (gitignored): the journal every idempotent step keys on, and worker Hedera keys
// sealed with AES-256-GCM. node:sqlite is synchronous; the async methods match the library ports.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Secret, type Journal, type WorkerAccount, type WorkerAccountStore } from "@ghostdesk/hedera-economy";
import { AgentGenome, AgentStatus } from "@ghostdesk/shared";
import type { Hex } from "viem";
import { z } from "zod";
import { seal, unseal } from "./sealed";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS journal (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS worker_accounts (
    agent_id INTEGER PRIMARY KEY,
    sealed_key TEXT NOT NULL,
    public_key_der TEXT NOT NULL,
    evm_address TEXT NOT NULL,
    account_id TEXT,
    seed_tx_id TEXT
  );
  CREATE TABLE IF NOT EXISTS agents (
    agent_id INTEGER PRIMARY KEY,
    label TEXT NOT NULL UNIQUE,
    genome TEXT NOT NULL,
    status TEXT NOT NULL,
    vault_root TEXT NOT NULL,
    next_leaf_index INTEGER NOT NULL,
    credit_score INTEGER NOT NULL,
    spawned_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS loans (
    schedule_id TEXT PRIMARY KEY,
    lender_agent_id INTEGER NOT NULL,
    borrower_agent_id INTEGER NOT NULL,
    principal_usdc6 TEXT NOT NULL,
    apr_bps INTEGER NOT NULL,
    amount_due_usdc6 TEXT NOT NULL,
    opened_at INTEGER NOT NULL,
    maturity INTEGER NOT NULL,
    state TEXT NOT NULL
  );
`;

/** A sibling micro-loan whose repayment is a Hedera schedule. */
export interface LoanRow {
  scheduleId: string;
  lenderAgentId: number;
  borrowerAgentId: number;
  principalUsdc6: bigint;
  aprBps: number;
  amountDueUsdc6: bigint;
  openedAt: number;
  maturity: number;
  state: "OPEN" | "REPAID" | "DEFAULTED";
}

interface LoanDbRow {
  schedule_id: string;
  lender_agent_id: number;
  borrower_agent_id: number;
  principal_usdc6: string;
  apr_bps: number;
  amount_due_usdc6: string;
  opened_at: number;
  maturity: number;
  state: LoanRow["state"];
}

const toLoan = (r: LoanDbRow): LoanRow => ({
  scheduleId: r.schedule_id,
  lenderAgentId: r.lender_agent_id,
  borrowerAgentId: r.borrower_agent_id,
  principalUsdc6: BigInt(r.principal_usdc6),
  aprBps: r.apr_bps,
  amountDueUsdc6: BigInt(r.amount_due_usdc6),
  openedAt: r.opened_at,
  maturity: r.maturity,
  state: r.state,
});

/** Per-agent integers the bureau accumulates (decision 015 §3–4). */
export type AgentTally = "penalty" | "spread" | "mpsViolations";

/** One worker as the daemon remembers it; the chain and ENS hold the authoritative copies. */
export interface AgentRow {
  agentId: number;
  label: string;
  genome: AgentGenome;
  status: AgentStatus;
  vaultRoot: Hex;
  nextLeafIndex: number;
  creditScore: number;
  spawnedAt: number;
}

interface AgentDbRow {
  agent_id: number;
  label: string;
  genome: string;
  status: string;
  vault_root: string;
  next_leaf_index: number;
  credit_score: number;
  spawned_at: number;
}

const toAgent = (r: AgentDbRow): AgentRow => ({
  agentId: r.agent_id,
  label: r.label,
  genome: AgentGenome.parse(JSON.parse(r.genome)),
  status: AgentStatus.parse(r.status),
  vaultRoot: r.vault_root as Hex,
  nextLeafIndex: r.next_leaf_index,
  creditScore: r.credit_score,
  spawnedAt: r.spawned_at,
});

interface WorkerRow {
  agent_id: number;
  sealed_key: string;
  public_key_der: string;
  evm_address: string;
  account_id: string | null;
  seed_tx_id: string | null;
}

export class Store implements Journal {
  readonly db: DatabaseSync;

  /** `path` ":memory:" for tests. */
  constructor(private readonly path: string, private readonly key: Buffer) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(SCHEMA);
  }

  async get(key: string): Promise<string | null> {
    const row = this.db.prepare("SELECT value FROM journal WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  async put(key: string, value: string): Promise<void> {
    this.db.prepare("INSERT INTO journal (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  /** The configured database also remembers the active workspace after a restart. */
  async activeFirm(): Promise<Store> {
    const id = await this.get("firm/active");
    if (id === null) return this;
    const path = this.firmPath(id);
    if (!existsSync(path)) throw new Error("firm: active run database is missing");
    return new Store(path, this.key);
  }

  newFirm(): { id: string; store: Store } {
    const id = randomUUID();
    return { id, store: new Store(this.firmPath(id), this.key) };
  }

  async activateFirm(id: string): Promise<void> {
    if (!existsSync(this.firmPath(id))) throw new Error("firm: cannot activate a missing run database");
    await this.put("firm/active", id);
  }

  private firmPath(id: string): string {
    if (this.path === ":memory:") throw new Error("firm: new runs require a persistent state database");
    return `${this.path}.run-${z.uuid().parse(id)}.db`;
  }

  /** The worker-account table as hedera-economy's WorkerAccountStore; the key is sealed on write, unsealed on read. */
  workerAccounts(): WorkerAccountStore {
    return { get: (agentId) => this.getWorker(agentId), put: (account) => this.putWorker(account) };
  }

  private async putWorker(a: WorkerAccount): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO worker_accounts (agent_id, sealed_key, public_key_der, evm_address, account_id, seed_tx_id) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(agent_id) DO UPDATE SET account_id = excluded.account_id, seed_tx_id = excluded.seed_tx_id`,
      )
      .run(a.agentId, seal(this.key, a.privateKey.reveal(), workerContext(a.agentId)), a.publicKeyDer, a.evmAddress, a.accountId, a.seedTxId);
  }

  private async getWorker(agentId: number): Promise<WorkerAccount | null> {
    const row = this.db.prepare("SELECT * FROM worker_accounts WHERE agent_id = ?").get(agentId) as WorkerRow | undefined;
    if (!row) return null;
    return {
      agentId: row.agent_id,
      privateKey: new Secret(unseal(this.key, row.sealed_key, workerContext(row.agent_id))),
      publicKeyDer: row.public_key_der,
      evmAddress: row.evm_address as Hex,
      accountId: row.account_id,
      seedTxId: row.seed_tx_id,
    };
  }

  /** A value sealed under `key`'s own context (e.g. the genesis seed); null when absent. */
  async getSealed(key: string): Promise<string | null> {
    const v = await this.get(`sealed/${key}`);
    return v === null ? null : unseal(this.key, v, `journal/${key}`);
  }

  async putSealed(key: string, value: string): Promise<void> {
    await this.put(`sealed/${key}`, seal(this.key, value, `journal/${key}`));
  }

  /** Inserts the agent, or leaves an existing row untouched (spawn is idempotent by agentId). */
  insertAgent(a: AgentRow): void {
    this.db
      .prepare(
        `INSERT INTO agents (agent_id, label, genome, status, vault_root, next_leaf_index, credit_score, spawned_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(agent_id) DO NOTHING`,
      )
      .run(a.agentId, a.label, JSON.stringify(a.genome), a.status, a.vaultRoot, a.nextLeafIndex, a.creditScore, a.spawnedAt);
  }

  agent(agentId: number): AgentRow | null {
    const r = this.db.prepare("SELECT * FROM agents WHERE agent_id = ?").get(agentId) as AgentDbRow | undefined;
    return r ? toAgent(r) : null;
  }

  agentByLabel(label: string): AgentRow | null {
    const r = this.db.prepare("SELECT * FROM agents WHERE label = ?").get(label) as AgentDbRow | undefined;
    return r ? toAgent(r) : null;
  }

  /** Every agent not yet guillotined (ACTIVE or CLONE_FROZEN), oldest first. */
  liveAgents(): AgentRow[] {
    return (this.db.prepare("SELECT * FROM agents WHERE status IN ('ACTIVE', 'CLONE_FROZEN') ORDER BY agent_id").all() as unknown as AgentDbRow[]).map(toAgent);
  }

  /** Appends this epoch's balance and returns the last `keep`, oldest first. */
  async pushBalance(agentId: number, balanceUsdc6: bigint, keep: number): Promise<bigint[]> {
    const key = `balances/${agentId}`;
    const history = [...(JSON.parse((await this.get(key)) ?? "[]") as string[]), balanceUsdc6.toString()].slice(-keep);
    await this.put(key, JSON.stringify(history));
    return history.map(BigInt);
  }

  async tally(kind: AgentTally, agentId: number): Promise<number> {
    return Number((await this.get(`${kind}/${agentId}`)) ?? "0");
  }

  async addTally(kind: AgentTally, agentId: number, n: number): Promise<void> {
    await this.put(`${kind}/${agentId}`, String((await this.tally(kind, agentId)) + n));
  }

  insertLoan(l: LoanRow): void {
    this.db
      .prepare(
        `INSERT INTO loans (schedule_id, lender_agent_id, borrower_agent_id, principal_usdc6, apr_bps, amount_due_usdc6, opened_at, maturity, state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(schedule_id) DO NOTHING`,
      )
      .run(l.scheduleId, l.lenderAgentId, l.borrowerAgentId, l.principalUsdc6.toString(), l.aprBps, l.amountDueUsdc6.toString(), l.openedAt, l.maturity, l.state);
  }

  openLoans(): LoanRow[] {
    return (this.db.prepare("SELECT * FROM loans WHERE state = 'OPEN' ORDER BY opened_at").all() as unknown as LoanDbRow[]).map(toLoan);
  }

  closeLoan(scheduleId: string, state: "REPAID" | "DEFAULTED"): void {
    this.db.prepare("UPDATE loans SET state = ? WHERE schedule_id = ?").run(state, scheduleId);
  }

  updateAgent(agentId: number, patch: Partial<Pick<AgentRow, "status" | "nextLeafIndex" | "creditScore">>): void {
    const a = this.agent(agentId);
    if (!a) throw new Error(`store: no agent ${agentId}`);
    const n = { ...a, ...patch };
    this.db.prepare("UPDATE agents SET status = ?, next_leaf_index = ?, credit_score = ? WHERE agent_id = ?").run(n.status, n.nextLeafIndex, n.creditScore, agentId);
  }

  close(): void {
    this.db.close();
  }
}

const workerContext = (agentId: number) => `worker_accounts/${agentId}`;
