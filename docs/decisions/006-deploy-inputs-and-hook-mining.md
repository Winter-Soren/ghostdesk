# 006: deploy inputs live in deployments.json; the hook is mined for the CREATE2 factory

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** `packages/shared` deployments schema, `Deploy.s.sol` (M2.6)

## Context

`Deploy.s.sol` builds on two third-party contracts on Base Sepolia: the Uniswap v4 PoolManager and Circle's USDC. AGENTS.md §3.5 forbids addresses typed into source, and §3 allows only three secrets, so neither can come from code or from `.env`.

## What was verified (AGENTS.md §3.9), 2026-12-05

- **PoolManager:** the Uniswap v4 deployments page (https://developers.uniswap.org/contracts/v4/deployments), "Base Sepolia: 84532" section.
- **USDC:** Circle's USDC contract addresses page (https://developers.circle.com/stablecoins/usdc-contract-addresses), Testnet table, Base Sepolia row.
- **On-chain check:** through https://sepolia.base.org (chain id 84532). Both addresses hold code (PoolManager 24,009 bytes), and USDC reports `symbol() = "USDC"` and `decimals() = 6`.

## Decision

- **`deployments.json` gains `evm.external.{PoolManager, USDC}`.** These are inputs: the deploy script reads them, the TypeScript lanes import them, and nobody else types them.
  - The Zod schema requires both, so a file without them fails at import.
  - `Deploy.s.sol` refuses to run when the RPC's chain id differs from `evm.chainId`, so Base Sepolia addresses never meet another chain.
- **`WotsVerifier` leaves `evm.contracts`.** It is a library of internal functions compiled into `QAgentMerkleVault`, so it never has an address of its own.
- **The hook deploys through the deterministic CREATE2 factory** (forge-std's `CREATE2_FACTORY`).
  - The deploy script calls the factory directly instead of using `new X{salt: …}`. The mined address is then the same in `forge test` and in a broadcast, and a test can check the mining.
  - The salt is mined so that the address's low 14 bits equal `BEFORE_SWAP_FLAG` exactly (decision 005).
- **`qpuSigner` = `vm.addr(keccak256(abi.encodePacked(CEO_EVM_PRIVATE_KEY, "GHOSTDESK_QPU_SIGNER")))`**, the same derivation as `deriveQpuSignerKey` in `packages/quantum-core`. A forge test pins the script's derivation to `qpu-attestation-test-vector.json`.

## Consequences

- To move to another chain, edit `deployments.json` only (`chainId` plus `external`).
- The deploy sets up no pools and no liquidity. Initializing the hooked dynamic-fee pool is part of the demo setup (M4/M5).
