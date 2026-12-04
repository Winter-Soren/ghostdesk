# TASKS.md: milestone graph and lane ownership

Rules: [`AGENTS.md`](AGENTS.md). Spec: `docs/specs/SPEC.md`. Submission deadline: **Dec 10 2026**.
Tick only boxes inside **your own lane section**, in the same PR that lands the work. Lane sections are far apart in this file, so parallel PRs merge without conflicts. Do not add a shared status table.

**Staging** (each phase starts only when the previous gate is green):

| Phase | When | Goal | Gate |
|---|---|---|---|
| **B: Bootstrap** | Dec 4 (now, ~3 h) | Playbook, workspace skeleton, frozen interfaces | Every lane can `pnpm verify` on an empty package |
| **M1: Primitives** | Dec 5–6 | Each lane's core library, fully unit-tested, no network | All named tests in AGENTS.md §5 exist (may be partial) |
| **M2: Integration** | Dec 7–8 | Testnet deploys, cross-lane wiring, one-command demo dry run, external x402 blitz | `scripts/demo-e2e` passes on testnet |
| **M3: Live demo + submission** | Dec 9–10 | LIVE mainnet run, public URLs, evidence, video, README | Demo freeze at **Dec 10 06:00 IST**; after that only `docs:` commits |

Task IDs: `B*` bootstrap · `Q*` dev1 · `C*` dev2 · `H*` dev3 · `E*` dev4. **LIVE** = spends real value, owner-run only.

---

## Ownership map (enforced in review)

| Path | Owner | Notes |
|---|---|---|
| `crates/quantum-core/**`, `apps/qpu-server/**`, `scripts/qpu-*` | dev1 | |
| `packages/contracts/**`, `packages/photon-pq-sdk/**`, `scripts/deploy-*` | dev2 | |
| `packages/hedera-economy/**`, `apps/ceo-daemon/src/workers/**`, `scripts/fleet-*`, `scripts/counterparty.sh` | dev3 | |
| `packages/ens-fleet/**`, `apps/ceo-daemon/**` (not `workers/`), `apps/web/**`, `scripts/demo-*` | dev4 | dev4 owns `apps/ceo-daemon/package.json`. dev3 asks dev4 to add worker deps |
| `packages/shared/src/constants.ts`, `economics.ts` | dev3 | ROI/Sharpe/drawdown math |
| `packages/shared/src/keys.ts`, `env.ts` | dev3 | key derivation + env loader |
| `packages/shared/src/networks.ts`, `deployments.ts` | dev2 | |
| `packages/shared/src/types/qpu.ts`, `vectors/entropy.json` | dev1 | |
| `packages/shared/vectors/wots.json`, `rebate.json`, `attestation.json` | dev2 | `attestation.json` generated with dev1's signer |
| `packages/shared/src/types/events.ts` (WS bus), `types/ens.ts` | dev4 | |
| `packages/shared/src/types/hcs.ts`, `types/x402.ts` | dev3 | |
| `docs/evidence/<lane>.md` | that lane | append-only |
| Root config files | frozen after B2 | changes via `chore:` PR approved by all 4 |

---

## B: Bootstrap (serial, Dec 4)

- [ ] **B1** `chore: init monorepo playbook and task graph`: AGENTS.md, TASKS.md, .gitignore, .env.example *(this commit)*
- [ ] **B2** `chore: scaffold pnpm + cargo workspaces` (dev4): root `package.json` (`verify`, `verify:hygiene`, `test`, `lint`, `typecheck`), `pnpm-workspace.yaml` (`packages/*`, `apps/*`), `turbo.json`, `Cargo.toml` workspace (`crates/*`, `apps/qpu-server`), `rust-toolchain.toml`, `scripts/check-hygiene.sh`. Also an **empty stub for every package and app** listed in the ownership map (`package.json` / `Cargo.toml` / `foundry.toml` plus one passing placeholder test). After this, root files never change. Pin all known deps now (viem 2, @hashgraph/sdk, x402 libs, next 15, tailwind 4, axum, nalgebra, forge-std, v4-core, v4-periphery, OZ 5.1).
  *Done when:* `pnpm verify` is green on a clean clone.
- [ ] **B3** `docs: import spec` (any): move `SPEC.md` and the READMEs into `docs/specs/` (product name BLACKICE / `blackice.eth` everywhere), and note in `docs/decisions/001-stack.md` that the quantum engine is Rust (`cargo`) where the spec said Python.
- [ ] **B4** **Interface freeze** (each lane commits its own file, in parallel, ~1 h; these unblock everyone):
  - [ ] dev1 `docs/specs/qpu-api.md` + `shared/src/types/qpu.ts`: request/response JSON, `S_wad` encoding (uint256, 1e18), EntropyAttestation fields
  - [ ] dev2 `docs/specs/contracts.md` + `contracts/src/interfaces/IBlackiceTypes.sol`: vault/hook/registry external functions, events, EIP-712 domain and typehash for EntropyAttestation
  - [ ] dev3 `docs/specs/x402.md` + `docs/specs/hcs-receipt.schema.json` + `shared/src/{constants,keys,env}.ts`: payment header flow, facilitator calls (verified against current sponsor docs), receipt schema, key-derivation labels
  - [ ] dev4 `docs/specs/ens-records.md` + `shared/src/types/{events,ens}.ts`: ENSIP record set per subname, `agent.json` shape, WebSocket event union
  *Done when:* all four are merged. From then on, a change to any of them needs a `docs:` PR acknowledged by every lane.

---
---

## dev1: `dev1/quantum-core` (Rust quantum engine + QPU server)

### M1: Primitives (`crates/quantum-core`, pure, no I/O)
- [ ] **Q1** `qcore: add hermitian builder and gibbs density matrix`: 4×4 complex H → ρ = e^{−bH}/Z. Validate Hermitian, trace = 1 and PSD within ε.
- [ ] **Q2** `qcore: add von neumann entropy and coherence gap`: S(ρ) by eigendecomposition, Shannon H of the diagonal, D(ρ‖ρ_diag). Tests `entropy_bounded_zero_to_ln4` and `klein_inequality_strict_when_coherent` (proptest).
- [ ] **Q3** `qcore: add luders measurement update`: test `luders_repeat_measurement_is_idempotent`.
- [ ] **Q4** `qcore: export s_wad fixed point and entropy vectors`: the one conversion function f64 → uint256 (1e18). Write `packages/shared/vectors/entropy.json`, test `s_wad_matches_vector_file`. **→ hand off to dev2 (C6)**
- [ ] **Q4a** `qcore: add photon shot-noise toeplitz extractor`: 32×32 green frames → Fano factor, MCV min-entropy, 256×2048 GF(2) Toeplitz → 32-byte `masterSeed`. Fails closed below the min-entropy floor. **→ E8 genesis modal via wasm**
- [ ] **Q4b** `qcore: add keccak wots+ and 64-leaf policy merkle tree`: w=16, L=67, domain-separated chain hash, policy-bound leaves. Write `packages/shared/vectors/wots.json`. **→ hand off to dev2 (C3, C4)**

### M2: Integration (`apps/qpu-server`)
- [ ] **Q5** `qpu: serve entropy and toxicity-shield endpoints`: axum `GET /health`, `POST /v1/entropy`, `POST /v1/toxicity-shield`, shaped exactly as in `qpu-api.md`. Add a p50 latency test (target < 15 ms).
- [ ] **Q6** `qpu: sign entropy attestations with runtime-minted key`: load the key from `$BLACKICE_STATE_DIR` (minted by the CEO at genesis), EIP-712 per `IBlackiceTypes.sol`. Generate `vectors/attestation.json` together with dev2 **→ C6**.
- [ ] **Q7** `qpu: gate paid routes behind x402`: return 402 with payment requirements and verify/settle via the facilitator per `x402.md`. Integration test against a mock facilitator. **← needs H4**
- [ ] **Q8** `qpu: add dockerfile and public deploy`: public HTTPS URL recorded in `docs/evidence/dev1.md`. **→ H7 blitz uses it**

### M3: Live + polish
- [ ] **Q9** `docs: record qpu latency and attestation evidence`: benchmark table plus sample signed attestation verified on-chain (BaseScan link).
- [ ] **Q10** *(stretch)* `qcore: add qaoa multi-hop route scorer`
- [ ] **Q11** *(stretch)* `qpu: add mps risk net with ezkl proof`: only if Q1–Q9 are done.

---
---

## dev2: `dev2/contracts` (Foundry + WOTS+ SDK)

### M1: Primitives
- [ ] **C1** `contracts: scaffold foundry with pinned v4 and oz deps`: solc 0.8.26, remappings, `forge test` green.
- [ ] **C2** `pq-sdk: wrap quantum-core wots and photon via wasm`: no TS re-implementation; the reference is Q4b.
- [ ] **C3** `contracts: add wots+ verifier with sdk cross-vector test`: `test_WotsSignAndVerify_MatchesSdkVector`.
- [ ] **C4** `contracts: add qagent merkle vault with burn bitmap and clone freeze`: `test_CloneReplay_FreezesVaultWithoutTransfer`, `test_Guillotine_BurnsAll64LeavesAndSweeps`.
- [ ] **C5** `contracts: add erc-8004 identity reputation validation registries`

### M2: Integration
- [ ] **C6** `contracts: add entropy-gated rebate hook`: `computeRebateBps` (8000 at ln 4 → 9500 at 0), EIP-712 attestation check (stale or invalid → base rebate), `donate()` to LPs. Tests: `test_RebateHook_ScalesFrom80To95Percent`, `test_Attestation_MatchesQpuVector`. **← needs Q4, Q6**
- [ ] **C7** `contracts: add create2 hook miner and deploy script`: writes `deployments/<chainId>.json`, including the hook's attestor address taken from runtime state.
- [ ] **C8** `deploy: record verified base sepolia deployment`: script output plus explorer-verified sources. **→ all lanes read addresses from here**
- [ ] **C9** `contracts: add end-to-end integration test`: genesis → signed swap → rebate → clone freeze → guillotine.
- [ ] **C10** `pq-sdk: expose photon extractor (Q4a) to the browser`: plus a pre-captured frame fixture. **→ E8**

### M3: Live + polish
- [ ] **C11** `docs: add uniswap feedback and gas report`: `FEEDBACK.md` (mandatory for the Uniswap prize; also submit the form), `forge snapshot` in `docs/evidence/dev2.md`.

---
---

## dev3: `dev3/hedera-economy` (Hedera fleet, x402, HCS, workers)

### M1: Primitives (Hedera **testnet**)
- [ ] **H1** `hedera: provision worker fleet from ceo account`: CEO client from env. Idempotently create the arb/vol/degen/qpu accounts with `keys.ts`-derived keys, associate USDC, fund from CEO, write `$BLACKICE_STATE_DIR/fleet.json`. Unit test with a mocked SDK. Second run creates nothing.
- [ ] **H2** `hedera: publish schema-validated receipts to hcs`: create the topic if absent (ID kept in state, never env). Reject receipts that fail `hcs-receipt.schema.json`.
- [ ] **H3** `hedera: poll mirror node for receipts`
- [ ] **H4** `hedera: add x402 client and middleware`: auto-paying fetch plus server middleware. First $0.005 arb → mock-qpu payment, with the testnet HashScan link in `docs/evidence/dev3.md`. **→ Q7**
- [ ] **H5** `shared: add roi gate and sharpe drawdown math`: `economics.ts` with tests (κ = 1.5 hurdle, 10-epoch Sharpe, 15% drawdown guillotine).

### M2: Integration
- [ ] **H6** `workers: add base worker with roi gate`: holds WOTS leaf index, x402 client, HCS logger.
- [ ] **H7** `workers: add arb vol and degen strategies`: arb pays QPU then swaps through the hook (via C8 addresses), vol serves the paid API, degen is tuned to breach drawdown under the whale shock.
- [ ] **H8** `hedera: add hts micro-swap executor`: SaucerSwap if verified, otherwise plain HTS transfers (decision record).
- [ ] **H9** **LIVE** `hedera: switch fleet to mainnet and fund`: ~$12 budget per spec, owner-run, with the balance check `scripts/fleet-status.ts`.
- [ ] **H10** `scripts: add external counterparty x402 script`: `scripts/counterparty.sh <url>`. Run the Discord blitz Dec 7–8 and log every external payment in `docs/evidence/dev3.md`.

### M3: Live + polish
- [ ] **H11** `docs: record hashscan evidence for x402 and hcs`: every claimed tx linked.

---
---

## dev4: `dev4/ens-ceo-ui` (ENS fleet, CEO daemon, web)

### M1: Primitives
- [ ] **E1** `ens: add sepolia client and subname manager`: verify the ENSv2 deployment status first (decision record). Create `ceo/qpu/arb/vol/degen.blackice.eth` with the record set from `ens-records.md` in one multicall. Idempotent.
- [ ] **E2** `ens: add guillotine revoke tombstone and respawn`: revoke records, tombstone text, mint `gen<k+1>` subname.
- [ ] **E3** `ens: add bidirectional ensip-25 and erc-8004 verifier`
- [ ] **E4** `web: scaffold single-viewport trading floor on mock events`: Next 15 + Tailwind 4, 4-quadrant `h-screen` grid fed by a mock stream typed from `types/events.ts`.

### M2: Integration
- [ ] **E5** `ceo: add server websocket bus and genesis`: Express + WS on `CEO_DAEMON_PORT`. Genesis mints worker keys into state, then calls H1, E1 and C7 in order.
- [ ] **E6** `ceo: add 60s epoch loop with guillotine`: reads HCS P&L (H3), applies `economics.ts`, fires via E2 plus the vault guillotine (C4).
- [ ] **E7** `ceo: add chaos controller for whale and clone attacks`
- [ ] **E8** `web: wire panels to live ceo stream`: AgentNetworkCanvas, EntropyChartPanel, HcsWallStreetTape, EnsInspectorDrawer, ChaosControlBar, PhotonGenesisModal (C10, with pre-captured-frame fallback). Every tx renders an explorer link.
- [ ] **E9** `web: serve well-known agent.json per subname`
- [ ] **E10** `scripts: add one-command demo-e2e dry run`: genesis → profitable cycle → whale → guillotine → gen2 → clone freeze. Exit non-zero on any failed step. **Gate for M2.**

### M3: Live + polish
- [ ] **E11** `web: deploy to vercel against public ceo and qpu urls`
- [ ] **E12** `docs: write final readme ai disclosure and demo script`: README claims match the build. Add `AI_DISCLOSURE.md` and a 3:15 video script. Record the human-voiced video plus a backup recording.

---
---

## Handoffs

| From → To | What | By |
|---|---|---|
| all → all | B4 frozen specs + shared types | Dec 4 end |
| dev1 → dev2 | `vectors/entropy.json` (Q4), `vectors/wots.json` (Q4b), attestation key format + `vectors/attestation.json` (Q6) | Dec 6 / Dec 7 AM |
| dev2 → dev1, dev3, dev4 | `deployments/84532.json` (C8), WOTS/photon wasm bindings (C2, C10) | Dec 7 |
| dev3 → dev1 | x402 middleware contract + mock facilitator (H4) | Dec 6 |
| dev3 → dev4 | `provisionFleet()` (H1), HCS poller (H3), `economics.ts` (H5) | Dec 6 |
| dev4 → dev3 | ceo-daemon deps added on request, WS event emitter API | Dec 7 |
| dev1 → dev3 | public QPU URL (Q8) for the counterparty blitz | Dec 7 |

## If time runs short (cut in this order)

1. Q11 EZKL/MPS → 2. Q10 QAOA → 3. H8 SaucerSwap (keep HTS transfers) → 4. C5 Validation registry (keep Identity) → 5. C10 live webcam (keep pre-captured frame) → 6. H9 mainnet (stay testnet, say so honestly).
**Never cut:** the 3-secret bootstrap, a real x402 payment, the v4 rebate hook, the ENS guillotine + gen2 respawn, `demo-e2e`.
