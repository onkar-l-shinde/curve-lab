type N = number | null | undefined;
const ok = (v: N): v is number => typeof v === "number" && Number.isFinite(v);
const MINUS = "\u2212";
const fix = (s: string) => s.replace("-", MINUS);

export const num = (v: N, d = 2) => (ok(v) ? fix((Number(v.toFixed(d)) === 0 ? 0 : v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })) : "–");
export const usd = (v: N, d = 0) => {
  if (!ok(v)) return "–";
  const r = Number(Math.abs(v).toFixed(d));
  return `${v < 0 && r !== 0 ? MINUS : ""}$${r.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};
export const usdS = (v: N, d = 0) => (ok(v) && Number(v.toFixed(d)) > 0 ? "+" : "") + usd(v, d);
/** Percent of a fraction: 0.05 -> 5.00% */
export const pct = (v: N, d = 2) => (ok(v) ? `${num(v * 100, d)}%` : "–");
/** A share of a portfolio in a sentence: a small loss must not read as 0.0%. */
export const share = (v: N) => pct(v, !ok(v) || v === 0 || Math.abs(v) >= 0.01 ? 1 : Math.abs(v) >= 0.001 ? 2 : 3);
export const pctS = (v: N, d = 2) => (ok(v) && Number((v * 100).toFixed(d)) > 0 ? "+" : "") + pct(v, d);
/** Value already in percent units: 4.25 -> 4.25% */
export const rate = (v: N, d = 2) => (ok(v) ? `${num(v, d)}%` : "–");
/** Decimals for a move in basis points: a small one must not be rounded to nothing. Same rule as digits() in backend/api/report.py. */
const fine = (v: number) => { const a = Math.abs(v); return Math.abs(a - Math.round(a)) < 0.005 || a >= 10 ? 0 : a < 1 ? 2 : 1; };
export const bp = (v: N, d?: number) => (ok(v) ? `${Number(v.toFixed(d ?? fine(v))) > 0 ? "+" : ""}${num(v, d ?? fine(v))} bp` : "–");
/** For tables of calculated moves: at least one decimal, so a column does not hide differences. */
export const bp1 = (v: N) => bp(v, ok(v) ? Math.max(1, fine(v)) : 1);
/** A size in basis points inside a sentence: no sign, no unit. */
export const bps = (v: N) => (ok(v) ? num(Math.abs(v), fine(v)) : "–");
export const tone = (v: N) => (!ok(v) || Math.abs(v) < 1e-9 ? "" : v > 0 ? "text-pos" : "text-neg");
export const day = (s?: string | null) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }) : "–");
export const sci = (v: N) => (!ok(v) ? "–" : v === 0 ? "0" : Math.abs(v) < 1e-3 ? fix(v.toExponential(1)) : num(v, 4));
