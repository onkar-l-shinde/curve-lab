"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Chart from "@/components/Chart";
import { DemoPicker } from "@/components/Pf";
import { Btn, Finding, Info, Num, Panel, Stat, Stats, Status, Table, useAdv, ViewBar } from "@/components/ui";
import { useApi } from "@/lib/api";
import { range, when, type FedRes } from "./Fed";
import { bp, day, num, pct, rate, tone, usd } from "@/lib/format";
import { useApp } from "@/lib/store";
import type { CurveRes, Demo, PortfolioRes, ReverseRes } from "@/lib/types";

export default function Overview() {
  const router = useRouter(), adv = useAdv();
  const { holdings, name, setHoldings, target, setTarget, horizon, setHorizon } = useApp();
  const curve = useApi<CurveRes>("curve"), demos = useApi<Demo[]>("demos");
  const pf = useApi<PortfolioRes>("portfolio", holdings.length ? { holdings } : null);
  const [asked, ask] = useState<object | null>(null), fed = useApi<FedRes>("fed").data;
  const rev = useApi<ReverseRes>("reverse", asked);
  const c = curve.data;
  const go = () => {
    let h = holdings;
    if (!h.length) { const d = demos.data?.find((x) => x.key === "long"); if (!d) return; h = d.holdings; setHoldings(h, d.name, d.key); }
    ask({ holdings: h, target_loss: target, horizon });
  };
  const r = asked ? rev.data : undefined, par = r?.scenarios[0], md = r?.scenarios.find((s) => s.key === "min_distance");
  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-5 lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-xl font-semibold tracking-tight">What would it take to lose money on your bonds?</h1><p className="text-mute">Price Treasuries, measure rate risk, and work backwards from a loss to the market move that causes it.</p></div>
        <div className="flex flex-wrap gap-2"><Btn onClick={() => router.push("/bond/")}>Analyze a Bond</Btn><Btn onClick={() => router.push("/portfolio/")}>Analyze My Portfolio</Btn><Btn kind="primary" onClick={() => document.getElementById("breaking")?.scrollIntoView({ behavior: "smooth", block: "center" })}>Find My Breaking Point</Btn></div>
      </div>
      <ViewBar adds="last month's curve, a table of par, zero and forward rates, and duration, convexity and value at risk for your portfolio" />
      {!c && <Status loading={curve.loading} error={curve.error} retry={curve.retry} what="Loading the Treasury curve" />}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Panel title="US Treasury par yield curve" sub={c ? `Observed end-of-day yields, ${day(c.date)}` : "Loading"} right={<Link href="/curves/" className="text-xs text-accent underline">Explore curves</Link>}>
          {c && <Chart title="Treasury par yield curve" height={270} x="value" xName="Maturity, years" yMin="auto" fmt={(v) => rate(v)} xFmt={(v) => `${Number(Number(v).toFixed(2))}`} series={[{ name: "Par yield (observed)", data: c.rows.map((x) => [x.t, x.par]), points: true }, ...(adv ? [{ name: "One month earlier", dash: true, data: c.rows.filter((x) => x.chg_month !== null).map((x) => [x.t, +(x.par - x.chg_month! / 100).toFixed(4)] as [number, number]) }] : [])]} />}
        </Panel>
        <Panel title={<span id="breaking">Find my breaking point</span>} sub="Enter a loss. Get the rate move that would cause it.">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3"><Num label="Loss to test" unit="$" value={target} min={1} onChange={(v) => v && setTarget(v)} /><Num label="Over trading days" value={horizon} min={1} max={250} onChange={(v) => v && setHorizon(Math.round(v))} /></div>
            <DemoPicker compact />
            <Btn kind="primary" className="w-full" onClick={go} disabled={!holdings.length && !demos.data}>Calculate My Breaking Point</Btn>
            {asked && !r && <Status loading={rev.loading} error={rev.error} what="Searching curve moves" />}
            {asked && r && rev.error && <Status loading={false} error={rev.error} />}
            {r && !rev.error && par && (
              <div className={`space-y-2 border-t border-line pt-3 ${rev.loading ? "opacity-50" : ""}`}>
                {par.feasible ? <Finding>{name} is worth {usd(r.value)}. Yields rising <b>{num(par.size_bp, 0)} basis points</b> at every maturity would cost {usd(par.loss)} ({pct(par.loss_pct, 1)}).</Finding> : <Finding>No parallel move within {r.limits.max_move_bp} bp loses that much. The most it loses is {usd(par.max_loss_in_limits)}.</Finding>}
                <p className="text-[13px] text-mute">{r.historical.n_breaches ? `Past ${r.horizon}-day yield changes would have caused that loss in ${r.historical.n_breaches.toLocaleString("en-US")} of ${r.historical.n_windows.toLocaleString("en-US")} windows since ${r.historical.first.slice(0, 4)}.` : `None of the ${r.historical.n_windows.toLocaleString("en-US")} ${r.horizon}-day windows since ${r.historical.first.slice(0, 4)} would have caused it. The worst was ${usd(r.historical.worst.loss)}.`}{md?.feasible && ` The least unusual move that does it: ${bp(md.shock_bp![3])} at 2 years, ${bp(md.shock_bp![9])} at 30 years.`}</p>
                <Link href="/reverse/" className="text-[13px] text-accent underline">See every scenario and the historical matches</Link>
              </div>
            )}
          </div>
        </Panel>
      </div>
      {c && <Stats>
        {["3M", "2Y", "5Y", "10Y", "30Y"].map((t) => { const x = c.rows.find((q) => q.tenor === t); return <Stat key={t} label={`${t} yield`} value={rate(x?.par)} sub={<span>{bp(x?.chg_day)} on the day</span>} />; })}
        <Stat label="10Y minus 2Y" value={bp(c.spreads.s2s10)} cls={tone(c.spreads.s2s10)} sub={(c.spreads.s2s10 ?? 0) < 0 ? "Inverted" : "Upward sloping"} />
        <Stat label="10Y minus 3M" value={bp(c.spreads.s3m10)} cls={tone(c.spreads.s3m10)} sub={(c.spreads.s3m10 ?? 0) < 0 ? "Inverted" : "Upward sloping"} />
      </Stats>}
      {fed && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded border border-line bg-surface px-4 py-2.5 text-[13px]"><span>Federal Reserve target rate: <b>{range(fed.current)}</b>, {(fed.current.change_bp ?? 0) > 0 ? "raised" : "lowered"} {day(fed.current.date)}.{fed.next && <> Next decision: <b>{day(fed.next.end)}</b> ({when(fed.next.days)}).</>}</span><Link href="/fed/" className="text-accent underline">Fed Policy</Link></p>}
      {adv && c && <Panel flush title="Rates by maturity" sub="Par yields are observed. Zero and forward rates are calculated from them."><Table head={["Maturity", "Par yield", "Zero rate", "Forward", "1 day", "1 week", "1 month"]} rows={c.rows.map((x) => [x.tenor, rate(x.par), rate(x.zero, 3), rate(x.forward, 3), bp(x.chg_day), bp(x.chg_week), bp(x.chg_month)])} /></Panel>}
      <Panel title={holdings.length ? `Working portfolio: ${name}` : "Start with a demonstration portfolio"} sub={holdings.length ? "Kept while you move between tools" : "Hypothetical Treasuries with coupons set near today's yields. Every result is calculated live."} right={holdings.length ? <Link href="/portfolio/" className="text-xs text-accent underline">Open in Portfolio Lab</Link> : undefined} flush={!!holdings.length}>
        {!holdings.length ? <DemoPicker /> : pf.data ? <Stats><Stat label="Market value" value={usd(pf.data.value)} />{adv ? <><Stat label="DV01" term="dv01" value={usd(pf.data.dv01, 2)} sub="per basis point" /><Stat label="Effective duration" term="effective" value={`${num(pf.data.eff_duration)} yrs`} /><Stat label="Convexity" term="convexity" value={num(pf.data.convexity, 1)} /><Stat label="20-day 99% VaR" term="var" value={usd(pf.data.var["20"].var99)} /></> : <Stat label="Average time to maturity" value={`${num(pf.data.wam, 1)} yrs`} />}<Stat label="Coupons, next 12 months" value={usd(pf.data.coupon_12m)} /><Stat label="If rates rise 1 point" value={usd(pf.data.sensitivity.pnl[pf.data.sensitivity.bp.indexOf(100)])} cls="text-neg" /></Stats> : <div className="p-4"><Status loading={pf.loading} error={pf.error} /></div>}
      </Panel>
      <p className="flex items-center gap-1 text-xs text-mute">Changes are shown in basis points <Info term="bp" /></p>
    </div>
  );
}
