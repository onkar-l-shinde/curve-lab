"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Chart from "@/components/Chart";
import { DemoPicker, NeedPortfolio } from "@/components/Pf";
import { Badge, Btn, Check, DateIn, Finding, How, Info, Note, Num, Page, Panel, Seg, Select, Stat, Stats, Status, Table, Tex, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { download, toCsv } from "@/lib/csv";
import { bp, day, num, pct, pctS, rate, usd } from "@/lib/format";
import { useApp } from "@/lib/store";
import type { PortfolioRes, ReverseRes, Scenario } from "@/lib/types";

function graphic(r: ReverseRes, s: Scenario, name: string) {
  const W = 1200, H = 627, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!, sans = "'Inter Variable', sans-serif";
  x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#1d4ed8"; x.fillRect(0, 0, W, 8);
  x.fillStyle = "#111827"; x.font = `600 34px ${sans}`; x.fillText(`What would lose ${usd(r.target_loss)} in this bond portfolio?`, 56, 76);
  x.fillStyle = "#5b6b82"; x.font = `400 19px ${sans}`; x.fillText(`${name}: hypothetical demonstration portfolio, ${usd(r.value)}. ${s.name} scenario.`, 56, 110);
  const L = 100, R = W - 60, T = 160, B = 480, y1 = r.base_par, y2 = y1.map((v, i) => v + s.shock_bp![i] / 100), all = [...y1, ...y2], lo = Math.floor(Math.min(...all) * 2) / 2, hi = Math.ceil(Math.max(...all) * 2) / 2;
  const X = (i: number) => L + ((R - L) * i) / (y1.length - 1), Y = (v: number) => B - ((B - T) * (v - lo)) / (hi - lo || 1);
  x.font = `400 15px ${sans}`;
  for (let v = lo; v <= hi + 1e-9; v += Math.max(0.5, Math.ceil((hi - lo) / 3) / 2)) { x.strokeStyle = "#e2e8f0"; x.beginPath(); x.moveTo(L, Y(v)); x.lineTo(R, Y(v)); x.stroke(); x.fillStyle = "#5b6b82"; x.textAlign = "right"; x.fillText(`${v.toFixed(1)}%`, L - 12, Y(v) + 5); }
  x.textAlign = "center"; r.tenors.forEach((t, i) => x.fillText(t, X(i), B + 28));
  const line = (y: number[], col: string, dash: number[]) => { x.strokeStyle = col; x.lineWidth = 4; x.setLineDash(dash); x.beginPath(); y.forEach((v, i) => (i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v)))); x.stroke(); x.setLineDash([]); };
  line(y1, "#1d4ed8", []); line(y2, "#c2570c", [12, 8]);
  x.textAlign = "left"; x.font = `600 17px ${sans}`; x.fillStyle = "#1d4ed8"; x.fillText(`Treasury par curve, ${r.asof} (observed)`, L, T - 14); x.fillStyle = "#c2570c"; x.fillText("Stressed curve (hypothetical)", L + 420, T - 14);
  x.fillStyle = "#111827"; x.font = `500 20px ${sans}`; x.fillText(`10Y ${bp(s.shock_bp![7])}, 30Y ${bp(s.shock_bp![9])} gives a modelled loss of ${usd(s.loss)}.`, 56, 558);
  x.fillStyle = "#5b6b82"; x.font = `400 15px ${sans}`; x.fillText("Curve Lab. Data: US Treasury. Model-dependent scenario, not a forecast or investment advice.", 56, 592);
  c.toBlob((b) => b && download("curvelab-research-graphic.png", b));
}

export default function Reverse() {
  const router = useRouter(), adv = useAdv(), nm = (x: Scenario) => (!adv && x.key === "min_distance" ? "Least unusual combination" : x.name);
  const { holdings, name, demo, target, setTarget, horizon, setHorizon } = useApp();
  const value = useApi<PortfolioRes>("portfolio", holdings.length ? { holdings } : null).data?.value;
  const [unit, setUnit] = useState<"usd" | "pct">("usd"), [win, setWin] = useState("5"), [max, setMax] = useState(1000), [neg, setNeg] = useState(true), [from, setFrom] = useState(""), [key, setKey] = useState("min_distance");
  const make = () => ({ holdings, target_loss: target, horizon, window_years: win === "all" ? null : Number(win), max_move: max, allow_negative: neg, hist_start: from || null });
  const [asked, ask] = useState<ReturnType<typeof make> | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (holdings.length) ask(make()); }, [holdings]);
  const { data, error, loading, retry } = useApi<ReverseRes>("reverse", asked);
  if (!holdings.length) return <Page title="Reverse Stress Test" intro="Start from a loss and find the market moves that would cause it."><NeedPortfolio why="This tool needs holdings to reprice." /></Page>;
  const r = data, s = r?.scenarios.find((x) => x.key === key) ?? r?.scenarios[0], H = r?.historical;
  const stale = asked && JSON.stringify(asked) !== JSON.stringify(make());
  const at = (t: string) => (s?.shock_bp ? s.shock_bp[r!.tenors.indexOf(t)] : 0);
  const move = (v: number) => `${v >= 0 ? "a rise" : "a fall"} of about ${num(Math.abs(v), 0)} basis points`;
  const topS = s?.by_security && [...s.by_security].sort((a, b) => a.pnl - b.pnl)[0], topT = s?.by_tenor && [...s.by_tenor].sort((a, b) => a.pnl - b.pnl)[0];
  const hist = H?.hist;
  return (
    <Page title="Reverse Stress Test" adds="statistical distance, all ten maturities, how the loss builds up, look-alike periods, a level and slope grid, and solver diagnostics" intro="Start from a loss and find the market moves that would cause it." actions={<DemoPicker compact />}>
      <Panel>
        <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div><Num label="Loss to test" unit={unit === "usd" ? "$" : "%"} value={unit === "usd" ? target : value ? +((target / value) * 100).toFixed(4) : null} min={0.0001} onChange={(v) => v && (unit === "usd" ? setTarget(v) : value && setTarget((v / 100) * value))} hint={value ? (unit === "usd" ? `${pct(target / value, 1)} of ${usd(value)}` : usd(target)) : undefined} /></div>
          <div><div className="mb-1 text-xs font-medium text-mute">Loss in</div><Seg label="Loss unit" value={unit} onChange={setUnit} options={[["usd", "Dollars"], ["pct", "Percent"]]} /></div>
          <Num label="Over trading days" value={horizon} min={1} max={250} onChange={(v) => v && setHorizon(Math.round(v))} hint="20 is about a month" />
          {adv && <Select label="Learn yield behaviour from" value={win} onChange={setWin} options={[["1", "Last year"], ["3", "Last 3 years"], ["5", "Last 5 years"], ["10", "Last 10 years"], ["all", "All available data"]]} />}
          <div className="self-end"><Btn kind="primary" className="mb-5 w-full" onClick={() => ask(make())}>Calculate</Btn></div>
        </div>
        {!adv && <p className="text-xs text-mute">Uses yield behaviour from {win === "all" ? "all available data" : win === "1" ? "the last year" : `the last ${win} years`}, moves of up to {num(max, 0)} bp{neg ? "" : ", no negative yields"}{from ? ` and history from ${day(from)}` : ""}. Advanced lets you change this.</p>}
        {adv && <details><summary className="text-[13px] text-accent">Limits on the curve moves</summary><div className="mt-3 grid items-start gap-3 sm:grid-cols-3"><Num label="Largest move at any maturity" unit="bp" value={max} min={25} max={2000} onChange={(v) => v && setMax(v)} /><DateIn label="Use history from" optional value={from} onChange={setFrom} /><div className="pt-6"><Check label="Allow negative yields" checked={neg} onChange={setNeg} /></div></div></details>}
        {stale && <p className="mt-2 text-xs text-warn">Settings changed. Select Calculate to update the results.</p>}
      </Panel>
      {error ? <Status loading={false} error={error} retry={retry} /> : !r && <Status loading={loading} what="Searching curve moves and repricing history" />}
      {r && s && H && !error && <div className={`space-y-4 ${loading ? "opacity-50" : ""}`}>
        <Panel title={`Ways ${name || "this portfolio"} could lose ${usd(r.target_loss)}`} sub="Each feasible scenario is verified by repricing every bond. Select one to inspect it." flush right={<Btn small onClick={() => download("curvelab-reverse-stress.csv", toCsv([["scenario", "feasible", "loss", "loss_pct", "statistical_distance", ...r.tenors.map((t) => `${t}_bp`)], ...r.scenarios.map((x) => [x.name, x.feasible, x.loss, x.loss_pct, x.distance, ...(x.shock_bp ?? [])])]))}>Download CSV</Btn>}>
          <Table head={["Scenario", "Possible?", ...(adv ? r.tenors : ["2Y", "10Y", "30Y"]), "Loss", ...(adv ? [<span key="d" className="inline-flex gap-1">Distance <Info term="distance" /></span>] : [])]} rows={r.scenarios.map((x) => [<button key="b" type="button" aria-pressed={x.key === s.key} onClick={() => setKey(x.key)} className={`text-left ${x.key === s.key ? "font-semibold text-accent" : "underline decoration-line2 underline-offset-2 hover:text-accent"}`}>{nm(x)}</button>, x.feasible ? <Badge key="p" kind="ok">✓ Yes</Badge> : <Badge key="p" kind="warn">✕ No</Badge>, ...(adv ? r.tenors : ["2Y", "10Y", "30Y"]).map((t) => (x.shock_bp ? bp(x.shock_bp[r.tenors.indexOf(t)]) : "–")), x.feasible ? usd(x.loss) : `max ${usd(x.max_loss_in_limits)}`, ...(adv ? [x.feasible ? num(x.distance) : "–"] : [])])} />
        </Panel>
        {!s.feasible ? <Note kind="warn">{nm(s)} cannot produce a loss of {usd(r.target_loss)} within your limit of {num(r.limits.max_move_bp, 0)} bp per maturity{r.limits.allow_negative ? "" : " without negative yields"}. The largest loss it can reach is {usd(s.max_loss_in_limits)}.</Note> : <>
          <Finding>{s.key === "parallel" ? <>Under this model, {move(s.size_bp!)} in yields at every maturity would reduce this portfolio&apos;s estimated value by <b>{usd(s.loss)}</b> ({pct(s.loss_pct, 1)}), leaving {usd(s.remaining_value)}.</> : <>Under this model, {move(at("30Y"))} in 30-year yields, combined with {move(at("5Y"))} in 5-year yields and {move(at("2Y"))} in 2-year yields, would reduce this portfolio&apos;s estimated value by <b>{usd(s.loss)}</b> ({pct(s.loss_pct, 1)}), leaving {usd(s.remaining_value)}.</>} {s.definition}</Finding>
          <Stats><Stat label="Loss achieved" value={usd(s.loss, 2)} sub={`Requested ${usd(r.target_loss, 2)}`} /><Stat label="Value remaining" value={usd(s.remaining_value)} />{adv && <Stat label="Statistical distance" term="distance" value={num(s.distance)} sub={s.key === "min_distance" ? "Smallest of any move" : `Smallest possible: ${num(r.scenarios.at(-1)!.distance)}`} />}<Stat label="Largest contributor" value={topS?.id} sub={usd(topS?.pnl)} /><Stat label="Most damaging maturity" value={topT?.tenor} sub={usd(topT?.pnl)} /></Stats>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Curve today and under stress" sub="Observed curve against the hypothetical one"><Chart title="Observed and stressed curve" cats={r.tenors} yMin="auto" fmt={(v) => rate(v)} series={[{ name: `Observed ${r.asof}`, points: true, data: r.base_par }, { name: `${nm(s)} (hypothetical)`, dash: true, points: true, data: r.base_par.map((v, i) => v + s.shock_bp![i] / 100) }]} /></Panel>
            {adv && <><Panel title="Move at each maturity"><Chart title="Yield change by maturity" cats={r.tenors} fmt={(v) => bp(v)} series={[{ name: "Yield change", type: "bar", data: s.shock_bp! }]} /></Panel>
            <Panel title="How the loss builds up" sub="Applying the moves one maturity at a time, shortest first; the bars add up to the total"><Chart title="Loss by maturity" cats={[...r.tenors, "Total"]} fmt={(v) => usd(v)} series={[{ name: "Gain or loss", type: "bar", negColor: true, data: [...s.by_tenor!.map((x) => x.pnl), s.pnl!] }]} /></Panel></>}
            <Panel title="Which bonds lose the money"><Chart title="Loss by security" cats={s.by_security!.map((x) => x.id)} fmt={(v) => usd(v)} series={[{ name: "Gain or loss", type: "bar", negColor: true, data: s.by_security!.map((x) => x.pnl) }]} /></Panel>
          </div></>}
        <Panel title="Has anything like this happened?" sub={`Actual ${r.horizon}-day yield changes from ${day(H.first)} to ${day(H.last)}, applied to today's holdings`}>
          <Finding>{H.n_breaches ? <>The loss was reached in <b>{H.n_breaches.toLocaleString("en-US")} of {H.n_windows.toLocaleString("en-US")}</b> windows ({pct(H.frequency)}), in {H.n_episodes} separate episode{H.n_episodes === 1 ? "" : "s"}.</> : <>None of {H.n_windows.toLocaleString("en-US")} windows reached this loss.</>} The worst window, {day(H.worst.start)} to {day(H.worst.end)}, would have cost {usd(H.worst.loss)} ({pct(H.worst.loss_pct, 1)}).</Finding>
          <p className="mt-2 flex flex-wrap items-center gap-1 text-[13px] text-mute">{adv && <>Windows overlap. Among {H.n_independent} that do not, {H.k_independent} reached the loss: 95% interval {pct(H.wilson95[0], 1)} to {pct(H.wilson95[1], 1)} <Info term="wilson" /> </>}A past frequency is not a probability of future loss.{H.excluded > 0 && ` ${H.excluded.toLocaleString("en-US")} windows were skipped because the 30-year yield was not published.`}</p>
          <div className="mt-3 grid gap-4 xl:grid-cols-[1.2fr_1fr]">
            {hist && <Chart title="Historical outcomes" cats={hist.counts.map((_, i) => Math.round((hist.edges[i] + hist.edges[i + 1]) / 2))} xFmt={(v) => usd(+v)} fmt={(v) => num(v, 0)} series={[{ name: "Windows", type: "bar", data: hist.counts }]} lines={-r.target_loss >= hist.edges[0] ? [{ axis: "x", label: "Your loss", at: hist.counts.findIndex((_, i) => -r.target_loss < hist.edges[i + 1]) }] : []} />}
            <div className="min-w-0"><h3 className="mb-1 text-[13px] font-semibold">{H.episodes.length ? "Worst episodes" : "No episodes reached the loss"}</h3>{H.episodes.length > 0 && <Table head={["Window", "Loss", ""]} rows={H.episodes.map((e) => [`${day(e.worst_start)} to ${day(e.worst_end)}`, usd(e.worst_loss), <button key="b" type="button" className="font-sans text-accent underline" onClick={() => router.push(`/history/?start=${e.worst_start}&end=${e.worst_end}`)}>Replay</button>])} />}</div>
          </div>
        </Panel>
        {adv && r.nearest.length > 0 && <Panel flush title="Closest real curve moves to the minimum-distance scenario" sub="Ranked by statistical distance between the two moves. Direction runs from −1 (opposite) to 1 (same shape)."><Table head={["Window", "Distance", "Direction", "2Y", "10Y", "30Y", "Loss today", "Reached your loss?", ""]} rows={r.nearest.map((n) => [`${day(n.start)} to ${day(n.end)}`, num(n.distance), num(n.similarity), bp(n.shock_bp[3]), bp(n.shock_bp[7]), bp(n.shock_bp[9]), usd(n.loss), n.breached ? "Yes" : "No", <button key="b" type="button" className="font-sans text-accent underline" onClick={() => router.push(`/history/?start=${n.start}&end=${n.end}`)}>Replay</button>])} /></Panel>}
        {adv && <><Panel title="Every combination of level and slope" sub="Change in portfolio value. Slope tilts the curve around the 5-year point: positive means long yields rise relative to short ones."><Chart title="Sensitivity to level and slope" height={330} xName="Level shift, bp" yName="Slope, bp" fmt={(v) => pctS(v, 1)} series={[]} heat={{ x: r.heatmap.level.map(String), y: r.heatmap.slope.map(String), z: r.heatmap.pnl_pct }} /></Panel>
        <Panel flush title="Solver diagnostics" sub={`Ledoit-Wolf shrinkage ${num(r.calibration.shrinkage, 4)}; covariance condition number ${num(r.calibration.condition_number, 0)}; ${r.calibration.scaling}`}>
          {r.scenarios.at(-1)?.solver && <Table head={["Solver start", "Distance", "Iterations", "Converged"]} rows={r.scenarios.at(-1)!.solver!.map((x) => [x.start, num(x.distance, 6), x.iterations, x.ok ? "Yes" : "No"])} />}
          <p className="px-4 py-3 text-[13px] text-mute">First-order Gaussian tail probability of this loss: {pct(r.scenarios.at(-1)?.gaussian_tail, 4)}. Yield changes have fatter tails than a Gaussian, so this understates extreme moves.</p></Panel></>}
        {s.feasible && <div className="flex flex-wrap items-center gap-3"><Btn disabled={!demo} onClick={() => graphic(r, s, name)}>Download research graphic</Btn><span className="text-xs text-mute">{demo ? "A 1200 × 627 image for sharing, using demonstration data only." : "Available only for demonstration portfolios, so private holdings are never put in a shareable image."}</span></div>}
        <How>
          <p><b>Simple shapes.</b> For a fixed shape <Tex>s</Tex>, solve for the size <Tex>k</Tex> where full repricing gives exactly the target loss: <Tex>{"V(Y+ks)-V(Y)=-L"}</Tex>.</p>
          <p><b>Minimum statistical distance.</b> Of all moves that reach the loss, find the one closest to normal behaviour:</p><Tex block>{"\\min_{\\Delta Y}\\ \\Delta Y^\\top\\Sigma^{-1}\\Delta Y\\quad\\text{s.t.}\\quad V(Y+\\Delta Y)-V(Y)\\le -L"}</Tex>
          <p>Σ comes from {r.calibration.n_days.toLocaleString("en-US")} daily yield changes, {day(r.calibration.from)} to {day(r.calibration.to)}. This scenario depends on that model. It is not the most likely future.</p>
          <p>Moves are treated as instant: income earned during the period, and liquidity in a crisis, are not included.</p>
        </How>
      </div>}
    </Page>
  );
}
