import { loadQuantumCore } from "@ghostdesk/quantum-core";
import { createQpuSigner } from "@ghostdesk/quantum-core/qpu-signer";
import { QUANTUM } from "@ghostdesk/shared";
import { keccak256, toHex } from "viem";
import { describe, expect, it } from "vitest";
import { attestedCollapse } from "../src/collapse";
import { marketAtStress } from "../src/market";

const core = await loadQuantumCore();
// Public test material only.
const qpu = createQpuSigner(core, { ceoPrivateKey: keccak256(toHex("ghostdesk:collapse-test")), chainId: 84532, verifyingContract: `0x${"11".repeat(20)}` });

describe("attestedCollapse", () => {
  it("attests the market's S(ρ), not the pure post-collapse state, for every basis", async () => {
    for (const stress of [0, 0.5, 1]) {
      const market = await core.marketEntropy(marketAtStress(stress));
      for (let basis = 0; basis < QUANTUM.DIM; basis++) {
        const { report, attestation } = await attestedCollapse(core, qpu, marketAtStress(stress), basis, 1_000);
        expect(attestation.entropyWad).toBe(market.entropyWad);
        expect(attestation.relativeEntWad).toBe(market.relativeEntWad);
        // The buyer still gets the collapse it paid for: a rank-1 projection leaves a pure state.
        expect(report.entropy).toBeCloseTo(0, 12);
        expect(report.deltaS).toBeCloseTo(market.entropy, 12);
      }
    }
  });

  it("lets the attested fee follow the market: a whale shock raises it", async () => {
    const fee = async (stress: number) =>
      (await core.swapFee((await attestedCollapse(core, qpu, marketAtStress(stress), 0, 1_000)).attestation.entropyWad, "IMBALANCING", false)).feePips;
    expect(await fee(1)).toBeGreaterThan(await fee(0));
  });
});
