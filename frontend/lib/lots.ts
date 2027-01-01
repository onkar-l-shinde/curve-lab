import type { Holding } from "./types";

/** Same number as MAX_HOLDINGS in backend/config.py. */
export const MAX_ROWS = 500;
export const FULL = `This portfolio already has ${MAX_ROWS} securities, the most it can hold. Delete one before adding another.`;

/** What a position is called everywhere. Positions with the same name would be counted twice, so names must differ. Same rule as Holding.label in backend/api/models.py. */
export const label = (h: Holding) => (h.lot ? `${h.id} (lot ${h.lot})` : h.id);
const key = (h: Holding) => label(h).trim().toLowerCase();

export interface Group { name: string; rows: Holding[]; same: "identical" | "terms" | "different" }
const terms = (h: Holding) => JSON.stringify([h.coupon, h.maturity, h.freq, h.issue ?? null]);

function groups(hs: Holding[]) {
  const m = new Map<string, Holding[]>();
  hs.forEach((h) => { const k = key(h); m.set(k, [...(m.get(k) ?? []), h]); });
  return m;
}
/** Positions that share a name, or none. */
export function repeats(hs: Holding[]): Group[] {
  return [...groups(hs).values()].filter((r) => r.length > 1).map((rows) => ({
    name: label(rows[0]), rows,
    same: new Set(rows.map((h) => JSON.stringify(Object.entries({ ...h, issue: h.issue ?? null }).filter(([, v]) => v !== null && v !== undefined).sort()))).size === 1 ? "identical" : new Set(rows.map(terms)).size === 1 ? "terms" : "different",
  }));
}

/** Number the repeated positions so that each is a separate lot. */
export function separate(hs: Holding[]): Holding[] {
  const again = new Set(repeats(hs).map((g) => key(g.rows[0]))), used = new Set(hs.filter((h) => !again.has(key(h))).map(key));
  return hs.map((h) => {
    if (!again.has(key(h))) return h;
    for (let n = 1; ; n++) {
      const x = { ...h, lot: h.lot ? `${h.lot.slice(0, 15)}-${n}` : String(n) };
      if (!used.has(key(x))) { used.add(key(x)); return x; }
    }
  });
}

/** Keep the first of each repeated position. */
export function ignore(hs: Holding[]): Holding[] {
  const seen = new Set<string>();
  return hs.filter((h) => !seen.has(key(h)) && seen.add(key(h)));
}

/** Add repeated positions together when that loses nothing: same terms, same pricing, and a purchase price for all or none. Others become lots. */
export function combine(hs: Holding[]): { holdings: Holding[]; apart: number } {
  const out = new Map<string, Holding[]>();
  const like = (h: Holding) => JSON.stringify([key(h), terms(h), h.market_price ?? null, h.market_price ? 0 : h.zspread, !!h.purchase_price]);
  hs.forEach((h) => out.set(like(h), [...(out.get(like(h)) ?? []), h]));
  const merged = [...out.values()].flatMap((r) => {
    const face = r.reduce((a, h) => a + h.face, 0);
    if (r.length === 1 || face > 1e11) return r;
    return [{ ...r[0], face: +face.toFixed(2), description: r.find((h) => h.description)?.description ?? "",
      purchase_price: r[0].purchase_price ? +(r.reduce((a, h) => a + h.face * h.purchase_price!, 0) / face).toFixed(8) : null,
      purchase_date: r.every((h) => (h.purchase_date ?? null) === (r[0].purchase_date ?? null)) ? r[0].purchase_date ?? null : null }];
  });
  return { holdings: separate(merged), apart: repeats(merged).length };
}

/** First unused name for a copy or a newly priced bond, within the 40 characters allowed. */
export function freeId(hs: Holding[], make: (n: number) => string): string {
  const used = new Set(hs.map(key));
  for (let n = 1; ; n++) { const s = make(n); if (!used.has(s.toLowerCase())) return s; }
}
export const principal = (hs: Holding[]) => hs.reduce((a, h) => a + h.face, 0);
