# TASKS.md: milestone graph and lane ownership

Rules: [`AGENTS.md`](AGENTS.md). Submission deadline: **Dec 10 2026**.
Tick only boxes inside **your own lane section**, in the same PR that lands the work, and flip the README tracker row in that same commit (AGENTS.md §7). Lane sections are far apart, so parallel PRs merge without conflicts.

| Milestone | Owner | Branch | Gate |
|---|---|---|---|
| **M0** workspace + `packages/shared` | lead | `main` | `pnpm typecheck` + `pnpm test` green |
| **M1** `crates/quantum-core` + `packages/quantum-core` | dev1 | `dev1/quantum-core` | `cargo test --workspace` + `pnpm test` green, both test vectors committed |
| **M2** `packages/contracts` | dev2 | `dev2/contracts` | `forge test -vvv` green, Base Sepolia deploy writes `deployments.json` |
| **M3** `packages/hedera-economy` + `packages/metabolic-core` | dev3 | `dev3/hedera-metabolic` | real x402 payment + HCS receipt on HashScan |
| **M4** `packages/ens-fleet` + `apps/ceo-daemon` + `apps/web` | dev4 | `dev4/ens-ceo-ui` | live spawn → guillotine → clone freeze on the terminal |
| **M5** end-to-end + submission | all | PRs to `main` | one-command demo, external x402 counterparties, video |

M2, M3 and M4 start in parallel right after M0. Until M1's bindings land they use `MockQuantumCore` and the `wots-test-vector.json` from M1.

---

## Ownership map (enforced in review)

| Path | Owner |
|---|---|
| root config, `packages/shared/src/**` | lead until M0 is merged, then frozen (changes need a `docs:` PR acked by all 4) |
| `packages/shared/deployments.json` | written only by dev2's `Deploy.s.sol` |
| `packages/shared/wots-test-vector.json`, `entropy-test-vector.json` | written only by quantum-core's `writes_wots_test_vector` / `writes_entropy_test_vector` tests |
| `crates/quantum-core/**`, `packages/quantum-core/**` | dev1 |
| `packages/contracts/**` | dev2 |
| `packages/hedera-economy/**`, `packages/metabolic-core/**` | dev3 |
| `packages/ens-fleet/**`, `apps/ceo-daemon/**`, `apps/web/**` | dev4 (dev3 asks dev4 to add `ceo-daemon` deps) |
| `docs/decisions/NNN-*.md` | any, append-only |

---

## M0: workspace skeleton (lead, `main`)

- [x] **M0.1** playbook: `AGENTS.md`, `TASKS.md`, `.env.example`, `.gitignore`, hygiene script, base `README.md`
- [x] **M0.2** workspaces + shared contracts: `pnpm-workspace.yaml`, root `package.json`, `tsconfig.base.json`, `Cargo.toml`; `packages/shared` with Zod schemas, constants, `IQuantumCore`, `MockQuantumCore`, placeholder `deployments.json`.
  *Done when:* `pnpm typecheck && pnpm test` is green on a clean clone.

---
---

## M1: dev1 `dev1/quantum-core` (pure Rust, no I/O, no Web3)

- [x] **M1.1** density matrix: market H (pool imbalances + lead-lag flow) → Gibbs ρ, S(ρ), Shannon H of the diagonal, coherence gap D(ρ‖ρ_diag), pre-crash alert, Lüders query with ΔS stale-SLA flag, wad encoding, hook fees (`hook_fees`: rebate bps, dynamic + prime fee pips). Tests `entropy_bounded_zero_to_ln4`, `klein_inequality_strict_when_coherent`, `luders_repeat_measurement_is_idempotent`, `repeated_query_is_a_stale_sla_violation`; `writes_entropy_test_vector` writes `packages/shared/entropy-test-vector.json`. **→ dev2 M2.5**
- [x] **M1.2** MPS risk: 2-site χ = 4, 24 params → `toxicityScore` 0..100 + `mpsCommitmentHash` (`keccak256(abi.encode(int256[24], uint256[4], uint256))`), action bands (HALT ≥ 75, HEDGE ≥ 45) and `verify_mps_adherence`.
- [x] **M1.3** photon extractor: frame bytes → temporal (multi-frame) or spatial Fano factor, MCV min-entropy, 16-bin histogram, 256 × 2048 GF(2) Toeplitz → 32-byte `masterSeed`. Fails closed below the entropy floor and on saturated exposure. Deterministic 30-frame lab CMOS fallback.
- [x] **M1.4** WOTS+ (w = 16, L = 67, 2,144-byte sig) + 64-leaf policy Merkle tree with OpenZeppelin sorted-pair nodes + 6-sibling proofs (`MerkleProof.verify`), plus `sigLeaf1` in the vector. Test `writes_wots_test_vector` writes `packages/shared/wots-test-vector.json`. **→ dev2 M2.3**
- [x] **M1.5** bindings: one `wasm-pack --target web` build for the browser and Node, wrapped by `@ghostdesk/quantum-core` (`packages/quantum-core`) as `WasmQuantumCore implements IQuantumCore`. napi-rs was dropped: wasm is fast enough ([decision 003](docs/decisions/003-quantum-core-wasm-bindings-and-qpu-signer.md)). The wasm build reproduces `wots-test-vector.json` byte for byte. **→ dev4 M4.4, M4.7**
- [x] **M1.6** qpuSigner: `@ghostdesk/quantum-core/qpu-signer` signs `(entropyWad, relativeEntWad, toxicityScore, mpsCommitmentHash, timestamp)` as EIP-712 `EntropyAttestation` with the domain proposed in decision 003, and writes `qpu-attestation-test-vector.json`. **→ dev2 M2.5 mirrors the domain; dev3 M3.4 mounts it on `/entropy-collapse`**

---
---

## M2: dev2 `dev2/contracts` (Foundry, solc 0.8.26, Base Sepolia)

- [x] **M2.1** scaffold Foundry with pinned v4-core, v4-periphery, OZ 5.x, forge-std.
- [x] **M2.2** `ERC8004Registries.sol`: Identity, Reputation, Validation registries + `getAllAgents()`.
- [x] **M2.3** `WotsVerifier.sol`: `test_WotsVerify_MatchesRustVector` reads `packages/shared/wots-test-vector.json`. **← M1.4**
- [x] **M2.4** `QAgentMerkleVault.sol`: `executeWithWots()`, leaf burn bitmap, `agentUsdcBalance[agentId]`, clone-replay freeze, guillotine sweep. Tests `test_CloneReplay_FreezesVault`, `test_Guillotine_BurnsLeavesAndSweeps`.
- [x] **M2.5** `EntropyRebateHook.sol`: `computeRebateBps` 8000 → 9500 as entropy drops, `qpuSigner` attestation check (stale → base), `executeEntropyBackrun()`, `MevRebated` event. Test `test_RebateHook_ScalesFrom80To95Percent`.
- [ ] **M2.6** `Deploy.s.sol`: CREATE2 hook mining, derives `qpuSigner` from the CEO key, writes `packages/shared/deployments.json`. Update the README deployments table. *Script and tests done; fork dry run passes. Open: the Base Sepolia broadcast (needs `CEO_EVM_PRIVATE_KEY` funded with Base Sepolia ETH).*
- [ ] **M2.7** `FEEDBACK.md` (Uniswap prize requirement) + gas snapshot.

---
---

## M3: dev3 `dev3/hedera-metabolic` (Hedera, x402, credit bureau)

- [ ] **M3.1** decision record: verified `@x402/hedera`, Blocky402 facilitator, Hedera SDK versions.
- [ ] **M3.2** account factory: `AccountCreateTransaction` + `setECDSAKeyWithAlias` + `setMaxAutomaticTokenAssociations(5)`, idempotent, mocked-SDK test.
- [ ] **M3.3** HCS ledger: create topic if absent, publish `HcsLedgerMessage` validated by the shared schema.
- [ ] **M3.4** `createX402GatewayRouter(...)`: `/api/x402/llm`, `/entropy-collapse`, `/heartbeat`, `/:label/signal`. No payment, no work.
- [ ] **M3.5** HTS USDC payouts + guillotine sweep back to `ceo`.
- [ ] **M3.6** `metabolic-core`: 300–850 5-factor credit score, revolving credit lines, survival modes, mitosis rule, $6.50 budget breaker. Unit tests for every rule.

---
---

## M4: dev4 `dev4/ens-ceo-ui` (ENS, CEO daemon, web)

- [ ] **M4.1** decision record: verified ENSv2 Sepolia deployment + ENSIP-25/26/28/31 record keys.
- [ ] **M4.2** `ens-fleet`: subname create/update/revoke for `*.ghostdesk.eth`, bidirectional ENSIP-25 ↔ ERC-8004 verifier.
- [ ] **M4.3** `ceo-daemon` core: env loader (3 secrets), SQLite `data/state.db` with AES-256-GCM key store, parametric `WorkerRuntime` from `AgentGenome`, `MAX_CONCURRENT_WORKERS`.
- [ ] **M4.4** genesis: Photon seed → WOTS vault → Hedera account → ENS subname → ERC-8004 registration. **← M1.5, M2.6, M3.2**
- [ ] **M4.5** clearing desk: `MevRebated` listener → capped HTS payout → HCS log with `evmTx` + `hederaTx`; gas relayer for `executeWithWots()`.
- [ ] **M4.6** epoch loop: credit scoring, survival modes, guillotine + respawn, Eco/Demo mode on budget breach.
- [ ] **M4.7** `apps/web`: Next.js 15 terminal on `WsEvent` (mock first), Photon Genesis modal, Red-Team Chaos Arena.

---
---

## M5: integration and submission (all)

- [ ] **M5.1** one-command demo: genesis → profitable backrun → cross-chain payout → whale shock → guillotine → respawn → clone freeze. Exits non-zero on any failed step.
- [ ] **M5.2** external counterparty x402 payments, logged with HashScan links.
- [ ] **M5.3** README final pass (claims match the build), AI disclosure, demo video.

---

## Handoffs

| From → To | What | By |
|---|---|---|
| lead → all | M0 frozen types + `MockQuantumCore` | ✅ Dec 5 |
| dev1 → dev2 | `wots-test-vector.json` (M1.4) | ✅ Dec 5 |
| dev1 → dev3, dev4 | wasm bindings implementing `IQuantumCore` (M1.5): `await loadQuantumCore()` from `@ghostdesk/quantum-core` | ✅ Dec 5 |
| dev1 → dev2 | EIP-712 attestation domain + `qpu-attestation-test-vector.json` (M1.6) | ✅ Dec 5 |
| dev1 → dev2 | `entropy-test-vector.json` hook fees + OZ sorted-pair WOTS+ vector with `sigLeaf1` ([decision 004](docs/decisions/004-quantum-core-final-surface.md)) | ✅ Dec 5 |
| dev2 → all | `deployments.json` on Base Sepolia (M2.6) | Dec 7 |
| dev3 → dev4 | `createX402GatewayRouter`, account factory, HCS publisher | Dec 7 |

## If time runs short (cut in this order)

1. Mitosis → 2. revolving credit lines (keep the score) → 3. Validation registry (keep Identity) → 4. live webcam (keep a pre-captured frame).
**Never cut:** the 3-secret bootstrap, a real x402 payment, the v4 rebate hook, the ENS guillotine + respawn, WOTS clone freeze.

---

## Current Handoff State

*Dec 5 2026 · `feat/quantum-core-engines` merged to `main`.*

M1 is closed and `crates/quantum-core` is frozen: reopen it only for a bug, and only with a failing test first. Next up is **M2 `packages/contracts`**.

| Check | Result |
|---|---|
| `cd crates && cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings` | clean (native and `wasm32-unknown-unknown --features wasm`) |
| `cd crates && cargo test --workspace --release` | 35 passed (33 unit, entropy vector, keccak KAT) |
| `pnpm typecheck && pnpm test` | clean · 30 passed (shared 11, quantum-core 19, wasm loaded in Node) |
| `pnpm verify:hygiene` | clean |

Fixtures for Solidity:
- [`packages/shared/wots-test-vector.json`](packages/shared/wots-test-vector.json): the `WotsVerifier` + `MerkleProof.verify` round trip (leaf 5), and `sigLeaf1` for a second execution and burned-leaf replay.
- [`packages/shared/entropy-test-vector.json`](packages/shared/entropy-test-vector.json): `computeRebateBps`, dynamic and prime fee pips, 3 regimes plus 6 boundaries.
- [`packages/quantum-core/qpu-attestation-test-vector.json`](packages/quantum-core/qpu-attestation-test-vector.json): EIP-712 `EntropyAttestation` digest, signature and `qpuSigner`.
