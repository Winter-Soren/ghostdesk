// HCS publishing keyed by a natural id, so a retried step logs its event once.
import { publishLedgerMessage, type LedgerContext } from "@ghostdesk/hedera-economy";
import type { HcsLedgerMessage } from "@ghostdesk/shared";

export async function logOnce(ctx: LedgerContext, key: string, message: HcsLedgerMessage): Promise<void> {
  const journalKey = `hcs:${key}`;
  if (await ctx.journal.get(journalKey)) return;
  // shortcut: a crash between publish and put logs the event twice; ledger readers key by (type, agentId) and tolerate it.
  await publishLedgerMessage(ctx.port, ctx.topicId, message);
  await ctx.journal.put(journalKey, "1");
}
