// IQuantumCore: the TS face of crates/quantum-core. dev1's wasm/napi bindings implement it (M1.5);
// until then MockQuantumCore lets dev3/dev4 build against stable, deterministic outputs.
import { MPS_BANDS, PHOTON, QUANTUM, REBATE, WOTS } from "./constants";
import type { EntropyReport, Hex, LudersReport, MarketState, MpsAction } from "./schemas";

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
  recommendedAction: MpsAction;
  mpsCommitmentHash: Hex;
}
/** Does the swap push the pool further from balance, or back toward it? */
export type SwapDirection = "IMBALANCING" | "REBALANCING";
/** `beforeSwap` v2 fee for one swap, in pips of the input amount. */
export interface SwapFee {
  feePips: number;
  /** Part of feePips that goes to the IL insurance reserve instead of LPs. */
  ilReservePips: number;
}
export interface PhotonSeed {
  masterSeed: Hex;
  /** Per-pixel temporal σ²/μ for ≥ 2 whole frames, spatial otherwise; ≈ 1 for shot noise. */
  fanoFactor: number;
  minEntropyBits: number;
  /** Whole 32×32 frames in the input; 0 for a raw sample buffer. */
  frameCount: number;
  meanBrightness: number;
  /** PHOTON.HISTOGRAM_BINS counts over 16-level brightness bins. */
  histogram: number[];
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

/** |k⟩⟨k|: the Lüders projector for "book k is where the toxic flow is". */
export function basisProjector(k: number): Matrix4 {
  if (!Number.isInteger(k) || k < 0 || k >= QUANTUM.DIM) throw new Error(`basisProjector: k must be 0..${QUANTUM.DIM - 1}, got ${k}`);
  return Array.from({ length: QUANTUM.DIM }, (_, i) =>
    Array.from({ length: QUANTUM.DIM }, (_, j): Complex => (i === k && j === k ? [1, 0] : [0, 0])),
  );
}

export interface IQuantumCore {
  /** Gibbs state ρ = e^{-βH}/Z of a Hermitian H, then S(ρ), Shannon H, coherence gap, hook fees. */
  entropy(hamiltonian: Matrix4, beta: number): Promise<EntropyReport>;
  /** ρ from observed pool imbalances and lead-lag order flow (the production input). */
  marketEntropy(market: MarketState): Promise<EntropyReport>;
  /**
   * Lüders update ρ' = PρP / Tr(PρP) of a density matrix (e.g. `report.rho`). Querying the
   * returned `rho` again with the same P gives ΔS ≈ 0 and `isStaleSlaViolation`.
   */
  ludersCollapse(rho: Matrix4, projector: Matrix4): Promise<LudersReport>;
  /**
   * `beforeSwap` v2: imbalancing swaps pay the entropy curve (or the stale fallback when
   * `attestedEntropyWad` is null), rebalancing swaps a flat fee; prime swaps pay half.
   */
  swapFee(attestedEntropyWad: string | null, direction: SwapDirection, prime: boolean): Promise<SwapFee>;
  mpsRisk(features: MpsFeatures): Promise<MpsRisk>;
  /** Did an executed bid stay within the MPS band for this toxicity? Out-of-range fails closed. */
  verifyMpsAdherence(toxicityScore: number, executedBidAggression: number): Promise<boolean>;
  /** Fails (rejects) on crushed/blown-out exposure or less than PHOTON.MIN_ENTROPY_BITS. */
  extractPhotonSeed(samples: Uint8Array): Promise<PhotonSeed>;
  /** Deterministic PHOTON.LAB_FRAMES-frame CMOS sample for the "Use Lab CMOS Sample" toggle (demo-only seeds). */
  labCmosFrames(): Promise<Uint8Array>;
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

const quarter: Matrix4 = basisProjector(0).map((row, i) => row.map((_, j): Complex => (i === j ? [0.25, 0] : [0, 0])));

// Same integer math as Rust `hook_fees` / `swap_fee`; the pinned values live in entropy-test-vector.json.
const collapseRatioWad = (entropyWad: bigint) =>
  QUANTUM.WAD - ((entropyWad < QUANTUM.LN_4_WAD ? entropyWad : QUANTUM.LN_4_WAD) * QUANTUM.WAD) / QUANTUM.LN_4_WAD;
const curveFeePips = (entropyWad: bigint) =>
  REBATE.BASE_FEE_PIPS + Number((BigInt(REBATE.FEE_SPAN_PIPS) * collapseRatioWad(entropyWad)) / QUANTUM.WAD);

function mockReport(key: string, rho: Matrix4 = quarter): EntropyReport {
  const entropy = mockUnit(`${key}:S`) * QUANTUM.MAX_ENTROPY;
  const coherenceGap = mockUnit(`${key}:D`) * (QUANTUM.MAX_ENTROPY - entropy);
  const entropyWad = BigInt(wad(entropy)) < QUANTUM.LN_4_WAD ? BigInt(wad(entropy)) : QUANTUM.LN_4_WAD;
  const collapse = collapseRatioWad(entropyWad);
  const dynamicFeePips = curveFeePips(entropyWad);
  return {
    rho: rho.map((row) => row.map(([re, im]): [number, number] => [re, im])),
    eigenvalues: [0.25, 0.25, 0.25, 0.25],
    entropy,
    shannon: entropy + coherenceGap,
    coherenceGap,
    entropyWad: entropyWad.toString(),
    relativeEntWad: wad(coherenceGap),
    preCrashAlert: coherenceGap > QUANTUM.PRE_CRASH_COHERENCE_GAP || entropy < QUANTUM.PRE_CRASH_ENTROPY,
    collapseRatioWad: collapse.toString(),
    dynamicFeePips,
    primeFeePips: Math.floor(dynamicFeePips / REBATE.PRIME_FEE_DIVISOR),
    rebateBps: REBATE.BASE_BPS + Number((BigInt(REBATE.MAX_BPS - REBATE.BASE_BPS) * collapse) / QUANTUM.WAD),
  };
}

/** A score below every band (negative, NaN) gets the strictest one: fail closed. */
const mpsBand = (toxicityScore: number) => MPS_BANDS.find((b) => toxicityScore >= b.minToxicity) ?? MPS_BANDS[0];

export class MockQuantumCore implements IQuantumCore {
  async entropy(hamiltonian: Matrix4, beta: number) {
    return mockReport(JSON.stringify([hamiltonian, beta]));
  }

  async marketEntropy(market: MarketState) {
    return mockReport(JSON.stringify(market));
  }

  /** Mock ρ' is P / Tr P, so querying the returned rho again is stale, like the real collapse. */
  async ludersCollapse(rho: Matrix4, projector: Matrix4) {
    const trace = projector.reduce((t, row, i) => t + (row[i]?.[0] ?? 0), 0);
    const post: Matrix4 = projector.map((row) => row.map(([re, im]): Complex => [re / trace, im / trace]));
    const stale = JSON.stringify(rho) === JSON.stringify(post);
    const key = JSON.stringify([rho, projector]);
    const after = mockReport(key, post);
    const deltaS = stale ? 0 : mockUnit(`${key}:dS`) * QUANTUM.MAX_ENTROPY;
    return { ...after, probability: stale ? 1 : mockUnit(`${key}:p`), entropyBefore: after.entropy + deltaS, deltaS, isStaleSlaViolation: stale };
  }

  async swapFee(attestedEntropyWad: string | null, direction: SwapDirection, prime: boolean) {
    const full =
      direction === "REBALANCING"
        ? REBATE.REBALANCING_FEE_PIPS
        : attestedEntropyWad === null
          ? REBATE.STALE_FALLBACK_FEE_PIPS
          : curveFeePips(BigInt(attestedEntropyWad));
    const feePips = prime ? Math.floor(full / REBATE.PRIME_FEE_DIVISOR) : full;
    const surge = Math.max(feePips - REBATE.BASE_FEE_PIPS, 0);
    return { feePips, ilReservePips: Math.floor((surge * REBATE.IL_RESERVE_BPS) / REBATE.BPS_DENOMINATOR) };
  }

  async mpsRisk(f: MpsFeatures) {
    const key = JSON.stringify(f);
    const toxicityScore = Math.floor(mockUnit(key) * (QUANTUM.TOXICITY_MAX + 1));
    return { toxicityScore, recommendedAction: mpsBand(toxicityScore).action, mpsCommitmentHash: mockHex(`mps:${key}`) };
  }

  async verifyMpsAdherence(toxicityScore: number, executedBidAggression: number) {
    return executedBidAggression >= 0 && executedBidAggression <= mpsBand(toxicityScore).maxBidAggression;
  }

  async extractPhotonSeed(samples: Uint8Array) {
    const distinct = new Set(samples).size;
    const minEntropyBits = distinct > 1 ? Math.min(samples.length, PHOTON.TOEPLITZ_COLS / 8) * Math.log2(distinct) : 0;
    if (minEntropyBits < PHOTON.MIN_ENTROPY_BITS) throw new Error(`photon: min-entropy ${minEntropyBits} < ${PHOTON.MIN_ENTROPY_BITS} bits`);
    const histogram = Array<number>(PHOTON.HISTOGRAM_BINS).fill(0);
    samples.forEach((s) => {
      const bin = (s * PHOTON.HISTOGRAM_BINS) >> 8;
      histogram[bin] = (histogram[bin] ?? 0) + 1;
    });
    return {
      masterSeed: mockHex(`seed:${samples.join(",")}`),
      fanoFactor: 1,
      minEntropyBits,
      frameCount: samples.length % PHOTON.FRAME_PIXELS === 0 ? samples.length / PHOTON.FRAME_PIXELS : 0,
      meanBrightness: samples.reduce((a, b) => a + b, 0) / samples.length,
      histogram,
    };
  }

  async labCmosFrames() {
    return mockBytes("lab-cmos", PHOTON.LAB_FRAMES * PHOTON.FRAME_PIXELS);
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
