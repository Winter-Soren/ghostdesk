# 007: adopt the project-log spec (v2) and its 14 added features

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** every lane; the plan lives in [`TASKS.md`](../../TASKS.md)

## Context

The team keeps a portable project log (outside the repo) that it uses to carry context between AI chat sessions. That log now describes 14 added features and sets several values that differ from what M0–M2 shipped. AGENTS.md and TASKS.md were written at a higher level and don't cover these features. The team chose to treat the log as the spec and to migrate the code to it.

## Decision

### 1. Values change to the log's (spec v2)

| Item | Shipped (M0–M2) | Spec v2 |
|---|---|---|
| Credit tiers | `PRIME ≥ 750`, `NEAR_PRIME ≥ 670`, `SUBPRIME ≥ 580`, `DEEP_SUBPRIME` | `AAA ≥ 800` ($3.00 line, 1.5% APR), `AA ≥ 720` ($1.50, 4.0%), `B ≥ 620` ($0.50, 8.0%), `C ≥ 500` ($0.10 secured, 18.0%), `D < 500` (revoked, guillotine) |
| Starting score | 600 | 620; a default costs −120 |
| Score factors | payment history, utilization, history length, strategy mix, recent inquiries | `0.35 P` profit, `0.30 U` utilization, `0.15 A` age, `0.10 M` MPS process adherence, `0.10 R` risk; a failed MPS adherence check caps the agent at `B` |
| Survival modes | `THRIVING / AUSTERITY / HIBERNATE / TERMINATED` | `APEX_PREDATOR` (> 120% of seed), `HOMEOSTASIS` (50–120%), `AUSTERITY` (15–50%: LLM off, x402 price up), `HIBERNATION` (< 15%). Termination becomes an agent status, not a survival mode |
| Stale attestation | older than 120 s → base rebate | older than 300 s → fallback fee of 3,000 pips (0.30%) |
| `beforeSwap` fee | one curve for every swap | directional: swaps that push the pool further into imbalance pay the full curve (500 → 10,000 pips); swaps that rebalance it pay 200 pips |
| Prime fee | only on the vault-relayed backrun | any swap whose `hookData` carries an `(agentId, mpsCommitmentHash)` that `ValidationRegistry` holds pays half |

New values: ROI gate `p_win · E[ΔΠ] > 1.5 · cost`; fitness `F = μ/(σ + 1e-4) − 0.5·DD`, guillotine when `F < −0.25`, `DD > 0.15·W₀` or score `< 500`; mutation `N(0, 0.05²)`; mitosis at ≥ 200% of seed with a 10% royalty; Ghost Gas credit fee $0.001–$0.01; proof-of-competence (PoCP) deadline 500 ms; IL insurance reserve takes 5% of surge fees and tops up LPs who withdraw while `S(ρ) < 0.5·ln 4`.

Each value lands in its single source of truth first: `packages/shared/src/constants.ts` for TS, `hook_fees` plus `entropy-test-vector.json` for the fee math (AGENTS.md §1). The mirrors follow.

### 2. Features adopted

Every one of the 14 features in the log is in scope. TASKS.md maps each one to a task:

directional skewed fees, `hookData` reasoning check, `afterSwap` closed-form backrun sizing, IL insurance reserve (`afterRemoveLiquidity`), ENSv2 permissioned-resolver firewall, Lüders proof-of-delivery refund, contagion blast radius, process-verified credit (MPS cap), A-AMM Prime-agent RFQ with v4 fallback, Ghost Gas (0-HBAR, 0-ETH workers), 500 ms PoCP, Hedera scheduled loan repayments, two-stage policy firewall (`HALLUCINATION_BLOCKED`), and System-1 → System-2 escalation.

The paths the log rejects stay rejected. napi-rs stays dropped (decision 003): the daemon loads the wasm build.

### 3. System-1 models (Laya, Jev): verified 2026-12-05

- **Laya** (Convai Innovations, Apache-2.0): [model card](https://huggingface.co/convaiinnovations/laya).
  - Runtime: Python only (`pip install laya`), or the `laya-serve` HTTP server (`POST /v1/systemone`), which uses the same request and response shape as Jev. It has an ONNX extra and no JS runtime.
  - Checkpoints: 421M English (ModernBERT-large) and 322M multilingual.
  - Speed: ≈ 33–40 ms on a T4 GPU, **193–464 ms on CPU**.
  - Calibration: the card says the shipped confidence is miscalibrated and must be refit on your own data, and that escalation should be gated on the router, "never on a confidence number".
  - An independent study ([arXiv 2609.33843](https://arxiv.org/abs/2609.33843)) found the typed-decisions checkpoint under-confident (ECE 0.214). One temperature refit, T = 0.469, brought it to 0.037.
- **Jev** (TypeSafe AI): closed, hosted, early access. Calling it needs an API key, which would be a fourth secret, so it is **out**.
- **Therefore:**
  - System-1 sits behind a port.
  - The default implementation is a deterministic rule model on the Rust MPS action bands. It costs $0, takes microseconds, and returns the same typed `{action, confidence, sizeBps}`.
  - Laya is an optional adapter. It runs as a `laya-serve` sidecar in its own folder (decision 002), with a temperature we fit on our own synthetic regimes.
  - Laya is enabled only if its measured CPU latency fits the RFQ window. It is first on the cut list.
  - Escalation to System-2 is decided by the rule model or the router's abstain signal, never by raw confidence alone.

### 4. Open questions, each owned by a task

- **LLM key (M3.1, settled in [decision 012](012-hedera-x402-surface-and-llm-key.md): x402-paid upstream from the CEO EVM wallet, System-1 fallback, no fourth secret).** The log's `/api/x402/llm` proxies a hard-capped OpenRouter key, which would be a fourth secret (AGENTS.md §3.1). The options:
  - pay a provider per call over x402 from the CEO wallet, which needs no key;
  - amend §3.1 for one capped LLM key;
  - serve `/llm` from System-1 only.
- **`afterSwap` backrun (M2.8).** Interlock 4 runs the backrun through the vault (`executeWithWots` → `executeEntropyBackrun`). The log's `afterSwap` closed form either feeds that path (it sizes the trade and emits the size) or replaces it. Decide after reading v4's return-delta rules.
