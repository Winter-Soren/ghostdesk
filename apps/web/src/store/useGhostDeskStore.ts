// The terminal's single source of truth: the WsEvent projection plus transport and UI selection.
// Components render only from here; nothing in the UI holds its own list of workers.
import type { PhotonSeed, TxRef, WsEvent } from "@ghostdesk/shared";
import type { Address } from "viem";
import { create } from "zustand";
import { applyEvent, emptyProjection, type Projection } from "../lib/projection";
import type { EnsRecords, SpawnSpec } from "../lib/sandbox/engine";

export type Transport = "CONNECTING" | "DAEMON" | "SANDBOX";

/** A hired worker and every on-chain step that created it (empty in the sandbox, which is not on chain). */
export interface SpawnResult {
  label: string;
  agentId: number;
  txs: TxRef[];
}

/** Hiring the opening fleet is slow on testnet; the modal shows which worker is being hired. */
export interface FleetProgress {
  done: number;
  total: number;
  label: string;
}

export interface ResetTarget {
  account: Address;
  topicId: string;
}

/** Firm controls: the sandbox engine, or ceo-daemon's control API in live mode. */
export interface Commands {
  /** The sandbox boots from the browser-extracted seed; the daemon takes the raw frames and extracts its own. */
  genesis(frames: Uint8Array, seed: PhotonSeed, leafExpiry: number, onProgress?: (p: FleetProgress) => void): Promise<SpawnResult[]>;
  spawn(spec: SpawnSpec): Promise<SpawnResult>;
  injectWhale(): Promise<void>;
  reinitialize?(target: ResetTarget): Promise<void>;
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
  /** The HCS topic the daemon reports on /health; deployments.json's is only the default a scratch run drops. */
  ledgerTopicId?: string | undefined;
  canReinitialize: boolean;
  dispatch(event: WsEvent): void;
  connected(transport: Transport, commands?: Commands): void;
  setEnsRecords(agentId: number, records: EnsRecords): void;
  setLedgerTopic(topicId: string, canReinitialize?: boolean): void;
  select(agentId: number | undefined): void;
  rejectEvent(): void;
  fail(error: string | undefined): void;
  reset(): void;
}

const initial = () => ({ ...emptyProjection(), transport: "CONNECTING" as Transport, ensRecords: {}, rejectedEvents: 0, canReinitialize: false });

export const useGhostDeskStore = create<GhostDeskState>()((set, _get, api) => ({
  ...initial(),
  dispatch: (event) =>
    set((s) => {
      const next = applyEvent(s, event);
      // Follow the newest worker until the user picks one.
      return event.type === "AGENT_SPAWNED" && s.selectedAgentId === undefined ? { ...next, selectedAgentId: event.agentId } : next;
    }),
  connected: (transport, commands) => set({ transport, commands }),
  setEnsRecords: (agentId, records) => set((s) => ({ ensRecords: { ...s.ensRecords, [agentId]: records } })),
  setLedgerTopic: (ledgerTopicId, canReinitialize = false) => set({ ledgerTopicId, canReinitialize }),
  select: (selectedAgentId) => set({ selectedAgentId }),
  rejectEvent: () => set((s) => ({ rejectedEvents: s.rejectedEvents + 1 })),
  fail: (error) => set({ error }),
  reset: () => set(api.getInitialState(), true),
}));
