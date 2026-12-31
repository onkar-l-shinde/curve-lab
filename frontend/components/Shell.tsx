"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { call, raw, useApi } from "@/lib/api";
import { download, holdingsCsv } from "@/lib/csv";
import { useEngine } from "@/lib/engine";
import { BROWSER } from "@/lib/mode";
import { day } from "@/lib/format";
import { useApp } from "@/lib/store";
import type { Meta, PortfolioRes } from "@/lib/types";
import { Btn, Seg } from "./ui";

/** The first calculation with a visitor's own numbers downloads the engine; say so instead of looking stuck. */
function Loading() {
  const { got, total } = useEngine();
  if (!total) return null;
  const p = Math.min(99, Math.round((got / total) * 100));
  return <div role="progressbar" aria-label="Getting the calculator ready" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-sm rounded border border-line2 bg-surface px-4 py-3 text-[13px] shadow-lg"><b className="font-medium">Getting the calculator ready: {p}%</b><p className="text-xs text-mute">{Math.round(total / 1e6)} MB, usually needed only once. It runs on your device, so your numbers stay here.</p><div className="mt-2 h-1 rounded bg-sunken"><div className="h-1 rounded bg-accent" style={{ width: `${p}%` }} /></div></div>;
}

const NAV = [["/", "Overview"], ["/curves/", "Yield Curves"], ["/fed/", "Fed Policy"], ["/bond/", "Bond Pricer"], ["/portfolio/", "Portfolio Lab"], ["/reverse/", "Reverse Stress Test"], ["/history/", "Historical Simulator"], ["/attribution/", "Risk Attribution"], ["/hedging/", "Hedging & Optimization"], ["/forwards/", "Forward Rate Research"], ["/validation/", "Check the Math"], ["/methodology/", "Methodology"]] as const;

function Logo() {
  return <Link href="/" className="flex items-center gap-2.5 whitespace-nowrap"><svg viewBox="0 0 28 28" className="size-7" aria-hidden><rect width="28" height="28" rx="4" fill="var(--accent)" /><path d="M5 21C9 11 14 8.5 23 7.5" fill="none" stroke="var(--on-accent)" strokeWidth="2.4" strokeLinecap="round" /><path d="M5 21h18" stroke="var(--on-accent)" strokeWidth="1.2" opacity=".6" /></svg><span className="text-[15px] font-semibold tracking-tight">Curve Lab</span></Link>;
}

function Export() {
  const { holdings, target, horizon } = useApp();
  const [msg, set] = useState(""), ref = useRef<HTMLDetailsElement>(null);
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
  const pdf = () => run(async () => {
    const v = (await call<PortfolioRes>("portfolio", { holdings })).value;
    download("curvelab-risk-report.pdf", await (await raw("report.pdf", { holdings, target_loss: Math.min(target, v * 0.5), horizon })).blob());
  });
  return (
    <details ref={ref} className="relative" onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
      <summary className="list-none rounded border border-line2 px-2.5 py-1 text-xs hover:bg-sunken [&::-webkit-details-marker]:hidden">Export</summary>
      <div className="absolute right-0 z-40 mt-1 w-64 rounded border border-line2 bg-surface py-1 shadow-lg">
        <button type="button" className={item} disabled={none} onClick={pdf}>Portfolio risk report (PDF)</button>
        <button type="button" className={item} disabled={none} onClick={() => download("curvelab-portfolio.csv", holdingsCsv(holdings))}>Holdings (CSV)</button>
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
            <Btn small onClick={() => { app.wipe(); }}>Delete my data</Btn>
          </footer>
        </div>
      </div>
      <Loading />
    </div>
  );
}
