import { PrivateKey } from "@hiero-ledger/sdk";
import { describe, expect, it } from "vitest";
import { FakeHedera } from "./fake";
import { mirrorTxId, parsePrivateKey } from "./hiero";
import type { UsdcTransfer } from "./port";
import { Secret } from "./secret";

describe("parsePrivateKey", () => {
  it("reads a raw ECDSA hex key (with or without 0x) and its DER form as the same key", () => {
    const raw = "11".repeat(32);
    const der = PrivateKey.fromStringECDSA(raw).toStringDer();
    const want = PrivateKey.fromStringECDSA(raw).publicKey.toStringDer();
    for (const text of [raw, `0x${raw}`, der]) expect(parsePrivateKey(new Secret(text)).publicKey.toStringDer()).toBe(want);
  });
});

describe("mirrorTxId", () => {
  it("rewrites an SDK transaction id into the mirror node's form", () => {
    expect(mirrorTxId("0.0.2@1700000000.123456789")).toBe("0.0.2-1700000000-123456789");
    expect(() => mirrorTxId("0.0.2")).toThrow(/malformed/);
  });
});

describe("FakeHedera", () => {
  it("moves USDC only with the sender's signature and enough balance", async () => {
    const h = new FakeHedera(1_000n);
    const send = (t: Omit<UsdcTransfer, "txId">) => h.transferUsdc({ ...t, txId: h.newTransactionId() });
    const key = h.generateWorkerKey();
    const { accountId } = await h.createAccount(key.publicKeyDer);
    await send({ from: h.ceoAccountId, to: accountId, amountUsdc6: 600n, signers: [], memo: "seed" });
    await expect(send({ from: accountId, to: h.ceoAccountId, amountUsdc6: 1n, signers: [], memo: "" })).rejects.toThrow(/SIGNATURE/);
    await expect(send({ from: accountId, to: h.ceoAccountId, amountUsdc6: 601n, signers: [key.privateKey], memo: "" })).rejects.toThrow(/BALANCE/);
    await send({ from: accountId, to: h.ceoAccountId, amountUsdc6: 100n, signers: [key.privateKey], memo: "" });
    expect([await h.usdcBalance(h.ceoAccountId), await h.usdcBalance(accountId)]).toEqual([500n, 500n]);
    expect(await h.findAccountByEvmAddress(key.evmAddress)).toBe(accountId);
    await expect(h.createAccount(key.publicKeyDer)).rejects.toThrow(/ALIAS_ALREADY_ASSIGNED/);
  });
});
