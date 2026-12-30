"use client";
import { useRef, useState } from "react";
import Chart from "@/components/Chart";
import { DemoPicker } from "@/components/Pf";
import { Badge, Btn, Check, DateIn, Finding, How, Info, Note, Num, Page, Panel, Seg, Select, Stat, Stats, Status, Table, Tex, Text, useAdv } from "@/components/ui";
import { useApi } from "@/lib/api";
import { COLUMNS, download, holdingsCsv, importCsv, importRows, MAX_BYTES, toCsv, toHolding, type Rejected } from "@/lib/csv";
import { bp, day, num, pct, rate, tone, usd, usdS } from "@/lib/format";
import { useApp } from "@/lib/store";
import { readXlsx } from "@/lib/xlsx";
import type { Holding, Meta, PortfolioRes } from "@/lib/types";

const blank = (today: string): Holding => ({ id: "", description: "", face: 10000, coupon: 4, maturity: `${+today.slice(0, 4) + 5}${today.slice(4, 8)}15`, freq: 2, zspread: 0 });

function Editor({ init, today, taken, onSave, onClose }: { init: Holding; today: string; taken: string[]; onSave: (h: Holding) => void; onClose: () => void }) {
  const [h, set] = useState(init), [err, setErr] = useState<string[]>([]);
  const up = (p: Partial<Holding>) => set({ ...h, ...p });
  const save = () => {
    const { holding, errors } = toHolding({ SecurityID: h.id, Description: h.description, FaceValue: String(h.face), CouponRate: String(h.coupon), MaturityDate: h.maturity, IssueDate: h.issue ?? "", PurchaseDate: h.purchase_date ?? "", PurchasePrice: String(h.purchase_price ?? ""), MarketPrice: String(h.market_price ?? ""), CouponFrequency: String(h.coupon ? h.freq || 2 : 0), ZSpread: String(h.zspread) }, today);
    if (holding && taken.includes(holding.id)) errors.push("Another security already uses this ID");
    if (errors.length || !holding) setErr(errors); else onSave(holding);
  };
  return (
    <Panel title={init.id ? `Edit ${init.id}` : "Add a security"}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Text label="Security ID" value={h.id} max={40} onChange={(id) => up({ id })} /><Text label="Description" value={h.description} onChange={(description) => up({ description })} />
        <Num label="Face value held" unit="$" value={h.face} min={0.01} onChange={(v) => v && up({ face: v })} hint="Total principal, not number of bonds" /><Num label="Annual coupon" unit="%" value={h.coupon} min={0} max={25} onChange={(v) => v !== null && up({ coupon: v })} />
        <DateIn label="Maturity" value={h.maturity} onChange={(maturity) => up({ maturity })} /><DateIn label="Issue date" optional value={h.issue ?? ""} onChange={(v) => up({ issue: v || null })} />
        <Num label="Market price" optional value={h.market_price} min={0.01} max={1000} onChange={(market_price) => up({ market_price })} hint="Clean, per 100. Blank = priced on the curve" /><Num label="Spread" unit="bp" value={h.zspread} min={-2000} max={10000} onChange={(v) => v !== null && up({ zspread: v })} hint="Ignored if a market price is given" />
        <DateIn label="Purchase date" optional value={h.purchase_date ?? ""} onChange={(v) => up({ purchase_date: v || null })} /><Num label="Purchase price" optional value={h.purchase_price} min={0.01} max={1000} onChange={(purchase_price) => up({ purchase_price })} hint="Clean, per 100" />
        <Select label="Coupons per year" value={h.freq || 2} onChange={(freq) => up({ freq })} options={[[2, "2 (Treasury)"], [1, "1"], [4, "4"], [12, "12"]]} />
      </div>
      {err.length > 0 && <div className="mt-3"><Note kind="error">{err.join(". ")}.</Note></div>}
      <div className="mt-3 flex gap-2"><Btn kind="primary" onClick={save}>Save security</Btn><Btn onClick={onClose}>Cancel</Btn></div>
    </Panel>
  );
}

export default function Portfolio() {
  const { holdings, name, demo, save, setHoldings, setSave } = useApp(), adv = useAdv(), [help, setHelp] = useState(false);
  const today = useApi<Meta>("meta").data?.last ?? "";
  const { data: r, error, loading, retry } = useApi<PortfolioRes>("portfolio", holdings.length ? { holdings } : null, 150);
  const [edit, setEdit] = useState<number | null>(null), [msg, setMsg] = useState<{ ok?: string; bad?: string }>({}), [rej, setRej] = useState<Rejected[]>([]), [sel, setSel] = useState<string | null>(null), [h, setH] = useState("20");
  const file = useRef<HTMLInputElement>(null);
  const load = async (f?: File) => {
    if (!f) return;
    setRej([]); setMsg({});
    const excel = /\.xlsx$/i.test(f.name);
    if (/\.(xls|xlsm|xlsb|numbers|ods|pdf)$/i.test(f.name)) { setMsg({ bad: "That file type cannot be read. In your spreadsheet, choose Save As and pick .xlsx or .csv." }); return; }
    if (f.size > (excel ? 5 : 1) * MAX_BYTES) { setMsg({ bad: `The file is larger than ${excel ? "1 MB" : "200 KB"}.` }); return; }
    let x: ReturnType<typeof importCsv>;
    try { x = excel ? importRows(await readXlsx(await f.arrayBuffer()), today) : importCsv(await f.text(), today); } catch { setMsg({ bad: "That Excel file could not be read. It may be damaged or password-protected. Try saving it as .csv." }); return; }
    if (x.fatal) { setMsg({ bad: x.fatal }); return; }
    if (x.holdings.length) { setHelp(false); setEdit(null); }
    if (x.holdings.length) setHoldings(x.holdings, f.name.replace(/\.[a-z]+$/i, "").slice(0, 60));
    setRej(x.rejected);
    setMsg({ ok: `${x.holdings.length} of ${x.holdings.length + x.rejected.length} rows loaded.` });
  };
  const free = (id: string) => { let n = 2, s = `${id}-copy`; while (holdings.some((q) => q.id === s)) s = `${id}-copy${n++}`; return s; };
  const tpl = () => download("curvelab-template.csv", toCsv([[...COLUMNS], ["EXAMPLE-10Y", "Example note: replace this row", 25000, 4.25, "2024-11-15", "2034-11-15", "2024-12-02", 99.5, 2, "", 0]]));
  const v = r?.var[h], one = r?.holdings.find((x) => x.id === sel) ?? r?.holdings[0];
  const loss100 = r ? r.sensitivity.pnl[r.sensitivity.bp.indexOf(100)] : 0;
  return (
    <Page title="Portfolio Lab" adds="duration, convexity, DV01, value at risk, and which bonds and maturities carry the risk" intro="Enter or import the bonds you own. Value, income and risk update as you edit." actions={<><Btn kind="primary" onClick={() => setEdit(-1)}>Add security</Btn><Btn aria-expanded={help} onClick={() => setHelp(!help)}>Import holdings</Btn>{holdings.length > 0 && <><Btn onClick={() => download("curvelab-holdings.csv", holdingsCsv(holdings))}>Export holdings</Btn><Btn kind="danger" onClick={() => { setHoldings([], ""); setEdit(null); setRej([]); setMsg({}); }}>Clear</Btn></>}</>}>
      <input ref={file} type="file" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Import holdings file" className="hidden" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
      {help && <Panel title="Import your holdings from a file" sub="Load a list of the bonds you own, instead of typing them in one at a time" right={<Btn small onClick={() => setHelp(false)}>Close</Btn>}>
        <div className="space-y-3 text-[13px]">
          <p className="max-w-[80ch]"><b>Which files work:</b> Excel (.xlsx) or CSV. Use one row per bond and put column names in the first row. PDFs, screenshots and older .xls files do not work.</p>
          <div className="overflow-hidden rounded border border-line"><Table head={["SecurityID", "FaceValue", "CouponRate", "MaturityDate"]} rows={[["My 10-year note", "25000", "4.25", "2034-11-15"], ["My 30-year bond", "10000", "4.5", "2054-11-15"]]} /></div>
          <ul className="max-w-[80ch] list-disc space-y-1 pl-5"><li><b>SecurityID:</b> any name or CUSIP you will recognize.</li><li><b>FaceValue:</b> total dollars of principal you own, not the number of bonds.</li><li><b>CouponRate:</b> the yearly rate in percent, so 4.25 means 4.25%.</li><li><b>MaturityDate:</b> 2034-11-15, 11/15/2034 (month first) or 15-Nov-2034.</li></ul>
          <p className="max-w-[80ch] text-mute">Optional columns: {COLUMNS.filter((c) => !["SecurityID", "FaceValue", "CouponRate", "MaturityDate"].includes(c)).join(", ")}. Other columns are ignored. Bond details are not looked up from a CUSIP, so the coupon and maturity are needed. Up to 100 bonds. Rows with mistakes are listed so you can correct them.</p>
          <div className="flex flex-wrap items-center gap-2"><Btn kind="primary" onClick={() => file.current?.click()}>Choose a file</Btn><Btn onClick={tpl}>Download template</Btn>{holdings.length > 0 && <span className="text-xs text-warn">Importing replaces the {holdings.length} securities loaded now.</span>}</div>
        </div></Panel>}
      {msg.bad && <Note kind="error">{msg.bad}</Note>}{msg.ok && <Note><span role="status">{msg.ok}</span>{rej.length > 0 && ` ${rej.length} need attention below.`}</Note>}
      {rej.length > 0 && <Panel title="Rows that could not be loaded" sub="Correct the values and add them, or discard them" right={<Btn small onClick={() => setRej([])}>Discard all</Btn>}>
        <div className="space-y-4">{rej.map((x, i) => <div key={x.line} className="border-b border-line pb-3 last:border-0"><p className="mb-2 text-[13px]"><b>Line {x.line}:</b> <span className="text-neg">{x.errors.join("; ")}</span></p>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{["SecurityID", "FaceValue", "CouponRate", "MaturityDate", "CouponFrequency", "MarketPrice"].map((k) => <Text key={k} label={k} value={x.raw[k] ?? ""} onChange={(val) => setRej(rej.map((q, j) => (j === i ? { ...q, raw: { ...q.raw, [k]: val } } : q)))} />)}</div>
          <Btn small className="mt-2" onClick={() => { const q = toHolding(x.raw, today); if (q.holding) { setHoldings([...holdings, q.holding]); setRej(rej.filter((_, j) => j !== i)); } else setRej(rej.map((y, j) => (j === i ? { ...y, errors: q.errors } : y))); }}>Check and add</Btn></div>)}</div>
      </Panel>}
      {edit !== null && today && <Editor key={edit} today={today} init={edit < 0 ? blank(today) : holdings[edit]} taken={holdings.filter((_, j) => j !== edit).map((x) => x.id)} onClose={() => setEdit(null)} onSave={(x) => { setHoldings(edit < 0 ? [...holdings, x] : holdings.map((y, j) => (j === edit ? x : y)), holdings.length ? undefined : "My portfolio"); setEdit(null); }} />}
      {!holdings.length ? <Panel title="No holdings yet" sub="Add a security, import a file, or start from an example"><DemoPicker /></Panel> : <>
        <div className="flex flex-wrap items-center justify-between gap-3"><DemoPicker compact /><Check label="Save this portfolio in this browser" checked={save} onChange={setSave} /></div>
        {error && <Status loading={false} error={error} retry={retry} />}{!r && <Status loading={loading} />}
        {r && <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
          <Finding>{demo ? `The ${name} (demonstration)` : name || "Your portfolio"} is worth <b>{usd(r.value)}</b>. If every Treasury yield rose by one percentage point, it would {loss100 < 0 ? "lose" : "gain"} about <b className={tone(loss100)}>{usd(Math.abs(loss100))}</b> ({pct(Math.abs(loss100) / r.value, 1)}). It pays {usd(r.coupon_12m)} in coupons over the next 12 months.</Finding>
          <Stats><Stat label="Market value" value={usd(r.value)} sub={`incl. ${usd(r.accrued)} accrued`} /><Stat label="Principal" value={usd(r.principal)} sub="Repaid at maturity" />{!adv && <Stat label="Coupons, next 12 months" value={usd(r.coupon_12m)} />}<Stat label="Portfolio IRR" term="irr" value={rate(r.irr, 3)} />{adv && <><Stat label="Effective duration" term="effective" value={num(r.eff_duration)} sub={`Modified ${num(r.modified)}`} /><Stat label="Convexity" term="convexity" value={num(r.convexity, 1)} /><Stat label="DV01" term="dv01" value={usd(r.dv01, 2)} /></>}<Stat label="Average maturity" term="wam" value={`${num(r.wam)} yrs`} />{r.gain !== null && <Stat label="Unrealized gain" value={usdS(r.gain)} cls={tone(r.gain)} sub={r.cost_coverage < 1 ? `Only ${pct(r.cost_coverage, 0)} of holdings have a cost` : `Cost ${usd(r.cost)}`} />}</Stats>
          <Panel title="Holdings" flush sub={`Valued on the Treasury curve of ${day(r.asof)}${adv ? ". Select a security for detail" : ""}`}>
            <Table head={["Security", "Face", "Coupon", "Maturity", "Clean price", "Yield", "Value", "Weight", ...(adv ? ["Duration", "DV01", "Share of risk", "Priced from"] : []), ""]} rows={r.holdings.map((x, i) => [adv ? <button key="n" type="button" onClick={() => setSel(x.id)} aria-pressed={one?.id === x.id} className={`text-left ${one?.id === x.id ? "font-semibold text-accent" : "hover:text-accent"}`} title={x.description}>{x.id}</button> : <span key="n" title={x.description}>{x.id}</span>, num(x.face, 0), rate(x.coupon, 3), day(x.maturity), num(x.clean_price, 3), rate(x.ytm, 3), usd(x.value), pct(x.weight, 1), ...(adv ? [num(x.modified), usd(x.dv01, 2), pct(x.risk_share, 1), <Badge key="b">{x.priced_from}</Badge>] : []),
              <span key="a" className="inline-flex gap-1 font-sans"><Btn small onClick={() => setEdit(i)}>Edit</Btn><Btn small onClick={() => setHoldings([...holdings, { ...holdings[i], id: free(x.id).slice(0, 40) }])}>Duplicate</Btn><Btn small kind="danger" aria-label={`Delete ${x.id}`} onClick={() => setHoldings(holdings.filter((_, j) => j !== i), holdings.length === 1 ? "" : undefined)}>Delete</Btn></span>])} />
          </Panel>
          {adv && one && <Panel title={`${one.id}: security detail`} sub={one.description}><div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]"><Table head={["Measure", "Value"]} rows={[["Market value", usd(one.value, 2)], ["Accrued interest", usd(one.accrued, 2)], ["Yield to maturity", rate(one.ytm, 3)], ["Effective duration", num(one.eff_duration, 3)], ["Convexity", num(one.convexity, 1)], ["Spread over curve", bp(one.zspread, 1)], ["Unrealized gain", usdS(one.gain, 2)]]} /><Chart title={`Key-rate DV01 ${one.id}`} height={230} cats={r.krdv01.map((k) => k.tenor)} fmt={(x) => usd(x, 2)} series={[{ name: "Key-rate DV01", type: "bar", data: one.krdv01 }]} /></div></Panel>}
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Money coming in, by year" sub={`${pct(r.concentration.share, 0)} of all payments arrive in ${r.concentration.year}`}><Chart title="Cash flow by year" cats={r.calendar.map((c) => String(c.year))} fmt={(x) => usd(x)} series={[{ name: "Coupons", type: "bar", stack: "a", data: r.calendar.map((c) => c.coupon) }, { name: "Principal", type: "bar", stack: "a", data: r.calendar.map((c) => c.principal) }]} /></Panel>
            {adv && <><Panel title={<span className="flex items-center gap-1">Rate risk along the curve <Info term="krd" /></span>} sub="Loss from a 1 bp rise at one maturity"><Chart title="Key-rate DV01" cats={r.krdv01.map((k) => k.tenor)} fmt={(x) => usd(x, 2)} series={[{ name: "Key-rate DV01", type: "bar", data: r.krdv01.map((k) => k.v) }]} /></Panel>
            <Panel title="Value and risk by maturity" sub="Long bonds usually carry more risk than their share of value"><Chart title="Share of value and risk by maturity" cats={r.buckets.map((b) => b.bucket)} fmt={(x) => pct(x, 1)} series={[{ name: "Share of value", type: "bar", data: r.buckets.map((b) => b.value / r.value) }, { name: "Share of DV01", type: "bar", data: r.buckets.map((b) => b.dv01 / r.dv01) }]} /></Panel></>}
            <Panel title="If all yields shift together" sub="Full repricing"><Chart title="Portfolio sensitivity" x="value" xName="Shift, bp" fmt={(x) => usdS(x)} xFmt={(x) => bp(+x)} series={[{ name: "Gain or loss", data: r.sensitivity.bp.map((b, i) => [b, r.sensitivity.pnl[i]]) }]} /></Panel>
          </div>
          {adv && <Panel flush title="Where each bond's rate risk sits" sub="Dollars lost if one Treasury maturity rises 1 bp"><Table head={["Security", ...r.krdv01.map((k) => k.tenor), "Total"]} rows={r.holdings.map((x) => [x.id, ...x.krdv01.map((k) => num(Math.abs(k) < 0.005 ? 0 : k)), num(x.krdv01.reduce((a, k) => a + k, 0))])} foot={["Portfolio", ...r.krdv01.map((k) => num(Math.abs(k.v) < 0.005 ? 0 : k.v)), num(r.krdv01.reduce((a, k) => a + k.v, 0))]} /></Panel>}
          {adv && v && <Panel title="Past rate moves applied to today's holdings" sub={`${v.n.toLocaleString("en-US")} ${h}-day windows, ${day(v.from)} to ${day(v.to)}`} right={<Seg label="Horizon" value={h} onChange={setH} options={[["1", "1 day"], ["20", "20 days"]]} />}>
            <div className="mb-3"><Stats><Stat label="95% VaR" term="var" value={usd(v.var95)} /><Stat label="99% VaR" value={usd(v.var99)} /><Stat label="95% expected shortfall" term="es" value={usd(v.es95)} /><Stat label="99% expected shortfall" value={usd(v.es99)} /></Stats></div>
            <Chart title={`Distribution of ${h}-day gains and losses`} cats={v.counts.map((_, i) => Math.round((v.edges[i] + v.edges[i + 1]) / 2))} xFmt={(x) => usd(+x)} fmt={(x) => num(x, 0)} yName="Windows" series={[{ name: "Number of windows", type: "bar", data: v.counts }]} />
            <p className="mt-2 text-xs text-mute">{h === "20" && `Windows overlap; only about ${v.n_independent} are independent. `}{v.excluded > 0 && `${v.excluded.toLocaleString("en-US")} windows were skipped because a needed yield was not published. `}These figures describe the past, not the probability of future losses.</p>
          </Panel>}
          <How><p>Each payment is discounted on the Treasury curve of {day(r.asof)}, plus a spread if you gave a market price or spread:</p><Tex block>{"V=\\sum_j\\sum_i CF_{ij}\\,DF(t_{ij})\\,e^{-s_jt_{ij}}"}</Tex><p>DV01 = half the difference between values with all par yields 1 bp lower and 1 bp higher = {usd(r.dv01, 2)}. Effective duration = DV01 ÷ value × 10,000 = {usd(r.dv01, 2)} ÷ {usd(r.value)} × 10,000 = {num(r.eff_duration)}.</p><p>IRR is solved from the combined cash flows. It is not an average of the individual yields.</p></How>
        </div>}
      </>}
    </Page>
  );
}
