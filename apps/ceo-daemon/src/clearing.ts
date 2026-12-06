// The cross-chain clearing desk (AGENTS.md §2.2, M4.9): every MevRebated on Base Sepolia pays the winning worker its
// agent share as a capped Hedera HTS USDC payout, logged to HCS with both the evmTx and the hederaTx. Polls logs from
// a stored block cursor, so a rebate mined while the daemon was down is still paid once it is back.
import { performancePayout, type LedgerContext } from "@ghostdesk/hedera-economy";
import type { EvmPort, MevRebate } from "./evm";
import type { Store } from "./store";

/** Most blocks one getLogs call spans: sepolia.base.org refuses more than 200 ("eth_getLogs is limited to a 200
 * range", seen 2026-12-06). Base makes 6 blocks an epoch, so the cursor still catches up. */
export const MAX_LOG_RANGE = 200n;
const CURSOR_KEY = "clearing/nextBlock";

export interface ClearingDeps {
  evm: Pick<EvmPort, "headBlock" | "mevRebates">;
  store: Store;
  ledger: LedgerContext;
  isolatedRun?: boolean;
}

/** Pays one rebate at most once, keyed by its tx hash + log index (event listeners are at-least-once). */
export async function clearRebate(d: ClearingDeps, r: MevRebate): Promise<void> {
  const key = `cleared:${r.tx}:${r.logIndex}`;
  if (await d.store.get(key)) return;
  const worker = await d.store.workerAccounts().get(r.agentId);
  if (!worker?.accountId) throw new Error(`clearing: agent ${r.agentId} earned a rebate in ${r.tx} but has no Hedera account`);
  const paid = await performancePayout(d.ledger, { agentId: r.agentId, accountId: worker.accountId, requestedUsdc6: r.agentShareUsdc6, evmTx: r.tx, logIndex: r.logIndex });
  await d.store.put(key, paid?.txId ?? "nothing-to-pay");
}

/** Clears every rebate since the cursor (up to MAX_LOG_RANGE blocks) and advances it. The first poll starts at head. */
export async function pollRebates(d: ClearingDeps): Promise<number> {
  const head = await d.evm.headBlock();
  const stored = await d.store.get(CURSOR_KEY);
  const from = stored === null ? head : BigInt(stored);
  if (from > head) return 0;
  const to = from + MAX_LOG_RANGE - 1n < head ? from + MAX_LOG_RANGE - 1n : head;
  const logs = await d.evm.mevRebates(from, to);
  const rebates = d.isolatedRun ? logs.filter((r) => d.store.agent(r.agentId) !== null) : logs;
  for (const r of rebates) await clearRebate(d, r);
  await d.store.put(CURSOR_KEY, String(to + 1n));
  return rebates.length;
}
