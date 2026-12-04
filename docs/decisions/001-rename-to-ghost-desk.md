# 001: Rename BLACKICE to ghost-desk and adopt the v2 blueprint

**Date:** 2026-12-05 · **Status:** accepted

## Context

The first playbook (commits `822a827`–`9a610e6`) named the project BLACKICE (`*.blackice.eth`) and used a different lane split, commit format and settlement assumptions. The team's v2 blueprint replaces it.

## Decision

- The product is **ghost-desk**, and ENS is `*.ghostdesk.eth`. The npm scope is `@ghostdesk/*`.
- dev3's lane becomes `dev3/hedera-metabolic` and owns `packages/hedera-economy` and `packages/metabolic-core`.
- Commits use `<type>(<scope>): <summary>`.
- Hedera payouts run on **mainnet** under a hard $20 budget ($6.50 external-spend breaker). Developers use testnet locally.
- `qpuSigner = keccak256(CEO_EVM_PRIVATE_KEY ‖ "GHOSTDESK_QPU_SIGNER")`. It replaces the earlier HKDF scheme, so `Deploy.s.sol` can derive it too.
- `Deploy.s.sol` writes one `packages/shared/deployments.json` instead of `deployments/<chainId>.json`.
- The WOTS+ cross-language fixture lives at `packages/shared/wots-test-vector.json`.

## Consequences

The BLACKICE-era AGENTS.md and TASKS.md are superseded in full. Nothing outside the docs had been written yet, so no code migration is needed.
