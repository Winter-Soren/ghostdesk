"use client";
import { useEffect, useRef } from "react";

export type ThoughtKind = "s1" | "s2" | "tool" | "ok" | "bad";
export interface Thought { at: string; kind: ThoughtKind; text: string }
const MARK: Record<ThoughtKind, [string, string]> = { s1: ["·", "ink-2"], s2: ["◆", "status-review"], tool: ["⇢", "flow-x402"], ok: ["✓", "status-duty"], bad: ["✕", "status-terminated"] };

/** An agent's live reasoning: System-1 rules (·), System-2 LLM calls (◆), x402 tool calls (⇢), passes (✓) and violations (✕). Newest at the bottom. */
export function ReasoningFeed({ thoughts, label = "Reasoning trace", height = 200 }: { thoughts: Thought[]; label?: string; height?: number | "fill" }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight }); }, [thoughts.length]);
  return (
    <div className={`gd-feed${height === "fill" ? " gd-feed--fill" : ""}`}>
      <div className="gd-feed__h"><span className="gd-feed__rec"><i />live</span>{label}</div>
      <ol ref={ref} className="gd-feed__list gd-mono" style={height === "fill" ? undefined : { height }} aria-live="polite">
        {thoughts.map((t, i) => (
          <li key={i} className={i === thoughts.length - 1 ? "is-last" : undefined}>
            <span className="gd-muted">{t.at}</span><span style={{ color: `var(--${MARK[t.kind][1]})` }}>{MARK[t.kind][0]} {t.text}</span>
          </li>))}
      </ol>
    </div>
  );
}
