// The ENSIP-26 A2A card for ceo.ghostdesk.eth, built in one place: apps/web serves it statically, ceo-daemon serves
// it at /.well-known/agent.json with the live fleet (the URL every worker's `agent-endpoint[a2a]` record names).
import { BUDGET, PROJECT, REBATE, STRATEGY_ROLES, X402_ROUTES } from "./constants";
import { deployments } from "./deployments";

export interface AgentCardFleetEntry {
  agentId: number;
  ensName: string;
  role: string;
  status: string;
  creditScore: number;
}

export function agentCard(o: { url: string; hederaNetwork: "mainnet" | "testnet"; hcsTopicId: string | null; fleet: readonly AgentCardFleetEntry[] }) {
  const { evm } = deployments;
  return {
    name: `ceo.${PROJECT.ENS_PARENT}`,
    description: "The self-policing financial operating system that funds, scores, and protects autonomous AI trading agents.",
    url: o.url,
    version: "0.1.0",
    provider: { organization: PROJECT.NAME, url: o.url },
    capabilities: { streaming: true, pushNotifications: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      { id: "entropy-collapse", name: "Lüders entropy collapse", description: `Paid S(ρ) query; ΔS = 0 is refunded. Rebate ${REBATE.BASE_BPS}→${REBATE.MAX_BPS} bps.`, endpoint: `${o.url}${X402_ROUTES.ENTROPY_COLLAPSE}` },
      { id: "llm", name: "Metered reasoning", description: "x402-metered LLM call for worker agents.", endpoint: `${o.url}${X402_ROUTES.LLM}` },
      { id: "heartbeat", name: "Worker heartbeat", description: "Paid liveness tick; a missed heartbeat lowers the worker's credit score.", endpoint: `${o.url}${X402_ROUTES.HEARTBEAT}` },
      { id: "signal", name: "Worker signals", description: `Per-worker signal feed; roles: ${STRATEGY_ROLES.join(", ")}.`, endpoint: `${o.url}${X402_ROUTES.SIGNAL}` },
    ],
    payments: { protocol: "x402", network: `hedera-${o.hederaNetwork}`, asset: "USDC", hcsTopicId: o.hcsTopicId },
    limits: { maxConcurrentWorkers: BUDGET.MAX_CONCURRENT_WORKERS, performancePayoutCapUsd: BUDGET.PERFORMANCE_PAYOUT_CAP_USD },
    evm: { chainId: evm.chainId, qpuSigner: evm.qpuSigner, contracts: evm.contracts },
    fleet: o.fleet,
  };
}
