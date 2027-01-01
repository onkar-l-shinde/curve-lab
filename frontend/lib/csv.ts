import { MAX_ROWS } from "./lots";
import type { Holding } from "./types";

/** Cells beginning with these characters can execute as formulas in spreadsheet programs. */
const RISKY = /^[=+\-@\t\r]/;
const NUMERIC = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;

export function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (RISKY.test(s) && !NUMERIC.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export function download(name: string, data: string | Blob, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(typeof data === "string" ? new Blob([data], { type }) : data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cur); out.push(row); row = []; cur = "";
    } else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim() !== ""));
}

export const COLUMNS = ["SecurityID", "Description", "FaceValue", "CouponRate", "IssueDate", "MaturityDate", "PurchaseDate", "PurchasePrice", "CouponFrequency", "MarketPrice", "ZSpread", "LotID"] as const;
export const MAX_BYTES = 500 * 1024;

export function isoDate(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t), y = 0, mo = 0, d = 0;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) [mo, d, y] = [+m[1], +m[2], +m[3]]; // US order, as documented
  else if ((m = /^(\d{1,2})[- ]([a-z]{3})[a-z]*[-, ]+(\d{4})$/i.exec(t) ?? /^()([a-z]{3})[a-z]* (\d{1,2}),? (\d{4})$/i.exec(t))) { // 15-Nov-2034 or Nov 15, 2034
    mo = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[2].toLowerCase()) / 3 + 1;
    [d, y] = m[1] ? [+m[1], +m[3]] : [+m[3], +m[4]];
    if (!Number.isInteger(mo) || mo < 1) return null;
  } else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
}

export interface Rejected { line: number; raw: Record<string, string>; errors: string[] }

/** Validate one row. Face is total principal held; there is no separate quantity column. */
export function toHolding(raw: Record<string, string>, asof: string): { holding?: Holding; errors: string[] } {
  const e: string[] = [];
  const get = (k: string) => (raw[k] ?? "").trim();
  const n = (k: string, req: boolean, lo: number, hi: number) => {
    const t = get(k).replace(/[$%,\s]/g, "");
    if (!t) { if (req) e.push(`${k} is required`); return null; }
    if (/,/.test(get(k)) && !/^[$\s]*\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?\s*%?$/.test(get(k))) { e.push(`${k}: use a point for decimals, for example 4.25`); return null; }
    const v = Number(t);
    if (!Number.isFinite(v)) { e.push(`${k} is not a number`); return null; }
    if (v < lo || v > hi) { e.push(`${k} must be between ${lo.toLocaleString("en-US")} and ${hi.toLocaleString("en-US")}`); return null; }
    return v;
  };
  const d = (k: string, req: boolean) => {
    if (!get(k)) { if (req) e.push(`${k} is required`); return null; }
    const v = isoDate(get(k));
    if (!v) e.push(`${k} must look like 2034-11-15, 11/15/2034 (month first) or 15-Nov-2034`);
    return v;
  };
  const id = get("SecurityID").slice(0, 40);
  if (!id) e.push("SecurityID is required");
  const face = n("FaceValue", true, 0.01, 1e11), coupon = n("CouponRate", true, 0, 25), maturity = d("MaturityDate", true), issue = d("IssueDate", false);
  const f = n("CouponFrequency", false, 0, 12) ?? (coupon === 0 ? 0 : 2);
  if (![0, 1, 2, 4, 12].includes(f)) e.push("CouponFrequency must be 0, 1, 2, 4 or 12");
  if (coupon && coupon < 0.125) e.push(`CouponRate ${coupon} looks like a fraction. Enter 4.25 for 4.25%`);
  if (f === 0 && coupon) e.push("CouponFrequency 0 means zero coupon, but CouponRate is above 0");
  if (maturity && maturity <= asof) e.push(`Already matured on the valuation date (${asof})`);
  if (maturity && issue && issue >= maturity) e.push("IssueDate must be before MaturityDate");
  const h = { id, description: get("Description").slice(0, 120), face: face!, coupon: coupon!, maturity: maturity!, issue, freq: f, purchase_date: d("PurchaseDate", false),
    purchase_price: n("PurchasePrice", false, 0.01, 1000), market_price: n("MarketPrice", false, 0.01, 1000), zspread: n("ZSpread", false, -2000, 10000) ?? 0, ...(get("LotID") ? { lot: get("LotID").slice(0, 20) } : {}) };
  return e.length ? { errors: e } : { holding: h, errors: [] };
}

/** Other common names for the columns we need. "Quantity" is left out: it can mean bonds or dollars. */
const ALIAS: Record<string, (typeof COLUMNS)[number]> = {
  id: "SecurityID", cusip: "SecurityID", symbol: "SecurityID", security: "SecurityID", ticker: "SecurityID", isin: "SecurityID", name: "Description",
  face: "FaceValue", par: "FaceValue", parvalue: "FaceValue", faceamount: "FaceValue", paramount: "FaceValue", principal: "FaceValue",
  coupon: "CouponRate", couponpct: "CouponRate", interestrate: "CouponRate", maturity: "MaturityDate", matures: "MaturityDate", issue: "IssueDate", dated: "IssueDate",
  cleanprice: "MarketPrice", currentprice: "MarketPrice", frequency: "CouponFrequency", spread: "ZSpread", lot: "LotID", lotnumber: "LotID", taxlot: "LotID",
};
type Imported = { holdings: Holding[]; rejected: Rejected[]; fatal?: string };

export function importCsv(text: string, asof: string): Imported {
  if (text.length > MAX_BYTES) return { holdings: [], rejected: [], fatal: "The file is larger than 500 KB." };
  const first = text.split(/\r?\n/, 1)[0];
  return importRows(!first.includes(",") && first.includes("\t") ? text.split(/\r?\n/).map((l) => l.split("\t")).filter((r) => r.some((c) => c.trim())) : parseCsv(text), asof);
}

export function importRows(all: string[][], asof: string): Imported {
  const none = { holdings: [], rejected: [] };
  const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const heads = (r: string[]) => r.map((h) => COLUMNS.find((c) => key(c) === key(h)) ?? ALIAS[key(h)] ?? "").map((c, i, a) => (a.indexOf(c) === i ? c : ""));
  const skip = Math.max(0, all.slice(0, 15).findIndex((r) => heads(r).filter(Boolean).length >= 3)); // tolerate title rows
  const rows = all.slice(skip), head = heads(rows[0] ?? []);
  const miss = ["SecurityID", "FaceValue", "CouponRate", "MaturityDate"].filter((c) => !head.includes(c as never));
  const count = rows.slice(1).filter((r) => r.some((c) => c.trim())).length;
  if (!count) return { ...none, fatal: "The file has no data rows below the header." };
  if (miss.length) return { ...none, fatal: `Missing required column${miss.length > 1 ? "s" : ""}: ${miss.join(", ")}.${miss.includes("FaceValue") && rows[0]?.some((h) => key(h) === "quantity") ? " Your Quantity column could mean bonds or dollars, so rename it to FaceValue and enter total dollars of principal." : ""} See the example for the expected format.` };
  if (count > MAX_ROWS) return { ...none, fatal: `The file has ${count} rows; the limit is ${MAX_ROWS}.` };
  const holdings: Holding[] = [], rejected: Rejected[] = [];
  rows.slice(1).forEach((r, i) => {
    if (!r.some((c) => c.trim())) return;
    const raw = Object.fromEntries(head.map((h, j) => [h, r[j] ?? ""]).filter(([h]) => h));
    const { holding, errors } = toHolding(raw, asof);
    if (holding) holdings.push(holding); else rejected.push({ line: i + skip + 2, raw, errors });
  });
  return { holdings, rejected };
}

export const holdingRows = (h: Holding[]): unknown[][] =>
  ([[...COLUMNS], ...h.map((x) => [x.id, x.description, x.face, x.coupon, x.issue, x.maturity, x.purchase_date, x.purchase_price, x.freq, x.market_price, x.zspread, x.lot])]);
