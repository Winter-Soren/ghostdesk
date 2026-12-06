# ghost-desk (\*.ghostdesk.eth)
**The prime brokerage for autonomous AI agents: it funds them, scores their credit, prices their risk, and fires them the moment they fail.**

[![Rust Core](https://img.shields.io/badge/Core-Rust%20%E2%86%92%20WASM-DEA584?style=for-the-badge)](#architecture)
[![Uniswap v4](https://img.shields.io/badge/DeFi-Uniswap%20v4%20Hook-FF007A?style=for-the-badge)](#architecture)
[![ENSv2](https://img.shields.io/badge/Identity-ENSv2%20%2B%20ERC--8004-5298FF?style=for-the-badge)](#architecture)
[![Hedera x402](https://img.shields.io/badge/Payments-Hedera%20x402%20%2B%20HCS-222222?style=for-the-badge)](#architecture)
[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](LICENSE)
[![White paper](https://img.shields.io/badge/Read-White%20Paper-111111?style=for-the-badge)](WHITEPAPER.md)

> 📄 **[Read the white paper →](WHITEPAPER.md)**: architecture, threat model, 29 theorems, lemmas, propositions and corollaries with full proofs, and the test that checks each one.

---

## Table of contents

1. [Overview](#overview)
2. [Screenshots](#screenshots)
3. [Guarantees](#guarantees)
   1. [Photon Genesis keys are statistically indistinguishable from uniform](#1-photon-genesis-keys-are-statistically-indistinguishable-from-uniform)
   2. [A cloned worker freezes its vault, and nobody but the owner can drain it](#2-a-cloned-worker-freezes-its-vault-and-nobody-but-the-owner-can-drain-it)
   3. [Signatures are post-quantum](#3-signatures-are-post-quantum)
   4. [Entropy sees herding that prices cannot](#4-entropy-sees-herding-that-prices-cannot)
   5. [Resold or repeated signals are refunded automatically](#5-resold-or-repeated-signals-are-refunded-automatically-the-lüders-sla)
   6. [Hook pricing is bounded, monotone and fail-closed](#6-hook-pricing-is-bounded-monotone-and-fail-closed)
   7. [The optimal backrun has a closed form, and its split is loss-free](#7-the-optimal-backrun-has-a-closed-form-and-its-split-is-loss-free)
   8. [Credit is bounded, monotone and cannot be gamed past tier B](#8-credit-is-bounded-monotone-and-cannot-be-gamed-past-tier-b)
   9. [Real-money spend is capped, and every cross-chain payout happens exactly once](#9-real-money-spend-is-capped-and-every-cross-chain-payout-happens-exactly-once)
4. [Architecture](#architecture)
   1. [Known limits](#known-limits)
5. [Live Deployments](#live-deployments)
6. [Quickstart](#quickstart)
7. [License](#license)
8. [White paper](WHITEPAPER.md)

---

## Overview

AI agents can reason, call tools and sign transactions. What stops anyone from giving them real capital is **trust**, not intelligence:

- a stolen or cloned key drains a wallet in one transaction;
- agents trained on the same signals herd into the same trade and crash the pool before spot prices react;
- a losing agent keeps paying for inference until a human notices.

**ghost-desk** is an autonomous firm in which a CEO agent **hires, pays, scores, lends to and fires** a fleet of worker agents, with no human in the loop and only three bootstrap secrets. It is infrastructure, not a trading strategy. The firm is a live, adversarial crash test of six rails that any agent could use:

| Rail | What it does | Where it lives |
|---|---|---|
| **Custody** | Post-quantum, burn-after-signing vaults. Each worker's EVM authority is 64 one-time WOTS+ leaves, each bound to a spend cap, one target and an expiry. A cloned worker freezes its own vault on its first divergent signature. | *QAgentMerkleVault.sol*, *WotsVerifier.sol*, *crates/quantum-core/src/wots.rs* |
| **Genesis** | Worker keys come from 2 seconds of camera shot noise, certified by NIST SP 800-90B health tests and compressed by a Toeplitz extractor. Low entropy fails closed. | *crates/quantum-core/src/photon.rs*, the Photon Genesis modal |
| **Risk** | Order flow across four books is a 4×4 density matrix ρ. Its von Neumann entropy S(ρ) drops when agents synchronize, *before* the price marginals move. A 2-site MPS turns it into a committed toxicity score. | *crates/quantum-core/src/density.rs*, *mps.rs* |
| **Market structure** | A Uniswap v4 hook charges toxic flow 0.05% → 1.00% as S(ρ) collapses, donates 80% → 95% of every backrun's profit to LPs, and keeps an impermanent-loss reserve. | *EntropyRebateHook.sol*, *backrun.rs* |
| **Credit & metabolism** | A 300–850 agent credit bureau with revolving lines, sibling loans repaid by Hedera scheduled transactions, contagion accounting, ROI-gated pay-per-call compute over x402, survival modes, mitosis and a hard budget breaker. | *packages/metabolic-core*, *packages/hedera-economy* |
| **Identity & lifecycle** | Every worker is an ERC-8004 identity mirrored in an ENSv2 subname. The guillotine burns its leaves, sweeps its funds, revokes its name and respawns a mutated successor. A cross-chain desk pays Base Sepolia wins in Hedera USDC, exactly once. | *packages/ens-fleet*, *apps/ceo-daemon* |

```mermaid
flowchart LR
    G["Photon Genesis<br/>camera noise → seed"] --> H["Hire<br/>ERC-8004 + ENS + vault + Hedera wallet"]
    H --> P["Pay per call<br/>x402 heartbeat, risk, LLM"]
    P --> T["Trade<br/>AI proposal → policy firewall → WOTS+ leaf → v4 hook"]
    T --> S["Score<br/>300–850 credit, fitness, survival mode"]
    S --> L["Lend<br/>sibling loans, scheduled repayment, contagion"]
    S -->|"tier D, drawdown > 15%, or clone"| F["Fire<br/>burn leaves, sweep, revoke ENS"]
    F -->|"mutated genome"| H
    L --> P
```

---

## Screenshots

The Watch Command captures come from the local WASM sandbox. Balances and ledger entries are simulated. [Run the console locally](#3-run-the-watch-command-console).

### Watch Command

Four workers on duty, with the selected worker's x402 payments, backrun activity and policy checks.

![Watch Command with four workers, a payment graph, and the backrun worker's policy dossier](docs/screenshots/watch-command.jpg)

### Whale shock and clone freeze

The whale shock drives the threat meter to Pre-crash. A separate simulated clone replay freezes a vault, opens a case and brings a successor into the fleet.

![Pre-crash threat meter, suspended worker, successor, credit write-offs and the clone freeze case](docs/screenshots/incident-response.jpg)

### Photon Genesis

The lab sample shows the frame histogram, entropy measurements and derived WOTS+ vault root before the firm starts.

![Photon Genesis dialog with the lab histogram, Fano factor, min-entropy, and WOTS+ vault root](docs/screenshots/photon-genesis.jpg)

### Landing page

The isometric animation follows the firm's workers through a round of payments and decisions.

![Ghost Desk landing page with the CEO and worker vaults on an isometric board](docs/screenshots/landing.jpg)

---

## Guarantees

Each guarantee below is a theorem with a short proof, followed by the tests that fail if the code disagrees with it. Formulas sit on their own numbered lines, and the text refers to them by number. Full statements, lemmas and proofs are in the [white paper](WHITEPAPER.md#appendix-c-theorem-index).

### 1. Photon Genesis keys are statistically indistinguishable from uniform

**Statement.** The camera samples are folded into one 2048-bit block *X*. Let *k* be its min-entropy, given any side information *E* an adversary holds, even quantum side information. The extractor multiplies *X* by a 256 × 2048 Toeplitz matrix *T_S* to get the 256-bit seed *K*. The distance between *K* and a uniform key is bounded by Equation (1), and the code refuses any block with *k* below 384 bits, which gives Equation (2).

```math
\tfrac12\,\big\lVert \rho_{KSE} - \tfrac{\mathbb{I}}{2^{256}}\otimes\rho_{SE} \big\rVert_1 \;\le\; \tfrac12\sqrt{2^{\,256-k}} \qquad\qquad (1)
```

```math
k \ge 384 \;\Longrightarrow\; \text{distance} \le 2^{-65} \qquad\qquad (2)
```

**Proof.** First, Toeplitz hashing is 2-universal: for any nonzero difference *d*, Equation (3) holds. To see it, take the last position *j* where *d* is 1. Each output row then contains one "pivot" diagonal of the matrix that no lower row uses, so the pivots map one-to-one onto the output, and the output is zero with probability 2⁻ᵐ.

```math
\Pr_s\big[T_s\,d = 0\big] = 2^{-m} \qquad (d \neq 0) \qquad\qquad (3)
```

The quantum leftover hash lemma (Tomamichel et al., 2011) turns 2-universality into Equation (1). The code credits only the NIST Most-Common-Value estimate *h* per sample. XOR-folding independent samples never lowers min-entropy, because of Equation (4), so the block has at least 256·*h* bits. Extraction stops unless that reaches 384, which gives Equation (2). ∎

```math
\Pr[X \oplus Y = z] \;\le\; \max_x \Pr[X = x] \qquad\qquad (4)
```

*Checked by:* *toeplitz_is_linear_over_gf2*, *fails_closed_on_low_entropy_frames*, *health_tests_reject_a_stuck_pixel_run_and_a_biased_window*.

### 2. A cloned worker freezes its vault, and nobody but the owner can drain it

**Statement.** (a) Suppose leaf *j* was used to sign intent *m*₁. A later valid signature on the same leaf for a different intent *m*₂ freezes the vault and moves zero tokens. Re-sending *m*₁ simply reverts, and a frozen vault never executes again. (b) Whatever transactions parties without the owner key send, the vault's USDC balance never decreases, and the per-agent books always add up to it, as in Equation (5).

```math
\sum_i \mathit{agentUsdcBalance}[i] \;=\; \mathit{usdc.balanceOf}(\mathit{vault}) \qquad\qquad (5)
```

**Proof.** (a) When a leaf is already burned, the vault compares the stored intent with the new one. If they match, it reverts. If they differ, it sets *frozen*, emits *CloneReplayDetected* and returns before any approval or transfer, so the freeze is kept. Every call checks *frozen* first, and no function ever clears it.

(b) Only two functions move USDC out: *guillotine*, which only the owner can call, and *executeWithWots*. The latter approves only the target committed in the leaf, then measures its own balance before and after the call. It reverts unless Equation (6) holds, so its balance can only grow. Every function changes the books and the token balance by the same amount, which keeps Equation (5) true. ∎

```math
\mathit{after} - \mathit{before} \;\ge\; \mathit{minProfit} \;\ge\; 0 \qquad\qquad (6)
```

*Checked by:* *test_CloneReplay_FreezesVault*, *invariant_UsdcIsConserved*, *invariant_AgentBalancesSumToVaultUsdc*, *invariant_LeafBurnsAndFreezesAreFinal*.

### 3. Signatures are post-quantum

**Statement.** WOTS+ with Winternitz parameter 16 and 67 keccak chains is one-time unforgeable. Forging a signature takes at least the number of quantum queries in Equation (7), and Shor's algorithm gives no speedup.

```math
\text{quantum queries to forge} \;=\; \Omega\big(2^{128}\big) \qquad\qquad (7)
```

**Proof.** A message is signed as 64 base-16 digits *b*ᵢ plus the checksum in Equation (8). Take any other message. If none of its digits is lower than the signed message's, at least one is higher, so its checksum is lower. Either way, some digit drops. A forger must therefore run a hash chain backwards at a point it has never seen, or find a second preimage of a leaf or Merkle node that the honest CEO generated. Both are generic searches over 256-bit outputs, which Grover's lower bound puts at Equation (7). Every hash call is tweaked by agent, leaf, chain and step, which rules out attacking many targets at once. ∎

```math
C(m) \;=\; \sum_{i=1}^{64}\big(15 - b_i(m)\big) \;\le\; 960 \;<\; 16^3 \qquad\qquad (8)
```

*Checked by:* *wots_sign_verify_roundtrip*, *checksum_digits_cover_extremes*, *test_WotsVerify_MatchesRustVector*, *testFuzz_Verify_RejectsAnyFlippedSignatureBit*.

### 4. Entropy sees herding that prices cannot

**Statement.** The market state is the density matrix of Equation (9), built from the market Hamiltonian *H* and a liquidity temperature *b*. Its diagonal Δ(ρ) is all a price-only observer can see. Equation (10) splits the von Neumann entropy into the Shannon entropy of the diagonal minus a coherence gap *D*. The gap is never negative, and it is zero only when ρ has no off-diagonal terms. So whenever flow is synchronized, S(ρ) is strictly below the Shannon entropy, even if every price marginal is unchanged.

```math
\rho \;=\; \frac{e^{H/b}}{\mathrm{Tr} e^{H/b}} \qquad\qquad (9)
```

```math
S(\rho) \;=\; H_{\mathrm{Sh}}\big(\Delta(\rho)\big) \;-\; D\big(\rho\,\Vert\,\Delta(\rho)\big), \qquad D \ge 0 \qquad\qquad (10)
```

As an example, the fully mixed state and a pure "herd" state have identical diagonals but opposite entropies, as Equation (11) shows.

```math
\Delta\!\left(\tfrac{\mathbb{I}}{4}\right) = \Delta\!\left(\tfrac14\mathbf{1}\mathbf{1}^{\top}\right), \qquad S\!\left(\tfrac{\mathbb{I}}{4}\right) = \ln 4, \qquad S\!\left(\tfrac14\mathbf{1}\mathbf{1}^{\top}\right) = 0 \qquad\qquad (11)
```

**Proof.** The logarithm of a diagonal matrix is diagonal, so the cross term in the relative entropy equals minus the Shannon entropy of the diagonal. That gives the identity in Equation (10). For the sign of *D* (Klein's inequality), write both matrices in their eigenbases, with eigenvalues *r*ᵢ and *s*ⱼ, and let *P*ᵢⱼ be the squared overlaps between the bases, a doubly stochastic matrix. Using ln *x* ≤ *x* − 1 gives Equation (12).

```math
D \;=\; \sum_{i,j} P_{ij}\, r_i \ln\frac{r_i}{s_j} \;\ge\; \sum_{i,j} P_{ij}\,(r_i - s_j) \;=\; 0 \qquad\qquad (12)
```

Equality forces *r*ᵢ = *s*ⱼ wherever the bases overlap. Then every eigenvector of the diagonal is also an eigenvector of ρ with the same eigenvalue, so ρ equals its diagonal. ∎

*Checked by:* *klein_inequality_strict_when_coherent*, *entropy_bounded_zero_to_ln4*, *uncorrelated_balanced_flow_is_calm_and_herding_raises_the_alert*.

### 5. Resold or repeated signals are refunded automatically (the Lüders SLA)

**Statement.** A paid query measures the market with a projector *P*, which updates the state by the Lüders rule in Equation (13). Asking the same question twice changes nothing, as Equation (14) says, so a repeated or resold answer carries zero new entropy. The x402 gateway refunds any query whose entropy change is below 10⁻⁹ and takes 25 credit points from the seller.

```math
\mathcal{L}_P(\rho) \;=\; \frac{P\rho P}{\mathrm{Tr}(P\rho P)} \qquad\qquad (13)
```

```math
\mathcal{L}_P\big(\mathcal{L}_P(\rho)\big) \;=\; \mathcal{L}_P(\rho) \qquad\qquad (14)
```

**Proof.** A projector satisfies *P*² = *P*. Applying Equation (13) to the already-updated state therefore returns the same matrix, and its trace is already 1, which gives Equation (14). ∎ Order still matters, though: for two projectors that do not commute, measuring in one order gives a different state from the other. That is how the model captures reflexive, path-dependent flow.

*Checked by:* *luders_repeat_measurement_is_idempotent*, *repeated_query_is_a_stale_sla_violation*.

### 6. Hook pricing is bounded, monotone and fail-closed

**Statement.** The hook reads the attested entropy *w* as a fixed-point integer (wad, 10¹⁸ = 1), with Λ the wad value of ln 4. It computes a collapse ratio *c* by Equation (15), then the swap fee *f* in pips and the LP rebate *r* in basis points by Equation (16). Both stay inside the ranges of Equation (17), never fall as entropy falls, and hit their endpoints exactly. A stale (older than 300 s), forged or missing attestation can only produce the base rebate or a fixed 3000-pip fallback fee. A backrun prices from the hook's own latest state, never from a value the caller chose.

```math
c \;=\; 10^{18} - \Big\lfloor \frac{\min(w,\Lambda)\cdot 10^{18}}{\Lambda} \Big\rfloor, \qquad \Lambda = \lfloor \ln 4 \cdot 10^{18} \rfloor \qquad\qquad (15)
```

```math
f \;=\; 500 + \Big\lfloor \frac{9500\,c}{10^{18}} \Big\rfloor, \qquad r \;=\; 8000 + \Big\lfloor \frac{1500\,c}{10^{18}} \Big\rfloor \qquad\qquad (16)
```

```math
500 \le f \le 10\,000 \ \text{pips}, \qquad 8000 \le r \le 9500 \ \text{bps} \qquad\qquad (17)
```

**Proof.** Clamping *w* at Λ keeps *c* between 0 and 10¹⁸ in Equation (15), and the floors in Equation (16) keep each term within its span, which gives Equation (17). As *w* grows, the floored term in Equation (15) can only grow, so *c* can only shrink, and *f* and *r* shrink with it. Freshness and signature checks send every other case to the fixed constants. ∎

*Checked by:* *testFuzz_HookFees_MonotoneAndBounded*, *test_HookFees_MatchRustVector* (Rust and Solidity agree bit for bit), *test_Backrun_CannotDodgeThePostedCrashRebate*, *test_Attestation_StaleForgedOrFutureGetsBaseRebate*.

### 7. The optimal backrun has a closed form, and its split is loss-free

**Statement.** A pool holds reserves *x* and *y*, so its price is *p* = *y*/*x*, below an outside price *P*, and gas costs *G*. The most profitable backrun buys Δ*x*\* and pays Δ*y*\* for a profit Π\*, given by Equation (18). Inside one Uniswap v4 tick range with liquidity *L*, the same quantities take the form of Equation (19), where *d* is the gap between the square roots of the two prices. For a realized profit π of at least one unit, LPs and the agent split it as in Equation (20). If π is zero or negative, the whole transaction reverts, including the leaf burn.

```math
\Delta x^* = x - \sqrt{xy/P}, \qquad \Delta y^* = \sqrt{xyP} - y, \qquad \Pi^* = \big(\sqrt{xP} - \sqrt{y}\big)^2 - G \qquad\qquad (18)
```

```math
\Delta y^* = L\,d, \qquad \Delta x^* = \frac{L\,d}{\sqrt{p}\,\sqrt{P}}, \qquad \Pi_{\text{gross}} = \frac{L\,d^2}{\sqrt{p}}, \qquad d = \big|\sqrt{P} - \sqrt{p}\big| \qquad\qquad (19)
```

```math
\text{LPs} = \Big\lfloor \frac{\pi\, r}{10^4} \Big\rfloor \ge \lfloor 0.8\,\pi \rfloor, \qquad \text{agent} = \pi - \Big\lfloor \frac{\pi\, r}{10^4} \Big\rfloor \ge \lceil 0.05\,\pi \rceil \ge 1 \qquad\qquad (20)
```

**Proof.** Buying Δ*x* yields the profit function in Equation (21). Its second derivative, Equation (22), is negative on the whole range, so the profit has exactly one peak, where the derivative is zero.

```math
\Pi(\Delta x) \;=\; P\,\Delta x - \Big(\frac{xy}{x - \Delta x} - y\Big) - G \qquad\qquad (21)
```

```math
\Pi''(\Delta x) \;=\; -\frac{2xy}{(x - \Delta x)^3} \;<\; 0 \qquad\qquad (22)
```

Setting the derivative to zero gives (*x* − Δ*x*)² = *xy*/*P*, and substituting back gives Equation (18). Writing the virtual reserves as *x* = *L*/√*p* and *y* = *L*√*p* turns Equation (18) into Equation (19). The split in Equation (20) follows from the rebate range in Equation (17). The revert comes from the hook's *NoBackrunProfit* check and the vault's *InsufficientReturn* check, and the EVM undoes the whole transaction. ∎

*Checked by:* *integer_plan_agrees_with_the_spec_reserve_formula*, *mul_div_matches_exact_256_bit_arithmetic*, *test_BackrunPlan_MatchesRustVector*, *test_Integration_UnmetMinProfitRevertsAndKeepsLeaf*.

### 8. Credit is bounded, monotone and cannot be gamed past tier B

**Statement.** The score combines five factors between 0 and 1 (profit *P*, utilization *U*, age *A*, MPS adherence *M* and risk *R*) by Equation (23). It always lies between 300 and 850, and it never falls when any factor rises. An agent that broke its committed MPS risk band is capped by Equation (24), which is tier B, however profitable it is. A default costs 120 points. When a borrower defaults, its lender loses points and tightens its spreads in proportion to its exposure share σ, as in Equation (25).

```math
\text{score} \;=\; \mathrm{clamp}\!\Big(\mathrm{round}\big(300 + 550\,(0.35P + 0.30U + 0.15A + 0.10M + 0.10R)\big),\ 300,\ 850\Big) \qquad\qquad (23)
```

```math
\text{score}_{\text{MPS violation}} \;\le\; 720 - 1 \;=\; 719 \qquad\qquad (24)
```

```math
\sigma = \min\!\Big(1, \frac{\text{owed}}{\text{line}}\Big), \qquad \text{score dip} = \mathrm{round}(60\,\sigma)\ \text{points}, \qquad \text{spread tightening} = \mathrm{round}(500\,\sigma)\ \text{bps} \qquad\qquad (25)
```

**Proof.** The weights in Equation (23) are non-negative and sum to 1, so the weighted sum lies between 0 and 1 and the score between 300 and 850. Every step (weighting, rounding, clamping) preserves order, so the score is monotone. The cap in Equation (24) sits one point below the minimum of tier AA. Equation (25) is linear in σ, and σ is at most 1. ∎

*Checked by:* the *credit.test.ts* suite (bounds, every tier edge, the B cap) and the *lending.test.ts* suite (contagion caps).

### 9. Real-money spend is capped, and every cross-chain payout happens exactly once

**Statement.** (a) The daemon switches to Eco/Demo mode exactly when external gas plus LLM spend reaches \$6.50, as in Equation (26), and at most 6 workers are live at once. (b) Each payout is at most \$0.05 and needs a burned leaf, so Equation (27) bounds what the CEO pays one worker over its lifetime. (c) Through crashes and duplicate event delivery, each rebate event on Base Sepolia produces at most one Hedera transfer, and eventually exactly one.

```math
\mathrm{round}\big(10^6\, g_{\text{gas}}\big) + \mathrm{round}\big(10^6\, g_{\text{llm}}\big) \;\ge\; 6\,500\,000 \;\Longrightarrow\; \text{Eco/Demo mode} \qquad\qquad (26)
```

```math
\text{payouts per worker} \;\le\; 64 \times \$0.05 \;=\; \$3.20 \qquad\qquad (27)
```

**Proof.** (a) The breaker compares whole micro-dollars, as in Equation (26), so floating-point drift cannot miss the \$6.50 line, and spawning stops at 6 live workers. (b) Each payout needs a rebate event, each rebate needs a successful vault execution, and each execution burns one of the worker's 64 leaves, which gives Equation (27). (c) The Hedera transaction id is saved, keyed by the event's transaction hash and log index, *before* it is submitted. A retry resubmits the same id, which Hedera rejects as a duplicate, and an id is replaced only after it expired without reaching consensus. The block cursor advances only once its whole range is handled, so a replay after a crash changes nothing. ∎

*Checked by:* the *mitosis.test.ts* suite (the breaker trips at exactly \$6.50), *transfer-once.test.ts* and *payouts.test.ts*.

---

## Architecture

| Module | Stack | Responsibility |
| :--- | :--- | :--- |
| *packages/shared* | TypeScript + Zod | Frozen cross-module types, the *IQuantumCore* interface, the generated *deployments.json* loader |
| *crates/quantum-core* | Rust → wasm-pack | nalgebra density matrix and S(ρ), Lüders collapse, MPS (χ = 4) risk pass, Toeplitz extractor, WOTS+ Merkle tree |
| *packages/quantum-core* | TypeScript + wasm (viem) | *loadQuantumCore()*, the real *IQuantumCore* in browser and Node; the EIP-712 *qpuSigner* for entropy attestations |
| *packages/contracts* | Solidity 0.8.26 (Foundry) | *EntropyRebateHook.sol*, *QAgentMerkleVault.sol*, *WotsVerifier.sol*, *ERC8004Registries.sol* |
| *packages/hedera-economy* | TypeScript (@x402/hedera) | Dynamic Hedera account factory, mounted x402 metering gateway router, HCS ledger |
| *packages/metabolic-core* | TypeScript | Self-funded heartbeat, ROI gate, 300–850 credit bureau, revolving credit lines, mitosis, hard budget circuit breaker |
| *packages/ens-fleet* | TypeScript (viem) | Dynamic \*.ghostdesk.eth ENSv2 subname lifecycle (ENSIP-25/26/28/31) and revocation |
| *apps/ceo-daemon* | TypeScript + SQLite | Parametric *WorkerRuntime*, AES-256-GCM state store, cross-chain clearing desk, x402 server |
| *apps/web* | Next.js 15 + Blueprint, Cytoscape.js, ECharts | Watch Command console: agent roster, link analysis, credit dossier, case files, timeline, behaviour matrix, HCS ledger with explorer links; 2-second Photon Genesis modal and red-team chaos controls |

### Known limits

Found in our own red-team pass and not fixed during the event. The [white paper](WHITEPAPER.md#16-limitations-and-future-work) lists them with the theorems each one affects.

- **Post-quantum custody stops at the CEO key.** WOTS+ authorizes every worker execution, but the vault's owner is the CEO's secp256k1 key: the guillotine sweeps to it, and it can transfer ownership. The sealed *state.db* (and the photon master seed in it) and the qpuSigner both derive from that key too. An attacker who breaks secp256k1 controls the funds without touching WOTS+.
- **The control API is open.** Anyone who can reach the daemon can spawn agents (up to the fleet cap) and press the chaos buttons, including *clone-attack*, which freezes a live agent. Fine on testnet; not for real money.
- **x402 calls trust the *agentId* in the request body.** It is not checked against the paying account, so anyone can buy a proof-of-competence challenge for any agent and unlock its Prime tier.
- **System-2 reports its own confidence.** The ROI gate uses the model's *confidence* as the win probability; only the MPS bound and the leaf's spend cap limit what a misbehaving model can approve.

---

## Live Deployments

> *Synced from packages/shared/deployments.json (written by Deploy.s.sol). Base Sepolia contracts (hook v2.1, decision 011) deployed Dec 5 2026 from block 67,727,600; the v2 set (hook 0xF3D207F3b03273b9DC02508DE2eFF5fFb30F01c5) and v1 set (hook 0xeEa5aFeFf70C8775d19394126dFBB14B3e250080) are superseded; qpuSigner 0x508A14a4b124De71986bA5C20bCE9d9b81026654. The backrun route was opened Dec 6 2026 by Pools.s.sol: a dynamic-fee pool on the hook (entry, 4 USDC) and a hookless 0.05% pool (exit, 6 USDC), both pairing USDC with the mock route token below; their pool keys are deployments.json evm.pools. Testnet only.*

| Component | Network | Address / ID | Explorer |
| :--- | :--- | :--- | :--- |
| *EntropyRebateHook* | Base Sepolia | *0xcA2F45f103d12CCF69F59a35A5D620936dc989c5* | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0xcA2F45f103d12CCF69F59a35A5D620936dc989c5) |
| *QAgentMerkleVault* | Base Sepolia | *0x96228dde8681DC31928C259DCF407EdE6ade3631* | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0x96228dde8681DC31928C259DCF407EdE6ade3631) |
| Backrun route token (*GDRT*, mock, 6 decimals) | Base Sepolia | *0x4A957065C62C003B7FA613883cEDd35cFE08f3e2* | [Blockscout](https://base-sepolia.blockscout.com/address/0x4A957065C62C003B7FA613883cEDd35cFE08f3e2) |
| *ERC8004Registries* | Base Sepolia | *0x7791320d73cAf569c440AAf39F3C60d00F5BB0F5* | [Blockscout (verified)](https://base-sepolia.blockscout.com/address/0x7791320d73cAf569c440AAf39F3C60d00F5BB0F5) |
| Parent Namespace | Ethereum Sepolia (ENSv2) | *ghostdesk.eth* → CEO, expires 2027-12-05 | [ENS app](https://sepolia.app.ens.domains/ghostdesk.eth) |
| Fleet *UserRegistry* (subnames) | Ethereum Sepolia (ENSv2) | *0xc22f0B524C3600f8773A7eb0a485b7Fe6455B9CB* | [Etherscan](https://sepolia.etherscan.io/address/0xc22f0B524C3600f8773A7eb0a485b7Fe6455B9CB) |
| Fleet *PermissionedResolver* (agent records) | Ethereum Sepolia (ENSv2) | *0x64f29dff3E684405eE0322362A827650E29C7d0b* | [Etherscan](https://sepolia.etherscan.io/address/0x64f29dff3E684405eE0322362A827650E29C7d0b) |
| HCS Ledger Topic | Hedera Mainnet | created by the first mainnet *smoke:hedera* run (M3.18) | — |
| HCS Ledger Topic (rehearsal) | Hedera Testnet (reset quarterly, not demo evidence) | *0.0.11748657* | [HashScan](https://hashscan.io/testnet/topic/0.0.11748657) |

---

## Quickstart

Tested end to end on a fresh clone of *main* (macOS, 2026-12-05). Only 3 bootstrap secrets are required (plus an optional *LLM_KEY_\** for a keyed System-2 provider); worker wallets, subnames and vaults are minted at runtime.

### 1. Install the tools

| Tool | Version | Needed for |
|---|---|---|
| Node.js | 22 or newer | everything |
| pnpm | 11.1.2 (*corepack enable* picks it from *package.json*) | everything |
| Rust + *wasm-pack* | stable, 0.13 | only *crates/* work and *pnpm build:wasm* |
| Foundry (*forge*) | 1.3 | only *packages/contracts* work |

The quantum-core wasm build is committed, so the web app and every TypeScript package run without Rust.

### 2. Clone and check it works (no *.env* needed)

The repo is private: ask the owner for collaborator access first.

```bash
git clone https://github.com/Winter-Soren/ghostdesk.git
cd ghostdesk
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test     # 177 tests: shared 37, metabolic 49, quantum 21, hedera 59, web 11
pnpm verify:hygiene             # prints nothing when clean: no private keys or hardcoded addresses staged
```

### 3. Run the Watch Command console

```bash
pnpm --filter web dev           # http://localhost:3000
```

When *ceo-daemon* answers on *NEXT_PUBLIC_CEO_WS_URL* (default *ws://localhost:4000/ws*), the console goes live (the header says *Live daemon*):
- Photon Genesis, Spawn agent and Whale shock call the daemon's control API.
- The HCS ledger panel replays the daemon's topic from the Hedera Mirror Node, each row linked to HashScan or the EVM explorer.
- The header counts the firewall's blocked hallucinations and shows the IL reserve once the hook reports it. Clicking an agent anywhere selects it in every panel.

After Photon Genesis, **Clone attack** animates the worker, clone, vault freeze, ENS revocation, and replacement on the Link Analysis canvas. For a recorded freeze, **Replay Testnet case** checks the Base Sepolia receipt against the deployed vault, worker, and leaf before playing the incident. The replay links the freeze receipt, Hedera ledger, and available recovery evidence. In the WASM sandbox, **Whale shock** collapses the entropy meter and records the resulting market activity in the simulated ledger.

With no daemon, it runs the wasm sandbox and marks its numbers SIM. *pnpm --filter web build* makes the production build, and *pnpm --filter web start* serves it.

The landing page, which explains the five layers and links each claim to its test or explorer, is at *http://localhost:3000/landing*.

### 4. Rust and contracts (only if you touch them)

```bash
(cd crates && cargo test --workspace)          # regenerates packages/shared/{wots,entropy}-test-vector.json
(cd crates && cargo run --release -p quantum-core --example bench)   # timings in the tracker above
pnpm build:wasm                                # after any Rust change: rebuild the committed wasm

git submodule update --init --recursive        # Foundry deps; run it again if one clone fails on the network
(cd packages/contracts && forge build && forge test -vvv)
(cd packages/contracts && forge snapshot --check --no-match-test 'testFuzz|invariant')  # gas regressions vs .gas-snapshot
```

### 5. Live networks (needs *.env*)

One command for a demo, from the repo root:

```bash
pnpm demo         # pnpm check (frozen install, typecheck, tests, hygiene), then pnpm start
pnpm start        # the daemon and the console together; opens http://localhost:3000 once both answer; Ctrl-C stops both
pnpm start:scratch  # same, on a new state db (data/scratch-<time>.db) and a new HCS topic: genesis starts a firm that never ran; the old db stays on disk
pnpm demo:story   # in a second terminal, with both up: the scripted story run (below)
```

`pnpm start` hands the root *.env* to the console. *WEB_PORT* changes the console's port. If the browser cannot open automatically, both services stay running and the launcher prints the local URL.

Each piece on its own:

```bash
cp .env.example .env            # fill CEO_EVM_PRIVATE_KEY, CEO_HEDERA_ACCOUNT_ID, CEO_HEDERA_PRIVATE_KEY; comments explain the rest
pnpm --filter @ghostdesk/hedera-economy hedera:setup    # once per network: associate the CEO with USDC, print HBAR + USDC balances
pnpm --filter @ghostdesk/hedera-economy smoke:hedera    # one $0.005 x402 call + HCS receipt on HEDERA_NETWORK (mainnet spends real USDC/HBAR)
pnpm --filter @ghostdesk/ceo-daemon start               # the daemon on CEO_DAEMON_PORT: x402 gateway, control API, epoch loop, /health, /ws; state in data/state.db
pnpm --filter @ghostdesk/ceo-daemon demo                # with the daemon up: the whole story, each step proven from HCS + Base Sepolia; exits 1 on the first missing step
pnpm --filter @ghostdesk/ens-fleet ens:setup            # once per ENS_CHAIN_ID: fleet registry + resolver, register ENS_PARENT_DOMAIN (Sepolia: CEO needs Sepolia ETH)
(cd packages/contracts && set -a && . ../../.env && set +a && forge script script/Deploy.s.sol --rpc-url "$EVM_RPC_URL" --broadcast)  # loads the root .env; writes packages/shared/deployments.json
(cd packages/contracts && set -a && . ../../.env && set +a && forge script script/Pools.s.sol --rpc-url "$EVM_RPC_URL" --broadcast)  # once, after Deploy: the backrun pools (10 of the CEO's USDC); writes evm.pools
```

System-2 (*/api/x402/llm*) uses *LLM_PROVIDER*: *nvidia*, *anthropic*, *openai*, *openrouter* (each with its own *LLM_KEY_\**; only the chosen one is read), *x402* (paid from the CEO EVM wallet, no key), or empty for off. The comments in *.env.example* list each provider's default models. To swap, edit the line and restart the daemon; its boot log names the provider in use.

*HEDERA_NETWORK=testnet* with the testnet mirror and facilitator URLs is the safe default for rehearsals. Runtime state (encrypted worker keys, genomes, credit history, loans) lives in SQLite at *GHOSTDESK_DB_PATH* (default *data/state.db*, gitignored); the daemon creates it on first boot.

On a live Hedera Testnet daemon with a persistent database and Sepolia ENS, **Reinitialize firm** opens a modal that shows the expected CEO wallet, the connected wallet, and the current HCS topic. Use **Connect MetaMask**, select the CEO account, then choose **Confirm and sign**. The daemon creates a new database and HCS topic, then reconnects the console for Photon Genesis. The previous run's database and ledger are retained. Base Sepolia pools and the provider spend budget carry forward. Keep the configured database and its run files together when backing up the daemon.

The daemon's control API: *POST /api/genesis/register-root* (*{ samples: \<base64 camera frames\> }*, once per firm), *POST /api/agents/spawn* (an *AgentGenome*), *POST /api/chaos/whale-swap*, *POST /api/chaos/clone-attack* (*{ agentId? }*), and *GET /.well-known/agent.json* (the A2A card with the live fleet). It is unauthenticated for the testnet demo; the fleet cap, one genesis per firm and a one-epoch cooldown on each chaos route bound it. The whale swap moves the QPU market, dumps *CHAOS.WHALE_DUMP_ROUTE_TOKEN6* route tokens into the entry pool on Base Sepolia (its *dumpTx*), then runs the RFQ. Worker backruns trade the *evm.pools* route: each dump opens a price gap. Before buying anything, a worker prices the round trip over both pools' liquidity and spends only up to the profit peak. Once the gap is closed it idles (*NO_GAP*) instead of reverting with *NoBackrunProfit*.

The demo (`demo`) needs no secret: it reads `NEXT_PUBLIC_CEO_API_URL` and `EVM_RPC_URL`, the topic from `/health`, and the ledger from the public mirror node. It runs genesis (the lab CMOS sample, a demo-only seed) → the opening fleet (`arb`, `lender`, `broker`, `degen`) → whale shock → backrun (receipt checked for `MevRebated`) → cross-chain HTS payout → loan default + contagion → clone freeze → guillotine → generation-1 respawn, printing BaseScan and HashScan links. The whale comes before the backrun because a closed gap only reopens on a dump. Only ledger entries written after it starts count (genesis excepted), so a rehearsal's evidence never passes a rerun. Lending needs a Prime lender and a broke borrower, so that step may wait up to 60 epochs. Waits count the daemon's real epochs (its `ENTROPY_TICK`s on `/ws`), which run slower than `DAEMON.EPOCH_MS` on live chains; a daemon that stops finishing epochs fails the step after 6× the nominal time.

---

## License

Released under the [MIT License](LICENSE).
