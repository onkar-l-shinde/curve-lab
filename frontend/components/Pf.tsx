"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { share, usd } from "@/lib/format";
import { inBox, inDollars } from "@/lib/loss";
import { useApp } from "@/lib/store";
import type { Demo } from "@/lib/types";
import { Btn, Num, Panel, Seg, Status } from "./ui";

export function DemoPicker({ compact }: { compact?: boolean }) {
  const { data, loading, error, retry } = useApi<Demo[]>("demos");
  const { demo, setHoldings } = useApp();
  if (!data) return <Status loading={loading} error={error} retry={retry} what="Loading examples" />;
  if (compact) return (
    <label className="flex max-w-full min-w-0 items-center gap-2 text-xs text-mute">Portfolio
      <select value={demo ?? ""} onChange={(e) => { const d = data.find((x) => x.key === e.target.value); if (d) setHoldings(d.holdings, d.name, d.key); }} className="min-w-0 rounded border border-line2 bg-surface px-2 py-1 text-[13px] text-ink">
        {!demo && <option value="">{currentName() || "Choose a demonstration portfolio"}</option>}{data.map((d) => <option key={d.key} value={d.key}>{d.name} (demo)</option>)}
      </select></label>
  );
  return (
    <div className="grid gap-px overflow-hidden rounded border border-line bg-line sm:grid-cols-2 xl:grid-cols-5">
      {data.map((d) => <button key={d.key} type="button" onClick={() => setHoldings(d.holdings, d.name, d.key)} className="bg-surface p-3 text-left hover:bg-tint"><span className="block text-[13px] font-semibold">{d.name}</span><span className="text-xs text-mute">{d.summary}. {d.holdings.length} hypothetical securities.</span></button>)}
    </div>
  );
}
const currentName = () => useApp.getState().name;

/** The loss to test, in percent or dollars. A typed percentage follows the portfolio; a typed dollar amount stays as it is. */
export function LossInput({ value }: { value?: number }) {
  const { loss, setLoss } = useApp(), [unit, setUnit] = useState(loss.unit), target = inDollars(loss, value);
  return (
    <>
      <Num label="Loss to test" unit={unit === "usd" ? "$" : "%"} value={inBox(loss, unit, value)} min={unit === "usd" ? 0.01 : 0.0001} onChange={(n) => n && setLoss({ unit, n })} hint={value && target !== undefined ? `${unit === "usd" ? share(target / value) : usd(target)} of ${usd(value)}` : undefined} />
      <div><div className="mb-1 text-xs font-medium text-mute">Loss in</div><Seg label="Loss unit" value={unit} onChange={setUnit} options={[["pct", "Percent"], ["usd", "Dollars"]]} /></div>
    </>
  );
}

/** Shown wherever a tool needs a portfolio and none is loaded. */
export function NeedPortfolio({ why }: { why: string }) {
  return (
    <Panel title="Load a portfolio to begin">
      <p className="mb-3 max-w-[70ch] text-mute">{why} Pick a demonstration portfolio, or enter your own in the Portfolio Lab.</p>
      <DemoPicker />
      <div className="mt-3"><Link href="/portfolio/"><Btn tabIndex={-1}>Enter my own holdings</Btn></Link></div>
    </Panel>
  );
}
