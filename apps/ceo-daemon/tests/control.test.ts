import type { AddressInfo } from "node:net";
import { createEnsFirewall } from "@ghostdesk/ens-fleet";
import { CHAOS, DAEMON, requireContract, type AgentGenome, type WsEvent } from "@ghostdesk/shared";
import { afterEach, describe, expect, it } from "vitest";
import { createControlRouter } from "../src/control";
import { createDesk } from "../src/desk";
import type { BackrunRoute } from "../src/evm";
import { MarketDesk } from "../src/market";
import { relay, signRelay } from "../src/relayer";
import { createDaemonServer } from "../src/server";
import { leafPolicies, masterSeed } from "../src/spawn";
import { rig } from "./fakes";

const genome: AgentGenome = {
  version: 1, role: "BACKRUN", label: "backrun-g1", generation: 1, parentAgentId: null,
  params: { riskAppetite: 0.5, toxicityThreshold: 60, maxSlippageBps: 50, maxSpendUsdcPerLeaf: "500000", heartbeatMs: 5_000 },
};
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));

async function api(route: BackrunRoute | null = null) {
  const r = rig();
  let nowMs = 1_000_000;
  const relayDeps = { evm: r.evm, ens: r.ens, store: r.store, ledger: r.deps.ledger, bus: r.deps.bus, parent: r.deps.parent, nowSec: r.deps.nowSec };
  const desk = createDesk({
    quantum: r.deps.quantum, store: r.store, evm: r.evm, ens: createEnsFirewall(r.ens, r.deps.parent, () => 0), ledger: r.deps.ledger, route: null,
    payer: async () => async () => ({ status: 200, json: { agentId: 1, leaseUntil: 9_999 } }), nowSec: r.deps.nowSec,
  });
  const router = createControlRouter({ spawn: r.deps, relay: relayDeps, market: new MarketDesk(), desk, route, card: { url: "https://desk.example", hederaNetwork: "testnet", hcsTopicId: "0.0.500" }, nowMs: () => nowMs });
  const server = createDaemonServer({ bus: r.deps.bus, routers: [router], health: () => ({}), corsOrigin: "*" });
  await new Promise<void>((ok) => server.listen(0, ok));
  closers.push(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown = {}) => {
    const res = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  const genesisBody = { samples: Buffer.from(await r.deps.quantum.labCmosFrames()).toString("base64") };
  return { r, post, base, genesisBody, relayDeps, advance: (ms: number) => (nowMs += ms) };
}

describe("control API", () => {
  it("runs photon genesis once from base64 frames and refuses a malformed body", async () => {
    const { post, genesisBody } = await api();
    expect(await post("/api/genesis/register-root", { samples: "not base64!" })).toMatchObject({ status: 400 });
    expect(await post("/api/genesis/register-root", genesisBody)).toMatchObject({ status: 200, json: { vaultRoot: expect.stringMatching(/^0x/) } });
    expect(await post("/api/genesis/register-root", genesisBody)).toMatchObject({ status: 409 });
  });

  it("spawns from a genome, and lists the live fleet on the A2A card", async () => {
    const { post, base, genesisBody } = await api();
    expect(await post("/api/agents/spawn", genome)).toMatchObject({ status: 409 });
    await post("/api/genesis/register-root", genesisBody);
    expect(await post("/api/agents/spawn", { ...genome, role: "WIZARD" })).toMatchObject({ status: 400 });
    expect(await post("/api/agents/spawn", genome)).toMatchObject({
      status: 200,
      json: { label: "backrun-g1", status: "ACTIVE", txs: expect.arrayContaining([expect.objectContaining({ step: "USDC deposit", chain: "EVM", kind: "tx" })]) },
    });
    const card = (await (await fetch(`${base}/.well-known/agent.json`)).json()) as { fleet: unknown[]; url: string };
    expect(card.url).toBe("https://desk.example");
    expect(card.fleet).toEqual([expect.objectContaining({ ensName: "backrun-g1.ghostdesk.eth", role: "BACKRUN", status: "ACTIVE" })]);
  });

  it("shocks the market, runs the RFQ (no Prime quote → v4 fallback), and cools down for an epoch", async () => {
    const { r, post, genesisBody, advance } = await api();
    await post("/api/genesis/register-root", genesisBody);
    await post("/api/agents/spawn", genome);
    expect(await post("/api/chaos/whale-swap")).toMatchObject({ status: 200, json: { stress: 1, dumpTx: null, award: null, execution: null } });
    expect(r.events.filter((e: WsEvent) => e.type === "RFQ")).toEqual([expect.objectContaining({ outcome: "FALLBACK" })]);
    expect(await post("/api/chaos/whale-swap")).toMatchObject({ status: 429 });
    advance(DAEMON.EPOCH_MS);
    expect(await post("/api/chaos/whale-swap")).toMatchObject({ status: 200 });
  });

  it("dumps route tokens into the entry pool on chain when the backrun route is deployed", async () => {
    const pool = { currency0: requireContract("EntropyRebateHook"), currency1: requireContract("EntropyRebateHook"), fee: 500, tickSpacing: 10, hooks: requireContract("EntropyRebateHook") };
    const { r, post } = await api({ entry: pool, exit: pool, swapRouter: requireContract("EntropyRebateHook") });
    expect(await post("/api/chaos/whale-swap")).toMatchObject({ status: 200, json: { dumpTx: expect.stringMatching(/^0x/) } });
    expect(r.evm.dumps).toEqual([CHAOS.WHALE_DUMP_ROUTE_TOKEN6]);
  });

  it("refuses a whale shock when the entry pool is drained, naming the reseed command", async () => {
    const pool = { currency0: requireContract("EntropyRebateHook"), currency1: requireContract("EntropyRebateHook"), fee: 500, tickSpacing: 10, hooks: requireContract("EntropyRebateHook") };
    const { r, post } = await api({ entry: pool, exit: pool, swapRouter: requireContract("EntropyRebateHook") });
    r.evm.quote = { ...r.evm.quote, entryLiquidity: 0n };
    expect(await post("/api/chaos/whale-swap")).toMatchObject({ status: 409, json: { error: expect.stringContaining("Pools.s.sol") } });
    expect(r.evm.dumps).toEqual([]);
  });

  it("freezes the vault when a clone replays a burned leaf with a new intent", async () => {
    const { r, post, genesisBody, relayDeps } = await api();
    await post("/api/genesis/register-root", genesisBody);
    const agent = (await post("/api/agents/spawn", genome)).json as { agentId: number };
    expect(await post("/api/chaos/clone-attack")).toMatchObject({ status: 409 });
    const { seed, leafExpiry } = await masterSeed(r.store);
    const real = await signRelay(r.deps.quantum, seed, leafPolicies(genome.params.maxSpendUsdcPerLeaf, leafExpiry), { agentId: agent.agentId, leafIndex: 0, target: requireContract("EntropyRebateHook"), spendAmountUsdc: "100" }, "0x01", 2_000);
    await relay(relayDeps, real);
    expect(await post("/api/chaos/clone-attack")).toMatchObject({ status: 200, json: { kind: "CLONE_FROZEN", agentId: agent.agentId, leafIndex: 0 } });
    expect(r.store.agent(agent.agentId)?.status).toBe("CLONE_FROZEN");
  });

  it("replays a leaf burned on chain, not the last one the desk claimed (whose relay may have reverted)", async () => {
    const { r, post, genesisBody, relayDeps } = await api();
    await post("/api/genesis/register-root", genesisBody);
    const agent = (await post("/api/agents/spawn", genome)).json as { agentId: number };
    const { seed, leafExpiry } = await masterSeed(r.store);
    const real = await signRelay(r.deps.quantum, seed, leafPolicies(genome.params.maxSpendUsdcPerLeaf, leafExpiry), { agentId: agent.agentId, leafIndex: 0, target: requireContract("EntropyRebateHook"), spendAmountUsdc: "100" }, "0x01", 2_000);
    await relay(relayDeps, real);
    // Leaves 1 and 2 were claimed for relays that reverted on chain.
    r.store.updateAgent(agent.agentId, { nextLeafIndex: 3 });
    expect(await post("/api/chaos/clone-attack")).toMatchObject({ status: 200, json: { kind: "CLONE_FROZEN", leafIndex: 0 } });
  });
});
