# TASKS.md: milestone plan, dependencies and lane ownership

Rules: [*AGENTS.md*](AGENTS.md). Spec: [decision 007](docs/decisions/007-project-log-spec-v2.md) (project-log spec v2, 14 added features). Submission deadline: **Dec 10 2026**.

This file is the full milestone plan and the only progress tracker; [*README.md*](README.md) has none (AGENTS.md §7). Flip a task's status in the same PR that lands it. Task IDs are permanent: commit bodies cite them (*Task: M2.4*), so a done ID is never renumbered.

**Legend**

| Domain | Meaning |
|---|---|
| **Web2** | Runs off-chain and talks to no blockchain: math, business logic, database, HTTP/WebSocket server, UI. Testable with plain unit tests. |
| **Web3** | A smart contract, or code whose job is to read or write a chain: Base Sepolia (EVM), Hedera Mainnet (HTS/HCS/schedules), ENS on Sepolia. Needs testnet/mainnet checks. |
| **Web2+3** | An off-chain service that bridges both: receives HTTP calls or chain events and answers with chain transactions. |
| **Docs** | Research and a decision record (AGENTS.md §3.9: verify sponsor APIs before coding against them). |

Status: ✅ done · 🟨 in progress / partly done · ⬜ not started. **Needs** lists the task IDs that must be ✅ first.

---

## Phase chain

```
M0 shared ─▶ M1 quantum-core ─▶ M2 contracts ─▶ M3 hedera + metabolic ─▶ M4 ens + daemon + web ─▶ M5 integration
```

| Phase | Scope | Domain | Needs | Status |
|---|---|---|---|---|
| **M0** | *packages/shared*: frozen types, constants, mock core; spec v2 migration | Web2 | — | ✅ |
| **M1** | *crates/quantum-core* + *packages/quantum-core*: density matrix, MPS, photon, WOTS+, qpuSigner | Web2 (pure math, no chain) | M0 | ✅ |
| **M2** | *packages/contracts*: registries, WOTS+ vault, entropy hook, deploy | Web3 (Base Sepolia) | M1 | ✅ v2.1 deployed |
| **M3** | *packages/metabolic-core* (credit, survival, firewall, System-1) + *packages/hedera-economy* (accounts, HCS, x402, payouts, schedules) | Web2 + Web3 (Hedera Mainnet) | M2 | 🟨 code done (M3.1–M3.17, M3.20); M3.18 live run pending (testnet rehearsal first), M3.19 optional |
| **M4** | *packages/ens-fleet* + *apps/ceo-daemon* + *apps/web* | Web3 (ENS) + Web2 | M3 | 🟨 web terminal ✅ |
| **M5** | end-to-end demo, public deploy, external x402, submission | Web2 + Web3 | M4 | ⬜ |

**Critical path to a working demo:** M0.4 → M0.5 → M3.1 → M3.2 → M3.3 … M3.18 → M4.1 … M4.14 → M5. The hook v2 tasks (M1.7, M1.8, M2.8–M2.13) only block M4.8's *hookData* path and M5.4; the v1 hook on Base Sepolia keeps the demo working until they land.

---

## Ownership map (enforced in review)

| Path | Owner |
|---|---|
| root config, *packages/shared/src/\*\** | lead; after M0, changes need a *docs:* decision record first |
| *packages/shared/deployments.json* | written only by *Deploy.s.sol* |
| *packages/shared/wots-test-vector.json*, *entropy-test-vector.json*, *backrun-test-vector.json* | written only by quantum-core's *writes_wots_test_vector* / *writes_entropy_test_vector* / *writes_backrun_test_vector* tests |
| *crates/quantum-core/\*\**, *packages/quantum-core/\*\** | dev1 |
| *packages/contracts/\*\** | dev2 |
| *packages/hedera-economy/\*\**, *packages/metabolic-core/\*\** | dev3 |
| *packages/ens-fleet/\*\**, *apps/ceo-daemon/\*\**, *apps/web/\*\** | dev4 (dev3 asks dev4 to add *ceo-daemon* deps) |
| *docs/decisions/NNN-\*.md* | any, append-only |

---

## M0: shared foundation (*packages/shared*) · Web2 · needs —

| ID | Task (done when) | Domain | Needs | Status |
|---|---|---|---|---|
| M0.1 | Playbook: *AGENTS.md*, *TASKS.md*, *.env.example*, *.gitignore*, hygiene script, base *README.md* | Docs | — | ✅ |
| M0.2 | Workspaces (*pnpm-workspace.yaml*, *tsconfig.base.json*, *Cargo.toml*) + *packages/shared* v1: Zod schemas, constants, *IQuantumCore*, *MockQuantumCore*, placeholder *deployments.json*. *pnpm typecheck && pnpm test green on a clean clone.* | Web2 | M0.1 | ✅ |
| M0.3 | [Decision 007](docs/decisions/007-project-log-spec-v2.md): adopt the project-log spec v2, its 14 features, and the Laya/Jev findings | Docs | M0.2 | ✅ |
| M0.4 | Constants v2: credit tiers AAA/AA/B/C/D (800/720/620/500) with line + APR, start score 620, −120 default, P/U/A/M/R weights, survival modes APEX_PREDATOR/HOMEOSTASIS/AUSTERITY/HIBERNATION + bands, ROI 1.5×, fitness and guillotine thresholds, mutation σ, mitosis 200% / 10% royalty, PoCP 500 ms, Ghost Gas fee range, x402 routes */gas-sponsor* + */pocp-challenge* and route prices; the web sandbox moves to the new names. Hook-fee values (stale fallback, rebalancing fee, IL reserve) move to M1.7, because the Rust vector owns them (AGENTS.md §1). *A test pins every value.* | Web2 | M0.3 | ✅ |
| M0.5 | Schemas v2: *TradeProposal*, *SystemOneDecision* (*{action, confidence, sizeBps}*), *ContagionEvent*, *AgentStatus*; HCS types *LOAN_OPENED*, *LOAN_REPAID*, *LOAN_DEFAULTED*, *LUDERS_REFUND*, *HALLUCINATION_BLOCKED*, *POCP_RESULT*, *GAS_CREDIT*, *CONTAGION*; *WsEvent* fields for worker balance, vault root, ΔS and IL reserve (closes the gaps listed under Current Handoff State). *Round-trip test per schema; pnpm typecheck green across the workspace.* | Web2 | M0.4 | ✅ |

## M1: quantum core (*crates/quantum-core*, *packages/quantum-core*) · Web2 (pure Rust math, no I/O, no chain) · needs M0

| ID | Task (done when) | Domain | Needs | Status |
|---|---|---|---|---|
| M1.1 | Density matrix: market H → Gibbs ρ, S(ρ), Shannon H, coherence gap D(ρ‖ρ_diag), pre-crash alert, Lüders query with ΔS stale-SLA flag, wad encoding, *hook_fees*; writes *entropy-test-vector.json* | Web2 | M0.2 | ✅ |
| M1.2 | MPS risk: 2-site χ = 4, 24 params → *toxicityScore* + *mpsCommitmentHash*, action bands, *verify_mps_adherence* | Web2 | M0.2 | ✅ |
| M1.3 | Photon extractor: Fano factor, min-entropy, 256 × 2048 GF(2) Toeplitz → 32-byte seed; fails closed on low entropy; lab CMOS fallback | Web2 | M0.2 | ✅ |
| M1.4 | WOTS+ (w = 16, L = 67) + 64-leaf policy Merkle tree (OZ sorted pairs); writes *wots-test-vector.json* | Web2 | M0.2 | ✅ |
| M1.5 | wasm bindings: *@ghostdesk/quantum-core* *WasmQuantumCore implements IQuantumCore*, reproduces both vectors ([decision 003](docs/decisions/003-quantum-core-wasm-bindings-and-qpu-signer.md)) | Web2 | M1.1–M1.4 | ✅ |
| M1.6 | qpuSigner: EIP-712 *EntropyAttestation*, writes *qpu-attestation-test-vector.json* | Web2 | M1.1, M1.2 | ✅ |
| M1.7 | *hook_fees* v2 + its constants in *constants.ts*: directional fee (imbalancing swaps pay the 500 → 10,000 pip curve, rebalancing swaps 200 pips), stale attestation after 300 s → fallback 3,000 pips, IL-reserve share (5%) of surge fees and its *0.5·ln 4* trigger. *Regenerated entropy-test-vector.json; wasm reproduces it bit for bit.* | Web2 | M0.4 | ✅ |
| M1.8 | Backrun math: closed-form Δx\*, Δy\*, Π\* and α(S) LP rebate in wad integers. *Writes backrun-test-vector.json; a slow float reference agrees.* | Web2 | M1.7 | ✅ |
| M1.9 | Photon health tests ([decision 008](docs/decisions/008-deep-tech-upgrades-triage.md)): NIST SP 800-90B §4.4.1 Repetition Count + §4.4.2 Adaptive Proportion tests over the raw samples, cutoffs from the MCV estimate; a failure is a new *PhotonError* (fail closed). *Tests: a stuck pixel run and a biased window are rejected; the lab CMOS fallback passes.* | Web2 | M1.3 | ✅ |

## M2: contracts (*packages/contracts*) · Web3 (Base Sepolia) · needs M1

| ID | Task (done when) | Domain | Needs | Status |
|---|---|---|---|---|
| M2.1 | Foundry scaffold: pinned v4-core, v4-periphery, OZ 5.x, forge-std | Web3 | M0.2 | ✅ |
| M2.2 | *ERC8004Registries*: identity, reputation, validation + *getAllAgents()* | Web3 | M2.1 | ✅ |
| M2.3 | *WotsVerifier*: *test_WotsVerify_MatchesRustVector* | Web3 | M1.4, M2.1 | ✅ |
| M2.4 | *QAgentMerkleVault*: *executeWithWots*, leaf burns, clone freeze, guillotine sweep | Web3 | M2.3 | ✅ |
| M2.5 | *EntropyRebateHook* v1: rebate 8000 → 9500 bps, qpuSigner check, *executeEntropyBackrun*, *MevRebated* | Web3 | M1.1, M1.6, M2.4 | ✅ |
| M2.6 | *Deploy.s.sol*: hook mining, qpuSigner derivation, writes *deployments.json*; deployed + verified on Base Sepolia | Web3 | M2.2–M2.5 | ✅ |
| M2.7 | *FEEDBACK.md* + gas snapshot | Docs | M2.6 | ✅ |
| M2.8 | Verify v4 *afterSwap* / *afterRemoveLiquidity* return-delta flags and *hookData* against current v4-core; settle the *afterSwap* backrun design (decision 007 §4) in [decision 009](docs/decisions/009-v4-hook-v2-design.md) | Docs | M0.3 | ✅ |
| M2.9 | *beforeSwap* v2: directional fee + 300 s stale fallback. *Reproduces every row of the v2 entropy-test-vector.json.* | Web3 | M1.7, M2.8 | ✅ |
| M2.10 | *hookData* reasoning check: *(agentId, mpsCommitmentHash)* matched against *ValidationRegistry* → half fee; a forged or unknown hash pays full fee | Web3 | M2.9 | ✅ |
| M2.11 | *afterSwap* backrun sizing, as decided in M2.8. *Matches backrun-test-vector.json.* | Web3 | M1.8, M2.9 | ✅ |
| M2.12 | IL insurance reserve: 5% of surge fees accrue; *afterRemoveLiquidity* pays a pro-rata top-up while *S(ρ) \< 0.5·ln 4*. *Invariant test: reserve in = reserve out + balance.* | Web3 | M2.9 | ✅ |
| M2.13 | Redeploy the v2 hook (re-mine for the new flags) on Base Sepolia; update *deployments.json*, README deployments, *FEEDBACK.md*, gas snapshot | Web3 | M2.10–M2.12 | ✅ |
| M2.14 | Audit fix: backruns price from the hook's posted entropy, so an agent cannot pay LPs the 80% base rebate by passing a stale or broken attestation | Web3 | M2.13 | ✅ |
| M2.15 | Audit fix: static-fee pools that use the hook pay no IL reserve (the LP-fee override does not apply there) | Web3 | M2.13 | ✅ |
| M2.16 | Audit fix: IL top-ups only for positions added before the current attestation epoch (no flash add/remove drain); new *beforeAddLiquidity* flag | Web3 | M2.13 | ✅ |
| M2.17 | Audit decision: salted validation *requestHash* and owner-filtered peer discovery for the daemon ([decision 011](docs/decisions/011-hook-audit-fixes.md)) | Docs | M2.13 | ✅ |
| M2.18 | Redeploy hook v2.1 (re-mine for the new flag) on Base Sepolia; update *deployments.json*, README, *FEEDBACK.md*, gas snapshot | Web3 | M2.14–M2.17 | ✅ |
| M2.19 | *Pools.s.sol*: the Base Sepolia backrun route (route token, entry pool on the hook, hookless exit pool, victim dump) written to *deployments.json* *evm.pools*. *A 1 USDC backrun is profitable at entropy 0.* | Web3 | M2.18 | ✅ |

## M3: metabolic core + Hedera economy · Web2 + Web3 (Hedera Mainnet) · needs M2

| ID | Task (done when) | Domain | Needs | Status |
|---|---|---|---|---|
| M3.1 | Decision record: verify *@hashgraph/sdk*, *@x402/hedera*, Blocky402, *ScheduleCreateTransaction*, fee-payer co-signing, HIP-1261 fees; settle the LLM-key question (decision 007 §4) → [decision 012](docs/decisions/012-hedera-x402-surface-and-llm-key.md) | Docs | M0.3 | ✅ |
| M3.2 | Scaffold *metabolic-core* + *hedera-economy*; Hedera client port with a real and a fake adapter | Web2 | M3.1, M0.5 | ✅ |
| **metabolic-core** (pure logic) | | | | |
| M3.3 | Credit bureau v2: 5-factor P/U/A/M/R score clamped 300–850, start 620, −120 on default, MPS-adherence cap at B, tier → line + APR. *Tests for bounds, every tier edge, the B cap.* | Web2 | M0.5, M1.2 | ✅ |
| M3.4 | ROI gate (*p_win·E\[ΔΠ\] \> 1.5·cost*), Sharpe-drawdown fitness, guillotine triggers, seeded genetic mutation, survival modes | Web2 | M3.3 | ✅ |
| M3.5 | Revolving credit lines, sibling micro-loan book, contagion tracker (*ContagionEvent*: write-off, lender score dip, spread tightening) | Web2 | M3.3 | ✅ |
| M3.6 | Mitosis rule (≥ 200% seed, 10% royalty) + \$6.50 budget breaker → Eco/Demo. *Breaker trips at exactly \$6.50.* | Web2 | M3.4 | ✅ |
| M3.7 | Stage-2 policy firewall: *TradeProposal* checked for ROI, MPS bound, ENS *ACTIVE* (port), WOTS+ leaf cap → approve or *HALLUCINATION_BLOCKED* | Web2 | M3.4 | ✅ |
| M3.8 | System-1 port + deterministic rule model on the MPS action bands + System-1 → System-2 escalation router (decision 007 §3) | Web2 | M3.7 | ✅ |
| M3.9 | Proof-of-competence: 500 ms challenge generator (pre-crash H fixtures through *IQuantumCore*) + grader that gates AA/AAA upgrades | Web2 | M3.3, M1.1 | ✅ |
| **hedera-economy** (chain I/O) | | | | |
| M3.10 | Account factory: *AccountCreateTransaction*, ECDSA alias, 5 auto-associations, 0 HBAR, seed USDC; idempotent by *agentId* (mocked-SDK test) | Web3 | M3.2 | ✅ |
| M3.11 | HCS ledger: create topic if absent, publish v2 *HcsLedgerMessage* (< 1024 B), mirror-node poller | Web3 | M3.2 | ✅ |
| M3.12 | Ghost Gas on Hedera: CEO co-signs worker HTS/HCS txs as fee payer, debits the USDC gas credit | Web3 | M3.10 | ✅ |
| M3.13 | HTS USDC payouts (capped per tx) + guillotine sweep back to *ceo* | Web3 | M3.10, M3.11 | ✅ |
| M3.14 | Scheduled loan repayments: *ScheduleCreateTransaction* at maturity; mirror node flags a failed schedule → default (−120) | Web3 | M3.5, M3.13 | ✅ |
| **x402 gateway** | | | | |
| M3.15 | *createX402GatewayRouter*: payment middleware (no payment, no work) + */heartbeat* + */gas-sponsor* | Web2+3 | M3.1, M3.11, M3.12 | ✅ |
| M3.16 | */entropy-collapse* (qpuSigner attestation) + */:label/signal* with the Lüders ΔS = 0 refund and seller credit penalty → [decision 013](docs/decisions/013-luders-refund-sla.md) | Web2+3 | M3.15, M3.3, M1.6 | ✅ |
| M3.17 | */llm* (per M3.1's key decision) + */pocp-challenge* | Web2+3 | M3.15, M3.8, M3.9 | ✅ |
| M3.18 | Live Hedera Mainnet smoke: one real \$0.005 x402 call + its HCS receipt on HashScan; README HCS topic row. Script ready (*smoke:hedera*); the live run needs a funded CEO Hedera account | Web3 | M3.16 | 🟨 |
| M3.19 | *Optional:* Laya System-1 adapter via a *laya-serve* sidecar; temperature fitted on our synthetic regimes; enabled only if measured CPU latency fits the RFQ window | Web2 | M3.8 | ⬜ |
| M3.20 | Hedera network profiles: *deployments.json* keeps mainnet and testnet USDC + ledger topic side by side, *HEDERA_NETWORK* alone picks one (web: *NEXT_PUBLIC_HEDERA_NETWORK*); *hedera:setup* associates the CEO with USDC and prints balances; *smoke:hedera* runs on either network | Web3 | M3.18 | ✅ |

## M4: ENS fleet, CEO daemon, web terminal · Web3 (ENS on Sepolia) + Web2 · needs M3

| ID | Task (done when) | Domain | Needs | Status |
|---|---|---|---|---|
| M4.1 | Decision record: verify ENSv2 on Sepolia, permissioned resolver, ENSIP-25/26/28/31 record keys ([decision 014](docs/decisions/014-ensv2-sepolia-subnames-and-record-keys.md)) | Docs | M0.3 | ✅ |
| M4.2 | *ens-fleet*: *\*.ghostdesk.eth* subnames + records (ENSIP-25/26/28/31, *pq-wots-root*, *credit-score*, *agent-status*) behind a port; idempotent | Web3 | M4.1, M0.5 | ✅ |
| M4.3 | ENS firewall (5 s TTL on *agent-status* / *credit-score*), guillotine revoker with HCS log, bidirectional ENSIP-25 ↔ ERC-8004 verifier. The HCS *GUILLOTINE* entry is written by the daemon's guillotine step (M4.11) | Web3 | M4.2, M3.11 | ✅ |
| M4.4 | *ceo-daemon* core: env loader (3 secrets, fails at boot naming the var), SQLite *data/state.db* with AES-256-GCM keys, Express + WS on :4000, gateway mounted | Web2 | M3.15 | ✅ |
| M4.5 | One parametric *WorkerRuntime* (6 roles from *AgentGenome*), self-funded heartbeat, Stage 1 → Stage 2 through metabolic-core, *MAX_CONCURRENT_WORKERS* | Web2 | M4.4, M3.7, M3.8 | ✅ |
| M4.6 | Genesis + spawn pipeline: photon seed → WOTS+ root → Hedera account → ERC-8004 → vault → ENS subname → signal route → persist + boot; idempotent per step. The identity is minted before the root (leaves bind its agentId) | Web2+3 | M4.5, M4.2, M3.10, M2.6 | ✅ |
| M4.7 | *apps/web* terminal on *WsEvent* with the in-browser wasm sandbox, Photon Genesis, chaos arena | Web2 | M0.2, M1.5 | ✅ |
| M4.8 | EVM gas relayer for *executeWithWots* (with *hookData* = *(agentId, salted requestHash)* per decision 011 §4), *CloneAttackFrozen* parsing from receipts | Web3 | M4.6, M2.10 | ✅ |
| M4.9 | Clearing desk: *MevRebated* → capped HTS payout → HCS log with *evmTx* + *hederaTx*; idempotent by tx hash + log index | Web2+3 | M4.8, M3.13 | ✅ |
| M4.10 | A-AMM RFQ bus: Prime (AAA/AA) workers quote over WS before a deadline; no quote → plain v4 path | Web2 | M4.5, M3.3 | ✅ |
| M4.11 | Epoch loop: scoring, survival modes, contagion, guillotine + *gen2* respawn, scheduled-repayment defaults, Eco/Demo on breach | Web2+3 | M4.6, M4.3, M3.6, M3.14 | ✅ |
| M4.12 | Control API: */api/genesis/register-root*, */api/agents/spawn*, */api/chaos/whale-swap*, */api/chaos/clone-attack*, dynamic */.well-known/agent.json* | Web2+3 | M4.11, M4.8 | ✅ |
| M4.13 | Web adopts spec v2 in the sandbox: ΔS display, loan/refund/contagion tape rows from the v2 HCS types (AAA–D tiers and the new survival modes already moved in M0.4) | Web2 | M0.5 | ✅ |
| M4.14 | Web live mode: chaos buttons call the control API, HUD badges (hallucinations blocked, IL reserve), Mirror Node tape | Web2 | M4.12, M4.13 | ✅ |

## M5: integration and submission · Web2 + Web3 · needs M4

| ID | Task (done when) | Domain | Needs | Status |
|---|---|---|---|---|
| M5.1 | One-command demo: genesis → backrun → cross-chain payout → whale shock → default + contagion → guillotine → respawn → clone freeze. *Exits non-zero on any failed step.* Script ready (*ceo-daemon demo*, whale before backrun, clone before guillotine so the cut and respawn always happen); the live run needs the funded *.env* | Web2+3 | M4.14 | 🟨 |
| M5.2 | Public deploy: *apps/web* + *ceo-daemon* on HTTPS | Web2 | M5.1 | ⬜ |
| M5.3 | External counterparty x402 calls, logged with HashScan links | Web3 | M5.2, M3.18 | ⬜ |
| M5.4 | Compliance: final *FEEDBACK.md* + Uniswap form, *AI_DISCLOSURE.md*, README final pass (claims match the build) | Docs | M5.1, M2.13 | ⬜ |
| M5.5 | Demo video (human voice, 1080p) | Docs | M5.3, M5.4 | ⬜ |
| M5.6 | Rehearsal fix: fitness σ floor at 1% of seed, so one x402 fee no longer guillotines an idle agent while a steady bleeder still dies | Web2 | M4.11 | ✅ |
| M5.7 | Rehearsal fix: the clearing desk asks *eth_getLogs* for at most 200 blocks, the public Base Sepolia RPC's limit (2000 failed every poll, so no payout ever ran) | Web2+3 | M4.9 | ✅ |
| M5.8 | Rehearsal fix ([decision 016](docs/decisions/016-operating-wallet-and-probation.md)): survival mode follows the Hedera operating wallet, and fitness waits for a full window, so struggling workers can borrow and default | Web2 | M4.11 | ✅ |
| M5.9 | On-chain whale shock: */api/chaos/whale-swap* dumps route tokens into the entry pool through the recorded swap router, reopening the backrun gap | Web3 | M2.19, M4.12 | ✅ |
| M5.10 | Audit fix: */entropy-collapse* attests the market's S(ρ), not the rank-1 post-collapse state (always S = 0, which pinned the hook at 10,000 pips). *Every basis attests the market's wad; a whale shock raises the attested fee.* | Web2 | M3.16 | ✅ |
| M5.11 | Audit fix: a WOTS+ leaf signs one intent, ever. The desk marks the leaf used before signing (a revert, timeout or crash wastes it instead of re-signing it) and, at a worker's first tick, resumes above the highest leaf burned on chain. *A failed relay moves to the next leaf; a leaf claimed mid-tick is refused; a lagging state db resumes above the chain's burns.* | Web2+3 | M4.8 | ✅ |
| M5.12 | Rehearsal fix: a paid x402 call answers before its *X402_PAYMENT* HCS write, so the 1–2 s testnet receipt no longer counts against a PoCP's 500 ms deadline (every live PoCP failed at ~1.8 s, so no lender reached Prime and no loan opened). *A challenge answers while its ledger write is still pending.* | Web2+3 | M3.16 | ✅ |
| M5.13 | Watch Command UI: *apps/web* moves to the Watch Command design system (Blueprint, Cytoscape.js, ECharts) on the standard grid; every panel reads the WsEvent projection, nothing from sample data, SIM marked. *Sandbox genesis → fleet → whale → default → guillotine → respawn renders in every panel (headless Chrome).* | Web2 | M4.14 | ✅ |
| M5.14 | Landing page at */landing*: the distributed-quantum.com layout (Newsreader + Inter + Geist Mono, motion, lenis, the isometric system) retold for ghost-desk in black, white and blue. Hero round (pay → decide → log → guillotine → rehire), the five layers as plates, the hook's rebate curve, the HCS receipt with explorer links, and the README guarantees with their tests. Every number comes from *@ghostdesk/shared*. *Renders with no console errors in headless Chrome at 1440 px; typecheck clean.* | Web2 | M5.13 | ✅ |
| M5.14 | Rehearsal fix: a sibling loan runs 15 epochs, longer than a struggling borrower's runway, so one that keeps paying x402 fees defaults (at 5 epochs every testnet borrower repaid, so default + contagion never ran). *Fees over the term exceed the most a borrower can hold.* | Web2 | M4.11 | ✅ |
| M5.15 | Rehearsal fix: a worker sizes its backrun to the pools' depth. It prices the two-swap route at each pool's liquidity, spends up to the profit peak, and idles when even that peak cannot pay its Ghost Gas. Marginal prices alone sent 0.55 USDC into a gap worth less, so every attempt reverted *NoBackrunProfit* and burned a leaf. *Within 0.1% of the hook's on-chain output.* | Web2 | M5.1 | ✅ |
| M5.16 | Rehearsal fix: the clone attack replays a leaf burned on chain, read from the vault's bitmap. Before, it replayed the desk's last claimed leaf, and a claim whose relay reverted never burns, so the forged intent ran as a fresh trade and reverted in the hook. *The vault freezes on a real replay.* | Web2 | M4.9 | ✅ |
| M5.17 | System-2 LLM providers: *LLM_PROVIDER* picks NVIDIA build, Anthropic, OpenAI, OpenRouter or x402 from *.env*, with per-provider default models and one optional *LLM_API_KEY* (decision 017). *Swapping is a .env edit and a restart; the key never leaves its auth header.* | Web2 | M3.17 | ✅ |
| M5.18 | One-command demo: *pnpm check* runs every TypeScript gate; *pnpm start* brings up the daemon and the console from the root *.env*, opens the browser once both answer, and stops both on Ctrl-C; *pnpm demo* is check then start. *Smoke-tested on spare ports: health 200, console 200, nothing left running after Ctrl-C.* | Web2 | M5.1 | ✅ |
| M5.19 | Live-call fixes for System-2: one key per provider (*LLM_KEY_\**, only the chosen one is read), thinking off for NVIDIA and OpenRouter reasoning models (they spent the whole cap thinking), and free, light default models. *NVIDIA and OpenRouter answer live with valid decisions in under 1 s.* | Web2 | M5.17 | ✅ |
| M5.20 | Testnet-run fix: Photon Genesis from a camera waits for the sensor to deliver light before sampling. A webcam's first frame after *play()* is blank (mean 0.2, a run of 85), which failed SP 800-90B's repetition test on every capture. *A blank warm-up frame no longer reaches the extractor; a camera that stays black for 3 s says so.* | Web2 | M5.13 | ✅ |
| M5.21 | Photon Genesis passes on a real webcam: the SP 800-90B repetition test runs along each pixel's samples over time, not along a row, and capture reads a new camera frame each time. A MacBook's image pipeline makes neighbouring pixels equal (run 7 at cutoff 7), which failed every capture after M5.20. *A row of equal neighbours passes; one pixel stuck across frames still fails.* | Web2 | M5.20 | ✅ |
| M5.22 | Photon Genesis completes on every camera and reads clearly: a capture always ends with a seed, the stat boxes (Fano, H∞, saturation, frames, timings) hold real wasm readings that move with the camera frame by frame, and the dialog takes its colours from the night/day tokens instead of Blueprint's light default. *The modal typechecks and the web tests pass.* | Web2 | M5.21 | ✅ |
| M5.23 | Testnet-run fix: live Photon Genesis hires the opening fleet. The button reads "Initialize firm & spawn initial fleet" and the sandbox does, but with a daemon it only registered the WOTS+ root and left the fleet empty. *The daemon path spawns arb, lender, broker and degen, and stops with the daemon's reason if one is refused.* | Web2 | M5.13 | ✅ |
| M5.24 | Demo from scratch: *pnpm start:scratch* starts the daemon and console on a new state db and a new HCS topic (*GHOSTDESK_SCRATCH=1* drops the topic *deployments.json* pins), so Photon Genesis never says the firm is already running and the ledger panel starts empty. *The old db stays on disk.* | Web2 | M5.18 | ✅ |
| M5.25 | Testnet-run fix: a spawn the CEO cannot fund is refused up front. With 0.23 USDC left, the deposit reverted with *ERC20: transfer amount exceeds balance* after the ERC-8004 identity and the Hedera account were already paid for, and the raw viem dump reached the console. *The daemon checks the CEO's USDC first, leaves nothing behind, and the banner says the firm is out of funds with the CEO address and a clickable faucet link.* | Web2+3 | M5.23 | ✅ |
| M5.26 | Console links what is registered on Sepolia, right where it is shown: the header's *ceo.ghostdesk.eth* and each agent's ENS name open in the Sepolia ENS app, and its *pq-wots-root* record links the fleet resolver on Sepolia Etherscan (addresses from *deployments.json*). *SIM rows stay unlinked.* | Web3 | M5.13 | ✅ |
| M5.27 | Spawn shows its work: while a worker is hired the console shows a spinner and which worker ("Hiring arb, 1 of 4"), then a receipt with every on-chain step linked to its explorer (ERC-8004 identity, vault and USDC deposit on Base Sepolia, ENS subname and records on Sepolia, Hedera account and USDC seed on HashScan). The daemon records each paid step's tx in its journal and returns it from *POST /api/agents/spawn*; the HCS panel and graph follow the daemon's own topic (a scratch run's topic differs from *deployments.json*) and link it on HashScan, and the vault balance links the vault contract. *A retry returns the same receipt.* | Web2+3 | M5.23 | ✅ |
| M5.28 | Route pools reseeded and a drained pool refused: whale dumps never closed by a backrun had pushed the entry pool to its price limit with zero liquidity, so every worker held (no gap), the clone attack and guillotine could never fire, and the next dump reverted. Pools.s.sol was rerun for new route pools (deployments.json, README token row), and the whale shock now answers 409 naming Pools.s.sol when the entry pool has no liquidity. | Web2+3 | M5.27 | ✅ |
| M5.29 | Watch Command reinitializes the shared testnet firm after a CEO wallet signature. A new database and HCS topic replace the active run, the prior run is retained, and connected consoles return to Photon Genesis. *Verified locally; hosted rollout pending.* | Web2+3 | M5.24 | 🟨 |
| M5.30 | Local QA for the launcher, landing page, and Watch Command. The launcher survives browser auto-open failure, Copy gives feedback, the graph follows the current ledger topic, and the console supports pointer sorting and narrow screens. *Verified with the local Testnet daemon and browser WASM sandbox.* | Web2 | M5.29 | ✅ |
| M5.31 | Watch Command's Clone attack button runs a repeatable simulation with its own worker, a vault freeze, and a replacement. *Verified from an empty roster in both daemon and sandbox mode.* | Web2 | M5.30 | ✅ |
| M5.32 | Shared Testnet reset modal shows the expected CEO wallet, connected wallet, and current HCS topic. It checks the selected account and topic before signing. Clone attack and Whale shock are available after Photon Genesis. *Verified with the local reset fixture and WASM sandbox.* | Web2 | M5.29, M5.31 | ✅ |
| M5.33 | Link Analysis animates clone detection, the vault freeze, ENS revocation, and the replacement. A recorded Testnet case checks its Base Sepolia receipt and links the available on-chain evidence. *Verified in-browser for simulation and with receipt fixtures for recorded cases.* | Web2+3 | M5.32 | ✅ |

---

## Handoffs

| From → To | What | By |
|---|---|---|
| lead → all | M0 frozen types + *MockQuantumCore* | ✅ Dec 5 |
| dev1 → dev2 | *wots-test-vector.json* (M1.4) | ✅ Dec 5 |
| dev1 → dev3, dev4 | wasm bindings implementing *IQuantumCore* (M1.5): *await loadQuantumCore()* from *@ghostdesk/quantum-core* | ✅ Dec 5 |
| dev1 → dev2 | EIP-712 attestation domain + *qpu-attestation-test-vector.json* (M1.6) | ✅ Dec 5 |
| dev1 → dev2 | *entropy-test-vector.json* hook fees + OZ sorted-pair WOTS+ vector with *sigLeaf1* ([decision 004](docs/decisions/004-quantum-core-final-surface.md)) | ✅ Dec 5 |
| dev2 → all | *deployments.json* on Base Sepolia (M2.6) | ✅ Dec 5 |
| lead → all | spec v2 constants + schemas (M0.4, M0.5) | Dec 6 |
| dev1 → dev2 | v2 *entropy-test-vector.json* + *backrun-test-vector.json* (M1.7, M1.8) | Dec 6 |
| dev3 → dev4 | *createX402GatewayRouter*, account factory, HCS publisher, metabolic-core (M3.15, M3.10, M3.11, M3.3–M3.8) | Dec 7 |

## If time runs short (cut in this order)

1. Laya adapter (M3.19) → 2. photon health tests (M1.9) → 3. Mitosis → 4. A-AMM RFQ bus (M4.10; the plain v4 path stays) → 5. IL insurance reserve (M2.12) → 6. scheduled repayments (M3.14; repay by plain transfer) → 7. proof-of-competence (M3.9) → 8. revolving credit lines (keep the score) → 9. Validation registry (keep Identity) → 10. live webcam (keep a pre-captured frame).
**Never cut:** the 3-secret bootstrap, a real x402 payment, the v4 rebate hook, the policy firewall, the ENS guillotine + respawn, WOTS clone freeze.

## Post-event research track (R)

From [decision 008](docs/decisions/008-deep-tech-upgrades-triage.md). Outside the M-plan: none of these blocks M5, and none starts before M5.1 is ✅. Do them in order, because each one needs the evidence from the one before.

| ID | Task (done when) | Domain | Needs | Status |
|---|---|---|---|---|
| R1 | Halmos symbolic tests on *QAgentMerkleVault*: USDC conserved, a burned leaf never executes twice, guillotine leaves a zero balance. *halmos proves all three, with no bound on the inputs.* | Web3 | M2.4 | ⬜ |
| R2 | Historical replay benchmark: run *crates/quantum-core* over v3 swap logs around the Mar 2023 USDC depeg; report blocks of lead time of the coherence-gap alert vs. a realized-volatility alert, then LVR under the v2 fee curve. *Reproducible script + published numbers, negative results included.* | Web2 | M1.7 | ⬜ |
| R3 | WOTS+ tree rotation: a reserved leaf signs the next 64-leaf root; vault *rotateRoot*; leaf derivation gains a tree index. *New vector rows; a rotated vault still freezes on clone replay.* | Web2+3 | M1.4, M2.4 | ⬜ |
| R4 | zk attestation of the wad-integer fee path from on-chain inputs (SP1 or RISC Zero → Groth16 → verifier on Base Sepolia), local prover only (no 4th secret). *Hook accepts the proof and rejects a tampered input.* | Web2+3 | R2 | ⬜ |

---

## Current Handoff State

*Dec 5 2026 · feat/web-terminal: M4.7 apps/web terminal.*

M0–M2 are closed. *apps/web* now renders the whole firm from the shared *WsEvent* stream. Spec v2 is adopted ([decision 007](docs/decisions/007-project-log-spec-v2.md)), and its constants (M0.4) and schemas (M0.5) are in *packages/shared*. Next up is **M3** (*metabolic-core*, *hedera-economy*), then the *ceo-daemon* that replaces the sandbox; M1.7 → M2.13 (hook v2) can run alongside.

**Run it**

```bash
pnpm install
pnpm --filter web dev           # http://localhost:3000
```

1. The page probes *NEXT_PUBLIC_CEO_WS_URL* (default *ws://localhost:4000/ws*, from *CEO.DAEMON_PORT*) for 1.5 s. Until *ceo-daemon* exists it falls back to the **WASM SANDBOX** (violet pill), and the browser logs one refused-connection line for that probe.
2. **Photon Genesis** → *Capture 2s* (webcam) or *Use Lab CMOS Sample* → *Initialize firm & spawn initial fleet*. *Skip to active demo* does it in one click.
3. Drive it with **Spawn Agent**, **Inject \$50K Toxic Whale** (S(ρ) collapses first, Shannon H follows, *degen* defaults, *lender* writes off the credit line) and **Simulate Clone Attack** (valid WOTS+ signature on a burned leaf → vault freeze → guillotine → *-g1* respawn).

| Check | Result |
|---|---|
| *pnpm typecheck && pnpm test* | clean · 38 passed (shared 12, quantum-core 19, web 7) |
| *pnpm --filter web build* | 0 errors · / 289 kB first load · wasm emitted as a static asset, no copy step |
| headless Chrome (genesis → whale → clone → spawn) | no exceptions; only the expected daemon-probe refusal |

What the daemon must keep true (the web reads nothing else):
- Every frame on */ws* is a shared *WsEvent*; invalid frames are dropped and counted (*rejectedEvents*).
- Balances are folded from *HcsLedgerMessage*s: *X402_PAYMENT* moves *amountUsdc* from *agentId* to the account in *payTo*, *PERFORMANCE_PAYOUT* credits a payout and burns one leaf, *GUILLOTINE* sweeps. The sandbox's non-x402 transfers (seed, credit draw/repay, mitosis royalty) use the routes in *apps/web/src/lib/params.ts* *SANDBOX_ROUTES* until metabolic-core (M3.5) defines credit lines.
- *pq-wots-root* comes from ENS text records (ens-fleet, M4.2); the sandbox mirrors them in the store.

Gaps against the v1 schema. M0.5 added the types that close them; the web folds them into the tape and balances in M4.13:
- *HcsLedgerMessage* has no loan, refund or genesis types. The tape derives *MICRO_LOAN*, *LUDERS_REFUND* (a zero-charge */entropy-collapse* payment) and others from routes and amounts.
- *SurvivalMode* is *THRIVING / AUSTERITY / HIBERNATE / TERMINATED*, and *CreditProfile.tier* has 4 tiers. The UI shows those, plus display grades AAA/AA/B/C/D from the score (*GRADES* in *params.ts*).
- Nothing in *WsEvent* carries a worker balance, vault root or ΔS value; the UI derives the first two and shows the SLA as fresh vs. refunded.
