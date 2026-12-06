"use client";
import { useMemo } from "react";
import { EChart, echarts, FONT, MONO } from "./echarts";
import { useTokens } from "./useTokens";

/** Agents × epochs, coloured clean → violation (0..3; null = not alive). Shows who keeps slipping, at a glance. ECharts heatmap. */
export function BehaviourMatrix({ agents, firstEpoch, cells, height = 210 }: { agents: string[]; firstEpoch: number; cells: (number | null)[][]; height?: number | string }) {
  const t = useTokens();
  const option = useMemo(() => {
    if (!t) return {};
    const epochs = cells[0]?.map((_, j) => String(firstEpoch + j)) ?? [];
    const data = cells.flatMap((row, i) => row.map((v, j) => (v === null ? null : [j, i, v]))).filter(Boolean);
    const label = ["Clean", "Active", "Warning", "Violation"];
    return {
      animation: false, textStyle: { fontFamily: FONT },
      grid: { left: 82, right: 8, top: 4, bottom: 24 },
      tooltip: { backgroundColor: t["surface-overlay"], borderColor: t.border, textStyle: { color: t.ink, fontSize: 12 },
        formatter: (p: { value: [number, number, number] }) => `${agents[p.value[1]]} · epoch ${epochs[p.value[0]]}<br/>${label[p.value[2]]}` },
      xAxis: { type: "category", data: epochs, axisLabel: { color: t["ink-3"], fontFamily: MONO, fontSize: 10, interval: 3 }, axisTick: { show: false }, axisLine: { show: false }, splitArea: { show: false } },
      yAxis: { type: "category", data: agents, inverse: true, axisLabel: { color: t["ink-2"], fontSize: 12 }, axisTick: { show: false }, axisLine: { show: false } },
      visualMap: { show: false, type: "piecewise", dimension: 2, pieces: [0, 1, 2, 3].map((v) => ({ value: v, color: t[`heat-${v}` as "heat-0"] })) },
      series: [{ type: "heatmap", data, itemStyle: { borderColor: t.surface, borderWidth: 2, borderRadius: 1 }, emphasis: { itemStyle: { borderColor: t["ceo-ink"] } } }],
    };
  }, [t, agents, cells, firstEpoch]);
  if (!t) return <div style={{ height }} />;
  return <EChart echarts={echarts} option={option} style={{ height, width: "100%" }} notMerge />;
}
