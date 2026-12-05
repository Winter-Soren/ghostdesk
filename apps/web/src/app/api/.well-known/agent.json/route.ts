// ENSIP-26 A2A discovery card for ceo.ghostdesk.eth, served at /.well-known/agent.json (rewritten in next.config.ts).
// The static copy: the live one, with the fleet, is ceo-daemon's own /.well-known/agent.json.
import { agentCard } from "@ghostdesk/shared";
import { CEO_API_URL, HEDERA_NETWORK, hederaDeployment } from "@/lib/env";

export const dynamic = "force-static";

export function GET() {
  return Response.json(agentCard({ url: CEO_API_URL, hederaNetwork: HEDERA_NETWORK, hcsTopicId: hederaDeployment.hcsTopicId, fleet: [] }));
}
