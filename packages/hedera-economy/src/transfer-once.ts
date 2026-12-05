// Exactly-once Hedera submissions keyed by a natural id (ENGINEERING.md §3, idempotent by default).
import type { Journal } from "./journal";
import type { HederaPort, SubmitOutcome, UsdcTransfer } from "./port";

export interface TransferOnceOptions {
  /** How many times to ask the mirror node before giving up on an in-flight transaction. */
  statusPolls?: number;
  sleep?: (ms: number) => Promise<void>;
}

const POLL_MS = 2_000;
const DEFAULT_POLLS = 10;

export class TransferFailedError extends Error {
  readonly code = "TRANSFER_FAILED";
  constructor(
    readonly key: string,
    readonly txId: string,
    readonly result: string,
  ) {
    super(`${key} (${txId}) failed on Hedera: ${result}`);
  }
}

export interface Submitted {
  txId: string;
  /** What the transaction created, if anything (a schedule id, say). */
  entityId: string | null;
}

/**
 * Runs `submit` at most once per `journalKey`. The transaction id is journaled before the first submission; a retry
 * resubmits the same id (the network refuses a duplicate) and asks the mirror node how it ended. An id that expired
 * before it ever reached consensus can never execute, so it is replaced once.
 */
export async function submitOnce(
  port: HederaPort,
  journal: Journal,
  journalKey: string,
  submit: (txId: string) => Promise<SubmitOutcome>,
  o: TransferOnceOptions = {},
): Promise<Submitted> {
  const known = await journal.get(journalKey);
  if (known) {
    const status = await port.transactionStatus(known);
    if (status?.ok) return { txId: known, entityId: status.entityId };
    if (status) throw new TransferFailedError(journalKey, known, status.result);
  }
  let txId = known ?? (await journalNewId(port, journal, journalKey));
  let outcome = await submit(txId);
  if (outcome.kind === "EXPIRED") {
    txId = await journalNewId(port, journal, journalKey);
    outcome = await submit(txId);
  }
  if (outcome.kind === "EXECUTED") return { txId, entityId: outcome.entityId };

  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; i < (o.statusPolls ?? DEFAULT_POLLS); i++) {
    const status = await port.transactionStatus(txId);
    if (status?.ok) return { txId, entityId: status.entityId };
    if (status) throw new TransferFailedError(journalKey, txId, status.result);
    await sleep(POLL_MS);
  }
  throw new Error(`${journalKey} (${txId}): outcome still unknown on the mirror node; retry later`);
}

/** Sends `transfer` at most once per `key` and returns its transaction id. */
export async function transferOnce(
  port: HederaPort,
  journal: Journal,
  key: string,
  transfer: Omit<UsdcTransfer, "txId">,
  o: TransferOnceOptions = {},
): Promise<string> {
  return (await submitOnce(port, journal, `transfer:${key}`, (txId) => port.transferUsdc({ ...transfer, txId }), o)).txId;
}

async function journalNewId(port: HederaPort, journal: Journal, journalKey: string): Promise<string> {
  const txId = port.newTransactionId();
  await journal.put(journalKey, txId);
  return txId;
}
