# 009: v4 hook v2: return deltas, `hookData`, and where the backrun runs

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** dev2 (`EntropyRebateHook`), dev1 (vectors), dev4 (daemon reads the events) · **Settles:** decision 007 §4 (`afterSwap` backrun)

## What we verified

Source: v4-core `59d3ecf` (2025-05-13), the copy pinned under v4-periphery `c6e4754` in `packages/contracts/foundry.lock`. Read on 2026-12-05 in `src/libraries/Hooks.sol` and `src/interfaces/IHooks.sol`.

- **Flags.** These sit in the hook address's low 14 bits: `AFTER_REMOVE_LIQUIDITY_FLAG = 1<<8`, `BEFORE_SWAP_FLAG = 1<<7`, `AFTER_SWAP_FLAG = 1<<6`, `AFTER_SWAP_RETURNS_DELTA_FLAG = 1<<2`, `AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA_FLAG = 1<<0`. A returns-delta flag without its base flag is an invalid address. `validateHookPermissions` reverts unless the address bits match `getHookPermissions()` exactly, so v2 needs a newly mined address.
- **`afterSwap`** returns `(bytes4, int128)`. The `int128` is a delta on the swap's *unspecified* currency, and it is applied only with `AFTER_SWAP_RETURNS_DELTA_FLAG`. The PoolManager subtracts it from the swapper's delta: a positive value is owed to the hook, which must `take` or `mint` it within the same unlock.
- **`afterRemoveLiquidity`** returns `(bytes4, BalanceDelta)`, applied only with `AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA_FLAG`, with `callerDelta = delta − hookDelta`. A negative hook delta pays the LP more, and the hook settles it, for example by `burn`ing its ERC-6909 claims.
- **`hookData`** is passed byte for byte from `swap`/`modifyLiquidity` to the callbacks. Any caller can set it, so it is input to verify, not trust. `sender` is the router, not the user.
- **`noSelfCall`.** Every callback is skipped when `msg.sender` is the hook itself. The vault-relayed backrun's swaps (made by the hook) therefore skip `beforeSwap` and `afterSwap`. That is how v1 pays the prime fee there, and it stays true in v2.
- **Dynamic fee.** `beforeSwap`'s third return value with `OVERRIDE_FEE_FLAG` sets the LP fee for that swap, on dynamic-fee pools only.

## Decisions

1. **"Imbalancing" is measured against a per-pool epoch anchor.**
   - The first swap a pool sees after each new attestation records that pool's current √price as its anchor.
   - A swap that moves the price away from the anchor (or any swap while price equals the anchor) is imbalancing and pays the entropy curve, or the 3,000-pip fallback when stale. A swap that moves price toward the anchor is rebalancing and pays 200 pips.
   - Fees come from `swap_fee` (M1.7, `entropy-test-vector.json` `swapFees`).
   - Rejected: a price in the attestation. It would turn the qpuSigner into a price oracle and change the EIP-712 type for a value the pool already has.
2. **The `hookData` reasoning check is `abi.encode(uint32 agentId, bytes32 mpsCommitmentHash)`.** It earns the prime (half) fee only when all four hold:
   - `ValidationRegistry` holds that hash for that agent;
   - the validator is the hook's `qpuSigner`;
   - the response is `100` (passed);
   - `lastUpdate` is no older than the attestation max age.

   Otherwise, whether `hookData` is empty, malformed, unknown or forged, the swap pays full fee and does not revert. Requiring the qpuSigner's answer stops an outside agent from self-filing any hash. The freshness window bounds the known limit: anyone who copies valid `hookData` from the mempool gets the discount, but only until the validation ages out (300 s).
3. **`afterSwap` sizes the backrun and does not execute it.**
   - It computes the closed form (M1.8, `backrun.rs`) from the pool's liquidity, its post-swap √price and the epoch anchor as the external price.
   - It emits `BackrunSized(poolId, zeroForOne, amount0, amount1, grossProfit)` when there is profit.
   - Execution stays on Interlock 4 (`executeWithWots` → `executeEntropyBackrun`), so WOTS+ still authorizes every agent trade. Gas is off-chain, so the hook passes `G = 0` and the daemon nets gas before it signs.
   - Rejected: executing in `afterSwap`. Every swapper's transaction would carry the backrun's gas and need hook-held capital. The backrun would also run outside the vault, so no WOTS+ leaf burn and no clone freeze.
4. **The IL reserve is taken in `afterSwap` and paid in `afterRemoveLiquidity`.**
   - On imbalancing swaps, `beforeSwap` sets the LP fee to `feePips − ilReservePips`. `afterSwap` takes `ilReservePips` of the unspecified amount as a positive return delta and `mint`s it as ERC-6909 claims, so the reserve stays inside the PoolManager, per pool and per currency.
   - `afterRemoveLiquidity`, while the current fresh entropy is below `IL_TOPUP_BELOW_ENTROPY_WAD` (½ ln 4), pays the remover `reserve × liquidityRemoved / (poolLiquidity + liquidityRemoved)` of each currency as a negative return delta and `burn`s that many claims.
   - Invariant: everything taken equals everything paid out plus the claim balance.
5. **The attestation max age becomes 300 s.** It changes in the hook, `REBATE.ATTESTATION_MAX_AGE_SEC` and `qpu-attestation-test-vector.json` together (M2.9).

## Correction (2026-12-05, M2.10)

§2 said the validation response must be `100`. [Decision 005](005-contracts-sponsor-apis.md) already defines the response as the qpuSigner's toxicity score (0–100), so it is not a pass flag. The check is instead: the qpuSigner *answered* (`lastUpdate ≠ 0`) for that agent within the attestation max age. How toxic the trade is stays an off-chain penalty (MPS adherence, decision 007).

## Consequences

- The v2 permissions are `beforeSwap`, `afterSwap`, `afterSwapReturnDelta`, `afterRemoveLiquidity` and `afterRemoveLiquidityReturnDelta`. `Deploy.s.sol` mines the address from `getHookPermissions()` instead of a hard-coded flag (M2.13).
- The v1 hook stays deployed and keeps working until M2.13 redeploys.

## Amended by decision 011 (2026-12-05)

[Decision 011](011-hook-audit-fixes.md) changes three things here:

- the backrun prices from the hook's posted entropy;
- IL top-ups go only to positions older than the current attestation, which adds the `beforeAddLiquidity` flag;
- the `hookData` hash is a salted validation `requestHash`.
