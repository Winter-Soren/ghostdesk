import { AgentGenome, METABOLIC } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { mutateGenome, seededRng } from "./mutation";

const parent: AgentGenome = {
  version: 1,
  role: "BACKRUN",
  label: "backrun-1",
  generation: 0,
  parentAgentId: null,
  params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "50000", heartbeatMs: 30_000 },
};

describe("mutation", () => {
  it("is reproducible from the seed and links the child to its parent", () => {
    const a = mutateGenome(parent, 7, "backrun-1-g1", seededRng(42));
    expect(mutateGenome(parent, 7, "backrun-1-g1", seededRng(42))).toEqual(a);
    expect(mutateGenome(parent, 7, "backrun-1-g1", seededRng(43))).not.toEqual(a);
    expect([a.generation, a.parentAgentId, a.label, a.role]).toEqual([1, 7, "backrun-1-g1", "BACKRUN"]);
  });

  it("moves parameters by about σ = 0.05 and keeps every child schema-valid", () => {
    const rng = seededRng(1);
    const deltas: number[] = [];
    for (let i = 0; i < 2_000; i++) {
      const child = mutateGenome(parent, 7, "backrun-1-g1", rng);
      deltas.push(child.params.riskAppetite - parent.params.riskAppetite);
    }
    const sd = Math.sqrt(deltas.reduce((s, d) => s + d * d, 0) / deltas.length);
    expect(sd).toBeGreaterThan(METABOLIC.MUTATION_SIGMA * 0.9);
    expect(sd).toBeLessThan(METABOLIC.MUTATION_SIGMA * 1.1);
  });

  it("clips at the bounds instead of producing an invalid genome", () => {
    const edge = { ...parent, params: { ...parent.params, riskAppetite: 1, toxicityThreshold: 100, maxSlippageBps: 0 } };
    const rng = seededRng(9);
    for (let i = 0; i < 500; i++) expect(() => AgentGenome.parse(mutateGenome(edge, 1, "x", rng))).not.toThrow();
  });
});
