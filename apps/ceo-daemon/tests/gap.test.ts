import { deployments, type PoolKey } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { backrunGapOpen, poolId, poolStateSlot, sqrtPriceX96 } from "../src/gap";

const route = deployments.evm.pools;
if (!route) throw new Error("gap tests need deployments.json evm.pools");
const USDC = deployments.evm.external.USDC;
const HOOK = route.entry.hooks;
/** Read from Base Sepolia on 2026-12-06, after the first demo run's whale dump: the gap was open. */
const LIVE = { entrySqrtPriceX96: 97_714_337_776_704_302_148_772_271_184n, exitSqrtPriceX96: 88_702_438_266_751_378_874_568_520_685n, primeFeePips: 250 };
const ONE = 1n << 96n;
/** sqrtPriceX96 for a currency1-per-currency0 price, to ~12 significant digits. */
const sqrtFor = (price: number) => (BigInt(Math.round(Math.sqrt(price) * 2 ** 40)) * ONE) >> 40n;

describe("backrun gap", () => {
  it("derives the deployed pools' ids and their PoolManager storage slots", () => {
    // These ids returned live slot0 words through PoolManager.extsload, so the derivation matches v4-core.
    expect(poolId(route.entry)).toBe("0x13ad0737ddaaa20a35ab52e1dd1916538621bebffc1655dc015b2312a6410c35");
    expect(poolId(route.exit)).toBe("0x989a16d5639f9df820e322f0fb34600684775779700bf297f84c1db6a577a602");
    expect(poolStateSlot(poolId(route.entry))).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("reads sqrtPriceX96 from slot0's low 160 bits, ignoring tick and fees above them", () => {
    const word = `0x${(0xabcn << 160n | 12_345n).toString(16).padStart(64, "0")}` as const;
    expect(sqrtPriceX96(word)).toBe(12_345n);
  });

  it("is open after a whale dump: the entry pool sells the token cheap", () => {
    expect(backrunGapOpen(route, USDC, HOOK, LIVE)).toBe(true);
  });

  it("is closed at equal prices, and while the gap is smaller than both pools' fees", () => {
    const at = (entry: number, exit: number, primeFeePips = 250) => backrunGapOpen(route, USDC, HOOK, { entrySqrtPriceX96: sqrtFor(entry), exitSqrtPriceX96: sqrtFor(exit), primeFeePips });
    expect(at(1.25, 1.25)).toBe(false);
    // Fees: 250 pips (prime, hooked entry) + 500 pips (static exit) ≈ 0.075%.
    expect(at(1.25 * 1.0005, 1.25)).toBe(false);
    expect(at(1.25 * 1.001, 1.25)).toBe(true);
    // A high prime fee closes the same gap.
    expect(at(1.25 * 1.001, 1.25, 10_000)).toBe(false);
    // Backwards: the token is dearer at entry, so the round trip loses.
    expect(at(1.25, 1.5)).toBe(false);
  });

  it("prices the same way when USDC is currency1", () => {
    const flip = (k: PoolKey): PoolKey => ({ ...k, currency0: k.currency1, currency1: k.currency0 });
    const flipped = { entry: flip(route.entry), exit: flip(route.exit) };
    // Inverting both prices keeps tokens-per-USDC the same.
    const inv = (s: bigint) => (ONE * ONE) / s;
    expect(backrunGapOpen(flipped, USDC, HOOK, { ...LIVE, entrySqrtPriceX96: inv(LIVE.entrySqrtPriceX96), exitSqrtPriceX96: inv(LIVE.exitSqrtPriceX96) })).toBe(true);
    expect(backrunGapOpen(flipped, USDC, HOOK, { ...LIVE, entrySqrtPriceX96: inv(LIVE.exitSqrtPriceX96), exitSqrtPriceX96: inv(LIVE.entrySqrtPriceX96) })).toBe(false);
  });

  it("is closed when either pool has no price yet", () => {
    expect(backrunGapOpen(route, USDC, HOOK, { ...LIVE, exitSqrtPriceX96: 0n })).toBe(false);
  });
});
