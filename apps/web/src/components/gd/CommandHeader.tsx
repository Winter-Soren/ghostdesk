"use client";
import { Classes } from "@blueprintjs/core";
import type { ReactNode } from "react";

export interface Kpi { label: string; value: string; suffix?: string; token?: string }

/** The header of the Watch command view: who is watching, the fleet counters and the S(ρ) threat ladder. */
export function CommandHeader({ title, subtitle, kpis, entropy, ln4, actions }: { title: string; subtitle: ReactNode; kpis: Kpi[]; entropy: number | undefined; ln4: number; actions?: ReactNode }) {
  const share = entropy === undefined ? 0 : Math.max(0, Math.min(1, 1 - entropy / ln4));
  const level = share > 2 / 3 ? ["Pre-crash", "threat-precrash"] : share > 1 / 3 ? ["Elevated", "threat-elevated"] : ["Calm", "threat-calm"];
  const lit = Math.round(share * 24);
  return (
    <header className={`gd-header ${Classes.ELEVATION_1}`}>
      <div className="gd-header__who">
        <span className="gd-header__badge" aria-hidden>
          <svg width="22" height="22" viewBox="0 0 32 32"><path d="M9 26V14a7 7 0 0 1 14 0v12l-3.5-2.5L16 26l-3.5-2.5Z" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" /><circle cx="13" cy="15" r="1.7" fill="#fff" /><circle cx="19" cy="15" r="1.7" fill="#fff" /></svg>
        </span>
        <div><h1 className="gd-header__title">{title}</h1><div className="gd-header__sub">{subtitle}</div></div>
      </div>
      <dl className="gd-header__kpis">
        {kpis.map((k) => (
          <div key={k.label}><dd style={k.token ? { color: `var(--${k.token})` } : undefined}>{k.value}{k.suffix ? <small>{k.suffix}</small> : null}</dd><dt>{k.label}</dt></div>
        ))}
      </dl>
      <div className="gd-threat" role="meter" aria-label="Herding threat from S(ρ)" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-valuetext={level[0]}>
        <div className="gd-threat__row"><span>Threat · S(ρ) herding</span><b style={{ color: `var(--${level[1]})` }}>{level[0]}</b></div>
        <div className="gd-threat__ladder">{Array.from({ length: 24 }, (_, i) => (
          <i key={i} style={i < lit ? { background: `var(--${i < 8 ? "threat-calm" : i < 16 ? "threat-elevated" : "threat-precrash"})` } : undefined} />))}</div>
        <div className="gd-threat__row gd-mono"><span>S(ρ) <b>{entropy?.toFixed(3) ?? "—"}</b> / ln4 {ln4.toFixed(3)}</span></div>
      </div>
      {actions ? <nav className="gd-header__actions" aria-label="Firm controls">{actions}</nav> : null}
    </header>
  );
}
