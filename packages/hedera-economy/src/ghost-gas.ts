// Ghost Gas on Hedera (M3.12): a worker holds no HBAR. The CEO is the payer of every worker transfer (its
// transaction ids are minted on the CEO account) and the worker pays it back in USDC, in the same transaction.
import { GHOST_GAS } from "@ghostdesk/shared";
import type { WorkerAccount } from "./accounts";
import type { Journal } from "./journal";
import { publishLedgerMessage } from "./ledger";
import type { HederaPort } from "./port";
import { transferOnce, type TransferOnceOptions } from "./transfer-once";

const USDC6_PER_USD = 1_000_000;

/** USDC credit for a fee of `feeUsd`, rounded up and clamped to GHOST_GAS bounds; unknown → the minimum. */
export function gasCreditUsdc6(feeUsd: number | null): bigint {
  if (feeUsd === null) return GHOST_GAS.CREDIT_FEE_MIN_USDC6;
  if (!(feeUsd >= 0)) throw new Error(`ghost gas: fee must be ≥ 0 USD, got ${feeUsd}`);
  const credit = BigInt(Math.ceil(feeUsd * USDC6_PER_USD));
  if (credit < GHOST_GAS.CREDIT_FEE_MIN_USDC6) return GHOST_GAS.CREDIT_FEE_MIN_USDC6;
  return credit > GHOST_GAS.CREDIT_FEE_MAX_USDC6 ? GHOST_GAS.CREDIT_FEE_MAX_USDC6 : credit;
}

export interface SponsoredTransfer {
  worker: Pick<WorkerAccount, "agentId" | "privateKey"> & { accountId: string };
  to: string;
  amountUsdc6: bigint;
  memo: string;
}

export interface SponsoredResult {
  txId: string;
  gasCreditUsdc6: bigint;
  /** What the CEO actually paid, for the budget breaker; null while the mirror node lags. */
  feeUsd: number | null;
}

/**
 * Sends a worker's USDC with the CEO paying the HBAR fee, debits the worker a gas credit priced from the previous
 * sponsored transaction's real fee, and logs GAS_CREDIT on the ledger. Exactly once per `key`.
 */
export class HederaGhostGas {
  #lastFeeUsd: number | null = null;

  constructor(
    private readonly port: HederaPort,
    private readonly journal: Journal,
    private readonly topicId: string,
    private readonly clockSec: () => number,
    private readonly options: TransferOnceOptions = {},
  ) {}

  async send(key: string, t: SponsoredTransfer): Promise<SponsoredResult> {
    // Priced once per key: a retry must charge (and log) what the first submission charged.
    const creditKey = `gas-credit:${key}`;
    const known = await this.journal.get(creditKey);
    const gasCredit = known === null ? gasCreditUsdc6(this.#lastFeeUsd) : BigInt(known);
    if (known === null) await this.journal.put(creditKey, gasCredit.toString());
    const txId = await transferOnce(this.port, this.journal, `gas:${key}`, {
      from: t.worker.accountId,
      to: t.to,
      amountUsdc6: t.amountUsdc6,
      gasCreditUsdc6: gasCredit,
      signers: [t.worker.privateKey],
      memo: t.memo,
    }, this.options);
    const feeUsd = await this.port.transactionFeeUsd(txId);
    if (feeUsd !== null) this.#lastFeeUsd = feeUsd;
    await publishLedgerMessage(this.port, this.topicId, {
      v: 1,
      ts: this.clockSec(),
      agentId: t.worker.agentId,
      type: "GAS_CREDIT",
      chain: "HEDERA",
      feeUsdc: gasCredit.toString(),
      sponsoredTx: txId,
    });
    return { txId, gasCreditUsdc6: gasCredit, feeUsd };
  }
}
