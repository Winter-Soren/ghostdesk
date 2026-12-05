// In-memory HederaPort for tests: enforces the rules the network would (signatures, balances, alias uniqueness).
import type { Hex } from "@ghostdesk/shared";
import type { HederaPort, UsdcTransfer, WorkerKey } from "./port";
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
  readonly txs: { kind: "CREATE" | "TRANSFER"; txId: string; detail: string }[] = [];
  #nextKey = 1;
  #nextAccount = 1001;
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
    const result = { accountId, txId: this.#record("CREATE", accountId) };
    this.#maybeCrash("createAccount");
    return result;
  }

  async findAccountByEvmAddress(evmAddress: Hex) {
    for (const [id, a] of this.accounts) if (a.evmAddress === evmAddress) return id;
    return null;
  }

  async transferUsdc(t: UsdcTransfer) {
    const from = this.#account(t.from);
    const to = this.#account(t.to);
    if (t.amountUsdc6 <= 0n) throw new Error("fake hedera: INVALID_ACCOUNT_AMOUNTS");
    const signed = t.from === this.ceoAccountId || t.signers.some((s) => s.reveal() === from.publicKeyDer.replace("pub", "priv"));
    if (!signed) throw new Error("fake hedera: INVALID_SIGNATURE");
    if (from.usdc6 < t.amountUsdc6) throw new Error("fake hedera: INSUFFICIENT_TOKEN_BALANCE");
    from.usdc6 -= t.amountUsdc6;
    to.usdc6 += t.amountUsdc6;
    const result = { txId: this.#record("TRANSFER", `${t.from}->${t.to}:${t.amountUsdc6}:${t.memo}`) };
    this.#maybeCrash("transferUsdc");
    return result;
  }

  async usdcBalance(accountId: string) {
    return this.#account(accountId).usdc6;
  }

  #account(id: string): FakeAccount {
    const a = this.accounts.get(id);
    if (!a) throw new Error(`fake hedera: INVALID_ACCOUNT_ID ${id}`);
    return a;
  }

  #record(kind: "CREATE" | "TRANSFER", detail: string): string {
    const txId = `${this.ceoAccountId}@${1_700_000_000 + this.txs.length}.0`;
    this.txs.push({ kind, txId, detail });
    return txId;
  }

  #maybeCrash(method: keyof HederaPort) {
    if (this.crashAfter !== method) return;
    this.crashAfter = null;
    throw new Error(`fake hedera: crash after ${method}`);
  }
}
