"use client";
import { SectionCard } from "@blueprintjs/core";
import { useId, type ReactNode } from "react";

/**
 * Every panel on a Watch Command view uses a title, a muted subtitle on the same line and a right-hand toolbar.
 * Headers are always 40px, so panels side by side line up. `fill` stretches the panel to its grid cell and lets the body scroll,
 * so a row of panels is always one height; charts inside a filled panel take height="100%".
 */
export function Panel({ title, subtitle, actions, children, padded = true, fill = false, className = "" }:
  { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode; padded?: boolean; fill?: boolean; className?: string }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`bp6-section bp6-compact gd-panel${fill ? " gd-panel--fill" : ""} ${className}`}>
      <header className="bp6-section-header">
        <h2 id={titleId} className="bp6-heading bp6-section-header-title">{title}{subtitle && <span className="gd-panel__sub">{` ${subtitle}`}</span>}</h2>
        {actions && <div className="bp6-section-header-right">{actions}</div>}
      </header>
      <SectionCard padded={padded} className="gd-panel__body">{children}</SectionCard>
    </section>
  );
}

/** The page grid every view sits on: 8px gutters, named areas. Pass grid-template values; children set gridArea. */
export function Workspace({ columns, rows, areas, children, className = "" }: { columns: string; rows: string; areas: string[]; children: ReactNode; className?: string }) {
  return <div className={`gd-workspace ${className}`} style={{ gridTemplateColumns: columns, gridTemplateRows: rows, gridTemplateAreas: areas.map((a) => `"${a}"`).join(" ") }}>{children}</div>;
}
