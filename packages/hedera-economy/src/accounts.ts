// Worker account factory (M3.10): mint key → create account → seed USDC, idempotent by agentId at every step.
import type { Hex } from "@ghostdesk/shared";
import type { Journal } from "./journal";
import type { HederaPort } from "./port";
import type { Secret } from "./secret";
import { transferOnce, type TransferOnceOptions } from "./transfer-once";

/** What the daemon persists per worker (AGENTS.md §3.4: `privateKey` encrypted at rest). */
export interface WorkerAccount {
  agentId: number;
  privateKey: Secret;
  publicKeyDer: string;
  evmAddress: Hex;
  accountId: string | null;
  seedTxId: string | null;
}

export interface WorkerAccountStore {
  get(agentId: number): Promise<WorkerAccount | null>;
  put(account: WorkerAccount): Promise<void>;
}

/**
 * Gives `agentId` a Hedera account holding `seedUsdc6`, paid for by the CEO. Safe to call again after any crash:
 * - the key is stored before any network call, so a retry reuses it;
 * - the account is found again by the key's EVM alias, and the network refuses a second account with that alias;
 * - the seed goes through `transferOnce`, keyed by agentId.
 */
export async function provisionWorkerAccount(
  port: HederaPort,
  store: WorkerAccountStore,
  journal: Journal,
  agentId: number,
  seedUsdc6: bigint,
  o: TransferOnceOptions = {},
): Promise<WorkerAccount & { accountId: string; seedTxId: string }> {
  if (seedUsdc6 <= 0n) throw new Error(`accounts: seed must be positive, got ${seedUsdc6}`);
  let account = await store.get(agentId);
  if (!account) {
    const key = port.generateWorkerKey();
    account = { agentId, ...key, accountId: null, seedTxId: null };
    await store.put(account);
  }
  const accountId =
    account.accountId ??
    (await port.findAccountByEvmAddress(account.evmAddress)) ??
    (await port.createAccount(account.publicKeyDer)).accountId;
  if (account.accountId !== accountId) await store.put((account = { ...account, accountId }));

  const seedTxId =
    account.seedTxId ??
    (await transferOnce(port, journal, `seed:${agentId}`, {
      from: port.ceoAccountId,
      to: accountId,
      amountUsdc6: seedUsdc6,
      signers: [],
      memo: `ghostdesk seed agent ${agentId}`,
    }, o));
  if (account.seedTxId !== seedTxId) await store.put((account = { ...account, seedTxId }));
  return { ...account, accountId, seedTxId };
}

/** In-memory store for tests and the sandbox. */
export class MemoryWorkerAccountStore implements WorkerAccountStore {
  readonly accounts = new Map<number, WorkerAccount>();
  async get(agentId: number) {
    return this.accounts.get(agentId) ?? null;
  }
  async put(account: WorkerAccount) {
    this.accounts.set(account.agentId, account);
  }
}
