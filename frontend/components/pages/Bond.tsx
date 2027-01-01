"use client";
import { useState } from "react";
import Chart from "@/components/Chart";
import { Adv, Answer, Btn, DateIn, Finding, How, Info, Note, Num, Page, Panel, Results, Section, Seg, Select, Stat, Stats, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { SEMI } from "@/lib/exports";
import { bp, day, num, pct, pctS, rate, tone, usd, usdS } from "@/lib/format";
import { freeId, FULL } from "@/lib/lots";
import { useApp } from "@/lib/store";
import type { Meta } from "@/lib/types";

interface Res {
  dirty: number; clean: number; accrued: number; ytm: number; price_pct: number; current_yield: number; premium: number; total_coupons: number; principal: number; macaulay: number; modified: number; convexity: number; dv01: number;
  prev_coupon: string; next_coupon: string; years: number; final_period_simple: boolean; note: string | null; curve_date: string | null; gain: { cost_clean: number; unrealized: number } | null; zspread?: number; eff_duration?: number; eff_convexity?: number;
  krdv01?: { tenor: string; v: number }[]; curve_value?: number; grid: { bp: number[]; price: number[]; duration_only: number[]; with_convexity: number[] };
  flows: { date: string; t: number; coupon: number; principal: number; zero: number | null; df_curve: number | null; df: number; pv: number }[];
}
const STEPS = [-300, -200, -100, -50, -25, 25, 50, 100, 200, 300];
const plus = (iso: string, y: number) => `${+iso.slice(0, 4) + y}${iso.slice(4) === "-02-29" ? "-02-28" : iso.slice(4)}`;

export default function Bond() {
  const meta = useApi<Meta>("meta").data;
  return meta ? <Tool today={meta.last} /> : <Page title="Bond Pricer" intro="Loading market data"><Status loading what="Loading" /></Page>;
}
function Tool({ today }: { today: string }) {
  const { holdings, setHoldings, name } = useApp(), adv = useAdv();
  const [f, set] = useState({ face: 10000, coupon: 4, maturity: plus(today, 10), settle: today, issue: "", freq: 2, daycount: "ACT/ACT", compounding: 2, mode: "yield", ytm: 4, clean: 100, zspread: 0, purchase_price: null as number | null });
  const [shock, setShock] = useState(100), [added, setAdded] = useState(false), [full, setFull] = useState(false);
  const up = (p: Partial<typeof f>) => { set({ ...f, ...p }); setAdded(false); setFull(false); };
  const { data: r, error, loading, retry } = useApi<Res>("bond", { ...f, issue: f.issue || null }, 250);
  const g = r?.grid, at = g ? g.bp.indexOf(shock) : -1, P = r && at >= 0 ? g!.price[at] : null, dP = P !== null && r ? P - r.dirty : null;
  const keep = g ? g.bp.map((b, i) => [b, i]).filter(([b]) => b >= -400 && b <= 400 && b % 10 === 0) : [];
  const D = shock / 1e4, i100 = g ? g.bp.indexOf(100) : -1, up100 = r && i100 >= 0 ? g!.price[i100] - r.dirty : null;
  const add = () => {
    const zero = !f.coupon || !f.freq; // as priced: a zero-coupon frequency ignores the coupon
    const ok = setHoldings([...holdings, { id: freeId(holdings, (n) => `BOND-${n}`), description: `${zero ? 0 : f.coupon}% due ${f.maturity}`, face: f.face, coupon: zero ? 0 : f.coupon, maturity: f.maturity, issue: f.issue || null, freq: zero ? 0 : f.freq, purchase_price: f.purchase_price, market_price: f.mode === "price" ? f.clean : null, zspread: f.mode === "curve" ? f.zspread : f.mode === "yield" ? r!.zspread ?? 0 : 0 }], holdings.length ? undefined : "My portfolio");
    setAdded(ok); setFull(!ok);
  };
  const about = { portfolio: `Single bond: ${usd(f.face)} face; ${f.coupon}% coupon; due ${f.maturity}; settlement ${f.settle}`, compounding: f.compounding === 2 ? SEMI : `Yield compounded ${f.compounding || "continuously"}${f.compounding ? " times a year" : ""}`, valuation: `Priced from ${{ yield: `a yield of ${f.ytm}%`, price: `a clean price of ${f.clean} per 100`, curve: `the Treasury curve plus ${f.zspread} bp` }[f.mode]}; ${f.daycount} day count` };
  return (
    <Page title="Bond Pricer" adds="duration, convexity and DV01, a test of the duration shortcut, key-rate risk, the spread over Treasuries and full discounting" about={about} ask="What is this bond worth, and what happens to it if rates change?" actions={<><Btn onClick={() => up({ face: 10000, coupon: 4, settle: "2026-05-15", maturity: "2036-05-15", freq: 2, daycount: "ACT/ACT", compounding: 2, mode: "yield", ytm: 4, issue: "", purchase_price: null })}>Load textbook example</Btn>
      <Btn disabled={!r || loading || !!error || added} onClick={add}>{added ? `Added to ${name || "portfolio"}` : "Add to portfolio"}</Btn></>}>
      {full && <Note kind="warn">{FULL}</Note>}
      <div className="grid items-start gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        <Panel title="Bond details">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3"><Num label="Face value" unit="$" value={f.face} min={0.01} onChange={(v) => v && up({ face: v })} /><Num label="Annual coupon" unit="%" value={f.coupon} min={0} max={25} onChange={(v) => v !== null && up({ coupon: v })} />
              <DateIn label="Settlement" value={f.settle} onChange={(settle) => up({ settle })} /><DateIn label="Maturity" value={f.maturity} onChange={(maturity) => up({ maturity })} /></div>
            <div><div className="mb-1 text-xs font-medium text-mute">Price it from</div><Seg label="Pricing mode" value={f.mode} onChange={(mode) => up({ mode, ...(r && mode === "price" ? { clean: +r.price_pct.toFixed(4) } : r && mode === "yield" ? { ytm: +r.ytm.toFixed(4) } : {}) })} options={[["yield", "A yield"], ["price", "A market price"], ["curve", "The Treasury curve"]]} /></div>
            {f.mode === "yield" && <Num label="Yield to maturity" term="ytm" unit="%" value={f.ytm} min={-5} max={100} onChange={(v) => v !== null && up({ ytm: v })} />}
            {f.mode === "price" && <Num label="Clean price per 100 of face" term="clean" value={f.clean} min={0.01} max={1000} onChange={(v) => v && up({ clean: v })} />}
            {f.mode === "curve" && <Num label="Spread over Treasuries" term="zspread" unit="bp" value={f.zspread} min={-2000} max={10000} onChange={(v) => v !== null && up({ zspread: v })} hint={f.zspread ? "The result is a theoretical value that depends on this assumed spread." : "0 = priced exactly on the Treasury curve"} />}
            <details className="border-t border-line pt-2"><summary className="text-[13px] text-accent">Conventions and purchase details</summary><div className="mt-3 grid grid-cols-2 gap-3">
              <Select label="Coupons per year" value={f.freq} onChange={(freq) => up({ freq })} options={[[2, "2 (Treasury)"], [1, "1"], [4, "4"], [12, "12"], [0, "Zero coupon"]]} /><Select label="Yield compounding" value={f.compounding} onChange={(compounding) => up({ compounding })} options={[[2, "Semiannual"], [1, "Annual"], [4, "Quarterly"], [12, "Monthly"], [0, "Continuous"]]} />
              <Select label="Day count" value={f.daycount} onChange={(daycount) => up({ daycount })} options={["ACT/ACT", "30/360", "ACT/365", "ACT/360"].map((x) => [x, x] as const)} /><DateIn label="Issue date" optional value={f.issue} onChange={(issue) => up({ issue })} />
              <Num label="Price you paid" optional value={f.purchase_price} min={0.01} max={1000} onChange={(purchase_price) => up({ purchase_price })} hint="Clean, per 100" /></div></details>
          </div>
        </Panel>
        <div className="min-w-0 space-y-4">
          {error ? <Status loading={false} error={error} retry={retry} /> : !r && <Status loading={loading} />}
          {f.freq === 0 && f.coupon > 0 && <Note kind="warn">Zero-coupon frequency is selected, so the coupon rate is ignored.</Note>}
          {r && !error && <Results busy={loading}>
            <Answer>This bond costs <b>{usd(r.dirty, 2)}</b> {f.settle === today ? "today" : `on ${day(f.settle)}`}{r.accrued > 0.005 && <>, including {usd(r.accrued, 2)} of accrued interest</>}, and yields {rate(r.ytm, 3)} if held to maturity.{up100 !== null && <> If its yield rose by one percentage point, its value would fall by about <b className="text-neg">{usd(Math.abs(up100))}</b> ({pct(Math.abs(up100) / r.dirty, 1)}).</>}</Answer>
            <Stats><Stat label="Dirty price" term="clean" value={usd(r.dirty, 2)} /><Stat label="Clean price" value={usd(r.clean, 2)} sub={`${num(r.price_pct, 4)} per 100`} /><Stat label="Accrued interest" term="accrued" value={usd(r.accrued, 2)} /><Stat label="Yield to maturity" term="ytm" value={rate(r.ytm, 3)} sub={`Current yield ${rate(r.current_yield, 3)}`} /><Stat label={Math.abs(r.premium) < 0.005 ? "Priced at par" : r.premium > 0 ? "Premium to par" : "Discount to par"} value={usd(Math.abs(r.premium), 2)} />
              {adv ? <><Stat label="Modified duration" term="modified" value={num(r.modified, 3)} sub={`Macaulay ${num(r.macaulay, 3)} yrs`} /><Stat label="Convexity" term="convexity" value={num(r.convexity, 2)} /><Stat label="DV01" term="dv01" value={usd(r.dv01, 3)} /></> : <Stat label="Years to maturity" value={num(r.years, 1)} sub={`${r.flows.length} payments left`} />}{r.gain && <Stat label="Unrealized gain" value={usdS(r.gain.unrealized, 2)} cls={tone(r.gain.unrealized)} sub="Clean price vs cost" />}</Stats>
            <Panel title="What if rates move?" sub="Full repricing at every step, not an approximation">
              <div className="flex flex-wrap gap-1">{STEPS.map((s) => <Btn small key={s} aria-pressed={shock === s} className={shock === s ? "!border-accent !bg-tint font-semibold text-accent" : ""} onClick={() => setShock(s)}>{bp(s)}</Btn>)}</div>
              <div className="mt-3 grid items-end gap-4 sm:grid-cols-[1fr_140px]"><input type="range" aria-label="Rate change in basis points" min={-300} max={300} step={1} value={Math.max(-300, Math.min(300, shock))} onChange={(e) => setShock(+e.target.value)} className="w-full" /><Num label="Custom change" unit="bp" value={shock} min={-1000} max={1000} onChange={(v) => v !== null && setShock(Math.round(v))} /></div>
              {P !== null && dP !== null ? <div className="mt-3" aria-live="polite"><Finding>{shock === 0 ? <>With no change in yield, this bond is worth <b data-testid="shocked">{usd(P, 2)}</b>.</> : <>If this bond&apos;s yield {`${shock > 0 ? "rises" : "falls"} by ${Math.abs(shock) === 100 ? "one percentage point" : `${Math.abs(shock)} basis points`}`}, its estimated market value {dP < 0 ? "decreases" : "increases"} by <b className={tone(dP)}>{usd(Math.abs(dP), 2)}</b> ({pctS(dP / r.dirty)}) to <b data-testid="shocked">{usd(P, 2)}</b>, with everything else unchanged.</>}</Finding></div> : <Note kind="warn">That change would push the yield below the range this bond can be priced at.</Note>}
            </Panel>
            <Section title="Why this price?" sub="The payments you will receive, and their value today" />
            <div className={adv ? "grid gap-4 lg:grid-cols-2" : ""}>
              {adv && <Panel title="Price against yield" sub="The gap between the lines is convexity"><Chart title="Price against yield" x="value" xName="Change in yield, bp" yMin="auto" fmt={(v) => usd(v)} xFmt={(v) => bp(+v)} series={[{ name: "Full repricing", data: keep.map(([b, i]) => [b, g!.price[i]]) }, { name: "Duration only", dash: true, data: keep.map(([b, i]) => [b, g!.duration_only[i]]) }, { name: "With convexity", dash: true, data: keep.map(([b, i]) => [b, g!.with_convexity[i]]) }]} /></Panel>}
              {adv && <Panel flush title="How good is the shortcut?" sub="Error of each estimate against full repricing"><Table head={["Rate change", "Full repricing", "Duration only", "With convexity"]} rows={STEPS.filter((s) => g!.bp.includes(s)).map((s) => { const i = g!.bp.indexOf(s); return [bp(s), usd(g!.price[i], 2), usdS(g!.duration_only[i] - g!.price[i], 2), usdS(g!.with_convexity[i] - g!.price[i], 2)]; })} /></Panel>}
              {adv && <Panel title="What makes up today's value" sub={`Present value of each payment. ${usd(r.total_coupons)} of coupons and ${usd(r.principal)} of principal remain`}><Chart title="Present value by payment" cats={r.flows.map((x) => x.date)} xFmt={(v) => String(v).slice(0, 7)} fmt={(v) => usd(v)} series={[{ name: "Coupons", type: "bar", stack: "a", data: r.flows.map((x) => x.coupon * x.df) }, { name: "Principal", type: "bar", stack: "a", data: r.flows.map((x) => x.principal * x.df) }]} /></Panel>}
              <Panel title="Cash you will receive" sub="Contractual payments if held to maturity"><Chart title="Cash flow timeline" cats={r.flows.map((x) => x.date)} xFmt={(v) => String(v).slice(0, 7)} fmt={(v) => usd(v)} series={[{ name: "Coupon", type: "bar", stack: "a", data: r.flows.map((x) => x.coupon) }, { name: "Principal", type: "bar", stack: "a", data: r.flows.map((x) => x.principal) }]} /></Panel>
              {adv && r.krdv01 && <Panel title={<span className="flex items-center gap-1">Which maturities matter <Info term="krd" /></span>} sub={`Loss if only that Treasury yield rises 1 bp. Curve of ${day(r.curve_date)}`}><Chart title="Key-rate DV01" cats={r.krdv01.map((x) => x.tenor)} fmt={(v) => usd(v, 2)} series={[{ name: "Key-rate DV01", type: "bar", data: r.krdv01.map((x) => x.v) }]} /></Panel>}
            </div>
            {r.note && <Note>{r.note}</Note>}
            {adv && r.zspread !== undefined && f.mode !== "curve" && <p className="text-[13px] text-mute">At this price the bond yields {bp(r.zspread, 1)} over the Treasury curve (Z-spread). On the curve alone it would be worth {usd(r.curve_value, 2)}. Effective duration {num(r.eff_duration, 3)}, effective convexity {num(r.eff_convexity, 1)}.</p>}
            <Panel title="Cash flow schedule" flush sub={adv ? "Zero rates come from the Treasury curve. The discount factor and present value use the bond's own yield." : "Present value is what each payment is worth today"}><div className="max-h-96 overflow-auto"><Table head={["Payment date", "Coupon", "Principal", ...(adv ? ["Zero rate", "Discount factor"] : []), "Present value"]} rows={r.flows.map((x) => [day(x.date), usd(x.coupon, 2), usd(x.principal, 2), ...(adv ? [rate(x.zero, 3), num(x.df, 6)] : []), usd(x.pv, 2)])} foot={["Total", usd(r.total_coupons, 2), usd(r.principal, 2), ...(adv ? ["", ""] : []), usd(r.dirty, 2)]} /></div></Panel>
            <How>
              <p><b>Inputs.</b> Face {usd(f.face)}, coupon {rate(f.coupon, 3)}, {r.flows.length} remaining payments, next on {day(r.next_coupon)}. First payment is {num(r.flows[0].t, 4)} years away, counted in coupon periods.</p>
              <Tex block>{"P=\\sum_i\\frac{CF_i}{(1+y/m)^{m t_i}},\\qquad D_{mod}=-\\frac{1}{P}\\frac{dP}{dy},\\qquad C=\\frac{1}{P}\\frac{d^2P}{dy^2}"}</Tex>
              <p><b>Substituted.</b> First payment: {usd(r.flows[0].coupon + r.flows[0].principal, 2)} × {num(r.flows[0].df, 6)} = {usd(r.flows[0].pv, 2)}. Adding all {r.flows.length} gives {usd(r.dirty, 2)}. Less accrued interest of {usd(r.accrued, 2)}, the clean price is {usd(r.clean, 2)}.</p>
              {dP !== null && <p><b>Rate change of {bp(shock)}.</b> Duration alone: {usdS(-r.modified * D * r.dirty, 2)}. Convexity adds {usdS((r.convexity * D * D * r.dirty) / 2, 2)}. Full repricing: {usdS(dP, 2)}.</p>}
              {r.final_period_simple && <p>Only one payment remains, so simple interest is used, following Treasury convention.</p>}
              <Adv><p>Payment dates are not adjusted for holidays. Yields are solved with Brent&apos;s method to 1e-14.</p></Adv>
            </How>
          </Results>}
        </div>
      </div>
    </Page>
  );
}
