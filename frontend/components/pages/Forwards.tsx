"use client";
import { useState } from "react";
import Chart from "@/components/Chart";
import { Answer, Btn, How, Page, Panel, Results, Section, Seg, Stat, Stats, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { saveCsv } from "@/lib/exports";
import { num, pct, rate } from "@/lib/format";

interface Sc { me: number; mae: number; rmse: number }
interface R { spec: string; start_years: number; tenor_years: number; n: number; n_independent: number; from: string; to: string; forward: Sc; no_change: Sc; directional: number; bias_test: { mean: number; se: number; p: number }; mz: { alpha: number; beta: number; se_alpha: number; se_beta: number; r2: number; joint_p: number; hac_lags: number }; dm: { stat: number; p: number }; oos: { n: number; mz: number; forward: number; no_change: number } | null; by_decade: ({ period: string; n: number } & Sc)[]; hist: { counts: number[]; edges: number[] }; series: { dates: string[]; forward: (number | null)[]; spot: (number | null)[]; realized: (number | null)[]; rolling_rmse: (number | null)[] } }
const p = (v: number) => (v < 0.001 ? "< 0.001" : num(v, 3));

export default function Forwards() {
  const [s, setS] = useState("1y1y"), adv = useAdv();
  const { data: r, error, loading, retry } = useApi<R>(`forwards/${s}`);
  const S = r?.series, d = S?.dates.map((x) => `${x}-01`) ?? [], y = (n: number) => `${n} year${n > 1 ? "s" : ""}`;
  const about = { market: r ? `US Treasury par yields; month-end forecasts from ${r.from} to ${r.to}` : undefined, compounding: "All rates are continuously compounded", valuation: "Forward and realized rates come from the bootstrapped Treasury curve of each month-end", scenario: r ? `${r.tenor_years}-year rate; ${r.start_years} year${r.start_years > 1 ? "s" : ""} ahead` : undefined };
  const sig = r && r.dm.p < 0.05;
  return (
    <Page title="Forward Rate Research" adds="error distribution, accuracy over time and by decade, and the econometric tests" about={about} ask="Today's curve implies future rates. How often has it been right?" actions={r && <Btn onClick={() => saveCsv(`curvelab-forwards-${s}.csv`, "Forward rates and outcomes", [["month", "forward_pct", "spot_pct", "realized_pct"], ...r.series.dates.map((x, i) => [x, S!.forward[i], S!.spot[i], S!.realized[i]])], { ...about, units: "Percent a year; blank where the outcome is not known yet" })}>Download dataset</Btn>}>
      <Seg label="Forward rate" value={s} onChange={setS} options={[["1y1y", "1-year rate, 1 year ahead"], ["2y1y", "1-year rate, 2 years ahead"], ["5y5y", "5-year rate, 5 years ahead"]]} />
      {!r && <Status loading={loading} error={error} retry={retry} what="Aligning forecasts with outcomes" />}
      {r && S && <Results busy={loading} what="Aligning forecasts with outcomes">
        <Answer>Forward rates {r.forward.me < 0 ? "overshot" : "undershot"} the {r.tenor_years}-year rate {y(r.start_years)} later by an average of <b>{num(Math.abs(r.forward.me))} percentage points</b>. Assuming no change was {r.forward.rmse > r.no_change.rmse ? "more" : "less"} accurate (typical error {num(r.no_change.rmse)} against {num(r.forward.rmse)}){sig ? `, and the difference is statistically significant at 5%${r.n_independent < 10 ? `, although the sample holds only about ${r.n_independent} independent periods` : ""}` : ", but the difference is not statistically significant"}. They called the direction correctly {pct(r.directional, 0)} of the time.</Answer>
        <Stats><Stat label="Average error" value={`${num(r.forward.me)} pp`} sub="Outcome minus forward" />{adv && <><Stat label="Mean absolute error" value={`${num(r.forward.mae)} pp`} sub={`No change: ${num(r.no_change.mae)}`} /><Stat label="RMSE" value={`${num(r.forward.rmse)} pp`} sub={`No change: ${num(r.no_change.rmse)}`} /></>}<Stat label="Right direction" value={pct(r.directional, 0)} /><Stat label="Monthly forecasts" value={r.n} sub={`About ${r.n_independent} independent`} /></Stats>
        <Section title="Why trust, or doubt, the curve's forecast?" />
        <Panel title="What was implied and what happened" sub="Each forward is plotted at the month it was predicting"><Chart title="Forward and realized rate" height={320} x="time" zoom yMin="auto" fmt={(v) => rate(v)} series={[{ name: `Forward, set ${y(r.start_years)} earlier`, dash: true, color: 1, data: d.map((x, i) => [`${+x.slice(0, 4) + r.start_years}${x.slice(4)}`, S.forward[i]]) }, { name: "Actual rate", color: 0, data: d.map((x, i) => [x, S.spot[i]]) }]} /></Panel>
        {adv && <><div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Distribution of errors" sub="Outcome minus forward, percentage points"><Chart title="Forecast error distribution" cats={r.hist.counts.map((_, i) => ((r.hist.edges[i] + r.hist.edges[i + 1]) / 2).toFixed(2))} fmt={(v) => num(v, 0)} series={[{ name: "Months", type: "bar", data: r.hist.counts }]} /></Panel>
          <Panel title="Accuracy over time" sub="RMSE of the previous 36 forecasts, by the month they were made"><Chart title="Rolling RMSE" x="time" fmt={(v) => (v === null ? "–" : `${num(v)} pp`)} series={[{ name: "Rolling RMSE", data: d.map((x, i) => [x, S.rolling_rmse[i]]) }]} /></Panel>
        </div>
        <Panel flush title="By decade in which the forecast was made"><Table head={["Period", "Forecasts", "Average error", "Mean absolute error", "RMSE"]} rows={r.by_decade.map((x) => [x.period, x.n, num(x.me), num(x.mae), num(x.rmse)])} /></Panel>
        <Panel flush title="Econometric tests" sub={`Newey-West standard errors with ${r.mz.hac_lags} lags, because overlapping forecasts share the same shocks`}><Table head={["Test", "Estimate", "Std. error or statistic", "p-value", "Reading"]} rows={[["Bias: mean error = 0", num(r.bias_test.mean, 3), num(r.bias_test.se, 3), p(r.bias_test.p), r.bias_test.p < 0.05 ? "Biased" : "No clear bias"], ["Mincer-Zarnowitz intercept", num(r.mz.alpha, 3), num(r.mz.se_alpha, 3), "", ""], ["Mincer-Zarnowitz slope", num(r.mz.beta, 3), num(r.mz.se_beta, 3), "", `R² ${num(r.mz.r2)}`], ["Joint: intercept 0, slope 1", "", "Wald", p(r.mz.joint_p), r.mz.joint_p < 0.05 ? "Efficiency rejected" : "Not rejected"], ["Diebold-Mariano vs no change", "", num(r.dm.stat), p(r.dm.p), sig ? (r.dm.stat > 0 ? "No-change is better" : "Forward is better") : "No significant difference"], ...(r.oos ? [["Out-of-sample RMSE", `Regression ${num(r.oos.mz)}`, `Forward ${num(r.oos.forward)}`, `No change ${num(r.oos.no_change)}`, `${r.oos.n} forecasts`]] : [])]} /></Panel></>}
        <How title="How should I read this?"><p>A forward rate is not a pure forecast. It also includes a risk premium: compensation investors want for holding longer bonds. An average miss can reflect that premium rather than bad predictions. Nor is a forward rate a direct reading of what the Federal Reserve will do.</p><Tex block>{"f_t(h,h+n)=E_t[z_{t+h}(n)]+\\text{term premium}_t"}</Tex><p>Each month-end forward from our bootstrapped curve is matched with the zero rate observed exactly {12 * r.start_years} months later. All rates are continuously compounded. With about {r.n_independent} independent periods, {r.n_independent < 10 ? "these statistical tests are fragile and p-values should be read as indicative only" : "treat small differences with care"}. The sample covers mostly falling rates before 2021.</p></How>
      </Results>}
    </Page>
  );
}
