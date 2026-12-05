"use client";
import { MPS_BANDS, QUANTUM, REBATE } from "@ghostdesk/shared";
import { Activity } from "lucide-react";
import type { ReactNode } from "react";
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel } from "@/components/ui/Panel";
import { Pill } from "@/components/ui/Pill";
import { bpsPct, clock, pipsPct } from "@/lib/format";
import { useGhostDeskStore } from "@/store/useGhostDeskStore";
import { ACTION_TONE, STROKE } from "./tones";

const band = (toxicity: number) => MPS_BANDS.find((b) => toxicity >= b.minToxicity) ?? MPS_BANDS[0];

function Readout({ label, value, sub, children }: { label: string; value: string; sub?: string | undefined; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-zinc-800/80 px-3 py-2 [&:not(:first-child)]:border-l">
      <span className="truncate text-[9px] uppercase tracking-wider text-zinc-500">{label}</span>
      <span className="text-base font-semibold text-zinc-100 tabular-nums">{value}</span>
      {sub && <span className="truncate text-[10px] text-zinc-500 tabular-nums">{sub}</span>}
      {children}
    </div>
  );
}

export function EntropyChartPanel({ className = "" }: { className?: string }) {
  const points = useGhostDeskStore((s) => s.entropy);
  const tick = useGhostDeskStore((s) => s.tick);
  const sla = useGhostDeskStore((s) => s.sla);
  const deltaS = useGhostDeskStore((s) => s.deltaS);

  const data = points.map((p) => ({ ts: p.ts, S: p.entropy, H: p.shannon, gap: [p.entropy, p.shannon] as [number, number] }));
  const r = tick?.report;
  const alert = r?.preCrashAlert ?? false;
  const mps = tick ? band(tick.toxicityScore) : undefined;

  return (
    <Panel
      title="Quantum entropy & hook telemetry"
      icon={Activity}
      className={className}
      actions={
        r && (
          <span className="flex items-center gap-2 text-[10px] tabular-nums">
            <span className="text-quantum">S(ρ) {r.entropy.toFixed(3)}</span>
            <span className="text-zinc-400">H {r.shannon.toFixed(3)}</span>
            <span className={alert ? "text-warn" : "text-zinc-500"}>D {r.coherenceGap.toFixed(3)}</span>
            {alert && <Pill tone="warn">pre-crash</Pill>}
          </span>
        )
      }
    >
      <div className="flex h-full flex-col">
        <div className="min-h-0 flex-1 px-1 pt-2" aria-label="S(rho), Shannon H and coherence gap over time">
          {data.length === 0 ? (
            <p className="grid h-full place-items-center text-xs text-zinc-600">loading the quantum core…</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 4, right: 12, bottom: 0, left: -18 }}>
                <XAxis dataKey="ts" tickFormatter={clock} tick={{ fontSize: 9, fill: "#52525b" }} stroke="#27272a" minTickGap={48} />
                <YAxis domain={[0, QUANTUM.MAX_ENTROPY]} ticks={[0, 0.5, 1, QUANTUM.MAX_ENTROPY]} tickFormatter={(v: number) => v.toFixed(2)} tick={{ fontSize: 9, fill: "#52525b" }} stroke="#27272a" />
                <Tooltip
                  contentStyle={{ background: "#0c0c0f", border: "1px solid #27272a", fontSize: 11 }}
                  labelFormatter={(ts) => clock(Number(ts))}
                  formatter={(v, name) => (Array.isArray(v) ? [(Number(v[1]) - Number(v[0])).toFixed(3), "D(ρ‖ρdiag)"] : [Number(v).toFixed(3), String(name)])}
                />
                <Area dataKey="gap" name="D(ρ‖ρdiag)" stroke="none" fill={alert ? STROKE.warn : STROKE.quantum} fillOpacity={0.16} isAnimationActive={false} />
                <Line dataKey="H" name="Shannon H" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={1.25} dot={false} isAnimationActive={false} />
                <Line dataKey="S" name="S(ρ)" stroke={STROKE.quantum} strokeWidth={2} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="grid shrink-0 grid-cols-2 border-t border-zinc-800/80 sm:grid-cols-4">
          <Readout label="beforeSwap fee" value={r ? pipsPct(r.dynamicFeePips) : "—"} sub={r ? `AAA/AA ${pipsPct(r.primeFeePips)} (÷${REBATE.PRIME_FEE_DIVISOR})` : undefined} />
          <Readout label="afterSwap LP rebate" value={r ? bpsPct(r.rebateBps) : "—"} sub={`${bpsPct(REBATE.BASE_BPS)} → ${bpsPct(REBATE.MAX_BPS)}`} />
          <Readout label="MPS toxicity" value={tick ? `${tick.toxicityScore}` : "—"}>
            {mps && <Pill tone={ACTION_TONE[mps.action] ?? "muted"}>{mps.action.replaceAll("_", " ")}</Pill>}
          </Readout>
          <Readout label="Lüders x402 SLA" value={deltaS !== undefined ? `ΔS ${deltaS.toFixed(4)}` : sla === "AUTO_REFUND" ? "ΔS = 0" : sla === "FRESH" ? "ΔS > 0" : "—"}>
            {sla && <Pill tone={sla === "FRESH" ? "profit" : "warn"}>{sla === "FRESH" ? "fresh" : "auto-refund"}</Pill>}
          </Readout>
        </div>
      </div>
    </Panel>
  );
}
