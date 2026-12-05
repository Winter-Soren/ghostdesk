import { describe, expect, it } from "vitest";
import { MemoryWorkerAccountStore, provisionWorkerAccount } from "./accounts";
import { FakeHedera } from "./fake";
import { MemoryJournal } from "./journal";

const SEED = 250_000n;
const setup = () => {
  const h = new FakeHedera(1_000_000n);
  const store = new MemoryWorkerAccountStore();
  const journal = new MemoryJournal();
  const provision = (agentId = 7) => provisionWorkerAccount(h, store, journal, agentId, SEED, { sleep: async () => {} });
  const count = (kind: "CREATE" | "TRANSFER") => h.txs.filter((t) => t.kind === kind).length;
  return { h, store, provision, count };
};

describe("worker account factory", () => {
  it("creates one aliased account per agent and seeds it once", async () => {
    const { h, provision, count } = setup();
    const a = await provision();
    expect(await provision()).toEqual(a);
    expect(await h.usdcBalance(a.accountId)).toBe(SEED);
    expect(await h.findAccountByEvmAddress(a.evmAddress)).toBe(a.accountId);
    expect([count("CREATE"), count("TRANSFER")]).toEqual([1, 1]);
    expect((await provision(8)).accountId).not.toBe(a.accountId);
  });

  it("recovers from a crash after the account was created but before it was stored", async () => {
    const { h, store, provision, count } = setup();
    h.crashAfter = "createAccount";
    await expect(provision()).rejects.toThrow(/crash/);
    expect((await store.get(7))?.accountId).toBeNull(); // the key was stored first
    const a = await provision();
    expect([count("CREATE"), count("TRANSFER")]).toEqual([1, 1]);
    expect(await h.usdcBalance(a.accountId)).toBe(SEED);
  });

  it("recovers from a crash after the seed landed without paying it twice", async () => {
    const { h, provision, count } = setup();
    h.crashAfter = "transferUsdc";
    await expect(provision()).rejects.toThrow(/crash/);
    const a = await provision();
    expect(count("TRANSFER")).toBe(1);
    expect(await h.usdcBalance(a.accountId)).toBe(SEED);
  });

  it("stores the key without it ever serializing", async () => {
    const { store, provision } = setup();
    await provision();
    expect(JSON.stringify(await store.get(7))).toContain('"privateKey":"[redacted]"');
  });

  it("refuses a zero seed", async () => {
    const { h, store } = setup();
    await expect(provisionWorkerAccount(h, store, new MemoryJournal(), 1, 0n)).rejects.toThrow(/positive/);
  });
});
