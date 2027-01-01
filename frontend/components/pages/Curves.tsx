"use client";
import { useEffect, useMemo, useState } from "react";
import Chart, { type Series } from "@/components/Chart";
import { Answer, Btn, Check, DateIn, How, Info, Note, Page, Panel, Results, Section, Seg, Select, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { saveCsv } from "@/lib/exports";
import { bp, bps, day, num, rate } from "@/lib/format";
import type { CurveRes, Meta } from "@/lib/types";

type K = "par" | "zero" | "forward" | "df";
const NAMES: Record<K, string> = { par: "Par yield", zero: "Zero rate", forward: "Instantaneous forward", df: "Discount factor" };
const TEXT: Record<K, string> = {
  par: "The coupon a new Treasury would need to be worth its face value. Dots are published by the Treasury; the line between them is interpolated.",
  zero: "The rate for a single future payment, derived from the par curve by removing the effect of coupons.",
  forward: "The rate for a short period starting at each future date, implied by today's curve. It can move sharply where published maturities are far apart.",
  df: "Today's value of one dollar paid at each future date.",
};
const RANGES = [["all", "All"], ["2", "0-2Y"], ["10", "0-10Y"], ["30", "10-30Y"]] as const;
interface Fit { date: string; t: number[]; exact_zero: number[]; ns: F; nss: F }
interface F { zero: number[]; forward: number[]; beta: number[]; tau: number[]; rmse_bp: number; max_abs_bp: number; aicc: number | null; residuals: { t: number; bp: number }[] }

export default function Curves() {
  const meta = useApi<Meta>("meta").data, adv = useAdv();
  const [date, setDate] = useState(""), [cmp, setCmp] = useState(""), [picked, setKinds] = useState<K[]>(["par", "zero"]), [m, setM] = useState(2), [range, setRange] = useState<string>("all"), [diff, setDiff] = useState(false);
  const kinds = useMemo<K[]>(() => { const x = adv ? picked : picked.filter((k) => k === "par" || k === "zero"); return x.length ? x : ["par"]; }, [picked, adv]);
  const q = (d: string) => `curve?compounding=${m}${d ? `&date=${d}` : ""}`;
  const a = useApi<CurveRes>(q(date), undefined, 150), b = useApi<CurveRes>(cmp ? q(cmp) : null, undefined, 150);
  const fit = useApi<Fit>(adv ? `curve/fit${date ? `?date=${date}` : ""}` : null, undefined, 300);
  const tl = useApi<{ tenors: string[]; dates: string[]; y: (number | null)[][] }>("timeline");
  const [i, setI] = useState<number | null>(null), [play, setPlay] = useState(false);
  const last = (tl.data?.dates.length ?? 1) - 1, k = i ?? last;
  useEffect(() => { if (!play) return; const id = setInterval(() => setI((x) => { const n = (x ?? 0) + 1; if (n >= last) { setPlay(false); return last; } return n; }), 120); return () => clearInterval(id); }, [play, last]);
  const [lo, hi] = range === "all" ? [undefined, undefined] : range === "30" ? [10, 30] : [undefined, Number(range)];
  const inR = (t: number) => t >= (lo ?? 0) && t <= (hi ?? 99);
  const c = a.data, d = cmp ? b.data : undefined;
  const series = useMemo<Series[]>(() => {
    if (!c) return [];
    const mk = (r: CurveRes, x: K): [number, number][] => r.dense.t.map((t, j) => [t, r.dense[x][j]] as [number, number]).filter(([t]) => inR(t));
    if (diff && d) return kinds.map((x, j) => { const o = new Map(d.dense.t.map((t, n) => [t, d.dense[x][n]])); return { name: `${NAMES[x]}: change`, color: j, data: c.dense.t.map((t, n) => [t, o.has(t) ? (c.dense[x][n] - o.get(t)!) * (x === "df" ? 1 : 100) : null] as [number, number | null]).filter(([t]) => inR(t)) }; });
    return kinds.flatMap((x, j) => [{ name: `${NAMES[x]} ${c.date}`, color: j, data: mk(c, x) }, ...(d ? [{ name: `${NAMES[x]} ${d.date}`, color: j, dash: true, data: mk(d, x) }] : [])]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, d, kinds, diff, range]);
  const df = kinds.includes("df"), busy = a.loading || (!!cmp && b.loading);
  const at = (x: CurveRes | undefined, t: string) => x?.rows.find((r) => r.tenor === t)?.par ?? null;
  const first = c?.rows[0], end = c?.rows.at(-1), s210 = at(c, "10Y") !== null && at(c, "2Y") !== null ? (at(c, "10Y")! - at(c, "2Y")!) * 100 : null, was10 = at(d, "10Y") !== null && at(c, "10Y") !== null ? (at(c, "10Y")! - at(d, "10Y")!) * 100 : null;
  const about = { market: c ? `US Treasury par yields observed ${c.date}${d ? ` and ${d.date}` : ""}` : undefined, compounding: `Par yields semiannual; zero and forward rates ${{ 0: "continuous", 1: "annual", 2: "semiannual", 4: "quarterly", 12: "monthly" }[m]}`, valuation: "Par yields are published by the US Treasury; other rates are derived by bootstrapping with shape-preserving cubic interpolation" };
  const pick = (x: K) => setKinds(x === "df" ? ["df"] : kinds.includes(x) ? (kinds.length > 1 ? kinds.filter((y) => y !== x) : kinds) : [...kinds.filter((y) => y !== "df"), x]);
  const T: Record<string, number> = { "1M": 1 / 12, "1.5M": 0.125, "2M": 1 / 6, "3M": 0.25, "4M": 1 / 3, "6M": 0.5, "1Y": 1, "2Y": 2, "3Y": 3, "5Y": 5, "7Y": 7, "10Y": 10, "20Y": 20, "30Y": 30 };
  return (
    <Page title="Yield Curves" adds="forward rates, discount factors, a choice of compounding, and the Nelson-Siegel and Svensson model fits" about={about} ask="What does the US government pay to borrow, for each length of time?" intro="Built from official Treasury yields for any trading day since 1990.">
      <Panel>
        <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <DateIn label="Curve date" value={date || meta?.last || ""} min={meta?.first} max={meta?.last} onChange={setDate} hint={c && !c.exact ? `No observation that day; showing ${day(c.date)}` : undefined} />
          <DateIn label="Compare with" optional value={cmp} min={meta?.first} max={meta?.last} onChange={setCmp} hint={d && !d.exact ? `Showing ${day(d.date)}` : undefined} />
          {adv && <Select label="Compounding for zero and forward rates" value={m} onChange={setM} options={[[2, "Semiannual"], [1, "Annual"], [4, "Quarterly"], [12, "Monthly"], [0, "Continuous"]]} />}
          <div className="flex flex-wrap items-end gap-2 self-end pb-0.5">{[["2007-06-29", "Jun 2007"], ["2020-08-04", "Aug 2020"], ["2023-07-03", "Jul 2023"]].map(([v, l]) => <Btn small key={v} onClick={() => setCmp(v)}>vs {l}</Btn>)}{cmp && <Btn small onClick={() => { setCmp(""); setDiff(false); }}>Clear</Btn>}</div>
        </div>
      </Panel>
      {!c && <Status loading={a.loading} error={a.error} retry={a.retry} what="Building curves" />}
      {a.error && c && <Status loading={false} error={a.error} />}{b.error && <Status loading={false} error={b.error} />}
      {c && <Results busy={busy} what="Building curves">
        {first && end && <Answer>On {day(c.date)}, Treasury yields ran from <b>{rate(first.par)}</b> for {first.tenor.replace("M", " months").replace("Y", " years").replace(/^1 (month|year)s/, "1 $1")} to <b>{rate(end.par)}</b> for {end.tenor.replace("Y", " years")}.{s210 !== null && (Math.abs(s210) < 0.5 ? " The 10-year and 2-year yields were equal." : <> The 10-year yield was {bps(s210)} basis points {s210 > 0 ? "above" : "below"} the 2-year{s210 < 0 ? ", an inverted curve" : ""}.</>)}{d && was10 !== null && <> Compared with {day(d.date)}, the 10-year yield was <b>{Math.abs(was10) < 0.5 ? "unchanged" : `${bps(was10)} basis points ${was10 > 0 ? "higher" : "lower"}`}</b>.</>}</Answer>}
        <Panel title="Curves" sub={`Derived from Treasury observations of ${day(c.date)}`} right={<><div role="group" aria-label="Curves shown" className="flex flex-wrap gap-1">{(Object.keys(NAMES) as K[]).filter((x) => adv || x === "par" || x === "zero").map((x) => <button key={x} type="button" aria-pressed={kinds.includes(x)} onClick={() => pick(x)} className={`rounded border px-2 py-0.5 text-xs ${kinds.includes(x) ? "border-accent bg-tint font-semibold text-accent" : "border-line2 text-mute"}`}>{NAMES[x]}</button>)}</div><Seg label="Maturity range" value={range} onChange={setRange} options={RANGES} />{d && <Check label="Show change" checked={diff} onChange={setDiff} />}</>}>
          <Chart title="Treasury curves" height={360} x="value" xName="Maturity, years" yMin="auto" zoom fmt={(v) => (df ? num(v, 4) : diff && d ? bp(v, 1) : rate(v, 3))} xFmt={(v) => `${Number(Number(v).toFixed(2))}`} series={series} />
          <div className="mt-2 space-y-1 text-[13px] text-mute">{kinds.map((x) => <p key={x}><b className="font-medium text-ink">{NAMES[x]}.</b> {TEXT[x]}</p>)}</div>
        </Panel>
        {c.missing.length > 0 && <Note>Not published on this date: {c.missing.join(", ")}. {c.max_t < 30 ? `Curves stop at ${c.max_t} years; nothing is extrapolated. ` : ""}{c.min_t > 1 / 12 ? `Below ${Math.round(c.min_t * 12)} months the shortest yield is held flat.` : ""}</Note>}
        <Panel flush title="Published maturities" sub={adv ? "Par yields are observed. Zero rates, forwards and discount factors are calculated. Forward covers the period since the previous row." : `Par yields are observed. Zero rates are calculated${m === 2 ? "" : ", using the compounding chosen in Advanced"}.`} right={<Btn small onClick={() => saveCsv(`curvelab-curve-${c.date}.csv`, "Treasury curve", [["maturity", "years", "par_yield_pct_observed", "zero_rate_pct", "forward_rate_pct", "discount_factor", "change_1d_bp", "change_1w_bp", "change_1m_bp"], ...c.rows.map((r) => [r.tenor, r.t, r.par, r.zero, r.forward, r.df, r.chg_day, r.chg_week, r.chg_month])], { ...about, units: "Rates in percent; changes in basis points; years to maturity; discount factor per dollar" })}>Download CSV</Btn>}>
          <Table head={["Maturity", <span key="p" className="inline-flex gap-1">Par yield <Info term="par" /></span>, <span key="z" className="inline-flex gap-1">Zero rate <Info term="zero" /></span>, ...(adv ? [<span key="f" className="inline-flex gap-1">Forward <Info term="forward" /></span>, <span key="d" className="inline-flex gap-1">Discount factor <Info term="df" /></span>] : []), "1 day", "1 week", "1 month"]} rows={c.rows.map((r) => [r.tenor, rate(r.par), rate(r.zero, 3), ...(adv ? [rate(r.forward, 3), num(r.df, 6)] : []), bp(r.chg_day), bp(r.chg_week), bp(r.chg_month)])} />
        </Panel>
      </Results>}
      {tl.data && <Section title="What if this were another time?" sub="Move through every month since 1990" />}
      {tl.data && <Panel title="The curve through time" sub="Observed month-end par yields" right={<span className="font-mono text-sm font-medium">{day(tl.data.dates[k])}</span>}>
        <Chart title="Par curve through time" height={260} x="value" xName="Maturity, years" yMin={0} fmt={(v) => rate(v)} xFmt={(v) => `${Number(Number(v).toFixed(2))}`} xMin={0} xMax={30} series={[{ name: tl.data.dates[k], points: true, data: tl.data.tenors.map((t, j) => [T[t], tl.data!.y[k][j]] as [number, number | null]).filter((x) => x[1] !== null) }, { name: `Latest (${tl.data.dates[last]})`, color: 1, dash: true, data: tl.data.tenors.map((t, j) => [T[t], tl.data!.y[last][j]] as [number, number | null]).filter((x) => x[1] !== null) }]} />
        <div className="mt-2 flex items-center gap-3"><Btn small onClick={() => { if (!play && k >= last) setI(0); setPlay(!play); }}>{play ? "Pause" : "Play"}</Btn><input type="range" aria-label="Month" min={0} max={last} value={k} onChange={(e) => { setPlay(false); setI(+e.target.value); }} className="w-full" /><Btn small onClick={() => { setDate(tl.data!.dates[k]); scrollTo({ top: 0, behavior: "smooth" }); }}>Analyze this date</Btn></div>
      </Panel>}
      {adv && fit.data && <Panel title="Smoothed models compared with the exact curve" sub="Nelson-Siegel and Svensson describe the curve with a few parameters. They do not reprice every input, and the misses are shown.">
        <div className="grid gap-4 lg:grid-cols-2">
          <Chart title="Zero curve: exact and smoothed" height={260} x="value" xName="Maturity, years" yMin="auto" fmt={(v) => rate(v, 3)} xFmt={(v) => `${Number(Number(v).toFixed(2))}`} series={[{ name: "Bootstrap (exact)", data: fit.data.t.map((t, j) => [t, fit.data!.exact_zero[j]]) }, { name: "Nelson-Siegel", dash: true, data: fit.data.t.map((t, j) => [t, fit.data!.ns.zero[j]]) }, { name: "Svensson", dash: true, data: fit.data.t.map((t, j) => [t, fit.data!.nss.zero[j]]) }]} />
          <Chart title="Par yield fit error" height={260} cats={fit.data.ns.residuals.map((r) => (r.t < 1 ? `${+(r.t * 12).toFixed(1)}M` : `${r.t}Y`))} fmt={(v) => bp(v, 1)} series={[{ name: "Nelson-Siegel", type: "bar", color: 1, data: fit.data.ns.residuals.map((r) => r.bp) }, { name: "Svensson", type: "bar", color: 2, data: fit.data.nss.residuals.map((r) => r.bp) }]} />
        </div>
        <p className="mt-2 text-[13px]">Typical miss on {day(fit.data.date)}: {num(fit.data.ns.rmse_bp, 1)} bp for Nelson-Siegel and {num(fit.data.nss.rmse_bp, 1)} bp for Svensson (RMSE).</p>
        <div className="mt-3"><Table head={["Model", "β₀", "β₁", "β₂", "β₃", "τ₁", "τ₂", "RMSE", "Largest", "AICc"]} rows={(["ns", "nss"] as const).map((x) => { const f = fit.data![x]; return [x === "ns" ? "Nelson-Siegel" : "Svensson", ...[0, 1, 2, 3].map((j) => (f.beta[j] === undefined ? "–" : rate(f.beta[j] * 100, 3))), num(f.tau[0]), num(f.tau[1]), bp(f.rmse_bp, 2), bp(f.max_abs_bp, 2), num(f.aicc, 1)]; })} /></div>
      </Panel>}
      <How title="How are these curves built?">
        <p>1. Published par yields are joined with a shape-preserving cubic. 2. Maturities up to six months are treated as single payments. 3. Longer maturities are treated as semiannual par bonds and solved one after another:</p>
        <Tex block>{"DF_n=\\frac{1-\\frac{c_n}{2}\\sum_{k<n}DF_k}{1+\\frac{c_n}{2}}\\qquad z(t)=m\\left(DF(t)^{-1/(mt)}-1\\right)\\qquad f(t)=-\\frac{d\\ln DF(t)}{dt}"}</Tex>
        <p>Treasury constant-maturity yields describe hypothetical par securities. They are not prices at which you could trade.</p>
      </How>
    </Page>
  );
}
