"use client";
import { createContext } from "react";
import { download, toCsv } from "./csv";

/** What a reader needs in order to trust a file seen on its own. Written as `# Name: value` lines above the column names. */
export interface About { portfolio?: string; market?: string; units?: string; compounding?: string; valuation?: string; scenario?: string; notes?: string }
/** Filled when the market data loads. */
export const facts = { model: "", last: "" };
export const AboutPage = createContext<About>({});

export const VALUATION = "Payments are discounted on the Treasury curve of the market data date plus any spread; clean prices are per 100 of face value; accrued interest is ACT/ACT";
export const SEMI = "Yields, zero rates and IRR are semiannual; Z-spreads are continuous";

/** No commas or quotes, so a line is never quoted and tools can skip it as a comment. */
const plain = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/"/g, "'").replace(/,(?=\d{3})/g, "").replace(/,/g, ";").trim();
export function aboutLines(title: string, a: About, now = new Date()): string[] {
  const rows: [string, string | undefined][] = [["Portfolio", a.portfolio], ["Market data", a.market ?? (facts.last ? `US Treasury par yields observed ${facts.last}` : undefined)], ["Created", `${now.toISOString().slice(0, 16).replace("T", " ")} UTC`], ["Currency", "USD"],
    ["Units", a.units], ["Compounding", a.compounding], ["Valuation", a.valuation], ["Scenario", a.scenario], ["Notes", a.notes], ["Model version", facts.model ? `Curve Lab ${facts.model}` : undefined]];
  return [`# Curve Lab: ${plain(title)}`, ...rows.filter((r): r is [string, string] => !!r[1]).map(([k, v]) => `# ${k}: ${plain(v)}`)];
}
export const csvFile = (title: string, rows: unknown[][], a: About) => [...aboutLines(title, a), toCsv(rows)].join("\r\n");
export const saveCsv = (name: string, title: string, rows: unknown[][], a: About) => download(name, csvFile(title, rows, a));

/** Reads the unit from the way a chart formats the number 1, so the file and the chart cannot disagree. */
export function unitOf(show: string): string {
  if (show.includes("$")) return "US dollars";
  if (show.includes("bp")) return "Basis points";
  if (/100(\.0+)?%/.test(show)) return "Fractions (0.05 means 5%)";
  if (show.includes("%")) return "Percent (4.25 means 4.25%)";
  return "Plain numbers";
}
