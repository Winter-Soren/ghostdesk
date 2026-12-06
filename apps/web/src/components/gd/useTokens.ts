"use client";
import { useEffect, useState } from "react";

/** Canvas libraries (Cytoscape, ECharts) need literal colours: read the CSS custom properties tokens.css defines, and re-read when data-theme flips. */
const NAMES = ["page","surface","surface-raised","surface-overlay","border","border-strong","ink","ink-2","ink-3","ceo","ceo-ink","ceo-wash","on-ceo",
  "status-duty","status-review","status-suspended","status-terminated","flow-x402","flow-loan","flow-chain","flow-llm","heat-0","heat-1","heat-2","heat-3"] as const;
export type TokenName = (typeof NAMES)[number];
export type Tokens = Record<TokenName, string> & { theme: string };

function read(): Tokens {
  const cs = getComputedStyle(document.documentElement);
  const out = { theme: document.documentElement.dataset.theme ?? "night" } as Tokens;
  for (const n of NAMES) out[n] = cs.getPropertyValue(`--${n}`).trim() || "#888888";
  return out;
}

export function useTokens(): Tokens | undefined {
  const [t, setT] = useState<Tokens>();
  useEffect(() => {
    setT(read());
    const mo = new MutationObserver(() => setT(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => mo.disconnect();
  }, []);
  return t;
}

export const STATUS = {
  ACTIVE: { label: "On duty", token: "status-duty" },
  REVIEW: { label: "Under review", token: "status-review" },
  SUSPENDED: { label: "Suspended", token: "status-suspended" },
  TERMINATED: { label: "Terminated", token: "status-terminated" },
} as const;
export type Status = keyof typeof STATUS;
export const GRADE_TOKEN: Record<string, string> = { AAA: "grade-aaa", AA: "grade-aa", B: "grade-b", C: "grade-c", D: "grade-d" };
