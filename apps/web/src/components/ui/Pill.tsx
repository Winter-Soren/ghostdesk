import { Tag, type Intent } from "@blueprintjs/core";
import type { ReactNode } from "react";

/** Modal-scale tones on Blueprint intents, so the dialogs speak the Watch Command palette. */
export const INTENT = { profit: "success", quantum: "primary", warn: "warning", danger: "danger", loan: "primary", muted: "none" } as const satisfies Record<string, Intent>;
export type Tone = keyof typeof INTENT;

export function Pill({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  return <Tag minimal intent={INTENT[tone]} className={className}>{children}</Tag>;
}
