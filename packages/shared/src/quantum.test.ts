import { describe, expect, it } from "vitest";
import entropyVector from "../entropy-test-vector.json" with { type: "json" };
import { QUANTUM, WOTS } from "./constants";
import { EntropyReport, LudersReport } from "./schemas";
import { basisProjector, MockQuantumCore, type LeafPolicy } from "./quantum";

describe("MockQuantumCore", () => {
  const q = new MockQuantumCore();
  const seed = `0x${"11".repeat(32)}` as const;
  const policies: LeafPolicy[] = Array.from({ length: WOTS.LEAVES }, (_, i) => ({
    maxSpendUsdc: "1000000", allowedTarget: `0x${"22".repeat(20)}`, expiry: 1_800_000_000 + i,
  }));

  it("is deterministic and bounded", async () => {
    const h = [[[1, 0], [0, 0], [0, 0], [0, 0]], [[0, 0], [2, 0], [0, 0], [0, 0]], [[0, 0], [0, 0], [3, 0], [0, 0]], [[0, 0], [0, 0], [0, 0], [4, 0]]] as const;
    const a = EntropyReport.parse(await q.entropy(h, 1));
    expect(await q.entropy(h, 1)).toEqual(a);
    expect(a.entropy).toBeGreaterThanOrEqual(0);
    expect(a.shannon).toBeLessThanOrEqual(QUANTUM.MAX_ENTROPY + 1e-12);
    const r = await q.mpsRisk({ swapSizeNorm: 0.5, poolImbalance: 0.2, entropy: 1, coherenceGap: 0.1 });
    expect(r.toxicityScore).toBeGreaterThanOrEqual(0);
    expect(r.toxicityScore).toBeLessThanOrEqual(100);
  });

  it("round-trips a WOTS signature and rejects a different message", async () => {
    const { root } = await q.buildWotsVault(seed, 7, policies);
    const msg = `0x${"ab".repeat(32)}` as const;
    const sig = await q.wotsSign(seed, 7, policies, 3, msg);
    expect(sig.signature.length).toBe(2 + WOTS.SIG_BYTES * 2);
    expect(await q.wotsVerify(root, 7, 3, policies[3]!, msg, sig)).toBe(true);
    expect(await q.wotsVerify(root, 7, 3, policies[3]!, `0x${"cd".repeat(32)}`, sig)).toBe(false);
  });

  it("collapses to a stale repeat and gives schema-valid reports", async () => {
    const p = basisProjector(1);
    const first = LudersReport.parse(await q.ludersCollapse((await q.entropy(basisProjector(0), 1)).rho, p));
    expect(first.isStaleSlaViolation).toBe(false);
    const second = await q.ludersCollapse(first.rho, p);
    expect(second.isStaleSlaViolation).toBe(true);
    expect(second.deltaS).toBe(0);
    expect(() => basisProjector(4)).toThrow();
  });

  it("prices swaps exactly like the Rust v2 swap-fee vector", async () => {
    for (const v of entropyVector.swapFees) {
      const f = await q.swapFee(v.attestedEntropyWad, v.rebalancing ? "REBALANCING" : "IMBALANCING", v.prime);
      expect(f, JSON.stringify(v)).toEqual({ feePips: v.feePips, ilReservePips: v.ilReservePips });
    }
  });

  it("caps bid aggression by the MPS band", async () => {
    expect(await q.verifyMpsAdherence(80, 0.15)).toBe(true);
    expect(await q.verifyMpsAdherence(80, 0.2)).toBe(false);
    expect(await q.verifyMpsAdherence(10, 1)).toBe(true);
    expect(await q.verifyMpsAdherence(10, Number.NaN)).toBe(false);
  });

  it("fails closed on a flat photon frame", async () => {
    await expect(q.extractPhotonSeed(new Uint8Array(1024).fill(7))).rejects.toThrow(/min-entropy/);
  });
});
