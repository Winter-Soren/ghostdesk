import { PrivateKey } from "@hiero-ledger/sdk";
import { describe, expect, it } from "vitest";
import { FakeHedera } from "./fake";
import { parsePrivateKey } from "./hiero";
import { Secret } from "./secret";

describe("parsePrivateKey", () => {
  it("reads a raw ECDSA hex key (with or without 0x) and its DER form as the same key", () => {
    const raw = "11".repeat(32);
    const der = PrivateKey.fromStringECDSA(raw).toStringDer();
    const want = PrivateKey.fromStringECDSA(raw).publicKey.toStringDer();
    for (const text of [raw, `0x${raw}`, der]) expect(parsePrivateKey(new Secret(text)).publicKey.toStringDer()).toBe(want);
  });
});

describe("FakeHedera", () => {
  it("moves USDC only with the sender's signature and enough balance", async () => {
    const h = new FakeHedera(1_000n);
    const key = h.generateWorkerKey();
    const { accountId } = await h.createAccount(key.publicKeyDer);
    await h.transferUsdc({ from: h.ceoAccountId, to: accountId, amountUsdc6: 600n, signers: [], memo: "seed" });
    await expect(h.transferUsdc({ from: accountId, to: h.ceoAccountId, amountUsdc6: 1n, signers: [], memo: "" })).rejects.toThrow(/SIGNATURE/);
    await expect(h.transferUsdc({ from: accountId, to: h.ceoAccountId, amountUsdc6: 601n, signers: [key.privateKey], memo: "" })).rejects.toThrow(/BALANCE/);
    await h.transferUsdc({ from: accountId, to: h.ceoAccountId, amountUsdc6: 100n, signers: [key.privateKey], memo: "" });
    expect([await h.usdcBalance(h.ceoAccountId), await h.usdcBalance(accountId)]).toEqual([500n, 500n]);
    expect(await h.findAccountByEvmAddress(key.evmAddress)).toBe(accountId);
    await expect(h.createAccount(key.publicKeyDer)).rejects.toThrow(/ALIAS_ALREADY_ASSIGNED/);
  });
});
