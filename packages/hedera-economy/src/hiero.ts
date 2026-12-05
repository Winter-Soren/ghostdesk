// Real HederaPort over @hiero-ledger/sdk 2.90.1 (decision 012). The only file that imports the SDK.
import { HEDERA, type Hex } from "@ghostdesk/shared";
import {
  AccountCreateTransaction,
  Client,
  Hbar,
  PrivateKey,
  PublicKey,
  TransferTransaction,
} from "@hiero-ledger/sdk";
import type { HederaConfig } from "./config";
import type { MirrorClient } from "./mirror";
import type { HederaPort } from "./port";
import { Secret } from "./secret";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 5;

/** A DER key (hex starting "30") or a raw ECDSA hex key, the two formats the Hedera portal exports. */
export function parsePrivateKey(key: Secret): PrivateKey {
  const text = key.reveal().replace(/^0x/, "");
  return text.startsWith("30") ? PrivateKey.fromStringDer(text) : PrivateKey.fromStringECDSA(text);
}

export function createHieroPort(config: HederaConfig, mirror: MirrorClient): HederaPort {
  const ceoKey = parsePrivateKey(config.ceoPrivateKey);
  const client = Client.forName(config.network)
    .setOperator(config.ceoAccountId, ceoKey)
    .setRequestTimeout(REQUEST_TIMEOUT_MS)
    .setMaxAttempts(MAX_ATTEMPTS);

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

    async transferUsdc(t) {
      const tx = new TransferTransaction()
        .addTokenTransfer(config.usdcTokenId, t.from, -t.amountUsdc6)
        .addTokenTransfer(config.usdcTokenId, t.to, t.amountUsdc6)
        .setTransactionMemo(t.memo)
        .freezeWith(client);
      for (const signer of t.signers) await tx.sign(parsePrivateKey(signer));
      const response = await tx.execute(client);
      await response.getReceipt(client); // throws ReceiptStatusError on anything but SUCCESS
      return { txId: response.transactionId.toString() };
    },

    async usdcBalance(accountId) {
      const body = (await mirror.getJson(`/api/v1/accounts/${accountId}/tokens?token.id=${config.usdcTokenId}`)) as {
        tokens?: { balance: number }[];
      } | null;
      return BigInt(body?.tokens?.[0]?.balance ?? 0);
    },
  };
}
