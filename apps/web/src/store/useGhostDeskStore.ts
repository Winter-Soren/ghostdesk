// The terminal's single source of truth: the WsEvent projection plus transport and UI selection.
// Components render only from here; nothing in the UI holds its own list of workers.
import type { PhotonSeed, WsEvent } from "@ghostdesk/shared";
import { create } from "zustand";
import { applyEvent, emptyProjection, type Projection } from "@/lib/projection";
import type { EnsRecords, SpawnSpec } from "@/lib/sandbox/engine";

export type Transport = "CONNECTING" | "DAEMON" | "SANDBOX";

/** Firm controls: the sandbox engine, or ceo-daemon's control API in live mode. */
export interface Commands {
  /** The sandbox boots from the browser-extracted seed; the daemon takes the raw frames and extracts its own. */
  genesis(frames: Uint8Array, seed: PhotonSeed, leafExpiry: number): Promise<void>;
  spawn(spec: SpawnSpec): Promise<number>;
  injectWhale(): Promise<void>;
  cloneAttack(): Promise<{ agentId: number; leafIndex: number; signatureValid: boolean }>;
}

interface GhostDeskState extends Projection {
  transport: Transport;
  commands?: Commands | undefined;
  /** ENS text records per worker (ens-fleet writes them; the sandbox mirrors them). */
  ensRecords: Record<number, EnsRecords>;
  selectedAgentId?: number | undefined;
  /** Daemon frames that failed WsEvent validation and were dropped. */
  rejectedEvents: number;
  error?: string | undefined;
  dispatch(event: WsEvent): void;
  connected(transport: Transport, commands?: Commands): void;
  setEnsRecords(agentId: number, records: EnsRecords): void;
  select(agentId: number | undefined): void;
  rejectEvent(): void;
  fail(error: string | undefined): void;
  reset(): void;
}

const initial = () => ({ ...emptyProjection(), transport: "CONNECTING" as Transport, ensRecords: {}, rejectedEvents: 0 });

export const useGhostDeskStore = create<GhostDeskState>()((set) => ({
  ...initial(),
  dispatch: (event) =>
    set((s) => {
      const next = applyEvent(s, event);
      // Follow the newest worker until the user picks one.
      return event.type === "AGENT_SPAWNED" && s.selectedAgentId === undefined ? { ...next, selectedAgentId: event.agentId } : next;
    }),
  connected: (transport, commands) => set({ transport, commands }),
  setEnsRecords: (agentId, records) => set((s) => ({ ensRecords: { ...s.ensRecords, [agentId]: records } })),
  select: (selectedAgentId) => set({ selectedAgentId }),
  rejectEvent: () => set((s) => ({ rejectedEvents: s.rejectedEvents + 1 })),
  fail: (error) => set({ error }),
  reset: () => set({ ...initial(), commands: undefined, selectedAgentId: undefined, error: undefined }),
}));
