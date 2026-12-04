// WasmQuantumCore: IQuantumCore backed by crates/quantum-core compiled to wasm.
// Untrusted input is parsed here with the shared schemas, then handed to Rust as fixed-size bytes.
import {
  Address,
  AgentId,
  Bytes32,
  Hex,
  LeafIndex,
  Uint,
  UnixSeconds,
  WOTS,
  type EntropyReport,
  type IQuantumCore,
  type LeafPolicy,
  type Matrix4,
  type MpsFeatures,
  type WotsSignature,
} from "@ghostdesk/shared";
import { concat, hexToBytes, numberToBytes } from "viem";
import type * as Bindings from "../wasm/quantum_core.js";

/** Rust takes `agentId` as u32; a larger number would silently wrap at the wasm boundary. */
const AgentIdU32 = AgentId.max(0xffff_ffff);

type Owned = { free(): void };
/** Copies a wasm-owned result into plain JS and frees the Rust allocation. */
function take<T extends Owned, R>(owned: T, read: (o: T) => R): R {
  try {
    return read(owned);
  } finally {
    owned.free();
  }
}

const bytes32 = (value: string) => hexToBytes(Bytes32.parse(value));
const agent = (id: number) => AgentIdU32.parse(id);
const flatten = (m: Matrix4) => Float64Array.from(m.flat(2));

/** 44 bytes: uint128 maxSpendUsdc ‖ address allowedTarget ‖ uint64 expiry (matches `wasm.rs`). */
export function packPolicy(p: LeafPolicy): Uint8Array {
  return concat([
    numberToBytes(BigInt(Uint.parse(p.maxSpendUsdc)), { size: 16 }),
    hexToBytes(Address.parse(p.allowedTarget)),
    numberToBytes(UnixSeconds.parse(p.expiry), { size: 8 }),
  ]);
}

function packPolicies(policies: LeafPolicy[]): Uint8Array {
  if (policies.length !== WOTS.LEAVES) throw new Error(`wots: need ${WOTS.LEAVES} policies, got ${policies.length}`);
  return concat(policies.map(packPolicy));
}

const readReport = (r: Bindings.EntropyReport): EntropyReport => ({
  entropy: r.entropy,
  shannon: r.shannon,
  coherenceGap: r.coherenceGap,
  entropyWad: r.entropyWad,
  relativeEntWad: r.relativeEntWad,
});

const readSignature = (s: Bindings.WotsSignature): WotsSignature => ({
  signature: s.signature as Hex,
  proof: s.proof as Hex[],
});

export class WasmQuantumCore implements IQuantumCore {
  constructor(private readonly wasm: typeof Bindings) {}

  async entropy(hamiltonian: Matrix4, beta: number) {
    return take(this.wasm.entropy(flatten(hamiltonian), beta), readReport);
  }

  async ludersCollapse(hamiltonian: Matrix4, beta: number, projector: Matrix4) {
    return take(this.wasm.ludersCollapse(flatten(hamiltonian), beta, flatten(projector)), readReport);
  }

  async mpsRisk(f: MpsFeatures) {
    const features = Float64Array.of(f.swapSizeNorm, f.poolImbalance, f.entropy, f.coherenceGap);
    return take(this.wasm.mpsRisk(features), (r) => ({
      toxicityScore: r.toxicityScore,
      mpsCommitmentHash: r.mpsCommitmentHash as Hex,
    }));
  }

  async extractPhotonSeed(samples: Uint8Array) {
    return take(this.wasm.extractPhotonSeed(samples), (s) => ({
      masterSeed: s.masterSeed as Hex,
      fanoFactor: s.fanoFactor,
      minEntropyBits: s.minEntropyBits,
    }));
  }

  async buildWotsVault(masterSeed: Hex, agentId: number, policies: LeafPolicy[]) {
    const vault = this.wasm.buildWotsVault(bytes32(masterSeed), agent(agentId), packPolicies(policies));
    return take(vault, (v) => ({ root: v.root as Hex, leaves: v.leaves as Hex[] }));
  }

  async wotsSign(masterSeed: Hex, agentId: number, policies: LeafPolicy[], leafIndex: number, message: Hex) {
    const sig = this.wasm.wotsSign(
      bytes32(masterSeed),
      agent(agentId),
      packPolicies(policies),
      LeafIndex.parse(leafIndex),
      bytes32(message),
    );
    return take(sig, readSignature);
  }

  async wotsVerify(root: Hex, agentId: number, leafIndex: number, policy: LeafPolicy, message: Hex, sig: WotsSignature) {
    if (sig.proof.length !== WOTS.TREE_HEIGHT) return false;
    return this.wasm.wotsVerify(
      bytes32(root),
      agent(agentId),
      LeafIndex.parse(leafIndex),
      packPolicy(policy),
      bytes32(message),
      hexToBytes(Hex.parse(sig.signature)),
      concat(sig.proof.map(bytes32)),
    );
  }
}
