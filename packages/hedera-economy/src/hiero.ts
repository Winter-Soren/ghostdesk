// Real HederaPort over @hiero-ledger/sdk 2.90.1 (decision 012). The only file that imports the SDK.
import { HEDERA, type Hex } from "@ghostdesk/shared";
import {
  AccountCreateTransaction,
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  PublicKey,
  ScheduleCreateTransaction,
  Status,
  StatusError,
  Timestamp,
  TokenAssociateTransaction,
  TopicCreateTransaction,
  TopicMessageSubmitTransaction,
  TransactionId,
  TransferTransaction,
} from "@hiero-ledger/sdk";
import type { HederaConfig } from "./config";
import type { MirrorClient } from "./mirror";
import type { HederaPort, SubmitOutcome } from "./port";
import { Secret } from "./secret";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 5;

/** A DER key (hex starting "30") or a raw ECDSA hex key, the two formats the Hedera portal exports. */
export function parsePrivateKey(key: Secret): PrivateKey {
  const text = key.reveal().replace(/^0x/, "");
  return text.startsWith("30") ? PrivateKey.fromStringDer(text) : PrivateKey.fromStringECDSA(text);
}

/** A resubmitted id the network already has (DUPLICATE) or can no longer accept (EXPIRED); anything else throws. */
function duplicateOrExpired(error: unknown): SubmitOutcome {
  const status = error instanceof StatusError ? error.status.toString() : null;
  if (status === Status.DuplicateTransaction.toString()) return { kind: "DUPLICATE" };
  if (status === Status.TransactionExpired.toString()) return { kind: "EXPIRED" };
  throw error;
}

interface ExchangeRateBody {
  current_rate: { cent_equivalent: number; hbar_equivalent: number };
}

const TINYBAR_PER_HBAR = 1e8;
const CENTS_PER_USD = 100;

/** A fee in tinybars, in USD at the network's rate (`cent_equivalent` cents per `hbar_equivalent` HBAR). */
export function tinybarToUsd(feeTinybar: number, rate: ExchangeRateBody["current_rate"]): number {
  return (feeTinybar / TINYBAR_PER_HBAR) * (rate.cent_equivalent / rate.hbar_equivalent) / CENTS_PER_USD;
}

/** SDK `0.0.2@1700000000.123456789` → mirror `0.0.2-1700000000-123456789`. */
export function mirrorTxId(txId: string): string {
  const [account, time] = txId.split("@");
  if (!account || !time) throw new Error(`hedera: malformed transaction id ${txId}`);
  return `${account}-${time.replace(".", "-")}`;
}

/** A client for the configured network with the CEO as operator, so the CEO pays every fee. */
function ceoClient(config: HederaConfig): Client {
  return Client.forName(config.network)
    .setOperator(config.ceoAccountId, parsePrivateKey(config.ceoPrivateKey))
    .setRequestTimeout(REQUEST_TIMEOUT_MS)
    .setMaxAttempts(MAX_ATTEMPTS);
}

/** One-time account setup: lets the CEO hold the network's USDC. Safe to repeat; an existing association is kept. */
export async function associateCeoWithUsdc(config: HederaConfig): Promise<"ASSOCIATED" | "ALREADY_ASSOCIATED"> {
  const client = ceoClient(config);
  try {
    const response = await new TokenAssociateTransaction().setAccountId(config.ceoAccountId).setTokenIds([config.usdcTokenId]).execute(client);
    await response.getReceipt(client);
    return "ASSOCIATED";
  } catch (error) {
    const status = error instanceof StatusError ? error.status.toString() : null;
    if (status === Status.TokenAlreadyAssociatedToAccount.toString()) return "ALREADY_ASSOCIATED";
    throw error;
  } finally {
    client.close();
  }
}

export function createHieroPort(config: HederaConfig, mirror: MirrorClient): HederaPort {
  const client = ceoClient(config);

  return {
    ceoAccountId: config.ceoAccountId,

    generateWorkerKey() {
      const key = PrivateKey.generateECDSA();
      return {
        privateKey: new Secret(key.toStringDer()),
        publicKeyDer: key.publicKey.toStringDer(),
        evmAddress: `0x${key.publicKey.toEvmAddress()}` as Hex,
      };
    },

    async createAccount(publicKeyDer) {
      const response = await new AccountCreateTransaction()
        .setECDSAKeyWithAlias(PublicKey.fromString(publicKeyDer))
        .setMaxAutomaticTokenAssociations(HEDERA.MAX_AUTO_TOKEN_ASSOCIATIONS)
        .setInitialBalance(new Hbar(0))
        .execute(client);
      const receipt = await response.getReceipt(client);
      if (!receipt.accountId) throw new Error(`hedera: account create ${response.transactionId.toString()} returned no account id`);
      return { accountId: receipt.accountId.toString(), txId: response.transactionId.toString() };
    },

    async findAccountByEvmAddress(evmAddress) {
      const account = (await mirror.getJson(`/api/v1/accounts/${evmAddress}`)) as { account?: string } | null;
      return account?.account ?? null;
    },

    newTransactionId() {
      return TransactionId.generate(config.ceoAccountId).toString();
    },

    async transferUsdc(t) {
      const tx = new TransferTransaction()
        .setTransactionId(TransactionId.fromString(t.txId))
        .addTokenTransfer(config.usdcTokenId, t.from, -(t.amountUsdc6 + (t.gasCreditUsdc6 ?? 0n)))
        .addTokenTransfer(config.usdcTokenId, t.to, t.amountUsdc6)
        .setTransactionMemo(t.memo);
      if (t.gasCreditUsdc6) tx.addTokenTransfer(config.usdcTokenId, config.ceoAccountId, t.gasCreditUsdc6);
      tx.freezeWith(client);
      for (const signer of t.signers) await tx.sign(parsePrivateKey(signer));
      try {
        const response = await tx.execute(client);
        await response.getReceipt(client); // throws on anything but SUCCESS
        return { kind: "EXECUTED", entityId: null };
      } catch (error) {
        return duplicateOrExpired(error);
      }
    },

    async transactionStatus(txId) {
      const body = (await mirror.getJson(`/api/v1/transactions/${mirrorTxId(txId)}`)) as {
        transactions?: { result: string; scheduled: boolean; entity_id?: string | null }[];
      } | null;
      const tx = body?.transactions?.find((t) => !t.scheduled);
      if (!tx) return null;
      return tx.result === "SUCCESS" ? { ok: true, entityId: tx.entity_id ?? null } : { ok: false, result: tx.result };
    },

    async transactionFeeUsd(txId) {
      const body = (await mirror.getJson(`/api/v1/transactions/${mirrorTxId(txId)}`)) as {
        transactions?: { charged_tx_fee: number; scheduled: boolean }[];
      } | null;
      const tx = body?.transactions?.find((t) => !t.scheduled);
      if (!tx) return null;
      const rate = (await mirror.getJson("/api/v1/network/exchangerate")) as ExchangeRateBody | null;
      if (!rate) throw new Error("mirror: no HBAR exchange rate");
      return tinybarToUsd(tx.charged_tx_fee, rate.current_rate);
    },

    async scheduleUsdcTransfer(t) {
      const inner = new TransferTransaction()
        .addTokenTransfer(config.usdcTokenId, t.from, -t.amountUsdc6)
        .addTokenTransfer(config.usdcTokenId, t.to, t.amountUsdc6);
      const tx = new ScheduleCreateTransaction()
        .setTransactionId(TransactionId.fromString(t.txId))
        .setScheduledTransaction(inner)
        .setPayerAccountId(AccountId.fromString(config.ceoAccountId))
        .setExpirationTime(Timestamp.fromDate(new Date(t.executeAtSec * 1000)))
        .setWaitForExpiry(true)
        .setScheduleMemo(t.memo)
        .freezeWith(client);
      for (const signer of t.signers) await tx.sign(parsePrivateKey(signer));
      try {
        const response = await tx.execute(client);
        const receipt = await response.getReceipt(client);
        return { kind: "EXECUTED", entityId: receipt.scheduleId?.toString() ?? null };
      } catch (error) {
        return duplicateOrExpired(error);
      }
    },

    async scheduleOutcome(scheduleId, nowSec) {
      const schedule = (await mirror.getJson(`/api/v1/schedules/${scheduleId}`)) as {
        executed_timestamp: string | null;
        expiration_time: string | null;
        deleted: boolean;
      } | null;
      if (!schedule) throw new Error(`mirror: unknown schedule ${scheduleId}`);
      if (schedule.deleted) return { state: "FAILED", result: "SCHEDULE_DELETED" };
      if (schedule.executed_timestamp) {
        const body = (await mirror.getJson(`/api/v1/transactions?timestamp=${schedule.executed_timestamp}`)) as {
          transactions?: { result: string; transaction_id: string }[];
        } | null;
        const tx = body?.transactions?.[0];
        if (!tx) return { state: "PENDING" }; // executed, but the mirror node has not indexed the transaction yet
        return tx.result === "SUCCESS" ? { state: "EXECUTED", txId: tx.transaction_id } : { state: "FAILED", result: tx.result };
      }
      const expiresAt = Number(schedule.expiration_time ?? Number.POSITIVE_INFINITY);
      return nowSec > expiresAt + HEDERA.SCHEDULE_SETTLE_GRACE_SEC ? { state: "FAILED", result: "NEVER_EXECUTED" } : { state: "PENDING" };
    },

    async createTopic(memo) {
      const response = await new TopicCreateTransaction().setTopicMemo(memo).setSubmitKey(parsePrivateKey(config.ceoPrivateKey).publicKey).execute(client);
      const receipt = await response.getReceipt(client);
      if (!receipt.topicId) throw new Error(`hedera: topic create ${response.transactionId.toString()} returned no topic id`);
      return { topicId: receipt.topicId.toString() };
    },

    async submitMessage(topicId, message) {
      // One chunk only: the ledger refuses anything larger before it gets here.
      const response = await new TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(message).setMaxChunks(1).execute(client);
      const receipt = await response.getReceipt(client);
      return { txId: response.transactionId.toString(), sequenceNumber: Number(receipt.topicSequenceNumber ?? 0) };
    },

    async usdcBalance(accountId) {
      const body = (await mirror.getJson(`/api/v1/accounts/${accountId}/tokens?token.id=${config.usdcTokenId}`)) as {
        tokens?: { balance: number }[];
      } | null;
      return BigInt(body?.tokens?.[0]?.balance ?? 0);
    },
  };
}
