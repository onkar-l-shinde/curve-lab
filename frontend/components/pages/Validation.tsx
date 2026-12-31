"use client";
import Chart from "@/components/Chart";
import { Finding, How, Note, Page, Panel, Pass, Stat, Stats, Status, Table, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { day, num, rate, sci } from "@/lib/format";

interface Dev { n: number; mad: number; rmse: number; max: number; bias: number }
interface V {
  computed_at: string; data_through: string; par: { date: string; tolerance: number; rows: { tenor: string; par_yield: number; price: number; error: number; pass: boolean }[]; history_n: number; history_max_error: number; pass: boolean };
  gsw: (Dev & { days: number; from: string; to: string; by_maturity: (Dev & { maturity: number })[]; recent: Dev; sources: { maturity: number; input_mad: number; input_bias: number; method_mad: number; method_max: number }[] | null; series: { dates: string[]; mad: number[] } }) | null;
  tnc: Record<string, Dev & { months: number; from: string; to: string; by_maturity: (Dev & { maturity: number })[] }> | null; quantlib: { version: string; n: number; rows: { measure: string; max_error: number; tolerance: number; pass: boolean }[] } | null;
  numerical: { check: string; error: number; tolerance: number; unit: string; pass: boolean }[]; data_quality: { rows_in: number; rows_out: number; incomplete_rows_removed: string[]; duplicate_dates_removed: number; weekend_rows_removed: string[]; daily_moves_over_100bp: string[]; gaps_over_5_days: string[] } | null;
}
const M: Record<string, string> = { dirty: "Dirty price, per 100", accrued: "Accrued interest, per 100", macaulay: "Macaulay duration, years", modified: "Modified duration", convexity: "Convexity", yield_bp: "Yield from price, bp" };
const b = (v: number) => num(v, 2);
export default function Validation() {
  const { data: v, error, loading, retry } = useApi<V>("validation"), adv = useAdv();
  if (!v) return <Page title="Check the Math" intro="Every check below is computed, not written by hand."><Status loading={loading} error={error} retry={retry} what="Running checks" /></Page>;
  const all = [v.par.pass, ...(v.quantlib?.rows.map((x) => x.pass) ?? []), ...v.numerical.map((x) => x.pass)], g = v.gsw, src = g?.sources;
  return (
    <Page title="Check the Math" adds="every individual check with its error and tolerance, and comparisons by maturity" intro="Evidence for and against the numbers in this application, computed by the engine each time the data changes, not written by hand.">
      <Finding><b>{all.filter(Boolean).length} of {all.length}</b> pass/fail checks pass. {g && <>Against the Federal Reserve&apos;s independent curve, our zero rates differ by {num(g.recent.mad, 1)} bp on average over the latest 250 days, and {num(g.mad, 1)} bp since 1990.</>}</Finding>
      <p className="text-xs text-mute">Computed {v.computed_at.replace("T", " ").replace("+00:00", " UTC")} on Treasury data through {day(v.data_through)}. Internal checks show the code is consistent with itself. Only external checks show agreement with someone else&apos;s work. Neither proves a model right.</p>
      {!adv && <Panel flush title="What was checked"><Table head={["Question", "Compared with", "Result"]} rows={[
        ["Is the bond arithmetic right?", v.quantlib ? `QuantLib, ${v.quantlib.n} bonds` : "QuantLib (not installed)", v.quantlib ? <Pass key="q" ok={v.quantlib.rows.every((x) => x.pass)} /> : "–"],
        ["Does the curve reproduce the published yields?", `${v.par.history_n.toLocaleString("en-US")} Treasury yields`, <Pass key="p" ok={v.par.pass} />],
        ["Do the parts add up?", `${v.numerical.length} internal checks`, <Pass key="n" ok={v.numerical.every((x) => x.pass)} />],
        ...(g ? [["How close is our curve to the Fed's?", "Federal Reserve, latest 250 days", `${num(g.recent.mad, 1)} bp apart on average`]] : []),
        ...(v.tnc?.tnc_eom ? [["How close is it to Treasury's own spot curve?", `Treasury TNC, ${v.tnc.tnc_eom.months} month-ends`, `${num(v.tnc.tnc_eom.mad, 1)} bp apart on average`]] : []),
      ]} /></Panel>}
      {adv && <>{g && <Panel title="External: Federal Reserve zero curve" sub={`Gürkaynak-Sack-Wright estimates, ${g.days.toLocaleString("en-US")} matching days, ${day(g.from)} to ${day(g.to)}, continuously compounded`}>
        <div className="mb-4"><Stats><Stat label="Mean absolute difference" value={`${b(g.mad)} bp`} /><Stat label="RMSE" value={`${b(g.rmse)} bp`} /><Stat label="Signed bias" value={`${b(g.bias)} bp`} sub="Ours minus the Fed's" /><Stat label="Largest" value={`${b(g.max)} bp`} /></Stats></div>
        <div className="grid gap-4 lg:grid-cols-2"><Chart title="Average difference from the Fed curve by month" x="time" fmt={(x) => (x === null ? "–" : `${num(x, 1)} bp`)} series={[{ name: "Mean absolute difference", data: g.series.dates.map((d, i) => [`${d}-01`, g.series.mad[i]]) }]} />
          <Table head={["Maturity", "Days", "Mean abs.", "RMSE", "Bias", "Largest"]} rows={g.by_maturity.map((x) => [`${x.maturity}Y`, x.n.toLocaleString("en-US"), b(x.mad), b(x.rmse), b(x.bias), b(x.max)])} /></div>
        {src && <div className="mt-5"><h3 className="mb-1 text-[13.5px] font-semibold">Why do they differ? The inputs, not the method</h3><p className="mb-2 max-w-[80ch] text-[13px] text-mute">The Treasury&apos;s curve uses the newest bonds, which often trade at a premium. The Fed&apos;s excludes them. To separate the two effects, we also feed the Fed&apos;s own par yields through our bootstrap. What remains is the error of our method alone.</p>
          <Table head={["Maturity", "Difference in input yields", "Error of our method, average", "Error of our method, largest"]} rows={src.map((x) => [`${x.maturity}Y`, `${b(x.input_mad)} bp`, `${b(x.method_mad)} bp`, `${b(x.method_max)} bp`])} /></div>}
      </Panel>}
      {v.tnc && <Panel title="External: Treasury TNC spot rates" sub="Semiannual spot rates. Month-end values are compared with month-end values, and monthly averages with monthly averages."><div className="grid gap-4 lg:grid-cols-2">{Object.entries(v.tnc).map(([k, x]) => <div key={k} className="min-w-0"><h3 className="mb-1 text-[13px] font-semibold">{k === "tnc_eom" ? "Month-end" : "Monthly average"}: {b(x.mad)} bp mean absolute difference</h3><p className="mb-1 text-xs text-mute">{x.months} months, {x.from} to {x.to}</p><Table head={["Maturity", "Months", "Mean abs.", "Bias", "Largest"]} rows={x.by_maturity.map((q) => [`${q.maturity}Y`, q.n, b(q.mad), b(q.bias), b(q.max)])} /></div>)}</div></Panel>}
      <div className="grid gap-4 lg:grid-cols-2">
        {v.quantlib ? <Panel flush title="External: QuantLib bond mathematics" sub={`Largest difference across ${v.quantlib.n} bonds, QuantLib ${v.quantlib.version}`}><Table head={["Measure", "Largest error", "Tolerance", "Result"]} rows={v.quantlib.rows.map((x) => [M[x.measure], sci(x.max_error), sci(x.tolerance), <Pass key="p" ok={x.pass} />])} /></Panel> : <Note>QuantLib is not installed on this server, so this comparison is skipped.</Note>}
        <Panel flush title="Internal: input bonds reprice to 100" sub={`Curve of ${day(v.par.date)}. Across all history: ${v.par.history_n.toLocaleString("en-US")} instruments, largest error ${sci(v.par.history_max_error)}`}><Table head={["Maturity", "Par yield", "Model price", "Target", "Error", "Result"]} rows={v.par.rows.map((x) => [x.tenor, rate(x.par_yield), num(x.price, 8), "100", sci(x.error), <Pass key="p" ok={x.pass} />])} /></Panel>
      </div>
      <Panel flush title="Internal: numerical consistency"><Table head={["Check", "Error", "Tolerance", "Unit", "Result"]} rows={v.numerical.map((x) => [x.check, sci(x.error), sci(x.tolerance), x.unit || "–", <Pass key="p" ok={x.pass} />])} /></Panel></>}
      {v.data_quality && <Panel title="Data quality" sub="What the import rules found in the official Treasury feed"><p className="text-[13px]">{v.data_quality.rows_in.toLocaleString("en-US")} rows read, {v.data_quality.rows_out.toLocaleString("en-US")} kept. Removed: {v.data_quality.incomplete_rows_removed.length} nearly empty ({v.data_quality.incomplete_rows_removed.join(", ") || "none"}), {v.data_quality.duplicate_dates_removed} duplicate, {v.data_quality.weekend_rows_removed.length} weekend. One-day moves above 100 bp: {v.data_quality.daily_moves_over_100bp.length || "none"}. Gaps longer than five days: {v.data_quality.gaps_over_5_days.length || "none"}.</p></Panel>}
      <How title="What these checks do not show"><p>Repricing the input bonds is expected by construction and is not evidence of accuracy elsewhere. QuantLib confirms the bond arithmetic, not the choice of curve. The comparisons say nothing about whether past yield behaviour will continue, or whether bonds could be sold at model prices in a crisis.</p></How>
    </Page>
  );
}
