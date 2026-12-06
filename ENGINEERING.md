# ENGINEERING.md: how ghost-desk code is written

[*AGENTS.md*](AGENTS.md) says **what** you may change and **how it lands** (lanes, commits, gates). This file says **what good code looks like here**. Read both before your first commit. Reviewers, human or AI, use the checklist in §6 to accept or reject a change.

---

## 1. Why the inside matters

A cabinet maker sands the back of the drawer even though nobody will see it. Our judges will see the terminal UI, the Photon Genesis animation and the rebate on Base Sepolia. They will also open *wots.rs*, *EntropyRebateHook.sol* and *WorkerRuntime*. The inside of ghost-desk should hold up as well as the outside: someone who opens any file should be able to trust it, follow it, and change it safely.

## 2. What "beautiful" means in this repo

Six properties, in priority order. When two conflict, the higher one wins.

1. **Correct, and provably so.** Every piece of math or money logic has a test that would fail if it were wrong. Cross-language contracts are pinned by shared vectors (*wots-test-vector.json*, constants tests), not by trust.
2. **Safe by construction.** Invalid states can't be represented: Zod at every I/O edge, Rust enums and *Result*, Solidity custom errors. Secrets never reach logs, HCS, the browser, or a panic message. Fail closed, fail loud (AGENTS.md §3.8).
3. **Obvious.** A new teammate understands a function in one pass. Names come from the domain (*coherenceGap*, *nextLeafIndex*, *guillotine*), not from the implementation (*data2*, *helper*, *mgr*).
4. **Small.** The least code that fully solves the problem. No speculative options, wrappers or "for later" layers. Deleting code is a feature.
5. **Consistent.** One way to do each thing, repo-wide. Each fact lives in one place and everything else imports it (AGENTS.md §1).
6. **Fast where it counts.** Measure first, then optimize only the hot path, and keep the slow, obvious version as the test reference (see *photon.rs*).

## 3. Architecture principles we actually use

- **Functional core, imperative shell.** Pure logic (quantum math, credit scoring, ROI gate, rebate curve) takes values and returns values, with no I/O, clock or randomness. Network, SQLite, Hedera and EVM calls live in thin shells at the edges. *crates/quantum-core* is the model: pure math with no I/O.
- **Ports and adapters.** Code that talks to the outside world goes through an interface with a real and a fake implementation. *IQuantumCore* + *MockQuantumCore* is the template; do the same for the Hedera client, ENS registrar, x402 facilitator and RPC. Tests use the fake; nothing in the core imports an SDK.
- **Dependency direction.** *shared* ← libraries (*quantum-core*, *metabolic-core*, *hedera-economy*, *ens-fleet*) ← apps (*ceo-daemon*, *web*). Never import upward or sideways between apps. No cycles.
- **Parse, don't validate.** Turn untrusted input (HTTP body, HCS message, env, JSON file, contract event) into a typed value once, at the boundary, and pass only typed values inward.
- **Idempotent by default.** Anything that can be retried is safe to repeat: account creation, subname provisioning, payouts, event handlers. Key side effects by a natural id (EVM tx hash + log index, Hedera tx id, *agentId*) and check before acting. Event listeners are at-least-once, so handlers must tolerate duplicates.
- **Inject time, randomness and config.** Pass a clock, an RNG/seed and a config object in; never call *Date.now()*, *Math.random()* or *process.env* deep inside logic.
- **Money is an integer.** Value that moves (USDC, HBAR, wad) is stored and computed as integer base units: *bigint* in TS, *u128*/*U256* in Rust, *uint256* in Solidity. Floating-point USD is only for estimates and display (gas/LLM cost telemetry, the budget breaker's running estimate). Name the unit in the identifier (*spendAmountUsdc6*, *entropyWad*, *gasUsdEstimate*).
- **Scale by state, not by code.** One parametric *WorkerRuntime* driven by *AgentGenome* (AGENTS.md §3.2). Adding a strategy is a data change, not a new class. Handlers are stateless; durable state lives in SQLite or on chain.

## 4. Language standards

### All languages
- Functions do one thing and fit on a screen. More than ~3 levels of nesting means the function should be split, or should return early.
- Comments explain **why** (an invariant, a spec reference, a non-obvious trade-off), never **what** the next line does. Cite specs where they apply (*NIST SP 800-90B §6.3.1*, *ENSIP-25*).
- Errors carry context: what failed, which input, what to do next. Never swallow an error; never *catch {}*.
- No dead code, commented-out code, *TODO* without a task ID, or debug prints in commits.
- Shortcuts are allowed when they're labelled: *// shortcut: \<limit\>, \<when to upgrade\>*.
- A dependency must earn its place: it's maintained, widely used, and saves real code. Note it in the PR body (AGENTS.md §8).

### Rust (*crates/*)
- *cargo fmt* + *clippy -D warnings* clean. Edition 2024.
- Library code returns *Result\<T, DomainError\>* with a typed error enum; no *unwrap*/*expect*/*panic!* outside tests and proven-unreachable invariants (comment why).
- Prefer fixed-size arrays and stack data on hot paths; allocate once and reuse. *unsafe* is not allowed.
- Public items have a one-line /// doc stating units and invariants. Constants pinned to *packages/shared/src/constants.ts* by a test.
- Must compile for *wasm32-unknown-unknown*; gate native-only code (threads, fs) with *cfg*.

### TypeScript (*packages/*, *apps/*)
- *strict* on. No *any*, no non-null ! unless an invariant is commented. Types come from *z.infer* of the shared schemas, never hand-copied (AGENTS.md §1).
- *async*/*await* with explicit timeouts and bounded retries (exponential backoff + jitter) on every network call. Never leave a floating promise.
- Errors are *Error* subclasses with a *code*; log structured objects, never secrets.
- Modules export a small, named surface. No default exports, no barrel files that re-export the world.
- Tests with Vitest, deterministic: fake clock, seeded data, mocked SDKs.

### Solidity (*packages/contracts/*)
- Checks → effects → interactions; *ReentrancyGuard* on any function that moves tokens after a state change.
- Custom errors (not revert strings), events for every state change that off-chain code reads, NatSpec on every external function.
- *immutable*/*constant* for configuration; no magic numbers; addresses only from constructor args written by *Deploy.s.sol*.
- Foundry unit + fuzz tests for every external function, plus invariant tests for vault balances and leaf burns. Run *forge fmt*.

### Web (*apps/web/*)
- Server components by default; *"use client"* only where interaction needs it.
- Every async view has loading, empty and error states. Accessible by default: semantic elements, labels, keyboard focus, sufficient contrast.
- The browser never sees keys or secrets; it talks only to *ceo-daemon* and public RPC.

### Python (only if a lane adds it)
- Own folder with its own *pyproject.toml* (decision 002). *ruff* + *mypy --strict*, *pytest*, typed dataclasses or Pydantic at boundaries.

## 5. Tests that earn trust

- Name tests for the behaviour they prove (*luders_repeat_measurement_is_idempotent*), not the function they call.
- Each test is deterministic and independent. Use a fixed public seed, never a real key.
- Test the edges: zero, max, empty, duplicate, out-of-range, replay, malformed input. For money and crypto, also test "rejects" paths.
- An optimized implementation keeps the simple reference version in its tests and asserts both agree.
- Bug fixes start with a failing test that reproduces the bug.

## 6. Review checklist (definition of done)

A change is ready when every answer is yes:

- [ ] Does it do exactly what the task asked, with nothing speculative added?
- [ ] Is every new branch of logic covered by a test, including failure paths?
- [ ] Is untrusted input parsed into a typed value at the boundary?
- [ ] Are units explicit, and money held as integer base units?
- [ ] Can it be retried safely (idempotent), and does it time out?
- [ ] Are secrets absent from logs, errors, events and the browser?
- [ ] Does each value come from its single source of truth (constants, schemas, *deployments.json*)?
- [ ] Would a teammate understand each function in one read? Are names from the domain?
- [ ] Is anything here duplicated elsewhere that could be reused instead?
- [ ] Do the §6 gates in AGENTS.md pass, and does the README reflect the change?

## Craft Review Prompt

> **Craft Review Prompt (run before every commit, human or AI):**
> "Re-read the staged diff (*git diff --staged*) as a senior reviewer who has to maintain it. Against ENGINEERING.md: (1) list any code that is not needed to solve the task and remove it; (2) find every input crossing a trust boundary and confirm it is parsed and typed; (3) check that money and crypto values are integer base units with explicit names, and that nothing secret can be logged; (4) confirm every new behaviour and failure path has a deterministic test; (5) rename anything a newcomer wouldn't understand in one read; (6) answer every item in the §6 checklist with yes, or fix it before committing."
