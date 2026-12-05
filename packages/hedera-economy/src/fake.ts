// In-memory HederaPort for tests: enforces the rules the network would (signatures, balances, alias uniqueness).
import type { Hex } from "@ghostdesk/shared";
import type { HederaPort, ScheduledUsdcTransfer, ScheduleOutcome, SubmitOutcome, TxStatus, UsdcTransfer, WorkerKey } from "./port";
import { Secret } from "./secret";

interface FakeAccount {
  publicKeyDer: string;
  evmAddress: Hex | null;
  usdc6: bigint;
}

export class FakeHedera implements HederaPort {
  readonly ceoAccountId = "0.0.2";
  readonly accounts: Map<string, FakeAccount>;
  /** Every transaction that reached consensus, in order. */
  readonly txs: { kind: "CREATE" | "TRANSFER" | "SCHEDULE"; txId: string; detail: string }[] = [];
  #nextKey = 1;
  #nextAccount = 1001;
  #nextTx = 0;
  /** Consensus outcome per transaction id, as the mirror node would report it. */
  readonly statuses = new Map<string, TxStatus>();
  /** While true, the mirror node has not caught up: transactionStatus answers null. */
  mirrorLagging = false;
  /** Throws once from the named method, after its side effect, to model a crash before the caller saw the result. */
  crashAfter: keyof HederaPort | null = null;

  constructor(ceoUsdc6 = 0n) {
    this.accounts = new Map([[this.ceoAccountId, { publicKeyDer: "ceo", evmAddress: null, usdc6: ceoUsdc6 }]]);
  }

  generateWorkerKey(): WorkerKey {
    const n = this.#nextKey++;
    return { privateKey: new Secret(`fake-priv-${n}`), publicKeyDer: `fake-pub-${n}`, evmAddress: `0x${n.toString(16).padStart(40, "0")}` };
  }

  async createAccount(publicKeyDer: string) {
    const n = Number(publicKeyDer.replace("fake-pub-", ""));
    const evmAddress = `0x${n.toString(16).padStart(40, "0")}` as Hex;
    if ([...this.accounts.values()].some((a) => a.evmAddress === evmAddress)) throw new Error("fake hedera: ALIAS_ALREADY_ASSIGNED");
    const accountId = `0.0.${this.#nextAccount++}`;
    this.accounts.set(accountId, { publicKeyDer, evmAddress, usdc6: 0n });
    const txId = this.newTransactionId();
    this.txs.push({ kind: "CREATE", txId, detail: accountId });
    const result = { accountId, txId };
    this.#maybeCrash("createAccount");
    return result;
  }

  async findAccountByEvmAddress(evmAddress: Hex) {
    for (const [id, a] of this.accounts) if (a.evmAddress === evmAddress) return id;
    return null;
  }

  newTransactionId(): string {
    return `${this.ceoAccountId}@${1_700_000_000 + this.#nextTx++}.0`;
  }

  /** Transaction ids whose validity window has passed: submitting one answers EXPIRED. */
  readonly expired = new Set<string>();

  async transferUsdc(t: UsdcTransfer): Promise<SubmitOutcome> {
    if (this.statuses.has(t.txId)) return { kind: "DUPLICATE" };
    if (this.expired.has(t.txId)) return { kind: "EXPIRED" };
    let status: TxStatus = { ok: true, entityId: null };
    try {
      this.#applyTransfer(t);
    } catch (error) {
      status = { ok: false, result: String(error).replace(/^Error: fake hedera: /, "") };
    }
    this.statuses.set(t.txId, status);
    this.txs.push({ kind: "TRANSFER", txId: t.txId, detail: `${t.from}->${t.to}:${t.amountUsdc6}:${t.memo}` });
    if (!status.ok) throw new Error(`fake hedera: ${status.result}`);
    this.#maybeCrash("transferUsdc");
    return { kind: "EXECUTED", entityId: null };
  }

  async transactionStatus(txId: string) {
    return this.mirrorLagging ? null : (this.statuses.get(txId) ?? null);
  }

  #applyTransfer(t: UsdcTransfer) {
    const from = this.#account(t.from);
    const to = this.#account(t.to);
    if (t.amountUsdc6 <= 0n) throw new Error("fake hedera: INVALID_ACCOUNT_AMOUNTS");
    const signed = t.from === this.ceoAccountId || t.signers.some((s) => s.reveal() === from.publicKeyDer.replace("pub", "priv"));
    if (!signed) throw new Error("fake hedera: INVALID_SIGNATURE");
    const credit = t.gasCreditUsdc6 ?? 0n;
    if (from.usdc6 < t.amountUsdc6 + credit) throw new Error("fake hedera: INSUFFICIENT_TOKEN_BALANCE");
    from.usdc6 -= t.amountUsdc6 + credit;
    to.usdc6 += t.amountUsdc6;
    this.#account(this.ceoAccountId).usdc6 += credit;
  }

  /** The HBAR fee each transaction cost the CEO, in USD; transactionFeeUsd answers from here. */
  feeUsd = 0.0001;

  async transactionFeeUsd(txId: string) {
    return this.statuses.get(txId) && !this.mirrorLagging ? this.feeUsd : null;
  }

  readonly schedules = new Map<string, { transfer: ScheduledUsdcTransfer; outcome: ScheduleOutcome }>();

  async scheduleUsdcTransfer(t: ScheduledUsdcTransfer): Promise<SubmitOutcome> {
    if (this.statuses.has(t.txId)) return { kind: "DUPLICATE" };
    const scheduleId = `0.0.${this.#nextAccount++}`;
    this.schedules.set(scheduleId, { transfer: t, outcome: { state: "PENDING" } });
    this.statuses.set(t.txId, { ok: true, entityId: scheduleId });
    this.txs.push({ kind: "SCHEDULE", txId: t.txId, detail: scheduleId });
    this.#maybeCrash("scheduleUsdcTransfer");
    return { kind: "EXECUTED", entityId: scheduleId };
  }

  /** The network reaching `nowSec`: every due schedule executes once, succeeding or failing like a transfer. */
  advanceTo(nowSec: number) {
    for (const s of this.schedules.values()) {
      if (s.outcome.state !== "PENDING" || s.transfer.executeAtSec > nowSec) continue;
      try {
        this.#applyTransfer(s.transfer);
        s.outcome = { state: "EXECUTED", txId: `${s.transfer.txId}?scheduled` };
      } catch (error) {
        s.outcome = { state: "FAILED", result: String(error).replace(/^Error: fake hedera: /, "") };
      }
    }
  }

  async scheduleOutcome(scheduleId: string, _nowSec: number) {
    const s = this.schedules.get(scheduleId);
    if (!s) throw new Error(`fake hedera: INVALID_SCHEDULE_ID ${scheduleId}`);
    return s.outcome;
  }

  /** Messages per topic, in consensus order. */
  readonly topics = new Map<string, Uint8Array[]>();

  async createTopic(_memo: string) {
    const topicId = `0.0.${this.#nextAccount++}`;
    this.topics.set(topicId, []);
    return { topicId };
  }

  async submitMessage(topicId: string, message: Uint8Array) {
    const log = this.topics.get(topicId);
    if (!log) throw new Error(`fake hedera: INVALID_TOPIC_ID ${topicId}`);
    log.push(message);
    return { txId: this.newTransactionId(), sequenceNumber: log.length };
  }

  async usdcBalance(accountId: string) {
    return this.#account(accountId).usdc6;
  }

  #account(id: string): FakeAccount {
    const a = this.accounts.get(id);
    if (!a) throw new Error(`fake hedera: INVALID_ACCOUNT_ID ${id}`);
    return a;
  }

  #maybeCrash(method: keyof HederaPort) {
    if (this.crashAfter !== method) return;
    this.crashAfter = null;
    throw new Error(`fake hedera: crash after ${method}`);
  }
}
