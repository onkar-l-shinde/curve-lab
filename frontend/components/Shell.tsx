"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { call, raw, useApi } from "@/lib/api";
import { download, holdingRows } from "@/lib/csv";
import { useEngine, warmUp } from "@/lib/engine";
import { facts, saveCsv } from "@/lib/exports";
import { BROWSER } from "@/lib/mode";
import { day, pct, usd } from "@/lib/format";
import { inDollars, isStart } from "@/lib/loss";
import { stressBody, useApp } from "@/lib/store";
import type { Meta, PortfolioRes } from "@/lib/types";
import { Btn, Seg } from "./ui";

/** A strip under the header while a calculation waits for the engine. It takes its own space, so it never covers the page. */
function Loading() {
  const { got, total, wait } = useEngine();
  if (!total || !wait) return null;
  const p = Math.min(99, Math.round((got / total) * 100));
  return <div role="progressbar" aria-label="Getting the calculator ready" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} className="relative border-t border-line bg-tint px-4 py-1.5 text-xs"><b className="font-medium">Getting the calculator ready: {p}%</b><span className="text-mute"> of {Math.round(total / 1e6)} MB<span className="hidden sm:inline">, usually needed only once. It runs on your device, so your numbers stay here</span>.</span><div className="absolute inset-x-0 bottom-0 h-0.5 bg-sunken"><div className="h-0.5 bg-accent" style={{ width: `${p}%` }} /></div></div>;
}

/** Pages where visitors enter their own numbers, which the ready-made answers cannot cover. */
const TOOLS = ["/bond/", "/portfolio/", "/reverse/", "/history/", "/hedging/"];
/** Fetch the engine quietly: a few seconds after a tool opens on a computer, unless its connection is slow or saving data; on phones only once a field is used. */
function useWarmUp(path: string) {
  useEffect(() => {
    if (!BROWSER) return;
    const c = (navigator as { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection;
    const fast = !matchMedia("(pointer: coarse)").matches && (!c || (!c.saveData && c.effectiveType === "4g" && c.type !== "cellular"));
    const use = (e: FocusEvent) => { if ((e.target as Element).matches?.("main input:not([type=range],[type=checkbox])")) warmUp(); };
    document.addEventListener("focusin", use);
    const id = fast && TOOLS.some((t) => path.startsWith(t.slice(0, -1))) ? setTimeout(warmUp, 4000) : undefined;
    return () => { clearTimeout(id); document.removeEventListener("focusin", use); };
  }, [path]);
}

const NAV = [["/", "Overview"], ["/curves/", "Yield Curves"], ["/fed/", "Fed Policy"], ["/bond/", "Bond Pricer"], ["/portfolio/", "Portfolio Lab"], ["/reverse/", "Reverse Stress Test"], ["/history/", "Historical Simulator"], ["/attribution/", "Risk Attribution"], ["/hedging/", "Hedging & Optimization"], ["/forwards/", "Forward Rate Research"], ["/validation/", "Check the Math"], ["/methodology/", "Methodology"]] as const;

function Logo() {
  return <Link href="/" className="flex items-center gap-2.5 whitespace-nowrap"><svg viewBox="0 0 28 28" className="size-7" aria-hidden><rect width="28" height="28" rx="4" fill="var(--accent)" /><path d="M5 21C9 11 14 8.5 23 7.5" fill="none" stroke="var(--on-accent)" strokeWidth="2.4" strokeLinecap="round" /><path d="M5 21h18" stroke="var(--on-accent)" strokeWidth="1.2" opacity=".6" /></svg><span className="text-[15px] font-semibold tracking-tight">Curve Lab</span></Link>;
}

function Export() {
  const app = useApp(), { holdings, name, demo, loss } = app;
  const [half, setHalf] = useState<number | null>(null), [msg, set] = useState(""), ref = useRef<HTMLDetailsElement>(null);
  const run = async (f: () => Promise<void>) => { set("Preparing file…"); try { await f(); set(""); if (ref.current) ref.current.open = false; } catch (e) { set((e as Error).message); } };
  // Safari does not focus a clicked button, so losing focus to nothing must not close the menu.
  useEffect(() => {
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && ref.current?.open) { ref.current.open = false; ref.current.querySelector("summary")?.focus(); } };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, []);
  const item = "block w-full px-3 py-1.5 text-left text-[13px] hover:bg-sunken disabled:hover:bg-transparent";
  const none = !holdings.length;
  const as = demo ? `${name} (demonstration)` : name;
  // A question about one portfolio or loss must not be answered for another.
  useEffect(() => { setHalf(null); set(""); }, [holdings, loss]);
  /** The report tests the loss entered on the site. If that loss is impossible, ask; never replace it silently. */
  const pdf = (approved?: number) => run(async () => {
    setHalf(null);
    let target = approved;
    if (target === undefined) { const v = (await call<PortfolioRes>("portfolio", { holdings })).value; target = inDollars(loss, v)!; if (!(target > 0 && target < v)) { setHalf(v); throw new Error(""); } }
    download("curvelab-risk-report.pdf", await (await raw("report.pdf", { ...stressBody(app, target), name: as.slice(0, 80), target_source: approved ? "half" : isStart(loss) ? "start" : "entered" })).blob());
  });
  return (
    <details ref={ref} className="relative" onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
      <summary className="list-none rounded border border-line2 px-2.5 py-1 text-xs hover:bg-sunken [&::-webkit-details-marker]:hidden">Export</summary>
      <div className="absolute right-0 z-40 mt-1 w-72 rounded border border-line2 bg-surface py-1 shadow-lg">
        <button type="button" className={item} disabled={none} onClick={() => pdf()}>Portfolio risk report (PDF)</button>
        {half !== null && <div role="alert" className="mx-3 my-1.5 space-y-2 rounded border border-warn/40 bg-warnbg p-2.5 text-xs">
          <p>Your loss to test, <b>{usd(inDollars(loss, half))}</b>, is {pct(inDollars(loss, half)! / half, 0)} of this portfolio&apos;s value of {usd(half)}. A loss must be below the value, so it cannot be used in the report.</p>
          <div className="flex flex-col items-start gap-1.5"><Btn small onClick={() => pdf(Math.round(half * 50) / 100)}>Use half the portfolio, {usd(half / 2)}</Btn><Link href="/reverse/" className="text-accent underline" onClick={() => { if (ref.current) ref.current.open = false; }}>Change the loss to test</Link></div></div>}
        <button type="button" className={item} disabled={none} onClick={() => saveCsv("curvelab-portfolio.csv", "Holdings", holdingRows(holdings), { portfolio: as, valuation: "Holdings as entered; no calculated values", units: "FaceValue in US dollars of principal; CouponRate in percent a year; prices per 100 of face value; ZSpread in basis points" })}>Holdings (CSV)</button>
        <button type="button" className={item} onClick={() => run(async () => download("curvelab-treasury-par-yields.csv", await (await raw("download/par-yields.csv")).blob()))}>Treasury par yields since 1990 (CSV)</button>
        <p role="status" className="px-3 pt-1 text-xs text-mute">{msg || (none ? "Load a portfolio to export its report." : "Each chart also has its own CSV, PNG and SVG links.")}</p>
      </div>
    </details>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname(), app = useApp();
  const [open, setOpen] = useState(false);
  const { data: m, error } = useApi<Meta>("meta");
  if (m) { facts.model = m.model; facts.last = m.last; }
  useWarmUp(path);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { app.init(); }, []);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, []);
  const warn = error || m?.stale || m?.refresh_error;
  const links = NAV.map(([h, l]) => { const on = h === "/" ? path === "/" : path.startsWith(h.slice(0, -1)); return <Link key={h} href={h} aria-current={on ? "page" : undefined} className={`block rounded px-3 py-1.5 text-[13px] ${on ? "bg-tint font-semibold text-accent" : "text-mute hover:bg-sunken hover:text-ink"}`}>{l}</Link>; });
  return (
    <div className="min-h-dvh">
      <a href="#main" className="absolute -top-20 left-2 z-50 rounded bg-accent px-3 py-2 text-on-accent focus:top-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="flex h-13 items-center gap-3 px-4">
          <button type="button" aria-label="Menu" aria-expanded={open} aria-controls="drawer" onClick={() => setOpen(!open)} className="grid size-8 place-items-center rounded border border-line2 lg:hidden"><svg viewBox="0 0 16 16" className="size-4" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d={open ? "M3 3l10 10M13 3L3 13" : "M2 4h12M2 8h12M2 12h12"} /></svg></button>
          <Logo />
          <div className="ml-4 hidden items-center gap-2 text-xs text-mute md:flex" title={m?.retrieved_at ? `Retrieved ${m.retrieved_at.replace("T", " ").replace("+00:00", " UTC")}` : undefined}>
            <span aria-hidden className={`size-2 ${warn ? "rotate-45 bg-warn" : "rounded-full bg-pos"}`} />
            {error ? "Data unavailable" : m ? <span>Treasury close, <b className="font-medium text-ink">{day(m.last)}</b> · {m.refresh_error ? "refresh failed, showing saved data" : m.stale ? `${m.age_days} days old` : "up to date"}</span> : "Loading data status"}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden sm:block"><Seg label="Detail level" value={app.mode} onChange={app.setMode} options={[["standard", "Standard"], ["advanced", "Advanced"]]} /></div>
            <button type="button" onClick={() => app.setTheme(app.theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${app.theme === "dark" ? "light" : "dark"} theme`} className="grid size-7 place-items-center rounded border border-line2 hover:bg-sunken"><svg viewBox="0 0 16 16" className="size-3.5" aria-hidden><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 2a6 6 0 010 12z" fill="currentColor" /></svg></button>
            <Export />
          </div>
        </div>
        {open && <nav id="drawer" aria-label="Main" className="max-h-[75dvh] space-y-0.5 overflow-auto border-t border-line p-3 lg:hidden">{links}
          <div className="mt-3 space-y-2 border-t border-line pt-3 text-xs text-mute"><Seg label="Detail level" value={app.mode} onChange={app.setMode} options={[["standard", "Standard"], ["advanced", "Advanced"]]} /><p>Treasury close, {day(m?.last)}</p></div></nav>}
        <Loading />
      </header>
      <div className="lg:grid lg:grid-cols-[208px_minmax(0,1fr)]">
        <aside className="sticky top-13 hidden h-[calc(100dvh-52px)] flex-col justify-between overflow-auto border-r border-line bg-surface p-3 lg:flex">
          <nav aria-label="Main" className="space-y-0.5">{links}</nav>
          <div className="space-y-1.5 border-t border-line pt-3 text-xs text-mute">
            {app.holdings.length ? <p>Working portfolio<br /><b className="font-medium text-ink">{app.name}</b><br />{app.holdings.length} securities{app.save ? ", saved in this browser" : ", not saved"}</p> : <p>No portfolio loaded</p>}
          </div>
        </aside>
        <div className="flex min-w-0 flex-col">
          <main id="main" className="min-w-0 flex-1">{children}</main>
          <footer className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line px-4 py-4 text-xs text-mute lg:px-6">
            <p className="max-w-[80ch]">Educational analytics based on end-of-day government data. Not investment advice. {BROWSER ? "Calculations run in your browser. Your portfolio is not sent anywhere." : "Portfolios are sent to the server only to be calculated and are not stored there."}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><a className="text-accent underline" href="https://github.com/onkar-l-shinde/curve-lab" target="_blank" rel="noreferrer">View the code on GitHub</a><Btn small onClick={() => { app.wipe(); }}>Delete my data</Btn></div>
          </footer>
        </div>
      </div>
    </div>
  );
}
