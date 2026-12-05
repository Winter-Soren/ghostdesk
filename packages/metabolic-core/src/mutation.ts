// Seeded genetic mutation: θ_child = clip(θ_parent + N(0, MUTATION_SIGMA²)) per genome parameter (decision 007).
import { AgentGenome, METABOLIC } from "@ghostdesk/shared";

/** Uniform [0, 1) source; inject a seeded one (`seededRng`) so every child is reproducible. */
export type Rng = () => number;

/** mulberry32: small, fast, deterministic. Not cryptographic; genomes are public anyway. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** One N(0, 1) draw (Box–Muller). */
function normal(rng: Rng): number {
  const u = Math.max(rng(), Number.MIN_VALUE);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * A child of `parent`: bounded parameters move by N(0, σ²) on their 0..1 scale and are clipped back; sizes and
 * periods scale by (1 + N(0, σ²)). Same parent, label and rng seed → the same child.
 */
export function mutateGenome(parent: AgentGenome, parentAgentId: number, childLabel: string, rng: Rng): AgentGenome {
  const p = AgentGenome.parse(parent).params;
  const step = () => METABOLIC.MUTATION_SIGMA * normal(rng);
  const scale = (x: number) => Math.max(1, Math.round(x * (1 + step())));
  return AgentGenome.parse({
    ...parent,
    label: childLabel,
    generation: parent.generation + 1,
    parentAgentId,
    params: {
      riskAppetite: clip(p.riskAppetite + step(), 0, 1),
      toxicityThreshold: Math.round(clip(p.toxicityThreshold / 100 + step(), 0, 1) * 100),
      maxSlippageBps: Math.round(clip(p.maxSlippageBps / 10_000 + step(), 0, 1) * 10_000),
      maxSpendUsdcPerLeaf: String(scale(Number(p.maxSpendUsdcPerLeaf))),
      heartbeatMs: scale(p.heartbeatMs),
    },
  });
}
