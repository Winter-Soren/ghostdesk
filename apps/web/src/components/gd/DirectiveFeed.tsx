"use client";
import type { ReactNode } from "react";

export interface Directive { from: "ceo" | "agent"; agent: string; body: ReactNode; at: string }

/** The radio between the CEO and its agents: orders out (blue), requests and acknowledgements in (grey). */
export function DirectiveFeed({ items }: { items: Directive[] }) {
  return (
    <ul className="gd-directives">
      {items.map((d, i) => (
        <li key={i}>
          <span className={`gd-directives__from is-${d.from}`}>{d.from === "ceo" ? `CEO → ${d.agent}` : d.agent}</span>
          <span className="gd-directives__body">{d.body} <span className="gd-mono gd-muted">{d.at}</span></span>
        </li>))}
    </ul>
  );
}
