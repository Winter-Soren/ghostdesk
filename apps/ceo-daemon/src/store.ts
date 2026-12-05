// SQLite state at GHOSTDESK_DB_PATH (gitignored): the journal every idempotent step keys on, and worker Hedera keys
// sealed with AES-256-GCM. node:sqlite is synchronous; the async methods match the library ports.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Secret, type Journal, type WorkerAccount, type WorkerAccountStore } from "@ghostdesk/hedera-economy";
import { AgentGenome, AgentStatus } from "@ghostdesk/shared";
import type { Hex } from "viem";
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
`;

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
  constructor(path: string, private readonly key: Buffer) {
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

  /** Every agent not yet TERMINATED, oldest first. */
  liveAgents(): AgentRow[] {
    return (this.db.prepare("SELECT * FROM agents WHERE status != 'TERMINATED' ORDER BY agent_id").all() as unknown as AgentDbRow[]).map(toAgent);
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
