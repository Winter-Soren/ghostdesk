# ghost-desk (`*.ghostdesk.eth`)
**The self-policing financial operating system that funds, scores, and protects autonomous AI trading agents.**

[![Rust Core](https://img.shields.io/badge/Core-Rust%20(WASM%20%2B%20NAPI)-DEA584?style=for-the-badge)](#architecture)
[![Uniswap v4](https://img.shields.io/badge/DeFi-Uniswap%20v4%20Hook-FF007A?style=for-the-badge)](#architecture)
[![ENSv2](https://img.shields.io/badge/Identity-ENSv2%20%2B%20ERC--8004-5298FF?style=for-the-badge)](#architecture)
[![Hedera x402](https://img.shields.io/badge/Payments-Hedera%20x402%20%2B%20HCS-222222?style=for-the-badge)](#architecture)

---

## Overview

Giving autonomous AI agents access to real capital breaks on three unsolved problems: compromised or cloned keys can drain wallets instantaneously, deterministic agents herd into correlated crashes before spot prices react, and losing bots keep burning human API credits until manually shut down.

**ghost-desk** solves all three in pure software:

1. **Photon Genesis & Burn-After-Signing Vaults (`QAgentMerkleVault.sol`):**
   Boots from 2 seconds of browser CMOS photon shot noise extracted in Rust/WASM into 64-leaf Post-Quantum WOTS+ Merkle vaults. Every leaf is capped per transaction and permanently burned on use—a cloned container that signs anything new with a burned leaf freezes the vault on-chain in that same transaction, until the CEO guillotines it.
2. **Pre-Crash Coherence Detection (`crates/quantum-core`):**
   Models multi-pool order flow as a $4 \times 4$ Hermitian density matrix ($\rho$) and tracks Von Neumann Entropy $S(\rho) = -\text{Tr}(\rho \ln \rho)$ to detect synchronized agent herding before classical spot volatility spikes, paired with Lüders projective updates for unclonable paid alpha.
3. **300–850 Agent Credit Bureau & Self-Funded Survival (`packages/metabolic-core`):**
   Agents receive no free API keys. Every reasoning call, risk query, and wakeup tick is paid from the agent's own Hedera wallet via `x402`. Agents build on-chain 300–850 credit scores (`ERC-8004` + `ENSv2`), borrow from sibling lender agents, downshift into austerity mode during drawdowns, spawn child agents via mitosis when profitable, and are automatically terminated and replaced when they breach risk limits.
4. **Entropy-Gated Reverse-MEV Hook (`EntropyRebateHook.sol`):**
   A custom Uniswap v4 hook that restricts post-swap backruns to verified active agents, dynamically scales LP rebates between **80% and 95%** as $S(\rho)$ drops, and settles performance payouts back into the winning agent's operating balance.

---

## Architecture

| Module | Stack | Responsibility |
| :--- | :--- | :--- |
| `packages/shared` | TypeScript + Zod | Frozen cross-module types, `IQuantumCore` interface, auto-generated `deployments.json` loader |
| `crates/quantum-core` | Rust → `wasm-pack` | `nalgebra` density matrix & $S(\rho)$, Lüders collapse, MPS ($\chi=4$) risk pass, Toeplitz extractor, WOTS+ Merkle tree |
| `packages/quantum-core` | TypeScript + wasm (`viem`) | `loadQuantumCore()`: the real `IQuantumCore` in browser and Node; EIP-712 `qpuSigner` for entropy attestations |
| `packages/contracts` | Solidity `0.8.26` (Foundry) | `EntropyRebateHook.sol`, `QAgentMerkleVault.sol`, `WotsVerifier.sol`, `ERC8004Registries.sol` |
| `packages/hedera-economy` | TypeScript (`@x402/hedera`) | Dynamic Hedera account factory, mounted `x402` metering gateway router, HCS ledger |
| `packages/metabolic-core` | TypeScript | Self-funded heartbeat, ROI gate, 300–850 Credit Bureau, revolving credit lines, mitosis, hard budget circuit breaker |
| `packages/ens-fleet` | TypeScript (`viem`) | Dynamic `*.ghostdesk.eth` ENSv2 subname lifecycle (`ENSIP-25/26/28/31`) & revocation |
| `apps/ceo-daemon` | TypeScript + SQLite | Parametric `WorkerRuntime`, AES-256-GCM state store, cross-chain clearing desk, `x402` server |
| `apps/web` | Next.js 15 + Tailwind | Live trading floor terminal, 2-second Photon Genesis modal, agent network graph, red-team chaos controls |

---

## Live Build & Milestone Tracker

> *Updated in the same commit as every milestone, PR merge or deploy, per the Living-README Protocol in [`AGENTS.md`](AGENTS.md#readme-sync-prompt). One row per phase; the task-level plan, with dependencies and the v2 upgrades still to come in each phase, is in [`TASKS.md`](TASKS.md).*

| Milestone | Scope | Owner | Status | Verification |
| :--- | :--- | :--- | :---: | :--- |
| **Init** | Repo playbook (`AGENTS.md`, `TASKS.md`, `.env.example`, base `README.md`) | Lead | ✅ Done | Workflow audit + [decision 001](docs/decisions/001-rename-to-ghost-desk.md) |
| **M0** | Monorepo workspaces + `packages/shared` (Frozen Types & Mock Core) | Lead | ✅ Done | `pnpm typecheck` clean · `pnpm test` 7/7 passed · **M0.4** spec v2 constants ([decision 007](docs/decisions/007-project-log-spec-v2.md): AAA–D credit tiers with lines and APRs, P/U/A/M/R weights, survival bands, ROI/fitness/mitosis, PoCP, Ghost Gas, x402 prices) · **M0.5** spec v2 schemas (`TradeProposal`, `SystemOneDecision`, `ContagionEvent`, `AgentStatus`, 9 new HCS ledger types each under 1024 bytes, live balance / Lüders / IL-reserve events): shared tests 30/30 |
| **M1** | `crates/quantum-core` (Density Matrix, MPS, Toeplitz, WOTS+) + `packages/quantum-core` (wasm `IQuantumCore`, qpuSigner) | Dev 1 | ✅ Done | `cargo test --release` 35/35, fmt + clippy clean (native + wasm32) · release (Apple M4): market H → ρ + S + D + hook fees 2.1 µs, Lüders query (ΔS + SLA) 1.3 µs, MPS 0.27 µs, photon seed 2.0 µs (30-frame temporal Fano + seed 21 µs), 64-leaf WOTS+ vault 2.1 ms (10 cores), sign 0.08 ms / verify 0.08 ms · Solidity fixtures: [`wots-test-vector.json`](packages/shared/wots-test-vector.json) (OZ sorted-pair Merkle, proofs re-folded independently in viem), [`entropy-test-vector.json`](packages/shared/entropy-test-vector.json) (hook fees, recomputed in Python integers) · **M1.5** wasm bindings (`@ghostdesk/quantum-core`, 149 KB, fat LTO): `pnpm test` 30/30, wasm reproduces both native vectors bit for bit, seeds wiped after use · **M1.6** EIP-712 qpuSigner + [`qpu-attestation-test-vector.json`](packages/quantum-core/qpu-attestation-test-vector.json), signature reproduced with `cast wallet sign` · **M1.7** `swap_fee` v2: directional fee (imbalancing swaps pay the 500 → 10,000 pip curve, rebalancing swaps 200), 3,000-pip stale fallback, half fee for prime, 5% of the surge to the IL reserve; 16 `swapFees` rows in `entropy-test-vector.json`, reproduced bit for bit by wasm and the mock · **M1.8** closed-form `afterSwap` backrun (`backrun.rs`): Δx\*, Δy\*, Π\* from v4 liquidity and wad √-prices through a 256-bit `mulDiv`, α(S) LP split; agrees with the spec's float reserve formula to 1e-9 and with an independent Python big-int check on every row of [`backrun-test-vector.json`](packages/shared/backrun-test-vector.json) · **M1.9** NIST SP 800-90B §4.4 health tests on the raw photon samples (Repetition Count + Adaptive Proportion, α = 2^-20, cutoffs from the MCV estimate and matching Table 2): a stuck-pixel run or a biased window fails closed; the lab CMOS sample passes. "Passes the SP 800-90B health tests", not certified ([decision 008](docs/decisions/008-deep-tech-upgrades-triage.md)) · napi-rs dropped ([decision 003](docs/decisions/003-quantum-core-wasm-bindings-and-qpu-signer.md)); final surface in [decision 004](docs/decisions/004-quantum-core-final-surface.md) |
| **M2** | `packages/contracts` (Hook, WOTS+ Vault, ERC-8004, `Deploy.s.sol`) | Dev 2 | ✅ Done | **M2.1** Foundry scaffold (solc 0.8.26, cancun, via-IR): forge-std v1.17.0, OpenZeppelin v5.7.0, v4-periphery `c6e4754` with its v4-core, pinned in `foundry.lock` · **M2.2** `ERC8004Registries`: ERC-8004 (Draft) identity (ERC-721) + reputation + validation in one contract, `getAllAgents()`, MPS commitment filed as the validation `requestHash` ([decision 005](docs/decisions/005-contracts-sponsor-apis.md)) · **M2.3** `WotsVerifier` library matches the Rust vector byte for byte (both signed leaves, chain hash, params), rejects every binding change and 256 fuzzed bit flips; verify ≈ 82k gas · **M2.4** `QAgentMerkleVault`: `executeWithWots` (chain- and vault-bound intent hash, leaf burn bitmap, per-leaf cap, target and expiry, stake + `minProfit` must come back), clone replay freezes the vault, guillotine burns all 64 leaves and sweeps USDC to the CEO; tests sign fresh intents with a Solidity WOTS+ signer that reproduces the Rust signatures; `executeWithWots` ≈ 250k gas · **M2.5** `EntropyRebateHook` (implements `IHooks`, `beforeSwap` only): rebate bps, dynamic and prime fee pips reproduce every row of `entropy-test-vector.json`; the qpuSigner EIP-712 digest and signature reproduce `qpu-attestation-test-vector.json`, and a stale, forged or future attestation gets the base rebate; `beforeSwap` charges 500 → 10,000 pips from the latest fresh attestation; `executeEntropyBackrun` (vault only) runs a two-pool backrun on a local v4 PoolManager, donates 80% → 95% of profit to the hooked pool's LPs and emits `MevRebated` · vault invariants (64 runs × 48 calls: agent balances sum to the vault's USDC, USDC conserved, burns and freezes final, burned leaves record their intent) · integration on a local v4 PoolManager: register → vault → victim swap → relayed `executeWithWots` through the real hook (95% to LPs) → clone freeze → guillotine + retire · **M2.6** `Deploy.s.sol`, deployed and source-verified on Base Sepolia (≈ 8.5M gas, 0.00004 ETH): reads the v4 PoolManager and USDC from `deployments.json` ([decision 006](docs/decisions/006-deploy-inputs-and-hook-mining.md)), refuses any other chain, derives the qpuSigner from the CEO key (pinned to the qpu vector), mines the hook's CREATE2 address to `BEFORE_SWAP_FLAG`, writes addresses back · **M2.7** [`FEEDBACK.md`](packages/contracts/FEEDBACK.md) (Uniswap v4 builder feedback) + `.gas-snapshot`: relayed backrun 355k gas, clone freeze 107k · **M2.9** `beforeSwap` v2 ([decision 009](docs/decisions/009-v4-hook-v2-design.md)): each pool is re-anchored at its price on the first swap after a new attestation; swaps away from the anchor pay the entropy curve (3,000 pips when no attestation is fresh, now 300 s), swaps back pay 200; `swapFeePips` reproduces all 16 `swapFees` rows of the Rust vector · **M2.10** `hookData` reasoning check: `abi.encode(agentId, mpsCommitmentHash)` that the qpuSigner validated for that agent in the ERC-8004 validation registry within 300 s pays half; unknown, foreign, self-validated, unanswered, dirty or malformed `hookData` pays full and never reverts the swap · **M2.11** `afterSwap` sizes the backrun back to the pool's anchor with the closed form (`backrunPlan` reproduces all 6 rows of `backrun-test-vector.json` via OZ `Math.mulDiv`) and emits `BackrunSized`; execution stays on the WOTS+ vault path · **M2.12** IL insurance reserve: `beforeSwap` lowers the LP fee by 5% of the surge, `afterSwap` takes that share as ERC-6909 claims (return delta), `afterRemoveLiquidity` pays withdrawing LPs a pro-rata top-up while the fresh S(ρ) < ½ ln 4; fuzzed invariant: reserve in = reserve out + claims held · **M2.13** v2 set redeployed and source-verified on Base Sepolia (3 txs, 7.78M gas, 0.000047 ETH): hook `0xF3D2…01c5` carries flags `0x1c5` (`beforeSwap`, `afterSwap` + return delta, `afterRemoveLiquidity` + return delta); on-chain reads confirm registries, vault, qpuSigner and the 300 s max age; [`FEEDBACK.md`](packages/contracts/FEEDBACK.md) and `.gas-snapshot` updated · `forge test` 54/54 · **M2.14** audit fix: backruns price from the hook's posted entropy (`currentEntropyWad`), a stale or forged attestation in the backrun data can no longer drop the LP rebate to 80% · **M2.15** static-fee pools on the hook pay no IL reserve on top of their full LP fee · **M2.16** IL top-ups only for positions last added to before the current attestation (`beforeAddLiquidity` stamps the epoch), so a 1000× flash add/remove claims nothing · **M2.17** [decision 011](docs/decisions/011-hook-audit-fixes.md): salted validation `requestHash` in `hookData` and CEO-owner-filtered peer discovery for the daemon · **M2.18** v2.1 set redeployed on Base Sepolia (registries and vault source-verified; the hook's Blockscout submission is rate-limited and retrying) (3 txs, 7.91M gas, 0.000047 ETH): hook `0xcA2F…89c5` carries flags `0x9c5` (adds `beforeAddLiquidity`); `FEEDBACK.md` and `.gas-snapshot` updated; `forge test` 57/57 |
| **M3** | `packages/hedera-economy` + `packages/metabolic-core` (`x402`, Credit Bureau) | Dev 3 | 🟨 In progress | **M3.3** `@ghostdesk/metabolic-core` credit bureau: P/U/A/M/R score clamped 300–850, every tier edge, MPS-violation cap at B (719), −120 per default walks B → C → D · **M3.4** ROI gate (p_win · E[ΔΠ] > 1.5 × cost), survival bands by balance / seed, Sharpe-drawdown fitness over the last 10 epochs, guillotine on tier D / drawdown > 15% of seed / F < −0.25, seeded σ = 0.05 genome mutation that always stays schema-valid · **M3.5** revolving lines (draws past the tier line refused, simple interest floored), Prime-only sibling micro-loans at the borrower's APR + the lender's spread, contagion on default scaled by write-off / lender line ([decision 010](docs/decisions/010-lending-and-contagion-parameters.md)) · **M3.6** mitosis (AAA at ≥ 2× seed splits off a seed-sized child while the fleet is under 6; 10% royalty) and the budget breaker, which trips at exactly $6.50 of gas + LLM spend (compared in micro-dollars) · **M3.7** Stage-2 policy firewall: ROI gate, MPS band (through `IQuantumCore`), ENS `ACTIVE` and WOTS+ leaf cap/target/expiry, all run so a block names every failed check; a block becomes a schema-valid `HALLUCINATION_BLOCKED` HCS message · **M3.8** System-1 port with a deterministic rule model on the MPS bands ($0, typed `{action, confidence, sizeBps}`, abstains from trading into a pre-crash alert) and a router that escalates to System-2 only when unsure or abstaining **and** the survival mode and ROI gate allow the LLM, else fails closed to PASS · **M3.9** proof-of-competence: seeded calm → herding pre-crash challenges, a grader that needs the right MPS posture and hash within 500 ms on its own clock (late, replayed or forged answers fail), and an upgrade gate that holds an unproven agent one point below the next Prime tier; `pnpm test` 48/48 · **M3.1** [decision 012](docs/decisions/012-hedera-x402-surface-and-llm-key.md): `@hiero-ledger/sdk` 2.90.1, x402 v2 `exact` on `hedera:mainnet` via Blocky402 (checked live: `/supported`), USDC `0.0.456858`, settle-before-work gateway, LLM paid over x402 with no fourth secret · **M3.2** `@ghostdesk/hedera-economy`: env config that names a bad variable but never its value, a `Secret` that prints `[redacted]` through `String`/JSON/`inspect`, a mirror client (timeout, jittered retries, 404 → null), and `HederaPort` with the real `@hiero-ledger/sdk` adapter (typechecked; first live use in M3.18) and a fake that enforces signatures and balances · **M3.10** worker account factory: ECDSA-aliased account, 5 auto-associations, 0 HBAR, USDC seed; idempotent by agentId through crashes at every step (key stored first, account found again by alias, seed sent with `transferOnce`, which journals the transaction id before submitting, so a retry is refused as a duplicate or re-issued once expired) · **M3.11** HCS ledger: CEO-keyed topic created once (or taken from `deployments.json`), messages schema-checked and refused past one 1024-byte chunk, mirror-node reader with a sequence cursor that reports non-ledger messages instead of crashing · **M3.12** Ghost Gas on Hedera: workers hold 0 HBAR, the CEO is payer of every worker transfer and takes a USDC gas credit in the same transaction, priced from the previous transfer's real fee (mirror `charged_tx_fee` × exchange rate), clamped to $0.001–$0.01, fixed per key across retries, logged as `GAS_CREDIT` · **M3.13** performance payouts capped at $0.05 per `MevRebated` log (idempotent by EVM tx hash + log index, `PERFORMANCE_PAYOUT` on HCS) and the guillotine sweep (whole USDC balance back to the CEO once per agent, crash-safe, `GUILLOTINE` on HCS) · **M3.14** loan repayments as HIP-423 long-term schedules (`waitForExpiry`, checked live on mainnet: recent schedules execute at expiry), CEO as payer, created once per loan; at maturity the mirror node's result becomes `LOAN_REPAID` or `LOAN_DEFAULTED` (failed, deleted or never executed), logged once, and the daemon applies −120 via metabolic-core; `pnpm test` 37/37 · **M3.15** `createX402GatewayRouter`: x402 v2 `exact` on Hedera in the `upfront` flow, so the facilitator settles before any handler runs (a refused settlement returns 402 and does no work); bodies are schema-parsed before a quote, so a malformed call is never charged; `/heartbeat` ($0.0005) and `/gas-sponsor` ($0.002, a `WotsRelayRequest` for the CEO relayer) log `X402_PAYMENT` on HCS · **M3.16** `/entropy-collapse` ($0.005, a Lüders collapse of the CEO's market state with its qpuSigner attestation) and `/:label/signal` (priced at the seller's ask inside $0.005–$0.015; an unknown or non-`ACTIVE` seller gets 404 before any quote): a query that revealed nothing (ΔS < 1e-9) is refunded in full from the CEO, once per payment, logged as `LUDERS_REFUND`, and a stale signal costs its seller 25 credit points ([decision 013](docs/decisions/013-luders-refund-sla.md)) · **M3.17** `/llm`: System-2 bought per call from an OpenAI-compatible x402 upstream with the CEO's EVM wallet (no LLM key), $0.001 fast / $0.008 frontier, a reply that is not one schema-valid decision fails; with no upstream or in Eco/Demo mode it sells nothing (404) so no worker pays for System-1. `/pocp-challenge` ($0.005) issues a jittered stress test whose free answer is graded once against the 500 ms deadline, fed to the upgrade gate and logged as `POCP_RESULT`. A handler that fails after settlement is refunded in full, once per payment; metabolic-core 49/49, hedera-economy `pnpm test` 59/59 · **M3.18** 🟨 `smoke:hedera` is ready: a fresh worker seeded with exactly $0.005 pays `/entropy-collapse` through Blocky402, the real wasm core and qpuSigner answer, and the `X402_PAYMENT` receipt is read back from the mirror node with HashScan links. It fails closed, naming missing variables; the live run is pending a funded CEO Hedera account · **M3.20** `deployments.json` holds Hedera mainnet and testnet side by side, so `HEDERA_NETWORK` alone switches networks; `hedera:setup` associates the CEO with that network's USDC (checked live on testnet) and prints its balances; shared 37/37, hedera-economy 59/59 |
| **M4** | `packages/ens-fleet` + `apps/ceo-daemon` + `apps/web` (Terminal UI) | Dev 4 | 🟨 In progress | **M4.7** `apps/web` terminal ready (Next.js 15.5, React 19, Tailwind 4, recharts, zustand): `next build` 0 errors, `/` 289 kB first load, wasm served as a hashed `application/wasm` asset · one reducer folds the shared `WsEvent` stream into balances, WOTS+ leaves, credit lines, contagion and the graveyard, for the live daemon (`NEXT_PUBLIC_CEO_WS_URL`, every frame `WsEvent`-validated) and for the in-browser **WASM sandbox** used while `ceo-daemon` is offline · sandbox math is real Rust/wasm (photon seed, S(ρ)/Shannon/D(ρ‖ρ_diag), dynamic fee + rebate, MPS toxicity, Lüders ΔS refund, 64-leaf vault roots, clone WOTS+ sign/verify); its economy (prices, credit scoring, epochs every 12 s) is **simulated** and its Hedera/EVM tx ids are marked SIM, only `deployments.json` contracts link out · `pnpm --filter web test` 7/7 (genesis → whale default with S(ρ) collapsing before Shannon H → contagion write-off → clone freeze → respawn, all on the real wasm) · headless Chrome run: no exceptions · `/.well-known/agent.json` ENSIP-26 A2A card · **M4.1** ENSv2 verified on Sepolia ([decision 014](docs/decisions/014-ensv2-sepolia-subnames-and-record-keys.md)): owned subnames in a `UserRegistry` under `ghostdesk.eth`, ENSIP-25/26/31 keys + `pq-wots-root`/`credit-score`/`agent-status`; ENSIP-28 dropped (needs ECDSA consent workers don't have) · ens-fleet, ceo-daemon and live web wiring (M4.2–M4.6, M4.8–M4.14) pending |
| **M5** | End-to-end integration, external counterparty `x402` tests, final polish | All | ⬜ Pending | Full live verification |

---

## Live Deployments

> *Synced from `packages/shared/deployments.json` (written by `Deploy.s.sol`). Base Sepolia contracts (hook v2.1, decision 011) deployed Dec 5 2026 from block 67,727,600; the v2 set (hook `0xF3D207F3b03273b9DC02508DE2eFF5fFb30F01c5`) and v1 set (hook `0xeEa5aFeFf70C8775d19394126dFBB14B3e250080`) are superseded; qpuSigner `0x508A14a4b124De71986bA5C20bCE9d9b81026654`. Testnet only.*

| Component | Network | Address / ID | Explorer |
| :--- | :--- | :--- | :--- |
| `EntropyRebateHook` | Base Sepolia | `0xcA2F45f103d12CCF69F59a35A5D620936dc989c5` | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0xcA2F45f103d12CCF69F59a35A5D620936dc989c5) |
| `QAgentMerkleVault` | Base Sepolia | `0x96228dde8681DC31928C259DCF407EdE6ade3631` | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0x96228dde8681DC31928C259DCF407EdE6ade3631) |
| `ERC8004Registries` | Base Sepolia | `0x7791320d73cAf569c440AAf39F3C60d00F5BB0F5` | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0x7791320d73cAf569c440AAf39F3C60d00F5BB0F5) |
| Parent Namespace | Ethereum Sepolia (ENSv2) | `ghostdesk.eth` → CEO, expires 2027-12-05 | [ENS app](https://sepolia.app.ens.domains/ghostdesk.eth) |
| Fleet `UserRegistry` (subnames) | Ethereum Sepolia (ENSv2) | `0xc22f0B524C3600f8773A7eb0a485b7Fe6455B9CB` | [Etherscan](https://sepolia.etherscan.io/address/0xc22f0B524C3600f8773A7eb0a485b7Fe6455B9CB) |
| Fleet `PermissionedResolver` (agent records) | Ethereum Sepolia (ENSv2) | `0x64f29dff3E684405eE0322362A827650E29C7d0b` | [Etherscan](https://sepolia.etherscan.io/address/0x64f29dff3E684405eE0322362A827650E29C7d0b) |
| HCS Ledger Topic | Hedera Mainnet | created by the first mainnet `smoke:hedera` run (M3.18) | — |
| HCS Ledger Topic (rehearsal) | Hedera Testnet (reset quarterly, not demo evidence) | `0.0.11748657` | [HashScan](https://hashscan.io/testnet/topic/0.0.11748657) |

---

## Quickstart

Tested end to end on a fresh clone of `main` (macOS, 2026-12-05). Only 3 bootstrap secrets exist; worker wallets, subnames and vaults are minted at runtime.

### 1. Install the tools

| Tool | Version | Needed for |
|---|---|---|
| Node.js | 22 or newer | everything |
| pnpm | 11.1.2 (`corepack enable` picks it from `package.json`) | everything |
| Rust + `wasm-pack` | stable, 0.13 | only `crates/` work and `pnpm build:wasm` |
| Foundry (`forge`) | 1.3 | only `packages/contracts` work |

The quantum-core wasm build is committed, so the web app and every TypeScript package run without Rust.

### 2. Clone and check it works (no `.env` needed)

The repo is private: ask the owner for collaborator access first.

```bash
git clone https://github.com/Winter-Soren/ghostdesk.git
cd ghostdesk
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test     # 177 tests: shared 37, metabolic 49, quantum 21, hedera 59, web 11
pnpm verify:hygiene             # prints nothing when clean: no private keys or hardcoded addresses staged
```

### 3. Run the terminal

```bash
pnpm --filter web dev           # http://localhost:3000
```

With no `ceo-daemon` answering on `ws://localhost:4000/ws` (it lands in M4.4), the terminal runs the wasm sandbox and marks its numbers SIM. `pnpm --filter web build` makes the production build, and `pnpm --filter web start` serves it.

### 4. Rust and contracts (only if you touch them)

```bash
(cd crates && cargo test --workspace)          # regenerates packages/shared/{wots,entropy}-test-vector.json
(cd crates && cargo run --release -p quantum-core --example bench)   # timings in the tracker above
pnpm build:wasm                                # after any Rust change: rebuild the committed wasm

git submodule update --init --recursive        # Foundry deps; run it again if one clone fails on the network
(cd packages/contracts && forge build && forge test -vvv)
(cd packages/contracts && forge snapshot --check --no-match-test 'testFuzz|invariant')  # gas regressions vs .gas-snapshot
```

### 5. Live networks (needs `.env`)

```bash
cp .env.example .env            # fill CEO_EVM_PRIVATE_KEY, CEO_HEDERA_ACCOUNT_ID, CEO_HEDERA_PRIVATE_KEY; comments explain the rest
pnpm --filter @ghostdesk/hedera-economy hedera:setup    # once per network: associate the CEO with USDC, print HBAR + USDC balances
pnpm --filter @ghostdesk/hedera-economy smoke:hedera    # one $0.005 x402 call + HCS receipt on HEDERA_NETWORK (mainnet spends real USDC/HBAR)
pnpm --filter @ghostdesk/ens-fleet ens:setup            # once per ENS_CHAIN_ID: fleet registry + resolver, register ENS_PARENT_DOMAIN (Sepolia: CEO needs Sepolia ETH)
(cd packages/contracts && set -a && . ../../.env && set +a && forge script script/Deploy.s.sol --rpc-url "$EVM_RPC_URL" --broadcast)  # loads the root .env; writes packages/shared/deployments.json
```

`HEDERA_NETWORK=testnet` with the testnet mirror and facilitator URLs is the safe default for rehearsals. Runtime state (encrypted worker keys, genomes, credit history) will live in SQLite at `GHOSTDESK_DB_PATH` (default `data/state.db`, gitignored). The `ceo-daemon` creates it on first boot (M4.4); until then no database exists.

---

## License

MIT