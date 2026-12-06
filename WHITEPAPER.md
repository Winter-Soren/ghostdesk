# ghost-desk: A Self-Governing Prime Brokerage for Autonomous AI Agents

**White paper · v1.2 · December 2026**

*Post-quantum custody, an agent credit bureau, entropy-priced market structure and pay-per-call compute, built so that a fleet of AI agents can hold real capital without a human holding its hand.*

---

## Abstract

Autonomous AI agents can now reason, call tools and sign transactions. What stops anyone from handing them real capital is not intelligence but **trust**. A stolen or cloned key drains a wallet in one transaction. Agents trained on the same data herd into the same trade and crash the pool they trade on. A losing agent keeps paying for inference until a human notices and turns it off.

ghost-desk is an autonomous firm (\*.ghostdesk.eth) in which a CEO agent **hires, pays, scores, lends to and fires** a fleet of worker agents, with no human in the loop and no shared secret beyond three bootstrap keys. It combines six mechanisms. Each is small, and each comes with a precise guarantee:

1. **Post-quantum, burn-after-signing custody.** Each worker's EVM authority is a 64-leaf Winternitz (WOTS+) Merkle tree derived from photon shot noise. Every leaf is bound to a spend cap, a target contract and an expiry. A cloned worker that reuses a leaf freezes its own vault in the same transaction, and no adversary without the CEO key can make the vault's balance go down.
2. **A quantum-information risk engine.** Order flow across four books is modelled as a 4×4 density matrix ρ. Its von Neumann entropy S(ρ) falls when agents synchronize, *before* the spot-price marginals move. The reason is that S(ρ) equals the Shannon entropy of the diagonal minus a coherence term, and no price-only signal can see that term.
3. **An entropy-priced Uniswap v4 hook.** Swap fees rise from 0.05% to 1.00%, and the LP share of backrun profit rises from 80% to 95%, as S(ρ) collapses. The integer arithmetic is identical in Rust and Solidity and is pinned by shared test vectors.
4. **A 300–850 agent credit bureau** with revolving lines, sibling micro-loans settled by Hedera scheduled transactions, contagion accounting, and a hard tier cap for agents that break their committed risk model.
5. **A metabolic economy.** Every reasoning call, risk query and heartbeat is paid per call over HTTP 402 (x402) from the agent's own Hedera wallet, behind an ROI gate, adaptive survival modes and a global budget breaker.
6. **Verifiable identity and lifecycle.** Every agent is an ERC-8004 identity mirrored in an ENSv2 subname. A guillotine burns its leaves, sweeps its funds, revokes its name and respawns a mutated successor.

We state every guarantee as a theorem and prove it. Each proof is mapped to the mechanized check in the repository that would fail if the code disagreed with the mathematics.

### How to read this paper

Formulas appear on their own numbered lines, and the text refers to them as Equation (n). Figures and tables are numbered and captioned. Identifiers from the code (functions, events, contracts, tests) are set in *italics*. Each theorem, lemma, proposition and corollary has its own section with a statement, a proof and, where relevant, the tests that check it.

---

## Table of contents

1. [Introduction](#1-introduction)
2. [Contributions](#2-contributions)
3. [System and threat model](#3-system-and-threat-model)
4. [Architecture](#4-architecture)
5. [Agent lifecycle](#5-agent-lifecycle)
6. [Photon Genesis: physical entropy for key generation](#6-photon-genesis-physical-entropy-for-key-generation)
7. [Post-quantum custody: WOTS+ policy vaults](#7-post-quantum-custody-wots-policy-vaults)
8. [The quantum-information risk engine](#8-the-quantum-information-risk-engine)
9. [Market structure: the EntropyRebateHook](#9-market-structure-the-entropyrebatehook)
10. [The agent economy: metering, credit and survival](#10-the-agent-economy-metering-credit-and-survival)
11. [Identity and revocation: ERC-8004 and ENSv2](#11-identity-and-revocation-erc-8004-and-ensv2)
12. [Cross-chain clearing](#12-cross-chain-clearing)
13. [Data model](#13-data-model)
14. [Verification methodology](#14-verification-methodology)
15. [Security analysis](#15-security-analysis)
16. [Limitations and future work](#16-limitations-and-future-work)
17. [Conclusion](#17-conclusion)
18. [References](#18-references)
19. [Appendix A: notation](#appendix-a-notation)
20. [Appendix B: parameters](#appendix-b-parameters)
21. [Appendix C: theorem index](#appendix-c-theorem-index)

### List of figures

- Figure 1. System context: the people, agents and networks ghost-desk talks to.
- Figure 2. Container and module dependency graph. Dependencies point from apps to libraries to the pure core; dotted edges are build artefacts.
- Figure 3. Ports and adapters. Each external system sits behind an interface with a real adapter and a deterministic fake.
- Figure 4. Single source of truth: owner implementations write test vectors that every other language must reproduce.
- Figure 5. Deployment topology of the browser, the daemon host and the public networks.
- Figure 6. Agent lifecycle state machine, including the survival modes inside the Active state.
- Figure 7. Genesis and spawn sequence. Every step is idempotent per agent id.
- Figure 8. One epoch of the firm: market tick, worker ticks, two-stage decision, settlement, scoring and the budget breaker.
- Figure 9. Photon Genesis pipeline. Every failed check stops extraction (fail closed).
- Figure 10. State machines of a WOTS+ leaf and of a vault.
- Figure 11. Clone attack end to end: the first divergent signature freezes the vault.
- Figure 12. EntropyRebateHook callback lifecycle for an outside swap and a later agent backrun.
- Figure 13. Dynamic fee (bps) and LP rebate (% of backrun profit) against the collapse ratio, from Equations (47) and (48).
- Figure 14. An x402 paid call: no payment, no work.
- Figure 15. Survival modes by the ratio of operating balance to seed.
- Figure 16. Cross-chain clearing desk: at-least-once event delivery turned into exactly-once payouts.
- Figure 17. Entity-relationship diagram of the daemon's durable SQLite state.

### List of tables

- Table 1. Failure modes of agents holding capital, and the ghost-desk mechanism that bounds each.
- Table 2. Actors, what they hold and what they can do.
- Table 3. Security goals and where each is proved.
- Table 4. Modules, languages and responsibilities.
- Table 5. WOTS+ construction: the objects and the equation that defines each.
- Table 6. x402 routes and their prices in USDC.
- Table 7. Credit tiers, revolving lines, APRs and privileges.
- Table 8. ENS text records on each worker's subname.
- Table 9. Levels of assurance used in ghost-desk.
- Table 10. Theorem-to-check matrix: each result and the mechanized checks that must pass.
- Table 11. Attacks, the mechanism that stops each, and residual risk.
- Table 12. Notation.
- Table 13. Parameters, pinned across TypeScript, Rust and Solidity.
- Table 14. Index of theorems, lemmas, propositions and corollaries.

---

## 1. Introduction

### 1.1 The trust gap

Most directional trading bots lose money in production. The deeper problem for anyone who wants to *allocate* capital to agents is that the failure modes are unbounded. Table 1 lists them next to the mechanism ghost-desk uses to bound each one.

<p align="center"><em><b>Table 1.</b> Failure modes of agents holding capital, and the ghost-desk mechanism that bounds each.</em></p>

| Failure mode | What happens today | What ghost-desk bounds |
|---|---|---|
| **Key compromise / container cloning** | One ECDSA key controls the whole wallet. A copied container can sign anything. | Each signature authorizes one capped intent to one committed target. A replayed leaf freezes the vault (Theorem 7.3), and a compromised worker cannot drain vault funds at all (Theorem 7.4). |
| **Correlated herding** | Agents fed the same signals synchronize. Spot volatility reacts only after the crash. | Synchronization shows up as off-diagonal coherence and lowers S(ρ) at constant marginals (Theorem 8.2). The hook re-prices immediately (Theorem 9.1). |
| **Runaway cost** | Agents burn API credits and gas until a human pulls the plug. | Every call is paid per use from the agent's wallet behind an ROI gate. A global breaker caps external spend (Theorem 10.5), and the guillotine retires losers automatically. |
| **Opaque counterparty risk** | Agents have no credit history, so they cannot borrow or be lent to safely. | A bounded, monotone, tamper-capped 300–850 score with explicit contagion accounting (Theorems 10.2 and 10.3). |
| **MEV extraction from LPs** | Backrun profit goes to searchers and builders; LPs get nothing. | 80–95% of backrun profit is donated to LPs in the same transaction, and the agent cannot lose principal (Theorems 9.4 and 9.5). |

### 1.2 Design stance

ghost-desk is **infrastructure**, not a trading strategy. The firm and its workers are a live, adversarial crash test of four reusable rails: custody, credit, risk pricing and metering. The same rails would serve any third-party agent. Three engineering commitments shape everything below.

- **Pure core, thin shell.** All mathematics (density matrices, WOTS+, extraction, fees, credit) is pure, deterministic code with no I/O. Chain and network calls live in thin adapters behind ports.
- **One source of truth per fact.** Every number that two languages must agree on is produced by exactly one implementation and exported as a test vector, which the other languages must reproduce bit for bit.
- **Fail closed.** A missing secret crashes at boot. A stale attestation earns the base rebate. An unpaid call does no work. A low-entropy camera frame produces no key.

---

## 2. Contributions

1. A **burn-after-signing custody vault** in which authority is a set of one-time, policy-bound post-quantum keys. We prove that clone replay freezes rather than drains, and the stronger result that no party other than the owner can reduce the vault's balance (§7).
2. A **density-matrix market model**, with a proof that its entropy separates herding from benign flow whenever the two have identical price marginals. That signal is provably invisible to any function of the diagonal (§8).
3. A **Lüders measurement SLA** for paid information. A repeated or resold query is detected exactly, because projective measurement is idempotent, and the buyer is refunded automatically (§8.4).
4. A **closed-form, integer-exact backrun** for concentrated-liquidity pools. Its profit split is individually rational for both LPs and the agent, and provably loss-free for the agent's principal (§9).
5. A **process-verified agent credit bureau** with formal bounds on scores, tier caps and contagion (§10).
6. An **exactly-once cross-chain clearing desk** that turns at-least-once EVM event delivery into exactly-once Hedera payouts (§12).
7. A **verification matrix** that links every theorem to its mechanized check: cross-language vectors, and unit, fuzz and invariant tests (§14).

---

## 3. System and threat model

### 3.1 Actors

Table 2 lists who takes part in the system, what each holds and what each can do.

<p align="center"><em><b>Table 2.</b> Actors, what they hold and what they can do.</em></p>

| Actor | Holds | Can do |
|---|---|---|
| **CEO daemon** | The three bootstrap secrets: CEO_EVM_PRIVATE_KEY, CEO_HEDERA_ACCOUNT_ID, CEO_HEDERA_PRIVATE_KEY | Owns the vault and registries; relays gas; signs entropy attestations (as the qpuSigner); pays payouts; runs the guillotine. |
| **Worker agent** | One encrypted Hedera ECDSA key (minted at runtime) and 64 one-time WOTS+ leaves (derived from photons) | Pays for x402 calls from its own wallet; signs one intent per leaf; lends to and borrows from siblings. Holds **no ETH, no EVM ECDSA key and no HBAR**. |
| **qpuSigner** | A key derived by hashing the CEO's EVM key with the tag GHOSTDESK_QPU_SIGNER | Signs EIP-712 *EntropyAttestation* messages and answers ERC-8004 validation requests. |
| **Liquidity providers** | Positions in hooked v4 pools | Earn swap fees, backrun rebates and IL top-ups. |
| **External counterparties** | Their own wallets | Buy signals and risk queries over x402. |

### 3.2 Adversary

We assume a strong adversary that may:

- **clone a worker container** completely, including its WOTS+ secrets, Hedera key and memory;
- **observe every signature** on chain and in the mempool, and front-run or replay any transaction;
- **submit arbitrary transactions** to every contract, including the hook, the vault and the registries;
- **resell or repeat paid queries**, and forge or replay attestations and swap *hookData*;
- **control an AI worker's reasoning** completely (a "hallucinating" or jailbroken model);
- run a **large quantum computer** against the signature scheme.

The adversary may **not** obtain the CEO's bootstrap keys, break keccak-256 beyond generic attacks, or violate the safety of the underlying chains (Base, Ethereum, Hedera).

### 3.3 Security goals

Table 3 states the eight security goals and where each is proved.

<p align="center"><em><b>Table 3.</b> Security goals and where each is proved.</em></p>

| ID | Goal | Where proved |
|---|---|---|
| G1 | A worker's vault balance cannot be reduced by anyone except the owner. | Theorem 7.4 |
| G2 | A cloned worker is detected and frozen at its first divergent signature. | Theorem 7.3 |
| G3 | Signatures resist quantum forgery at the 128-bit level. | Theorem 7.1 |
| G4 | Key material comes from an extractor whose output is negligibly far from uniform. | Theorem 6.3 |
| G5 | Pricing never depends on caller-chosen, stale or forged inputs. | Theorems 9.1 and 9.2 |
| G6 | An executed backrun never loses the agent's principal, and LPs always get the majority share. | Theorems 9.4 and 9.5 |
| G7 | Credit scores are bounded and monotone, and breaking the risk model caps them at tier B. | Theorem 10.2 |
| G8 | Real-money spend is hard-capped, and every cross-chain payout happens at most once. | Theorems 10.5 and 12.1 |

---

## 4. Architecture

### 4.1 System context

Figure 1 shows ghost-desk from the outside: the operator and outside agents on the left, and the three networks it settles on.

```mermaid
flowchart LR
    subgraph USERS["People and outside agents"]
        OP["Operator<br/>(web terminal)"]
        EXT["External agents<br/>(x402 buyers)"]
    end

    subgraph GD["ghost-desk"]
        WEB["apps/web<br/>Next.js terminal + wasm sandbox"]
        CEO["apps/ceo-daemon<br/>CEO + WorkerRuntime fleet"]
    end

    subgraph BASE["Base Sepolia"]
        VAULT["QAgentMerkleVault"]
        HOOK["EntropyRebateHook (v4)"]
        REG["ERC8004Registries"]
        PM["Uniswap v4 PoolManager"]
    end

    subgraph HED["Hedera"]
        HTS["HTS USDC"]
        HCS["HCS ledger topic"]
        SCH["Scheduled transactions"]
    end

    subgraph ENSN["Ethereum Sepolia"]
        ENS["ENSv2 *.ghostdesk.eth"]
    end

    OP <-->|"WebSocket WsEvent + control API"| WEB
    WEB <-->|"ws :4000"| CEO
    EXT -->|"HTTP 402 + payment"| CEO
    CEO -->|"relays executeWithWots"| VAULT
    VAULT -->|"executeEntropyBackrun"| HOOK
    HOOK <--> PM
    HOOK -->|"validation status"| REG
    CEO -->|"register, validate"| REG
    CEO <-->|"x402 settlement, payouts, sweeps"| HTS
    CEO -->|"ledger messages"| HCS
    CEO -->|"loan repayments"| SCH
    CEO <-->|"subnames, records, revocation"| ENS
```

<p align="center"><em><b>Figure 1.</b> System context: the people, agents and networks ghost-desk talks to.</em></p>

### 4.2 Containers and modules

The repository is a polyglot monorepo with a strict dependency direction: the shared package, then libraries, then apps (Figure 2). No app imports another app, and no library imports an app. Table 4 gives each module's responsibility.

```mermaid
flowchart TB
    subgraph APPS["Apps (imperative shell)"]
        D["apps/ceo-daemon"]
        W["apps/web"]
    end
    subgraph LIBS["Libraries"]
        QC["packages/quantum-core<br/>(wasm IQuantumCore, qpuSigner)"]
        MC["packages/metabolic-core<br/>(pure: credit, ROI, survival)"]
        HE["packages/hedera-economy<br/>(accounts, x402, HCS, HTS)"]
        EF["packages/ens-fleet<br/>(subnames, firewall, revoke)"]
    end
    subgraph CORE["Pure core"]
        SH["packages/shared<br/>(Zod schemas, constants, IQuantumCore)"]
        RC["crates/quantum-core<br/>(Rust: density, mps, photon, wots, backrun)"]
    end
    subgraph CHAIN["On-chain"]
        SOL["packages/contracts<br/>(Solidity 0.8.26, Foundry)"]
    end

    D --> QC & MC & HE & EF & SH
    W --> QC & SH
    QC --> SH
    MC --> SH
    HE --> SH
    EF --> SH
    RC -.->|"wasm-pack"| QC
    RC -.->|"test vectors"| SOL
    SOL -.->|"deployments.json"| SH
```

<p align="center"><em><b>Figure 2.</b> Container and module dependency graph. Dependencies point from apps to libraries to the pure core; dotted edges are build artefacts.</em></p>

<p align="center"><em><b>Table 4.</b> Modules, languages and responsibilities.</em></p>

| Module | Language | Responsibility |
|---|---|---|
| *crates/quantum-core* | Rust (edition 2024, no unsafe code, compiles to wasm32) | Density matrix, S(ρ), coherence gap, Lüders update, 2-site MPS, photon extractor and health tests, WOTS+ and Merkle tree, backrun sizing, hook fees |
| *packages/quantum-core* | TypeScript + wasm | *loadQuantumCore*, the real *IQuantumCore* in browser and Node; the EIP-712 qpuSigner |
| *packages/shared* | TypeScript + Zod | The frozen interface layer: schemas, constants, *IQuantumCore*, *MockQuantumCore*, *deployments.json* |
| *packages/contracts* | Solidity 0.8.26 | *QAgentMerkleVault*, *WotsVerifier*, *EntropyRebateHook*, *ERC8004Registries*, deploy and pool scripts |
| *packages/metabolic-core* | TypeScript (pure) | Credit bureau, ROI gate, fitness, survival modes, lending, contagion, mitosis, proof of competence, System-1 router, policy firewall |
| *packages/hedera-economy* | TypeScript | Account factory, x402 gateway, HCS ledger, HTS payouts and sweeps, scheduled loans, Ghost Gas |
| *packages/ens-fleet* | TypeScript (viem) | ENSv2 subnames, ENSIP-25/26/31 records, 5-second firewall, revocation |
| *apps/ceo-daemon* | TypeScript + SQLite | *WorkerRuntime*, epoch loop, spawn pipeline, gas relayer, clearing desk, RFQ bus, control API |
| *apps/web* | Next.js 15 | Terminal, Photon Genesis, agent graph, entropy chart, HCS tape, chaos arena |

### 4.3 Ports and adapters

Every external system sits behind an interface with a real adapter and a deterministic fake (Figure 3). Tests run against the fakes, and nothing in the core imports an SDK.

```mermaid
classDiagram
    class IQuantumCore {
        <<interface>>
        +marketEntropy(MarketState) EntropyReport
        +ludersCollapse(rho, projector) LudersReport
        +swapFee(entropyWad, direction, prime) SwapFee
        +mpsRisk(features) MpsRisk
        +extractPhotonSeed(samples) PhotonSeed
        +buildWotsVault(seed, agentId, policies) WotsVault
        +wotsSign(...) WotsSignature
    }
    class WasmQuantumCore
    class MockQuantumCore
    IQuantumCore <|.. WasmQuantumCore
    IQuantumCore <|.. MockQuantumCore

    class HederaPort {
        <<interface>>
        +createAccount()
        +transferUsdc()
        +submitMessage()
        +scheduleTransfer()
    }
    class HieroAdapter
    class FakeHedera
    HederaPort <|.. HieroAdapter
    HederaPort <|.. FakeHedera

    class EnsPort {
        <<interface>>
        +mintSubname()
        +setRecords()
        +readRecords()
    }
    class ViemEnsPort
    class FakeEns
    EnsPort <|.. ViemEnsPort
    EnsPort <|.. FakeEns

    class EvmPort {
        <<interface>>
        +executeWithWots()
        +mevRebates(from, to)
        +headBlock()
    }

    class WorkerRuntime {
        +genome AgentGenome
        +tick(market) TickOutcome
    }
    WorkerRuntime --> IQuantumCore
    WorkerRuntime --> HederaPort
    WorkerRuntime --> EvmPort
    WorkerRuntime --> EnsPort
```

<p align="center"><em><b>Figure 3.</b> Ports and adapters. Each external system sits behind an interface with a real adapter and a deterministic fake.</em></p>

### 4.4 One parametric worker

There is exactly one *WorkerRuntime*. Its behaviour is a function of an *AgentGenome* whose role is one of BACKRUN, LENDER, SIGNAL_SELLER, CALM_MM, COHERENCE_SNIPER and HIGH_BETA. Role traits are data (*ROLE_TRAITS* in *constants.ts*): whether the role trades, whether it trades only in calm markets, and the minimum coherence gap it needs. Adding a strategy is a data change, not a new class. A child genome is the best parent's parameters plus seeded Gaussian noise, clipped to range, as in Equation (1).

```math
\theta_{\text{child}} \;=\; \operatorname{clip}\big(\theta_{\text{best}} + \mathcal{N}(0,\, 0.05^2)\big) \qquad\qquad (1)
```

### 4.5 Single source of truth and cross-language parity

Figure 4 shows how every value that crosses a language boundary is produced once, serialized as a test vector, and re-derived by every consumer in CI. A disagreement anywhere is a failing test, not a production incident.

```mermaid
flowchart LR
    R["Rust (owner)<br/>crates/quantum-core"] -->|"writes_wots_test_vector"| WV["wots-test-vector.json"]
    R -->|"writes_entropy_test_vector"| EV["entropy-test-vector.json"]
    R -->|"writes_backrun_test_vector"| BV["backrun-test-vector.json"]
    Q["TS qpuSigner (owner)"] -->|"vector test"| AV["qpu-attestation-test-vector.json"]
    WV --> S1["WotsVerifier.sol<br/>test_WotsVerify_MatchesRustVector"]
    EV --> S2["EntropyRebateHook.sol<br/>test_HookFees_MatchRustVector<br/>test_SwapFee_MatchesRustVector"]
    BV --> S3["EntropyRebateHook.sol<br/>test_BackrunPlan_MatchesRustVector"]
    AV --> S4["EntropyRebateHook.sol<br/>test_Attestation_MatchesQpuSignerVector"]
    WV --> WA["wasm build<br/>(reproduces bit for bit)"]
    EV --> WA
    C["constants.ts"] -->|"params_match_shared_constants<br/>test_Params_MatchRust"| R
```

<p align="center"><em><b>Figure 4.</b> Single source of truth: owner implementations write test vectors that every other language must reproduce.</em></p>

### 4.6 Deployment topology

Figure 5 shows where each piece runs.

```mermaid
flowchart TB
    subgraph BROWSER["Browser"]
        UI["Next.js terminal"]
        WASM["quantum-core.wasm"]
        UI --- WASM
    end
    subgraph HOST["Daemon host"]
        DAEMON["Node.js ceo-daemon :4000<br/>Express + WS + x402 router"]
        DB[("SQLite data/state.db<br/>AES-256-GCM sealed keys")]
        WASM2["quantum-core.wasm"]
        DAEMON --- DB
        DAEMON --- WASM2
    end
    subgraph NETS["Public networks"]
        B["Base Sepolia RPC"]
        E["Ethereum Sepolia RPC"]
        H["Hedera consensus + mirror node"]
        F["x402 facilitator"]
    end
    UI <-->|"wss"| DAEMON
    UI -->|"REST"| H
    DAEMON --> B & E & H & F
```

<p align="center"><em><b>Figure 5.</b> Deployment topology of the browser, the daemon host and the public networks.</em></p>

---

## 5. Agent lifecycle

### 5.1 Lifecycle state machine

Figure 6 shows every state an agent can be in, from genesis to the guillotine.

```mermaid
stateDiagram-v2
    [*] --> Genesis: Photon Genesis seals masterSeed
    Genesis --> Spawning: POST /api/agents/spawn (AgentGenome)
    Spawning --> Active: identity, vault, wallet, subname, route, persist
    state Active {
        [*] --> HOMEOSTASIS
        HOMEOSTASIS --> APEX_PREDATOR: balance/seed >= 1.2
        APEX_PREDATOR --> HOMEOSTASIS: balance/seed < 1.2
        HOMEOSTASIS --> AUSTERITY: balance/seed < 0.5
        AUSTERITY --> HOMEOSTASIS: balance/seed >= 0.5
        AUSTERITY --> HIBERNATION: balance/seed < 0.15
        HIBERNATION --> AUSTERITY: balance/seed >= 0.15
    }
    Active --> Active: mitosis (AAA and balance >= 2x seed) spawns a child
    Active --> CloneFrozen: divergent signature on a burned leaf
    Active --> Active: loan default costs 120 points
    Active --> Guillotined: tier D, drawdown > 15% of seed, or fitness < -0.25
    CloneFrozen --> Guillotined
    Guillotined --> [*]: leaves burned, USDC swept, ENS revoked, gen k+1 spawned
```

<p align="center"><em><b>Figure 6.</b> Agent lifecycle state machine, including the survival modes inside the Active state.</em></p>

### 5.2 Genesis and spawn

The spawn pipeline in Figure 7 is idempotent per step. Each step is keyed by the agent's id and checked before it acts, so a crash at any point resumes without minting anything twice.

```mermaid
sequenceDiagram
    autonumber
    actor Op as Operator
    participant Web as apps/web (wasm)
    participant CEO as ceo-daemon
    participant QC as quantum-core
    participant REG as ERC8004Registries
    participant V as QAgentMerkleVault
    participant H as Hedera
    participant ENS as ENSv2

    Op->>Web: 2 s camera capture (or lab CMOS sample)
    Web->>CEO: POST /api/genesis/register-root {samples}
    CEO->>QC: extract_seed(samples): health tests, MCV, Toeplitz
    QC-->>CEO: masterSeed (sealed with AES-256-GCM, never logged)
    Op->>CEO: POST /api/agents/spawn {AgentGenome}
    CEO->>REG: register() -> agentId
    Note over CEO,QC: identity is minted first, because every leaf binds agentId
    CEO->>QC: 64 leaf policies -> WOTS+ keys -> Merkle root R
    CEO->>V: createVault(agentId, R) and deposit(seed)
    CEO->>H: AccountCreateTransaction (ECDSA alias, 5 auto-associations, 0 HBAR) + seed USDC
    CEO->>ENS: mint label.ghostdesk.eth + ENSIP-25/26/31 + pq-wots-root, credit-score, agent-status
    CEO->>CEO: mount /api/x402/label/signal, persist, boot WorkerRuntime
    CEO->>H: HCS SPAWN message
```

<p align="center"><em><b>Figure 7.</b> Genesis and spawn sequence. Every step is idempotent per agent id.</em></p>

### 5.3 The epoch loop

Figure 8 shows one epoch of the firm. Each per-agent step is isolated: one agent's failure is reported and the epoch continues for the others.

```mermaid
flowchart TD
    A["Epoch t starts"] --> B["Market tick: H(t), rho(t), S, D, attestation"]
    B --> C["Each worker ticks: heartbeat paid via x402"]
    C --> D{"System-1 confident?<br/>(>= 0.65)"}
    D -- yes --> E["Stage-1 TradeProposal"]
    D -- no --> D2{"ROI gate allows<br/>paid System-2?"}
    D2 -- yes --> E2["x402 /llm (System-2)"] --> E
    D2 -- no --> HOLD["hold"]
    E --> F{"Stage-2 policy firewall:<br/>ROI > 1.5x cost, MPS band,<br/>ENS ACTIVE, leaf cap"}
    F -- fail --> G["HCS HALLUCINATION_BLOCKED"]
    F -- pass --> H["RFQ window 60 ms (Prime tiers)"] --> I["Relay executeWithWots"]
    I --> J["Loans settle: scheduled repayments checked on mirror node"]
    J --> K["Score every agent: credit, fitness, survival mode"]
    K --> L{"Guillotine trigger?"}
    L -- yes --> M["Burn leaves, sweep, revoke ENS, mutate, respawn gen k+1"]
    L -- no --> N["Open new sibling loans"]
    M --> N --> O{"Budget breaker:<br/>gas + LLM >= 6.50 USD?"}
    O -- yes --> P["Eco/Demo mode"]
    O -- no --> A
```

<p align="center"><em><b>Figure 8.</b> One epoch of the firm: market tick, worker ticks, two-stage decision, settlement, scoring and the budget breaker.</em></p>

---

## 6. Photon Genesis: physical entropy for key generation

### 6.1 Pipeline

Figure 9 shows how camera frames become a 32-byte master seed. Every check fails closed.

```mermaid
flowchart LR
    CAM["CMOS frames<br/>32x32 green channel"] --> SAT{"mean brightness<br/>in [15, 240]?"}
    SAT -- no --> X1["Saturated: fail closed"]
    SAT -- yes --> MCV["SP 800-90B 6.3.1<br/>MCV min-entropy h"]
    MCV --> ENT{"256 * h >= 384 bits?"}
    ENT -- no --> X2["InsufficientEntropy: fail closed"]
    ENT -- yes --> HT{"SP 800-90B 4.4<br/>RCT + APT pass?"}
    HT -- no --> X3["Health test: fail closed"]
    HT -- yes --> XOR["XOR-fold samples<br/>into one 2048-bit block"]
    XOR --> TOE["256x2048 Toeplitz<br/>product over GF(2)"]
    TOE --> SEED["32-byte masterSeed"]
```

<p align="center"><em><b>Figure 9.</b> Photon Genesis pipeline. Every failed check stops extraction (fail closed).</em></p>

### 6.2 Source model

Under steady light, the number of photo-electrons a pixel collects is Poisson-distributed, so its variance equals its mean (a Fano factor of 1). The pipeline reports the measured Fano factor as a sanity signal, but **it never credits entropy from the physical model**. It credits only what the NIST SP 800-90B Most-Common-Value (MCV) estimator certifies from the observed samples. If the most common sample value has observed frequency p̂ over *n* samples, the estimator takes the 99% upper confidence bound p̂ᵤ of Equation (2) and credits *h* bits per sample by Equation (3).

```math
\hat p_u \;=\; \min\!\Big(1,\ \hat p + 2.576\sqrt{\frac{\hat p\,(1-\hat p)}{n-1}}\Big) \qquad\qquad (2)
```

```math
h \;=\; -\log_2 \hat p_u \quad \text{bits per sample} \qquad\qquad (3)
```

The continuous health tests (SP 800-90B §4.4.1 Repetition Count and §4.4.2 Adaptive Proportion over 512-sample windows, false-positive rate 2⁻²⁰) reject a stuck pixel or a biased sensor before any bit is extracted.

### 6.3 Results

#### Lemma 6.1: XOR never lowers min-entropy

*Statement.* Let *X* and *Y* be independent random bytes. Then the XOR of the two has at least as much min-entropy as either one, as Equation (4) states.

```math
H_\infty(X \oplus Y) \;\ge\; \max\big(H_\infty(X),\, H_\infty(Y)\big) \qquad\qquad (4)
```

*Proof.* For any target byte *z*, sum over the values of *Y*. Each term is at most the largest probability of *X*, and the probabilities of *Y* add to 1, which gives Equation (5). Taking −log₂ of the largest left-hand side proves the bound for *X*. The same argument with the roles swapped proves it for *Y*. ∎

```math
\Pr[X \oplus Y = z] \;=\; \sum_y \Pr[Y = y]\,\Pr[X = z \oplus y] \;\le\; \max_x \Pr[X = x] \qquad\qquad (5)
```

So a block byte that folds at least one independent sample carries at least *h* bits, and the 256-byte block carries at least the amount in Equation (6). That is the quantity *extract_seed* checks against its 384-bit floor.

```math
k \;\ge\; 256\,h \;\ge\; 384 \ \text{bits} \qquad\qquad (6)
```

#### Lemma 6.2: Toeplitz hashing is 2-universal

*Statement.* Let *T_s* be the *m* × *n* binary Toeplitz matrix whose *m* + *n* − 1 diagonals are the bits of a seed *s*. For a uniformly random seed and any two different inputs, the outputs collide with exactly the probability in Equation (7).

```math
\Pr_s\big[T_s\,x = T_s\,x'\big] \;=\; 2^{-m} \qquad (x \neq x') \qquad\qquad (7)
```

*Proof.* The map is linear over GF(2), so it is enough to show that a fixed nonzero difference *d* maps to zero with probability 2⁻ᵐ. Let *j* be the last position where *d* is 1. Then row *i* of the product splits as in Equation (8): one "pivot" diagonal, plus a term *f*ᵢ that uses only diagonals of higher index.

```math
\big(T_s\,d\big)_i \;=\; t_{i-j} \;+\; f_i\big(t_{k} : k > i - j\big) \qquad\qquad (8)
```

The *m* pivot diagonals are all different. Fix every non-pivot diagonal and solve the rows from the last one upwards: each row's *f*ᵢ uses only non-pivots and the pivots of rows already solved. So the pivots map one-to-one onto the output, the output is uniform, and it is zero with probability 2⁻ᵐ. ∎

#### Theorem 6.3: Leftover hash bound for Photon Genesis

*Statement.* Let *X* be the folded 2048-bit block. Let *E* be any side information the adversary holds, classical or quantum, such that *X* keeps min-entropy at least *k* given *E*. For a uniformly random Toeplitz seed *S*, the 256-bit seed *K* = *T_S X* is close to uniform in the sense of Equation (9). At the enforced floor *k* ≥ 384 this gives Equation (10).

```math
\tfrac12\,\big\lVert \rho_{KSE} - \tfrac{\mathbb{I}}{2^{256}}\otimes\rho_{SE} \big\rVert_1 \;\le\; \tfrac12\sqrt{2^{\,256-k}} \qquad\qquad (9)
```

```math
k \ge 384 \;\Longrightarrow\; \tfrac12\sqrt{2^{\,256-k}} \;\le\; \tfrac12\cdot 2^{-64} \;=\; 2^{-65} \qquad\qquad (10)
```

*Proof.* Lemma 6.2 gives 2-universality. The quantum leftover hash lemma (Renner 2005; Tomamichel, Schaffner, Smith and Renner 2011) bounds the trace distance of any 2-universal extractor's output from uniform by Equation (9), given conditional min-entropy *k*. Substituting *m* = 256 and *k* ≥ 384 gives Equation (10). ∎

*Remark (public seed).* The implementation expands the Toeplitz seed from the public tag GHOSTDESK_TOEPLITZ_V1, so that every platform (native, wasm, test vectors) derives the same one. The theorem then holds on average over seeds. By Markov's inequality, for all but a fraction δ of seeds the distance is at most the value in Equation (11), for any source chosen independently of the tag. A sensor's photon statistics cannot depend on a string fixed in source code, so this assumption is physically natural. The lab CMOS fallback is a public, reproducible sample, labelled **demo-only, never for real funds**.

```math
\text{distance} \;\le\; \frac{2^{-65}}{\delta} \qquad\qquad (11)
```

#### Mechanized checks for §6

*toeplitz_is_linear_over_gf2*, *word_level_toeplitz_matches_bitwise_definition*, *fails_closed_on_low_entropy_frames*, *fails_closed_on_crushed_or_blown_out_exposure*, *health_test_cutoffs_match_sp800_90b*, *health_tests_reject_a_stuck_pixel_run_and_a_biased_window*, *shot_noise_frame_yields_seed_with_fano_near_one*.

---

## 7. Post-quantum custody: WOTS+ policy vaults

### 7.1 Construction

The scheme uses 32-byte hashes, Winternitz parameter 16, 64 message digits, 3 checksum digits and 67 chains in total, so a signature is 67 × 32 = 2,144 bytes. Each worker gets 64 leaves. Table 5 names each object, and Equations (12) to (17) define them.

<p align="center"><em><b>Table 5.</b> WOTS+ construction: the objects and the equation that defines each.</em></p>

| Object | Role | Defined by |
|---|---|---|
| Leaf secret | One per leaf, from the photon master seed | Equation (12) |
| Chain step | 40-byte tweakable hash, one call per chain position | Equation (13) |
| Public key | End of each chain, hashed together | Equation (14) |
| Policy leaf | Binds the key to a spend cap, one target and an expiry | Equation (15) |
| Tree node | OpenZeppelin sorted-pair Merkle hashing, height 6 | Equation (16) |
| Signed message | Binds chain, vault, agent, leaf, target, amounts, deadline and call data | Equation (17) |

```math
\mathit{leafSeed}_j = \mathrm{keccak}\big(\mathit{masterSeed}\,\Vert\,\mathtt{u32}(a)\,\Vert\,\mathtt{u16}(j)\big), \qquad sk_{j,c} = \mathrm{keccak}\big(\mathit{leafSeed}_j\,\Vert\,\mathtt{u8}(c)\big) \qquad\qquad (12)
```

```math
F(x;\,a, j, c, t) \;=\; \mathrm{keccak}\big(x\,\Vert\,\mathtt{u32}(a)\,\Vert\,\mathtt{u16}(j)\,\Vert\,\mathtt{u8}(c)\,\Vert\,\mathtt{u8}(t)\big) \qquad\qquad (13)
```

```math
pk_{j,c} = F^{15}(sk_{j,c}), \qquad \mathit{wotsPkHash}_j = \mathrm{keccak}\big(pk_{j,0}\,\Vert\,\cdots\,\Vert\,pk_{j,66}\big) \qquad\qquad (14)
```

```math
L_j = \mathrm{keccak}\big(\mathrm{abi.encode}(\mathit{wotsPkHash}_j,\ a,\ j,\ \mathit{maxSpendUsdc}_j,\ \mathit{allowedTarget}_j,\ \mathit{expiry}_j)\big) \qquad\qquad (15)
```

```math
\mathrm{parent}(u, v) \;=\; \mathrm{keccak}\big(\min(u,v)\,\Vert\,\max(u,v)\big) \qquad\qquad (16)
```

```math
m = \mathrm{keccak}\big(\mathrm{abi.encode}(\mathit{chainid},\ \mathit{vault},\ a,\ j,\ \mathit{target},\ \mathit{spend},\ \mathit{minProfit},\ \mathit{deadline},\ \mathrm{keccak}(\mathit{data}))\big) \qquad\qquad (17)
```

Here *a* is the agent id, *j* the leaf index, *c* the chain index and *t* the step. Because Equation (17) includes the chain id and the vault address, a signature cannot be replayed on another chain or vault. Because Equation (15) includes the spend cap, the only callable target and an expiry, a signature authorizes **one bounded action on one committed contract**.

### 7.2 Vault state machine

Figure 10 shows the life of a single leaf and of the vault that holds it.

```mermaid
stateDiagram-v2
    state "Leaf j" as LEAF {
        [*] --> Unspent
        Unspent --> Burned: executeWithWots(m1) succeeds (bit set, spentIntent = m1)
        Unspent --> Unspent: any check fails (whole tx reverts, leaf kept)
        Burned --> Burned: same m1 again (revert LeafAlreadyBurned)
    }
    state "Vault" as VAULT {
        [*] --> Live
        Live --> Frozen: valid signature on burned leaf with m2 != m1 (CloneReplayDetected)
        Live --> Frozen: guillotine (all 64 bits set, balance swept to owner)
        Frozen --> Frozen: every executeWithWots reverts VaultFrozen
    }
```

<p align="center"><em><b>Figure 10.</b> State machines of a WOTS+ leaf and of a vault.</em></p>

### 7.3 Results

#### Lemma 7.0: Checksum domination

*Statement.* Write a 256-bit message *m* as 64 base-16 digits *b*₁(*m*), …, *b*₆₄(*m*), and append the checksum of Equation (18), written as 3 base-16 digits. For any other message *m*′, at least one of the 67 digits of *m*′ is strictly smaller than the matching digit of *m*.

```math
C(m) \;=\; \sum_{i=1}^{64}\big(15 - b_i(m)\big) \;\le\; 64 \cdot 15 \;=\; 960 \;<\; 16^3 \qquad\qquad (18)
```

*Proof.* If some message digit of *m*′ is smaller, we are done. Otherwise every message digit of *m*′ is at least as large as that of *m*, and since the messages differ, at least one is larger. Then Equation (18) makes the checksum of *m*′ smaller than that of *m*. Two different 3-digit numbers first differ at a digit where the smaller one is smaller. The bound in Equation (18) shows that 3 digits always suffice. ∎

The lemma is why one WOTS+ signature does not let anyone sign a different message: a forger would have to run a hash chain backwards on at least one position.

#### Theorem 7.1: One-time unforgeability, post-quantum

*Statement.* Treat the chain step *F* as a random oracle that a quantum adversary may query in superposition. Suppose an adversary sees at most one signature per leaf and outputs a valid signature on a new message for some leaf. Then it must either invert *F* at a point it was never shown (Lemma 7.0), or find a *second preimage* of a leaf or Merkle node that the honest CEO generated. Both are generic searches over a 256-bit output, so the cost is the one in Equation (19). Shor's algorithm gives no speedup, because the scheme has no algebraic group structure to exploit.

```math
\text{quantum queries to forge} \;=\; \Omega\big(2^{128}\big) \qquad\qquad (19)
```

*Proof sketch.* This is the standard WOTS+ reduction (Hülsing 2013) for a tweakable hash. The tweak in Equation (13) makes every chain position a separate oracle instance, which removes multi-target speedups across leaves and agents. A forgery on a new message under a leaf already used needs, by Lemma 7.0, a chain where the forger's digit is lower than the signed one, which means inverting *F* at a point that was never given. A forgery on an unused leaf needs a full inversion, or a second preimage of a node in the tree. The tree is built by the honest CEO from photon-derived secrets, so the adversary never chooses what is hashed and cannot use collision search (where the BHT algorithm would give 2^(256/3)). Every case reduces to a generic preimage search, which Grover's lower bound puts at Equation (19). ∎

#### Theorem 7.2: Policy binding

*Statement.* A successful *executeWithWots* call spends at most the leaf's *maxSpendUsdc*, only through the leaf's *allowedTarget*, and only before the earlier of the intent's deadline and the leaf's expiry.

*Proof.* *WotsVerifier.verify* recomputes the leaf of Equation (15) from the policy supplied with the call and checks the Merkle proof against the vault's root. A policy that differs from the committed one changes the leaf and fails verification, by collision resistance. The vault then checks the target, the spend and the timestamp against the policy, and reverts if any check fails. ∎

#### Theorem 7.3: Deterministic clone freeze

*Statement.* Suppose leaf *j* was burned by a message *m*₁. Then any later call that carries a valid signature and proof for leaf *j* and a message *m*₂ behaves as follows.

1. If *m*₂ equals *m*₁, the call reverts with *LeafAlreadyBurned* and changes nothing (a harmless replay).
2. If *m*₂ differs from *m*₁, the call sets *frozen*, emits *CloneReplayDetected*, transfers **zero** tokens and returns false.
3. Once *frozen* is set, every later *executeWithWots* reverts with *VaultFrozen*, and no function ever clears *frozen* or a burned bit.

*Proof.* The authorization step checks *frozen* before anything else, which gives (3) for calls after the freeze. Inside *executeWithWots*, the burned-leaf branch compares the stored *spentIntent* for the leaf with *m*₂. Equality reverts, which gives (1). Inequality writes *frozen*, emits the event and returns before any approval or transfer, which gives (2). The freeze persists because the branch *returns* rather than reverts. The contract only ever sets *frozen* to true and only ever adds bits to *burnedLeaves*, which completes (3). ∎

An honest worker never signs two different messages with one leaf. The desk marks a leaf used *before* signing with it, so a revert, timeout or crash wastes that leaf instead of re-signing it. At a worker's first tick, the desk resumes above the highest leaf already burned on chain, and the Stage-2 firewall refuses any leaf below the stored *nextLeafIndex*. A divergent signature on a burned leaf therefore proves a clone, and the vault stops at the first one. Even if two signatures on one leaf leak enough to forge a third, that leaf is burned, so the forgery can only trigger case (2).

#### Theorem 7.4: Custody: only the owner can reduce a vault's balance

*Statement.* Let *B* be the vault's USDC balance. Assume the committed targets are the deployed hook (immutable code) and USDC is a standard ERC-20. Then for any sequence of transactions by parties without the owner key, *B* never decreases, and the per-agent books always add up to it, as in Equation (20).

```math
\sum_i \mathit{agentUsdcBalance}[i] \;=\; B \qquad\qquad (20)
```

*Proof.* Only two functions move USDC out of the vault: *executeWithWots* and *guillotine*. The *deposit* function only moves USDC in, and *guillotine* can be called only by the owner. *executeWithWots* is non-reentrant. It records the balance before the call, approves the committed target for *spend*, calls it, revokes the approval, and computes the amount returned by Equation (21). It then requires Equation (22), or the whole transaction reverts. Together the two give Equation (23), so the balance can only grow.

```math
\mathit{returned} \;=\; \mathit{after} - \mathit{before} + \mathit{spend} \qquad\qquad (21)
```

```math
\mathit{returned} \;\ge\; \mathit{spend} + \mathit{minProfit} \qquad\qquad (22)
```

```math
\mathit{after} - \mathit{before} \;\ge\; \mathit{minProfit} \;\ge\; 0 \qquad\qquad (23)
```

Equation (20) holds by induction. *deposit* adds the same amount to both sides. *executeWithWots* subtracts *spend* and adds *returned* on both sides. *guillotine* zeroes the agent's entry and transfers exactly that amount out. ∎

#### Corollary 7.5: Guillotine finality

*Statement.* After *guillotine* runs for an agent, all 64 leaf bits are set, the vault is frozen, and the agent's balance is zero, having been transferred to the owner. No signature can ever execute for that agent again.

*Proof.* The function sets every bit, sets *frozen*, zeroes the balance and transfers it, in one transaction. Theorem 7.3 (3) then blocks every later execution. ∎

#### Mechanized checks for §7

*wots_sign_verify_roundtrip*, *checksum_digits_cover_extremes*, *merkle_parent_is_commutative_sorted_pair*, *every_leaf_proof_reaches_the_root*, *test_WotsVerify_MatchesRustVector*, *test_ChainHash_MatchesRustVector*, *test_Verify_RejectsEveryBindingChange*, *testFuzz_Verify_RejectsAnyFlippedSignatureBit*, *test_CloneReplay_FreezesVault*, *test_Guillotine_BurnsLeavesAndSweeps*, *test_ExecuteWithWots_RevertsWhenTargetReturnsTooLittle*, *invariant_UsdcIsConserved*, *invariant_AgentBalancesSumToVaultUsdc*, *invariant_LeafBurnsAndFreezesAreFinal*, *invariant_BurnedLeavesRecordTheirIntent*, *testFuzz_ExecuteWithWots_AnySpendWithinCapKeepsBooksBalanced*.

### 7.4 Clone attack, end to end

Figure 11 walks through Theorem 7.3 as it plays out on chain.

```mermaid
sequenceDiagram
    autonumber
    participant W as Worker (original)
    participant C as Worker (clone)
    participant R as Gas relayer (CEO)
    participant V as QAgentMerkleVault
    participant D as ceo-daemon

    W->>R: intent m1 signed with leaf j
    R->>V: executeWithWots(m1, leaf j)
    V->>V: verify, burn bit j, spentIntent[j] = m1, run backrun
    C->>R: intent m2 != m1 signed with the same leaf j
    R->>V: executeWithWots(m2, leaf j)
    V->>V: bit j burned and m2 != spentIntent[j]
    V-->>R: frozen = true, CloneReplayDetected, returns false, 0 tokens moved
    R->>D: receipt carries CloneReplayDetected
    D->>V: guillotine(agentId): burn all, sweep to CEO
    D->>D: ENS agent-status = CLONE_FROZEN, HCS log, respawn
```

<p align="center"><em><b>Figure 11.</b> Clone attack end to end: the first divergent signature freezes the vault.</em></p>

---

## 8. The quantum-information risk engine

> **What "quantum" means here.** The risk engine uses the *mathematics* of quantum information (density matrices, von Neumann entropy, projective measurement, tensor networks) as a model of correlated order flow. It runs as classical, deterministic Rust on a CPU, and in the browser as wasm. The name qpuSigner refers to the service that signs its outputs, not to quantum hardware.

### 8.1 Market Hamiltonian and Gibbs state

Four books are tracked: ETH/USDC on Uniswap v4, WBTC/USDC, HBAR/USDC on HTS, and a toxic-flow regime. From each book's imbalance ιᵢ, and the lead-lag couplings κᵢⱼ (between 0 and 2.5) with phases θᵢⱼ, the engine builds the Hermitian matrix of Equation (24). With a liquidity temperature *b* > 0, the market state ρ, its von Neumann entropy S(ρ) and the Shannon entropy of its diagonal follow from Equations (25) to (27).

```math
H_{ii} = -\ln\big(|\iota_i| + 0.01\big), \qquad H_{ij} = \kappa_{ij}\,e^{\mathrm{i}\theta_{ij}}, \qquad H_{ji} = \overline{H_{ij}} \quad (i < j) \qquad\qquad (24)
```

```math
\rho \;=\; \frac{e^{H/b}}{\operatorname{Tr} e^{H/b}} \qquad\qquad (25)
```

```math
S(\rho) \;=\; -\operatorname{Tr}\big(\rho\ln\rho\big) \qquad\qquad (26)
```

```math
H_{\mathrm{Sh}}(\rho) \;=\; -\sum_{i=1}^{4} \rho_{ii}\ln\rho_{ii} \qquad\qquad (27)
```

The implementation diagonalizes *H* and shifts the spectrum by its extreme eigenvalue before exponentiating, so the exponential never overflows. The result is made exactly Hermitian again to remove rounding residue.

#### Proposition 8.1: Well-formedness

*Statement.* ρ is Hermitian, positive definite and has trace 1, and its entropy lies in the range of Equation (28).

```math
0 \;<\; S(\rho) \;\le\; \ln 4 \qquad\qquad (28)
```

*Proof.* Writing *H* = *U*Λ*U*†, ρ has the same eigenvectors and the eigenvalues of Equation (29). These are all positive and add to 1, so ρ is Hermitian, positive definite and has trace 1.

```math
p_k \;=\; \frac{e^{\lambda_k/b}}{\sum_{l} e^{\lambda_l/b}} \;>\; 0, \qquad \sum_k p_k = 1 \qquad\qquad (29)
```

S(ρ) is then the Shannon entropy of a distribution on 4 points with full support, so it is positive. Jensen's inequality for the concave logarithm gives the upper bound in Equation (30). ∎

```math
S(\rho) \;=\; \sum_k p_k \ln\frac{1}{p_k} \;\le\; \ln \sum_k p_k \cdot \frac{1}{p_k} \;=\; \ln 4 \qquad\qquad (30)
```

### 8.2 The coherence gap: why entropy sees herding before prices do

Let Δ(ρ) be the **dephased** state: ρ with its off-diagonal entries set to zero. It is exactly what a price-only observer sees, and its entropy is the Shannon entropy of Equation (27).

#### Theorem 8.2: Coherence-gap identity and Klein's inequality

*Statement.* The von Neumann entropy splits as in Equation (31), where *D* is the quantum relative entropy of Equation (32). The gap *D* is never negative, and it is zero exactly when ρ equals Δ(ρ), that is, when there is no off-diagonal coherence.

```math
S(\rho) \;=\; H_{\mathrm{Sh}}(\rho) \;-\; D\big(\rho\,\Vert\,\Delta(\rho)\big) \qquad\qquad (31)
```

```math
D(\rho\,\Vert\,\sigma) \;=\; \operatorname{Tr}\,\rho\,\big(\ln\rho - \ln\sigma\big) \;\ge\; 0 \qquad\qquad (32)
```

*Proof (identity).* The logarithm of a diagonal matrix is diagonal, so the cross term reduces to Equation (33). Substituting it into Equation (32) with σ = Δ(ρ) gives Equation (31).

```math
\operatorname{Tr}\big(\rho\,\ln\Delta(\rho)\big) \;=\; \sum_i \rho_{ii}\ln\rho_{ii} \;=\; -H_{\mathrm{Sh}}(\rho) \qquad\qquad (33)
```

*Proof (Klein's inequality).* Write ρ with eigenvalues *r*ᵢ and eigenvectors *a*ᵢ, and σ with eigenvalues *s*ⱼ and eigenvectors *b*ⱼ. Here σ = Δ(ρ) has full rank, because each diagonal entry of ρ is positive by Proposition 8.1. The squared overlaps *P*ᵢⱼ = |⟨*a*ᵢ|*b*ⱼ⟩|² form a doubly stochastic matrix. The elementary inequality of Equation (34), which is ln *x* ≤ *x* − 1 at *x* = *s*/*r*, then gives Equation (35).

```math
r\ln\frac{r}{s} \;\ge\; r - s, \quad \text{with equality iff } r = s \qquad\qquad (34)
```

```math
D(\rho\,\Vert\,\sigma) \;=\; \sum_{i,j} P_{ij}\, r_i\ln\frac{r_i}{s_j} \;\ge\; \sum_{i,j} P_{ij}\,(r_i - s_j) \;=\; 1 - 1 \;=\; 0 \qquad\qquad (35)
```

Terms with *r*ᵢ = 0 contribute 0 on the left and −*s*ⱼ on the right, which is strict whenever *P*ᵢⱼ > 0. So equality in Equation (35) forces *r*ᵢ = *s*ⱼ wherever *P*ᵢⱼ > 0. Then ρ maps each *b*ⱼ to *s*ⱼ times itself, so ρ and σ share eigenvectors and eigenvalues, and ρ = σ. ∎

#### Corollary 8.3: Dephasing blindness

*Statement.* No function of the diagonal (prices, volumes, marginal flow) can tell apart states that S separates. In particular, the fully mixed state and a pure "herd" state have the same diagonal and the same Shannon entropy, but opposite von Neumann entropies, as Equation (36) shows.

```math
\Delta\!\left(\tfrac{\mathbb{I}}{4}\right) \;=\; \Delta\!\left(|\psi\rangle\langle\psi|\right), \qquad S\!\left(\tfrac{\mathbb{I}}{4}\right) = \ln 4, \qquad S\!\left(|\psi\rangle\langle\psi|\right) = 0, \qquad |\psi\rangle = \tfrac12(1,1,1,1)^{\top} \qquad\qquad (36)
```

*Proof.* Every entry of |ψ⟩⟨ψ| equals ¼, so its diagonal is uniform, like that of 𝕀/4. As a rank-one projector its eigenvalues are 1, 0, 0 and 0, so its entropy is 0. ∎

This is the formal content of "pre-crash detection". When agents synchronize, phase-aligned couplings grow and so does *D*, which drives S(ρ) down while the marginals, and therefore spot volatility, can stay unchanged. The engine raises a pre-crash alert when *D* exceeds 0.25 nats or S(ρ) falls below 0.65 nats.

#### Mechanized checks for §8.1–8.2

*gibbs_state_is_a_valid_density_matrix*, *entropy_bounded_zero_to_ln4*, *klein_inequality_strict_when_coherent*, *market_hamiltonian_is_hermitian_with_log_imbalance_diagonal*, *uncorrelated_balanced_flow_is_calm_and_herding_raises_the_alert*, *market_state_rejects_bad_temperature_and_non_finite_input*.

### 8.3 Non-commutativity of sequential observation

For a projector *P*, the Lüders update of Equation (37) is the state after a measurement returns the outcome *P*.

```math
\mathcal{L}_P(\rho) \;=\; \frac{P\rho P}{\operatorname{Tr}(P\rho P)} \qquad\qquad (37)
```

#### Proposition 8.4: Order dependence

*Statement.* If two projectors *P* and *Q* do not commute, the order in which they are measured matters in general, as in Equation (38).

```math
\mathcal{L}_Q\big(\mathcal{L}_P(\rho)\big) \;\neq\; \mathcal{L}_P\big(\mathcal{L}_Q(\rho)\big) \qquad\qquad (38)
```

*Proof.* Embed a qubit in the first two levels. Take *P* = |0⟩⟨0|, *Q* = |+⟩⟨+| with |+⟩ = (|0⟩ + |1⟩)/√2, and ρ = ½(|0⟩⟨0| + |1⟩⟨1|). The two orders give the different states of Equation (39). ∎

```math
\mathcal{L}_Q\big(\mathcal{L}_P(\rho)\big) = |+\rangle\langle +|, \qquad \mathcal{L}_P\big(\mathcal{L}_Q(\rho)\big) = |0\rangle\langle 0| \qquad\qquad (39)
```

The model therefore captures reflexivity: the order in which agents observe and act on flow changes the state the next agent sees, which a scalar AMM state cannot express.

### 8.4 The Lüders refund SLA for paid information

A paid entropy-collapse or signal query is a Lüders update with a basis projector Πₖ = |*k*⟩⟨*k*|. The buyer pays for *information*, measured as the entropy change of Equation (40).

```math
\Delta S \;=\; \big|\,S(\rho) - S\big(\mathcal{L}_{\Pi_k}(\rho)\big)\big| \qquad\qquad (40)
```

#### Theorem 8.5: Idempotence: repeated queries reveal nothing

*Statement.* For any projector *P* (meaning *P*² = *P* = *P*†) with nonzero outcome probability, measuring twice gives the same state as measuring once, as Equation (41) states. So the second identical query has ΔS = 0.

```math
\mathcal{L}_P\big(\mathcal{L}_P(\rho)\big) \;=\; \mathcal{L}_P(\rho) \qquad\qquad (41)
```

*Proof.* Let ρ′ be the updated state and *p* the outcome probability. Because *P*² = *P*, Equation (42) holds. ρ′ already has trace 1, so the normalization in Equation (37) leaves it unchanged. ∎

```math
P\rho' P \;=\; \frac{P^2\rho P^2}{p} \;=\; \frac{P\rho P}{p} \;=\; \rho' \qquad\qquad (42)
```

#### Corollary 8.6: Automatic refund of stale queries

*Statement.* A basis projector produces a rank-one state. The first query therefore has ΔS = S(ρ) > 0 by Proposition 8.1, and every repeat has ΔS = 0 by Theorem 8.5. The gateway marks a query with ΔS < 10⁻⁹ as stale: the buyer is refunded (zero charge, logged as LUDERS_REFUND on HCS) and the seller loses 25 credit points.

*Proof.* A rank-one state has eigenvalues 1, 0, 0 and 0, so its entropy is 0 and the first query's change equals S(ρ). The repeat case is Theorem 8.5. ∎

A seller who resells the same collapsed answer is caught by arithmetic, not by policing.

#### Mechanized checks for §8.3–8.4

*luders_repeat_measurement_is_idempotent*, *repeated_query_is_a_stale_sla_violation*, *rejects_invalid_inputs*.

### 8.5 The 2-site MPS risk commitment

A matrix product state with bond dimension 4 scores toxicity from two feature sites. The market site is φ₁ = (1, swap size, pool imbalance) and the quantum site is φ₂ = (1, S/ln 4, D/ln 4). With a 3 × 4 matrix *A* and a 4 × 3 matrix *B* (24 parameters in total), the score is Equation (43), where σ is the logistic function.

```math
y \;=\; \phi_1^{\top} A\, B\, \phi_2, \qquad \mathrm{toxicity} \;=\; \operatorname{round}\big(100\,\sigma(y)\big) \in \{0, \dots, 100\} \qquad\qquad (43)
```

A toxicity of 75 or more means HALT_AND_REBATE_95 (bid aggression at most 0.15). A toxicity of 45 or more means HEDGE_ONLY (at most 0.5). Anything lower means ALLOW_AGGRESSIVE. The commitment of Equation (44) binds the exact policy and inputs. The qpuSigner records it in the ERC-8004 *ValidationRegistry*, and swaps reference it from their *hookData*.

```math
\mathit{mpsCommitmentHash} \;=\; \mathrm{keccak}\big(\mathrm{abi.encode}(\mathtt{int256[24]}\ \theta,\ \mathtt{uint256[4]}\ \mathit{featuresWad},\ \mathtt{uint256}\ \mathit{toxicity})\big) \qquad\qquad (44)
```

#### Proposition 8.7: MPS commitment binding

*Statement.* Two different (policy, features, score) triples give different commitments, except with keccak collision probability. An agent that executes a bid more aggressive than its committed band allows fails *verify_mps_adherence*, and its credit score is capped (Theorem 10.2).

*Proof.* Equation (44) hashes a fixed-length ABI encoding of all three inputs, so equal hashes for different inputs are a keccak collision. The adherence check compares the executed aggression with the band limit for the committed toxicity. ∎

#### Mechanized checks for §8.5

*policy_has_24_params_and_bond_dim_4*, *calm_flow_is_low_toxicity_and_herding_is_high*, *commitment_is_deterministic_and_input_bound*, *cached_prefix_commitment_matches_one_shot_abi_encode*, *action_bands_switch_at_45_and_75*, *adherence_caps_bid_aggression_per_band*.

### 8.6 Fixed-point encoding

Every value that reaches Solidity is a wad integer (10¹⁸ = 1). The entropy is first rounded to 10⁻¹², so that native and wasm math libraries cannot disagree in the last bit. It is then clamped to the constant of Equation (45). Everything downstream is integer arithmetic with an explicit truncation order.

```math
\Lambda \;=\; \big\lfloor \ln 4 \cdot 10^{18} \big\rfloor \;=\; 1\,386\,294\,361\,119\,890\,618 \qquad\qquad (45)
```

---

## 9. Market structure: the EntropyRebateHook

### 9.1 Callback lifecycle

Figure 12 shows what the hook does during an outside trader's swap, and later during an agent's backrun.

```mermaid
sequenceDiagram
    autonumber
    participant T as Trader
    participant PM as v4 PoolManager
    participant HK as EntropyRebateHook
    participant REG as ERC8004 ValidationRegistry
    participant V as QAgentMerkleVault

    T->>PM: swap(key, params, hookData)
    PM->>HK: beforeSwap
    HK->>HK: rebalancing vs epoch anchor? fresh attestation?
    HK->>REG: isPrimeHookData(agentId, requestHash)?
    HK-->>PM: fee override (LP part), reserve pips kept in transient storage
    PM->>HK: afterSwap
    HK->>HK: accrue 5% of surge to IL reserve, size backrun to anchor (BackrunSized)
    Note over V,HK: later, in the agent's own transaction
    V->>HK: executeEntropyBackrun(agentId, spend, route + attestation)
    HK->>HK: post attestation if newer, then price from currentEntropyWad
    HK->>PM: unlock: entry swap, exit swap, donate rebate to LPs, take agent share
    HK-->>V: spend + agent share (MevRebated)
```

<p align="center"><em><b>Figure 12.</b> EntropyRebateHook callback lifecycle for an outside swap and a later agent backrun.</em></p>

### 9.2 Integer fee and rebate curves

Let *w* be the attested entropy in wad, and Λ the constant of Equation (45). The hook first computes the collapse ratio *c* of Equation (46), which is 0 for a fully mixed market and 10¹⁸ for a fully collapsed one. It then derives the swap fee *f* in pips, the LP rebate *r* in basis points, and the half fee paid by verified Prime agents, by Equations (47) to (49). Figure 13 plots *f* and *r* against the collapse ratio.

```math
c \;=\; 10^{18} - \Big\lfloor \frac{\min(w, \Lambda)\cdot 10^{18}}{\Lambda} \Big\rfloor \qquad\qquad (46)
```

```math
f \;=\; 500 + \Big\lfloor \frac{9500\, c}{10^{18}} \Big\rfloor \ \text{pips} \qquad\qquad (47)
```

```math
r \;=\; 8000 + \Big\lfloor \frac{1500\, c}{10^{18}} \Big\rfloor \ \text{bps} \qquad\qquad (48)
```

```math
f_{\text{prime}} \;=\; \lfloor f / 2 \rfloor \qquad\qquad (49)
```

```mermaid
xychart-beta
    title "Hook economics vs collapse ratio c = 1 - S/ln 4"
    x-axis "collapse ratio" [0, 0.25, 0.5, 0.75, 1]
    y-axis "fee (bps) and LP rebate (%)" 0 --> 100
    line "dynamic fee, bps" [5, 28.75, 52.5, 76.25, 100]
    line "LP rebate, % of backrun profit" [80, 83.75, 87.5, 91.25, 95]
```

<p align="center"><em><b>Figure 13.</b> Dynamic fee (bps) and LP rebate (% of backrun profit) against the collapse ratio, from Equations (47) and (48).</em></p>

#### Theorem 9.1: Bounds, endpoints and monotonicity

*Statement.* For every attested entropy *w*:

1. the collapse ratio, fee and rebate stay inside the ranges of Equation (50);
2. a fully mixed market (*w* ≥ Λ) gives the base values, and a fully collapsed one (*w* = 0) gives the maximum values, as in Equation (51);
3. the fee and the rebate never decrease as entropy falls.

```math
0 \le c \le 10^{18}, \qquad 500 \le f \le 10\,000, \qquad 8000 \le r \le 9500 \qquad\qquad (50)
```

```math
w \ge \Lambda \;\Rightarrow\; (f, r) = (500,\ 8000), \qquad w = 0 \;\Rightarrow\; (f, r) = (10\,000,\ 9500) \qquad\qquad (51)
```

*Proof.* (1) Clamping *w* at Λ keeps the floored term of Equation (46) between 0 and 10¹⁸, so *c* is too. The floored terms of Equations (47) and (48) then lie between 0 and 9500, and between 0 and 1500. (2) *w* ≥ Λ makes the floored term exactly 10¹⁸, so *c* = 0. *w* = 0 makes it 0, so *c* = 10¹⁸. (3) As *w* grows, the clamped value and its floored ratio can only grow, so *c* can only shrink. *f* and *r* are non-decreasing in *c*, so they never increase with *w*. ∎

Rust (*hook_fees*) and Solidity (*dynamicFeePips*, *computeRebateBps*) do the same operations in the same order. Their equality is checked on every vector row, and fuzzing checks the bounds and monotonicity.

#### Theorem 9.2: Fail-closed pricing

*Statement.*

1. A swap that moves the price back toward the epoch anchor pays a flat 200 pips (100 for Prime agents), whatever the entropy.
2. A swap that moves the price away from the anchor pays the fee of Equation (47) only if the latest attestation is validly signed by the qpuSigner (EIP-712) and at most 300 s old. Otherwise it pays a fallback of 3000 pips.
3. A backrun prices its rebate from the hook's own current entropy, which is Λ (the base rebate) when nothing is fresh. The caller's attestation is only *posted if it is newer*. A caller can therefore make the price newer, but cannot pick an older, calmer or forged one.
4. Malformed, unknown, forged or stale *hookData* pays the full fee and never reverts the swap. Valid *hookData*, meaning the qpuSigner validated that request for that agent within 300 s, pays half.

*Proof.* Each item follows directly from *swapFeePips*, *hasFreshAttestation*, *currentEntropyWad*, *_postIfNewer* and *isPrimeHookData*. The last one decodes into a 256-bit integer before narrowing, so dirty high bits return false instead of reverting, and it wraps the registry read in try/catch. ∎

#### Proposition 9.3: IL reserve

*Statement.* On a dynamic-fee pool, the impermanent-loss reserve takes the share of each swap fee given by Equation (52): 5% of the surge above the base fee, never of the base fee itself. It takes nothing on static-fee pools, where the fee override does not apply. Conservation holds, as Equation (53) states. A top-up is paid only to positions last changed *before* the current attestation epoch, so adding and removing liquidity in one transaction claims nothing.

```math
f_{\mathrm{IL}} \;=\; \Big\lfloor \frac{(f - 500)\cdot 500}{10^4} \Big\rfloor \;\le\; 0.05\,(f - 500) \ \text{pips} \qquad\qquad (52)
```

```math
\text{accrued} \;=\; \text{paid out} \;+\; \text{balance} \qquad\qquad (53)
```

*Proof.* Equation (52) is the code's surge computation. Every accrual and every payout updates the stored reserve by the same amount it moves, which gives Equation (53). The epoch stamp written in *beforeAddLiquidity* is compared in *afterRemoveLiquidity*. ∎

#### Mechanized checks for §9.2

*hook_fees_span_calm_to_collapse_with_integer_truncation*, *swap_fee_charges_the_curve_only_to_imbalancing_swaps*, *ln4_wad_is_the_floor_of_ln4*, *test_HookFees_MatchRustVector*, *test_SwapFee_MatchesRustVector*, *testFuzz_HookFees_MonotoneAndBounded*, *test_RebateHook_ScalesFrom80To95Percent*, *test_Attestation_StaleForgedOrFutureGetsBaseRebate*, *test_Backrun_CannotDodgeThePostedCrashRebate*, *test_BeforeSwap_PricesFromLatestFreshAttestation*, *test_BeforeSwap_RebalancingSwapsPayTheFlatFee*, *test_HookData_ValidatedCommitmentPaysHalf*, *test_HookData_ForgedOrMalformedPaysFullAndNeverReverts*, *testFuzz_IlReserve_InEqualsOutPlusBalance*, *testFuzz_SwapFee_ReserveNeverExceedsTheSurge*, *test_IlReserve_FlashLiquidityClaimsNothing*, *test_IlReserve_StaticFeePoolPaysNoReserve*, *test_IlReserve_NothingAccruesOnCalmOrRebalancingSwaps*.

### 9.3 Closed-form backrun

#### Theorem 9.4: Optimal backrun

*Statement.* A constant-product pool holds reserves *x* and *y*, so its price *p* = *y*/*x* is below an outside price *P*, and gas costs *G* ≥ 0. Buying Δ*x* units of *x* costs the amount in Equation (54) and earns the profit in Equation (55). The unique best trade and its profit are given by Equation (56).

```math
\Delta y(\Delta x) \;=\; \frac{xy}{x - \Delta x} - y \qquad\qquad (54)
```

```math
\Pi(\Delta x) \;=\; P\,\Delta x - \Delta y(\Delta x) - G \qquad\qquad (55)
```

```math
\Delta x^{*} = x - \sqrt{xy/P}, \qquad \Delta y^{*} = \sqrt{xyP} - y, \qquad \Pi^{*} = \big(\sqrt{xP} - \sqrt{y}\big)^2 - G \qquad\qquad (56)
```

Inside one Uniswap v4 tick range with liquidity *L*, the virtual reserves are *x* = *L*/√*p* and *y* = *L*√*p*. Writing *d* for the gap between the square roots of the two prices, Equation (56) becomes Equation (57).

```math
\Delta y^{*} = L\,d, \qquad \Delta x^{*} = \frac{L\,d}{\sqrt{p}\,\sqrt{P}}, \qquad \Pi_{\text{gross}} = \frac{L\,d^2}{\sqrt{p}}, \qquad d = \big|\sqrt{P} - \sqrt{p}\big| \qquad\qquad (57)
```

*Proof.* Differentiating Equation (55) gives Equation (58). The second derivative is negative on the whole range, so the profit has exactly one peak, where the first derivative is zero.

```math
\Pi'(\Delta x) \;=\; P - \frac{xy}{(x - \Delta x)^2}, \qquad \Pi''(\Delta x) \;=\; -\frac{2xy}{(x - \Delta x)^3} \;<\; 0 \qquad\qquad (58)
```

Setting the first derivative to zero gives (*x* − Δ*x*\*)² = *xy*/*P*, which is the first part of Equation (56). Substituting it into Equation (54) gives Δ*y*\*, and into Equation (55) gives Equation (59).

```math
\Pi^{*} + G \;=\; Px - \sqrt{xyP} - \sqrt{xyP} + y \;=\; \big(\sqrt{xP} - \sqrt{y}\big)^2 \qquad\qquad (59)
```

Substituting *x* = *L*/√*p* and *y* = *L*√*p* into Equation (56) gives Equation (57) term by term. The case *p* > *P* is symmetric, with the swap direction reversed. ∎

The implementation (*backrun_plan* in Rust, *backrunPlan* in Solidity) evaluates Equation (57) in integers, with a 256-bit multiply-then-divide matching OpenZeppelin *Math.mulDiv*. Its exactness is tested against big-integer arithmetic, and a slow floating-point version of Equation (56) agrees with it.

#### Theorem 9.5: Individually rational, loss-free split

*Statement.* An executed backrun realizes profit π, which is the USDC received minus the USDC spent, with a rebate *r* between 8000 and 9500 bps (Theorem 9.1). Then:

1. if π ≤ 0, the hook reverts with *NoBackrunProfit*, and with it the whole vault transaction (the leaf is not burned);
2. LPs receive the amount in Equation (60), donated to the entry pool in the same transaction;
3. the agent receives the amount in Equation (61);
4. the vault ends with at least *spend* + *minProfit*, or the transaction reverts (Theorem 7.4).

```math
\text{LPs} \;=\; \Big\lfloor \frac{\pi\, r}{10^4} \Big\rfloor \;\ge\; \lfloor 0.8\,\pi \rfloor \qquad\qquad (60)
```

```math
\text{agent} \;=\; \pi - \Big\lfloor \frac{\pi\, r}{10^4} \Big\rfloor \;\ge\; \pi - 0.95\,\pi \;>\; 0, \quad\text{so}\quad \text{agent} \;\ge\; \lceil 0.05\,\pi \rceil \;\ge\; 1 \qquad\qquad (61)
```

*Proof.* (1) is the explicit check in *unlockCallback*. The EVM reverts every state change, including the leaf burn in the vault. (2) follows from *r* ≥ 8000. (3) follows from *r* ≤ 9500: the agent's share is an integer greater than 0.05π, so it is at least ⌈0.05π⌉, which is at least 1 because π ≥ 1. (4) is the vault's *InsufficientReturn* check. ∎

In an unhooked AMM, the backrun surplus leaves with the searcher, and competitive bidding hands most of it to block builders. Here LPs receive 80% to 95% of it, and more as the market grows more toxic. The agent keeps a strictly positive share and never risks its principal.

#### Mechanized checks for §9.3

*mul_div_matches_exact_256_bit_arithmetic*, *integer_plan_agrees_with_the_spec_reserve_formula*, *rebate_scales_with_collapse_and_gas_can_kill_the_trade*, *test_BackrunPlan_MatchesRustVector*, *test_AfterSwap_SizesTheBackrunBackToTheAnchor*, *test_ExecuteEntropyBackrun_RejectsOutsidersBadRoutesAndLosses*, *test_Integration_UnmetMinProfitRevertsAndKeepsLeaf*, *test_Integration_GenesisBackrunCloneGuillotine*, *test_Create_OpensAProfitableBackrunAtTheSpawnLeafCap*.

---

## 10. The agent economy: metering, credit and survival

### 10.1 Pay-per-call compute over x402

Workers receive no API keys. Every capability is an HTTP route that answers 402 Payment Required until the caller attaches a Hedera USDC payment that the facilitator verifies and settles: **no payment, no work.** Figure 14 shows one paid call, and Table 6 lists the routes and prices.

```mermaid
sequenceDiagram
    autonumber
    participant Wk as Worker (own Hedera wallet)
    participant GW as x402 gateway (:4000)
    participant F as Facilitator
    participant H as Hedera (HTS + HCS)
    participant QC as quantum-core

    Wk->>GW: POST /api/x402/entropy-collapse
    GW-->>Wk: 402 {price 5000 usdc6, payTo, network}
    Wk->>Wk: sign HTS USDC transfer (facilitator is fee payer: 0 HBAR needed)
    Wk->>GW: retry with X-PAYMENT
    GW->>F: verify + settle
    F->>H: transfer executes
    GW->>QC: Lüders query + attestation (qpuSigner, EIP-712)
    QC-->>GW: S, D, toxicity, mpsCommitmentHash, signature
    GW->>H: HCS X402_PAYMENT (or LUDERS_REFUND when dS < 1e-9)
    GW-->>Wk: 200 + signed EntropyAttestation
```

<p align="center"><em><b>Figure 14.</b> An x402 paid call: no payment, no work.</em></p>

<p align="center"><em><b>Table 6.</b> x402 routes and their prices in USDC.</em></p>

| Route | Price (USDC) | Purpose |
|---|---|---|
| /api/x402/heartbeat | 0.0005 | 60 s compute lease |
| /api/x402/gas-sponsor | 0.002 | Ghost Gas: the CEO relays the WOTS+-signed intent and pays the EVM gas |
| /api/x402/entropy-collapse | 0.005 | Lüders query and signed attestation |
| /api/x402/llm | 0.0025 fast · 0.008 frontier | System-2 reasoning |
| /api/x402/pocp-challenge | 0.005 | Proof-of-competence stress test |
| /api/x402/:label/signal | 0.005–0.015 (0.012 in Austerity) | A worker's own signal, sold to anyone |

### 10.2 The two-stage decision pipeline

Stage 1 is the AI proposal. A deterministic System-1 rule model on the MPS bands decides most ticks, and escalates to a paid System-2 LLM only when its confidence is below 0.65 and the ROI gate allows it. Stage 1 **never touches keys**. Stage 2 is a deterministic policy firewall. It admits a *TradeProposal* only if the ROI gate of Equation (62) holds, the bid fits the committed MPS band, the agent's ENS status is ACTIVE, and the spend fits the leaf cap. Here *p*_win is the calibrated chance of success, E[ΔΠ] the expected profit, and the costs are the LLM, risk-query and gas costs. A proposal that fails is logged as HALLUCINATION_BLOCKED and never signed.

```math
p_{\text{win}}\cdot\mathbb{E}[\Delta\Pi] \;>\; 1.5\,\big(c_{\text{llm}} + c_{\text{qpu}} + c_{\text{gas}}\big) \qquad\qquad (62)
```

#### Proposition 10.1: Hallucination containment

*Statement.* Whatever Stage 1 outputs, the set of actions that can execute is the set the firewall admits, intersected with the set the vault admits (Theorem 7.2). A fully adversarial model can at worst make the agent pay for calls it is allowed to make, which the wallet and the ROI gate bound. It cannot sign an action outside its leaf policies.

*Proof.* Only Stage 2 hands an intent to the signer, and only for proposals it admits. The vault then enforces Theorem 7.2 on whatever is signed. ∎

### 10.3 The credit bureau

The bureau scores five factors, each between 0 and 1: profit *P*, utilization *U*, age *A*, MPS adherence *M* and risk *R*. The score is Equation (63), and Table 7 maps scores to tiers.

```math
\text{score} \;=\; \operatorname{clamp}\!\Big(\operatorname{round}\big(300 + 550\,(0.35P + 0.30U + 0.15A + 0.10M + 0.10R)\big),\ 300,\ 850\Big) \qquad\qquad (63)
```

<p align="center"><em><b>Table 7.</b> Credit tiers, revolving lines, APRs and privileges.</em></p>

| Tier | Minimum score | Revolving x402 line | APR | Privileges |
|---|---|---|---|---|
| AAA | 800 | 3.00 USDC | 1.5% | Prime: half v4 fee, RFQ priority, sibling loans, **mitosis** |
| AA | 720 | 1.50 USDC | 4% | Prime |
| B | 620 (start) | 0.50 USDC | 8% | Standard |
| C | 500 | 0.10 USDC | 18% | Secured, forced Austerity |
| D | 300 | revoked | — | Guillotine, ENS DEFAULTED |

#### Theorem 10.2: Score properties

*Statement.*

1. The score always lies between 300 and 850, and malformed factors (outside 0 to 1, or NaN) are rejected rather than clamped.
2. The score never decreases when any factor increases.
3. If the agent broke its committed MPS band, the score is capped by Equation (64), so its tier is at most B *however profitable it is*.
4. A default and a refunded stale signal cost the points in Equation (65).
5. Without a passed 500 ms proof-of-competence challenge, the published score stops one point below any Prime tier (AA or AAA) the agent does not already hold.

```math
\text{score}_{\text{MPS violation}} \;\le\; 720 - 1 \;=\; 719 \qquad\qquad (64)
```

```math
\text{default:}\ \ \min(120,\ \text{score} - 300), \qquad \text{stale signal:}\ \ \min(25,\ \text{score} - 300) \qquad\qquad (65)
```

*Proof.* (1) The weights in Equation (63) are non-negative and add to 1, so the weighted sum lies between 0 and 1 and the score between 300 and 850 even before the clamp. Zod parsing rejects factors out of range. (2) Each weight is non-negative, and rounding and clamping preserve order. (3) The cap is one below the next tier's minimum. (4) Both penalties stop at the 300 floor. (5) *gateUpgrade* caps the new score one below the lowest locked Prime minimum when the challenge has not been passed. ∎

### 10.4 Lending and contagion

Sibling loans charge simple interest by Equation (66) and are repaid by a Hedera scheduled transaction at maturity. If the mirror node still shows the schedule unexecuted 120 s after it expires, the loan has defaulted.

```math
\text{interest} \;=\; \Big\lfloor \frac{\text{outstanding}\cdot\text{aprBps}\cdot t}{10^4 \cdot 31\,536\,000} \Big\rfloor \qquad\qquad (66)
```

#### Theorem 10.3: Bounded contagion

*Statement.* When a borrower defaults owing an amount to a lender, the lender's exposure share σ is given by Equation (67), with σ = 1 if the lender's line is zero. The lender's score falls by the dip in Equation (68) (never below 300), and its spreads tighten by the amount in the same equation. Both grow with exposure and are capped.

```math
\sigma \;=\; \min\!\Big(1,\ \frac{\text{owed}}{\text{lender's line}}\Big) \qquad\qquad (67)
```

```math
\text{score dip} \;=\; \operatorname{round}(60\,\sigma) \;\le\; 60 \ \text{points}, \qquad \text{spread tightening} \;=\; \operatorname{round}(500\,\sigma) \;\le\; 500 \ \text{bps} \qquad\qquad (68)
```

*Proof.* Immediate from *contagion()*, because σ lies between 0 and 1. ∎

The point of the bound is the blast radius: one default can move a lender by at most one bounded step, in proportion to how much of its own line it had lent. Cascades are therefore finite, and they are visible on the HCS tape as CONTAGION messages.

### 10.5 Survival, fitness and the guillotine

A worker's survival mode depends on the ratio of its Hedera operating balance to its seed (Figure 15).

```mermaid
stateDiagram-v2
    [*] --> HOMEOSTASIS: spawned, ratio = 1.0
    APEX_PREDATOR: APEX_PREDATOR (ratio >= 1.2)
    HOMEOSTASIS: HOMEOSTASIS (0.5 <= ratio < 1.2)
    AUSTERITY: AUSTERITY (0.15 <= ratio < 0.5), no LLM spend
    HIBERNATION: HIBERNATION (ratio < 0.15)
    HOMEOSTASIS --> APEX_PREDATOR
    APEX_PREDATOR --> HOMEOSTASIS
    HOMEOSTASIS --> AUSTERITY
    AUSTERITY --> HOMEOSTASIS
    AUSTERITY --> HIBERNATION
    HIBERNATION --> AUSTERITY
```

<p align="center"><em><b>Figure 15.</b> Survival modes by the ratio of operating balance to seed.</em></p>

Fitness is computed over the last 10 epochs by Equation (69). Here μ and σ are the mean and standard deviation of per-epoch returns as shares of the seed *W*₀, and DD is the worst drawdown in the window. The 0.01 floor stops a single x402 fee from looking like risk. Fitness is undefined until a full window exists, which acts as probation. The guillotine fires on tier D, on drawdown above 15% of seed, or on fitness below −0.25, checked in that order.

```math
F \;=\; \frac{\mu}{\sigma + 0.01} \;-\; 0.5\,\mathrm{DD} \qquad\qquad (69)
```

#### Proposition 10.4: Mitosis is self-funded and bounded

*Statement.* An agent divides only when Equation (70) holds. The child's seed *W*₀ comes out of the parent's balance, which stays at least *W*₀. The parent earns a 10% royalty on the child's performance payouts. Live workers never exceed 6.

```math
\text{tier} = \text{AAA}, \qquad \text{balance} \;\ge\; 2\,W_0, \qquad \text{live workers} \;<\; 6 \qquad\qquad (70)
```

*Proof.* *mitosis()* returns no split unless all three conditions hold. After the split the parent holds at least 2*W*₀ − *W*₀ = *W*₀. Spawning checks the same worker cap. ∎

#### Theorem 10.5: Hard spend ceiling and per-worker exposure

*Statement.*

1. *(Budget breaker.)* With *g*_gas and *g*_llm the cumulative external gas and LLM spend in dollars, the daemon enters Eco/Demo mode at the first check where Equation (71) holds.
2. *(Payout bound.)* Each cross-chain payout is at most 0.05 USDC and needs a burned leaf, so Equation (72) bounds what the CEO pays one worker over its lifetime.
3. *(Lifetime outflow.)* The CEO's real-money outflow to a worker is at most its Hedera seed plus that bound. Loans only move money between workers, so they add nothing. Whatever is left at termination is swept back.
4. *(Drawdown at termination.)* If a worker can spend at most δ in one epoch, its drawdown when the guillotine fires is bounded by Equation (73).

```math
\operatorname{round}\big(10^6\, g_{\text{gas}}\big) + \operatorname{round}\big(10^6\, g_{\text{llm}}\big) \;\ge\; 6\,500\,000 \qquad\qquad (71)
```

```math
\text{payouts per worker} \;\le\; 64 \times 0.05 \;=\; 3.20 \ \text{USDC} \qquad\qquad (72)
```

```math
\mathrm{DD}_{\text{at guillotine}} \;\le\; 0.15\,W_0 + \delta \qquad\qquad (73)
```

*Proof.* (1) Equation (71) is *budgetMode*. Comparing whole micro-dollars makes the trip exact at 6.50 USD with no floating-point drift. (2) The clearing desk pays the smaller of the agent's share and the cap per event (*performancePayout*). Events map one-to-one to transaction hash and log index (Theorem 12.1), and the 64-bit leaf bitmap bounds the number of successful executions per vault. (3) Every transfer from the CEO to a worker is either the seed or a payout. (4) Drawdown is checked at every epoch boundary. The first boundary after drawdown passes 15% of seed triggers the guillotine, and between two boundaries the worker spends at most δ. ∎

#### Mechanized checks for §10

The *credit.test.ts* suite (bounds, every tier edge, the B cap), *fitness.test.ts*, *survival.test.ts* (ROI gate, bands), *lending.test.ts* (interest, contagion caps), *mitosis.test.ts* (the breaker trips at exactly 6.50 USD), *pocp.test.ts*, *firewall.test.ts*, *system-one.test.ts* and *payouts.test.ts*.

---

## 11. Identity and revocation: ERC-8004 and ENSv2

Each worker is an ERC-8004 identity (an ERC-721 agent id) on Base Sepolia and an ENSv2 subname *label*.ghostdesk.eth on Ethereum Sepolia, and each points at the other. Table 8 lists the records on the subname.

<p align="center"><em><b>Table 8.</b> ENS text records on each worker's subname.</em></p>

| Record | Standard | Value |
|---|---|---|
| agent-registration[*registry*][*agentId*] | ENSIP-25 | "1": proves the name claims this ERC-8004 identity |
| agent-context, agent-endpoint[a2a] | ENSIP-26 | Agent card and A2A endpoint (/.well-known/agent.json) |
| payment-preference | ENSIP-31 | ERC-7930-encoded Hedera USDC |
| hedera-account | custom | The worker's runtime-minted Hedera account |
| pq-wots-root | custom | The vault's WOTS+ Merkle root |
| credit-score, agent-status | custom | ACTIVE, CLONE_FROZEN, DEFAULTED or TERMINATED |

#### Proposition 11.1: Bidirectional verification

*Statement.* A name is accepted as agent *a* only if (i) its ENSIP-25 record names the deployed registry and *a*, and (ii) the registry's identity *a* lists that name. One-sided claims are rejected, so neither a squatted name nor a squatted identity can impersonate a worker.

*Proof.* The verifier in *ens-fleet* reads both directions and requires both to match. A squatter controls at most one side. ∎

#### Proposition 11.2: Revocation latency

*Statement.* A guillotined or frozen agent is refused by every peer (lender, gateway) within the time in Equation (74) of the revocation being included on chain, where τ_rpc is one RPC round trip.

```math
t_{\text{refused}} \;\le\; 5\ \text{s} \;+\; \tau_{\text{rpc}} \qquad\qquad (74)
```

*Proof.* ENSv2 records carry no TTL, so the peer firewall caches *agent-status* and *credit-score* for at most 5 s before reading them again. ∎

Peer discovery uses *getAllAgents()* on the ERC-8004 registries, filtered by owner and by active status, so no peer list is ever typed into source.

---

## 12. Cross-chain clearing

Rebates are earned on Base Sepolia, and payouts settle in real USDC on Hedera (Figure 16).

```mermaid
sequenceDiagram
    autonumber
    participant HK as EntropyRebateHook (Base)
    participant CD as Clearing desk
    participant DB as SQLite journal
    participant H as Hedera HTS
    participant L as HCS ledger

    loop every epoch
        CD->>HK: eth_getLogs(cursor .. cursor + 199) MevRebated
        loop each event (tx, logIndex)
            CD->>DB: cleared:tx:logIndex ?
            alt already cleared
                DB-->>CD: skip
            else new
                CD->>DB: journal txId under payout:tx:logIndex (before submit)
                CD->>H: transfer min(agent share, 0.05 USDC)
                CD->>L: PERFORMANCE_PAYOUT {evmTx, hederaTx}
                CD->>DB: cleared:tx:logIndex = hederaTx
            end
        end
        CD->>DB: cursor = to + 1
    end
```

<p align="center"><em><b>Figure 16.</b> Cross-chain clearing desk: at-least-once event delivery turned into exactly-once payouts.</em></p>

#### Theorem 12.1: Exactly-once payouts under at-least-once delivery

*Statement.* Identify each *MevRebated* log by the key in Equation (75). Through arbitrary crashes, restarts and duplicate deliveries: (1) at most one Hedera transfer ever executes for a key (safety); and (2) if the daemon eventually runs long enough without crashing, a transfer for the key executes (liveness).

```math
k \;=\; \big(\mathit{txHash},\ \mathit{logIndex}\big) \qquad\qquad (75)
```

*Proof.* (1) *submitOnce* saves the Hedera transaction id under the payout key *before* the first submission. A retry resubmits the *same* id, which the network refuses as a duplicate, and then asks the mirror node how it ended. An id is replaced only after it expired without reaching consensus, and such an id can never execute later. Separately, *clearRebate* skips any key already marked cleared. So for each key at most one transaction id can ever reach consensus. (2) The block cursor advances only after every event in its range is handled. A crash replays the range, giving at-least-once delivery, and (1) turns the replay into a no-op for keys already paid. The 200-block window matches the public RPC's *eth_getLogs* limit, so no poll fails by design. ∎

The same pattern (a natural key, journal first, check before acting) makes account creation (keyed by agent id), subname provisioning, guillotine sweeps and loan schedules idempotent.

---

## 13. Data model

### 13.1 Durable state

Figure 17 shows the daemon's SQLite schema in *data/state.db*.

```mermaid
erDiagram
    AGENTS ||--o| WORKER_ACCOUNTS : "has wallet"
    AGENTS ||--o{ LOANS : "lends"
    AGENTS ||--o{ LOANS : "borrows"
    AGENTS {
        INTEGER agent_id PK
        TEXT label UK
        TEXT genome "AgentGenome JSON"
        TEXT status "ACTIVE, CLONE_FROZEN, DEFAULTED, TERMINATED"
        TEXT vault_root "WOTS+ Merkle root"
        INTEGER next_leaf_index "firewall refuses lower leaves"
        INTEGER credit_score "300..850"
        INTEGER spawned_at
    }
    WORKER_ACCOUNTS {
        INTEGER agent_id PK
        TEXT sealed_key "AES-256-GCM"
        TEXT public_key_der
        TEXT evm_address
        TEXT account_id
        TEXT seed_tx_id
    }
    LOANS {
        TEXT schedule_id PK
        INTEGER lender_agent_id FK
        INTEGER borrower_agent_id FK
        TEXT principal_usdc6
        INTEGER apr_bps
        TEXT amount_due_usdc6
        INTEGER opened_at
        INTEGER maturity
        TEXT state
    }
    JOURNAL {
        TEXT key PK "cleared:tx:log, payout:tx:log, sweep:id, cursors"
        TEXT value
    }
```

<p align="center"><em><b>Figure 17.</b> Entity-relationship diagram of the daemon's durable SQLite state.</em></p>

Money columns hold integer base units stored as text (the *usdc6* columns), never floats. Keys are sealed with AES-256-GCM. No key ever reaches a log, an HCS message, an error or the browser.

### 13.2 The public ledger (HCS)

Every economically meaningful event is a single-chunk (under 1024 bytes) *HcsLedgerMessage*, validated by Zod. The types are GENESIS, SPAWN, X402_PAYMENT, GAS_CREDIT, PERFORMANCE_PAYOUT, CREDIT_UPDATE, POCP_RESULT, LOAN_OPENED, LOAN_REPAID, LOAN_DEFAULTED, CONTAGION, LUDERS_REFUND, HALLUCINATION_BLOCKED, MITOSIS, CLONE_FROZEN, GUILLOTINE and BUDGET_MODE. The web terminal replays the topic from the public mirror node, so anyone can audit the firm's P&L without trusting the daemon.

---

## 14. Verification methodology

### 14.1 Levels of assurance

Table 9 lists the six kinds of evidence we use, from pen-and-paper proof to symbolic execution.

<p align="center"><em><b>Table 9.</b> Levels of assurance used in ghost-desk.</em></p>

| Level | Technique | Used for |
|---|---|---|
| **L1: Pen-and-paper proof** | The theorems in this paper | Every mathematical and protocol claim |
| **L2: Cross-language vectors** | One owner implementation writes JSON vectors that every other language reproduces bit for bit in CI | WOTS+, Merkle, hook fees, swap fees, backrun sizing, EIP-712 attestations, constants |
| **L3: Property-based fuzzing** | Foundry fuzzing over the input space | Fee monotonicity and bounds, IL-reserve conservation, signature bit flips, spend-within-cap bookkeeping |
| **L4: Stateful invariants** | Foundry invariant testing under random call sequences | USDC conservation, the balance-sum identity, finality of burns and freezes, burned leaves recording their intent |
| **L5: Reference-implementation equivalence** | Optimized code checked against a slow, obvious version | Word-level vs bitwise Toeplitz, integer vs float backrun, cached vs one-shot ABI hashing, 256-bit multiply-divide vs exact arithmetic |
| **L6: Symbolic verification (research track)** | Halmos symbolic execution with unbounded inputs | Vault conservation, single execution per leaf, zero balance after guillotine |

### 14.2 Theorem-to-check matrix

Table 10 maps each result to the checks that must pass for any commit to land.

<p align="center"><em><b>Table 10.</b> Theorem-to-check matrix: each result and the mechanized checks that must pass.</em></p>

| Result | Claim | Mechanized checks |
|---|---|---|
| Lemma 6.2 | Toeplitz is 2-universal (linearity) | *toeplitz_is_linear_over_gf2*, *word_level_toeplitz_matches_bitwise_definition* |
| Theorem 6.3 | Extractor fails closed below 384 bits | *fails_closed_on_low_entropy_frames*, *health_tests_reject_a_stuck_pixel_run_and_a_biased_window* |
| Lemma 7.0, Theorem 7.1 | WOTS+ correctness, checksum, Merkle | *wots_sign_verify_roundtrip*, *checksum_digits_cover_extremes*, *every_leaf_proof_reaches_the_root*, *test_WotsVerify_MatchesRustVector* |
| Theorem 7.2 | Policy binding | *test_Verify_RejectsEveryBindingChange*, *test_ExecuteWithWots_RejectsPolicyAndBalanceViolations*, *test_ExecuteWithWots_RejectsTamperedOrForeignIntent* |
| Theorem 7.3 | Clone freeze | *test_CloneReplay_FreezesVault*, *invariant_LeafBurnsAndFreezesAreFinal*, *invariant_BurnedLeavesRecordTheirIntent* |
| Theorem 7.4 | Custody and conservation | *invariant_UsdcIsConserved*, *invariant_AgentBalancesSumToVaultUsdc*, *test_ExecuteWithWots_RevertsWhenTargetReturnsTooLittle* |
| Corollary 7.5 | Guillotine finality | *test_Guillotine_BurnsLeavesAndSweeps* |
| Proposition 8.1 | ρ is valid and 0 < S ≤ ln 4 | *gibbs_state_is_a_valid_density_matrix*, *entropy_bounded_zero_to_ln4* |
| Theorem 8.2 | Klein's inequality and the coherence gap | *klein_inequality_strict_when_coherent*, *uncorrelated_balanced_flow_is_calm_and_herding_raises_the_alert* |
| Theorem 8.5 | Lüders idempotence and the refund SLA | *luders_repeat_measurement_is_idempotent*, *repeated_query_is_a_stale_sla_violation* |
| Proposition 8.7 | MPS binding and bands | *commitment_is_deterministic_and_input_bound*, *action_bands_switch_at_45_and_75*, *adherence_caps_bid_aggression_per_band* |
| Theorem 9.1 | Fee and rebate bounds, monotonicity | *hook_fees_span_calm_to_collapse_with_integer_truncation*, *testFuzz_HookFees_MonotoneAndBounded*, *test_HookFees_MatchRustVector*, *test_RebateHook_ScalesFrom80To95Percent* |
| Theorem 9.2 | Fail-closed pricing | *test_Attestation_StaleForgedOrFutureGetsBaseRebate*, *test_Backrun_CannotDodgeThePostedCrashRebate*, *test_HookData_ForgedOrMalformedPaysFullAndNeverReverts* |
| Proposition 9.3 | IL reserve conservation | *testFuzz_IlReserve_InEqualsOutPlusBalance*, *testFuzz_SwapFee_ReserveNeverExceedsTheSurge*, *test_IlReserve_FlashLiquidityClaimsNothing* |
| Theorem 9.4 | Closed-form backrun | *integer_plan_agrees_with_the_spec_reserve_formula*, *mul_div_matches_exact_256_bit_arithmetic*, *test_BackrunPlan_MatchesRustVector* |
| Theorem 9.5 | Loss-free split | *test_ExecuteEntropyBackrun_RejectsOutsidersBadRoutesAndLosses*, *test_Integration_UnmetMinProfitRevertsAndKeepsLeaf* |
| Theorems 10.2–10.5 | Credit, contagion, breaker | metabolic-core Vitest suites: score bounds, tier edges, the B cap, contagion caps, the breaker at exactly 6.50 USD |
| Theorem 12.1 | Exactly-once payouts | *transfer-once.test.ts*, *payouts.test.ts*, clearing-desk tests in *apps/ceo-daemon* |

### 14.3 Gates

Every commit runs cargo fmt, cargo clippy with warnings as errors, cargo test, forge fmt, forge build, forge test, pnpm typecheck and pnpm test, plus a hygiene scan that fails on any private key or hardcoded address. A theorem whose check fails cannot be merged.

### 14.4 Symbolic verification targets

The vault's three safety properties are stated for symbolic proof with no bound on the inputs. Equation (76) says only the owner can lower the vault's balance. Equation (77) says each leaf executes at most once. Equation (78) says the guillotine leaves a frozen, fully burned, empty vault.

```math
\textbf{(P1)}\quad \forall\,\text{tx}:\ \ \mathit{balance}' \ge \mathit{balance} \ \ \lor\ \ \mathit{sender} = \mathit{owner} \qquad\qquad (76)
```

```math
\textbf{(P2)}\quad \forall\, a, j:\ \ \#\{\text{successful executions of leaf } j \text{ of agent } a\} \le 1 \qquad\qquad (77)
```

```math
\textbf{(P3)}\quad \mathit{guillotine}(a) \;\Longrightarrow\; \mathit{agentUsdcBalance}[a]' = 0 \ \land\ \mathit{frozen}' \ \land\ \mathit{burnedLeaves}' = 2^{64} - 1 \qquad\qquad (78)
```

These are exactly Theorems 7.4, 7.3 and Corollary 7.5. Foundry invariant tests already enforce them under random call sequences. Discharging them with Halmos (task R1) upgrades the evidence from "holds on every explored sequence" to "holds on every sequence".

---

## 15. Security analysis

Table 11 lists each attack we considered, what stops it, and what risk remains.

<p align="center"><em><b>Table 11.</b> Attacks, the mechanism that stops each, and residual risk.</em></p>

| Attack | Mechanism that stops it | Residual risk |
|---|---|---|
| Container clone signs a new intent | Theorem 7.3: freeze at the first divergent signature, then the guillotine | The original intent (at most the leaf cap) still executes, and it is profit-checked |
| Stolen worker Hedera key | The wallet holds only seed and earnings; the guillotine sweeps; ENS revocation within 5 s | Loss is at most that wallet's balance |
| Malicious target contract | The target is committed in the leaf at genesis (Theorem 7.2) | Requires the CEO to commit a bad target |
| Quantum adversary against signatures | Hash-based WOTS+ (Theorem 7.1) | Generic Grover cost of about 2¹²⁸ |
| Weak camera entropy | MCV estimate, health tests and the 384-bit floor (Theorem 6.3) | The lab fallback is public by design: demo only |
| Stale or forged attestation to cheapen rebates | The hook prices from its own latest fresh state (Theorem 9.2) | The rebate tracks the newest posted attestation |
| Forged *hookData* for the Prime discount | Registry lookup with qpuSigner, agent and 300 s freshness; salted request hash | None beyond qpuSigner compromise |
| Flash-liquidity IL-reserve drain | Epoch-stamped positions (Proposition 9.3) | None |
| Resold or repeated signal | Lüders ΔS = 0 refund and a 25-point penalty (Theorem 8.5) | A seller can sell genuinely new queries only |
| Hallucinating or jailbroken model | Stage-2 firewall and leaf policy (Proposition 10.1) | Bounded spend on permitted calls |
| Duplicate event delivery or a crash mid-payout | Exactly-once journal (Theorem 12.1) | None |
| Runaway spend | Breaker at 6.50 USD; at most 6 workers; payout cap (Theorem 10.5) | One in-flight step past the trip |
| Unauthenticated control API (testnet demo) | Fleet cap, one genesis per firm, one-epoch cooldown per chaos route | Annoyance, not loss; production needs authentication |

---

## 16. Limitations and future work

We state limits plainly, because a claim that overstates the build is a bug.

- **Networks.** EVM contracts run on Base Sepolia and ENS on Ethereum Sepolia, both testnets. Hedera payments are designed for mainnet USDC and rehearsed on testnet. The backrun route token is a mock.
- **Classical simulation.** The risk engine is quantum-*inspired* mathematics on a CPU. Its value is that it separates coherence from marginals (Corollary 8.3), not that it uses quantum hardware.
- **Empirical validation of the herding signal.** Theorem 8.2 proves that S(ρ) separates states that prices cannot. It does not prove that real markets produce such states early. A historical replay around the March 2023 USDC depeg is planned (R2). It will measure the lead time of the coherence-gap alert against a realized-volatility alert, and negative results will be published too.
- **MPS parameters** are a fixed, hand-set policy (v1), not a trained model. The commitment scheme is what makes them auditable.
- **Toeplitz seed.** It is public and fixed for reproducibility (see the remark after Theorem 6.3).
- **Leaf exhaustion.** A worker has 64 leaves. Tree rotation, where a reserved leaf signs the next root, is planned (R3).
- **Trust in the qpuSigner.** Attestations are signed, not proved. A zero-knowledge proof of the integer fee path from on-chain inputs (R4) would remove that trust.
- **Control API.** It is unauthenticated for the public demo, and bounded by rate and fleet limits. Anyone who can reach the daemon can spawn agents (up to the fleet cap) and press the chaos buttons, including the clone attack, which freezes a live agent. That is fine on testnet, not for real money.
- **Post-quantum custody stops at the CEO key.** WOTS+ authorizes every worker execution, but the vault's owner is the CEO's secp256k1 key. The guillotine sweeps to it, and it can transfer ownership. The sealed state database (with the photon master seed in it) and the qpuSigner are derived from that key too. An attacker who breaks secp256k1 controls the funds without touching WOTS+. Theorem 7.4 assumes exactly this key stays safe.
- **x402 calls trust the agent id in the request body.** It is not checked against the paying account, so anyone can buy a proof-of-competence challenge for any agent and unlock its Prime tier. Theorem 10.2 (5) holds per challenge, not per payer.
- **System-2 reports its own confidence.** The ROI gate of Equation (62) uses the model's stated confidence as the win probability. Only the MPS band and the leaf's spend cap limit what a misbehaving model can approve (Proposition 10.1).

---

## 17. Conclusion

ghost-desk treats autonomous agents the way a prime broker treats traders. They get capital they did not raise, under limits they cannot exceed, scored on a record they cannot fake, and they are cut off the moment they become a liability. Each limit is a theorem:

- a clone freezes rather than drains;
- a vault's balance cannot be reduced by anyone but its owner;
- entropy sees synchronization that prices cannot;
- LPs keep most of the MEV, and agents never lose principal;
- credit is bounded and tamper-capped;
- every cross-chain payout happens exactly once.

The proofs are short because the mechanisms are small, and each proof is tied to a test that fails if the code drifts from the mathematics.

---

## 18. References

1. A. Hülsing. *W-OTS+: Shorter Signatures for Hash-Based Signature Schemes.* AFRICACRYPT 2013.
2. D. J. Bernstein, A. Hülsing, S. Kölbl, R. Niederhagen, J. Rijneveld, P. Schwabe. *The SPHINCS+ Signature Framework.* ACM CCS 2019.
3. L. K. Grover. *A Fast Quantum Mechanical Algorithm for Database Search.* STOC 1996.
4. G. Brassard, P. Høyer, A. Tapp. *Quantum Cryptanalysis of Hash and Claw-Free Functions.* LATIN 1998.
5. R. Renner. *Security of Quantum Key Distribution.* PhD thesis, ETH Zürich, 2005.
6. M. Tomamichel, C. Schaffner, A. Smith, R. Renner. *Leftover Hashing Against Quantum Side Information.* IEEE Trans. Inf. Theory 57(8), 2011.
7. H. Krawczyk. *LFSR-based Hashing and Authentication.* CRYPTO 1994.
8. NIST SP 800-90B. *Recommendation for the Entropy Sources Used for Random Bit Generation.* 2018.
9. O. Klein. *Zur quantenmechanischen Begründung des zweiten Hauptsatzes der Wärmelehre.* Z. Physik 72, 1931.
10. G. Lüders. *Über die Zustandsänderung durch den Meßprozeß.* Ann. Physik 8, 1951.
11. T. Baumgratz, M. Cramer, M. B. Plenio. *Quantifying Coherence.* Phys. Rev. Lett. 113, 140401, 2014.
12. M. A. Nielsen, I. L. Chuang. *Quantum Computation and Quantum Information.* Cambridge, 2010.
13. R. Orús. *A Practical Introduction to Tensor Networks.* Annals of Physics 349, 2014.
14. H. Adams et al. *Uniswap v4 Core.* Whitepaper, 2024.
15. J. Milionis, C. C. Moallemi, T. Roughgarden, A. L. Zhang. *Automated Market Making and Loss-Versus-Rebalancing.* 2022.
16. ERC-8004: *Trustless Agents.* Ethereum Improvement Proposals.
17. ENSIP-25, ENSIP-26, ENSIP-31; ERC-7930. Ethereum Name Service Improvement Proposals.
18. x402: *HTTP 402 Payment Required for machine payments.* Protocol specification.
19. EIP-712: *Typed Structured Data Hashing and Signing.*

---

## Appendix A: notation

<p align="center"><em><b>Table 12.</b> Notation.</em></p>

| Symbol | Meaning |
|---|---|
| *H* | Market Hamiltonian, a 4 × 4 Hermitian matrix (Equation (24)) |
| ρ | Market density matrix, the Gibbs state of *H*/*b* (Equation (25)) |
| S(ρ) | von Neumann entropy, in nats (Equation (26)) |
| H_Sh | Shannon entropy of the diagonal of ρ (Equation (27)) |
| D(ρ ‖ σ) | Quantum relative entropy; D(ρ ‖ Δ(ρ)) is the coherence gap (Equation (32)) |
| Δ(·) | Dephasing map: keep the diagonal |
| L_P | Lüders update for projector *P* (Equation (37)) |
| Λ | The wad value of ln 4 (Equation (45)) |
| *c*, *f*, *r* | Collapse ratio (wad), dynamic fee (pips), LP rebate (bps) (Equations (46), (47), (48)) |
| *L*, *p*, *P*, *d* | v4 liquidity, pool price, outside price, square-root price gap (Equation (57)) |
| *R*, *L*ⱼ | Vault Merkle root; policy leaf *j* (Equation (15)) |
| *W*₀ | Worker seed capital |
| *k* | Min-entropy of the extractor input given the adversary's side information, in bits |

## Appendix B: parameters

All values live in *packages/shared/src/constants.ts*. The Rust and Solidity copies are pinned to them by tests.

<p align="center"><em><b>Table 13.</b> Parameters, pinned across TypeScript, Rust and Solidity.</em></p>

| Group | Parameter | Value |
|---|---|---|
| WOTS+ | hash size, Winternitz parameter, message digits, checksum digits, chains, leaves | 32 B, 16, 64, 3, 67, 64 |
| Photon | Toeplitz size, min-entropy floor, brightness window, health-test false-positive rate | 256 × 2048, 384 bits, 15 to 240, 2⁻²⁰ |
| Risk | dimension, maximum coupling, alert thresholds, stale-SLA threshold | 4, 2.5, D > 0.25 or S < 0.65, 10⁻⁹ |
| MPS | bond dimension, parameters, band edges | 4, 24, 45 and 75 |
| Hook | fee, rebate, rebalancing fee, stale fallback, IL share, attestation age | 500 to 10,000 pips, 8000 to 9500 bps, 200, 3000, 5% of surge, 300 s |
| Credit | range, start, default, stale signal, MPS cap | 300 to 850, 620, −120, −25, B (at most 719) |
| Metabolic | ROI multiple, fitness window, σ floor, drawdown weight, guillotine | 1.5×, 10 epochs, 0.01, 0.5, F < −0.25 or drawdown > 15% |
| Mitosis | ratio, royalty, tier | 2× seed, 10%, AAA |
| Budget | total, external cap, workers, payout cap | 20 USD, 6.50 USD, 6, 0.05 USD |
| Timing | firewall cache, RFQ window, PoCP deadline, loan term | 5 s, 60 ms, 500 ms, 60 s |

## Appendix C: theorem index

Table 14 links to every result in this paper.

<p align="center"><em><b>Table 14.</b> Index of theorems, lemmas, propositions and corollaries.</em></p>

| # | Result | Section |
|---|---|---|
| 6.1 | [Lemma 6.1: XOR never lowers min-entropy](#lemma-61-xor-never-lowers-min-entropy) | §6.3 |
| 6.2 | [Lemma 6.2: Toeplitz hashing is 2-universal](#lemma-62-toeplitz-hashing-is-2-universal) | §6.3 |
| 6.3 | [Theorem 6.3: Leftover hash bound for Photon Genesis](#theorem-63-leftover-hash-bound-for-photon-genesis) | §6.3 |
| 7.0 | [Lemma 7.0: Checksum domination](#lemma-70-checksum-domination) | §7.3 |
| 7.1 | [Theorem 7.1: One-time unforgeability, post-quantum](#theorem-71-one-time-unforgeability-post-quantum) | §7.3 |
| 7.2 | [Theorem 7.2: Policy binding](#theorem-72-policy-binding) | §7.3 |
| 7.3 | [Theorem 7.3: Deterministic clone freeze](#theorem-73-deterministic-clone-freeze) | §7.3 |
| 7.4 | [Theorem 7.4: Custody: only the owner can reduce a vault's balance](#theorem-74-custody-only-the-owner-can-reduce-a-vaults-balance) | §7.3 |
| 7.5 | [Corollary 7.5: Guillotine finality](#corollary-75-guillotine-finality) | §7.3 |
| 8.1 | [Proposition 8.1: Well-formedness](#proposition-81-well-formedness) | §8.1 |
| 8.2 | [Theorem 8.2: Coherence-gap identity and Klein's inequality](#theorem-82-coherence-gap-identity-and-kleins-inequality) | §8.2 |
| 8.3 | [Corollary 8.3: Dephasing blindness](#corollary-83-dephasing-blindness) | §8.2 |
| 8.4 | [Proposition 8.4: Order dependence](#proposition-84-order-dependence) | §8.3 |
| 8.5 | [Theorem 8.5: Idempotence: repeated queries reveal nothing](#theorem-85-idempotence-repeated-queries-reveal-nothing) | §8.4 |
| 8.6 | [Corollary 8.6: Automatic refund of stale queries](#corollary-86-automatic-refund-of-stale-queries) | §8.4 |
| 8.7 | [Proposition 8.7: MPS commitment binding](#proposition-87-mps-commitment-binding) | §8.5 |
| 9.1 | [Theorem 9.1: Bounds, endpoints and monotonicity](#theorem-91-bounds-endpoints-and-monotonicity) | §9.2 |
| 9.2 | [Theorem 9.2: Fail-closed pricing](#theorem-92-fail-closed-pricing) | §9.2 |
| 9.3 | [Proposition 9.3: IL reserve](#proposition-93-il-reserve) | §9.2 |
| 9.4 | [Theorem 9.4: Optimal backrun](#theorem-94-optimal-backrun) | §9.3 |
| 9.5 | [Theorem 9.5: Individually rational, loss-free split](#theorem-95-individually-rational-loss-free-split) | §9.3 |
| 10.1 | [Proposition 10.1: Hallucination containment](#proposition-101-hallucination-containment) | §10.2 |
| 10.2 | [Theorem 10.2: Score properties](#theorem-102-score-properties) | §10.3 |
| 10.3 | [Theorem 10.3: Bounded contagion](#theorem-103-bounded-contagion) | §10.4 |
| 10.4 | [Proposition 10.4: Mitosis is self-funded and bounded](#proposition-104-mitosis-is-self-funded-and-bounded) | §10.5 |
| 10.5 | [Theorem 10.5: Hard spend ceiling and per-worker exposure](#theorem-105-hard-spend-ceiling-and-per-worker-exposure) | §10.5 |
| 11.1 | [Proposition 11.1: Bidirectional verification](#proposition-111-bidirectional-verification) | §10.5 |
| 11.2 | [Proposition 11.2: Revocation latency](#proposition-112-revocation-latency) | §10.5 |
| 12.1 | [Theorem 12.1: Exactly-once payouts under at-least-once delivery](#theorem-121-exactly-once-payouts-under-at-least-once-delivery) | §10.5 |
