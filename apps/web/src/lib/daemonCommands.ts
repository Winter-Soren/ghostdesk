import { Address, AgentGenome, DAEMON, HederaEntityId, SPAWN, TxRef } from "@ghostdesk/shared";
import { createWalletClient, custom, isAddressEqual, type EIP1193Provider } from "viem";
import { z } from "zod";
import type { Commands, SpawnResult } from "../store/useGhostDeskStore";
import { CEO_API_URL } from "./env";
import { LIVE, SANDBOX } from "./params";

/** POSTs to ceo-daemon's control API; a refusal throws with the daemon's own reason. */
async function control<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${CEO_API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(LIVE.CONTROL_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(`ceo-daemon ${path}: ${json.error ?? res.status}`);
  return json as T;
}

const SpawnReply = z.object({ agentId: z.number().int(), txs: z.array(TxRef) });
const ResetChallenge = z.object({ topicId: HederaEntityId, expiresAt: z.number().int().positive(), operator: Address, message: z.string().min(1) });
const REINITIALIZE = "/api/firm/reinitialize";

type InjectedWallet = EIP1193Provider & { isMetaMask?: boolean };

export function resetWalletProvider() {
  const provider = (window as Window & { ethereum?: InjectedWallet & { providers?: readonly InjectedWallet[] } }).ethereum;
  return provider?.providers?.find((wallet) => wallet.isMetaMask) ?? provider;
}

export async function readResetChallenge() {
  const response = await fetch(`${CEO_API_URL}${REINITIALIZE}`, { cache: "no-store", signal: AbortSignal.timeout(LIVE.MIRROR_TIMEOUT_MS) });
  if (!response.ok) throw new Error("The live daemon is not accepting reinitialization requests.");
  return ResetChallenge.parse(await response.json());
}

export const daemonCommands: Commands = {
  genesis: async (frames, _seed, _leafExpiry, onProgress) => {
    let binary = "";
    for (const byte of frames) binary += String.fromCharCode(byte);
    await control("/api/genesis/register-root", { samples: btoa(binary) });
    // The button says "spawn initial fleet"; the sandbox does, so the live firm does too.
    const hired: SpawnResult[] = [];
    for (const [done, worker] of SANDBOX.INITIAL_FLEET.entries()) {
      onProgress?.({ done, total: SANDBOX.INITIAL_FLEET.length, label: worker.label });
      hired.push(await daemonCommands.spawn({ ...worker, ...SANDBOX.GENOME_DEFAULTS, seedUsdc6: SANDBOX.SEED_USDC6 }));
    }
    return hired;
  },
  // The daemon seeds every worker the same (SPAWN.*); the modal's seed amount only sizes sandbox workers.
  spawn: async (spec) => {
    const genome = AgentGenome.parse({
      version: 1, role: spec.role, label: spec.label, generation: 0, parentAgentId: null,
      params: { riskAppetite: spec.riskAppetite, toxicityThreshold: spec.toxicityThreshold, maxSlippageBps: spec.maxSlippageBps, maxSpendUsdcPerLeaf: SPAWN.VAULT_SEED_USDC6.toString(), heartbeatMs: DAEMON.EPOCH_MS },
    });
    const reply = SpawnReply.parse(await control("/api/agents/spawn", genome));
    return { label: spec.label, agentId: reply.agentId, txs: reply.txs };
  },
  injectWhale: async () => {
    await control("/api/chaos/whale-swap", {});
  },
  async reinitialize(target) {
    const { topicId, expiresAt, operator, message } = await readResetChallenge();
    if (topicId !== target.topicId) throw new Error("The firm changed. Reopen this modal to review the current run.");
    const provider = resetWalletProvider();
    if (!provider) throw new Error("Open this console in a browser with MetaMask connected.");
    const wallet = createWalletClient({ transport: custom(provider) });
    const [account] = await wallet.getAddresses();
    if (!account || !isAddressEqual(account, operator) || !isAddressEqual(account, target.account)) {
      throw new Error("Select the CEO wallet to reinitialize the firm.");
    }
    const signature = await wallet.signMessage({ account, message });
    await control(REINITIALIZE, { topicId, expiresAt, signature });
  },
};
