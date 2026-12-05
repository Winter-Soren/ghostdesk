// ENS config from env, parsed once at boot. A missing or malformed variable throws and names it, never its value.
import { deployments, type DeploymentsConfig, type EnsDeployment } from "@ghostdesk/shared";
import type { Address } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { z } from "zod";

const EnsEnv = z.object({
  CEO_EVM_PRIVATE_KEY: z.string().regex(/^(0x)?[0-9a-fA-F]{64}$/),
  ENS_RPC_URL: z.url(),
  ENS_CHAIN_ID: z.coerce.number().int().positive(),
  ENS_PARENT_DOMAIN: z.string().regex(/^[a-z0-9-]+\.eth$/),
});

export interface EnsConfig {
  /** Signs locally; the key never leaves viem's account object. */
  ceo: PrivateKeyAccount;
  rpcUrl: string;
  chainId: number;
  /** e.g. ghostdesk.eth */
  parent: string;
  /** The label of the parent under .eth, e.g. ghostdesk */
  parentLabel: string;
  /** The deployments.json profile ENS_CHAIN_ID names. */
  profile: "sepolia" | "mainnet";
  deployment: EnsDeployment;
}

export function loadEnsConfig(env: Record<string, string | undefined>, d: DeploymentsConfig = deployments): EnsConfig {
  const parsed = EnsEnv.safeParse(env);
  if (!parsed.success) {
    const vars = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`ens config: missing or malformed ${vars.join(", ")} (see .env.example)`);
  }
  const e = parsed.data;
  const profile = (["sepolia", "mainnet"] as const).find((p) => d.ens[p]?.chainId === e.ENS_CHAIN_ID);
  const deployment = profile && d.ens[profile];
  if (!profile || !deployment) throw new Error(`ens config: deployments.json has no ENS profile for ENS_CHAIN_ID ${e.ENS_CHAIN_ID}`);
  const key = (e.CEO_EVM_PRIVATE_KEY.startsWith("0x") ? e.CEO_EVM_PRIVATE_KEY : `0x${e.CEO_EVM_PRIVATE_KEY}`) as `0x${string}`;
  return {
    ceo: privateKeyToAccount(key),
    rpcUrl: e.ENS_RPC_URL,
    chainId: e.ENS_CHAIN_ID,
    parent: e.ENS_PARENT_DOMAIN,
    parentLabel: e.ENS_PARENT_DOMAIN.slice(0, -".eth".length),
    profile,
    deployment,
  };
}

/** The fleet's own proxies; throws until `ens:setup` has deployed them. */
export function requireFleet(config: EnsConfig): { userRegistry: Address; resolver: Address } {
  const { UserRegistry, Resolver } = config.deployment.fleet;
  if (!UserRegistry || !Resolver) throw new Error(`ens-fleet: run ens:setup first (deployments.json ens.${config.profile}.fleet is empty)`);
  return { userRegistry: UserRegistry, resolver: Resolver };
}
