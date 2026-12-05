# 011: hook audit fixes, salted validation requests, owner-filtered discovery

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** dev2 (`EntropyRebateHook`), dev4 (`ceo-daemon`) · **Amends:** [decision 009](009-v4-hook-v2-design.md) §2 and §4, [decision 005](005-contracts-sponsor-apis.md) (validation mapping)

A workspace audit after M2.13 found five issues. Each one below gives a concrete case and the fix.

## Contract fixes (M2.14–M2.16, redeployed in M2.18)

1. **The backrun rebate could be dodged (M2.14).**
   - *Case:* `executeEntropyBackrun` priced from the attestation inside the agent's own `data`. During a crash (S = 0), an agent that passed a broken signature paid LPs 80% instead of 95%, and its legs paid a 250-pip fee instead of 5,000.
   - *Fix:* the backrun posts a newer valid attestation if it carries one. Then it prices from `currentEntropyWad()`, the same source `beforeSwap` uses.
   - The rule "stale or invalid means base rebate" still holds, but it now applies to what the hook has stored, not to what the caller picks.
2. **Static-fee pools paid the reserve twice (M2.15).**
   - *Case:* anyone can initialize a static-fee pool with this hook. On such a pool the LP-fee override is ignored, so LPs kept the full fee and `afterSwap` still took the reserve cut from the swapper.
   - *Fix:* `beforeSwap` hands a zero reserve to `afterSwap` on non-dynamic pools.
3. **Flash liquidity could drain the IL reserve (M2.16).**
   - *Case:* the top-up is pro-rata over `removed / (pool + removed)`. Adding 1000× the pool and removing it in one unlock took about 99.9% of the reserve, at no cost, during exactly the crash the reserve exists for.
   - *Fix:* `beforeAddLiquidity` (new flag, `1 << 11`) stamps each v4 position key (`owner, tickLower, tickUpper, salt`) with `latestAttestedAt`, and `afterRemoveLiquidity` pays only positions stamped before the current attestation. Adding to an old position re-stamps it, so an honest LP cannot flash-inflate its own share either.
   - Rejected: a per-block payout cap. It slows the drain but does not stop it.

The v2.1 permissions are `beforeSwap`, `afterSwap`, `afterSwapReturnDelta`, `beforeAddLiquidity`, `afterRemoveLiquidity` and `afterRemoveLiquidityReturnDelta`. That is a new address, so M2.18 re-mines and redeploys.

## Daemon rules (no contract change)

4. **Validation `requestHash` is salted, not the raw MPS hash.**
   - *Case:* the registry keys a validation by `requestHash` alone, and each hash can be filed once. The raw `mpsCommitmentHash` is public (in `EntropyAttested` and in calldata). Anyone who owns an agent can therefore file it first under their own agent, and the real agent's request then reverts. The hook already ignores the squatter (it requires `validatedAgent == agentId` and the qpuSigner as validator), so the only harm is a lost prime fee.
   - *Rule:* the daemon files `requestHash = keccak256(abi.encode(uint256 agentId, bytes32 mpsCommitmentHash, bytes32 salt))`, with a fresh random `salt`. The salt and the MPS hash go in `requestURI` so anyone can check the commitment afterwards. A swap's `hookData` is `abi.encode(agentId, requestHash)`.
   - *Why it works:* nobody can predict the hash before the request lands, and Base Sepolia's sequencer has no public mempool to front-run from.
   - The qpuSigner answers only requests whose `agentId` the CEO owns.
   - Rejected: keying the registry by `(agentId, requestHash)`. That changes three ERC-8004 signatures for a griefing-only issue.
5. **Peers come from the CEO's own agents, not from `getAllAgents()` alone.**
   - *Case:* `register` is open to anyone. A flood of junk agents grows `getAllAgents()` until the read exceeds RPC gas caps, and before that point the daemon would treat strangers as peers.
   - *Rule:* the daemon builds its fleet from `Registered` events with `owner == ceo`, from the deploy block in `deployments.json`, and checks each agent with `ownerOf`. `getAllAgents()` stays for outside explorers. AGENTS.md §3.5's "discovered through `getAllAgents()`" means through the registry, filtered this way.
