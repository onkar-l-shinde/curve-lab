"use client";
import { useEffect, useState } from "react";
import Chart from "@/components/Chart";
import { DemoPicker, NeedPortfolio } from "@/components/Pf";
import { Badge, Btn, Check, DateIn, Finding, How, Info, Note, Num, Page, Panel, Seg, Select, Stat, Stats, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { download, toCsv } from "@/lib/csv";
import { bp, day, num, pct, pctS, rate, tone, usd, usdS } from "@/lib/format";
import { useApp } from "@/lib/store";
import type { Attr, Meta } from "@/lib/types";

type Tab = "replay" | "invest" | "early";
export default function History() {
  const meta = useApi<Meta>("meta");
  const [tab, setTab] = useState<Tab>("replay"), [init, setInit] = useState<{ start: string; end: string } | null>(null);
  useEffect(() => { const q = new URLSearchParams(location.search), s = q.get("start"), e = q.get("end"); setInit(s && e ? { start: s, end: e } : { start: "2022-03-16", end: "2022-10-24" }); }, []);
  return (
    <Page title="Historical Simulator" adds={{ replay: "the loss at each maturity", invest: "trading costs, cash and contribution settings, volatility, drawdowns and monthly returns", early: "the 1-in-20 case, break-even rate rises and cash shortfalls" }[tab]} intro="Replay real curve moves on today's portfolio, invest through history, or test the cost of selling early.">
      <Seg label="Tool" value={tab} onChange={setTab} options={[["replay", "Replay a crisis on my portfolio"], ["invest", "Invest through history"], ["early", "Sell before maturity"]]} />
      {!meta.data || !init ? <Status loading={meta.loading} error={meta.error} what="Loading" /> : tab === "replay" ? <Replay meta={meta.data} init={init} /> : tab === "invest" ? <Invest meta={meta.data} /> : <Early />}
    </Page>
  );
}

interface Rep { start: string; end: string; dates: string[]; pnl: number[]; shocks: number[][]; tenors: string[]; final_pnl: number; final_pct: number; worst_pnl: number; worst_date: string; value: number; notes: string[]; by_security: Attr[]; by_tenor: { tenor: string; pnl: number }[] }
function Replay({ meta, init }: { meta: Meta; init: { start: string; end: string } }) {
  const { holdings, name } = useApp(), adv = useAdv();
  const [d, set] = useState(init), [i, setI] = useState<number | null>(null), [play, setPlay] = useState(false);
  const { data: r, error, loading } = useApi<Rep>("replay", holdings.length ? { holdings, ...d } : null, 200);
  const n = (r?.dates.length ?? 1) - 1, k = Math.min(i ?? n, n);
  useEffect(() => { setI(null); setPlay(false); }, [r]);
  useEffect(() => { if (!play) return; const id = setInterval(() => setI((x) => { const y = (x ?? 0) + 1; if (y >= n) { setPlay(false); return n; } return y; }), Math.max(40, 6000 / (n + 1))); return () => clearInterval(id); }, [play, n]);
  if (!holdings.length) return <NeedPortfolio why="The replay applies past curve moves to your holdings." />;
  return <>
    <Panel>
      <div className="mb-3 flex flex-wrap gap-1.5">{meta.events.map((e) => <Btn small key={e.key} aria-pressed={d.start === e.start && d.end === e.end} className={d.start === e.start && d.end === e.end ? "!border-accent !bg-tint font-semibold text-accent" : ""} onClick={() => set({ start: e.start, end: e.end })}>{e.name}</Btn>)}</div>
      <div className="grid items-end gap-3 sm:grid-cols-3"><DateIn label="From" value={d.start} min={meta.first} max={d.end} onChange={(start) => set({ ...d, start })} /><DateIn label="To" value={d.end} min={d.start} max={meta.last} onChange={(end) => set({ ...d, end })} /><div className="pb-1"><DemoPicker compact /></div></div>
    </Panel>
    {error ? <Status loading={false} error={error} /> : !r && <Status loading={loading} what="Replaying" />}
    {r && !error && <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
      <Finding>If Treasury yields repeated their moves from {day(r.start)} to {day(r.end)}, {name || "this portfolio"} would {r.final_pnl < 0 ? "lose" : "gain"} <b className={tone(r.final_pnl)}>{usd(Math.abs(r.final_pnl))}</b> ({pctS(r.final_pct, 1)}).{r.worst_pnl < Math.min(r.final_pnl, 0) - 1 && ` At the worst point, matching ${day(r.worst_date)}, it would be down ${usd(-r.worst_pnl)}.`}</Finding>
      {r.notes.map((t) => <Note key={t}>{t}</Note>)}
      <Panel title="Gain or loss as the episode unfolds" sub="Actual cumulative yield changes applied to today's holdings" right={<span className="font-mono text-sm">{day(r.dates[k])}: <b className={tone(r.pnl[k])}>{usdS(r.pnl[k])}</b></span>}>
        <Chart title="Replay gain or loss" x="time" fmt={(v) => usdS(v)} zoom series={[{ name: "Gain or loss", data: r.dates.map((t, j) => [t, j <= k ? r.pnl[j] : null]) }]} />
        <div className="mt-2 flex items-center gap-3"><Btn small onClick={() => { if (!play && k >= n) setI(0); setPlay(!play); }}>{play ? "Pause" : "Play"}</Btn><input type="range" aria-label="Day in the replay" className="w-full" min={0} max={n} value={k} onChange={(e) => { setPlay(false); setI(+e.target.value); }} /></div>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Yield change so far, ${day(r.dates[k])}`}><Chart title="Cumulative yield change" cats={r.tenors} fmt={(v) => bp(v)} series={[{ name: "Change since start", type: "bar", data: r.shocks[k] }]} /></Panel>
        <Panel title="Final result by bond"><Chart title="Replay result by security" cats={r.by_security.map((x) => x.id)} fmt={(v) => usd(v)} series={[{ name: "Gain or loss", type: "bar", negColor: true, data: r.by_security.map((x) => x.pnl) }]} /></Panel>
        {adv && <Panel title="Final result by maturity" sub="Applying the moves one maturity at a time, shortest first"><Chart title="Replay result by maturity" cats={r.by_tenor.map((x) => x.tenor)} fmt={(v) => usd(v)} series={[{ name: "Gain or loss", type: "bar", negColor: true, data: r.by_tenor.map((x) => x.pnl) }]} /></Panel>}
        {adv && <Panel flush title="Moves at every maturity"><Table head={["Maturity", "Yield change", "Gain or loss"]} rows={r.tenors.map((t, j) => [t, bp(r.shocks.at(-1)![j]), usdS(r.by_tenor[j]?.pnl)])} /></Panel>}
      </div>
      <How><p>For each day, the change in every published yield since {day(r.start)} is added to today&apos;s curve, and every bond is repriced. The holdings, their ages and today&apos;s starting yields do not change, so this is a shock test, not what you would have earned. Coupon income is not included.</p></How>
    </div>}
  </>;
}

interface Sim {
  start: string; end: string; initial: number; ending: number; external_flows: number; total_return: number; annualized_return: number | null; annualized_vol: number | null; max_drawdown: number; drawdown_from: string; drawdown_to: string; recovery_date: string | null;
  best_month: [string, number]; worst_month: [string, number]; coupons_received: number; principal_received: number; attribution: Record<string, number>; gain: number; residual: number; depleted: string | null;
  series: { dates: string[]; wealth: number[]; twr: number[]; drawdown: number[] }; monthly: { month: string[]; ret: number[] };
}
const ATTR: Record<string, string> = { coupon: "Coupon income earned", rolldown: "Passage of time (roll-down, pull to par)", rates: "Yield changes", cash_interest: "Interest on idle cash", costs: "Trading costs" };
function Invest({ meta }: { meta: Meta }) {
  const adv = useAdv();
  const [f, set] = useState({ amount: 100000, start: "2010-01-04", end: meta.last, strategy: "ladder", rebalance: 6, cost_bp: 2, cash_pct: 0, contribution: 0, withdrawal: 0, reinvest: true });
  const [vs, setVs] = useState("bills"), [w, setW] = useState("2:50, 10:50");
  const weights = Object.fromEntries(w.split(",").map((x) => x.split(":").map((y) => Number(y.trim()))).filter((x) => x.length === 2 && x.every(Number.isFinite)));
  const body = (strategy: string) => ({ ...f, strategy, weights: strategy === "custom" ? weights : null });
  const a = useApi<Sim>("simulate", body(f.strategy), 400), b = useApi<Sim>("simulate", vs ? body(vs) : null, 400);
  const up = (p: Partial<typeof f>) => set({ ...f, ...p });
  const r = a.data, q = vs ? b.data : undefined, label = (s: string) => meta.strategies[s] ?? "Custom allocation";
  return <>
    <Panel title="Set up the investment" sub="Bonds are hypothetical Treasuries bought at par using that day's published yields. They are not actual securities or an index.">
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select label="Strategy" value={f.strategy} onChange={(strategy) => up({ strategy })} options={[...Object.entries(meta.strategies), ["custom", "Custom allocation"]]} /><Select label="Compare with" value={vs} onChange={setVs} options={[["", "Nothing"], ...Object.entries(meta.strategies)]} />
        <DateIn label="Start" value={f.start} min={meta.first} max={f.end} onChange={(start) => up({ start })} /><DateIn label="End" value={f.end} min={f.start} max={meta.last} onChange={(end) => up({ end })} />
        <Num label="Initial investment" unit="$" value={f.amount} min={1} onChange={(v) => v && up({ amount: v })} /><Select label="Reset to target" value={f.rebalance} onChange={(rebalance) => up({ rebalance })} options={[[1, "Every month"], [3, "Every 3 months"], [6, "Every 6 months"], [12, "Every year"], [0, "Never: hold to maturity, then rebuy"]]} />
        <Num label="Monthly withdrawal" unit="$" value={f.withdrawal} min={0} onChange={(v) => v !== null && up({ withdrawal: v })} />{adv && <Num label="Monthly contribution" unit="$" value={f.contribution} min={0} onChange={(v) => v !== null && up({ contribution: v })} />}
        {adv && <><Num label="Trading cost" unit="bp" value={f.cost_bp} min={0} max={200} onChange={(v) => v !== null && up({ cost_bp: v })} hint="Of the amount traded" /><Num label="Kept in cash" unit="%" value={f.cash_pct} min={0} max={95} onChange={(v) => v !== null && up({ cash_pct: v })} />
        <div className="pt-6"><Check label="Idle cash earns the 3-month yield" checked={f.reinvest} onChange={(reinvest) => up({ reinvest })} /></div></>}
        {f.strategy === "custom" && <div><label className="mb-1 block text-xs font-medium text-mute" htmlFor="cw">Years:weight pairs</label><input id="cw" value={w} onChange={(e) => setW(e.target.value)} className="w-full rounded border border-line2 bg-surface px-2.5 py-1.5 font-mono text-[13px]" /></div>}
      </div>
      {!adv && <p className="mt-3 text-xs text-mute">Also assumes a trading cost of {f.cost_bp} bp, {f.cash_pct}% kept in cash{f.contribution ? `, ${usd(f.contribution)} added each month` : ""} and idle cash earning {f.reinvest ? "the 3-month yield" : "nothing"}. Advanced lets you change this.</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">{meta.events.map((e) => <Btn small key={e.key} onClick={() => up({ start: e.start, end: e.end })}>{e.name}</Btn>)}</div>
    </Panel>
    {a.error ? <Status loading={false} error={a.error} /> : !r && <Status loading={a.loading} what="Simulating day by day" />}{b.error && <Note kind="warn">Comparison not available: {b.error}</Note>}
    {r && !a.error && <div className={`space-y-4 ${a.loading ? "opacity-60" : ""}`}>
      <Finding>{usd(r.initial)} in {label(f.strategy)} on {day(r.start)} would have become <b>{usd(r.ending)}</b> by {day(r.end)}{r.external_flows !== 0 && `, after net ${r.external_flows < 0 ? "withdrawals" : "contributions"} of ${usd(Math.abs(r.external_flows))}`}. {r.annualized_return !== null ? <>That is {pct(r.annualized_return)} a year.</> : <>The period is under a year, so the return of {pct(r.total_return)} is not annualized.</>}</Finding>
      {r.depleted && <Note kind="warn">Withdrawals used up the portfolio on {day(r.depleted)}.</Note>}
      <Stats><Stat label="Total return" value={pctS(r.total_return)} sub={q && !b.error ? `Comparison ${pctS(q.total_return)}` : "Before the effect of flows"} />{adv && <Stat label="Annualized volatility" value={pct(r.annualized_vol)} sub={q && !b.error ? `Comparison ${pct(q.annualized_vol)}` : undefined} />}<Stat label="Maximum drawdown" term="drawdown" value={pct(r.max_drawdown)} sub={r.recovery_date ? `Recovered ${day(r.recovery_date)}` : r.max_drawdown < 0 ? "Not recovered by the end" : undefined} />{adv && <Stat label="Best month" value={pctS(r.best_month[1])} sub={r.best_month[0]} />}<Stat label="Worst month" value={pctS(r.worst_month[1])} sub={r.worst_month[0]} /><Stat label="Coupon interest earned" value={usd(r.attribution.coupon)} sub={`${usd(r.coupons_received)} paid as coupons, the rest as accrued interest when bonds were sold`} /></Stats>
      <Panel title="Wealth over time" right={<Btn small onClick={() => download("curvelab-simulation.csv", toCsv([["date", "wealth", "growth_of_1", "drawdown"], ...r.series.dates.map((d, i) => [d, r.series.wealth[i], r.series.twr[i], r.series.drawdown[i]])]))}>Download CSV</Btn>}><Chart title="Simulated wealth" height={300} x="time" yMin="auto" zoom fmt={(v) => usd(v)} series={[{ name: label(f.strategy), data: r.series.dates.map((d, i) => [d, r.series.wealth[i]]) }, ...(q && !b.error ? [{ name: label(vs), dash: true, data: q.series.dates.map((d, i) => [d, q.series.wealth[i]] as [string, number]) }] : [])]} /></Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        {adv && <Panel title="Fall from the previous peak"><Chart title="Drawdown" x="time" fmt={(v) => pct(v, 1)} series={[{ name: "Drawdown", color: 1, data: r.series.dates.map((d, i) => [d, r.series.drawdown[i]]) }]} /></Panel>}
        {adv && <Panel title="Monthly returns"><Chart title="Monthly returns" cats={r.monthly.month} fmt={(v) => pct(v, 1)} series={[{ name: "Return", type: "bar", negColor: true, data: r.monthly.ret }]} /></Panel>}
        <Panel title="Where the gain came from" sub={`Total ${usdS(r.gain)}`}><Table head={["Source", "Amount", "Share"]} rows={[...Object.entries(r.attribution).map(([k, v]) => [ATTR[k], usdS(v), pct(v / r.gain, 1)]), ["Unexplained residual", usdS(r.residual, 2), ""]]} foot={["Total gain", usdS(r.gain), ""]} /></Panel>
      </div>
      <How><p>Each day&apos;s change is split in a fixed order: first coupon interest earned; then the effect of one day passing with the curve unchanged; then the effect of the new curve. Coupon income is therefore counted once.</p><Tex block>{"\\Delta V=\\underbrace{\\Delta AI+C}_{\\text{coupon}}+\\underbrace{V(t_1,Y_0)-V(t_0,Y_0)-\\Delta AI}_{\\text{time}}+\\underbrace{V(t_1,Y_1)-V(t_1,Y_0)}_{\\text{yields}}"}</Tex><p>Trades use only yields published on or before the trade date. Taxes and bid-ask spreads beyond the cost you set are not included. In the bill strategy, &quot;passage of time&quot; is the discount earned.</p></How>
    </div>}
  </>;
}

interface EW { strategies: { maturity: number; label: string; yield: number; held_to_maturity: number; income_to_exit: number; exit_value_unchanged: number; principal_loss_p05: number; breakeven_bp: number | null; loss_frequency: number; exceeds_limit_frequency: number; median: number; p05: number; worst: number; worst_start: string; worst_end: string; shortfall_p05: number; shortfall_worst: number; cash_buffer: number; matured: boolean }[]; n_windows: number; n_independent: number; excluded: number; first: string; last: string }
function Early() {
  const adv = useAdv();
  const [f, set] = useState({ amount: 100000, plan_years: 10, exit_years: 2, need: 50000, max_loss_pct: 3, cash: 0 });
  const up = (p: Partial<typeof f>) => set({ ...f, ...p });
  const { data: r, error, loading } = useApi<EW>("early-withdrawal", f, 350);
  const s = r?.strategies, long = s?.at(-1), safe = s?.find((x) => x.label === "Matched to withdrawal date") ?? s?.find((x) => x.matured);
  return <>
    <Panel title="Your plan" sub="What if you need the money before the bond matures?"><div className="grid items-start gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <Num label="Amount to invest" unit="$" value={f.amount} min={1} onChange={(v) => v && up({ amount: v })} /><Num label="Planned period" unit="yrs" value={f.plan_years} min={0.5} max={30} onChange={(v) => v && up({ plan_years: v })} /><Num label="Might sell after" unit="yrs" value={f.exit_years} min={0.1} max={10} onChange={(v) => v && up({ exit_years: v })} />
      <Num label="Cash needed then" unit="$" value={f.need} min={0} onChange={(v) => v !== null && up({ need: v })} /><Num label="Largest acceptable loss" unit="%" value={f.max_loss_pct} min={0} max={100} onChange={(v) => v !== null && up({ max_loss_pct: v })} /><Num label="Other cash reserves" unit="$" value={f.cash} min={0} onChange={(v) => v !== null && up({ cash: v })} /></div></Panel>
    {error ? <Status loading={false} error={error} /> : !r && <Status loading={loading} />}
    {r && s && long && !error && <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
      <Finding>A {long.maturity}-year Treasury repays its face value at maturity, but sold after {f.exit_years} {f.exit_years === 1 ? "year" : "years"} it would have returned less than you invested in <b>{pct(long.loss_frequency, 0)}</b> of historical rate paths.{safe && <> One that matures by then ({safe.maturity < 1 ? "6 months" : `${safe.maturity}-year`}) avoids that price risk.</>}</Finding>
      <Panel flush title="Compare maturities" sub={`Proceeds include coupons received. Based on ${r.n_windows.toLocaleString("en-US")} past ${f.exit_years}-year curve changes (about ${r.n_independent} independent), ${r.first.slice(0, 4)} to ${r.last.slice(0, 4)}`} right={<Btn small onClick={() => download("curvelab-early-withdrawal.csv", toCsv([Object.keys(s[0]), ...s.map((x) => Object.values(x))]))}>Download CSV</Btn>}>
        <Table head={["Bond", "Yield", "If held to maturity", "If sold, rates unchanged", ...(adv ? ["Bad case (5%)"] : []), "Worst case", "Lost money", `Lost over ${num(f.max_loss_pct, 0)}%`, ...(adv ? ["Break-even rate rise", "Shortfall, 5% case"] : []), "Shortfall, worst case"]} rows={s.map((x) => [<span key="m">{x.maturity < 1 ? "6-month" : `${x.maturity}-year`} <Badge>{x.matured ? "Matures in time" : "Sold early"}</Badge></span>, rate(x.yield * 100), usd(x.held_to_maturity), usd(x.exit_value_unchanged), ...(adv ? [usd(x.p05)] : []), usd(x.worst), pct(x.loss_frequency, 1), pct(x.exceeds_limit_frequency, 1), ...(adv ? [x.breakeven_bp === null ? "–" : bp(x.breakeven_bp), x.shortfall_p05 ? usd(x.shortfall_p05) : "None"] : []), x.shortfall_worst ? usd(x.shortfall_worst) : "None"])} /></Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Range of proceeds if you sell early"><Chart title="Early sale proceeds" cats={s.map((x) => (x.maturity < 1 ? "6M" : `${x.maturity}Y`))} yMin="auto" fmt={(v) => usd(v)} series={[{ name: "Worst", color: 1, points: true, data: s.map((x) => x.worst) }, ...(adv ? [{ name: "Bad case (5%)", color: 3, points: true, data: s.map((x) => x.p05) }] : []), { name: "Typical (median)", color: 0, points: true, data: s.map((x) => x.median) }]} lines={[{ at: f.amount, label: "Amount invested" }]} /></Panel>
        <Panel title="Why can a safe bond lose money?"><div className="space-y-2 text-[13.5px]"><p><b>Principal at maturity</b> is a promise: hold a Treasury to the end and the face value is repaid.</p><p><b>Market value before maturity</b> is what a buyer will pay today. If new bonds offer more, yours sells for less.</p><p><b>An unrealized loss</b> exists only on paper until you sell. Selling makes it a <b>realized</b> one. Coupons you have already received reduce the damage.{adv && " The break-even column shows how far rates can rise before you end up behind."}</p></div></Panel>
      </div>
      <How><p>Buy a new Treasury at today&apos;s yield. At the sale date, price the remaining payments on today&apos;s curve plus each past curve change over the same length of time. Add coupons received, held as cash without interest. Bonds that mature early are also held as cash.</p>{r.excluded > 0 && <p>{r.excluded.toLocaleString("en-US")} windows are excluded because the 30-year yield was not published.</p>}</How>
    </div>}
  </>;
}
