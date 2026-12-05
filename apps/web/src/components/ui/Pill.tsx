import type { ReactNode } from "react";

export const TONES = {
  profit: "border-profit/40 bg-profit/10 text-profit",
  quantum: "border-quantum/40 bg-quantum/10 text-quantum",
  warn: "border-warn/40 bg-warn/10 text-warn",
  danger: "border-danger/40 bg-danger/10 text-danger",
  loan: "border-loan/40 bg-loan/10 text-loan",
  muted: "border-zinc-700 bg-zinc-800/40 text-zinc-400",
} as const;
export type Tone = keyof typeof TONES;

export function Pill({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider tabular-nums ${TONES[tone]} ${className}`}>{children}</span>;
}
