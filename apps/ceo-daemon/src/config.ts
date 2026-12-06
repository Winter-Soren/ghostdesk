// Daemon config from env, parsed once at boot. Every bad variable across all subsystems is named in one error;
// values never are. The three bootstrap secrets, plus the optional LLM_KEY_* (decision 017), are secret.
import { loadEnsConfig, type EnsConfig } from "@ghostdesk/ens-fleet";
import { loadHederaConfig, loadLlmConfig, type HederaConfig, type LlmConfig } from "@ghostdesk/hedera-economy";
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
  /** "1" starts a fresh ledger: ignore the HCS topic deployments.json pins and create one (pnpm start:scratch). */
  GHOSTDESK_SCRATCH: z.string().optional(),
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
  /** System-2's provider, or null when none is configured (workers then decide with System-1). */
  llm: LlmConfig | null;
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
  const llm = attempt(() => loadLlmConfig(env), errors);
  const e = parsed.data;
  if (e && e.EVM_CHAIN_ID !== deployments.evm.chainId) {
    errors.push(`daemon config: EVM_CHAIN_ID ${e.EVM_CHAIN_ID} is not deployments.json's ${deployments.evm.chainId}`);
  }
  if (!e || !hedera || !ens || llm === undefined || errors.length > 0) throw new Error(`${errors.join("; ")} (see .env.example)`);

  const key = (e.CEO_EVM_PRIVATE_KEY.startsWith("0x") ? e.CEO_EVM_PRIVATE_KEY : `0x${e.CEO_EVM_PRIVATE_KEY}`) as Hex;
  return {
    port: e.CEO_DAEMON_PORT,
    // Relative to the repo root, like every other path in .env; ":memory:" stays as is.
    dbPath: e.GHOSTDESK_DB_PATH === ":memory:" || isAbsolute(e.GHOSTDESK_DB_PATH) ? e.GHOSTDESK_DB_PATH : resolve(REPO_ROOT, e.GHOSTDESK_DB_PATH),
    publicUrl: e.NEXT_PUBLIC_CEO_API_URL.replace(/\/+$/, ""),
    ceoEvm: privateKeyToAccount(key),
    ceoEvmKey: key,
    evm: { rpcUrl: e.EVM_RPC_URL, chainId: e.EVM_CHAIN_ID },
    hedera: e.GHOSTDESK_SCRATCH === "1" ? { ...hedera, hcsTopicId: null } : hedera,
    ens,
    llm,
  };
}
