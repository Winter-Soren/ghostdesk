// The live HCS tape: the daemon's ledger topic read back from a Hedera Mirror Node, so every row on the tape is a
// consensus-timestamped message anyone can check on HashScan. Parse, don't trust: a message that is not a valid
// HcsLedgerMessage is counted and dropped.
import { HcsLedgerMessage, type WsEvent } from "@ghostdesk/shared";
import { z } from "zod";

const MirrorPage = z.object({
  messages: z.array(z.object({ sequence_number: z.number().int().nonnegative(), message: z.string() })),
});

/** The mirror's REST URL for `topicId`'s messages after `afterSequence`, oldest first. Sequences start at 1 and the
 * mirror refuses `gt:0`, so this asks for `gte:after+1`. */
export const mirrorMessagesUrl = (mirrorUrl: string, topicId: string, afterSequence: number, limit: number) =>
  `${mirrorUrl}/api/v1/topics/${topicId}/messages?sequencenumber=gte:${afterSequence + 1}&order=asc&limit=${limit}`;

/** Decodes one mirror page into HCS_MESSAGE events; `last` is the highest sequence seen, valid or not. */
export function decodeMirrorPage(json: unknown, afterSequence: number): { events: Extract<WsEvent, { type: "HCS_MESSAGE" }>[]; rejected: number; last: number } {
  const page = MirrorPage.parse(json);
  const events: Extract<WsEvent, { type: "HCS_MESSAGE" }>[] = [];
  let rejected = 0;
  let last = afterSequence;
  for (const m of page.messages) {
    last = Math.max(last, m.sequence_number);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m.message), (c) => c.charCodeAt(0))));
    } catch {
      rejected++;
      continue;
    }
    const parsed = HcsLedgerMessage.safeParse(body);
    if (parsed.success) events.push({ type: "HCS_MESSAGE", sequence: m.sequence_number, message: parsed.data });
    else rejected++;
  }
  return { events, rejected, last };
}
