import { AgentGenome, DAEMON, SPAWN } from "@ghostdesk/shared";
import type { Commands } from "../store/useGhostDeskStore";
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

export const daemonCommands: Commands = {
  genesis: async (frames) => {
    let binary = "";
    for (const byte of frames) binary += String.fromCharCode(byte);
    await control("/api/genesis/register-root", { samples: btoa(binary) });
    // The button says "spawn initial fleet"; the sandbox does, so the live firm does too.
    for (const worker of SANDBOX.INITIAL_FLEET) {
      await daemonCommands.spawn({ ...worker, ...SANDBOX.GENOME_DEFAULTS, seedUsdc6: SANDBOX.SEED_USDC6 });
    }
  },
  // The daemon seeds every worker the same (SPAWN.*); the modal's seed amount only sizes sandbox workers.
  spawn: async (spec) => {
    const genome = AgentGenome.parse({
      version: 1, role: spec.role, label: spec.label, generation: 0, parentAgentId: null,
      params: { riskAppetite: spec.riskAppetite, toxicityThreshold: spec.toxicityThreshold, maxSlippageBps: spec.maxSlippageBps, maxSpendUsdcPerLeaf: SPAWN.VAULT_SEED_USDC6.toString(), heartbeatMs: DAEMON.EPOCH_MS },
    });
    return (await control<{ agentId: number }>("/api/agents/spawn", genome)).agentId;
  },
  injectWhale: async () => {
    await control("/api/chaos/whale-swap", {});
  },
  // The vault froze it after verifying the WOTS+ signature on chain: a clone's signature is valid by construction.
  cloneAttack: async () => ({ ...(await control<{ agentId: number; leafIndex: number }>("/api/chaos/clone-attack", {})), signatureValid: true }),
};
