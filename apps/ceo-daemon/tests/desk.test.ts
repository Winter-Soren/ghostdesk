import { createEnsFirewall } from "@ghostdesk/ens-fleet";
import { basisProjector, deployments, WOTS, WotsRelayRequest, X402_ROUTES, requireContract, type AgentGenome } from "@ghostdesk/shared";
import { describe, expect, it } from "vitest";
import { createDesk, LeafUsedError, NoBackrunRouteError } from "../src/desk";
import { pocpKey } from "../src/epoch";
import { marketAtStress } from "../src/market";
import { genesis, spawnAgent } from "../src/spawn";
import { rig } from "./fakes";

const genome = (label: string, role: AgentGenome["role"]): AgentGenome => ({
  version: 1, role, label, generation: 1, parentAgentId: null,
  params: { riskAppetite: 0.9, toxicityThreshold: 95, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "1000000", heartbeatMs: 5_000 },
});
const hook = requireContract("EntropyRebateHook");
const attestation = { entropyWad: "1", relativeEntWad: "1", toxicityScore: 10, mpsCommitmentHash: `0x${"11".repeat(32)}`, timestamp: 1_000, signer: hook, signature: `0x${"ab".repeat(65)}` };

/** A desk over the daemon rig, whose payer stands in for the CEO's gateway and records every paid call. */
async function deskRig(g: AgentGenome, route: boolean = true) {
  const r = rig();
  const q = r.deps.quantum;
  await genesis(r.deps, await q.labCmosFrames());
  const agent = await spawnAgent(r.deps, g);
  // HOMEOSTASIS (System-1 escalates), with enough that a full leaf's expected edge clears the ROI gate.
  r.evm.balances.set(agent.agentId, 1_100_000n);
  const report = await q.marketEntropy(marketAtStress(0));
  const luders = await q.ludersCollapse(report.rho, basisProjector(0));
  const calls: { route: string; body: unknown }[] = [];
  const gateway: Record<string, { status: number; json: unknown }> = {
    [X402_ROUTES.HEARTBEAT]: { status: 200, json: { agentId: agent.agentId, leaseUntil: 9_999 } },
    [X402_ROUTES.LLM]: { status: 200, json: { brain: "SYSTEM_TWO", decision: { action: "BACKRUN", confidence: 0.9, sizeBps: 10_000 } } },
    [X402_ROUTES.ENTROPY_COLLAPSE]: { status: 200, json: { report: luders, attestation } },
    [X402_ROUTES.GAS_SPONSOR]: { status: 200, json: { evmTx: `0x${"22".repeat(32)}` } },
    [X402_ROUTES.POCP_CHALLENGE]: { status: 200, json: { challengeId: "c-1", issuedAtMs: 1, market: marketAtStress(0.5), swapSizeNorm: 0.3, deadlineMs: 500 } },
  };
  const desk = createDesk({
    quantum: q, store: r.store, evm: r.evm, ens: createEnsFirewall(r.ens, r.deps.parent, () => 0), ledger: r.deps.ledger,
    route: route ? deployments.evm.pools : null,
    payer: async () => async (path, body) => (calls.push({ route: path, body }), gateway[path] ?? { status: 200, json: { passed: true } }),
    nowSec: () => 1_000,
  });
  const tick = (stress: number) => desk.tickWorker(r.store.agent(agent.agentId)!, report, marketAtStress(stress));
  return { r, agent, tick, calls, gateway };
}

describe("desk", () => {
  it("pays the heartbeat from the worker itself; a non-trading role stays idle", async () => {
    const { tick, calls } = await deskRig(genome("lender-g1", "LENDER"));
    expect(await tick(0)).toEqual({ kind: "IDLE", why: "ROLE" });
    expect(calls.map((c) => c.route)).toEqual([X402_ROUTES.HEARTBEAT]);
  });

  it("escalates to a paid System-2, buys the attested collapse, then pays Ghost Gas for a signed relay of the next leaf", async () => {
    const { agent, tick, calls } = await deskRig(genome("backrun-g1", "BACKRUN"));
    expect(await tick(0)).toMatchObject({ kind: "EXECUTED", proposal: { brain: "SYSTEM_TWO" } });
    expect(calls.map((c) => c.route)).toEqual([X402_ROUTES.HEARTBEAT, X402_ROUTES.LLM, X402_ROUTES.ENTROPY_COLLAPSE, X402_ROUTES.GAS_SPONSOR]);
    const relay = WotsRelayRequest.parse(calls[3]?.body);
    expect(relay.intent).toMatchObject({ agentId: agent.agentId, leafIndex: 0, target: hook, deadline: 1_120 });
  });

  it("never signs a leaf twice: a relay that fails after signing still uses its leaf up", async () => {
    const { r, agent, tick, calls, gateway } = await deskRig(genome("backrun-g1", "BACKRUN"));
    const sponsored = () => calls.filter((c) => c.route === X402_ROUTES.GAS_SPONSOR).map((c) => WotsRelayRequest.parse(c.body).intent.leafIndex);
    gateway[X402_ROUTES.GAS_SPONSOR] = { status: 500, json: { error: "handler failed after payment settled" } };
    await expect(tick(0)).rejects.toThrow();
    expect(r.store.agent(agent.agentId)?.nextLeafIndex).toBe(1);
    gateway[X402_ROUTES.GAS_SPONSOR] = { status: 200, json: { evmTx: `0x${"22".repeat(32)}` } };
    await tick(0);
    expect(sponsored()).toEqual([0, 1]);
  });

  it("refuses to sign a leaf that was claimed while it waited on the paid collapse", async () => {
    const { r, agent, tick, calls, gateway } = await deskRig(genome("backrun-g1", "BACKRUN"));
    const collapse = gateway[X402_ROUTES.ENTROPY_COLLAPSE];
    // Another tick claims leaf 0 at the moment this one's paid collapse is answered, i.e. after its firewall passed.
    Object.defineProperty(gateway, X402_ROUTES.ENTROPY_COLLAPSE, {
      get: () => (r.store.updateAgent(agent.agentId, { nextLeafIndex: 1 }), collapse),
    });
    await expect(tick(0)).rejects.toThrow(LeafUsedError);
    expect(calls.map((c) => c.route)).not.toContain(X402_ROUTES.GAS_SPONSOR);
  });

  it("resumes after the highest leaf burned on chain when its local index is behind (a restored state db)", async () => {
    const { r, agent, tick, calls } = await deskRig(genome("backrun-g1", "BACKRUN"));
    for (const leaf of [0, 4]) r.evm.burned.set(`${agent.agentId}/${leaf}`, `0x${"33".repeat(32)}`);
    await tick(0);
    const relay = WotsRelayRequest.parse(calls.find((c) => c.route === X402_ROUTES.GAS_SPONSOR)?.body);
    expect(relay.intent.leafIndex).toBe(5);
    expect(r.store.agent(agent.agentId)?.nextLeafIndex).toBe(6);
  });

  it("stays idle once every leaf is burned on chain", async () => {
    const { r, agent, tick, calls } = await deskRig(genome("backrun-g1", "BACKRUN"));
    r.evm.burned.set(`${agent.agentId}/${WOTS.LEAVES - 1}`, `0x${"33".repeat(32)}`);
    expect(await tick(0)).toEqual({ kind: "IDLE", why: "NO_LEAVES" });
    expect(r.store.agent(agent.agentId)?.nextLeafIndex).toBe(WOTS.LEAVES);
    expect(calls.map((c) => c.route)).not.toContain(X402_ROUTES.GAS_SPONSOR);
  });

  it("holds without buying anything while the route's gap is closed", async () => {
    const { r, tick, calls } = await deskRig(genome("backrun-g1", "BACKRUN"));
    r.evm.quote = { ...r.evm.quote, entrySqrtPriceX96: r.evm.quote.exitSqrtPriceX96 };
    expect(await tick(0)).toEqual({ kind: "IDLE", why: "NO_GAP" });
    expect(calls.map((c) => c.route)).toEqual([X402_ROUTES.HEARTBEAT]);
  });

  it("refuses to trade while no backrun pools are deployed", async () => {
    const { tick } = await deskRig(genome("backrun-g1", "BACKRUN"), false);
    await expect(tick(0)).rejects.toThrow(NoBackrunRouteError);
  });

  it("takes the PoCP itself when its score is held one point below a Prime tier", async () => {
    const { r, agent, tick, calls } = await deskRig(genome("lender-g1", "LENDER"));
    r.store.updateAgent(agent.agentId, { creditScore: 719 });
    await tick(0);
    expect(calls.map((c) => c.route).slice(0, 2)).toEqual([X402_ROUTES.POCP_CHALLENGE, X402_ROUTES.POCP_ANSWER.replace(":challengeId", "c-1")]);
    calls.length = 0;
    await r.store.put(pocpKey(agent.agentId, "AA"), "1");
    await tick(0);
    expect(calls.map((c) => c.route)).not.toContain(X402_ROUTES.POCP_CHALLENGE);
  });
});
