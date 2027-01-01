"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Chart from "@/components/Chart";
import { DemoPicker, NeedPortfolio } from "@/components/Pf";
import { Answer, Badge, Btn, Finding, How, LongTable, Num, Page, Panel, Results, Section, Select, show, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi, useSettled } from "@/lib/api";
import { saveCsv, SEMI, VALUATION } from "@/lib/exports";
import { num, usd } from "@/lib/format";
import { active, body, effect, goalChange, incomeText, keepIncome, keepLimit, nearest, notes, question, reasons, removeLimit, reset, rows, scenarioText, setLimit, start, switchGoal, textOf, tradeOff, uses, verdict, warning, wasKept, type Active, type Field, type Form, type Limit, type Opt, type Row } from "@/lib/hedge";
import { PAGE } from "@/lib/long";
import { useApp } from "@/lib/store";
import type { Holding, Meta } from "@/lib/types";

const EXPLAIN: Record<string, string> = { min_dv01: "With nothing else set, the answer is simply cash.", min_dv01_income: "Lowers risk as far as possible without lowering today's annual coupon income.", match_duration: "Changes as little as possible.", flatten_krd: "Keeps at least 80% of current duration unless you set a target.", min_stress: "Uses the scenario below. With nothing else set, the answer is usually cash.", min_variance: "Uses five years of yield changes. With nothing else set, the answer is cash.", cash_match: "Finds a lowest-cost mix whose payments cover your schedule, keeping bonds you hold where the price difference is small. Early surplus is held as cash at 0%." };
const FROM: Record<Active["from"], string> = { you: "Set by you", site: "Set by the site", goal: "Part of this goal", always: "Always applies", unused: "Not used" };
const DONE = { met: ["ok", "Goal achieved"], same: ["warn", "No improvement possible"], worse: ["bad", "Goal not achieved"] } as const;
interface Ask { holdings: Holding[]; f: Form; li: { year: number; amount: number }[] }

/** A decision for the visitor: what is happening, why, and the ways out. */
const Decide = ({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) => (
  <section role="alert" aria-label={title} className="rounded border border-warn/60 bg-warnbg px-4 py-3"><h3 className="text-[15px] font-semibold text-warn">{title}</h3><div className="mt-1 max-w-[80ch] space-y-1 text-[14px] leading-relaxed">{children}</div>{actions && <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>}</section>
);
const Effects = ({ title, list, none }: { title: string; list: Row[]; none: string }) => (
  <Panel title={title}>{list.length ? <ul className="space-y-1.5 text-[13px]">{list.map((x) => <li key={x.key} className="flex flex-wrap justify-between gap-x-4"><span>{x.label}</span><span className="font-mono">{x.now} to {x.proposed}{x.change !== "–" && <b className={`ml-2 font-medium ${x.effect === "better" ? "text-pos" : "text-neg"}`}>{x.change}</b>}</span></li>)}</ul> : <p className="text-[13px] text-mute">{none}</p>}</Panel>
);

export default function Hedging() {
  const { holdings, name: called, demo } = useApp(), adv = useAdv();
  const meta = useApi<Meta>("meta").data;
  const [f, set] = useState<Form>(() => start());
  const [li, setLi] = useState([{ year: 1, amount: 10000 }, { year: 3, amount: 20000 }, { year: 5, amount: 30000 }]);
  const [asked, ask] = useState<Ask | null>(null), limits = useRef<HTMLDivElement>(null), fields = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (holdings.length) ask({ holdings, f, li }); }, [holdings]);
  const sent = (a: Ask) => body(a.holdings, a.f, a.li);
  const { data: r, error, loading, other, retry } = useApi<Opt>("optimise", asked && sent(asked));
  const late = !!asked && asked.holdings !== holdings, busy = loading || late;
  const { used, name } = useSettled(busy, { used: asked, name: demo ? `${called} (demonstration)` : called });
  const up = (p: Partial<Form>) => set({ ...f, ...p }), limit = (k: Field) => (v: number | null) => set(setLimit(f, k, v));
  /** For buttons that change something and show its effect at once. */
  const go = (g: Form) => { set(g); ask({ holdings, f: g, li }); };
  /** Brings the constraints into view, with the cursor in the field concerned if this view has it. */
  const review = (k?: Field) => { const el = (k && fields.current?.querySelector<HTMLElement>(`[data-field="${k}"] input`)) || limits.current; el?.focus({ preventScroll: true }); show(k ? fields.current : limits.current); };
  if (!holdings.length) return <Page title="Hedging & Optimization" ask="How could I change my bonds to reach a goal, and what would I give up?"><NeedPortfolio why="The optimizer starts from what you hold." /></Page>;
  const moves = r?.rows ?? [], trades = moves.length > PAGE ? [...moves].sort((a, b) => Math.abs(b.trade) - Math.abs(a.trade)) : moves; // none when no mix meets the constraints
  const B = r?.before, A = r?.after, stale = !!asked && !late && JSON.stringify(sent(asked)) !== JSON.stringify(sent({ holdings, f, li }));
  const now = late ? undefined : B, q = question(f, now), list = active(f, now), payments = f.objective === "cash_match";
  const goal = (o: string) => meta?.objectives?.[o] ?? o;
  const about = { portfolio: name, compounding: SEMI, valuation: `${VALUATION}; new bonds are hypothetical Treasuries at par; no trading costs or taxes`,
    scenario: used ? [`Goal: ${goal(used.f.objective)}`, ...active(used.f, B).filter((x) => x.from !== "unused").map((x) => x.text), `extra cash $${used.f.cash}`, `stress loss for ${scenarioText(used.f)}`, used.f.objective === "cash_match" && `payments ${used.li.map((x) => `$${x.amount} in ${x.year} years`).join(" and ")}`].filter(Boolean).join("; ") : undefined,
    notes: r?.feasible ? notes(r) : undefined };
  const field = (l: Limit) => list.find((x) => x.key === l.key)?.field;
  const warn = r?.feasible ? warning(r) : null, kept = !!warn && warn.fields.length > 0 && warn.fields.every((k) => wasKept(f, k)), all = r?.feasible ? rows(r, adv) : [], change = r?.feasible && r.metric ? goalChange(r) : null, income = r?.feasible ? incomeText(r) : { text: "", to: "" }, spare = r?.keeping_income ? goalChange({ ...r, after: r.keeping_income }) : null, done = r?.feasible ? verdict(r) : "met";
  const without = (k: Field) => <Btn small key={k} disabled={stale} onClick={() => go(removeLimit(f, k))}>{warn && warn.fields.length > 1 ? `Remove: ${list.find((x) => x.key === k)?.text ?? k}` : "Remove requirement"}</Btn>;
  return (
    <Page title="Hedging & Optimization" about={about} adds="limits on risk, maturity and stress loss, extra cash, custom stress scenarios, and risk along the curve" ask="How could I change my bonds to reach a goal, and what would I give up?" actions={<DemoPicker compact />}>
      <Panel title="Goal and constraints">
        <div ref={fields} className="grid scroll-mt-20 items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2"><Select label="Goal" value={f.objective} onChange={(objective) => set(switchGoal(f, objective))} options={Object.entries(meta?.objectives ?? { match_duration: "Reach a target duration with least trading" })} hint={EXPLAIN[f.objective]} /></div>
          {uses(f.objective, "target_duration") && <div data-field="target_duration"><Num label="Target duration" optional={f.objective !== "match_duration"} unit="yrs" value={f.target_duration} min={0} max={30} onChange={limit("target_duration")} hint={now ? `Now ${num(now.duration)}` : undefined} /></div>}
          <div data-field="min_income"><Num label="Minimum annual income" optional unit="$" value={f.min_income} min={0} onChange={limit("min_income")} hint={now ? `Now ${usd(now.income)}` : undefined} /></div>{adv && <><div data-field="max_dv01"><Num label="Maximum DV01" optional unit="$" value={f.max_dv01} min={0} onChange={limit("max_dv01")} hint={now ? `Now ${usd(now.dv01, 2)}` : undefined} /></div>
          <div data-field="max_maturity"><Num label="Longest maturity allowed" unit="yrs" value={f.max_maturity} min={0.5} max={30} onChange={(v) => v && limit("max_maturity")(v)} /></div><Num label="Extra cash available" unit="$" value={f.cash} min={0} onChange={(v) => v !== null && up({ cash: v })} /></>}
          {(adv || f.objective === "min_stress") && <><Num label="Stress: level shift" unit="bp" value={f.stress_bp} min={-500} max={500} onChange={(v) => v !== null && up({ stress_bp: v })} /><Num label="Stress: steepening" unit="bp" value={f.stress_slope} min={-300} max={300} onChange={(v) => v !== null && up({ stress_slope: v })} /></>}
          {adv && <div data-field="max_stress_loss"><Num label="Maximum stress loss" optional unit="$" value={f.max_stress_loss} min={0} onChange={limit("max_stress_loss")} hint={now ? `Now ${usd(now.stress_loss)}` : undefined} /></div>}
        </div>
        {payments && <div className="mt-4 space-y-2"><h3 className="text-[13px] font-semibold">Payments to fund</h3>{li.map((x, i) => <div key={i} className="grid max-w-lg grid-cols-[1fr_1fr_auto] items-end gap-2"><Num label="Years from now" value={x.year} min={0.1} max={30} onChange={(v) => v && setLi(li.map((y, j) => (j === i ? { ...y, year: v } : y)))} /><Num label="Amount" unit="$" value={x.amount} min={1} onChange={(v) => v && setLi(li.map((y, j) => (j === i ? { ...y, amount: v } : y)))} /><Btn disabled={li.length === 1} onClick={() => setLi(li.filter((_, j) => j !== i))}>Remove</Btn></div>)}<Btn small onClick={() => setLi([...li, { year: Math.min(30, li.at(-1)!.year + 1), amount: 10000 }])}>Add payment</Btn></div>}
        {q && <div className="mt-4"><Decide title="Keep this requirement for the new goal?" actions={<><Btn small onClick={() => set(keepLimit(f, q.field))}>Keep requirement</Btn><Btn small onClick={() => set(removeLimit(f, q.field))}>Remove requirement</Btn><Btn small onClick={() => review(q.field)}>Review constraints</Btn></>}><p>{q.text} Would you like to keep this requirement or remove it?</p></Decide></div>}
        <div ref={limits} tabIndex={-1} role="group" aria-label="Active constraints" className="mt-4 scroll-mt-20 rounded border border-line2 bg-sunken px-3.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[13px] font-semibold">Active constraints</h3><Btn small onClick={() => set(reset(f))}>Reset constraints</Btn></div>
          <ul className="mt-2 space-y-1.5 text-[13px]">{list.map((x) => <li key={x.key} className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className={x.from === "always" || x.from === "unused" ? "text-mute" : "font-medium"}>{x.text}</span><Badge kind={x.from === "you" ? "ok" : "mute"}>{FROM[x.from]}</Badge>{x.field && <button type="button" aria-label={`Remove constraint: ${x.text}`} onClick={() => set(removeLimit(f, x.field!))} className="text-xs text-accent underline">Remove</button>}</li>)}</ul>
          <p className="mt-2 text-xs text-mute">{f.cash ? `${usd(f.cash)} of extra cash can be invested. ` : ""}Stress loss is measured with {scenarioText(f)}.{adv ? "" : " Advanced lets you change this and adds more constraints."}</p>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3"><Btn kind="primary" disabled={!!q} onClick={() => ask({ holdings, f, li })} className="disabled:opacity-50">Find allocation</Btn>{q ? <span className="text-xs text-warn">First choose whether to keep the requirement above.</span> : stale && <span className="text-xs text-warn">Settings changed since the last calculation.</span>}</div>
      </Panel>
      {error && !late ? <Status loading={false} error={error} retry={retry} /> : !r && <Status loading={busy} what="Optimizing" />}
      {r && !error && <Results busy={busy} other={other || late}>
      {!r.feasible && <Decide title="No allocation meets all of these constraints" actions={<Btn small onClick={() => review(r.limits.filter((l) => l.conflict).map(field).find(Boolean))}>Review constraints</Btn>}>
        <p>Nothing was relaxed for you. {r.joint ? "These cannot hold together:" : r.conflicts!.length > 1 ? "Changing any one of these would allow an answer:" : "Changing this would allow an answer:"}</p>
        <ul className="list-disc space-y-1 pl-5">{r.limits.filter((l) => l.conflict).map((l) => <li key={l.text}>{textOf(l)}{nearest(l) && `: ${nearest(l)}`}. {field(l) && <button type="button" disabled={stale} onClick={() => go(removeLimit(f, field(l)!))} className="text-accent underline disabled:opacity-50">Remove</button>}</li>)}</ul></Decide>}
      {r.feasible && A && B && <>
        {warn && <Decide title="This answer raises the risk you asked to lower" actions={<>{!kept && warn.fields.length > 0 && <Btn small disabled={stale} onClick={() => set(warn.fields.reduce(keepLimit, f))}>Keep requirement</Btn>}{warn.fields.map(without)}<Btn small onClick={() => review(warn.fields[0])}>Review constraints</Btn></>}>
          <p>{warn.text} {warn.instead}</p><p>{kept ? "You chose to keep it, so the result below includes it." : warn.fields.length ? `Would you like to keep ${warn.fields.length > 1 ? "these requirements or remove one" : "this requirement or remove it"}?` : ""}</p></Decide>}
        {r.all_cash && <Decide title="This answer is all cash" actions={B.income > 0 ? <><Btn small disabled={stale} onClick={() => go(keepIncome(f, B))}>Keep my current income instead</Btn><Btn small onClick={() => review("min_income")}>Review constraints</Btn></> : <Btn small onClick={() => review("target_duration")}>Review constraints</Btn>}>
          <p>{used?.f.objective === "min_dv01_income" ? "Your bonds pay no coupons, so keeping today's income limits nothing" : "None of your constraints asks for income or duration"}, and the mix with the least risk is to sell every bond. Cash has no interest-rate risk, and in this model it earns nothing.</p>
          <p>{B.income > 0 ? <>You would give up <b>{usd(B.income - A.income)} a year</b>{A.income < 0.005 * B.income ? ", all of your coupon income" : ""}.</> : <>You would give up the bonds&apos; average yield of <b>{num(B.yield)}%</b> a year, which zero-coupon bonds earn by rising towards face value. Set a target duration to stay invested.</>}{spare && <> Keeping all of it would still lower {spare.phrase} from {spare.from} to {spare.to} ({spare.by}).</>}</p></Decide>}
        <Answer><span className="mb-1 flex flex-wrap items-center gap-2 text-[13px] text-mute"><Badge kind={DONE[done][0]}>{DONE[done][1]}</Badge>{r.objective}</span>{r.cost !== null ? <>Funding these payments would cost <b>{usd(r.cost)}</b> today, using {usd(r.cost)} of the {usd(B.value)} available. Holdings not needed for the payments appear as sales; that money is free for other uses.</>
          : r.metric === "gap" || !change ? <>This hypothetical mix changes duration from {num(B.duration)} to <b>{num(A.duration)}</b> and the stress loss from {usd(B.stress_loss)} to <b>{usd(A.stress_loss)}</b>. {income.text} {income.to}. It requires {usd(r.turnover)} of trades.</>
          : done === "same" ? <>Your portfolio already has about the lowest result these constraints allow: {change.phrase} stays at <b>{change.to}</b>. {income.text} {income.to}.</>
          : <>This hypothetical mix {done === "worse" ? "raises" : "lowers"} {change.phrase} from {change.from} to <b>{change.to}</b> ({change.by}){done === "met" ? ", the lowest your constraints allow" : ""}. {income.text} <b>{income.to}</b>. It requires {usd(r.turnover)} of trades.</>}</Answer>
        {r.cost === null && <><Section title="What improves, and what do I give up?" /><div className="grid items-start gap-4 sm:grid-cols-2"><Effects title="What improves" list={all.filter((x) => x.effect === "better")} none="Nothing improves." /><Effects title="What gets worse" list={all.filter((x) => x.effect === "worse")} none="Nothing gets worse on these measures. Trading costs and taxes are not included." /></div>
        <Finding>{tradeOff(r)}</Finding></>}
        <Panel title="Why this allocation?"><div className="max-w-[80ch] space-y-1.5 text-[13px]">{used && reasons(r, used.f.objective).map((x) => <p key={x}>{x}</p>)}
          {r.limits.some((l) => l.shaped) ? <><p className="pt-1 font-semibold">Constraints that shaped the answer</p><ul className="list-disc space-y-1 pl-5">{r.limits.filter((l) => l.shaped).map((l) => <li key={l.text}>{textOf(l)}{l.goal ? ", which is part of this goal." : `. ${effect(r, l)}`}</li>)}</ul></> : <p>No constraint of yours limited this answer.</p>}</div></Panel>
        <div className={adv ? "grid gap-4 lg:grid-cols-2" : ""}>
          <Panel flush title="Before and after"><Table head={["Measure", "Now", "Proposed", "Change"]} rows={all.map((x) => [<span key="n" className="inline-block min-w-20 whitespace-normal">{x.label}</span>, x.now, x.proposed, x.change])} /></Panel>
          {adv && <Panel title="Risk along the curve"><Chart title="Key-rate DV01 before and after" height={230} cats={r.tenors} fmt={(v) => usd(v, 2)} series={[{ name: "Now", type: "bar", data: B.krdv01 }, { name: "Proposed", type: "bar", data: A.krdv01 }]} /></Panel>}
        </div>
        {adv && <Panel flush title="Exposure by maturity" sub="Dollars lost if that Treasury yield rises 1 bp"><Table head={["Maturity", "Now", "Proposed", "Change"]} rows={r.tenors.map((t, i) => [t, ...[B.krdv01[i], A.krdv01[i], A.krdv01[i] - B.krdv01[i]].map((v) => num(Math.abs(v) < 0.005 ? 0 : v))])} /></Panel>}
        <Section title="What would I have to change?" />
        <Panel flush title="Trades" sub={`Dollar market value. New bonds are hypothetical Treasuries at today's par yields.${trades.length > PAGE ? " Largest trades first." : ""}`} right={<Btn small onClick={() => saveCsv("curvelab-allocation.csv", "Proposed allocation", [["instrument", "maturity_years", "before", "after", "trade"], ...moves.map((x) => [x.name, x.maturity, x.before, x.after, x.trade])], { ...about, units: "Before; after and trade in US dollars of market value; maturity in years" })}>Download CSV</Btn>}><LongTable what="trades" head={["Instrument", "Years", "Now", "Proposed", "Buy or sell"]} list={trades} row={(x) => [x.name, num(x.maturity, 1), usd(x.before), usd(x.after), Math.abs(x.trade) < 0.5 ? "No change" : `${x.kind === "cash" ? (x.trade > 0 ? "Add" : "Use") : x.trade > 0 ? "Buy" : "Sell"} ${usd(Math.abs(x.trade))}`]} /></Panel>
        <How><p>Portfolio risk, income and stress loss are all proportional to the dollars in each bond, so this is a convex problem with one best objective value:</p><Tex block>{"\\min_{x\\ge 0} f(x)\\ \\text{ s.t. }\\ \\mathbf 1^\\top x=W,\\ x_{held}\\le x_0,\\ \\text{your constraints}"}</Tex><p>Existing bonds can be kept or sold, not added to. New purchases are 6-month to 30-year Treasuries at par. The stress scenario shifts yields by {used?.f.stress_bp} bp plus {used?.f.stress_slope} bp of steepening around 5 years, with full repricing. Annual income is a year of coupons at each bond's coupon rate; cash earns nothing. To keep current income, the constraint is that a year of coupons after the trades is at least today's, and DV01 is the objective f. A small penalty on trading avoids pointless swaps between near-identical bonds. Transaction costs and taxes are excluded, and this is model output rather than personal advice. Treasury futures are not included, because contract specifications and cheapest-to-deliver data are not available here.</p></How>
      </>}
      </Results>}
    </Page>
  );
}
