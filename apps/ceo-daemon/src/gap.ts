// Is there a backrun to make? Answered for free from chain state before a worker buys an attestation and Ghost Gas:
// the hook reverts NoBackrunProfit once the gap is closed, and every reverted attempt still costs the worker its
// x402 fees. Pure: pool keys and the PoolManager's slot0 words in, a yes or no out.
import type { PoolKey } from "@ghostdesk/shared";
import { encodeAbiParameters, encodePacked, keccak256, parseAbiParameters, type Address, type Hex } from "viem";

/** v4-core StateLibrary.POOLS_SLOT (v4-core 59d3ecf, the one v4-periphery c6e4754 pins). */
export const V4_POOLS_SLOT = 6n;
/** v4 LPFeeLibrary.DYNAMIC_FEE_FLAG: the pool's fee is set by its hook. */
const DYNAMIC_FEE_FLAG = 0x800000;
const PIPS = 1_000_000n;
const Q192 = 1n << 192n;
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

export interface RouteQuote {
  entrySqrtPriceX96: bigint;
  exitSqrtPriceX96: bigint;
  /** What the hook charges its own backrun swaps now: primeFeePips(currentEntropyWad). */
  primeFeePips: number;
}

/** Route tokens per USDC at the pool's price, as num/den: sqrtPrice² / 2^192 is currency1 per currency0. */
function tokenPerUsdc(key: PoolKey, usdc: Address, sqrtX96: bigint): [bigint, bigint] {
  const price = sqrtX96 * sqrtX96;
  return key.currency0.toLowerCase() === usdc.toLowerCase() ? [price, Q192] : [Q192, price];
}

/** The fee a backrun swap pays: the hook's prime fee on its own dynamic-fee pools, else the pool's static fee. */
function backrunFeePips(key: PoolKey, hook: Address, primeFeePips: number): bigint {
  const hooked = key.hooks.toLowerCase() === hook.toLowerCase() && (key.fee & DYNAMIC_FEE_FLAG) !== 0;
  return BigInt(hooked ? primeFeePips : key.fee);
}

/**
 * True when buying the route token in the entry pool and selling it in the exit pool returns more USDC than it
 * spends after both pools' fees, at the current prices.
 * shortcut: marginal prices only, so a spend large enough to move the price past the gap can still revert; the
 * leaf cap keeps spends small. Simulate the two swaps (a v4 quoter) if that ever bites.
 */
export function backrunGapOpen(route: { entry: PoolKey; exit: PoolKey }, usdc: Address, hook: Address, q: RouteQuote): boolean {
  if (q.entrySqrtPriceX96 === 0n || q.exitSqrtPriceX96 === 0n) return false; // an uninitialized pool has no price
  const [entryNum, entryDen] = tokenPerUsdc(route.entry, usdc, q.entrySqrtPriceX96);
  const [exitNum, exitDen] = tokenPerUsdc(route.exit, usdc, q.exitSqrtPriceX96);
  const keepEntry = PIPS - backrunFeePips(route.entry, hook, q.primeFeePips);
  const keepExit = PIPS - backrunFeePips(route.exit, hook, q.primeFeePips);
  // USDC back per USDC = (entryNum/entryDen) · (exitDen/exitNum) · keepEntry/PIPS · keepExit/PIPS > 1, cross-multiplied.
  return entryNum * exitDen * keepEntry * keepExit > entryDen * exitNum * PIPS * PIPS;
}
