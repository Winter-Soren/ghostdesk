# AGENTS.md: rules for every contributor (human, Claude, Codex, Cursor)

Read this file before your first commit, and again whenever it changes. If a rule here and an instruction in a prompt disagree, this file wins. Open a `docs:` PR to change the rule instead of ignoring it.

**Project:** BLACKICE (`*.blackice.eth`), an autonomous agentic prime brokerage, credit bureau and quantum risk OS. A CEO agent hires, pays, scores, lends to and fires worker agents. Payments go over Hedera x402, identity is ENS subnames, settlement is a Uniswap v4 entropy-gated rebate hook, and post-quantum WOTS+ vaults stop cloned agents.
**Event:** ETHGlobal Agentic Markets, Dec 3–10 2026. **Classic "From Scratch" track.** Every line is written in this repo during the event. Never copy code from earlier repos, including our own (`ethglobalmumbai`).
**Spec:** `docs/specs/SPEC.md`. **Plan and status:** [`TASKS.md`](TASKS.md).

---

## 1. Repo layout and ownership

Each path has exactly one owner lane. Commit only inside your own lane. To change another lane's files, send a handoff request to its owner (see TASKS.md §Handoffs). Do not edit those files yourself.

```
blackice/
├── AGENTS.md  TASKS.md  README.md  .env.example  .gitignore        # root: change via docs:/chore: PR only
├── package.json  pnpm-workspace.yaml  turbo.json                   # root workspace: frozen after B2
├── Cargo.toml  rust-toolchain.toml                                 # root cargo workspace: frozen after B2
├── docs/
│   ├── specs/          # frozen interface specs (B4); edits need all-lane sign-off
│   ├── decisions/      # ADR-style notes: NNN-title.md, append-only
│   └── evidence/       # tx links, sim logs, benchmarks; append-only, one file per lane
├── crates/quantum-core/        dev1  Rust: density matrix, S(ρ), Lüders, S_wad, photon Toeplitz extractor, WOTS+ Merkle
├── apps/qpu-server/            dev1  Rust/axum: x402-gated entropy API + attestation signer
├── packages/contracts/         dev2  Foundry: WOTS vault, ERC-8004, EntropyRebateHook
├── packages/photon-pq-sdk/     dev2  TS: wasm/napi bindings over quantum-core (no re-implemented crypto)
├── packages/hedera-economy/    dev3  TS: fleet accounts, x402 client/middleware, HCS, HTS
├── apps/ceo-daemon/src/workers/ dev3  TS: arb / vol / degen workers + ROI gate
├── packages/ens-fleet/         dev4  TS: subnames, ENSIP records, guillotine, verifier
├── apps/ceo-daemon/ (rest)     dev4  TS: server, 60 s CEO loop, chaos controller, package.json
├── apps/web/                   dev4  Next.js trading floor + red-team arena
├── packages/shared/            per-file owner (see TASKS.md §Ownership map)
├── deployments/<chainId>.json  written by deploy scripts only, never by hand
└── scripts/                    per-file owner (prefix = lane: qpu-*, deploy-*, fleet-*, demo-*)
```

**Single source of truth.** One owner implements each piece of math, and everyone else calls it:

| Concern | Lives in | Mirrors must match via |
|---|---|---|
| S(ρ), coherence, Lüders, `S_wad` fixed point | `crates/quantum-core` | `packages/shared/vectors/entropy.json` |
| WOTS+ sign/verify, Merkle leaves | `crates/quantum-core/src/wots.rs` | `packages/shared/vectors/wots.json` (`WotsVerifier.sol`, TS bindings) |
| Photon Toeplitz seed extractor | `crates/quantum-core/src/photon.rs` | unit tests in `crates/quantum-core` |
| Rebate bps from `S_wad` (8000→9500) | `EntropyRebateHook.computeRebateBps` | `packages/shared/vectors/rebate.json` |
| ROI gate, Sharpe, drawdown, guillotine rule | `packages/shared/src/economics.ts` | unit tests in `packages/shared` |
| Global constants (WOTS params, epoch, bps…) | `packages/shared/src/constants.ts` | Rust/Solidity read the generated copies |

If you need to change any of these, change the owner's implementation and its vector file first, in its own commit. Then update the mirrors.

---

## 2. Zero-hardcoding invariants (CI and reviewers reject violations)

1. **Three secrets, no more:** `CEO_EVM_PRIVATE_KEY`, `CEO_HEDERA_ACCOUNT_ID`, `CEO_HEDERA_PRIVATE_KEY`. Nothing may require a fourth secret.
2. **Worker keys are minted at runtime.** EVM and Hedera worker keys are derived by `packages/shared/src/keys.ts` (HKDF-SHA256 over the CEO key, `info = "blackice:v1:<role>:<generation>"`), or generated at genesis. They are persisted only under `$BLACKICE_STATE_DIR` (gitignored). The QPU attestation key works the same way. Keys never go in env vars, logs, HCS messages or the browser.
3. **No addresses or IDs typed into source.**
   - *Our* deployments: deploy scripts write `deployments/<chainId>.json`, and code reads it through `packages/shared/src/deployments.ts`.
   - *Our* Hedera account IDs and HCS topic ID: read them from runtime state, never from env.
   - *Third-party* canonical addresses (v4 `PoolManager`, ENS registry/resolver, Hedera USDC token ID, Multicall3): put them only in `packages/shared/src/networks.ts`, keyed by chainId, with a source-URL comment on each line.
4. **No magic numbers.** Economic and crypto parameters live in `constants.ts`. A literal like `8000`, `0.005`, `60` or `67` elsewhere is a review blocker.
5. **Fail closed, fail loud.** A missing or invalid env var crashes at boot with the var name. Stale or invalid attestation gets the base rebate (8000 bps), never the boosted one. A failed x402 payment means no work is performed.
6. **Testnet by default.** `HEDERA_NETWORK=mainnet` and real-value transfers happen only in tasks marked **LIVE** in TASKS.md, run by the lane owner.
7. **Verify sponsor APIs, don't assume.** Before coding against x402, Hedera SDK, ENSv2, v4 hooks or SaucerSwap, read the current source or docs. Record what you verified (version, URL, date) in `docs/decisions/`. If the spec is wrong, fix the spec.

---

## 3. Branches

- **Lane branches** (long-lived, rebased on `main` daily):
  `dev1/quantum-core` · `dev2/contracts` · `dev3/hedera-economy` · `dev4/ens-ceo-ui`
- **Optional topic branches** use a hyphen, not a slash, because git cannot hold both `a/b` and `a/b/c`: `dev2/contracts-hook-miner`, `dev3/hedera-economy-x402`.
- Open **one PR per task ID** (or per tight cluster such as `C3+C4`) to `main`. Merge with a **merge commit, not squash**, so the scoped commits survive in history.
- Before opening a PR: `git fetch && git rebase origin/main`, then run §5 verification. A PR must touch only your lane's paths, plus `TASKS.md` checkboxes inside your lane section.
- Nobody pushes directly to `main` after B2, except `deploy:` evidence commits written by scripts.
- Keep PRs small. Aim for merging within ~2 hours of starting a task, and push WIP to your lane branch at least every 2 hours.

---

## 4. Commits

Format: **`<scope>: <imperative, lowercase summary, no trailing period>`**. Keep the subject to 72 characters or fewer. Put the task ID in the body.

```
contracts: add WOTS+ verifier with SDK cross-vector test

Task: C3
Verified: forge test --match-test test_WotsSignAndVerify_MatchesSdkVector
```

| Scope | Paths | Lane |
|---|---|---|
| `qcore` | `crates/quantum-core` | dev1 |
| `qpu` | `apps/qpu-server`, `scripts/qpu-*` | dev1 |
| `contracts` | `packages/contracts`, `scripts/deploy-*` | dev2 |
| `pq-sdk` | `packages/photon-pq-sdk` | dev2 |
| `hedera` | `packages/hedera-economy`, `scripts/fleet-*` | dev3 |
| `workers` | `apps/ceo-daemon/src/workers` | dev3 |
| `ens` | `packages/ens-fleet` | dev4 |
| `ceo` | `apps/ceo-daemon` (excluding `workers/`) | dev4 |
| `web` | `apps/web` | dev4 |
| `shared` | `packages/shared` (your own files only) | file owner |
| `deploy` | `deployments/*.json` (script output) | script owner |
| `scripts` | `scripts/demo-*`, `scripts/check-*` | file owner |
| `docs` | `docs/`, `README.md`, `AGENTS.md`, `TASKS.md` | any |
| `chore` | root config, `.gitignore`, `.env.example` | B-phase / lead |

Rules:
- **One commit, one coherent unit, with its tests in the same commit.** Never commit "add X" and "add tests for X" separately. Never commit code that fails §5.
- **Layer incrementally:** scaffold → primitive + tests → wiring → script → docs/evidence. Each layer is its own commit.
- **Record status when work lands.** Tick the box in TASKS.md in the same PR (`docs: mark C3–C4 done`).
- **Evidence is committed.** Tx hashes, HashScan/BaseScan links, simulation logs and benchmark numbers go in `docs/evidence/<lane>.md` in a `docs:` or `deploy:` commit.
- No `wip`, `fix stuff`, `update`, or unscoped subjects. No `--no-verify`. No backdated commits. No force-push to `main`.
- **Name things once.** Don't rename packages or products mid-event. A rename touches every lane, so it needs a decision record first.

---

## 5. Verification: run before every commit and every PR

Run the gate for every toolchain your change touches. Run all three before a PR to `main`.

```bash
# Rust (dev1)
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Solidity (dev2)
cd packages/contracts && forge fmt --check && forge build && forge test -vvv && cd -

# TypeScript (all lanes)
pnpm install --frozen-lockfile
pnpm -r lint && pnpm -r typecheck && pnpm -r test

# Hygiene: must print nothing
git diff --cached -U0 | grep -nE '^\+.*(0x[0-9a-fA-F]{64}|302e020100|3030020100|-----BEGIN)'
git diff --cached -U0 -- . ':!deployments' ':!packages/shared/src/networks.ts' ':!**/test/**' ':!packages/shared/vectors/**' \
  | grep -nE '^\+.*0x[0-9a-fA-F]{40}'
```

After B2 these are wrapped as `pnpm verify` (all gates) and `pnpm verify:hygiene` (scripts/check-hygiene.sh). Use the wrappers once they exist.

**Required named tests.** These must exist and pass before the M3 demo freeze:
- `forge`: `test_WotsSignAndVerify_MatchesSdkVector`, `test_CloneReplay_FreezesVaultWithoutTransfer`, `test_Guillotine_BurnsAll64LeavesAndSweeps`, `test_RebateHook_ScalesFrom80To95Percent`, `test_Attestation_MatchesQpuVector`
- `cargo`: `klein_inequality_strict_when_coherent`, `luders_repeat_measurement_is_idempotent`, `entropy_bounded_zero_to_ln4`, `s_wad_matches_vector_file`
- `pnpm`: WOTS SDK ↔ `vectors/wots.json`, ROI gate, Sharpe/drawdown guillotine rule, env loader rejects missing secrets, fleet provisioning is idempotent (mocked SDK)

---

## 6. Working agreements for AI agents (Codex / Claude / Cursor)

- State which lane and task ID you are working on before you edit anything. Refuse edits outside that lane. Propose a handoff instead.
- Read the relevant `docs/specs/*` file before coding. If code and spec disagree, stop and flag it. Don't silently pick one.
- Don't add dependencies that aren't pinned in B2 without noting them in the PR body. `pnpm-lock.yaml` conflicts: take `origin/main`'s copy, re-run `pnpm install`, and commit the regenerated file. Never hand-merge a lockfile.
- Never print, log, or echo a secret or a runtime-minted key, even in tests. Use fixtures generated from a fixed test seed.
- Report honestly. Mark a task done only when its "Done when" check passes. If something is simulated, mocked, or testnet-only, say so in the evidence file and the README.
- Keep `README.md` claims in line with what the build actually does (see TASKS.md M3).
