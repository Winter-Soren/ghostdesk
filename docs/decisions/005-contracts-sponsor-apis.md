# 005: contracts against ERC-8004 (Draft) and Uniswap v4 as verified

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** `packages/contracts` (M2.2, M2.4, M2.5)

## What was verified (AGENTS.md §3.9)

- **ERC-8004 Trustless Agents.** https://eips.ethereum.org/EIPS/eip-8004, read 2026-12-05. Status: Draft (created 2025-08-13). Three registries:
  - Identity is ERC-721 + URIStorage: `agentId` = tokenId, `agentURI` = tokenURI.
  - Reputation stores per-client feedback as `int128 value` + `uint8 valueDecimals` (0–18). The submitter must not be the agent's owner or operator.
  - Validation: the agent's owner calls `validationRequest(validator, agentId, requestURI, requestHash)`. Only that validator answers with `validationResponse(requestHash, response 0–100, …)`, and may answer more than once.
- **Uniswap v4.** v4-core `59d3ecf5` (2025-05-13), vendored through v4-periphery `c6e4754` and pinned in `foundry.lock`. From the pinned source:
  - `IHooks.beforeSwap` returns `(bytes4, BeforeSwapDelta, uint24 lpFeeOverride)`. The override applies only to a dynamic-fee pool (`fee == 0x800000`) when bit `0x400000` is set.
  - Hook permissions are the low 14 bits of the hook address, with `BEFORE_SWAP_FLAG = 1 << 7`.
  - `Hooks` skips every callback when the swapper is the hook itself (`msg.sender == address(self)`). A swap the hook makes pays the pool's stored LP fee, which the hook sets with `updateDynamicLPFee`.
  - `BaseHook` is no longer in v4-periphery: it moved to the separate uniswap-hooks repo, PR #510.

## Decision

- **`ERC8004Registries` is one contract with the three registries.** The repo's frozen layout names a single file. Combining them also drops ERC-8004's `initialize(identityRegistry)` wiring, because ownership checks become internal calls. The function names, argument order and events follow the spec, so an ERC-8004 indexer can read it.
- **Only the subset ghost-desk calls is implemented:**
  - identity: `register(agentURI)`, `setAgentURI`, plus our `retire` (burn on guillotine) and `getAllAgents()` for peer discovery;
  - reputation: `giveFeedback`, `revokeFeedback`, `readFeedback`, `getLastIndex`;
  - validation: `validationRequest`, `validationResponse`, `getValidationStatus`, `getAgentValidations`.
  
  Not implemented: the agent-wallet signature flow, key/value metadata, `appendResponse` and the on-chain summaries. ENS records already carry the wallet and metadata, and the credit bureau aggregates off-chain. Add any of them when a caller needs it.
- **Our mapping onto Validation:**
  - `requestHash` is the MPS `mpsCommitmentHash`, and the validator is the qpuSigner.
  - The daemon files the request, as the owner of every worker identity, and the qpuSigner answers with its toxicity score.
  - So decision 003's interlock ("the hash is recorded in the ValidationRegistry") is satisfied by the standard calls.
- **`EntropyRebateHook` implements `IHooks` directly.** The alternative was to pull in uniswap-hooks for `BaseHook`. Only `beforeSwap` is enabled; every other callback reverts, so a mis-mined address can't silently enable it. The hook's own backrun swaps skip `beforeSwap`, so before swapping it sets the pool's stored LP fee to the prime fee.

## Consequences

- If ERC-8004 changes before Final, only `ERC8004Registries.sol` and its test move.
- Deploy (M2.6) must mine the hook address so that the low 14 bits equal `BEFORE_SWAP_FLAG` exactly.
