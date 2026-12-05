// Exactly-once USDC transfers keyed by a natural id (ENGINEERING.md §3, idempotent by default).
import type { Journal } from "./journal";
import type { HederaPort, UsdcTransfer } from "./port";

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
    super(`transfer ${key} (${txId}) failed on Hedera: ${result}`);
  }
}

/**
 * Sends `transfer` at most once per `key`, and returns its transaction id. The id is journaled before the first
 * submission; a retry resubmits the same id (the network refuses a duplicate) and asks the mirror node how it ended.
 */
export async function transferOnce(
  port: HederaPort,
  journal: Journal,
  key: string,
  transfer: Omit<UsdcTransfer, "txId">,
  o: TransferOnceOptions = {},
): Promise<string> {
  const journalKey = `transfer:${key}`;
  const known = await journal.get(journalKey);
  if (known) {
    const status = await port.transactionStatus(known);
    if (status?.ok) return known;
    if (status) throw new TransferFailedError(key, known, status.result);
  }
  let txId = known ?? (await journalNewId(port, journal, journalKey));
  let outcome = await port.transferUsdc({ ...transfer, txId });
  if (outcome === "EXPIRED") {
    // The journaled id never reached consensus in its window (the mirror node said so above), so it never will.
    txId = await journalNewId(port, journal, journalKey);
    outcome = await port.transferUsdc({ ...transfer, txId });
  }
  if (outcome === "EXECUTED") return txId;

  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; i < (o.statusPolls ?? DEFAULT_POLLS); i++) {
    const status = await port.transactionStatus(txId);
    if (status?.ok) return txId;
    if (status) throw new TransferFailedError(key, txId, status.result);
    await sleep(POLL_MS);
  }
  throw new Error(`transfer ${key} (${txId}): outcome still unknown on the mirror node; retry later`);
}

async function journalNewId(port: HederaPort, journal: Journal, journalKey: string): Promise<string> {
  const txId = port.newTransactionId();
  await journal.put(journalKey, txId);
  return txId;
}
