"use client";
import { useState } from "react";
import Chart from "@/components/Chart";
import { DemoPicker } from "@/components/Pf";
import { Answer, Btn, How, Info, LongTable, Page, Panel, Results, Section, Select, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi, useSettled } from "@/lib/api";
import { SEMI, VALUATION } from "@/lib/exports";
import { bp, day, num, pct, pctS, rate, tone, usd, usdS } from "@/lib/format";
import { useApp } from "@/lib/store";
import type { Attr, CurveRes } from "@/lib/types";

interface Pca { tenors: string[]; n: number; from: string; to: string; cov: number[][]; corr: number[][]; eigenvalues: number[]; evr: number[]; loadings: number[][]; labels: string[]; sd_bp: number[]; reconstruction_error: number; scores: { dates: string[]; cum: (number | null)[][] }; rolling_vol: Record<string, (number | null)[]> & { dates: never }; rolling_corr: { dates: string[]; v: (number | null)[] }; rolling_pca: { date: string; evr: number[] }[] }
interface FR { value: number; tenors: string[]; attribution: { daily_sd: number; share: number[]; labels: string[]; pnl_1sd: number[]; sd_bp: number[]; by_security: { id: string; description: string; risk_share: number; pnl_1sd: number[] }[] }; simulation: { shock_bp: number[]; pnl: number; pnl_pct: number; by_security: Attr[] } }
const MEAN: Record<string, string> = { Level: "Yields at all maturities move the same way. This is the risk duration measures.", Slope: "Long yields move against short ones, steepening or flattening the curve. Matters when holdings are bunched at one end.", Curvature: "Middle maturities move against both ends. Matters for barbells and bullets." };

export default function Attribution() {
  const { holdings, name, demo } = useApp(), adv = useAdv();
  const [win, setWin] = useState("5"), [z, setZ] = useState([1, 0, 0]);
  const y = win === "all" ? null : +win;
  const { data: p, error, loading } = useApi<Pca>(`pca${y ? `?years=${y}` : ""}`);
  const fr = useApi<FR>("factor-risk", holdings.length ? { holdings, window_years: y, z } : null, 120), a = fr.data;
  const base = useApi<CurveRes>("curve").data;
  // Moving a slider changes only its own result; another portfolio or period changes everything.
  const was = useSettled(fr.loading, { win, name, demo }), swap = fr.loading && (fr.other || was.win !== win);
  const top = a ? a.attribution.share.slice(0, a.attribution.labels.length).reduce((m, x, i, q) => (x > q[m] ? i : m), 0) : 0;
  const about = { portfolio: a ? (was.demo ? `${was.name} (demonstration)` : was.name) : undefined, market: p ? `US Treasury par yields; daily changes from ${p.from} to ${p.to}` : undefined, compounding: SEMI, valuation: a ? VALUATION : undefined, scenario: a ? `Pattern moves in standard deviations of one trading day: ${z.join("; ")}` : undefined };
  const T = p?.tenors ?? [], by = (t: string) => base?.rows.find((r) => r.tenor === t)?.par ?? null;
  const vol = p?.rolling_vol as unknown as { dates: string[] } & Record<string, (number | null)[]>;
  return (
    <Page title="Risk Attribution" adds="the shape and stability of each pattern, correlations, volatility history and eigenvalues" about={about} ask="Which kinds of rate moves drive my risk?" intro="Most daily yield changes come from a few common patterns." actions={<DemoPicker compact />}>
      <div className="max-w-xs"><Select label="Estimate patterns from" value={win} onChange={setWin} options={[["1", "Last year"], ["3", "Last 3 years"], ["5", "Last 5 years"], ["10", "Last 10 years"], ["all", "All available data"]]} /></div>
      {!p && <Status loading={loading} error={error} what="Estimating factors" />}
      {p && error && <Status loading={false} error={error} />}
      {p && <Results busy={loading || swap} other={fr.other}>
        <Answer>{a && <>{a.attribution.labels[top]} moves cause <b>{pct(a.attribution.share[top], 0)}</b> of the daily risk in {was.name || "your portfolio"}, whose value moves by about <b>{usd(a.attribution.daily_sd)}</b> on a typical day. </>}From {day(p.from)} to {day(p.to)}, one pattern ({p.labels[0].toLowerCase()}) explains <b>{pct(p.evr[0], 1)}</b> of daily yield variance. The first three explain {pct(p.evr[0] + p.evr[1] + p.evr[2], 1)}.</Answer>
        {a && <Section title="Why does the value move?" />}
        {a && <Panel title={`What drives ${was.name || "your portfolio"}`} sub={`A typical day moves its value by about ${usd(a.attribution.daily_sd)} (one standard deviation)`}>
          <div className="grid gap-4 lg:grid-cols-2">
            <Table head={["Pattern", "Share of daily risk", "Gain or loss if it rises 1 SD"]} rows={[...a.attribution.labels.map((l, i) => [l, pct(a.attribution.share[i], 1), usdS(a.attribution.pnl_1sd[i])]), ["All others", pct(a.attribution.share.slice(3).reduce((s, v) => s + v, 0), 1), "–"]]} />
            <Chart title="Share of risk by security" height={a.attribution.by_security.length > 10 ? 280 : 220} top={20} cats={a.attribution.by_security.map((s) => s.id)} fmt={(v) => pct(v, 1)} series={[{ name: "Share of daily variance", type: "bar", data: a.attribution.by_security.map((s) => s.risk_share) }]} />
          </div></Panel>}
        {a && <Section title="What if one pattern moves sharply?" />}
        {a ? <Panel title="Move the patterns yourself" sub="Sizes are in standard deviations of one trading day" right={<Btn small onClick={() => setZ([0, 0, 0])}>Reset</Btn>}>
          <div className="grid gap-5 lg:grid-cols-[1fr_1.5fr]">
            <div className="space-y-4">{p.labels.map((l, i) => <div key={i}><div className="flex justify-between text-[13px]"><label htmlFor={`z${i}`} className="font-medium">{l}</label><span className="font-mono">{num(z[i], 1)} SD</span></div><input id={`z${i}`} type="range" min={-10} max={10} step={0.5} value={z[i]} className="w-full" onChange={(e) => setZ(z.map((v, j) => (j === i ? +e.target.value : v)))} /><p className="text-xs text-mute">{MEAN[l] ?? "This pattern does not match a standard shape in this sample."}</p></div>)}
              <p className={`text-[15px] ${fr.loading ? "opacity-50" : ""}`} aria-live="polite" aria-busy={fr.loading}>Portfolio change: <b className={tone(a.simulation.pnl)}>{usdS(a.simulation.pnl)}</b> ({pctS(a.simulation.pnl_pct)})</p></div>
            <Results busy={fr.loading && !swap} what="Repricing" className="min-w-0"><Chart title="Curve after factor moves" cats={T} yMin="auto" fmt={(v) => rate(v)} series={[{ name: "Observed curve", points: true, data: T.map(by) }, { name: "After the move (hypothetical)", dash: true, points: true, data: T.map((t, i) => (by(t) === null ? null : by(t)! + a.simulation.shock_bp[i] / 100)) }]} /><LongTable what="securities" head={["Security", "Gain or loss"]} list={a.simulation.by_security} row={(s) => [s.id, usdS(s.pnl, 2)]} /></Results>
          </div></Panel> : holdings.length ? <Status loading={fr.loading} error={fr.error} /> : <Panel title="Add a portfolio to see your exposure"><DemoPicker /></Panel>}
        {adv && <Section title="How reliable are these patterns?" />}
        {adv && <div className="grid gap-4 lg:grid-cols-2">
          <Panel title={<span className="flex items-center gap-1">Shape of each pattern <Info term="pca" /></span>} sub="How much each maturity moves when the pattern moves by one unit"><Chart title="Factor loadings" cats={T} fmt={(v) => num(v)} series={p.loadings.map((l, i) => ({ name: p.labels[i], data: l, points: true }))} /></Panel>
          <Panel title="Variance explained"><Chart title="Scree plot" cats={p.evr.map((_, i) => `PC${i + 1}`)} fmt={(v) => pct(v, 1)} series={[{ name: "Share of variance", type: "bar", data: p.evr }]} /></Panel>
          <Panel title="Correlation of daily yield changes"><Chart title="Yield change correlation" height={340} series={[]} heat={{ x: T, y: T, z: p.corr }} fmt={(v) => num(v)} /></Panel>
          <Panel title="Accumulated pattern movements" sub="Running total of daily scores, relative to the sample average"><Chart title="Cumulative factor scores" height={340} x="time" fmt={(v) => bp(v)} series={p.labels.map((l, i) => ({ name: l, data: p.scores.dates.map((d, j) => [d, p.scores.cum[i][j]] as [string, number | null]) }))} /></Panel>
          <Panel title="Yield volatility" sub="Annualized, over the previous 60 trading days"><Chart title="Rolling volatility" x="time" fmt={(v) => (v === null ? "–" : `${num(v, 0)} bp`)} series={["2Y", "10Y", "30Y"].map((t) => ({ name: t, data: vol.dates.map((d, j) => [d, vol[t][j]] as [string, number | null]) }))} /></Panel>
          <Panel title="How stable is the first pattern?" sub="Variance explained within each 250-day window"><Chart title="Rolling PCA" x="time" fmt={(v) => pct(v, 0)} series={[0, 1, 2].map((i) => ({ name: `PC${i + 1}`, data: p.rolling_pca.map((r) => [r.date, r.evr[i]] as [string, number]) }))} /></Panel>
          <Panel title="2Y and 10Y correlation" sub="Previous 120 trading days"><Chart title="Rolling correlation" x="time" yMin="auto" fmt={(v) => num(v)} series={[{ name: "2Y vs 10Y", data: p.rolling_corr.dates.map((d, j) => [d, p.rolling_corr.v[j]]) }]} /></Panel>
            <Panel title="Eigenvalues" flush><Table head={["Component", "Variance, bp²", "Daily SD, bp", "Share", "Cumulative"]} rows={p.eigenvalues.map((l, i) => [`PC${i + 1}`, num(l, 3), num(Math.sqrt(l), 2), pct(p.evr[i]), pct(p.evr.slice(0, i + 1).reduce((s, v) => s + v, 0))])} /></Panel>
        </div>}
        <How><Tex block>{"\\Sigma=W\\Lambda W^\\top,\\quad F_t=W^\\top(\\Delta Y_t-\\bar{\\Delta Y}),\\quad \\text{share}_j=\\frac{\\lambda_j(k^\\top w_j)^2}{k^\\top\\Sigma k}"}</Tex><p>Based on {p.n.toLocaleString("en-US")} daily changes at {T.length} maturities, using only days when all were published. <Tex>k</Tex> is the portfolio&apos;s key-rate exposure. A pattern is called level, slope or curvature only if its loadings change sign zero, one or two times. Signs are fixed so that a positive level raises yields, a positive slope raises long against short yields, and a positive curvature raises the middle.</p><p>Statistical patterns describe the sample and can change. Largest covariance reconstruction error: {p.reconstruction_error.toExponential(1)} bp².</p></How>
      </Results>}
    </Page>
  );
}
