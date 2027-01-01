"use client";
import Chart from "@/components/Chart";
import { Answer, Badge, Btn, How, Note, Page, Panel, Section, Stat, Stats, Status, Table, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { saveCsv } from "@/lib/exports";
import { bp, day, num, rate } from "@/lib/format";

interface Level { date: string; low: number; high: number; change_bp: number | null }
interface Meet { start: string; end: string; projections: boolean; scheduled: boolean }
export interface FedRes {
  current: Level; previous: Level; changes: Level[]; next: { start: string; end: string; projections: boolean; days: number } | null; upcoming: Meet[]; retrieved_at: string | null; refresh_error: boolean;
  meetings: (Meet & { change_bp: number; low: number; high: number; pending: boolean; y2_bp: number | null; y10_bp: number | null })[]; sources: { rates: string; calendar: string };
}
export const range = (x: { low: number; high: number }) => (x.low === x.high ? rate(x.high) : `${num(x.low)}% to ${num(x.high)}%`);
export const when = (d: number) => (d <= 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`);
const word = (b: number) => (b > 0 ? `Raised ${b} bp` : b < 0 ? `Lowered ${-b} bp` : "No change");
const sign = (v: number | null) => (v === null ? "–" : bp(v));

export default function Fed() {
  const { data: r, error, loading, retry } = useApi<FedRes>("fed"), adv = useAdv();
  const tl = useApi<{ tenors: string[]; dates: string[]; y: (number | null)[][] }>("timeline").data;
  if (!r) return <Page title="Fed Policy" ask="What is the Fed doing with interest rates, and how have Treasury yields reacted?"><Status loading={loading} error={error} retry={retry} what="Loading Fed decisions" /></Page>;
  const from = r.changes[0].date, end = tl?.dates.at(-1) ?? r.current.date, col = (t: string) => tl?.tenors.indexOf(t) ?? -1;
  // Two points per change draw the target as steps.
  const steps = r.changes.flatMap((c, i) => (i ? [[c.date, r.changes[i - 1].high], [c.date, c.high]] : [[c.date, c.high]]) as [string, number][]);
  if (end > r.current.date) steps.push([end, r.current.high]);
  const line = (t: string) => (tl ? tl.dates.map((d, i) => [d, tl.y[i][col(t)]] as [string, number | null]).filter(([d]) => d >= from) : []);
  const shown = adv ? r.meetings : r.meetings.slice(0, 8), last = r.meetings[0], held = r.meetings.filter((m) => !m.pending);
  const size = (x: "y2_bp" | "y10_bp", f: (m: FedRes["meetings"][0]) => boolean) => { const v = held.filter((m) => f(m) && m[x] !== null).map((m) => Math.abs(m[x]!)); return v.length ? `${num(v.reduce((a, b) => a + b, 0) / v.length, 1)} bp` : "–"; };
  const about = { market: `Federal Reserve decisions through ${held[0]?.end ?? r.current.date}; US Treasury par yields through ${end}`, compounding: "Treasury par yields are semiannual", valuation: "Observed rates; nothing is modelled" };
  return (
    <Page title="Fed Policy" about={about} adds="how Treasury yields moved on every decision day, and the full list of rate changes since 2003" ask="What is the Fed doing with interest rates, and how have Treasury yields reacted?" intro="Updated automatically from the Federal Reserve's own website.">
      <Answer>The Federal Reserve&apos;s target rate is <b>{range(r.current)}</b>. It was last {(r.current.change_bp ?? 0) > 0 ? "raised" : "lowered"} by {Math.abs(r.current.change_bp ?? 0)} basis points, effective {day(r.current.date)}.{r.next && <> The next decision is due <b>{day(r.next.end)}</b>, {when(r.next.days)}.</>}</Answer>
      {last?.pending && <Note>The Fed met on {day(last.end)}. Its rates page does not show a change yet, so that result is marked as waiting until it is confirmed.</Note>}
      {r.refresh_error && <Note kind="warn">The latest update from the Federal Reserve failed. This is the last saved copy.</Note>}
      <Stats><Stat label="Target rate" value={range(r.current)} sub={`Before: ${range(r.previous)}`} /><Stat label="Last change" value={sign(r.current.change_bp)} sub={day(r.current.date)} />{r.next && <Stat label="Next decision" value={day(r.next.end)} sub={r.next.projections ? "With new economic projections" : "Two-day meeting"} />}{last && <Stat label="Latest meeting" value={last.pending ? "Waiting" : word(last.change_bp)} sub={day(last.end)} />}</Stats>
      <Section title="How have yields moved with the Fed?" />
      <Panel title="Fed target rate and Treasury yields" sub="Upper end of the target range. Treasury yields are month-end."><Chart title="Fed target and Treasury yields" height={320} x="time" zoom fmt={(v) => rate(v)} series={[{ name: "Fed target", hold: true, data: steps }, { name: "2-year Treasury", data: line("2Y") }, ...(adv ? [{ name: "10-year Treasury", data: line("10Y") }] : [])]} /></Panel>
      <Panel flush title={adv ? "Every meeting on record" : "Recent meetings"} sub={adv ? "Yield moves are the change in the Treasury close from the day before the decision to the decision day" : "Newest first"} right={<Btn small onClick={() => saveCsv("curvelab-fed-meetings.csv", "Federal Reserve meetings", [["decision_date", "change_bp", "target_low", "target_high", "yield_2y_change_bp", "yield_10y_change_bp"], ...held.map((m) => [m.end, m.change_bp, m.low, m.high, m.y2_bp, m.y10_bp])], { ...about, units: "Target rates in percent; changes in basis points" })}>Download CSV</Btn>}>
        <Table head={["Decision day", "Decision", "Target rate", ...(adv ? ["2Y that day", "10Y that day"] : [])]} rows={shown.map((m) => [<span key="d">{day(m.end)} {!m.scheduled && <Badge>Unscheduled</Badge>}</span>, m.pending ? "Waiting" : word(m.change_bp), m.pending ? "–" : range(m), ...(adv ? [sign(m.y2_bp), sign(m.y10_bp)] : [])])} /></Panel>
      {adv && <div className="grid gap-4 lg:grid-cols-2">
        <Panel flush title="Average size of the move on decision days" sub={`${held.length} meetings since ${held.at(-1)?.end.slice(0, 4)}. Size ignores direction.`}><Table head={["Decision", "Meetings", "2-year", "10-year"]} rows={([["Rate changed", (m) => m.change_bp !== 0], ["No change", (m) => m.change_bp === 0]] as [string, (m: FedRes["meetings"][0]) => boolean][]).map(([l, f]) => [l, held.filter(f).length, size("y2_bp", f), size("y10_bp", f)])} /></Panel>
        <Panel flush title="All rate changes since 2003"><div className="max-h-80 overflow-auto"><Table head={["Effective", "Change", "Target rate"]} rows={[...r.changes].reverse().map((c) => [day(c.date), sign(c.change_bp), range(c)])} /></div></Panel>
      </div>}
      <Section title="What happens next?" />
      <Panel flush title="Coming up" sub="Meetings the Fed has scheduled. Dates can change."><Table head={["Meeting", "Economic projections"]} rows={r.upcoming.map((m) => [`${day(m.start)} to ${day(m.end)}`, m.projections ? "Yes" : "No"])} /></Panel>
      <How title="Where does this come from?"><p>Rates and dates are read from the Federal Reserve Board&apos;s <a className="text-accent underline" href={r.sources.rates} target="_blank" rel="noreferrer">target-rate history</a> and <a className="text-accent underline" href={r.sources.calendar} target="_blank" rel="noreferrer">meeting calendar</a>{r.retrieved_at && `, last checked ${r.retrieved_at.slice(0, 16).replace("T", " ")} UTC`}. Each update is checked for missing or implausible values, and the last good copy is kept if a check fails.</p><p>A yield move on a decision day is not proof the Fed caused it. Decisions are often expected beforehand, and other news arrives the same day.</p></How>
    </Page>
  );
}
