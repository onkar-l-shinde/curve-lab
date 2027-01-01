"use client";
import katex from "katex";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { TERMS } from "@/lib/glossary";
import { useEngine } from "@/lib/engine";
import { AboutPage, type About } from "@/lib/exports";
import { PAGE, pageAt } from "@/lib/long";
import { useApp } from "@/lib/store";

export const Tex = ({ children, block }: { children: string; block?: boolean }) => (
  <span dangerouslySetInnerHTML={{ __html: katex.renderToString(children, { displayMode: block, throwOnError: false }) }} />
);

/** Says which view is showing and what the other one changes. */
export function ViewBar({ adds }: { adds: string }) {
  const { mode, setMode } = useApp(), adv = mode === "advanced";
  return <div className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3.5 py-2 text-[13px] ${adv ? "border-accent/40 bg-tint" : "border-line bg-sunken"}`}><span>{adv ? <><b className="font-semibold">Advanced view.</b> Includes {adds}.</> : <><b className="font-semibold">Standard view.</b> Advanced adds {adds}.</>}</span><Btn small onClick={() => setMode(adv ? "standard" : "advanced")}>{adv ? "Back to Standard" : "Show Advanced"}</Btn></div>;
}

/** Every tool reads in the same order: the question, the answer, why, and what would change it. `about` goes into the page's CSV files. */
export function Page({ title, ask, intro, actions, adds, about, children }: { title: string; ask?: ReactNode; intro?: ReactNode; actions?: ReactNode; adds?: string; about?: About; children: ReactNode }) {
  return (
    <AboutPage.Provider value={about ?? {}}>
    <div className="mx-auto max-w-[1400px] px-4 py-5 lg:px-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-xl font-semibold tracking-tight">{title}</h1>{ask && <p className="mt-0.5 max-w-[75ch] text-[15px]">{ask}</p>}{intro && <p className="mt-0.5 max-w-[75ch] text-mute">{intro}</p>}</div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="space-y-4">{adds && <ViewBar adds={adds} />}{children}</div>
    </div>
    </AboutPage.Provider>
  );
}

export function Panel({ title, sub, right, children, className = "", flush }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`min-w-0 rounded border border-line bg-surface ${className}`}>
      {title && (
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="min-w-0"><h2 className="text-[13.5px] font-semibold">{title}</h2>{sub && <p className="text-xs text-mute">{sub}</p>}</div>
          {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
        </div>
      )}
      <div className={flush ? "" : "p-4"}>{children}</div>
    </section>
  );
}

export function Btn({ kind = "plain", small, ...p }: { kind?: "primary" | "plain" | "danger"; small?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const k = { primary: "bg-accent text-on-accent border-accent font-medium hover:opacity-90", plain: "bg-surface border-line2 hover:bg-sunken", danger: "bg-surface border-line2 text-neg hover:bg-sunken" }[kind];
  return <button type="button" {...p} className={`rounded border whitespace-nowrap ${small ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-[13px]"} ${k} ${p.className ?? ""}`} />;
}

export function Seg<T extends string | number>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap rounded border border-line2 bg-surface p-0.5">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={`rounded-sm px-2 py-0.5 text-xs ${v === value ? "bg-tint font-semibold text-accent" : "text-mute hover:text-ink"}`}>{l}</button>
      ))}
    </div>
  );
}

const box = "w-full rounded border border-line2 bg-surface px-2.5 py-1.5 text-[13px] focus:border-accent";
export function Field({ label, hint, children, term }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode; term?: string }) {
  const id = useId();
  return (
    <div className="min-w-0"><div className="mb-1 flex items-center gap-1 text-xs font-medium text-mute"><label htmlFor={id}>{label}</label>{term && <Info term={term} />}</div>{children(id)}{hint && <p className="mt-1 text-xs text-mute">{hint}</p>}</div>
  );
}
export function Num({ label, value, onChange, unit, hint, optional, term, min, max }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; unit?: string; hint?: ReactNode; optional?: boolean; term?: string; min?: number; max?: number }) {
  const [s, set] = useState(value?.toString() ?? "");
  // `prop` is the value last given by the page, `out` the one last typed. A change that was not typed here replaces the text in the same
  // paint: an effect would leave the old number in the box for a moment, and a fast typist would add to it.
  const [m, mark] = useState({ prop: value, out: value });
  if (!Object.is(value, m.prop)) { mark({ prop: value, out: value }); if (!Object.is(value, m.out)) set(value === null || value === undefined ? "" : String(value)); }
  const n = Number(s.replace(/[,$%\s]/g, ""));
  const bad = s.trim() === "" ? !optional && value !== null && value !== undefined : !Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max);
  return (
    <Field label={label + (optional ? " (optional)" : "")} hint={bad && s.trim() !== "" ? <span className="text-neg">Enter a number{min !== undefined && max !== undefined ? ` from ${min} to ${max}` : min !== undefined ? ` of at least ${min}` : ""}</span> : hint} term={term}>
      {(id) => (
        <div className="relative">
          <input id={id} inputMode="decimal" autoComplete="off" value={s} aria-invalid={bad} className={`${box} font-mono ${unit ? "pr-10" : ""} ${bad ? "border-neg" : ""}`}
            onChange={(e) => { const t = e.target.value; set(t); const v = Number(t.replace(/[,$%\s]/g, "")); const out = t.trim() === "" ? null : v; if (out === null ? optional : Number.isFinite(v) && (min === undefined || v >= min) && (max === undefined || v <= max)) { mark((x) => ({ ...x, out })); onChange(out); } }} />
          {unit && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-mute">{unit}</span>}
        </div>
      )}
    </Field>
  );
}
export const DateIn = ({ label, value, onChange, min, max, optional, hint }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; optional?: boolean; hint?: ReactNode }) => (
  <Field label={label + (optional ? " (optional)" : "")} hint={hint}>{(id) => <input id={id} type="date" value={value} min={min} max={max} onChange={(e) => (e.target.value || optional) && onChange(e.target.value)} className={`${box} font-mono`} />}</Field>
);
export const Text = ({ label, value, onChange, max = 120 }: { label: string; value: string; onChange: (v: string) => void; max?: number }) => (
  <Field label={label}>{(id) => <input id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className={box} />}</Field>
);
export function Select<T extends string | number>({ label, value, onChange, options, hint }: { label: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; hint?: ReactNode }) {
  return <Field label={label} hint={hint}>{(id) => <select id={id} value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])} className={box}>{options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}</select>}</Field>;
}
export const Check = ({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (b: boolean) => void }) => (
  <label className="inline-flex items-center gap-2 text-[13px]"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--accent)]" />{label}</label>
);

/** Clickable explanation. A native dialog (focus handling, Escape) in a portal, so it is valid inside any element. */
export function Info({ term }: { term: string }) {
  const t = TERMS[term], ref = useRef<HTMLDialogElement>(null), [open, setOpen] = useState(false);
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  if (!t) return null;
  return (
    <>
      <button type="button" aria-label={`What is ${t.name}?`} onClick={(e) => { e.preventDefault(); setOpen(true); }} className="inline-grid size-4 shrink-0 place-items-center rounded-full border border-line2 text-[10px] leading-none text-mute hover:border-accent hover:text-accent">?</button>
      {open && createPortal(<dialog ref={ref} aria-label={t.name} onClose={() => setOpen(false)} onClick={(e) => e.target === ref.current && ref.current?.close()} className="m-auto w-[min(92vw,480px)] rounded border border-line2 bg-surface p-0 text-left font-sans text-sm font-normal whitespace-normal text-ink backdrop:bg-black/40">
        <div className="p-5"><h3 className="mb-2 text-base font-semibold">{t.name}</h3><p>{t.plain}</p><div className="my-3 rounded bg-sunken px-3 py-1"><Tex block>{t.tex}</Tex></div>{t.note && <p className="text-xs text-mute">{t.note}</p>}
          <div className="mt-3 flex items-center justify-between"><Link href="/methodology/#glossary" onClick={() => ref.current?.close()} className="text-xs text-accent underline">All terms</Link><Btn onClick={() => ref.current?.close()}>Close</Btn></div></div>
      </dialog>, document.body)}
    </>
  );
}

export const Stat = ({ label, value, sub, term, cls = "" }: { label: string; value: ReactNode; sub?: ReactNode; term?: string; cls?: string }) => (
  <div className="min-w-0 bg-surface px-4 py-3 shadow-[0_0_0_1px_var(--line)]"><div className="flex items-center gap-1 text-xs text-mute">{label}{term && <Info term={term} />}</div><div className={`mt-0.5 truncate font-mono text-[17px] font-medium ${cls}`}>{value}</div>{sub && <div className="text-xs text-mute">{sub}</div>}</div>
);
export const Stats = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-px overflow-hidden rounded border border-line bg-surface">{children}</div>;

export const Note = ({ children, kind = "info", lead = "Could not calculate: " }: { children: ReactNode; kind?: "info" | "warn" | "error"; lead?: string }) => (
  <div role={kind === "error" ? "alert" : undefined} className={`rounded border px-3.5 py-2.5 text-[13px] ${kind === "info" ? "border-line bg-sunken" : kind === "warn" ? "border-warn/40 bg-warnbg" : "border-neg/50 bg-surface"}`}>
    {kind !== "info" && <strong className={kind === "warn" ? "text-warn" : "text-neg"}>{kind === "warn" ? "Note: " : lead}</strong>}{children}
  </div>
);
/** The page's answer in a sentence or two, built from calculated values, before any detail. */
export const Answer = ({ children }: { children: ReactNode }) => (
  <section aria-label="Answer" className="rounded border border-accent/40 bg-surface px-4 py-3"><p className="text-xs font-semibold text-accent">Answer</p><div className="mt-0.5 max-w-[80ch] text-[17px] leading-relaxed">{children}</div></section>
);
/** Heading for the "why" and "what if" parts of a page. */
export const Section = ({ title, sub }: { title: string; sub?: ReactNode }) => <div className="pt-2"><h2 className="text-[16px] font-semibold tracking-tight">{title}</h2>{sub && <p className="max-w-[80ch] text-[13px] text-mute">{sub}</p>}</div>;
/** A supporting finding built from calculated values. */
export const Finding = ({ children }: { children: ReactNode }) => <p className="max-w-[80ch] text-[15px] leading-relaxed">{children}</p>;
export const Badge = ({ children, kind = "mute" }: { children: ReactNode; kind?: "mute" | "ok" | "bad" | "warn" }) => (
  <span className={`inline-flex items-center rounded-sm border px-1.5 py-px font-sans text-[11px] font-medium whitespace-nowrap ${{ mute: "border-line2 text-mute", ok: "border-pos/50 text-pos", bad: "border-neg/50 text-neg", warn: "border-warn/50 text-warn" }[kind]}`}>{children}</span>
);
export const Pass = ({ ok }: { ok: boolean }) => <Badge kind={ok ? "ok" : "bad"}>{ok ? "✓ Pass" : "✕ Fail"}</Badge>;

/** What the visitor is waiting for, in words. */
function useProgress(what: string) {
  const { got, total, starting, wait } = useEngine();
  return !wait ? `${what}…` : starting ? "Starting the calculator, a few more seconds…" : total ? `Getting the calculator ready (${Math.min(99, Math.round((got / total) * 100))}% of ${Math.round(total / 1e6)} MB)…` : `${what}…`;
}
const Spin = () => <span aria-hidden className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-line2 border-t-accent" />;

/** Covers results that no longer match what is entered: unreadable, not clickable and not exportable until the new ones replace them all at once. */
export function Results({ busy, other, what = "Updating the results", className = "space-y-4", children }: { busy: boolean; other?: boolean; what?: string; className?: string; children: ReactNode }) {
  const text = useProgress(what);
  return (
    <div className="relative">
      {busy && <div role="status" data-wait={other ? "portfolio" : "settings"} className="pointer-events-none sticky top-28 z-20 flex h-0 justify-center"><span className="mt-4 inline-flex h-fit items-center gap-2 rounded border border-line2 bg-surface px-3 py-2 text-[13px] shadow-lg"><Spin />{text}</span></div>}
      <div inert={busy} aria-busy={busy} data-stale={busy ? (other ? "portfolio" : "settings") : undefined} className={className}>{children}</div>
    </div>
  );
}
export function Status({ loading, error, retry, what = "Calculating" }: { loading: boolean; error?: string; retry?: () => void; what?: string }) {
  const text = useProgress(what);
  if (error) return <Note kind="error">{error}{retry && <> <button className="text-accent underline" onClick={retry}>Try again</button></>}</Note>;
  return loading ? <div role="status" className="flex items-center gap-2 text-[13px] text-mute"><Spin />{text}</div> : null;
}
export const Table = ({ head, rows, foot }: { head: ReactNode[]; rows: ReactNode[][]; foot?: ReactNode[] }) => (
  <div className="overflow-x-auto"><table className="t"><thead><tr>{head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
    {foot && <tfoot><tr className="font-semibold">{foot.map((c, j) => <td key={j}>{c}</td>)}</tr></tfoot>}</table></div>
);
/** Moves through a long list, or nothing when it fits on one page. */
export const Pager = ({ page, total, what, onPage }: { page: number; total: number; what: string; onPage: (p: number) => void }) => total <= PAGE ? null : (
  <nav aria-label={`Pages of ${what}`} className="flex items-center gap-2 text-xs text-mute"><span aria-live="polite">{page * PAGE + 1} to {Math.min(total, (page + 1) * PAGE)} of {total}</span><Btn small disabled={!page} onClick={() => onPage(page - 1)}>Previous</Btn><Btn small disabled={(page + 1) * PAGE >= total} onClick={() => onPage(page + 1)}>Next</Btn></nav>
);
/** Brings something into view if it is not fully on screen. The header stays on top of the page, hence the margin. */
export const show = (el: HTMLElement | null, whole = true) => { const b = el?.getBoundingClientRect(); if (b && (b.top < 60 || (whole && b.bottom > innerHeight))) el!.scrollIntoView({ block: "start" }); };
/** Shows its content to the visitor when `on` changes, for something opened by a button further down the page. */
export function Seen({ on, children }: { on: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (on) show(ref.current); }, [on]);
  return <div ref={ref} className="scroll-mt-20">{children}</div>;
}
/** A table with a row for each security. Only the rows on the current page are built. */
export function LongTable<T>({ list, row, what, head, foot }: { list: T[]; row: (x: T) => ReactNode[]; what: string; head: ReactNode[]; foot?: ReactNode[] }) {
  const [p, set] = useState(0), ref = useRef<HTMLDivElement>(null), page = pageAt(p, list.length);
  return <div ref={ref} className="scroll-mt-20"><Table head={head} foot={foot} rows={list.slice(page * PAGE, (page + 1) * PAGE).map(row)} />{list.length > PAGE && <div className="flex justify-end px-4 py-2.5"><Pager page={page} total={list.length} what={what} onPage={(n) => { show(ref.current, false); set(n); }} /></div>}</div>;
}
/** Expandable calculation trace: inputs, formula, substituted values, result, assumptions. */
export function How({ children, title = "How was this calculated?" }: { children: ReactNode; title?: string }) {
  return <details className="rounded border border-line bg-surface"><summary className="px-4 py-2.5 text-[13px] font-medium text-accent">{title}</summary><div className="space-y-2 border-t border-line px-4 py-3 text-[13px]">{children}</div></details>;
}
/** True on phone-sized screens, where wide tables become cards. */
export const useNarrow = () => useSyncExternalStore((f) => { const m = matchMedia("(max-width: 639px)"); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => matchMedia("(max-width: 639px)").matches, () => false);
export const useAdv = () => useApp((s) => s.mode) === "advanced";
export const Adv = ({ children }: { children: ReactNode }) => (useApp((s) => s.mode) === "advanced" ? <>{children}</> : null);
