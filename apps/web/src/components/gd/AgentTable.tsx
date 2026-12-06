"use client";
import { Cell, Column, Table2, RenderMode } from "@blueprintjs/table";
import { useEffect, useMemo, useRef, useState } from "react";
import { GradeTag, StatusTag } from "./StatusTag";
import type { Status } from "./useTokens";

export interface AgentRecord { id: string; ens: string; role: string; status: Status; grade: string; score: number; balance: string; mode: string; creditLine: string; leaves: string; last: string }

const num = (v: string | number) => typeof v === "number" ? v : parseFloat(String(v).replace(/[^0-9.\-−]/g, "").replace("−", "-")) || 0;
const COLS: { key: keyof AgentRecord; name: string; width: number; numeric?: boolean }[] = [
  { key: "ens", name: "Agent", width: 190 }, { key: "role", name: "Role", width: 130 }, { key: "status", name: "Status", width: 116 },
  { key: "grade", name: "Grade", width: 72 }, { key: "score", name: "Score", width: 72, numeric: true }, { key: "balance", name: "Balance", width: 84, numeric: true },
  { key: "mode", name: "Survival", width: 104 }, { key: "creditLine", name: "Credit used", width: 132, numeric: true },
  { key: "leaves", name: "Leaves", width: 76, numeric: true }, { key: "last", name: "Last action", width: 240 },
];

/** The fleet as a spreadsheet: Blueprint Table2. Click a header to sort, a row to select. */
export function AgentTable({ agents, selectedId, onSelect, height }: { agents: AgentRecord[]; selectedId?: string | undefined; onSelect?: ((id: string) => void) | undefined; height?: number }) {
  height = Math.min(height ?? 9999, agents.length * 30 + 32);
  /* The last column ("Last action") takes whatever width is left, so the table always meets the panel's right edge. */
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver((entries) => setWidth(Math.floor(entries.at(-1)?.contentRect.width ?? 0))); ro.observe(el); return () => ro.disconnect(); }, []);
  const fixed = COLS.slice(0, -1).reduce((a, c) => a + c.width, 0);
  const widths = [...COLS.slice(0, -1).map((c) => c.width), Math.max(COLS.at(-1)?.width ?? 0, width - fixed - 2)];
  const [sort, setSort] = useState<{ key: keyof AgentRecord; dir: 1 | -1 }>({ key: "score", dir: -1 });
  const rows = useMemo(() => [...agents].sort((a, b) => {
    const col = COLS.find((c) => c.key === sort.key);
    return (col?.numeric ? num(a[sort.key] as string) - num(b[sort.key] as string) : String(a[sort.key]).localeCompare(String(b[sort.key]))) * sort.dir;
  }), [agents, sort]);
  const cell = (key: keyof AgentRecord, numeric?: boolean) => (r: number) => {
    const a = rows[r]!; const v = a[key]; const sel = a.id === selectedId;
    let content: React.ReactNode = v as string;
    if (key === "status") content = <StatusTag status={a.status} />;
    else if (key === "grade") content = <GradeTag grade={a.grade} />;
    return <Cell className={`gd-cell${numeric ? " is-num" : ""}${sel ? " is-selected" : ""}${key === "ens" || numeric ? " gd-mono" : ""}`} interactive>
      <span onClick={() => onSelect?.(a.id)} style={{ display: "block", cursor: "pointer" }}>{content}</span></Cell>;
  };
  return (
    <div className="gd-table" ref={box} style={{ height }}>
      <Table2 numRows={rows.length} enableRowHeader={false} renderMode={RenderMode.NONE} defaultRowHeight={30}
        columnWidths={widths} cellRendererDependencies={[rows, selectedId, width]} key={width ? "w" : "0"} enableFocusedCell={false}>
        {COLS.map((c) => (
          <Column key={c.key} name={c.name} cellRenderer={cell(c.key, c.numeric)}
            nameRenderer={(name) => (
              <button type="button" className="gd-sort" aria-sort={sort.key === c.key ? (sort.dir < 0 ? "descending" : "ascending") : "none"}
                onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
                {name}{sort.key === c.key ? (sort.dir < 0 ? " ↓" : " ↑") : ""}
              </button>)} />
        ))}
      </Table2>
    </div>
  );
}
