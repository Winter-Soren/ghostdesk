"use client";
import { HTMLTable } from "@blueprintjs/core";
import type { ReactNode } from "react";

export interface PropertyGroup { title: string; rows: [string, ReactNode][] }

/** An object's properties, grouped (Identity, Credit, Survival, Vault): Blueprint HTMLTable, compact, values in mono. */
export function PropertyList({ groups }: { groups: PropertyGroup[] }) {
  return (
    <div className="gd-props">
      {groups.map((g) => (
        <section key={g.title}>
          <h4 className="gd-props__h">{g.title}</h4>
          <HTMLTable compact className="gd-props__t">
            <tbody>{g.rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td className="gd-mono">{v}</td></tr>)}</tbody>
          </HTMLTable>
        </section>
      ))}
    </div>
  );
}
