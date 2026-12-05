// ENSIP-26 A2A discovery card for ceo.ghostdesk.eth, served at /.well-known/agent.json
// (rewritten in next.config.ts). Every address comes from deployments.json.
import { BUDGET, PROJECT, REBATE, STRATEGY_ROLES, X402_ROUTES, deployments } from "@ghostdesk/shared";
import { CEO_API_URL, HEDERA_NETWORK, hederaDeployment } from "@/lib/env";

export const dynamic = "force-static";

export function GET() {
  const { evm } = deployments;
  return Response.json({
    name: `ceo.${PROJECT.ENS_PARENT}`,
    description: "The self-policing financial operating system that funds, scores, and protects autonomous AI trading agents.",
    url: CEO_API_URL,
    version: "0.1.0",
    provider: { organization: PROJECT.NAME, url: CEO_API_URL },
    capabilities: { streaming: true, pushNotifications: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      { id: "entropy-collapse", name: "Lüders entropy collapse", description: `Paid S(ρ) query; ΔS = 0 is refunded. Rebate ${REBATE.BASE_BPS}→${REBATE.MAX_BPS} bps.`, endpoint: `${CEO_API_URL}${X402_ROUTES.ENTROPY_COLLAPSE}` },
      { id: "llm", name: "Metered reasoning", description: "x402-metered LLM call for worker agents.", endpoint: `${CEO_API_URL}${X402_ROUTES.LLM}` },
      { id: "heartbeat", name: "Worker heartbeat", description: "Paid liveness tick; a missed heartbeat lowers the worker's credit score.", endpoint: `${CEO_API_URL}${X402_ROUTES.HEARTBEAT}` },
      { id: "signal", name: "Worker signals", description: `Per-worker signal feed; roles: ${STRATEGY_ROLES.join(", ")}.`, endpoint: `${CEO_API_URL}${X402_ROUTES.SIGNAL}` },
    ],
    payments: { protocol: "x402", network: `hedera-${HEDERA_NETWORK}`, asset: "USDC", hcsTopicId: hederaDeployment.hcsTopicId },
    limits: { maxConcurrentWorkers: BUDGET.MAX_CONCURRENT_WORKERS, performancePayoutCapUsd: BUDGET.PERFORMANCE_PAYOUT_CAP_USD },
    evm: { chainId: evm.chainId, qpuSigner: evm.qpuSigner, contracts: evm.contracts },
  });
}
