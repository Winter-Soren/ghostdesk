// WasmQuantumCore: IQuantumCore backed by crates/quantum-core compiled to wasm.
// Untrusted input is parsed here with the shared schemas, then handed to Rust as fixed-size bytes.
import {
  Address,
  AgentId,
  Bytes32,
  Hex,
  LeafIndex,
  MarketState,
  MpsAction,
  QUANTUM,
  Uint,
  UnixSeconds,
  WOTS,
  type EntropyReport,
  type IQuantumCore,
  type LudersReport,
  type LeafPolicy,
  type Matrix4,
  type MpsFeatures,
  type SwapDirection,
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
const DIM = QUANTUM.DIM;
/** Inverse of `flatten`: 32 row-major f64 → 4×4 of [re, im]. */
const unflatten = (v: ArrayLike<number>): [number, number][][] =>
  Array.from({ length: DIM }, (_, i) => Array.from({ length: DIM }, (_, j): [number, number] => [v[2 * (i * DIM + j)] ?? 0, v[2 * (i * DIM + j) + 1] ?? 0]));
const four = (v: ArrayLike<number>): [number, number, number, number] => [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0];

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
  rho: unflatten(r.rho),
  eigenvalues: four(r.eigenvalues),
  entropy: r.entropy,
  shannon: r.shannon,
  coherenceGap: r.coherenceGap,
  entropyWad: r.entropyWad,
  relativeEntWad: r.relativeEntWad,
  preCrashAlert: r.preCrashAlert,
  collapseRatioWad: r.collapseRatioWad,
  dynamicFeePips: r.dynamicFeePips,
  primeFeePips: r.primeFeePips,
  rebateBps: r.rebateBps,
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

  async marketEntropy(market: MarketState) {
    const m = MarketState.parse(market);
    const report = this.wasm.marketEntropy(
      Float64Array.from(m.poolImbalances),
      Float64Array.from(m.orderFlowCorr.flat()),
      Float64Array.from(m.orderFlowPhase.flat()),
      m.liquidityTempB,
    );
    return take(report, readReport);
  }

  async ludersCollapse(rho: Matrix4, projector: Matrix4): Promise<LudersReport> {
    const q = take(this.wasm.ludersQuery(flatten(rho), flatten(projector)), (q) => ({
      rhoPost: q.rhoPost,
      probability: q.probability,
      entropyBefore: q.entropyBefore,
      deltaS: q.deltaS,
      isStaleSlaViolation: q.isStaleSlaViolation,
    }));
    const after = take(this.wasm.analyzeDensity(q.rhoPost), readReport);
    const { rhoPost: _, ...revealed } = q;
    return { ...after, ...revealed };
  }

  async swapFee(attestedEntropyWad: string | null, direction: SwapDirection, prime: boolean) {
    const wad = attestedEntropyWad === null ? undefined : Uint.parse(attestedEntropyWad);
    return take(this.wasm.swapFee(wad, direction === "REBALANCING", prime), (f) => ({ feePips: f.feePips, ilReservePips: f.ilReservePips }));
  }

  async mpsRisk(f: MpsFeatures) {
    const features = Float64Array.of(f.swapSizeNorm, f.poolImbalance, f.entropy, f.coherenceGap);
    return take(this.wasm.mpsRisk(features), (r) => ({
      toxicityScore: r.toxicityScore,
      recommendedAction: MpsAction.parse(r.recommendedAction),
      mpsCommitmentHash: r.mpsCommitmentHash as Hex,
    }));
  }

  async verifyMpsAdherence(toxicityScore: number, executedBidAggression: number) {
    // Rust takes u8: anything that is not a 0..100 integer would wrap, so it fails closed here.
    if (!Number.isInteger(toxicityScore) || toxicityScore < 0 || toxicityScore > QUANTUM.TOXICITY_MAX) return false;
    return this.wasm.verifyMpsAdherence(toxicityScore, executedBidAggression);
  }

  async extractPhotonSeed(samples: Uint8Array) {
    return take(this.wasm.extractPhotonSeed(samples), (s) => ({
      masterSeed: s.masterSeed as Hex,
      fanoFactor: s.fanoFactor,
      minEntropyBits: s.minEntropyBits,
      frameCount: s.frameCount,
      meanBrightness: s.meanBrightness,
      histogram: Array.from(s.histogram),
    }));
  }

  async labCmosFrames() {
    return this.wasm.labCmosFrames();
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
