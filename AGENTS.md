# AGENTS.md: rules for every contributor (human, Claude, Codex, Cursor)

Read this file before your first commit, and again whenever it changes. If a rule here and an instruction in a prompt disagree, this file wins. Open a *docs:* PR to change the rule instead of ignoring it.

**Project:** ghost-desk (*\*.ghostdesk.eth*), an autonomous agentic prime brokerage, credit bureau and quantum risk OS. A CEO agent hires, pays, scores, lends to and fires worker agents. Payments go over Hedera x402, identity is ENS subnames + ERC-8004, settlement is a Uniswap v4 entropy-gated rebate hook, and post-quantum WOTS+ vaults stop cloned agents.
**Event:** ETHGlobal Agentic Markets, Dec 3–10 2026, **Classic "From Scratch" track** (Hedera, ENS, Uniswap Foundation, Top 10). Every line is written in this repo during the event. Never copy code from earlier repos, including our own (*ethglobalmumbai*).
**Plan and status:** [*TASKS.md*](TASKS.md) · **Overview, deployments, quickstart:** [*README.md*](README.md) · **Decisions:** [*docs/decisions/*](docs/decisions/).
**Read in this order:** this file (rules) → [*ENGINEERING.md*](ENGINEERING.md) (what good code looks like here) → your task in *TASKS.md*. *CLAUDE.md* loads both for Claude Code; Codex and Cursor read this file directly.

---

## 1. Repo layout and ownership

Each path has exactly one owner lane. After M0, commit only inside your own lane. To change another lane's files, send a handoff request (TASKS.md §Handoffs). Do not edit them yourself.

```
ghost-desk/
├── AGENTS.md  ENGINEERING.md  TASKS.md  README.md            # root docs: any lane, docs:/chore: commits
├── CLAUDE.md  .claude/settings.json  .env.example  .gitignore # agent loader, shared agent settings, env template
├── package.json  pnpm-workspace.yaml  tsconfig.base.json      # root workspace: frozen after M0 (new root scripts allowed)
├── crates/Cargo.toml  crates/Cargo.lock                        # cargo workspace (all Rust lives under crates/): frozen after M0
├── packages/shared/          lead → frozen after M0  TS types, Zod schemas, constants, IQuantumCore, MockQuantumCore,
│                                                     deployments.json (written by Deploy.s.sol), wots-test-vector.json + entropy-test-vector.json (written by quantum-core tests)
├── crates/quantum-core/      dev1  Rust: density matrix, S(ρ), Lüders, MPS risk, photon Toeplitz extractor, WOTS+ Merkle
├── packages/quantum-core/    dev1  TS: wasm build of the crate as IQuantumCore (`loadQuantumCore`), EIP-712 qpuSigner
├── packages/contracts/       dev2  Foundry: ERC8004Registries, QAgentMerkleVault, WotsVerifier, EntropyRebateHook, Deploy.s.sol, FEEDBACK.md
├── packages/hedera-economy/  dev3  TS: account factory, x402 gateway router, HCS ledger, HTS payouts
├── packages/metabolic-core/  dev3  TS: 300–850 credit bureau, revolving credit, survival modes, mitosis, budget breaker
├── packages/ens-fleet/       dev4  TS: *.ghostdesk.eth subnames (ENSIP-25/26/28/31), guillotine, verifier
├── apps/ceo-daemon/          dev4  TS: WorkerRuntime, SQLite state, clearing desk, gas relayer, mounted x402 gateway (port 4000)
├── apps/web/                 dev4  Next.js 15 terminal, Photon Genesis, Red-Team Chaos Arena
└── docs/decisions/           any   NNN-title.md, append-only
```

**Single source of truth.** One owner implements each piece of math; everyone else calls it.

| Concern | Lives in | Mirrors must match via |
|---|---|---|
| S(ρ), coherence gap, Lüders, wad fixed point | *crates/quantum-core/src/density.rs* | *IQuantumCore* (TS) |
| MPS risk forward pass + *mpsCommitmentHash* | *crates/quantum-core/src/mps.rs* | *IQuantumCore* (TS) |
| Photon Toeplitz seed extractor | *crates/quantum-core/src/photon.rs* | unit tests |
| WOTS+ sign/verify, policy leaves, Merkle proofs | *crates/quantum-core/src/wots.rs* | *packages/shared/wots-test-vector.json* → *WotsVerifier.sol* and the wasm build |
| qpuSigner key + EIP-712 *EntropyAttestation* domain | *packages/quantum-core/src/qpu-signer.ts* | *packages/quantum-core/qpu-attestation-test-vector.json* → *EntropyRebateHook.sol* |
| Hook fees from *entropyWad*: rebate bps (8000 → 9500), dynamic + prime fee pips ([decision 004](docs/decisions/004-quantum-core-final-surface.md)) | *crates/quantum-core/src/density.rs* (*hook_fees*) | *packages/shared/entropy-test-vector.json* → *EntropyRebateHook.sol* |
| *afterSwap* backrun sizing Δx\*, Δy\*, Π\* and the α(S) LP split | *crates/quantum-core/src/backrun.rs* | *packages/shared/backrun-test-vector.json* → *EntropyRebateHook.sol* |
| Credit score, ROI gate, survival modes | *packages/metabolic-core* | unit tests |
| Constants (WOTS params, tiers, budget, bps…) | *packages/shared/src/constants.ts* | Rust/Solidity tests assert the same values |
| Cross-module shapes | *packages/shared/src/schemas.ts* (Zod) | *z.infer* types only, never hand-copied interfaces |

To change any of these, change the owner's implementation and its vector or tests first, in its own commit. Then update the mirrors.

---

## 2. Architecture contracts (the six interlocks)

1. **Frozen interface layer (M0).** *packages/shared* exports the Zod schemas and types *AgentGenome*, *ExecutionIntent*, *EntropyAttestation*, *HcsLedgerMessage*, *CreditProfile*, *WsEvent*, *DeploymentsConfig*, plus *IQuantumCore* and a deterministic *MockQuantumCore*. dev3/dev4 code against the mock until dev1's bindings land.
2. **Cross-chain clearing desk.** *ceo-daemon* listens for *MevRebated* on Base Sepolia and pays the winning worker a scaled Hedera HTS USDC performance payout, capped at *PERFORMANCE_PAYOUT_CAP_USD* per tx. It logs both *evmTx* and *hederaTx* to HCS.
3. **Pure-Rust MPS risk commitment.** A 2-site MPS (χ = 4, 24 params) runs in *crates/quantum-core*, with no Python or EZKL. *qpuSigner* signs *(entropyWad, relativeEntWad, toxicityScore, mpsCommitmentHash, timestamp)*, and the hash is recorded in *ERC8004Registries.ValidationRegistry*.
4. **EVM gas relayer and vault-to-hook flow.** *ceo-daemon* submits *QAgentMerkleVault.executeWithWots()* and pays the gas. Authorization is 100% the WOTS+ Merkle proof. The vault tracks *agentUsdcBalance\[agentId\]*, approves the hook for *intent.spendAmount*, calls *executeEntropyBackrun()*, and credits *agentProfit* back.
5. **One mounted x402 gateway and a deterministic *qpuSigner*.** *packages/hedera-economy* exports *createX402GatewayRouter(...)* (*/api/x402/llm*, */api/x402/entropy-collapse*, */api/x402/heartbeat*, */api/x402/gas-sponsor*, */api/x402/pocp-challenge*, */api/x402/:label/signal*), mounted inside *apps/ceo-daemon* on port 4000. *qpuSigner = keccak256(CEO_EVM_PRIVATE_KEY ‖ "GHOSTDESK_QPU_SIGNER")*, derived the same way in *Deploy.s.sol* and *ceo-daemon*.
6. **Module ownership.** See §1 and the branch table in §4.

---

## 3. Zero-hardcoding invariants (CI and reviewers reject violations)

1. **Three secrets, no more:** *CEO_EVM_PRIVATE_KEY*, *CEO_HEDERA_ACCOUNT_ID*, *CEO_HEDERA_PRIVATE_KEY*. Nothing may require a fourth secret. The one optional exception is an LLM provider key (*LLM_KEY_\**), read only for the keyed provider *LLM_PROVIDER* names ([decision 017](docs/decisions/017-llm-providers.md)).
2. **One parametric worker.** There is a single *WorkerRuntime*, driven by an *AgentGenome* JSON whose *role* is one of *BACKRUN*, *LENDER*, *SIGNAL_SELLER*, *CALM_MM*, *COHERENCE_SNIPER*, *HIGH_BETA*. No per-strategy worker classes and no static agent arrays.
3. **Worker keys are minted at runtime.** Hedera wallets come from *AccountCreateTransaction* (*setECDSAKeyWithAlias*, *setMaxAutomaticTokenAssociations(5)*). EVM authority is a 64-leaf WOTS+ sub-vault derived from the 2-second Photon Genesis seed. Keys never go in env vars, logs, HCS messages or the browser.
4. **Encrypted persistence.** Worker Hedera keys (AES-256-GCM), *agentId*, *ensName*, *genome*, *creditHistory* and the WOTS+ *nextLeafIndex* live in SQLite at *data/state.db* (gitignored).
5. **No addresses or IDs typed into source.** *Deploy.s.sol* writes *packages/shared/deployments.json*, and every TS package and the web app import it from *@ghostdesk/shared*. Peers, *qpu.ghostdesk.eth* and x402 endpoints are discovered through ENS records and *ERC8004Registries.getAllAgents()*.
6. **No magic numbers.** Economic and crypto parameters live in *packages/shared/src/constants.ts* (Rust/Solidity keep their own copy, pinned by a test). A bare *8000*, *0.05*, *67* or *850* elsewhere is a review blocker.
7. **Hard \$20 budget.** *MAX_CONCURRENT_WORKERS = 6*. Guard *totalExternalGasUsd + totalLlmApiUsd \<= \$6.50* in *ceo-daemon*; when it is hit, the daemon switches to Eco/Demo mode. Guillotine always sweeps the worker's remaining USDC back to *ceo*.
8. **Fail closed, fail loud.** A missing env var crashes at boot and names the var. A stale or invalid attestation gets the base rebate. A failed x402 payment means no work is done. The photon extractor refuses low-entropy frames.
9. **Verify sponsor APIs, don't assume.** Before coding against x402, the Hedera SDK, ENSv2, v4 hooks or Blocky402, read the current source or docs. Record what you verified (version, URL, date) in *docs/decisions/*.

---

## 4. Branches

| Lane | Branch | Owns |
|---|---|---|
| dev1 | *dev1/quantum-core* | *crates/quantum-core* (Rust → *wasm-pack*), *packages/quantum-core* |
| dev2 | *dev2/contracts* | *packages/contracts* |
| dev3 | *dev3/hedera-metabolic* | *packages/hedera-economy*, *packages/metabolic-core* |
| dev4 | *dev4/ens-ceo-ui* | *packages/ens-fleet*, *apps/ceo-daemon*, *apps/web* |

- Lane branches are long-lived and rebased on *main* daily. Optional topic branches use a hyphen (*dev2/contracts-hook-miner*), because git cannot hold both *a/b* and *a/b/c*.
- M0 (bootstrap) lands directly on *main*. After M0, open **one PR per task ID** to *main*, merged with a **merge commit, not squash**.
- Before a PR: *git fetch && git rebase origin/main*, run §6, and touch only your lane's paths plus your own *TASKS.md* section and any README deployment or quickstart lines (§7).

---

## 5. Commits

Format: ***\<type\>(\<scope\>): \<imperative, lowercase summary, no trailing period\>***. Use *\<type\>:* alone for repo-wide *chore:*/*docs:*. Keep the subject to 72 characters or fewer. The body names the task ID and the check you ran.

```
feat(contracts): add wots+ verifier with rust cross-vector test

Task: M2.3
Verified: forge test --match-test test_WotsVerify_MatchesRustVector
```

Types: *feat*, *fix*, *test*, *refactor*, *docs*, *chore*, *deploy*.
Scopes: *shared*, *quantum-core*, *contracts*, *hedera*, *metabolic*, *ens*, *ceo*, *web*.

- **One commit, one coherent unit, with its tests in the same commit.** Never commit code that fails §6.
- **Layer incrementally:** scaffold → primitive + tests → wiring → script → docs/evidence. Each layer is its own commit.
- **The README moves with the code** (§7): same commit, never a follow-up.
- No *wip*, *fix stuff*, *update*, or unscoped subjects. No *--no-verify*. No backdated commits. No force-push to *main*.
- **Name things once.** A rename touches every lane and needs a decision record first (see *docs/decisions/001-rename-to-ghost-desk.md*).
- **Humans own the history.** The author and committer of every commit is the developer who made it, under their own git identity. No *Co-Authored-By* trailers for AI tools, no "Generated with …" lines, and no AI names in commit messages or PR bodies. *.claude/settings.json* turns Claude Code's attribution off for the repo; configure other tools the same way.

## Commit Protocol Prompt

> **Commit Protocol Prompt (run before every commit, human or AI):**
> "Look at the working tree (*git status*, *git diff*). Split it into the smallest commits that each stand on their own: one coherent unit with its tests, in layer order (scaffold → primitive + tests → wiring → script → docs/evidence). For each commit: (1) stage only its files; (2) run the §6 gates for the touched languages and confirm they pass on that commit alone; (3) run the Craft Review Prompt from *ENGINEERING.md* on the staged diff; (4) write the message as *\<type\>(\<scope\>): \<imperative lowercase summary\>* (≤ 72 chars, no period), with a body that says why, plus *Task: \<ID\>* and *Verified: \<command and result\>*; (5) commit under the developer's own git identity, with no AI co-author trailer or attribution line; (6) update *README.md* in the same commit if scripts or deployments changed. Never commit failing code, never use *--no-verify*, never force-push *main*. Push only when the developer says to."

---

## 6. Verification gates: run before every commit and every PR

```bash
# Rust (dev1)
cd crates && cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && cd -

# Solidity (dev2)
cd packages/contracts && forge fmt --check && forge build && forge test -vvv && cd -

# TypeScript (all lanes)
pnpm install --frozen-lockfile && pnpm typecheck && pnpm test

# Hygiene: must print nothing (private keys, hardcoded addresses)
pnpm verify:hygiene
```

**Required named tests** (must exist and pass before the M5 demo freeze):
- *cargo*: *klein_inequality_strict_when_coherent*, *luders_repeat_measurement_is_idempotent*, *entropy_bounded_zero_to_ln4*, *wots_sign_verify_roundtrip*, *writes_wots_test_vector*
- *forge*: *test_WotsVerify_MatchesRustVector*, *test_CloneReplay_FreezesVault*, *test_Guillotine_BurnsLeavesAndSweeps*, *test_RebateHook_ScalesFrom80To95Percent*
- *pnpm*: schema round-trips in *shared*, credit score 300–850 bounds, ROI gate, budget breaker trips at \$6.50, fleet provisioning is idempotent (mocked SDK)

---

## 7. Mandatory Living-README Protocol

Every time anyone (developer or agent) merges a PR that changes scripts or deployments, ***README.md* must be updated in the same commit** before pushing. A PR whose diff changes scripts or deployments without a matching README diff is rejected.

Progress lives only in [*TASKS.md*](TASKS.md): every task with its status, domain (Web2/Web3) and dependencies. *README.md* carries no milestone tracker. Flip the task in *TASKS.md* in the same commit that lands it, and put its verification evidence in the commit's *Verified:* line.

## README Sync Prompt

> **README Sync Prompt (Run After Every Milestone / PR):**
> "Inspect *git diff --stat HEAD\~1*, *packages/shared/deployments.json*, and the latest passing test outputs (*cargo test*, *forge test*, *pnpm test*). Then: (1) flip the finished task in *TASKS.md* to ✅, (2) sync any newly deployed contract addresses, HCS Topic IDs, or explorer links into *README.md*'s Live Deployments table, (3) update Quickstart commands if scripts changed, and (4) keep *README.md* concise with zero stale *TBD* entries for completed modules."

---

## 8. Working agreements for AI agents (Codex / Claude / Cursor)

- Write code to the standard in [*ENGINEERING.md*](ENGINEERING.md). Before each commit, run its Craft Review Prompt and then the Commit Protocol Prompt (§5).
- Before you edit anything, state which lane and task ID you are working on. Refuse edits outside that lane, and propose a handoff instead.
- If code and this file or the frozen *packages/shared* types disagree, stop and flag it. Don't silently pick one.
- Note any new dependency in the PR body. For *pnpm-lock.yaml* conflicts, take *origin/main*'s copy, re-run *pnpm install*, and commit the regenerated file. Never hand-merge a lockfile.
- Never print, log, or echo a secret or a runtime-minted key, even in tests. Use fixtures from a fixed public test seed.
- Report honestly. Mark a task done only when its "Done when" check passes. If something is simulated, mocked, or testnet-only, say so in the README.
