"use client";
/* Register only the ECharts parts the system uses, so a Next.js page does not ship all of ECharts. */
import * as echarts from "echarts/core";
import { BarChart, CustomChart, HeatmapChart, RadarChart } from "echarts/charts";
import { GridComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
echarts.use([BarChart, CustomChart, HeatmapChart, RadarChart, GridComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);
export { echarts };
export { default as EChart } from "echarts-for-react/lib/core";
export const FONT = "Inter, system-ui, sans-serif";
export const MONO = "JetBrains Mono, ui-monospace, monospace";
