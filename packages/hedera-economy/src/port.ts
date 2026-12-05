// HederaPort: everything ghost-desk does on Hedera, in domain terms. `createHieroPort` is the real adapter,
// `FakeHedera` the in-memory one tests use (ENGINEERING.md §3, ports and adapters). The CEO pays every fee.
import type { Hex } from "@ghostdesk/shared";
import type { Secret } from "./secret";

/** A runtime-minted ECDSA worker key (AGENTS.md §3.3). Persist `privateKey` only encrypted. */
export interface WorkerKey {
  privateKey: Secret;
  publicKeyDer: string;
  /** The key's EVM alias; the account is created with it (setECDSAKeyWithAlias). */
  evmAddress: Hex;
}

export interface UsdcTransfer {
  /** From `newTransactionId()`, saved before submitting: resubmitting the same id cannot pay twice. */
  txId: string;
  from: string;
  to: string;
  amountUsdc6: bigint;
  /** Keys of `from` (and any other non-CEO sender); the CEO signs as payer anyway. */
  signers: readonly Secret[];
  /** Ghost Gas: `from` also pays the CEO this much USDC in the same transaction, for the HBAR fee the CEO paid. */
  gasCreditUsdc6?: bigint;
  memo: string;
}

/** `entityId`: what the transaction created (a schedule id, say), from the mirror node's `entity_id`. */
export type TxStatus = { ok: true; entityId: string | null } | { ok: false; result: string };
/** EXECUTED carries the created entity, if any, from the receipt. */
export type SubmitOutcome = { kind: "EXECUTED"; entityId: string | null } | { kind: "DUPLICATE" } | { kind: "EXPIRED" };

/** A USDC transfer the network runs by itself at `executeAtSec` (HIP-423, wait for expiry), CEO as payer. */
export interface ScheduledUsdcTransfer extends UsdcTransfer {
  executeAtSec: number;
}

/** How a schedule ended. FAILED covers a failed execution, a deleted schedule and one that never executed. */
export type ScheduleOutcome = { state: "PENDING" } | { state: "EXECUTED"; txId: string } | { state: "FAILED"; result: string };

export interface HederaPort {
  readonly ceoAccountId: string;
  generateWorkerKey(): WorkerKey;
  /** New account keyed (and aliased) by an ECDSA public key: 0 HBAR, HEDERA.MAX_AUTO_TOKEN_ASSOCIATIONS slots. */
  createAccount(publicKeyDer: string): Promise<{ accountId: string; txId: string }>;
  /** The account that owns this EVM alias, or null. */
  findAccountByEvmAddress(evmAddress: Hex): Promise<string | null>;
  /** A fresh transaction id with the CEO as payer. */
  newTransactionId(): string;
  /**
   * DUPLICATE: the network already has this txId, so the first submission decides the outcome. EXPIRED: the id's
   * validity window has passed, so it can never execute; submit under a new id. Any other failure throws.
   */
  transferUsdc(t: UsdcTransfer): Promise<SubmitOutcome>;
  /** How a submitted transaction ended, from the mirror node; null while it is unknown there. */
  transactionStatus(txId: string): Promise<TxStatus | null>;
  usdcBalance(accountId: string): Promise<bigint>;
  /** What the CEO paid for a transaction, from the mirror node; null while it is unknown there. */
  transactionFeeUsd(txId: string): Promise<number | null>;
  /** EXECUTED's entityId is the schedule id. The signers' signatures go onto the schedule with the create. */
  scheduleUsdcTransfer(s: ScheduledUsdcTransfer): Promise<SubmitOutcome>;
  scheduleOutcome(scheduleId: string, nowSec: number): Promise<ScheduleOutcome>;
  /** A new HCS topic that only the CEO key may submit to. */
  createTopic(memo: string): Promise<{ topicId: string }>;
  submitMessage(topicId: string, message: Uint8Array): Promise<{ txId: string; sequenceNumber: number }>;
}
