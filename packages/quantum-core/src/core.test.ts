import { basisProjector, EntropyReport, LudersReport, PHOTON, QUANTUM, WOTS, type Hex, type LeafPolicy, type Matrix4 } from "@ghostdesk/shared";
import entropyVector from "@ghostdesk/shared/entropy-test-vector.json" with { type: "json" };
import vector from "@ghostdesk/shared/wots-test-vector.json" with { type: "json" };
import { concat, keccak256, toHex } from "viem";
import { describe, expect, it } from "vitest";
import * as wasm from "../wasm/quantum_core.js";
import { packPolicy } from "./core";
import { loadQuantumCore } from "./node";

const q = await loadQuantumCore();
const tag = (s: string) => keccak256(toHex(s));

// Same fixture as `wots.rs` `fixture()`, so the wasm build must reproduce the native vector byte for byte.
const seed = tag("ghostdesk:wots-test-vector:v1");
const target = `0x${tag("ghostdesk:test-target").slice(26)}` as Hex;
const policies: LeafPolicy[] = Array.from({ length: WOTS.LEAVES }, (_, i) => ({
  maxSpendUsdc: String(5_000_000 + i),
  allowedTarget: target,
  expiry: 1_900_000_000 + i,
}));
const message = tag("ghostdesk:test-intent");

const real = (d: number[]): Matrix4 => d.map((x, i) => d.map((_, j) => (i === j ? [x, 0] : [0, 0])));

describe("WasmQuantumCore WOTS+ matches the native Rust vector", () => {
  it("rebuilds the vault root and all 64 leaves", async () => {
    expect(seed).toBe(vector.masterSeed);
    const vault = await q.buildWotsVault(seed, vector.agentId, policies);
    expect(vault.root).toBe(vector.root);
    expect(vault.leaves).toEqual(vector.leaves);
  });

  it("signs exactly the vector signature and proof, and verifies it", async () => {
    const sig = await q.wotsSign(seed, vector.agentId, policies, vector.leafIndex, message);
    expect(sig).toEqual({ signature: vector.signature, proof: vector.proof });
    const policy = policies[vector.leafIndex]!;
    expect(await q.wotsVerify(vector.root as Hex, vector.agentId, vector.leafIndex, policy, message, sig)).toBe(true);
  });

  it("folds leaf + proof to the root like OpenZeppelin MerkleProof.processProof", () => {
    // Independent of Rust: sorted-pair keccak, as Hashes.commutativeKeccak256.
    const fold = (leaf: string, proof: string[]) =>
      proof.reduce((node, sib) => keccak256(concat(node < sib ? [node as Hex, sib as Hex] : [sib as Hex, node as Hex])), leaf);
    expect(fold(vector.leaf, vector.proof)).toBe(vector.root);
    expect(fold(vector.sigLeaf1.leaf, vector.sigLeaf1.proof)).toBe(vector.root);
  });

  it("rejects a different message, leaf, policy or short proof", async () => {
    const sig = { signature: vector.signature as Hex, proof: vector.proof as Hex[] };
    const root = vector.root as Hex;
    const { agentId, leafIndex } = vector;
    const policy = policies[leafIndex]!;
    expect(await q.wotsVerify(root, agentId, leafIndex, policy, tag("other"), sig)).toBe(false);
    expect(await q.wotsVerify(root, agentId, leafIndex + 1, policy, message, sig)).toBe(false);
    expect(await q.wotsVerify(root, agentId, leafIndex, { ...policy, maxSpendUsdc: "1" }, message, sig)).toBe(false);
    expect(await q.wotsVerify(root, agentId, leafIndex, policy, message, { ...sig, proof: sig.proof.slice(1) })).toBe(false);
  });

  it("wipes the caller's seed buffer after use, even when the call fails", () => {
    const packed = Uint8Array.from(policies.flatMap((p) => [...packPolicy(p)]));
    const used = Uint8Array.from(Buffer.from(seed.slice(2), "hex"));
    wasm.buildWotsVault(used, vector.agentId, packed).free();
    expect(used.every((b) => b === 0)).toBe(true);

    const rejected = Uint8Array.from(Buffer.from(seed.slice(2), "hex"));
    expect(() => wasm.buildWotsVault(rejected, vector.agentId, packed.subarray(44))).toThrow(/policies/);
    expect(rejected.every((b) => b === 0)).toBe(true);
  });

  it("refuses malformed input at the boundary", async () => {
    await expect(q.buildWotsVault("0x1234", 7, policies)).rejects.toThrow();
    await expect(q.buildWotsVault(seed, 2 ** 32, policies)).rejects.toThrow();
    await expect(q.buildWotsVault(seed, 7, policies.slice(1))).rejects.toThrow(/64 policies/);
    await expect(q.wotsSign(seed, 7, policies, WOTS.LEAVES, message)).rejects.toThrow();
    const overflow = { ...policies[0]!, maxSpendUsdc: (2n ** 128n).toString() };
    await expect(q.buildWotsVault(seed, 7, [overflow, ...policies.slice(1)])).rejects.toThrow();
  });
});

describe("WasmQuantumCore density, MPS and photon", () => {
  it("gives ln 4 and no coherence for the maximally mixed state", async () => {
    const r = EntropyReport.parse(await q.entropy(real([1, 2, 3, 4]), 0));
    expect(r.entropy).toBeCloseTo(QUANTUM.MAX_ENTROPY, 12);
    expect(r.coherenceGap).toBeCloseTo(0, 12);
    expect(BigInt(r.entropyWad)).toBe(QUANTUM.LN_4_WAD);
    expect([r.dynamicFeePips, r.primeFeePips, r.rebateBps, r.preCrashAlert]).toEqual([500, 250, 8000, false]);
  });

  it("reproduces every regime of the native entropy vector", async () => {
    for (const v of entropyVector.regimes) {
      const m = v.market;
      const r = EntropyReport.parse(
        await q.marketEntropy({
          poolImbalances: m.poolImbalances as [number, number, number, number],
          orderFlowCorr: m.orderFlowCorr as never,
          orderFlowPhase: m.orderFlowPhase as never,
          liquidityTempB: m.liquidityTempB,
        }),
      );
      expect([r.entropyWad, r.relativeEntWad, r.collapseRatioWad], v.name).toEqual([v.entropyWad, v.relativeEntropyWad, v.collapseRatioWad]);
      expect([r.dynamicFeePips, r.primeFeePips, r.rebateBps, r.preCrashAlert], v.name).toEqual([v.dynamicFeePips, v.primeFeePips, v.rebateBps, v.preCrashAlert]);
      const risk = await q.mpsRisk({ swapSizeNorm: v.mps.swapSizeNorm, poolImbalance: v.mps.poolImbalance, entropy: r.entropy, coherenceGap: r.coherenceGap });
      expect(risk).toEqual({ toxicityScore: v.mps.toxicityScore, recommendedAction: v.mps.recommendedAction, mpsCommitmentHash: v.mps.mpsCommitmentHash });
    }
  });

  it("reproduces every v2 swap-fee row of the native entropy vector", async () => {
    for (const v of entropyVector.swapFees) {
      const f = await q.swapFee(v.attestedEntropyWad, v.rebalancing ? "REBALANCING" : "IMBALANCING", v.prime);
      expect(f, JSON.stringify(v)).toEqual({ feePips: v.feePips, ilReservePips: v.ilReservePips });
    }
  });

  it("collapses onto a 2-dim subspace (S = ln 2), and a repeat query is a stale SLA violation", async () => {
    const { rho } = await q.entropy(real([1, 2, 3, 4]), 0);
    const p = real([1, 1, 0, 0]);
    const first = LudersReport.parse(await q.ludersCollapse(rho, p));
    expect(first.entropy).toBeCloseTo(Math.log(2), 12);
    expect(first.deltaS).toBeCloseTo(Math.log(2), 12);
    expect(first.probability).toBeCloseTo(0.5, 12);
    expect(first.isStaleSlaViolation).toBe(false);
    const repeat = await q.ludersCollapse(first.rho, p);
    expect(repeat.deltaS).toBeLessThan(QUANTUM.STALE_SLA_DELTA_S);
    expect(repeat.isStaleSlaViolation).toBe(true);
    // Basis query: pure post-state.
    expect((await q.ludersCollapse(rho, basisProjector(3))).entropy).toBeCloseTo(0, 12);
  });

  it("round-trips rho through the wire format in row-major order", async () => {
    const h: Matrix4 = real([0, 0, 0, 0]).map((row, i) => row.map((z, j) => (i === 0 && j === 1 ? [0.3, 0.7] : i === 1 && j === 0 ? [0.3, -0.7] : z)));
    const { rho } = await q.entropy(h, 1);
    expect(rho[0]![1]![1]).toBeCloseTo(-rho[1]![0]![1], 15);
    expect(rho[0]![1]![1]).not.toBeCloseTo(0, 3);
  });

  it("rejects a swap fee for a non-integer entropy wad", async () => {
    await expect(q.swapFee("1.5", "IMBALANCING", false)).rejects.toThrow();
  });

  it("rejects a non-density rho and a malformed market", async () => {
    await expect(q.ludersCollapse(real([1, 1, 1, 1]), real([1, 0, 0, 0]))).rejects.toThrow(/NotDensityMatrix/);
    const bad = { poolImbalances: [0, 0, 0], orderFlowCorr: [], orderFlowPhase: [], liquidityTempB: 1 };
    await expect(q.marketEntropy(bad as never)).rejects.toThrow();
  });

  it("checks MPS adherence per band and fails closed on bad scores", async () => {
    expect(await q.verifyMpsAdherence(80, 0.15)).toBe(true);
    expect(await q.verifyMpsAdherence(80, 0.16)).toBe(false);
    expect(await q.verifyMpsAdherence(50, 0.5)).toBe(true);
    expect(await q.verifyMpsAdherence(10, 1)).toBe(true);
    expect(await q.verifyMpsAdherence(10, Number.NaN)).toBe(false);
    expect(await q.verifyMpsAdherence(300, 0.1)).toBe(false);
  });

  it("extracts a demo seed from the lab CMOS sample with frame stats", async () => {
    const frames = await q.labCmosFrames();
    expect(frames.length).toBe(PHOTON.LAB_FRAMES * PHOTON.FRAME_PIXELS);
    const s = await q.extractPhotonSeed(frames);
    expect(s.frameCount).toBe(PHOTON.LAB_FRAMES);
    expect(s.fanoFactor).toBeGreaterThan(0.95);
    expect(s.fanoFactor).toBeLessThan(1.2);
    expect(s.histogram.reduce((a, b) => a + b, 0)).toBe(frames.length);
    await expect(q.extractPhotonSeed(new Uint8Array(4096))).rejects.toThrow(/Saturated/);
  });

  it("rejects a non-Hermitian Hamiltonian", async () => {
    const h = real([1, 2, 3, 4]).map((row) => [...row]);
    h[0]![1] = [1, 0];
    await expect(q.entropy(h, 1)).rejects.toThrow(/NotHermitian/);
  });

  it("scores MPS risk in 0..100 with a bytes32 commitment", async () => {
    const f = { swapSizeNorm: 0.5, poolImbalance: 0.2, entropy: 1, coherenceGap: 0.1 };
    const r = await q.mpsRisk(f);
    expect(r.toxicityScore).toBeGreaterThanOrEqual(0);
    expect(r.toxicityScore).toBeLessThanOrEqual(QUANTUM.TOXICITY_MAX);
    expect(r.mpsCommitmentHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(await q.mpsRisk(f)).toEqual(r);
  });

  it("extracts a seed from a high-entropy frame and fails closed on a flat one", async () => {
    const frame = new Uint8Array(4096);
    for (let i = 0; i < frame.length; i += 32) frame.set(keccak256(toHex(`frame:${i}`), "bytes"), i);
    const s = await q.extractPhotonSeed(frame);
    expect(s.masterSeed).toMatch(/^0x[0-9a-f]{64}$/);
    expect(s.minEntropyBits).toBeGreaterThan(384);
    await expect(q.extractPhotonSeed(new Uint8Array(4096).fill(128))).rejects.toThrow(/InsufficientEntropy/);
  });
});
