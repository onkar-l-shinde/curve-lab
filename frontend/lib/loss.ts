/** The loss to test: a percentage of whichever portfolio is open, or a dollar amount the visitor typed. */
export interface Loss { unit: "pct" | "usd"; n: number }
/** Where it starts: a round number to begin with, not a forecast. scripts/build_site.py prepares answers for the same loss. */
export const START: Loss = { unit: "pct", n: 5 };
export const isStart = (l: Loss) => l.unit === START.unit && l.n === START.n;
/** In dollars. A percentage needs the portfolio's value first, and is rounded to whole dollars, or to cents below $100. */
export function inDollars(l: Loss, value: number | undefined): number | undefined {
  if (l.unit === "usd") return l.n;
  if (value === undefined) return undefined;
  const v = (value * l.n) / 100;
  return v >= 100 ? Math.round(v) : Math.max(0.01, Math.round(v * 100) / 100);
}
/** The number for the input box in either unit; null until the portfolio has a value to convert with. */
export const inBox = (l: Loss, unit: Loss["unit"], value: number | undefined) => (l.unit === unit ? l.n : unit === "usd" ? inDollars(l, value) ?? null : value ? +((l.n / value) * 100).toFixed(4) : null);
