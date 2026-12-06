// The control API the terminal calls (M4.12): photon genesis, spawning, the two chaos buttons, and the live A2A
// card. Every body is parsed at the boundary; a refused request names why with its status code.
// shortcut: unauthenticated by design (judges click these on testnet); spend is bounded by the fleet cap, genesis
// runs once per firm, and each chaos route cools down for an epoch. Add an operator signature before mainnet.
import { agentCard, AgentGenome, CHAOS, DAEMON, ROLE_TRAITS, WORKER, requireContract } from "@ghostdesk/shared";
import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { createDesk } from "./desk";
import type { BackrunRoute } from "./evm";
import { FleetFullError } from "./fleet";
import type { MarketDesk } from "./market";
import { INTENT_TTL_SEC, relay, signRelay, type RelayDeps } from "./relayer";
import { runRfq } from "./rfq";
import { describeTick } from "./worker";
import { CeoUnderfundedError, genesis, GenesisError, leafPolicies, masterSeed, spawnAgent, spawnReceipt, type SpawnDeps } from "./spawn";

export interface ControlDeps {
  spawn: SpawnDeps;
  relay: RelayDeps;
  market: MarketDesk;
  desk: Pick<ReturnType<typeof createDesk>, "tickWorker">;
  /** deployments.json `evm.pools`: where the whale dumps on chain; null skips the on-chain half. */
  route: BackrunRoute | null;
  card: { url: string; hederaNetwork: "mainnet" | "testnet"; hcsTopicId: string };
  nowMs(): number;
}

/** Two seconds of camera frames, base64. */
const GenesisBody = z.object({ samples: z.string().min(1).regex(/^[A-Za-z0-9+/]+=*$/, "expected base64") });
const CloneBody = z.object({ agentId: z.number().int().positive().optional() });
/** A clone holding a leaked seed signs a new intent on a leaf the real worker already burned. */
const CLONE_INTENT_DATA = "0xc1";

class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function createControlRouter(d: ControlDeps): Router {
  const router = Router();
  router.use(express.json({ limit: "1mb" }));
  const lastMs = new Map<string, number>();
  const coolDown = (route: string) => {
    const last = lastMs.get(route);
    if (last !== undefined && d.nowMs() - last < DAEMON.EPOCH_MS) throw new Refused(429, `${route} cools down for one epoch`);
    lastMs.set(route, d.nowMs());
  };
  const handle = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      // Outcomes carry usdc6 bigints; JSON has no bigint, so they go out as decimal strings.
      res.type("json").send(JSON.stringify(await fn(req), (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v)));
    } catch (e) {
      const err = e as Error;
      const status = e instanceof Refused ? e.status : e instanceof z.ZodError ? 400 : e instanceof GenesisError || e instanceof FleetFullError || e instanceof CeoUnderfundedError ? 409 : 500;
      res.status(status).json({ error: err.message });
    }
  };

  router.post("/api/genesis/register-root", handle(async (req) => {
    const { samples } = GenesisBody.parse(req.body);
    return genesis(d.spawn, new Uint8Array(Buffer.from(samples, "base64")));
  }));

  router.post("/api/agents/spawn", handle(async (req) => {
    const genome = AgentGenome.parse(req.body);
    const agent = await spawnAgent(d.spawn, genome);
    return { ...agent, txs: await spawnReceipt(d.spawn.store, genome.label) };
  }));

  router.post("/api/chaos/whale-swap", handle(async () => {
    coolDown("whale-swap");
    // A dump into a pool with no liquidity left reverts, and a drained pool leaves every worker holding for lack of a gap.
    if (d.route && (await d.spawn.evm.routeQuote(d.route)).entryLiquidity === 0n) {
      throw new Refused(409, "the entry pool is drained: no whale dump or backrun can run. Redeploy the route pools with packages/contracts/script/Pools.s.sol");
    }
    d.market.whaleShock();
    // The on-chain half: route tokens dumped into the entry pool reopen the gap the next backrun closes.
    const dumpTx = d.route ? await d.spawn.evm.whaleDump(d.route, CHAOS.WHALE_DUMP_ROUTE_TOKEN6) : null;
    const market = d.market.state();
    const report = await d.spawn.quantum.marketEntropy(market);
    const traders = d.spawn.store.liveAgents().filter((a) => a.status === "ACTIVE" && ROLE_TRAITS[a.genome.role].trades);
    const { toxicityScore } = await d.spawn.quantum.mpsRisk({ swapSizeNorm: 1, poolImbalance: Math.min(1, Math.abs(market.poolImbalances[0])), entropy: report.entropy, coherenceGap: report.coherenceGap });
    // A worker's quote is genome data: its appetite for the expected edge.
    const award = await runRfq(d.spawn.bus, { rfqId: `whale-${d.nowMs()}`, toxicityScore }, traders.map((a) => ({
      agentId: a.agentId, creditScore: a.creditScore, quote: async () => Math.round(WORKER.EXPECTED_EDGE_BPS * a.genome.params.riskAppetite),
    })));
    const winner = award && traders.find((a) => a.agentId === award.agentId);
    const execution = winner ? await d.desk.tickWorker(winner, report, market).catch((e: Error) => ({ kind: "FAILED" as const, error: e.message })) : null;
    if (winner && execution && execution.kind !== "FAILED") d.spawn.bus.publish({ type: "WORKER_DECISION", agentId: winner.agentId, ts: Math.floor(d.nowMs() / 1000), ...describeTick(execution) });
    return { stress: d.market.stress, dumpTx, toxicityScore, award, execution };
  }));

  router.post("/api/chaos/clone-attack", handle(async (req) => {
    const { agentId } = CloneBody.parse(req.body ?? {});
    const live = d.spawn.store.liveAgents().filter((a) => a.status === "ACTIVE" && a.nextLeafIndex > 0 && (agentId === undefined || a.agentId === agentId));
    // The burn must be on chain: a leaf the desk claimed whose relay reverted was never burned, and replaying it would
    // run as a fresh trade instead of tripping the clone check.
    let victim: (typeof live)[number] | undefined;
    let leafIndex = 0;
    for (const a of live) {
      const burned = await d.spawn.evm.burnedLeaves(a.agentId);
      if (burned === 0n) continue;
      [victim, leafIndex] = [a, burned.toString(2).length - 1];
      break;
    }
    if (!victim) throw new Refused(409, "no ACTIVE agent has burned a leaf on chain yet: a clone needs a leaf the real worker already spent");
    coolDown("clone-attack");
    const { seed, leafExpiry } = await masterSeed(d.spawn.store);
    const policies = leafPolicies(victim.genome.params.maxSpendUsdcPerLeaf, leafExpiry);
    const proposal = { agentId: victim.agentId, leafIndex, target: requireContract("EntropyRebateHook"), spendAmountUsdc: "1" };
    const forged = await signRelay(d.spawn.quantum, seed, policies, proposal, CLONE_INTENT_DATA, Math.floor(d.nowMs() / 1000) + INTENT_TTL_SEC);
    return relay(d.relay, forged);
  }));

  router.get("/.well-known/agent.json", (_req, res) => {
    const fleet = d.spawn.store.liveAgents().map((a) => ({ agentId: a.agentId, ensName: `${a.label}.${d.spawn.parent}`, role: a.genome.role, status: a.status, creditScore: a.creditScore }));
    res.json(agentCard({ ...d.card, fleet }));
  });
  return router;
}
