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
export const pctS = (v: N, d = 2) => (ok(v) && Number((v * 100).toFixed(d)) > 0 ? "+" : "") + pct(v, d);
/** Value already in percent units: 4.25 -> 4.25% */
export const rate = (v: N, d = 2) => (ok(v) ? `${num(v, d)}%` : "–");
export const bp = (v: N, d = 0) => (ok(v) ? `${Number(v.toFixed(d)) > 0 ? "+" : ""}${num(Number(v.toFixed(d)) === 0 ? 0 : v, d)} bp` : "–");
export const tone = (v: N) => (!ok(v) || Math.abs(v) < 1e-9 ? "" : v > 0 ? "text-pos" : "text-neg");
export const day = (s?: string | null) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }) : "–");
export const sci = (v: N) => (!ok(v) ? "–" : v === 0 ? "0" : Math.abs(v) < 1e-3 ? fix(v.toExponential(1)) : num(v, 4));
