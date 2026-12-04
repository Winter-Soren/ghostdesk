import { describe, expect, it } from "vitest";
import { QUANTUM, WOTS } from "./constants";
import { MockQuantumCore, type LeafPolicy } from "./quantum";

describe("MockQuantumCore", () => {
  const q = new MockQuantumCore();
  const seed = `0x${"11".repeat(32)}` as const;
  const policies: LeafPolicy[] = Array.from({ length: WOTS.LEAVES }, (_, i) => ({
    maxSpendUsdc: "1000000", allowedTarget: `0x${"22".repeat(20)}`, expiry: 1_800_000_000 + i,
  }));

  it("is deterministic and bounded", async () => {
    const h = [[[1, 0], [0, 0], [0, 0], [0, 0]], [[0, 0], [2, 0], [0, 0], [0, 0]], [[0, 0], [0, 0], [3, 0], [0, 0]], [[0, 0], [0, 0], [0, 0], [4, 0]]] as const;
    const a = await q.entropy(h, 1);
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

  it("fails closed on a flat photon frame", async () => {
    await expect(q.extractPhotonSeed(new Uint8Array(1024).fill(7))).rejects.toThrow(/min-entropy/);
  });
});
