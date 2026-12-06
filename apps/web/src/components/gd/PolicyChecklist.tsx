"use client";
import { Error as ErrorIcon, TickCircle, WarningSign } from "@blueprintjs/icons";

export interface PolicyCheck { name: string; result: "ok" | "warn" | "fail"; value: string }
const ICON = { ok: [TickCircle, "status-duty"], warn: [WarningSign, "status-review"], fail: [ErrorIcon, "status-terminated"] } as const;

/** The stage-2 policy firewall for one agent or one decision. Every check runs, so a block names each failed check (ROI gate, MPS band, ENS ACTIVE, WOTS+ leaf cap…). */
export function PolicyChecklist({ checks, title = "Policy firewall" }: { checks: PolicyCheck[]; title?: string }) {
  return (
    <ul className="gd-checks" aria-label={title}>
      {checks.map((c) => { const [I, tok] = ICON[c.result]; return (
        <li key={c.name} className={`gd-check is-${c.result}`}>
          <I size={14} color={`var(--${tok})`} aria-label={c.result === "ok" ? "Pass" : c.result === "warn" ? "Warning" : "Fail"} />
          <span>{c.name}</span><span className="gd-mono gd-muted">{c.value}</span>
        </li>); })}
    </ul>
  );
}
