// HCS ledger (M3.11): one topic, schema-checked messages that fit in one chunk, and a mirror-node reader.
import { HEDERA, HcsLedgerMessage } from "@ghostdesk/shared";
import type { Journal } from "./journal";
import type { MirrorClient } from "./mirror";
import type { HederaPort } from "./port";

const TOPIC_KEY = "hcs:topic";
const TOPIC_MEMO = "ghost-desk ledger v1";
const PAGE_LIMIT = 100;

/** The ledger topic: `configured` (deployments.json), else the journaled one, else a new one. */
export async function ensureLedgerTopic(port: HederaPort, journal: Journal, configured: string | null): Promise<string> {
  if (configured) return configured;
  const known = await journal.get(TOPIC_KEY);
  if (known) return known;
  // shortcut: a crash between create and put leaks one empty topic (about $0.01); journal the tx id first if it matters.
  const { topicId } = await port.createTopic(TOPIC_MEMO);
  await journal.put(TOPIC_KEY, topicId);
  return topicId;
}

/** JSON bytes of a valid ledger message; throws if invalid or larger than one HCS chunk. */
export function encodeLedgerMessage(message: HcsLedgerMessage): Uint8Array {
  const bytes = new TextEncoder().encode(JSON.stringify(HcsLedgerMessage.parse(message)));
  if (bytes.length > HEDERA.HCS_MAX_MESSAGE_BYTES) {
    throw new Error(`ledger: ${message.type} message is ${bytes.length} bytes, over the ${HEDERA.HCS_MAX_MESSAGE_BYTES}-byte HCS limit`);
  }
  return bytes;
}

export async function publishLedgerMessage(port: HederaPort, topicId: string, message: HcsLedgerMessage) {
  return port.submitMessage(topicId, encodeLedgerMessage(message));
}

export interface LedgerEntry {
  sequenceNumber: number;
  consensusTimestamp: string;
  message: HcsLedgerMessage;
}

export interface LedgerPage {
  entries: LedgerEntry[];
  /** Sequence numbers that held something other than a valid ledger message (anyone can read; only we write). */
  rejected: number[];
  /** Pass back as `afterSequence` for the next poll. */
  lastSequence: number;
}

const MirrorMessages = (body: unknown) =>
  ((body as { messages?: { sequence_number: number; consensus_timestamp: string; message: string }[] } | null)?.messages ?? []);

/** Messages after `afterSequence`, oldest first, one mirror page per call. */
export async function readLedger(mirror: MirrorClient, topicId: string, afterSequence: number): Promise<LedgerPage> {
  // Sequence numbers start at 1 and the mirror refuses a bound below it (`gt:0` is a 400), so ask from the next one.
  const body = await mirror.getJson(`/api/v1/topics/${topicId}/messages?sequencenumber=gte:${afterSequence + 1}&order=asc&limit=${PAGE_LIMIT}`);
  const page: LedgerPage = { entries: [], rejected: [], lastSequence: afterSequence };
  for (const m of MirrorMessages(body)) {
    page.lastSequence = Math.max(page.lastSequence, m.sequence_number);
    const parsed = decodeLedgerMessage(m.message);
    if (parsed) page.entries.push({ sequenceNumber: m.sequence_number, consensusTimestamp: m.consensus_timestamp, message: parsed });
    else page.rejected.push(m.sequence_number);
  }
  return page;
}

function decodeLedgerMessage(base64: string): HcsLedgerMessage | null {
  try {
    const result = HcsLedgerMessage.safeParse(JSON.parse(Buffer.from(base64, "base64").toString("utf8")));
    return result.success ? result.data : null;
  } catch {
    return null; // not JSON: counted in `rejected` by the caller
  }
}
