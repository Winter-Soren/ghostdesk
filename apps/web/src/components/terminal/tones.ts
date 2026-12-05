import type { CreditProfile } from "@ghostdesk/shared";
import type { Tone } from "@/components/ui/Pill";
import type { AgentStatus, TapeKind } from "@/lib/projection";

export const GRADE_TONE: Record<string, Tone> = { AAA: "profit", AA: "profit", B: "quantum", C: "warn", D: "danger" };
export const MODE_TONE: Record<CreditProfile["survivalMode"], Tone> = { APEX_PREDATOR: "profit", HOMEOSTASIS: "quantum", AUSTERITY: "warn", HIBERNATION: "muted" };
export const STATUS_TONE: Record<AgentStatus, Tone> = { ACTIVE: "profit", TERMINATED: "danger", DEFAULTED: "danger", CLONE_FROZEN: "danger" };
export const ACTION_TONE: Record<string, Tone> = { ALLOW_AGGRESSIVE: "profit", HEDGE_ONLY: "warn", HALT_AND_REBATE_95: "danger" };

export const KIND_TONE: Record<TapeKind, Tone> = {
  PHOTON_GENESIS: "quantum",
  SPAWN: "profit",
  SEED_FUNDING: "profit",
  X402_QUANTUM_HIRE: "quantum",
  X402_LLM: "quantum",
  X402_HEARTBEAT: "muted",
  X402_EXTERNAL_SALE: "quantum",
  X402_PAYMENT: "quantum",
  LUDERS_REFUND: "warn",
  V4_HOOK_BACKRUN: "profit",
  MICRO_LOAN: "loan",
  LOAN_REPAY: "loan",
  LOAN_DEFAULT: "danger",
  CONTAGION: "danger",
  MITOSIS_BIRTH: "profit",
  MITOSIS_ROYALTY: "profit",
  CREDIT_UPDATE: "muted",
  GUILLOTINE_FIRED: "danger",
  CLONE_FROZEN: "danger",
  BUDGET_MODE: "warn",
};

/** Stroke colours for SVG, matching the theme tokens. */
export const STROKE: Record<Tone, string> = {
  profit: "#10b981",
  quantum: "#8b5cf6",
  warn: "#f59e0b",
  danger: "#ef4444",
  loan: "#22d3ee",
  muted: "#52525b",
};
