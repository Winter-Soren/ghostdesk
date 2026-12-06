import { deployments, type PoolKey } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { backrunRoomUsdc6, liquidity, liquiditySlot, poolId, poolStateSlot, routeOutUsdc6, sqrtPriceX96, type RouteQuote } from "../src/gap";

const route = deployments.evm.pools;
if (!route) throw new Error("gap tests need deployments.json evm.pools");
const USDC = deployments.evm.external.USDC;
const HOOK = route.entry.hooks;
const L = { entryLiquidity: 15_433_845n, exitLiquidity: 23_150_767n };
/** Base Sepolia on 2026-12-06 after a whale dump: the gap was open. */
const OPEN: RouteQuote = { entrySqrtPriceX96: 97_714_337_776_704_302_148_772_271_184n, exitSqrtPriceX96: 88_702_438_266_751_378_874_568_520_685n, ...L, primeFeePips: 250 };
/** Base Sepolia on 2026-12-06 after rehearsal 5's backrun: the hook reverted NoBackrunProfit(550000, 512731) here. */
const SPENT: RouteQuote = { entrySqrtPriceX96: 102_252_067_583_767_394_290_390_148_406n, exitSqrtPriceX96: 102_013_859_562_876_079_108_325_336_178n, ...L, primeFeePips: 1_027 };
const CAP = 1_000_000n;
const MIN_PROFIT = 2_000n;
const room = (q: RouteQuote, r: { entry: PoolKey; exit: PoolKey } = route) => backrunRoomUsdc6(r, USDC, HOOK, q, CAP, MIN_PROFIT);
const ONE = 1n << 96n;

describe("backrun gap", () => {
  it("derives the deployed pools' ids and their PoolManager storage slots", () => {
    // These ids returned live slot0 words through PoolManager.extsload, so the derivation matches v4-core.
    expect(poolId(route.entry)).toBe("0x827c21dfc3391cb0b0e3459d122589136207cf3bc661e27174796fcdf93372c2");
    expect(poolId(route.exit)).toBe("0x509d5b1be816c1b75e702043b4c4bd86bc6f03afcf24957860e30daeab72e42a");
    expect(poolStateSlot(poolId(route.entry))).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("reads sqrtPriceX96 from slot0's low 160 bits, and liquidity from the low 128 bits three words on", () => {
    const word = `0x${(0xabcn << 160n | 12_345n).toString(16).padStart(64, "0")}` as const;
    expect(sqrtPriceX96(word)).toBe(12_345n);
    expect(liquidity(`0x${(7n << 128n | 99n).toString(16).padStart(64, "0")}`)).toBe(99n);
    const id = poolId(route.entry);
    expect(BigInt(liquiditySlot(id)) - BigInt(poolStateSlot(id))).toBe(3n);
  });

  it("prices a round trip as the hook does: within 0.1% of what it returned on chain", () => {
    const out = routeOutUsdc6(route, USDC, HOOK, SPENT, 550_000n);
    expect(Number(out)).toBeGreaterThan(512_731 * 0.999);
    expect(Number(out)).toBeLessThan(512_731 * 1.001);
  });

  it("finds no room on the route the hook just refused, though its marginal prices still show a gap", () => {
    expect(room(SPENT)).toBe(0n);
  });

  it("sizes a spend after a whale dump to the profit peak, below the cap, where a bigger spend earns less", () => {
    const best = room(OPEN);
    expect(best).toBeGreaterThan(0n);
    expect(best).toBeLessThan(CAP);
    const profit = (s: bigint) => routeOutUsdc6(route, USDC, HOOK, OPEN, s) - s;
    expect(profit(best)).toBeGreaterThanOrEqual(MIN_PROFIT);
    expect(profit(best)).toBeGreaterThanOrEqual(profit(best + 10_000n));
    expect(profit(best)).toBeGreaterThanOrEqual(profit(best - 10_000n));
    expect(profit(CAP)).toBeLessThan(profit(best));
  });

  it("finds no room at equal prices, or when the token is dearer at entry", () => {
    expect(room({ ...OPEN, entrySqrtPriceX96: OPEN.exitSqrtPriceX96 })).toBe(0n);
    expect(room({ ...OPEN, entrySqrtPriceX96: OPEN.exitSqrtPriceX96, exitSqrtPriceX96: OPEN.entrySqrtPriceX96 })).toBe(0n);
  });

  it("prices the same way when USDC is currency1", () => {
    const flip = (k: PoolKey): PoolKey => ({ ...k, currency0: k.currency1, currency1: k.currency0 });
    const inv = (s: bigint) => (ONE * ONE) / s;
    const flipped = { entry: flip(route.entry), exit: flip(route.exit) };
    const best = room({ ...OPEN, entrySqrtPriceX96: inv(OPEN.entrySqrtPriceX96), exitSqrtPriceX96: inv(OPEN.exitSqrtPriceX96) }, flipped);
    expect(Number(best)).toBeCloseTo(Number(room(OPEN)), -4);
  });

  it("finds no room while either pool is uninitialized or empty", () => {
    expect(room({ ...OPEN, exitSqrtPriceX96: 0n })).toBe(0n);
    expect(room({ ...OPEN, entryLiquidity: 0n })).toBe(0n);
  });
});
