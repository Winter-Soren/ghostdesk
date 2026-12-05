import { describe, expect, it } from "vitest";
import { FakeHedera } from "./fake";
import { MemoryJournal } from "./journal";
import { TransferFailedError, transferOnce } from "./transfer-once";

const setup = async () => {
  const h = new FakeHedera(1_000n);
  const key = h.generateWorkerKey();
  const { accountId } = await h.createAccount(key.publicKeyDer);
  const journal = new MemoryJournal();
  const pay = (amountUsdc6 = 100n) =>
    transferOnce(h, journal, "payout:1", { from: h.ceoAccountId, to: accountId, amountUsdc6, signers: [], memo: "p" }, { sleep: async () => {}, statusPolls: 3 });
  const transfers = () => h.txs.filter((t) => t.kind === "TRANSFER").length;
  return { h, accountId, journal, pay, transfers };
};

describe("transferOnce", () => {
  it("pays once per key, however often it is called", async () => {
    const { h, accountId, pay, transfers } = await setup();
    const first = await pay();
    expect(await pay()).toBe(first);
    expect(transfers()).toBe(1);
    expect(await h.usdcBalance(accountId)).toBe(100n);
  });

  it("survives a crash after consensus: the retry finds the journaled id and pays nothing more", async () => {
    const { h, accountId, pay, transfers } = await setup();
    h.crashAfter = "transferUsdc";
    await expect(pay()).rejects.toThrow(/crash/);
    h.mirrorLagging = true; // the retry cannot see the result yet: it resubmits, the network says duplicate
    const retry = pay();
    h.mirrorLagging = false;
    await retry;
    expect(transfers()).toBe(1);
    expect(await h.usdcBalance(accountId)).toBe(100n);
  });

  it("re-issues an id that expired before it ever reached consensus", async () => {
    const { h, journal, pay, transfers } = await setup();
    const stale = h.newTransactionId();
    await journal.put("transfer:payout:1", stale);
    h.expired.add(stale);
    const txId = await pay();
    expect(txId).not.toBe(stale);
    expect(await journal.get("transfer:payout:1")).toBe(txId);
    expect(transfers()).toBe(1);
  });

  it("reports a failed transfer with its Hedera result, and keeps reporting it", async () => {
    const { pay } = await setup();
    await expect(pay(5_000n)).rejects.toThrow(/INSUFFICIENT_TOKEN_BALANCE/);
    await expect(pay(5_000n)).rejects.toBeInstanceOf(TransferFailedError);
  });

  it("gives up loudly when the mirror node never learns the outcome", async () => {
    const { h, pay } = await setup();
    h.crashAfter = "transferUsdc";
    await expect(pay()).rejects.toThrow(/crash/);
    h.mirrorLagging = true;
    await expect(pay()).rejects.toThrow(/still unknown/);
  });
});
