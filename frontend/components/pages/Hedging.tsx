"use client";
import { useEffect, useState } from "react";
import Chart from "@/components/Chart";
import { DemoPicker, NeedPortfolio } from "@/components/Pf";
import { Answer, Btn, How, LongTable, Note, Num, Page, Panel, Results, Section, Select, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi, useSettled } from "@/lib/api";
import { saveCsv, SEMI, VALUATION } from "@/lib/exports";
import { num, pctS, usd } from "@/lib/format";
import { PAGE } from "@/lib/long";
import { useApp } from "@/lib/store";
import type { Meta } from "@/lib/types";

interface St { value: number; dv01: number; duration: number; income: number; stress_loss: number; krdv01: number[]; avg_maturity: number }
interface Opt { feasible: boolean; conflicts?: string[]; objective: string; tenors: string[]; before: St; after: St; binding: string[]; turnover: number; cost: number | null; rows?: { name: string; kind: string; maturity: number; before: number; after: number; trade: number }[] }
const EXPLAIN: Record<string, string> = { min_dv01: "Set a minimum income, or the answer is simply cash.", match_duration: "Changes as little as possible.", flatten_krd: "Keeps at least 80% of current duration unless you set a target.", min_stress: "Uses the scenario below.", min_variance: "Uses five years of yield changes. Set a duration or income target, or the answer is cash.", cash_match: "Finds a lowest-cost mix whose payments cover your schedule, keeping bonds you hold where the price difference is small. Early surplus is held as cash at 0%." };

export default function Hedging() {
  const { holdings, name: called, demo } = useApp(), adv = useAdv();
  const meta = useApi<Meta>("meta").data;
  const [f, set] = useState({ objective: "match_duration", target_duration: 5 as number | null, max_dv01: null as number | null, min_income: null as number | null, max_maturity: 30, cash: 0, max_stress_loss: null as number | null, stress_bp: 200, stress_slope: 0 });
  const [li, setLi] = useState([{ year: 1, amount: 10000 }, { year: 3, amount: 20000 }, { year: 5, amount: 30000 }]);
  const make = () => ({ holdings, ...f, liabilities: f.objective === "cash_match" ? li : null });
  const [asked, ask] = useState<ReturnType<typeof make> | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (holdings.length) ask(make()); }, [holdings]);
  const { data: r, error, loading, other, retry } = useApi<Opt>("optimise", asked);
  const late = !!asked && asked.holdings !== holdings, busy = loading || late;
  const { used, name } = useSettled(busy, { used: asked, name: demo ? `${called} (demonstration)` : called });
  const up = (p: Partial<typeof f>) => set({ ...f, ...p });
  if (!holdings.length) return <Page title="Hedging & Optimization" ask="How could I change my bonds to reach a goal, and what would I give up?"><NeedPortfolio why="The optimizer starts from what you hold." /></Page>;
  const moves = r?.rows ?? [], trades = moves.length > PAGE ? [...moves].sort((a, b) => Math.abs(b.trade) - Math.abs(a.trade)) : moves; // none when no mix meets the limits
  const B = r?.before, A = r?.after, stale = asked && !late && JSON.stringify(asked) !== JSON.stringify(make());
  const about = { portfolio: name, compounding: SEMI, valuation: `${VALUATION}; new bonds are hypothetical Treasuries at par; no trading costs or taxes`,
    scenario: used ? [`Goal: ${meta?.objectives?.[used.objective] ?? used.objective}`, used.target_duration !== null && `target duration ${used.target_duration} years`, used.min_income !== null && `minimum income $${used.min_income}`, used.max_dv01 !== null && `maximum DV01 $${used.max_dv01}`, used.max_stress_loss !== null && `maximum stress loss $${used.max_stress_loss}`, `longest maturity ${used.max_maturity} years`, `extra cash $${used.cash}`, `stress ${used.stress_bp} bp level and ${used.stress_slope} bp steepening`, used.liabilities && `payments ${used.liabilities.map((x) => `$${x.amount} in ${x.year} years`).join(" and ")}`].filter(Boolean).join("; ") : undefined };
  return (
    <Page title="Hedging & Optimization" about={about} adds="limits on risk, maturity and stress loss, extra cash, custom stress scenarios, risk along the curve, and which limits bind" ask="How could I change my bonds to reach a goal, and what would I give up?" actions={<DemoPicker compact />}>
      <Panel title="Goal and limits">
        <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="Goal" value={f.objective} onChange={(objective) => up({ objective })} options={Object.entries(meta?.objectives ?? { match_duration: "Reach a target duration with least trading" })} hint={EXPLAIN[f.objective]} />
          <Num label="Target duration" optional={f.objective !== "match_duration"} unit="yrs" value={f.target_duration} min={0} max={30} onChange={(target_duration) => up({ target_duration })} />
          <Num label="Minimum annual income" optional unit="$" value={f.min_income} min={0} onChange={(min_income) => up({ min_income })} hint={B ? `Now ${usd(B.income)}` : undefined} />{adv && <><Num label="Maximum DV01" optional unit="$" value={f.max_dv01} min={0} onChange={(max_dv01) => up({ max_dv01 })} hint={B ? `Now ${usd(B.dv01, 2)}` : undefined} />
          <Num label="Longest maturity allowed" unit="yrs" value={f.max_maturity} min={0.5} max={30} onChange={(v) => v && up({ max_maturity: v })} /><Num label="Extra cash available" unit="$" value={f.cash} min={0} onChange={(v) => v !== null && up({ cash: v })} /></>}
          {(adv || f.objective === "min_stress") && <><Num label="Stress: level shift" unit="bp" value={f.stress_bp} min={-500} max={500} onChange={(v) => v !== null && up({ stress_bp: v })} /><Num label="Stress: steepening" unit="bp" value={f.stress_slope} min={-300} max={300} onChange={(v) => v !== null && up({ stress_slope: v })} /></>}
          {adv && <Num label="Maximum stress loss" optional unit="$" value={f.max_stress_loss} min={0} onChange={(max_stress_loss) => up({ max_stress_loss })} hint={B ? `Now ${usd(B.stress_loss)}` : undefined} />}
        </div>
        {!adv && <p className="mt-2 text-xs text-mute">Also applies: maturities up to {f.max_maturity} years; stress test of {f.stress_bp} bp{f.stress_slope ? ` plus ${f.stress_slope} bp of steepening` : ""}{f.cash ? `; ${usd(f.cash)} extra cash` : ""}{f.max_dv01 !== null ? `; DV01 up to ${usd(f.max_dv01, 2)}` : ""}{f.max_stress_loss !== null ? `; stress loss up to ${usd(f.max_stress_loss)}` : ""}. Advanced lets you change this.</p>}
        {f.objective === "cash_match" && <div className="mt-4 space-y-2"><h3 className="text-[13px] font-semibold">Payments to fund</h3>{li.map((x, i) => <div key={i} className="grid max-w-lg grid-cols-[1fr_1fr_auto] items-end gap-2"><Num label="Years from now" value={x.year} min={0.1} max={30} onChange={(v) => v && setLi(li.map((y, j) => (j === i ? { ...y, year: v } : y)))} /><Num label="Amount" unit="$" value={x.amount} min={1} onChange={(v) => v && setLi(li.map((y, j) => (j === i ? { ...y, amount: v } : y)))} /><Btn disabled={li.length === 1} onClick={() => setLi(li.filter((_, j) => j !== i))}>Remove</Btn></div>)}<Btn small onClick={() => setLi([...li, { year: Math.min(30, li.at(-1)!.year + 1), amount: 10000 }])}>Add payment</Btn></div>}
        <div className="mt-4 flex items-center gap-3"><Btn kind="primary" onClick={() => ask(make())}>Find allocation</Btn>{stale && <span className="text-xs text-warn">Settings changed since the last calculation.</span>}</div>
      </Panel>
      {error && !late ? <Status loading={false} error={error} retry={retry} /> : !r && <Status loading={busy} what="Optimizing" />}
      {r && !error && <Results busy={busy} other={other || late}>
      {!r.feasible && <Note kind="warn">No allocation meets all of these limits. Relaxing {r.conflicts!.length > 1 ? "any one of these" : "this"} would allow a solution: {r.conflicts!.join("; ")}.</Note>}
      {r.feasible && A && B && <>
        <Answer>{r.cost !== null ? <>Funding these payments would cost <b>{usd(r.cost)}</b> today, using {usd(r.cost)} of the {usd(B.value)} available. Holdings not needed for the payments appear as sales; that money is free for other uses.</> : <>This hypothetical mix changes duration from {num(B.duration)} to <b>{num(A.duration)}</b> and the stress loss from {usd(B.stress_loss)} to <b>{usd(A.stress_loss)}</b>. Annual income goes from {usd(B.income)} to {usd(A.income)}. It requires {usd(r.turnover)} of trades.</>}</Answer>
        <Section title="Why is this better for the goal?" sub="What improves, and what you give up for it" />
        <div className={adv ? "grid gap-4 lg:grid-cols-2" : ""}>
          <Panel flush title="Before and after"><Table head={["Measure", "Now", "Proposed", "Change"]} rows={([["Value", "value", 0], ...(adv ? [["DV01", "dv01", 2]] as const : []), ["Annual income", "income", 0], ["Stress loss", "stress_loss", 0]] as const).map(([l, k, d]) => [l, usd(B[k], d), usd(A[k], d), B[k] ? pctS(A[k] / B[k] - 1, 1) : "–"]).concat([["Duration, years", num(B.duration), num(A.duration), num(A.duration - B.duration)], ["Average maturity, years", num(B.avg_maturity), num(A.avg_maturity), num(A.avg_maturity - B.avg_maturity)]])} /></Panel>
          {adv && <Panel title="Risk along the curve"><Chart title="Key-rate DV01 before and after" height={230} cats={r.tenors} fmt={(v) => usd(v, 2)} series={[{ name: "Now", type: "bar", data: B.krdv01 }, { name: "Proposed", type: "bar", data: A.krdv01 }]} /></Panel>}
        </div>
        {adv && <Panel flush title="Exposure by maturity" sub="Dollars lost if that Treasury yield rises 1 bp"><Table head={["Maturity", "Now", "Proposed", "Change"]} rows={r.tenors.map((t, i) => [t, ...[B.krdv01[i], A.krdv01[i], A.krdv01[i] - B.krdv01[i]].map((v) => num(Math.abs(v) < 0.005 ? 0 : v))])} /></Panel>}
        <Section title="What would I have to change?" />
        <Panel flush title="Trades" sub={`Dollar market value. New bonds are hypothetical Treasuries at today's par yields.${trades.length > PAGE ? " Largest trades first." : ""}`} right={<Btn small onClick={() => saveCsv("curvelab-allocation.csv", "Proposed allocation", [["instrument", "maturity_years", "before", "after", "trade"], ...moves.map((x) => [x.name, x.maturity, x.before, x.after, x.trade])], { ...about, units: "Before; after and trade in US dollars of market value; maturity in years" })}>Download CSV</Btn>}><LongTable what="trades" head={["Instrument", "Years", "Now", "Proposed", "Buy or sell"]} list={trades} row={(x) => [x.name, num(x.maturity, 1), usd(x.before), usd(x.after), Math.abs(x.trade) < 0.5 ? "No change" : `${x.trade > 0 ? "Buy" : "Sell"} ${usd(Math.abs(x.trade))}`]} /></Panel>
        {adv && r.binding.length > 0 && r.cost === null && <Note>Limits that shaped the answer: {r.binding.join("; ")}. Loosening them would improve the result.</Note>}
        <How><p>Portfolio risk, income and stress loss are all proportional to the dollars in each bond, so this is a convex problem with one best objective value:</p><Tex block>{"\\min_{x\\ge 0} f(x)\\ \\text{ s.t. }\\ \\mathbf 1^\\top x=W,\\ x_{held}\\le x_0,\\ \\text{your limits}"}</Tex><p>Existing bonds can be kept or sold, not added to. New purchases are 6-month to 30-year Treasuries at par. The stress scenario shifts yields by {used?.stress_bp} bp plus {used?.stress_slope} bp of steepening around 5 years, with full repricing. A small penalty on trading avoids pointless swaps between near-identical bonds. Transaction costs and taxes are excluded, and this is model output rather than personal advice. Treasury futures are not included, because contract specifications and cheapest-to-deliver data are not available here.</p></How>
      </>}
      </Results>}
    </Page>
  );
}
