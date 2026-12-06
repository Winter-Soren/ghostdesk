// How much backrun is there to make? Answered for free from chain state before a worker buys an attestation and
// Ghost Gas: the hook reverts NoBackrunProfit on a losing round trip, and every reverted attempt still costs the
// worker its x402 fees. Pure: pool keys and the PoolManager's slot0 and liquidity words in, a spend out.
import type { PoolKey } from "@ghostdesk/shared";
import { encodeAbiParameters, encodePacked, keccak256, parseAbiParameters, type Address, type Hex } from "viem";

/** v4-core StateLibrary.POOLS_SLOT (v4-core 59d3ecf, the one v4-periphery c6e4754 pins). */
export const V4_POOLS_SLOT = 6n;
/** v4 LPFeeLibrary.DYNAMIC_FEE_FLAG: the pool's fee is set by its hook. */
const DYNAMIC_FEE_FLAG = 0x800000;
const PIPS = 1_000_000n;
const Q96 = 1n << 96n;
const UINT128_MASK = (1n << 128n) - 1n;
const UINT160_MASK = (1n << 160n) - 1n;

/** v4 PoolKey.toId: keccak256(abi.encode(key)). */
export function poolId(key: PoolKey): Hex {
  return keccak256(encodeAbiParameters(parseAbiParameters("address, address, uint24, int24, address"), [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
}

/** Where `pools[id]` (whose first word is slot0) lives in PoolManager storage, for `extsload`. */
export function poolStateSlot(id: Hex): Hex {
  return keccak256(encodePacked(["bytes32", "uint256"], [id, V4_POOLS_SLOT]));
}

/** slot0's low 160 bits are sqrtPriceX96. */
export function sqrtPriceX96(slot0: Hex): bigint {
  return BigInt(slot0) & UINT160_MASK;
}

/** v4 Pool.State.liquidity sits 3 words after slot0 (StateLibrary.LIQUIDITY_OFFSET); its low 128 bits. */
export function liquiditySlot(id: Hex): Hex {
  return `0x${(BigInt(poolStateSlot(id)) + 3n).toString(16).padStart(64, "0")}`;
}

export function liquidity(word: Hex): bigint {
  return BigInt(word) & UINT128_MASK;
}

export interface RouteQuote {
  entrySqrtPriceX96: bigint;
  exitSqrtPriceX96: bigint;
  /** The pools' in-range liquidity. */
  entryLiquidity: bigint;
  exitLiquidity: bigint;
  /** What the hook charges its own backrun swaps now: primeFeePips(currentEntropyWad). */
  primeFeePips: number;
}

/** The fee a backrun swap pays: the hook's prime fee on its own dynamic-fee pools, else the pool's static fee. */
function backrunFeePips(key: PoolKey, hook: Address, primeFeePips: number): bigint {
  const hooked = key.hooks.toLowerCase() === hook.toLowerCase() && (key.fee & DYNAMIC_FEE_FLAG) !== 0;
  return BigInt(hooked ? primeFeePips : key.fee);
}

/** Exact-in output of one v4 swap at constant liquidity, the fee taken from the input (v4 SwapMath). */
function swapOut(amountIn: bigint, zeroForOne: boolean, sqrtP: bigint, L: bigint, feePips: bigint): bigint {
  const a = (amountIn * (PIPS - feePips)) / PIPS;
  if (a === 0n) return 0n;
  if (zeroForOne) {
    const next = (L * Q96 * sqrtP) / (L * Q96 + a * sqrtP);
    return (L * (sqrtP - next)) / Q96;
  }
  const next = sqrtP + (a * Q96) / L;
  return (L * Q96 * (next - sqrtP)) / (next * sqrtP);
}

/** USDC back from spending `spendUsdc6` on the route: buy the token in the entry pool, sell it in the exit pool. */
export function routeOutUsdc6(route: { entry: PoolKey; exit: PoolKey }, usdc: Address, hook: Address, q: RouteQuote, spendUsdc6: bigint): bigint {
  const usdcIs0 = (key: PoolKey) => key.currency0.toLowerCase() === usdc.toLowerCase();
  const token = swapOut(spendUsdc6, usdcIs0(route.entry), q.entrySqrtPriceX96, q.entryLiquidity, backrunFeePips(route.entry, hook, q.primeFeePips));
  return swapOut(token, !usdcIs0(route.exit), q.exitSqrtPriceX96, q.exitLiquidity, backrunFeePips(route.exit, hook, q.primeFeePips));
}

/**
 * The spend, at most `maxSpendUsdc6`, that makes the round trip's profit largest, or 0n when even that profit is
 * under `minProfitUsdc6`: the hook reverts NoBackrunProfit on a losing trip, after the worker paid for it.
 * Profit is concave in the spend (each swap's output is), so a ternary search finds the peak.
 * shortcut: one tick range per pool (no tick crossing), fine while the demo pools hold full-range liquidity;
 * quote through v4's Quoter if they ever get concentrated positions.
 */
export function backrunRoomUsdc6(route: { entry: PoolKey; exit: PoolKey }, usdc: Address, hook: Address, q: RouteQuote, maxSpendUsdc6: bigint, minProfitUsdc6: bigint): bigint {
  if (q.entrySqrtPriceX96 === 0n || q.exitSqrtPriceX96 === 0n || q.entryLiquidity === 0n || q.exitLiquidity === 0n) return 0n;
  const profit = (spend: bigint) => routeOutUsdc6(route, usdc, hook, q, spend) - spend;
  let lo = 0n;
  let hi = maxSpendUsdc6;
  while (hi - lo > 2n) {
    const m1 = lo + (hi - lo) / 3n;
    const m2 = hi - (hi - lo) / 3n;
    if (profit(m1) < profit(m2)) lo = m1;
    else hi = m2;
  }
  let best = lo;
  for (let s = lo + 1n; s <= hi; s++) if (profit(s) > profit(best)) best = s;
  return best > 0n && profit(best) >= minProfitUsdc6 ? best : 0n;
}
