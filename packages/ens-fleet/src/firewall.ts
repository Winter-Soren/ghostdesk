// Peer firewall: a worker deals only with peers whose ENS name says ACTIVE. ENSv2 records have no TTL, so reads are
// cached for ENS.FIREWALL_TTL_MS and then re-read (decision 014 §5). A failed read is never cached and never passes.
import { AgentStatus, ENS, ENS_RECORDS as K } from "@ghostdesk/shared";
import type { EnsPort } from "./port";

export interface PeerStanding {
  status: AgentStatus;
  creditScore: number;
}

export interface EnsFirewall {
  /** The peer's standing from its name, or null when the name has no valid status or score (unknown, revoked). */
  standing(label: string): Promise<PeerStanding | null>;
  /** True only for an ACTIVE peer; throws when ENS cannot be read, so the caller refuses. */
  admits(label: string): Promise<boolean>;
}

export function createEnsFirewall(port: EnsPort, parent: string, nowMs: () => number, ttlMs: number = ENS.FIREWALL_TTL_MS): EnsFirewall {
  const cache = new Map<string, { atMs: number; standing: PeerStanding | null }>();

  async function standing(label: string): Promise<PeerStanding | null> {
    const hit = cache.get(label);
    if (hit && nowMs() - hit.atMs < ttlMs) return hit.standing;
    const t = await port.readTexts(`${label}.${parent}`, [K.AGENT_STATUS, K.CREDIT_SCORE]);
    const status = AgentStatus.safeParse(t[K.AGENT_STATUS]);
    const creditScore = Number(t[K.CREDIT_SCORE]);
    const value = status.success && Number.isInteger(creditScore) ? { status: status.data, creditScore } : null;
    cache.set(label, { atMs: nowMs(), standing: value });
    return value;
  }

  return {
    standing,
    admits: async (label) => (await standing(label))?.status === "ACTIVE",
  };
}
