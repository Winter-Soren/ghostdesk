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

### Known limits

Found in our own red-team pass and not fixed during the event:

- **Post-quantum custody stops at the CEO key.** WOTS+ authorizes every worker execution, but the vault's owner is the CEO's secp256k1 key: `guillotine` sweeps to it, and it can transfer ownership. The sealed `state.db` (and the photon master seed in it) and the qpuSigner both derive from that key too. An attacker who breaks secp256k1 controls the funds without touching WOTS+.
- **The control API is open.** Anyone who can reach the daemon can spawn agents (up to the fleet cap) and press the chaos buttons, including `clone-attack`, which freezes a live agent. Fine on testnet; not for real money.
- **x402 calls trust the `agentId` in the request body.** It is not checked against the paying account, so anyone can buy a proof-of-competence challenge for any agent and unlock its Prime tier.
- **System-2 reports its own confidence.** The ROI gate uses the model's `confidence` as `p_win`; only the MPS bound and the leaf's spend cap limit what a misbehaving model can approve.

---

## Live Deployments

> *Synced from `packages/shared/deployments.json` (written by `Deploy.s.sol`). Base Sepolia contracts (hook v2.1, decision 011) deployed Dec 5 2026 from block 67,727,600; the v2 set (hook `0xF3D207F3b03273b9DC02508DE2eFF5fFb30F01c5`) and v1 set (hook `0xeEa5aFeFf70C8775d19394126dFBB14B3e250080`) are superseded; qpuSigner `0x508A14a4b124De71986bA5C20bCE9d9b81026654`. The backrun route was opened Dec 6 2026 by `Pools.s.sol`: a dynamic-fee pool on the hook (entry, 4 USDC) and a hookless 0.05% pool (exit, 6 USDC), both pairing USDC with the mock route token below; their pool keys are `deployments.json` `evm.pools`. Testnet only.*

| Component | Network | Address / ID | Explorer |
| :--- | :--- | :--- | :--- |
| `EntropyRebateHook` | Base Sepolia | `0xcA2F45f103d12CCF69F59a35A5D620936dc989c5` | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0xcA2F45f103d12CCF69F59a35A5D620936dc989c5) |
| `QAgentMerkleVault` | Base Sepolia | `0x96228dde8681DC31928C259DCF407EdE6ade3631` | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0x96228dde8681DC31928C259DCF407EdE6ade3631) |
| Backrun route token (`GDRT`, mock, 6 decimals) | Base Sepolia | `0xEFF619dcAa9b9ba208E67b2ed06f3ce70E66e063` | [Blockscout](https://base-sepolia.blockscout.com/address/0xEFF619dcAa9b9ba208E67b2ed06f3ce70E66e063) |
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

When `ceo-daemon` answers on `NEXT_PUBLIC_CEO_WS_URL` (default `ws://localhost:4000/ws`), the terminal goes LIVE DAEMON:
- Photon Genesis, Spawn Agent and the two chaos buttons call the daemon's control API.
- The HCS tape replays the daemon's ledger topic from the Hedera Mirror Node.
- The header counts the firewall's blocked hallucinations and shows the IL reserve once the hook reports it.

With no daemon, it runs the wasm sandbox and marks its numbers SIM. `pnpm --filter web build` makes the production build, and `pnpm --filter web start` serves it.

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
pnpm --filter @ghostdesk/ceo-daemon start               # the daemon on CEO_DAEMON_PORT: x402 gateway, control API, epoch loop, /health, /ws; state in data/state.db
pnpm --filter @ghostdesk/ens-fleet ens:setup            # once per ENS_CHAIN_ID: fleet registry + resolver, register ENS_PARENT_DOMAIN (Sepolia: CEO needs Sepolia ETH)
(cd packages/contracts && set -a && . ../../.env && set +a && forge script script/Deploy.s.sol --rpc-url "$EVM_RPC_URL" --broadcast)  # loads the root .env; writes packages/shared/deployments.json
(cd packages/contracts && set -a && . ../../.env && set +a && forge script script/Pools.s.sol --rpc-url "$EVM_RPC_URL" --broadcast)  # once, after Deploy: the backrun pools (10 of the CEO's USDC); writes evm.pools
```

`HEDERA_NETWORK=testnet` with the testnet mirror and facilitator URLs is the safe default for rehearsals. Runtime state (encrypted worker keys, genomes, credit history, loans) lives in SQLite at `GHOSTDESK_DB_PATH` (default `data/state.db`, gitignored); the daemon creates it on first boot.

The daemon's control API: `POST /api/genesis/register-root` (`{ samples: <base64 camera frames> }`, once per firm), `POST /api/agents/spawn` (an `AgentGenome`), `POST /api/chaos/whale-swap`, `POST /api/chaos/clone-attack` (`{ agentId? }`), and `GET /.well-known/agent.json` (the A2A card with the live fleet). It is unauthenticated for the testnet demo; the fleet cap, one genesis per firm and a one-epoch cooldown on each chaos route bound it. The whale swap moves the QPU market, dumps `CHAOS.WHALE_DUMP_ROUTE_TOKEN6` route tokens into the entry pool on Base Sepolia (its `dumpTx`), then runs the RFQ. Worker backruns trade the `evm.pools` route: each dump opens a price gap, and once backruns close it, further ones revert with `NoBackrunProfit` until the next whale.

---

## License

MIT