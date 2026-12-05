# 008: triage of the four "deep-tech" upgrades

**Date:** 2026-12-05 · **Status:** accepted · **Applies to:** dev1, dev2; the plan lives in [`TASKS.md`](../../TASKS.md)

## Context

An outside review proposed four upgrades to make ghost-desk "deep tech": (1) replace the `qpuSigner` oracle with a zk proof of `crates/quantum-core`, (2) replace the Stage-2 policy firewall with an SMT solver and formally verify the contracts, (3) backtest the coherence gap on historical Uniswap crash data, (4) add NIST SP 800-90B health tests to the photon extractor and rotate post-quantum keys without end.

On Dec 5 the submission deadline (Dec 10) is five days away. All of M3 (every Hedera task), most of M4 and all of M5 are ⬜. Anything new competes with the critical path in `TASKS.md`.

## What the review gets wrong about this repo

- **Photon entropy is not "a basic Fano factor estimate".** `photon.rs` already credits min-entropy with the SP 800-90B §6.3.1 Most Common Value estimator (99% upper bound) and fails closed below 384 bits. Only the §4.4 continuous health tests are missing.
- **EZKL is ruled out by name.** AGENTS.md §2.3 says the MPS commitment is pure Rust, "no Python or EZKL". Changing that needs a decision record, not a task.
- **A zk proof of the math does not remove the oracle.** `ρ` is the Gibbs state of a Hamiltonian built from off-chain order-flow features. A proof shows `S(ρ)` was computed correctly from *some* input that the prover chose. The trust moves from "the signer computed honestly" to "the signer chose honest inputs". It goes away only when the inputs are on-chain data (pool state, storage proofs) that the verifier can check.
- **An UNSAT core is not a counterexample.** A counterexample is a model of a satisfiable query. A "3-sigma worst-case loss" needs a probability model, which an SMT solver does not have. The Stage-2 checks (`p_win·E[ΔΠ] > 1.5·cost`, MPS bound, leaf cap, ENS status) are linear tests on concrete numbers. Evaluating them is exact, so a solver at runtime adds latency and no guarantee.
- **"15–30% LVR saved" and "< 50 µs" are targets, not results.** The measured density path is 2.1 µs (README M1). No LVR number exists yet.

## Decision

| # | Proposal | Verdict | Where |
|---|---|---|---|
| 4a | SP 800-90B §4.4 Repetition Count + Adaptive Proportion tests in `photon.rs` | **Do in the event.** Half a day, pure Rust, own lane, fails closed like the rest of the extractor. Call it "passes SP 800-90B health tests", never "certified" (validation is a lab process). | M1.9 |
| 2b | Symbolic proofs of `QAgentMerkleVault` (Halmos): USDC conservation, a burned leaf never executes twice, guillotine leaves zero balance | **After M5, or if M5 lands early.** Reuses the Foundry tests; no new secret. Certora is not adopted (new toolchain and CVL to learn). | R1 |
| 3 | Historical replay benchmark (USDC depeg Mar 2023, v3 USDC/WETH and USDC/USDT): blocks of lead time of the coherence-gap alert over realized volatility | **Post-event research.** It is the upgrade that turns the idea into evidence. The result may be negative, and that is still publishable. LVR saved needs a model of how arbitrageurs respond to the fee (LVR with fees) and comes second. | R2 |
| 4b | Key rotation: a reserved WOTS+ leaf signs the next tree's root (XMSS^MT-style, from the WOTS+ already shipped) | **Post-event.** Changes `wots-test-vector.json`, the vault and decision 004's leaf derivation (adds a tree index). Falcon and ML-DSA are not adopted: EVM verification costs far more than WOTS+ (≈ 82k gas here). | R3 |
| 1 | zk attestation of the risk math | **Post-event, after R2, and only with on-chain inputs.** Candidate path: SP1 or RISC Zero guest → Groth16 → their verifier on Base Sepolia, proving the wad-integer fee path. A hosted prover adds a fourth secret (AGENTS.md §3.1), so prove locally or not at all. | R4 |
| 2a | SMT solver in the runtime firewall | **Rejected.** The firewall stays deterministic code with tests (M3.7). | — |

## Consequences

- The demo story does not change. The qpuSigner stays a trusted, labelled signer, and the README says so (AGENTS.md §8, "report honestly").
- R-tasks sit outside the M-plan and don't block M5. R2 comes first, because without evidence that the signal works, R4 would prove a number that predicts nothing.
