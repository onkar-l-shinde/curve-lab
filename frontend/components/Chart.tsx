"use client";
import { BarChart, HeatmapChart, LineChart, ScatterChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TitleComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer, SVGRenderer } from "echarts/renderers";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { download } from "@/lib/csv";
import { AboutPage, saveCsv, unitOf } from "@/lib/exports";
import { largest } from "@/lib/long";
import { useApp } from "@/lib/store";

echarts.use([BarChart, HeatmapChart, LineChart, ScatterChart, DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TitleComponent, TooltipComponent, VisualMapComponent, CanvasRenderer, SVGRenderer]);

export interface Series { name: string; data: (number | null)[] | [number | string, number | null][]; type?: "line" | "bar"; color?: number; colors?: string[]; dash?: boolean; stack?: string; step?: boolean; points?: boolean; negColor?: boolean; /** Keeps its value until the next point (a policy rate). */ hold?: boolean }
export interface ChartProps {
  title: string; height?: number; series: Series[]; cats?: (string | number)[]; x?: "value" | "time" | "category"; xName?: string; yName?: string;
  fmt?: (v: number | null) => string; xFmt?: (v: number | string) => string; zoom?: boolean; lines?: { at: number; label: string; axis?: "x" | "y" }[]; heat?: { x: string[]; y: string[]; z: number[][] }; yMin?: "auto" | number; file?: string; xMin?: number; xMax?: number;
  /** Draws only this many bars, the largest, and states the total of the others. The table and the CSV keep every one. For one series of values that add up. */ top?: number;
}
const token = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export default function Chart(p: ChartProps) {
  const el = useRef<HTMLDivElement>(null), inst = useRef<echarts.ECharts | null>(null);
  const theme = useApp((s) => s.theme);
  const [table, setTable] = useState(false), about = useContext(AboutPage);
  const fmt = p.fmt ?? ((v: number | null) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: 3 })));
  const cat = p.x === "category" || (!!p.cats && p.x === undefined);

  const cut = p.top && p.cats ? largest(p.cats, p.series[0].data as (number | null)[], p.top) : null;
  const note = cut && `${p.top} largest of ${p.cats!.length}. All others together: ${fmt(cut.rest)}`;

  const option = () => {
    const c = { ink: token("--ink"), mute: token("--mute"), line: token("--line"), line2: token("--line2"), surface: token("--surface"), pos: token("--pos"), neg: token("--neg"), s: [1, 2, 3, 4].map((i) => token(`--s${i}`)) };
    const font = { fontFamily: "Inter Variable, sans-serif", fontSize: 11, color: c.mute };
    const tip = { backgroundColor: c.surface, borderColor: c.line2, borderWidth: 1, padding: [6, 10], textStyle: { ...font, fontSize: 12, color: c.ink }, extraCssText: "box-shadow:0 2px 8px rgba(0,0,0,.12);border-radius:4px;" };
    const axis = { axisLabel: font, axisLine: { lineStyle: { color: c.line2 } }, axisTick: { show: false }, nameTextStyle: font };
    if (p.heat) {
      const { x, y, z } = p.heat, m = Math.max(...z.flat().map(Math.abs));
      const cells = Math.max(x.length, y.length) <= 14;
      return { animation: false, textStyle: font, grid: { left: 64, right: 12, top: 10, bottom: 62 }, tooltip: { ...tip, formatter: (q: { value: number[] }) => `${p.yName ?? ""} ${y[q.value[1]]}, ${p.xName ?? ""} ${x[q.value[0]]}<br/><b>${fmt(q.value[2])}</b>` },
        xAxis: { type: "category", data: x, ...axis, name: p.xName, nameLocation: "middle", nameGap: 24 }, yAxis: { type: "category", data: y, ...axis, name: p.yName, nameLocation: "middle", nameGap: 48 },
        visualMap: { min: -m, max: m, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, itemWidth: 10, textStyle: font, formatter: (v: number) => fmt(v), inRange: { color: theme === "dark" ? ["#8a4a12", "#334155", "#2558ad"] : ["#f0a878", "#eef1f5", "#86a9f0"] } },
        series: [{ type: "heatmap", data: z.flatMap((r, j) => r.map((v, i) => [i, j, v])), itemStyle: { borderColor: c.surface, borderWidth: 1 }, label: { show: cells && (el.current?.clientWidth ?? 0) > 520, fontSize: 10, color: c.ink, formatter: (q: { value: number[] }) => fmt(q.value[2]) } }] };
    }
    return {
      animation: false, textStyle: font, color: c.s,
      title: note ? { text: note, left: 0, top: 0, padding: 0, textStyle: { ...font, fontSize: 12, fontWeight: "normal", color: c.ink } } : undefined,
      grid: { left: 8, right: 16, top: note || p.series.length > 1 ? 34 : 14, bottom: (p.zoom ? 46 : 6) + (p.xName ? 18 : 0), outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
      legend: p.series.length > 1 ? { top: 0, left: 0, itemWidth: 16, itemHeight: 8, itemGap: 16, textStyle: { ...font, fontSize: 12, color: c.ink }, type: "scroll" } : undefined,
      tooltip: { ...tip, trigger: "axis", confine: true, axisPointer: { type: p.series.some((s) => s.type === "bar") ? "shadow" : "line", lineStyle: { color: c.mute }, shadowStyle: { color: c.line, opacity: 0.4 } },
        formatter: (qs: { axisValue: string | number; axisValueLabel: string; seriesName: string; marker: string; value: number | [number, number] }[]) => {
          const x0 = qs[0].axisValue;
          return `<div style="color:${c.mute};margin-bottom:2px">${p.xFmt ? p.xFmt(p.x === "time" ? new Date(x0).toISOString().slice(0, 10) : x0) : p.x === "time" ? new Date(x0).toISOString().slice(0, 10) : qs[0].axisValueLabel}</div>` +
            qs.map((q) => { const v = Array.isArray(q.value) ? q.value[1] : q.value; return v === null || v === undefined ? "" : `<div style="display:flex;justify-content:space-between;gap:16px"><span>${q.marker}${q.seriesName}</span><b>${fmt(v)}</b></div>`; }).join("");
        } },
      xAxis: { type: cat ? "category" : p.x ?? "value", data: cut?.cats ?? p.cats, min: p.xMin ?? (cat || p.x === "time" ? undefined : (v: { min: number }) => (v.min > 0 && v.min < 0.5 ? 0 : v.min)), max: p.xMax ?? (cat || p.x === "time" ? undefined : "dataMax"), ...axis, axisLabel: { ...font, hideOverlap: true, ...(p.top && p.cats && p.cats.length > 10 ? { hideOverlap: false, interval: 0, rotate: 60, width: 84, overflow: "truncate" } : {}), formatter: p.xFmt && p.x !== "time" ? (v: number | string) => p.xFmt!(v) : undefined }, splitLine: { show: false }, name: p.xName, nameLocation: "middle", nameGap: 26 },
      yAxis: { type: "value", scale: p.yMin === "auto", min: typeof p.yMin === "number" ? p.yMin : undefined, ...axis, axisLine: { show: false }, axisLabel: { ...font, formatter: (v: number) => fmt(v) }, splitLine: { lineStyle: { color: c.line } } },
      dataZoom: p.zoom ? [{ type: "inside", zoomOnMouseWheel: "ctrl" }, { type: "slider", height: 18, bottom: 4, borderColor: c.line, fillerColor: `${c.s[0]}22`, handleStyle: { color: c.s[0] }, textStyle: font, showDetail: false, brushSelect: false }] : undefined,
      series: p.series.map((s, i) => {
        const col = c.s[s.color ?? i];
        const bar = s.type === "bar", data = cut ? cut.data : s.data;
        const marks = i === 0 && p.lines?.length ? { silent: true, symbol: "none", lineStyle: { color: c.ink, type: "dashed", width: 1 }, label: { ...font, color: c.ink, formatter: "{b}", position: "insideEndTop" }, data: p.lines.map((l) => ({ name: l.label, [l.axis === "x" ? "xAxis" : "yAxis"]: l.at, ...(l.axis === "x" ? { label: { position: "insideEndTop", rotate: 0, align: "left", padding: [0, 0, 0, 6] } } : {}) })) } : undefined;
        return { name: s.name, type: s.type ?? "line", stack: s.stack, data: bar && s.negColor ? (data as (number | null)[]).map((v) => ({ value: v, itemStyle: { color: (v ?? 0) < 0 ? c.neg : c.pos } })) : data, connectNulls: false, showSymbol: s.points ?? false, symbol: s.dash ? "rect" : "circle", symbolSize: 7, step: s.step ? "end" : undefined, sampling: bar ? undefined : "lttb",
          lineStyle: bar ? undefined : { width: 2, color: col, type: s.dash ? [6, 4] : "solid" }, itemStyle: { color: col, borderRadius: bar && !s.stack ? 2 : 0, borderColor: bar && s.stack ? c.surface : undefined, borderWidth: bar && s.stack ? 1 : 0 }, barMaxWidth: 34, barCategoryGap: "25%", markLine: marks };
      }),
    };
  };

  useEffect(() => {
    if (table || !el.current) return;
    const ch = (inst.current = echarts.init(el.current));
    const ro = new ResizeObserver(() => ch.resize());
    ro.observe(el.current);
    return () => { ro.disconnect(); ch.dispose(); inst.current = null; };
  }, [table]);
  // Parents build props inline, so compare by content to keep the user's zoom on unrelated renders.
  const sig = useMemo(() => JSON.stringify([p.series, p.cats, p.lines, p.heat, p.yName, p.xName, p.xMin, p.xMax]), [p.series, p.cats, p.lines, p.heat, p.yName, p.xName, p.xMin, p.xMax]);
  useEffect(() => { inst.current?.setOption(option(), { notMerge: true }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [sig, theme, table]);

  const rows = (): (string | number | null)[][] => {
    if (p.heat) return [[`${p.yName ?? ""} \\ ${p.xName ?? ""}`, ...p.heat.x], ...p.heat.z.map((r, j) => [p.heat!.y[j], ...r])];
    const m = new Map<string | number, (number | null)[]>();
    p.series.forEach((s, i) => s.data.forEach((d, j) => { const [k, v] = Array.isArray(d) ? d : [p.cats?.[j] ?? j, d]; if (!m.has(k)) m.set(k, p.series.map(() => null)); m.get(k)![i] = v; }));
    const order = [...m]; // series can start on different dates, so put the combined rows in order
    if (!cat) order.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    p.series.forEach((s, i) => { if (s.hold) order.forEach(([, v], j) => { if (v[i] === null && j) v[i] = order[j - 1][1][i]; }); });
    return [[p.xName ?? (p.x === "time" ? "Date" : "Item"), ...p.series.map((s) => s.name)], ...order.map(([k, v]) => [k, ...v])];
  };
  const name = p.file ?? p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const save = (type: "png" | "svg") => {
    const d = document.createElement("div");
    d.style.cssText = "position:absolute;left:-9999px;width:960px;height:480px";
    document.body.append(d);
    const ch = echarts.init(d, undefined, { renderer: type === "svg" ? "svg" : "canvas", width: 960, height: 480 });
    ch.setOption({ ...option(), dataZoom: undefined } as never);
    const url = ch.getDataURL({ type, pixelRatio: 2, backgroundColor: token("--surface") });
// Decoded here because the Content Security Policy (rightly) blocks fetching data: URLs.
    const [head, body] = [url.slice(0, url.indexOf(",")), url.slice(url.indexOf(",") + 1)];
    const bytes = head.includes("base64") ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(body));
    download(`curvelab-${name}.${type}`, new Blob([bytes], { type: type === "png" ? "image/png" : "image/svg+xml" }));
    ch.dispose();
    d.remove();
  };
  const link = "text-[11px] text-mute hover:text-accent hover:underline";
  return (
    <figure className="min-w-0">
      {table ? (
        <div key="table" className="overflow-auto" style={{ height: p.height ?? 280 }}><table className="t"><thead><tr>{rows()[0].map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{rows().slice(1, 1001).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{j && typeof v === "number" ? fmt(v) : j ? v ?? "–" : p.xFmt && !p.heat ? p.xFmt(v!) : v}</td>)}</tr>)}</tbody></table></div>
      ) : <div key="chart" ref={el} role="img" aria-label={`Chart: ${p.title}. ${note ? `${note}. ` : ""}Use the Table button below for the values.`} style={{ height: p.height ?? 280 }} />}
      <figcaption className="mt-1 flex justify-end gap-3">
        {p.zoom && !table && <button type="button" className={link} onClick={() => inst.current?.dispatchAction({ type: "dataZoom", start: 0, end: 100 })}>Reset zoom</button>}
        <button type="button" className={link} aria-pressed={table} onClick={() => setTable(!table)}>{table ? "Chart" : "Table"}</button>
        <button type="button" className={link} onClick={() => saveCsv(`curvelab-${name}.csv`, p.title, rows(), { units: unitOf(fmt(1)), ...about })}>CSV</button>
        <button type="button" className={link} onClick={() => save("png")}>PNG</button>
        <button type="button" className={link} onClick={() => save("svg")}>SVG</button>
      </figcaption>
    </figure>
  );
}
