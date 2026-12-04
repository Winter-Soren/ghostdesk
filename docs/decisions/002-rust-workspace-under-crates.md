# 002: Rust workspace lives under `crates/`

**Date:** 2026-12-05 · **Status:** accepted

## Context

The repo is polyglot: TypeScript (pnpm), Solidity (Foundry), Rust (cargo), and possibly Python later. M0 put the cargo workspace manifest (`Cargo.toml`, `Cargo.lock`) and its `target/` build dir at the repo root, next to the pnpm workspace files. Contributors in other languages then see Rust tooling at the top level.

## Decision

- The cargo workspace root is `crates/`: `crates/Cargo.toml`, `crates/Cargo.lock`, and `crates/target/` (gitignored).
- Workspace members are listed by name (`members = ["quantum-core"]`), not by a `*` glob, so `target/` is never matched as a member.
- Run cargo from `crates/` (`cd crates && cargo test --workspace`).
- The repo root holds only repo-wide files: docs, env, hygiene, and the pnpm workspace that spans `packages/*` and `apps/*`.
- Every other toolchain follows the same rule: Foundry stays in `packages/contracts/` (its `foundry.toml` lives there), and any Python service gets its own folder with its own `pyproject.toml`.

## Consequences

- Crate paths are unchanged (`crates/quantum-core`), so the ownership table and lane paths stay valid.
- `wots.rs` resolves the test vector from `CARGO_MANIFEST_DIR` (the crate dir), so that path is unchanged.
- The §6 gate and the README quickstart now `cd crates` first.
