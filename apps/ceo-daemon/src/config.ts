// Daemon config from env, parsed once at boot. Every bad variable across all subsystems is named in one error;
// values never are. Only the three bootstrap secrets are secret (AGENTS.md §3.1).
import { loadEnsConfig, type EnsConfig } from "@ghostdesk/ens-fleet";
import { loadHederaConfig, type HederaConfig } from "@ghostdesk/hedera-economy";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deployments } from "@ghostdesk/shared";
import type { Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { z } from "zod";

const DaemonEnv = z.object({
  CEO_EVM_PRIVATE_KEY: z.string().regex(/^(0x)?[0-9a-fA-F]{64}$/),
  CEO_DAEMON_PORT: z.coerce.number().int().min(1).max(65_535),
  GHOSTDESK_DB_PATH: z.string().min(1),
  /** The daemon's public base URL (also what the browser calls): A2A cards and ENS endpoints point under it. */
  NEXT_PUBLIC_CEO_API_URL: z.url(),
  EVM_RPC_URL: z.url(),
  EVM_CHAIN_ID: z.coerce.number().int().positive(),
  LLM_X402_URL: z.union([z.url(), z.literal("")]).optional(),
  LLM_X402_MODEL_FAST: z.string().optional(),
  LLM_X402_MODEL_FRONTIER: z.string().optional(),
});

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export interface DaemonConfig {
  port: number;
  dbPath: string;
  publicUrl: string;
  /** The CEO's EVM key, held only inside viem's account and the state-db key derivation. */
  ceoEvm: PrivateKeyAccount;
  ceoEvmKey: Hex;
  evm: { rpcUrl: string; chainId: number };
  hedera: HederaConfig;
  ens: EnsConfig;
  llm: { url: string; models: { FAST: string; FRONTIER: string } } | null;
}

function attempt<T>(load: () => T, errors: string[]): T | undefined {
  try {
    return load();
  } catch (error) {
    errors.push((error as Error).message);
    return undefined;
  }
}

export function loadDaemonConfig(env: Record<string, string | undefined>): DaemonConfig {
  const errors: string[] = [];
  const parsed = DaemonEnv.safeParse(env);
  if (!parsed.success) {
    const vars = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    errors.push(`daemon config: missing or malformed ${vars.join(", ")}`);
  }
  const hedera = attempt(() => loadHederaConfig(env), errors);
  const ens = attempt(() => loadEnsConfig(env), errors);
  const e = parsed.data;
  if (e && e.EVM_CHAIN_ID !== deployments.evm.chainId) {
    errors.push(`daemon config: EVM_CHAIN_ID ${e.EVM_CHAIN_ID} is not deployments.json's ${deployments.evm.chainId}`);
  }
  if (!e || !hedera || !ens || errors.length > 0) throw new Error(`${errors.join("; ")} (see .env.example)`);

  const key = (e.CEO_EVM_PRIVATE_KEY.startsWith("0x") ? e.CEO_EVM_PRIVATE_KEY : `0x${e.CEO_EVM_PRIVATE_KEY}`) as Hex;
  const llm = e.LLM_X402_URL && e.LLM_X402_MODEL_FAST && e.LLM_X402_MODEL_FRONTIER
    ? { url: e.LLM_X402_URL, models: { FAST: e.LLM_X402_MODEL_FAST, FRONTIER: e.LLM_X402_MODEL_FRONTIER } }
    : null;
  return {
    port: e.CEO_DAEMON_PORT,
    // Relative to the repo root, like every other path in .env; ":memory:" stays as is.
    dbPath: e.GHOSTDESK_DB_PATH === ":memory:" || isAbsolute(e.GHOSTDESK_DB_PATH) ? e.GHOSTDESK_DB_PATH : resolve(REPO_ROOT, e.GHOSTDESK_DB_PATH),
    publicUrl: e.NEXT_PUBLIC_CEO_API_URL.replace(/\/+$/, ""),
    ceoEvm: privateKeyToAccount(key),
    ceoEvmKey: key,
    evm: { rpcUrl: e.EVM_RPC_URL, chainId: e.EVM_CHAIN_ID },
    hedera,
    ens,
    llm,
  };
}
