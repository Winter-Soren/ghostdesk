"use client";
import { Button, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";

export interface Evidence { at: string; text: ReactNode; hit?: boolean }

/** An incident the system opened on its own (clone replay, default, firewall block): what happened, in order, and, when the caller can act on them, the CEO's three rulings. */
export function CaseFile({ id, severity = "Critical", title, where, evidence, onRule }:
  { id: string; severity?: string; title: string; where: string; evidence: Evidence[]; onRule?: (r: "warn" | "rotate" | "guillotine") => void }) {
  return (
    <article className="gd-case" aria-label={`Case ${id}`}>
      <header className="gd-case__h"><Tag className="gd-case__sev">{severity}</Tag><div><h3>{title}</h3><p>{id} · {where}</p></div></header>
      <ol className="gd-evidence">{evidence.map((e, i) => <li key={i} className={e.hit ? "is-hit" : undefined}><span className="gd-mono gd-muted">{e.at}</span><span>{e.text}</span></li>)}</ol>
      {onRule && <div className="gd-case__rule">
        <Button text="Warn" onClick={() => onRule("warn")} />
        <Button intent="primary" text="Rotate vault" onClick={() => onRule("rotate")} />
        <Button intent="danger" text="Guillotine" onClick={() => onRule("guillotine")} />
      </div>}
    </article>
  );
}
