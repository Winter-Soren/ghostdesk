# 004: quantum-core final surface: OZ Merkle, Rust-owned hook fees, quantized wads

**Date:** 2026-12-05 · **Status:** accepted · **Amends:** the frozen `IQuantumCore` (M0) and the AGENTS.md §1 rebate row

## Context

Before contracts start, the Rust engine had to close every input the hook, the vault and the x402 gateway will read. That meant one byte format that Solidity verifies with stock OpenZeppelin, fee numbers that Solidity can reproduce exactly, and the extra outputs the daemon and UI need. No contract code depended on the old vector yet, so changing formats now was cheap.

## Decision

**WOTS+ Merkle tree uses OpenZeppelin sorted pairs.** `parent = keccak256(min(a, b) ‖ max(a, b))`, so `WotsVerifier` calls `MerkleProof.verify(proof, root, leaf)` with no index-bit code. Leaf secrets are `leafSeed = keccak256(masterSeed ‖ uint32 agentId ‖ uint16 leafIndex)` and `sk_c = keccak256(leafSeed ‖ uint8 c)`. The chain hash (40 packed bytes) and the 192-byte `abi.encode` policy leaf are unchanged. `wots-test-vector.json` gains `sigLeaf1`, a second valid leaf for the vault's burn and replay tests.

**Hook fees are computed in Rust and pinned by a vector.** `density::hook_fees(entropyWad)` is the reference for:
- `collapseRatioWad = 1e18 − entropyWad·1e18 / LN_4_WAD`, with `LN_4_WAD = ⌊ln 4 · 1e18⌋ = 1386294361119890618`;
- `dynamicFeePips` 500 → 10,000 and `primeFeePips = dynamicFeePips / 2`;
- `rebateBps` 8000 → 9500.

It is integer math in Solidity's truncation order. `writes_entropy_test_vector` emits `packages/shared/entropy-test-vector.json`: three market regimes (calm, elevated, herding_crash) and six boundary rows around 0 and ln 4. `EntropyRebateHook.computeRebateBps` (and the fee functions) must reproduce every row. The shared constants test pins `REBATE`/`QUANTUM` to that vector.

**Wad values are quantized to 1e-12.** Native and wasm `ln`/`exp` differ by one ulp, which moved `entropyWad` by about 512 wad units and could change an MPS commitment. `to_wad` keeps 12 decimals, and the MPS features use the same conversion. The 18-digit tail was noise in any case.

**`IQuantumCore` amendments.**
- Added `marketEntropy(MarketState)`, `verifyMpsAdherence`, `labCmosFrames`, and `basisProjector(k)`.
- `ludersCollapse(rho, projector)` now takes a density matrix (pass `report.rho`) and returns `LudersReport` with `deltaS`, `probability` and `isStaleSlaViolation`, so the gateway can detect a repeated query.
- `EntropyReport` adds `rho`, `eigenvalues`, `preCrashAlert` and the hook fees; `MpsRisk` adds `recommendedAction`; `PhotonSeed` adds `frameCount`, `meanBrightness` and `histogram`.
- The project currently has a single owner across all lanes, so the four-lane ack collapses to this record.

## Kept on purpose (differences from the M1 brief)

- **One wasm build, no napi or crate split:** decision 003 still holds.
- **The MPS commitment stays `keccak256(abi.encode(int256[24], uint256[4], uint256))`.** `abi.encode` is what Solidity recomputes most cheaply, and the qpu attestation already signs it.
- **The photon seed is still a min-entropy-credited XOR fold of every frame through the public, tag-derived Toeplitz matrix.** The brief proposed only 2 LSBs of the last frame with a caller-supplied Toeplitz seed. A seeded extractor doesn't need a secret seed, and folding all frames credits more entropy. Multi-frame input now also gets a per-pixel temporal Fano factor and fails closed on saturated exposure.

## Consequences

- dev2 (M2.3): verify WOTS+ with `MerkleProof.verify`. M2.4 uses `sigLeaf1`. M2.5 reproduces `entropy-test-vector.json`.
- dev3/dev4: call `ludersCollapse(report.rho, P)` and refund when `isStaleSlaViolation`. Use `labCmosFrames()` for the Genesis fallback, and only for demo seeds.
- `qpu-attestation-test-vector.json` was regenerated. Its signature was reproduced independently with `cast wallet sign --data`.
