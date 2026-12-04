// IQuantumCore: the TS face of crates/quantum-core. dev1's wasm/napi bindings implement it (M1.5);
// until then MockQuantumCore lets dev3/dev4 build against stable, deterministic outputs.
import { PHOTON, QUANTUM, WOTS } from "./constants";
import type { EntropyReport, Hex } from "./schemas";

/** [re, im] */
export type Complex = readonly [number, number];
/** 4×4 row-major complex matrix (Hermitian for Hamiltonians, a projector for Lüders). */
export type Matrix4 = readonly (readonly Complex[])[];

/** Raw features; entropy and coherenceGap are in nats (0..ln 4), the rest in 0..1. */
export interface MpsFeatures {
  swapSizeNorm: number;
  poolImbalance: number;
  entropy: number;
  coherenceGap: number;
}
export interface MpsRisk {
  toxicityScore: number;
  mpsCommitmentHash: Hex;
}
export interface PhotonSeed {
  masterSeed: Hex;
  fanoFactor: number;
  minEntropyBits: number;
}
export interface LeafPolicy {
  maxSpendUsdc: string;
  allowedTarget: Hex;
  expiry: number;
}
export interface WotsVault {
  root: Hex;
  leaves: Hex[];
}
export interface WotsSignature {
  /** 67 × 32 = 2,144 bytes */
  signature: Hex;
  /** 6 Merkle siblings, leaf to root */
  proof: Hex[];
}

export interface IQuantumCore {
  /** Gibbs state ρ = e^{-βH}/Z of a Hermitian H, then S(ρ), Shannon H, coherence gap. */
  entropy(hamiltonian: Matrix4, beta: number): Promise<EntropyReport>;
  /** Lüders update ρ' = PρP / Tr(PρP) of the Gibbs state; repeating it changes nothing. */
  ludersCollapse(hamiltonian: Matrix4, beta: number, projector: Matrix4): Promise<EntropyReport>;
  mpsRisk(features: MpsFeatures): Promise<MpsRisk>;
  /** Fails (rejects) when the frame carries less than PHOTON.MIN_ENTROPY_BITS. */
  extractPhotonSeed(samples: Uint8Array): Promise<PhotonSeed>;
  buildWotsVault(masterSeed: Hex, agentId: number, policies: LeafPolicy[]): Promise<WotsVault>;
  wotsSign(masterSeed: Hex, agentId: number, policies: LeafPolicy[], leafIndex: number, message: Hex): Promise<WotsSignature>;
  wotsVerify(root: Hex, agentId: number, leafIndex: number, policy: LeafPolicy, message: Hex, sig: WotsSignature): Promise<boolean>;
}

// ── Mock ───────────────────────────────────────────────────────
// Deterministic pseudo-randomness from a string key. Not cryptographic: mock only.
function mockBytes(key: string, n: number): Uint8Array {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
    out[i] = (h ^ (h >>> 13)) & 0xff;
  }
  return out;
}
const toHex = (b: Uint8Array): Hex => `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
const mockHex = (key: string, n = 32): Hex => toHex(mockBytes(key, n));
const mockUnit = (key: string): number => (mockBytes(key, 4).reduce((a, b) => a * 256 + b, 0) >>> 0) / 2 ** 32;
const wad = (x: number): string => (BigInt(Math.round(x * 1e9)) * 10n ** 9n).toString();

function mockReport(key: string): EntropyReport {
  const entropy = mockUnit(`${key}:S`) * QUANTUM.MAX_ENTROPY;
  const coherenceGap = mockUnit(`${key}:D`) * (QUANTUM.MAX_ENTROPY - entropy);
  return { entropy, shannon: entropy + coherenceGap, coherenceGap, entropyWad: wad(entropy), relativeEntWad: wad(coherenceGap) };
}

export class MockQuantumCore implements IQuantumCore {
  async entropy(hamiltonian: Matrix4, beta: number) {
    return mockReport(JSON.stringify([hamiltonian, beta]));
  }

  async ludersCollapse(hamiltonian: Matrix4, beta: number, projector: Matrix4) {
    return mockReport(JSON.stringify([hamiltonian, beta, projector]));
  }

  async mpsRisk(f: MpsFeatures) {
    const key = JSON.stringify(f);
    return { toxicityScore: Math.floor(mockUnit(key) * (QUANTUM.TOXICITY_MAX + 1)), mpsCommitmentHash: mockHex(`mps:${key}`) };
  }

  async extractPhotonSeed(samples: Uint8Array) {
    const distinct = new Set(samples).size;
    const minEntropyBits = distinct > 1 ? Math.min(samples.length, PHOTON.TOEPLITZ_COLS / 8) * Math.log2(distinct) : 0;
    if (minEntropyBits < PHOTON.MIN_ENTROPY_BITS) throw new Error(`photon: min-entropy ${minEntropyBits} < ${PHOTON.MIN_ENTROPY_BITS} bits`);
    return { masterSeed: mockHex(`seed:${samples.join(",")}`), fanoFactor: 1, minEntropyBits };
  }

  async buildWotsVault(masterSeed: Hex, agentId: number, policies: LeafPolicy[]) {
    if (policies.length !== WOTS.LEAVES) throw new Error(`wots: need ${WOTS.LEAVES} policies`);
    const root = mockHex(JSON.stringify([masterSeed, agentId, policies]));
    return { root, leaves: policies.map((_, i) => mockHex(`${root}:${i}`)) };
  }

  async wotsSign(masterSeed: Hex, agentId: number, policies: LeafPolicy[], leafIndex: number, message: Hex) {
    const { root } = await this.buildWotsVault(masterSeed, agentId, policies);
    const body = mockHex(`body:${root}:${leafIndex}:${message}`, WOTS.SIG_BYTES - 32);
    const tag = mockHex(`tag:${root}:${agentId}:${leafIndex}:${message}`).slice(2);
    const proof = Array.from({ length: WOTS.TREE_HEIGHT }, (_, i) => mockHex(`proof:${root}:${leafIndex}:${i}`));
    return { signature: `${body}${tag}` as Hex, proof };
  }

  async wotsVerify(root: Hex, agentId: number, leafIndex: number, _policy: LeafPolicy, message: Hex, sig: WotsSignature) {
    const tag = mockHex(`tag:${root}:${agentId}:${leafIndex}:${message}`).slice(2);
    return sig.signature.length === 2 + WOTS.SIG_BYTES * 2 && sig.proof.length === WOTS.TREE_HEIGHT && sig.signature.endsWith(tag);
  }
}
