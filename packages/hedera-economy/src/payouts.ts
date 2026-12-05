// HTS USDC performance payouts (capped per tx) and the guillotine sweep (M3.13, AGENTS.md §2.2 and §3.7).
import { BUDGET, type Hex } from "@ghostdesk/shared";
import type { Journal } from "./journal";
import { publishLedgerMessage } from "./ledger";
import type { HederaPort } from "./port";
import type { Secret } from "./secret";
import { transferOnce, type TransferOnceOptions } from "./transfer-once";

/** BUDGET.PERFORMANCE_PAYOUT_CAP_USD in USDC base units. */
export const PAYOUT_CAP_USDC6 = BigInt(Math.round(BUDGET.PERFORMANCE_PAYOUT_CAP_USD * 1_000_000));

export interface LedgerContext {
  port: HederaPort;
  journal: Journal;
  topicId: string;
  clockSec: () => number;
  options?: TransferOnceOptions;
}

export interface PayoutRequest {
  agentId: number;
  accountId: string;
  requestedUsdc6: bigint;
  /** The MevRebated event that earned it: tx hash + log index is the natural idempotency key. */
  evmTx: Hex;
  logIndex: number;
}

/** Pays min(requested, cap) from the CEO and logs PERFORMANCE_PAYOUT; null when there is nothing to pay. */
export async function performancePayout(ctx: LedgerContext, r: PayoutRequest): Promise<{ txId: string; amountUsdc6: bigint } | null> {
  if (r.requestedUsdc6 < 0n) throw new Error(`payout: negative amount ${r.requestedUsdc6} for agent ${r.agentId}`);
  const amountUsdc6 = r.requestedUsdc6 < PAYOUT_CAP_USDC6 ? r.requestedUsdc6 : PAYOUT_CAP_USDC6;
  if (amountUsdc6 === 0n) return null;
  const txId = await transferOnce(ctx.port, ctx.journal, `payout:${r.evmTx}:${r.logIndex}`, {
    from: ctx.port.ceoAccountId,
    to: r.accountId,
    amountUsdc6,
    signers: [],
    memo: `ghostdesk payout agent ${r.agentId}`,
  }, ctx.options);
  await publishLedgerMessage(ctx.port, ctx.topicId, {
    v: 1,
    ts: ctx.clockSec(),
    agentId: r.agentId,
    type: "PERFORMANCE_PAYOUT",
    amountUsdc: amountUsdc6.toString(),
    evmTx: r.evmTx,
    hederaTx: txId,
  });
  return { txId, amountUsdc6 };
}

export interface SweptWorker {
  agentId: number;
  accountId: string;
  privateKey: Secret;
}

/**
 * Moves a fired worker's whole USDC balance back to the CEO and logs GUILLOTINE. No gas credit: the CEO receives
 * everything anyway. Once per agent.
 * shortcut: the balance comes from the mirror node, so USDC that lands in the last few seconds stays behind; the
 * daemon stops paying a worker before it fires it. Read the balance from a consensus node if that ever matters.
 */
export async function guillotineSweep(ctx: LedgerContext, w: SweptWorker, reason: string): Promise<{ txId: string | null; sweptUsdc6: bigint }> {
  const journalKey = `sweep:${w.agentId}`;
  const known = await ctx.journal.get(`transfer:${journalKey}`);
  const sweptUsdc6 = known ? BigInt((await ctx.journal.get(`swept:${w.agentId}`)) ?? "0") : await ctx.port.usdcBalance(w.accountId);
  if (!known) await ctx.journal.put(`swept:${w.agentId}`, sweptUsdc6.toString());
  const txId =
    sweptUsdc6 === 0n
      ? null
      : await transferOnce(ctx.port, ctx.journal, journalKey, {
          from: w.accountId,
          to: ctx.port.ceoAccountId,
          amountUsdc6: sweptUsdc6,
          signers: [w.privateKey],
          memo: `ghostdesk guillotine agent ${w.agentId}`,
        }, ctx.options);
  await publishLedgerMessage(ctx.port, ctx.topicId, {
    v: 1,
    ts: ctx.clockSec(),
    agentId: w.agentId,
    type: "GUILLOTINE",
    reason,
    sweptUsdc: sweptUsdc6.toString(),
    hederaTx: txId ?? "none", // an empty account has nothing to sweep, so no transaction
  });
  return { txId, sweptUsdc6 };
}
