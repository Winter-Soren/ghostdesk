// SQLite state at GHOSTDESK_DB_PATH (gitignored): the journal every idempotent step keys on, and worker Hedera keys
// sealed with AES-256-GCM. node:sqlite is synchronous; the async methods match the library ports.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Secret, type Journal, type WorkerAccount, type WorkerAccountStore } from "@ghostdesk/hedera-economy";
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
`;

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

  close(): void {
    this.db.close();
  }
}

const workerContext = (agentId: number) => `worker_accounts/${agentId}`;
