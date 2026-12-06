// The `/entropy-collapse` product: the buyer gets its Lüders post-state, and the qpuSigner attests the market's own
// S(ρ). A basis projector is rank 1, so the post-state is pure (S = 0): attesting it would pin every fee the hook
// prices from that attestation at the 10,000-pip collapse maximum, whatever the market does.
import type { QpuSigner } from "@ghostdesk/quantum-core/qpu-signer";
import { basisProjector, type IQuantumCore, type MarketState } from "@ghostdesk/shared";

export async function attestedCollapse(
  core: Pick<IQuantumCore, "marketEntropy" | "ludersCollapse">,
  qpu: Pick<QpuSigner, "attest">,
  market: MarketState,
  basis: number,
  nowSec: number,
) {
  const state = await core.marketEntropy(market);
  const report = await core.ludersCollapse(state.rho, basisProjector(basis));
  return { report, attestation: await qpu.attest(state, { swapSizeNorm: 0, poolImbalance: market.poolImbalances[0] }, nowSec) };
}
