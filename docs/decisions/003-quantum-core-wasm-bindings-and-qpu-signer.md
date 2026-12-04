# 003: quantum-core ships as one wasm build; qpuSigner uses EIP-712

**Date:** 2026-12-05 · **Status:** accepted

## Context

M1.5 asked for two bindings of `crates/quantum-core`: `wasm-pack` for the browser and `napi-rs` for Node. M1.6 asked for a qpuSigner that signs `(entropyWad, relativeEntWad, toxicityScore, mpsCommitmentHash, timestamp)`, but the EIP-712 domain it signs under belongs to `EntropyRebateHook` (M2.5), which isn't written yet.

## Decision

**One wasm build, no napi-rs.**
- The bindings live in `crates/quantum-core/src/wasm.rs`, behind the cargo feature `wasm`. Without that feature the crate is still pure Rust with no JS dependency.
- `wasm-pack --target web` produces one module. It runs in the browser (fetched by the bundler) and in Node (bytes read from disk and passed to `initSync`).
- Measured in Node 22 on an Apple M4: entropy 4 µs, 64-leaf vault build 13 ms single-threaded, WOTS+ verify 0.085 ms. The daemon builds a vault once per agent spawn, so native threads would save about 11 ms per spawn. That is not worth a per-platform `.node` binary that every teammate would have to build. TASKS.md already listed napi as the first binding to cut.

**A new TS package, `packages/quantum-core` (`@ghostdesk/quantum-core`), owned by dev1.**
- `WasmQuantumCore implements IQuantumCore`. Input is parsed with the shared schemas before it reaches Rust: hex lengths, `agentId ≤ u32`, `leafIndex`, `uint128` spend. Rust receives fixed-size bytes and checks only lengths.
- Entry points:
  - `@ghostdesk/quantum-core` resolves to `src/node.ts` in Node and to `src/browser.ts` under the `browser` export condition. Both export `loadQuantumCore(): Promise<IQuantumCore>`.
  - `@ghostdesk/quantum-core/qpu-signer` is server-only, so the browser bundle never contains key-handling code.
- The generated `wasm/` output (about 124 KB) is committed, so TS-only lanes need no Rust toolchain.
  - Run `pnpm --filter @ghostdesk/quantum-core build:wasm` after any Rust change.
  - Staleness is caught by `core.test.ts`: the wasm build must reproduce the native `wots-test-vector.json` byte for byte.

**qpuSigner (M1.6): dev1 proposes the EIP-712 domain, dev2 mirrors it.**
- The key is `keccak256(abi.encodePacked(CEO_EVM_PRIVATE_KEY, "GHOSTDESK_QPU_SIGNER"))`, matching `PROJECT.QPU_SIGNER_TAG`.
- Domain: `name = "GhostDesk EntropyRebateHook"`, `version = "1"`. `chainId` and `verifyingContract` (the hook) come from `deployments.json`.
- Struct: `EntropyAttestation(uint256 entropyWad,uint256 relativeEntWad,uint8 toxicityScore,bytes32 mpsCommitmentHash,uint64 timestamp)`.
- `createQpuSigner(core, config).attest(report, market, timestamp)` runs the MPS on the same entropy it signs, so the commitment binds the numbers. It returns a schema-valid `EntropyAttestation`.
- `qpu-signer.test.ts` writes `packages/quantum-core/qpu-attestation-test-vector.json`. It uses a public test key, and an independent recomputation with `cast` produced the same digest.
- The HTTP route is not part of this package. `/api/x402/entropy-collapse` (M3.4, mounted in ceo-daemon) calls `attest`, behind payment.

## Consequences

- dev2 (M2.5): `EntropyRebateHook` uses this domain and struct, and a forge test reproduces `digest` and `qpuSigner` from the vector. If the contract needs a different shape, change `qpu-signer.ts` and its vector first, in one commit (AGENTS.md §1).
- dev4: `apps/ceo-daemon` and `apps/web` replace `MockQuantumCore` with `await loadQuantumCore()`. Next.js needs `transpilePackages: ["@ghostdesk/quantum-core", "@ghostdesk/shared"]`.
- `viem` enters the repo here. dev2 and dev4 need it anyway.
