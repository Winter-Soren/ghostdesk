"use client";
import { useMemo } from "react";
import { EChart, echarts, FONT } from "./echarts";
import { GRADE_TOKEN, useTokens, type Tokens } from "./useTokens";

/** The five credit-bureau factors (0..1, 1 best) behind a 300–850 score, with their weights from packages/shared CREDIT.WEIGHTS: profit 35, utilization 30, age 15, MPS adherence 10, risk 10. */
export const CREDIT_FACTORS = [["Profit", 35], ["Utilization", 30], ["Age", 15], ["MPS adherence", 10], ["Risk", 10]] as const;

export function CreditRadar({ factors, grade, height = 200 }: { factors: [number, number, number, number, number]; grade: string; height?: number | string }) {
  const t = useTokens();
  const option = useMemo(() => {
    if (!t) return {};
    const col = t[(GRADE_TOKEN[grade] === "grade-c" ? "status-review" : GRADE_TOKEN[grade] === "grade-d" ? "status-terminated" : GRADE_TOKEN[grade] === "grade-b" ? "status-suspended" : "status-duty") as keyof Tokens];
    return {
      animation: false, textStyle: { fontFamily: FONT },
      radar: { radius: "62%", center: ["50%", "54%"], splitNumber: 3, indicator: CREDIT_FACTORS.map(([n, w]) => ({ name: `${n} ${w}`, max: 1 })),
        axisName: { color: t["ink-3"], fontSize: 10 }, splitLine: { lineStyle: { color: t.border } }, splitArea: { show: false }, axisLine: { lineStyle: { color: t.border } } },
      series: [{ type: "radar", symbolSize: 4, data: [{ value: factors, areaStyle: { color: col, opacity: 0.2 }, lineStyle: { color: col, width: 1.5 }, itemStyle: { color: col } }] }],
    };
  }, [t, factors, grade]);
  if (!t) return <div style={{ height }} />;
  return <EChart echarts={echarts} option={option} style={{ height, width: "100%" }} notMerge />;
}
