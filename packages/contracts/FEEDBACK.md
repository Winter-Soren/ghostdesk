# Uniswap v4 builder feedback: ghost-desk

**What we built.** `EntropyRebateHook` is a v4 hook that prices swaps and shares backrun profit according to the entropy of the order flow.
- `beforeSwap` returns a dynamic LP fee: 0.05% when flow is diverse, rising to 1% when agents herd.
- Backruns can only be submitted through a post-quantum WOTS+ vault. Their profit is donated to the hooked pool's LPs: 80% when flow is diverse, up to 95% when agents herd.

**Versions.** v4-core `59d3ecf5` (2025-05-13), vendored through v4-periphery `c6e4754`. Built 2026-12-03 to 2026-12-10 with Foundry, solc 0.8.26, cancun, via-IR.

Measured on a local PoolManager (`forge test`; `.gas-snapshot` holds the full table):

| Path | Gas |
| :--- | ---: |
| Relayed backrun: WOTS+ verify, two exact-input swaps, `donate` to LPs, `take` | 355k |
| WOTS+ signature verify alone (67 chains, 6-level Merkle proof) | 82k |
| Clone detected: valid signature on a burned leaf freezes the vault | 107k |

## What worked well

- **Flash accounting made the backrun small.** Both legs, the LP donation and the payout come down to one `unlock`, one `take` of the net USDC delta and no `settle` at all. The agent's stake never has to enter the PoolManager.
- **`beforeSwap` fee override** (`fee | OVERRIDE_FEE_FLAG`) is the right primitive for a per-swap risk price. It needed no storage writes on the swap path.
- **`donate`** turned "rebate to LPs" into one call, and LPs see it as fee growth. Our integration test checks `feeGrowthGlobal0` rising.
- **`Deployers` and the test routers** let us run a whole agent lifecycle, from identity to guillotine, against a real PoolManager in about 50 lines of setup.

## Friction, in the order we hit it

1. **`BaseHook` disappeared from v4-periphery** (moved to the uniswap-hooks repo in PR #510). Most tutorials and templates still import it from periphery.
   - We implemented `IHooks` directly: ten functions, nine of which revert.
   - Suggestion: a one-line pointer in the periphery README, or a deprecation stub that fails with a message naming the new repo.
2. **PoolManager needs `optimizer_runs = 44444444` with via-IR**, or a project that imports it for tests fails with "stack too deep".
   - The error points into v4-core, not into our code, so the fix wasn't obvious.
   - Suggestion: document the required compiler settings next to the install command.
3. **Hooks don't see their own swaps** (`Hooks.noSelfCall`).
   - Our backrun swaps from the hook, so `beforeSwap` never ran for it, and the pool's stored LP fee applied instead (0 on a fresh dynamic-fee pool).
   - The behaviour is reasonable, but we found it only by reading `Hooks.sol`.
   - We now call `updateDynamicLPFee` with the "prime" fee before our own legs.
   - Suggestion: one sentence in the hooks docs, "a hook's own calls into the PoolManager skip its callbacks".
4. **`HookMiner` lives in `v4-periphery/test/shared`.**
   - Deploy scripts import from a test folder, and its `deployer` argument behaves differently in `forge test` (the test contract) and `forge script` (the CREATE2 factory).
   - We deploy through the factory explicitly so both match.
   - Suggestion: ship it under `src/utils` with one address-computation path.
5. **v4-periphery has no release tags.** We pinned a commit hash in `foundry.lock`. A tagged release would make audits and reproducible builds simpler.
6. **The docs URL redirects twice** (`docs.uniswap.org` → `developers.uniswap.org` → an `.mdx` route). Fine in a browser, but awkward for scripts and agents that cite the deployments page.

## What we'd like next

- A typed helper for "the hook's own exact-input swap → output amount". Each team re-derives which sign of `BalanceDelta` to read for `zeroForOne`.
- A documented pattern for hooks that need off-chain signed inputs: an EIP-712 attestation passed in `hookData`, versus stored state like ours (`postAttestation`). How long attested state should stay valid is a recurring design question.
