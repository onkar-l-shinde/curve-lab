import { day, rate } from "./format";
import { label } from "./lots";
import type { Holding } from "./types";

/** Long lists are shown this many at a time. */
export const PAGE = 50;
/** The page to show: still valid after rows were deleted or a search made the list shorter. */
export const pageAt = (page: number, total: number) => Math.max(0, Math.min(page, Math.ceil(total / PAGE) - 1));

/** What a search looks at. Writing dates out is slow, so each holding's text is made once; an edited holding is a new object. */
const texts = new WeakMap<Holding, string>();
function textOf(h: Holding): string {
  let t = texts.get(h);
  if (t === undefined) texts.set(h, t = `${label(h)} ${h.description} ${h.maturity} ${day(h.maturity)} ${rate(h.coupon, 3)}`.toLowerCase());
  return t;
}
/** Positions in the list whose name, description, coupon or maturity contain every word typed. */
export function findHoldings(hs: Holding[], q: string): number[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), all = hs.map((_, i) => i);
  if (!words.length) return all;
  return all.filter((i) => { const t = textOf(hs[i]); return words.every((w) => t.includes(w)); });
}

/** The entries of a per-bond chart that matter most, largest first whatever their sign, and the rest added up. Null when all of them fit. Only for values that add up, such as dollars or shares of one total. */
export function largest(cats: (string | number)[], data: (number | null)[], n: number): { cats: (string | number)[]; data: number[]; rest: number } | null {
  if (cats.length <= n) return null;
  const order = data.map((v, i) => [v ?? 0, i]).sort(([a], [b]) => Math.abs(b) - Math.abs(a));
  return { cats: order.slice(0, n).map(([, i]) => cats[i]), data: order.slice(0, n).map(([v]) => v), rest: order.slice(n).reduce((s, [v]) => s + v, 0) };
}
