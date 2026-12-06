"use client";
import type { Core, ElementDefinition, StylesheetJson } from "cytoscape";
import CytoscapeComponent from "react-cytoscapejs";
import { useEffect, useMemo, useRef } from "react";
import { useTokens, type Tokens } from "./useTokens";

export type ObjectKind = "ceo" | "agent" | "contract" | "wallet" | "ledger" | "pool" | "service" | "ens";
export type LinkKind = "supervision" | "x402" | "loan" | "chain";
export interface GraphObject { id: string; kind: ObjectKind; label: string; sublabel?: string; statusToken?: string; x?: number; y?: number; terminated?: boolean }
export interface GraphLink { from: string; to: string; kind: LinkKind; label?: string }

/* Glyphs per object type, as small SVGs Cytoscape draws inside each node. */
const GLYPH: Record<ObjectKind, (c: string) => string> = {
  ceo: (c) => `<path d="M9 26V14a7 7 0 0 1 14 0v12l-3.5-2.5L16 26l-3.5-2.5Z" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="13" cy="15" r="1.7" fill="${c}"/><circle cx="19" cy="15" r="1.7" fill="${c}"/>`,
  agent: (c) => `<circle cx="16" cy="12" r="4.5" fill="none" stroke="${c}" stroke-width="2.2"/><path d="M7 26a9 8 0 0 1 18 0" fill="none" stroke="${c}" stroke-width="2.2"/>`,
  contract: (c) => `<path d="M10 6h9l5 5v15H10z" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"/><path d="M13 17h8M13 21h8" stroke="${c}" stroke-width="1.8"/>`,
  wallet: (c) => `<rect x="7" y="10" width="18" height="13" rx="2" fill="none" stroke="${c}" stroke-width="2.2"/><circle cx="21" cy="16.5" r="1.6" fill="${c}"/>`,
  ledger: (c) => `<path d="M8 10h16M8 16h16M8 22h16" stroke="${c}" stroke-width="2.2"/>`,
  pool: (c) => `<path d="M16 6c5 7 8 10 8 14a8 8 0 0 1-16 0c0-4 3-7 8-14z" fill="none" stroke="${c}" stroke-width="2.2"/>`,
  service: (c) => `<path d="M18 5l-8 12h6l-2 10 8-12h-6z" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"/>`,
  ens: (c) => `<path d="M7 15l8-8h9v9l-8 8z" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"/><circle cx="20" cy="11.5" r="1.7" fill="${c}"/>`,
};
const KIND_TOKEN: Record<ObjectKind, keyof Tokens> = { ceo: "on-ceo", agent: "status-duty", contract: "flow-x402", wallet: "flow-loan", ledger: "ink-2", pool: "status-review", service: "flow-x402", ens: "ceo-ink" };
/** A small graph would otherwise fit-zoom until its labels overlap. */
const MAX_ZOOM = 1.2;
const svgUri = (inner: string) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32">${inner}</svg>`);

function sheet(t: Tokens): StylesheetJson {
  return [
    { selector: "node", style: { "background-color": t["surface-overlay"], "border-width": 1.5, "border-color": t.page, width: 40, height: 40,
      "background-image": "data(icon)", "background-fit": "none", "background-width": "62%", "background-height": "62%", "background-clip": "none", label: "data(label)", color: t.ink, "font-family": "Inter, sans-serif",
      "font-size": 12, "font-weight": 500, "text-valign": "bottom", "text-margin-y": 6, "text-outline-color": t.surface, "text-outline-width": 3, "text-wrap": "wrap" } },
    { selector: "node[sub]", style: { label: "data(full)", "text-max-width": "140px" } },
    { selector: "node[kind = 'ceo']", style: { "background-color": t.ceo, width: 52, height: 52, "font-weight": 600 } },
    { selector: "node[kind = 'wallet']", style: { "font-family": "JetBrains Mono, monospace", width: 32, height: 32 } },
    { selector: "node[status]", style: { "border-color": "data(status)", "border-width": 3 } },
    { selector: "node[?dead]", style: { opacity: 0.55 } },
    { selector: "node:selected", style: { "underlay-color": t.ceo, "underlay-opacity": 0.3, "underlay-padding": 8, "underlay-shape": "ellipse", "border-color": t["ceo-ink"], "border-width": 3 } },
    { selector: "edge", style: { width: 1.4, "line-color": t["flow-chain"], "target-arrow-color": t["flow-chain"], "target-arrow-shape": "triangle", "arrow-scale": 0.8, "curve-style": "bezier",
      label: "data(label)", "font-size": 10, "font-family": "Inter, sans-serif", color: t["ink-2"], "text-background-color": t["surface-overlay"], "text-background-opacity": 1,
      "text-background-padding": "3px", "text-background-shape": "roundrectangle", "text-rotation": "none" } },
    { selector: "edge[kind = 'chain']", style: { "line-style": "dashed", "line-dash-pattern": [4, 4] } },
    { selector: "edge[kind = 'x402']", style: { "line-color": t["flow-x402"], "target-arrow-color": t["flow-x402"] } },
    { selector: "edge[kind = 'loan']", style: { "line-color": t["flow-loan"], "target-arrow-color": t["flow-loan"] } },
    { selector: "edge[kind = 'supervision']", style: { "line-color": t["ink-3"], "target-arrow-color": t["ink-3"] } },
    { selector: "edge[edgeStatus]", style: { "line-color": "data(edgeStatus)", "target-arrow-color": "data(edgeStatus)", "line-style": "dashed" } },
    { selector: ".faded", style: { opacity: 0.35 } },
    { selector: "edge.hot", style: { width: 2.4, "z-index": 9, color: t.ink } },
  ] as unknown as StylesheetJson;
}

/** Gotham-style link analysis on Cytoscape.js: the CEO, its agents and every contract, wallet, ledger and service they touch. Selecting a node fades everything more than one hop away. */
export function LinkChart({ objects, links, selectedId, onSelect, height = 460, layout = "preset" }:
  { objects: GraphObject[]; links: GraphLink[]; selectedId?: string | undefined; onSelect?: ((id: string) => void) | undefined; height?: number | string; layout?: "preset" | "concentric" | "cose" }) {
  const t = useTokens();
  const cyRef = useRef<Core | null>(null);
  const elements = useMemo<ElementDefinition[]>(() => {
    if (!t) return [];
    const byId = Object.fromEntries(objects.map((o) => [o.id, o]));
    return [
      ...objects.map((o) => ({ data: { id: o.id, kind: o.kind, label: o.label, full: o.sublabel ? `${o.label}\n${o.sublabel}` : o.label, sub: o.sublabel,
        icon: svgUri(GLYPH[o.kind](t[o.kind === "agent" && o.statusToken ? (o.statusToken as keyof Tokens) : KIND_TOKEN[o.kind]] ?? t.ink)),
        status: o.statusToken ? t[o.statusToken as keyof Tokens] : undefined, dead: o.terminated }, ...(o.x !== undefined && o.y !== undefined ? { position: { x: o.x, y: o.y } } : {}), selected: o.id === selectedId })),
      ...links.map((l, i) => { const token = byId[l.to]?.statusToken; return { data: { id: `e${i}`, source: l.from, target: l.to, kind: l.kind, label: l.label ?? "",
        edgeStatus: l.kind === "supervision" && token && token !== "status-duty" ? t[token as keyof Tokens] : undefined } }; }),
    ];
  }, [objects, links, t, selectedId]);

  useEffect(() => {
    const cy = cyRef.current; if (!cy || !selectedId) return;
    cy.elements().removeClass("faded hot");
    const n = cy.getElementById(selectedId); if (!n.nonempty()) return;
    const hood = n.closedNeighborhood();
    cy.elements().not(hood).addClass("faded"); n.connectedEdges().addClass("hot");
  }, [selectedId, elements]);

  if (!t) return <div className="gd-graph" style={{ height }} />;
  return (
    <div className="gd-graph" style={{ height }}>
      <CytoscapeComponent elements={elements} stylesheet={sheet(t)} style={{ width: "100%", height: "100%" }}
        layout={layout === "preset" ? { name: "preset", fit: true, padding: 30 } : layout === "concentric"
          ? { name: "concentric", concentric: (n: { data: (k: string) => string }) => (n.data("kind") === "ceo" ? 10 : n.data("kind") === "agent" ? 5 : 1), levelWidth: () => 1, padding: 30, minNodeSpacing: 70 }
          : { name: "cose", padding: 30, animate: false }}
        minZoom={0.4} maxZoom={MAX_ZOOM} boxSelectionEnabled={false} autoungrabify={false}
        cy={(cy: Core) => { if (cyRef.current !== cy) { cyRef.current = cy; cy.on("tap", "node", (e) => onSelect?.(e.target.id())); } }} />
    </div>
  );
}
