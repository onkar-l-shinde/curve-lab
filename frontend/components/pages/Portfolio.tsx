"use client";
import { useEffect, useRef, useState } from "react";
import Chart from "@/components/Chart";
import { DemoPicker } from "@/components/Pf";
import { Answer, Badge, Btn, Check, DateIn, How, Info, LongTable, Note, Num, Page, Pager, Panel, Results, Section, Seen, Seg, show, Select, Stat, Stats, Status, Table, Tex, Text, useAdv, useNarrow } from "@/components/ui";
import { useApi, useSettled } from "@/lib/api";
import { COLUMNS, download, holdingRows, importCsv, importRows, MAX_BYTES, toCsv, toHolding, type Rejected } from "@/lib/csv";
import { saveCsv, SEMI, VALUATION } from "@/lib/exports";
import { bp, day, num, pct, rate, tone, usd, usdS } from "@/lib/format";
import { findHoldings, PAGE, pageAt } from "@/lib/long";
import { combine, freeId, FULL, ignore, label, MAX_ROWS, principal, repeats, separate } from "@/lib/lots";
import { useApp } from "@/lib/store";
import { readXlsx } from "@/lib/xlsx";
import type { Holding, Meta, PortfolioRes } from "@/lib/types";

const blank = (today: string): Holding => ({ id: "", description: "", face: 10000, coupon: 4, maturity: `${+today.slice(0, 4) + 5}${today.slice(4, 8)}15`, freq: 2, zspread: 0 });

function Editor({ init, today, taken, onSave, onClose }: { init: Holding; today: string; taken: string[]; onSave: (h: Holding) => boolean; onClose: () => void }) {
  const [h, set] = useState(init), [err, setErr] = useState<string[]>([]);
  const up = (p: Partial<Holding>) => set({ ...h, ...p });
  const save = () => {
    const { holding, errors } = toHolding({ SecurityID: h.id, Description: h.description, FaceValue: String(h.face), CouponRate: String(h.coupon), MaturityDate: h.maturity, IssueDate: h.issue ?? "", PurchaseDate: h.purchase_date ?? "", PurchasePrice: String(h.purchase_price ?? ""), MarketPrice: String(h.market_price ?? ""), CouponFrequency: String(h.coupon ? h.freq || 2 : 0), ZSpread: String(h.zspread), LotID: h.lot ?? "" }, today);
    if (holding && taken.includes(label(holding).toLowerCase())) errors.push("Another position already uses this ID. To keep a separate purchase of the same security, give it a lot number");
    if (errors.length || !holding) setErr(errors); else if (!onSave(holding)) setErr([FULL.slice(0, -1)]);
  };
  return (
    <Panel title={init.id ? `Edit ${label(init)}` : "Add a security"}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Text label="Security ID" value={h.id} max={40} onChange={(id) => up({ id })} /><Text label="Description" value={h.description} onChange={(description) => up({ description })} />
        <Num label="Face value held" unit="$" value={h.face} min={0.01} onChange={(v) => v && up({ face: v })} hint="Total principal, not number of bonds" /><Num label="Annual coupon" unit="%" value={h.coupon} min={0} max={25} onChange={(v) => v !== null && up({ coupon: v })} />
        <DateIn label="Maturity" value={h.maturity} onChange={(maturity) => up({ maturity })} /><DateIn label="Issue date" optional value={h.issue ?? ""} onChange={(v) => up({ issue: v || null })} />
        <Num label="Market price" optional value={h.market_price} min={0.01} max={1000} onChange={(market_price) => up({ market_price })} hint="Clean, per 100. Blank = priced on the curve" /><Num label="Spread" unit="bp" value={h.zspread} min={-2000} max={10000} onChange={(v) => v !== null && up({ zspread: v })} hint="Ignored if a market price is given" />
        <DateIn label="Purchase date" optional value={h.purchase_date ?? ""} onChange={(v) => up({ purchase_date: v || null })} /><Num label="Purchase price" optional value={h.purchase_price} min={0.01} max={1000} onChange={(purchase_price) => up({ purchase_price })} hint="Clean, per 100" />
        <Select label="Coupons per year" value={h.freq || 2} onChange={(freq) => up({ freq })} options={[[2, "2 (Treasury)"], [1, "1"], [4, "4"], [12, "12"]]} /><Text label="Lot (optional)" value={h.lot ?? ""} max={20} onChange={(lot) => up({ lot })} />
      </div>
      {err.length > 0 && <div className="mt-3"><Note kind="error" lead="Not saved: ">{err.join(". ")}.</Note></div>}
      <div className="mt-3 flex gap-2"><Btn kind="primary" onClick={save}>Save security</Btn><Btn onClick={onClose}>Cancel</Btn></div>
    </Panel>
  );
}

/** The same security listed twice would be counted twice, so nothing is loaded until the visitor says what the rows mean. */
function Repeats({ list, title, onPick, onCancel }: { list: Holding[]; title: string; onPick: (h: Holding[], note: string, rows: number) => void; onCancel?: () => void }) {
  const g = repeats(list), extra = g.reduce((a, x) => a + x.rows.length - 1, 0), sum = combine(list), kept = ignore(list), lots = separate(list);
  const WHY = { identical: "Nothing: the rows are identical", terms: "Same bond, different amount, price or date", different: "Different coupon, maturity or payment dates" };
  const picks: [string, string, Holding[], () => void][] = [
    ["Combine positions", `Adds the face values. A purchase price becomes the average, weighted by face value.${sum.apart ? " Rows with different terms or prices stay as separate lots." : ""}`, sum.holdings, () => onPick(sum.holdings, sum.apart ? "Repeated securities were combined where their terms and prices match, and numbered as lots where they do not." : "Repeated securities were combined.", list.length)],
    ["Keep separate lots", "Counts every row, numbered as lot 1, lot 2 and so on.", lots, () => onPick(lots, "Repeated securities were numbered as separate lots.", list.length)],
    ["Ignore repeated rows", "Keeps the first row of each security and leaves out the rest.", kept, () => onPick(kept, `${extra} repeated row${extra === 1 ? " was" : "s were"} ignored.`, kept.length)]];
  return (
    <Panel title={title} sub="Choose what the repeated rows mean, so that nothing is counted twice by mistake" right={onCancel && <Btn small onClick={onCancel}>Cancel import</Btn>}>
      <div className="space-y-3"><div className="overflow-hidden rounded border border-line"><Table head={["Security", "Rows", "Face values", "What differs"]} rows={g.slice(0, 10).map((x) => [x.name, x.rows.length, x.rows.slice(0, 4).map((h) => usd(h.face)).join(" + ") + (x.rows.length > 4 ? " + …" : ""), WHY[x.same]])} /></div>{g.length > 10 && <p className="text-xs text-mute">and {g.length - 10} more repeated securities. Your choice applies to all {g.length}.</p>}
        <div className="grid gap-3 sm:grid-cols-3">{picks.map(([t, d, h, go]) => <div key={t} className="rounded border border-line p-3"><Btn onClick={go}>{t}</Btn><p className="mt-2 text-[13px]">{d}</p><p className="mt-1 text-xs text-mute">{h.length} position{h.length === 1 ? "" : "s"}, {usd(principal(h))} of principal in total</p></div>)}</div></div>
    </Panel>
  );
}

interface Find { q: string; page: number }
const START: Find = { q: "", page: 0 };
interface Rows { find: Find; onFind: (f: Find) => void; list: Holding[]; res?: PortfolioRes; sel?: string; onSel: (id: string) => void; onEdit: (h: Holding) => void; onCopy: (h: Holding) => void; onDelete: (h: Holding) => void }
/** Holdings with their results, or as entered while there are none. Wide screens get a table, phones a card for each security. Long portfolios get a search and pages. */
function HoldingRows({ find, onFind, list, res, sel, onSel, onEdit, onCopy, onDelete }: Rows) {
  const adv = useAdv(), narrow = useNarrow(), top = useRef<HTMLDivElement>(null);
  const hits = findHoldings(list, find.q), page = pageAt(find.page, hits.length), rows = hits.slice(page * PAGE, (page + 1) * PAGE);
  const pager = <Pager page={page} total={hits.length} what="holdings" onPage={(n) => { show(top.current, false); onFind({ ...find, page: n }); }} />;
  const d = list.length > PAGE ? 2 : 1; // one of many bonds is a small share, which one decimal would round to nothing
  const act = (h: Holding) => <span className="inline-flex gap-1 font-sans"><Btn small onClick={() => onEdit(h)}>Edit</Btn><Btn small onClick={() => onCopy(h)}>Duplicate</Btn><Btn small kind="danger" aria-label={`Delete ${label(h)}`} onClick={() => onDelete(h)}>Delete</Btn></span>;
  const facts = (h: Holding, i: number): [string, React.ReactNode][] => { const x = res?.holdings[i]; return [["Face", num(h.face, 0)], ["Coupon", rate(h.coupon, 3)], ["Maturity", day(h.maturity)], ...(x ? [["Clean price", num(x.clean_price, 3)], ["Yield", rate(x.ytm, 3)], ["Value", usd(x.value)], ["Weight", pct(x.weight, d)], ...(adv ? [["Duration", num(x.modified)], ["DV01", usd(x.dv01, 2)], ["Share of risk", pct(x.risk_share, d)], ["Priced from", <Badge key="b">{x.priced_from}</Badge>]] : [])] as [string, React.ReactNode][] : [])]; };
  const body = narrow ? <div className="divide-y divide-line">{rows.map((i) => { const h = list[i], x = res?.holdings[i]; return (
    <details key={label(h)} className="group"><summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden"><svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-mute transition-transform group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 3l5 5-5 5" /></svg><span className="min-w-0 flex-1"><b className="block truncate text-[13.5px] font-semibold">{label(h)}</b><span className="block truncate text-xs text-mute">{rate(h.coupon, 3)} due {day(h.maturity)}</span></span><span className="shrink-0 text-right font-mono text-[13px]">{x ? usd(x.value) : usd(h.face)}<span className="block text-xs text-mute">{x ? `${pct(x.weight, d)} of value` : "face value"}</span></span></summary>
      <div className="space-y-3 px-4 pb-4"><dl className="grid grid-cols-2 gap-x-4 gap-y-2">{facts(h, i).map(([k, v]) => <div key={k}><dt className="text-xs text-mute">{k}</dt><dd className="font-mono text-[13px]">{v}</dd></div>)}</dl>{h.description && <p className="text-xs text-mute">{h.description}</p>}{act(h)}</div></details>); })}</div>
    : <Table head={["Security", ...facts(list[0], 0).map(([k]) => k), ""]} rows={rows.map((i) => { const h = list[i], n = label(h); return [adv && res ? <button key="n" type="button" onClick={() => onSel(n)} aria-pressed={sel === n} className={`text-left ${sel === n ? "font-semibold text-accent" : "hover:text-accent"}`} title={h.description}>{n}</button> : <span key="n" title={h.description}>{n}</span>, ...facts(h, i).map(([, v]) => v), act(h)]; })} />;
  if (list.length <= PAGE && !find.q) return body;
  return <div ref={top} className="scroll-mt-20">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5"><input type="search" aria-label="Find a holding" placeholder="Find by name, coupon or maturity" value={find.q} onChange={(e) => onFind({ q: e.target.value, page: 0 })} className="w-72 max-w-full rounded border border-line2 bg-surface px-2.5 py-1.5 text-[13px] focus:border-accent" />{hits.length > PAGE ? pager : <span aria-live="polite" className="text-xs text-mute">{hits.length} of {list.length}</span>}</div>
    {rows.length ? body : <p className="px-4 py-6 text-[13px] text-mute">No holding matches &ldquo;{find.q}&rdquo;.</p>}
    {hits.length > PAGE && <div className="flex justify-end border-t border-line px-4 py-2.5">{pager}</div>}
  </div>;
}

interface Import { total: number; ok: number; fixed: number; dropped: number; note?: string }
/** Rows with mistakes shown at once. Each is a small form, so a file of them would be slow and endless. */
const SHOWN = 20;
const counted = (m: Import) => [`${m.ok + m.fixed} of ${m.total} rows loaded${m.fixed ? `, including ${m.fixed} you corrected` : ""}.`, m.dropped ? `${m.dropped} discarded.` : "", m.note ?? ""].filter(Boolean).join(" ");

export default function Portfolio() {
  const { holdings, name, demo, save, setHoldings, setSave } = useApp(), adv = useAdv(), [help, setHelp] = useState(false);
  const today = useApi<Meta>("meta").data?.last ?? "";
  const { data: r, error, loading, other, retry } = useApi<PortfolioRes>("portfolio", holdings.length ? { holdings } : null, 150);
  // Name, inputs and results change together: until the new results arrive, the old three stay as one covered set.
  const now = useSettled(loading, { holdings, name, demo }), title = now.demo ? `${now.name} (demonstration)` : now.name || "Your portfolio";
  // The security being edited is remembered itself, not by its position, so deleting or importing others cannot redirect the edit.
  const [edit, setEdit] = useState<{ of: Holding | null } | null>(null), [sel, setSel] = useState<string | null>(null), [h, setH] = useState("20");
  const [bad, setBad] = useState<{ lead?: string; text: string } | null>(null), [imp, setImp] = useState<Import | null>(null), [rej, setRej] = useState<Rejected[]>([]);
  const [wait, setWait] = useState<{ holdings: Holding[]; rejected: Rejected[]; name: string } | null>(null);
  const [find, setFind] = useState(START), file = useRef<HTMLInputElement>(null);
  const reset = () => { setBad(null); setImp(null); setRej([]); setWait(null); };
  useEffect(() => { if (demo) { setBad(null); setImp(null); setRej([]); setWait(null); setEdit(null); setFind(START); } }, [demo]);
  /** Every change goes through here, so the limit is checked before anything is replaced. */
  const put = (next: Holding[], as?: string) => { const ok = setHoldings(next, as); setBad(ok ? null : { text: FULL }); return ok; };
  /** A new security goes to the end, so its page is shown. */
  const add = (x: Holding) => { const ok = put([...holdings, x], holdings.length ? undefined : "My portfolio"); if (ok) setFind({ q: "", page: pageAt(Infinity, holdings.length + 1) }); return ok; };
  const accept = (list: Holding[], rejected: Rejected[], as: string, ok: number, note?: string) => {
    if (list.length && !put(list, as)) return;
    if (list.length) { setHelp(false); setEdit(null); setSel(null); setFind(START); }
    setWait(null); setRej(rejected);
    setImp({ total: ok + rejected.length, ok, fixed: 0, dropped: 0, note: !list.length && holdings.length ? "The portfolio below has not changed. Rows you correct are added to it." : note });
  };
  const load = async (f?: File) => {
    if (!f) return;
    reset();
    const no = (text: string) => setBad({ lead: "Could not load the file: ", text });
    const excel = /\.xlsx$/i.test(f.name);
    if (/\.(xls|xlsm|xlsb|numbers|ods|pdf)$/i.test(f.name)) { no("That file type cannot be read. In your spreadsheet, choose Save As and pick .xlsx or .csv."); return; }
    if (f.size > (excel ? 2 : 1) * MAX_BYTES) { no(`The file is larger than ${excel ? "1 MB" : "500 KB"}.`); return; }
    let x: ReturnType<typeof importCsv>;
    try { x = excel ? importRows(await readXlsx(await f.arrayBuffer()), today) : importCsv(await f.text(), today); } catch { no("That Excel file could not be read. It may be damaged or password-protected. Try saving it as .csv."); return; }
    if (x.fatal) { no(x.fatal); return; }
    const as = f.name.replace(/\.[a-z]+$/i, "").slice(0, 60);
    if (repeats(x.holdings).length) { setHelp(false); setWait({ ...x, name: as }); } else accept(x.holdings, x.rejected, as, x.holdings.length);
  };
  const check = (x: Rejected, i: number) => {
    const { holding, errors } = toHolding(x.raw, today);
    if (holding && holdings.some((q) => label(q).toLowerCase() === label(holding).toLowerCase())) errors.push("SecurityID is already in this portfolio. Enter a LotID to keep it as a separate purchase, or change the ID");
    if (errors.length || !holding) { setRej(rej.map((y, j) => (j === i ? { ...y, errors } : y))); return; }
    if (add(holding)) { setRej(rej.filter((_, j) => j !== i)); setImp((m) => m && { ...m, fixed: m.fixed + 1 }); }
  };
  const drop = (n: number, left: Rejected[]) => { setRej(left); setImp((m) => m && { ...m, dropped: m.dropped + n }); };
  const rowProps = { find, onFind: setFind, onSel: setSel, onEdit: (x: Holding) => setEdit({ of: x }), onDelete: (x: Holding) => put(holdings.filter((y) => y !== x), holdings.length === 1 ? "" : undefined),
    onCopy: (x: Holding) => add({ ...x, lot: undefined, id: freeId(holdings, (n) => { const t = n === 1 ? "-copy" : `-copy${n}`; return x.id.slice(0, 40 - t.length) + t; }) }) };
  const tpl = () => download("curvelab-template.csv", toCsv([[...COLUMNS], ["EXAMPLE-10Y", "Example note: replace this row", 25000, 4.25, "2024-11-15", "2034-11-15", "2024-12-02", 99.5, 2, "", 0, ""]]));
  const v = r?.var[h], one = r?.holdings.find((x) => x.id === sel) ?? r?.holdings[0];
  const loss100 = r ? r.sensitivity.pnl[r.sensitivity.bp.indexOf(100)] : 0;
  const editing = edit && (!edit.of || holdings.includes(edit.of)) ? edit : null, twice = !wait && repeats(holdings).length > 0;
  const about = { portfolio: title, compounding: SEMI, valuation: VALUATION };
  return (
    <Page title="Portfolio Lab" adds="duration, convexity, DV01, value at risk, and which bonds and maturities carry the risk" about={about} ask="What are my bonds worth, and how much could they lose if rates rise?" intro="Enter or import the bonds you own. Value, income and risk update as you edit." actions={<><Btn kind="primary" onClick={() => (holdings.length < MAX_ROWS ? setEdit({ of: null }) : setBad({ text: FULL }))}>Add security</Btn><Btn aria-expanded={help} onClick={() => setHelp(!help)}>Import holdings</Btn>{holdings.length > 0 && <><Btn onClick={() => saveCsv("curvelab-holdings.csv", "Holdings", holdingRows(holdings), { ...about, portfolio: demo ? `${name} (demonstration)` : name, valuation: "Holdings as entered; no calculated values", units: "FaceValue in US dollars of principal; CouponRate in percent a year; prices per 100 of face value; ZSpread in basis points" })}>Export holdings</Btn><Btn kind="danger" onClick={() => { setHoldings([], ""); setEdit(null); reset(); }}>Clear</Btn></>}</>}>
      <input ref={file} type="file" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Import holdings file" className="hidden" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
      {help && <Panel title="Import your holdings from a file" sub="Load a list of the bonds you own, instead of typing them in one at a time" right={<Btn small onClick={() => setHelp(false)}>Close</Btn>}>
        <div className="space-y-3 text-[13px]">
          <p className="max-w-[80ch]"><b>Which files work:</b> Excel (.xlsx) or CSV. Use one row per bond and put column names in the first row. PDFs, screenshots and older .xls files do not work.</p>
          <div className="overflow-hidden rounded border border-line"><Table head={["SecurityID", "FaceValue", "CouponRate", "MaturityDate"]} rows={[["My 10-year note", "25000", "4.25", "2034-11-15"], ["My 30-year bond", "10000", "4.5", "2054-11-15"]]} /></div>
          <ul className="max-w-[80ch] list-disc space-y-1 pl-5"><li><b>SecurityID:</b> any name or CUSIP you will recognize.</li><li><b>FaceValue:</b> total dollars of principal you own, not the number of bonds.</li><li><b>CouponRate:</b> the yearly rate in percent, so 4.25 means 4.25%.</li><li><b>MaturityDate:</b> 2034-11-15, 11/15/2034 (month first) or 15-Nov-2034.</li></ul>
          <p className="max-w-[80ch] text-mute">Optional columns: {COLUMNS.filter((c) => !["SecurityID", "FaceValue", "CouponRate", "MaturityDate"].includes(c)).join(", ")}. Other columns are ignored. Bond details are not looked up from a CUSIP, so the coupon and maturity are needed. Up to {MAX_ROWS} bonds. Rows with mistakes are listed so you can correct them.</p>
          <div className="flex flex-wrap items-center gap-2"><Btn kind="primary" onClick={() => file.current?.click()}>Choose a file</Btn><Btn onClick={tpl}>Download template</Btn>{holdings.length > 0 && <span className="text-xs text-warn">Importing replaces the {holdings.length} securities loaded now.</span>}</div>
        </div></Panel>}
      {bad && <Seen on={bad}>{bad.lead ? <Note kind="error" lead={bad.lead}>{bad.text}</Note> : <Note kind="warn">{bad.text}</Note>}</Seen>}{imp && <Note><span role="status">{counted(imp)}</span>{rej.length > 0 && ` ${rej.length} need${rej.length === 1 ? "s" : ""} attention below.`}</Note>}
      {wait && <Repeats list={wait.holdings} title="Some securities in this file appear more than once" onCancel={() => setWait(null)} onPick={(list, note, ok) => { const left = wait.holdings.length - ok; accept(list, wait.rejected, wait.name, ok, note); if (left) setImp((m) => m && { ...m, total: m.total + left }); }} />}
      {twice && <Repeats list={holdings} title="Some securities in this portfolio appear more than once" onPick={(list) => put(list)} />}
      {rej.length > 0 && <Panel title="Rows that could not be loaded" sub="Correct the values and add them, or discard them" right={<Btn small onClick={() => drop(rej.length, [])}>Discard all</Btn>}>
        <div className="space-y-4">{rej.slice(0, SHOWN).map((x, i) => <div key={x.line} className="border-b border-line pb-3 last:border-0"><p className="mb-2 text-[13px]"><b>Line {x.line}:</b> <span className="text-neg">{x.errors.join("; ")}</span></p>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{["SecurityID", "FaceValue", "CouponRate", "MaturityDate", "CouponFrequency", "MarketPrice", ...(x.raw.LotID || x.errors.some((q) => q.includes("LotID")) ? ["LotID"] : [])].map((k) => <Text key={k} label={k} value={x.raw[k] ?? ""} onChange={(val) => setRej(rej.map((q, j) => (j === i ? { ...q, raw: { ...q.raw, [k]: val } } : q)))} />)}</div>
          <div className="mt-2 flex gap-2"><Btn small onClick={() => check(x, i)}>Check and add</Btn><Btn small aria-label={`Discard line ${x.line}`} onClick={() => drop(1, rej.filter((_, j) => j !== i))}>Discard</Btn></div></div>)}{rej.length > SHOWN && <p className="text-[13px] text-mute">Showing the first {SHOWN} of {rej.length}. The next ones appear as you correct or discard these. If many rows have the same mistake, it is quicker to fix the file and import it again.</p>}</div>
      </Panel>}
      {editing && today && <Seen on={edit}><Editor key={editing.of ? label(editing.of) : ""} today={today} init={editing.of ?? blank(today)} taken={holdings.filter((x) => x !== editing.of).map((x) => label(x).toLowerCase())} onClose={() => setEdit(null)} onSave={(x) => { const ok = editing.of ? put(holdings.map((y) => (y === editing.of ? x : y))) : add(x); if (ok) setEdit(null); return ok; }} /></Seen>}
      {!holdings.length ? <Panel title="No holdings yet" sub="Add a security, import a file, or start from an example"><DemoPicker /></Panel> : <>
        <div className="flex flex-wrap items-center justify-between gap-3"><DemoPicker compact /><Check label="Save this portfolio in this browser" checked={save} onChange={setSave} /></div>
        {error && <Status loading={false} error={error} retry={retry} />}{!r && <Status loading={loading} />}
        {!r && <Panel title="Holdings" flush sub={error ? "As entered. Edit or delete the security named above to continue" : "As entered. Values appear when the calculation finishes"}><HoldingRows list={holdings} {...rowProps} /></Panel>}
        {r && <Results busy={loading} other={other}>
          <Answer>{now.demo ? `The ${title}` : title} is worth <b>{usd(r.value)}</b>. If every Treasury yield rose by one percentage point, it would {loss100 < 0 ? "lose" : "gain"} about <b className={tone(loss100)}>{usd(Math.abs(loss100))}</b> ({pct(Math.abs(loss100) / r.value, 1)}). It pays {usd(r.coupon_12m)} in coupons over the next 12 months.</Answer>
          <Stats><Stat label="Market value" value={usd(r.value)} sub={`incl. ${usd(r.accrued)} accrued`} /><Stat label="Principal" value={usd(r.principal)} sub="Repaid at maturity" />{!adv && <Stat label="Coupons, next 12 months" value={usd(r.coupon_12m)} />}<Stat label="Portfolio IRR" term="irr" value={rate(r.irr, 3)} />{adv && <><Stat label="Effective duration" term="effective" value={num(r.eff_duration)} sub={`Modified ${num(r.modified)}`} /><Stat label="Convexity" term="convexity" value={num(r.convexity, 1)} /><Stat label="DV01" term="dv01" value={usd(r.dv01, 2)} /></>}<Stat label="Average maturity" term="wam" value={`${num(r.wam)} yrs`} />{r.gain !== null && <Stat label="Unrealized gain" value={usdS(r.gain)} cls={tone(r.gain)} sub={r.cost_coverage < 1 ? `Only ${pct(r.cost_coverage, 0)} of holdings have a cost` : `Cost ${usd(r.cost)}`} />}</Stats>
          <Section title="Why this value and this risk?" sub="What you own, when it pays, and which bonds and maturities carry the risk" />
          <Panel title="Holdings" flush sub={`Valued on the Treasury curve of ${day(r.asof)}${adv ? ". Select a security for detail" : ""}`}>
            <HoldingRows list={now.holdings} res={r} sel={one?.id} {...rowProps} />
          </Panel>
          {adv && one && <Seen on={sel}><Panel title={`${one.id}: security detail`} sub={one.description}><div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]"><Table head={["Measure", "Value"]} rows={[["Market value", usd(one.value, 2)], ["Accrued interest", usd(one.accrued, 2)], ["Yield to maturity", rate(one.ytm, 3)], ["Effective duration", num(one.eff_duration, 3)], ["Convexity", num(one.convexity, 1)], ["Spread over curve", bp(one.zspread, 1)], ["Unrealized gain", usdS(one.gain, 2)]]} /><Chart title={`Key-rate DV01 ${one.id}`} height={230} cats={r.krdv01.map((k) => k.tenor)} fmt={(x) => usd(x, 2)} series={[{ name: "Key-rate DV01", type: "bar", data: one.krdv01 }]} /></div></Panel></Seen>}
          <div className={adv ? "grid gap-4 lg:grid-cols-2" : ""}>
            <Panel title="Money coming in, by year" sub={`${pct(r.concentration.share, 0)} of all payments arrive in ${r.concentration.year}`}><Chart title="Cash flow by year" cats={r.calendar.map((c) => String(c.year))} fmt={(x) => usd(x)} series={[{ name: "Coupons", type: "bar", stack: "a", data: r.calendar.map((c) => c.coupon) }, { name: "Principal", type: "bar", stack: "a", data: r.calendar.map((c) => c.principal) }]} /></Panel>
            {adv && <><Panel title={<span className="flex items-center gap-1">Rate risk along the curve <Info term="krd" /></span>} sub="Loss from a 1 bp rise at one maturity"><Chart title="Key-rate DV01" cats={r.krdv01.map((k) => k.tenor)} fmt={(x) => usd(x, 2)} series={[{ name: "Key-rate DV01", type: "bar", data: r.krdv01.map((k) => k.v) }]} /></Panel>
            <Panel title="Value and risk by maturity" sub="Long bonds usually carry more risk than their share of value"><Chart title="Share of value and risk by maturity" cats={r.buckets.map((b) => b.bucket)} fmt={(x) => pct(x, 1)} series={[{ name: "Share of value", type: "bar", data: r.buckets.map((b) => b.value / r.value) }, { name: "Share of DV01", type: "bar", data: r.buckets.map((b) => b.dv01 / r.dv01) }]} /></Panel></>}
          </div>
          {adv && <Panel flush title="Where each bond's rate risk sits" sub="Dollars lost if one Treasury maturity rises 1 bp"><LongTable what="risk by bond" head={["Security", ...r.krdv01.map((k) => k.tenor), "Total"]} list={r.holdings} row={(x) => [x.id, ...x.krdv01.map((k) => num(Math.abs(k) < 0.005 ? 0 : k)), num(x.krdv01.reduce((a, k) => a + k, 0))]} foot={["Portfolio", ...r.krdv01.map((k) => num(Math.abs(k.v) < 0.005 ? 0 : k.v)), num(r.krdv01.reduce((a, k) => a + k.v, 0))]} /></Panel>}
          <Section title="What if rates change?" sub="The same holdings, repriced after a move in yields" />
          <div className={adv && v ? "grid items-start gap-4 lg:grid-cols-2" : ""}>
            <Panel title="If all yields shift together" sub="Full repricing"><Chart title="Portfolio sensitivity" x="value" xName="Shift, bp" fmt={(x) => usdS(x)} xFmt={(x) => bp(+x)} series={[{ name: "Gain or loss", data: r.sensitivity.bp.map((b, i) => [b, r.sensitivity.pnl[i]]) }]} /></Panel>
          {adv && v && <Panel title="Past rate moves applied to today's holdings" sub={`${v.n.toLocaleString("en-US")} ${h}-day windows, ${day(v.from)} to ${day(v.to)}`} right={<Seg label="Horizon" value={h} onChange={setH} options={[["1", "1 day"], ["20", "20 days"]]} />}>
            <div className="mb-3"><Stats><Stat label="95% VaR" term="var" value={usd(v.var95)} /><Stat label="99% VaR" value={usd(v.var99)} /><Stat label="95% expected shortfall" term="es" value={usd(v.es95)} /><Stat label="99% expected shortfall" value={usd(v.es99)} /></Stats></div>
            <Chart title={`Distribution of ${h}-day gains and losses`} cats={v.counts.map((_, i) => Math.round((v.edges[i] + v.edges[i + 1]) / 2))} xFmt={(x) => usd(+x)} fmt={(x) => num(x, 0)} yName="Windows" series={[{ name: "Number of windows", type: "bar", data: v.counts }]} />
            <p className="mt-2 text-xs text-mute">{h === "20" && `Windows overlap; only about ${v.n_independent} are independent. `}{v.excluded > 0 && `${v.excluded.toLocaleString("en-US")} windows were skipped because ${v.excluded_why}. `}These figures describe the past, not the probability of future losses.</p>
          </Panel>}
          </div>
          <How><p>Each payment is discounted on the Treasury curve of {day(r.asof)}, plus a spread if you gave a market price or spread:</p><Tex block>{"V=\\sum_j\\sum_i CF_{ij}\\,DF(t_{ij})\\,e^{-s_jt_{ij}}"}</Tex><p>DV01 = half the difference between values with all par yields 1 bp lower and 1 bp higher = {usd(r.dv01, 2)}. Effective duration = DV01 ÷ value × 10,000 = {usd(r.dv01, 2)} ÷ {usd(r.value)} × 10,000 = {num(r.eff_duration)}.</p><p>IRR is solved from the combined cash flows. It is not an average of the individual yields.</p></How>
        </Results>}
      </>}
    </Page>
  );
}
