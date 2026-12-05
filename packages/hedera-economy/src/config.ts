// Hedera config from env, parsed once at boot. A missing or malformed variable throws and names it, never its value.
import { deployments, HederaEntityId, HederaNetwork, type DeploymentsConfig } from "@ghostdesk/shared";
import { z } from "zod";
import { Secret } from "./secret";

const HederaEnv = z.object({
  CEO_HEDERA_ACCOUNT_ID: HederaEntityId,
  CEO_HEDERA_PRIVATE_KEY: z.string().min(1),
  HEDERA_NETWORK: HederaNetwork,
  HEDERA_MIRROR_NODE_URL: z.url(),
  X402_FACILITATOR_URL: z.url(),
});

export interface HederaConfig {
  network: HederaNetwork;
  ceoAccountId: string;
  ceoPrivateKey: Secret;
  mirrorNodeUrl: string;
  facilitatorUrl: string;
  usdcTokenId: string;
  /** The ledger topic recorded for this network, or null until the first run creates one. */
  hcsTopicId: string | null;
}

export function loadHederaConfig(env: Record<string, string | undefined>, d: DeploymentsConfig = deployments): HederaConfig {
  const parsed = HederaEnv.safeParse(env);
  if (!parsed.success) {
    const vars = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`hedera config: missing or malformed ${vars.join(", ")} (see .env.example)`);
  }
  const e = parsed.data;
  const onNetwork = d.hedera[e.HEDERA_NETWORK];
  return {
    network: e.HEDERA_NETWORK,
    ceoAccountId: e.CEO_HEDERA_ACCOUNT_ID,
    ceoPrivateKey: new Secret(e.CEO_HEDERA_PRIVATE_KEY),
    mirrorNodeUrl: e.HEDERA_MIRROR_NODE_URL.replace(/\/+$/, ""),
    facilitatorUrl: e.X402_FACILITATOR_URL.replace(/\/+$/, ""),
    usdcTokenId: onNetwork.usdcTokenId,
    hcsTopicId: onNetwork.hcsTopicId,
  };
}
