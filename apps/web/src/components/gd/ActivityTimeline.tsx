"use client";
import { useMemo } from "react";
import { EChart, echarts, FONT, MONO } from "./echarts";
import { useTokens, type Tokens } from "./useTokens";

export type ActivityKind = "trade" | "x402" | "loan" | "llm" | "violation";
export interface Activity { lane: string; start: number; end: number; kind: ActivityKind; label: string }
export interface Intervention { lane: string; at: number; label: string }
const KIND: Record<ActivityKind, keyof Tokens> = { trade: "status-duty", x402: "flow-x402", loan: "flow-loan", llm: "flow-llm", violation: "status-terminated" };

/** One lane per agent over the last N minutes (ECharts custom series): what each agent did, and blue flags where the CEO stepped in. Times are minutes ago, negative. */
export function ActivityTimeline({ lanes, activity, interventions = [], from = -10, to = 0, height = 240 }:
  { lanes: string[]; activity: Activity[]; interventions?: Intervention[]; from?: number; to?: number; height?: number | string }) {
  const t = useTokens();
  const option = useMemo(() => {
    if (!t) return {};
    return {
      animation: false, textStyle: { fontFamily: FONT },
      grid: { left: 96, right: 16, top: 8, bottom: 26 },
      tooltip: { trigger: "item", backgroundColor: t["surface-overlay"], borderColor: t.border, textStyle: { color: t.ink, fontSize: 12 },
        formatter: (p: { data: { value: [number, number, number, string, string] } }) => { const v = p.data.value; return `<b>${lanes[v[0]]}</b><br/>${v[4]} · ${v[3]}<br/>${v[1].toFixed(1)} → ${v[2].toFixed(1)} min`; } },
      xAxis: { type: "value", min: from, max: to, interval: 2, axisLabel: { color: t["ink-3"], fontFamily: MONO, fontSize: 10, formatter: (v: number) => (v === 0 ? "now" : `${v}m`) },
        splitLine: { lineStyle: { color: t.border } }, axisLine: { show: false } },
      yAxis: { type: "category", data: lanes, inverse: true, axisLabel: { color: t["ink-2"], fontSize: 12 }, axisTick: { show: false }, axisLine: { lineStyle: { color: t.border } },
        splitLine: { show: true, lineStyle: { color: t.border } } },
      series: [
        { type: "custom", encode: { x: [1, 2], y: 0 },
          data: activity.map((a) => ({ value: [lanes.indexOf(a.lane), a.start, a.end, a.kind, a.label], itemStyle: { color: t[KIND[a.kind]] } })),
          renderItem: (params: unknown, api: { value: (i: number) => number | string; coord: (v: number[]) => [number, number]; size: (v: number[]) => [number, number]; visual: (k: string) => string }) => {
            const lane = api.value(0) as number; const s = api.coord([api.value(1) as number, lane]); const e = api.coord([api.value(2) as number, lane]);
            const h = api.size([0, 1])[1] * 0.56; const col = api.visual("color"); const w = Math.max(2, e[0] - s[0]);
            const rect = echarts.graphic.clipRectByRect({ x: s[0], y: s[1] - h / 2, width: w, height: h }, (params as { coordSys: { x: number; y: number; width: number; height: number } }).coordSys);
            return rect && { type: "group", children: [
              { type: "rect", shape: { ...rect, r: 2 }, style: { fill: col, opacity: 0.28, stroke: col, lineWidth: 1 } },
              { type: "text", style: { text: w > 40 ? String(api.value(4)) : "", x: rect.x + 5, y: s[1], verticalAlign: "middle", fill: t.ink, font: `500 11px ${FONT}`, width: w - 8, overflow: "truncate" } }] };
          } },
        { type: "custom", silent: true, z: 5, data: interventions.map((m) => [lanes.indexOf(m.lane), m.at, m.label]),
          renderItem: (_p: unknown, api: { value: (i: number) => number | string; coord: (v: number[]) => [number, number]; size: (v: number[]) => [number, number] }) => {
            const lane = api.value(0) as number; const p = api.coord([api.value(1) as number, lane]); const h = api.size([0, 1])[1]; const lbl = String(api.value(2));
            return { type: "group", children: [
              { type: "rect", shape: { x: p[0] - 1, y: p[1] - h / 2, width: 2, height: h }, style: { fill: t.ceo } },
              { type: "rect", shape: { x: p[0] + 2, y: p[1] - h / 2 + 1, width: lbl.length * 6.4 + 8, height: 14, r: 2 }, style: { fill: t.ceo } },
              { type: "text", style: { text: lbl, x: p[0] + 6, y: p[1] - h / 2 + 8, verticalAlign: "middle", fill: t["on-ceo"], font: `600 10px ${FONT}` } }] };
          } },
      ],
    };
  }, [t, lanes, activity, interventions, from, to]);
  if (!t) return <div style={{ height }} />;
  return <EChart echarts={echarts} option={option} style={{ height, width: "100%" }} notMerge opts={{ renderer: "canvas" }} />;
}
