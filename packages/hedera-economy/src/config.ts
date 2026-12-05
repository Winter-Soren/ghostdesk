// Hedera config from env, parsed once at boot. A missing or malformed variable throws and names it, never its value.
import { deployments, HederaEntityId, type DeploymentsConfig } from "@ghostdesk/shared";
import { z } from "zod";
import { Secret } from "./secret";

const HederaEnv = z.object({
  CEO_HEDERA_ACCOUNT_ID: HederaEntityId,
  CEO_HEDERA_PRIVATE_KEY: z.string().min(1),
  HEDERA_NETWORK: z.enum(["mainnet", "testnet"]),
  HEDERA_MIRROR_NODE_URL: z.url(),
  X402_FACILITATOR_URL: z.url(),
});

export interface HederaConfig {
  network: "mainnet" | "testnet";
  ceoAccountId: string;
  ceoPrivateKey: Secret;
  mirrorNodeUrl: string;
  facilitatorUrl: string;
  usdcTokenId: string;
}

export function loadHederaConfig(env: Record<string, string | undefined>, d: DeploymentsConfig = deployments): HederaConfig {
  const parsed = HederaEnv.safeParse(env);
  if (!parsed.success) {
    const vars = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`hedera config: missing or malformed ${vars.join(", ")} (see .env.example)`);
  }
  const e = parsed.data;
  if (e.HEDERA_NETWORK !== d.hedera.network) {
    throw new Error(`hedera config: HEDERA_NETWORK=${e.HEDERA_NETWORK} but deployments.json is for ${d.hedera.network}`);
  }
  return {
    network: e.HEDERA_NETWORK,
    ceoAccountId: e.CEO_HEDERA_ACCOUNT_ID,
    ceoPrivateKey: new Secret(e.CEO_HEDERA_PRIVATE_KEY),
    mirrorNodeUrl: e.HEDERA_MIRROR_NODE_URL.replace(/\/+$/, ""),
    facilitatorUrl: e.X402_FACILITATOR_URL.replace(/\/+$/, ""),
    usdcTokenId: d.hedera.usdcTokenId,
  };
}
