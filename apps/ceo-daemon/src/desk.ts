// The desk composes one WorkerRuntime per live agent with its real ports (decision 015 §1): every paid call goes
// through the worker's own x402 payer against the CEO's gateway: heartbeat, System-2, the attested entropy collapse,
// Ghost Gas for the relay, and the PoCP that unlocks a Prime tier.
import { EntropyCollapse, GasSponsorReceipt, HeartbeatLease, publishLedgerMessage, type LedgerContext } from "@ghostdesk/hedera-economy";
import type { EnsFirewall } from "@ghostdesk/ens-fleet";
import { creditTerms, isPrime, pocpExpected, ruleSystemOne } from "@ghostdesk/metabolic-core";
import { MarketState, SPAWN, SystemOneDecision, WOTS, X402_PRICE_USDC6, X402_ROUTES, deployments, requireContract, type EntropyReport, type IQuantumCore, type PoolKey } from "@ghostdesk/shared";
import { z } from "zod";
import { pocpKey } from "./epoch";
import type { EvmPort } from "./evm";
import { Fleet } from "./fleet";
import { PaidCallError, type PayGateway } from "./payer";
import { backrunRoomUsdc6 } from "./gap";
import { backrunData, INTENT_TTL_SEC, signRelay } from "./relayer";
import { leafPolicies, masterSeed } from "./spawn";
import type { AgentRow, Store } from "./store";
import { WorkerRuntime, type TickOutcome } from "./worker";

export class NoBackrunRouteError extends Error {
  readonly code = "NO_BACKRUN_ROUTE";
}

export class LeafUsedError extends Error {
  readonly code = "LEAF_USED";
}

/** The first leaf above every leaf burned on chain. */
const nextUnburned = (burned: bigint): number => (burned === 0n ? 0 : burned.toString(2).length);

export interface DeskDeps {
  quantum: IQuantumCore;
  store: Store;
  evm: Pick<EvmPort, "vaultBalanceUsdc6" | "burnedLeaves" | "routeQuote">;
  ens: Pick<EnsFirewall, "standing">;
  ledger: LedgerContext;
  /** deployments.json `evm.pools`; null until the Base Sepolia pools exist. */
  route: { entry: PoolKey; exit: PoolKey } | null;
  /** The worker's x402 payer against the CEO's own gateway. */
  payer(agentId: number): Promise<PayGateway>;
  nowSec(): number;
}

const LlmAnswer = z.object({ decision: SystemOneDecision });
const PocpIssued = z.object({ challengeId: z.string().min(1), issuedAtMs: z.number(), market: MarketState, swapSizeNorm: z.number() });

export function createDesk(d: DeskDeps) {
  const fleet = new Fleet();

  async function paid<T>(agentId: number, route: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
    const { status, json } = await (await d.payer(agentId))(route, body);
    if (status !== 200) throw new PaidCallError(`desk: ${route} answered ${status} for agent ${agentId}`);
    return schema.parse(json);
  }

  /**
   * A WOTS+ leaf signs one intent, ever: two signatures on one leaf leak chain values, and once either lands, anyone
   * can replay the other and freeze the vault. So the leaf is marked used before it is signed, and a revert, timeout or
   * crash afterwards wastes it instead of re-signing it. Synchronous, so no other tick can claim it in between.
   */
  function claimLeaf(agentId: number, leafIndex: number): void {
    const row = d.store.agent(agentId);
    if (!row || leafIndex < row.nextLeafIndex) throw new LeafUsedError(`desk: leaf ${leafIndex} of agent ${agentId} is already used`);
    d.store.updateAgent(agentId, { nextLeafIndex: leafIndex + 1 });
  }

  /** A restored state db can lag the chain: never start below the highest leaf the vault has burned. */
  async function resumeFromChain(agentId: number): Promise<void> {
    const onChain = nextUnburned(await d.evm.burnedLeaves(agentId));
    const row = d.store.agent(agentId);
    if (row && onChain > row.nextLeafIndex) d.store.updateAgent(agentId, { nextLeafIndex: onChain });
  }

  function runtime(agent: AgentRow): WorkerRuntime {
    const id = agent.agentId;
    const known = fleet.workers.get(id);
    if (known) return known;
    for (const a of fleet.workers.keys()) if (d.store.agent(a)?.status !== "ACTIVE") fleet.remove(a);
    const leafCap = agent.genome.params.maxSpendUsdcPerLeaf;
    const worker = new WorkerRuntime(
      { agentId: id, genome: agent.genome, operatingSeedUsdc6: SPAWN.HEDERA_SEED_USDC6, target: requireContract("EntropyRebateHook"), leafCapUsdc6: BigInt(leafCap) },
      {
        quantum: d.quantum,
        systemOne: ruleSystemOne,
        async buySystemTwo(tier, input) {
          const { status, json } = await (await d.payer(id))(X402_ROUTES.LLM, { agentId: id, tier, input });
          if (status === 404) return null; // nothing for sale (no upstream, or Eco/Demo)
          if (status !== 200) throw new PaidCallError(`desk: /llm answered ${status} for agent ${id}`);
          return LlmAnswer.parse(json).decision;
        },
        payHeartbeat: async () => (await paid(id, X402_ROUTES.HEARTBEAT, { agentId: id }, HeartbeatLease)).leaseUntil,
        firewall: {
          quantum: d.quantum,
          agentStatus: async (agentId) => (await d.ens.standing(d.store.agent(agentId)?.label ?? ""))?.status ?? "TERMINATED",
          leafPolicy: async (agentId, leafIndex) => {
            const row = d.store.agent(agentId);
            if (!row || leafIndex < row.nextLeafIndex) return null;
            return leafPolicies(leafCap, (await masterSeed(d.store)).leafExpiry)[leafIndex] ?? null;
          },
        },
        vaultBalanceUsdc6: () => d.evm.vaultBalanceUsdc6(id),
        async operatingBalanceUsdc6() {
          const account = (await d.store.workerAccounts().get(id))?.accountId;
          return account ? d.ledger.port.usdcBalance(account) : 0n;
        },
        async backrunRoomUsdc6(maxSpendUsdc6) {
          if (!d.route) throw new NoBackrunRouteError("desk: deployments.json evm.pools is null (no Base Sepolia backrun pools yet)");
          const q = await d.evm.routeQuote(d.route);
          // A trip that cannot even cover its Ghost Gas is not worth a leaf.
          return backrunRoomUsdc6(d.route, deployments.evm.external.USDC, requireContract("EntropyRebateHook"), q, maxSpendUsdc6, X402_PRICE_USDC6.GAS_SPONSOR);
        },
        async execute(proposal) {
          if (!d.route) throw new NoBackrunRouteError("desk: deployments.json evm.pools is null (no Base Sepolia backrun pools yet)");
          const { attestation } = await paid(id, X402_ROUTES.ENTROPY_COLLAPSE, { agentId: id, basis: 0 }, EntropyCollapse);
          const { seed, leafExpiry } = await masterSeed(d.store);
          claimLeaf(id, proposal.leafIndex);
          const req = await signRelay(d.quantum, seed, leafPolicies(leafCap, leafExpiry), proposal, backrunData(d.route, attestation), d.nowSec() + INTENT_TTL_SEC);
          await paid(id, X402_ROUTES.GAS_SPONSOR, req, GasSponsorReceipt);
        },
        log: async (message) => void (await publishLedgerMessage(d.ledger.port, d.ledger.topicId, message)),
        nowSec: d.nowSec,
      },
      agent.nextLeafIndex,
      WOTS.LEAVES,
    );
    fleet.add(worker);
    return worker;
  }

  /** A score held one point below a Prime tier is the PoCP gate: the worker takes that tier's challenge itself. */
  async function takePocpIfGated(agent: AgentRow): Promise<void> {
    const target = creditTerms(agent.creditScore + 1);
    if (!isPrime(target.min) || target.min !== agent.creditScore + 1) return;
    if (await d.store.get(pocpKey(agent.agentId, target.tier))) return;
    const id = agent.agentId;
    const { challengeId, ...challenge } = await paid(id, X402_ROUTES.POCP_CHALLENGE, { agentId: id, targetTier: target.tier }, PocpIssued);
    const want = await pocpExpected(challenge, d.quantum);
    await paid(id, X402_ROUTES.POCP_ANSWER.replace(":challengeId", challengeId), { recommendedAction: want.recommendedAction, mpsCommitmentHash: want.mpsCommitmentHash }, z.unknown());
  }

  return {
    async tickWorker(agent: AgentRow, report: EntropyReport, market: MarketState): Promise<TickOutcome> {
      await takePocpIfGated(agent);
      if (!fleet.workers.has(agent.agentId)) await resumeFromChain(agent.agentId);
      const worker = runtime(agent);
      worker.nextLeafIndex = d.store.agent(agent.agentId)?.nextLeafIndex ?? worker.nextLeafIndex;
      return worker.tick(report, market);
    },
  };
}
