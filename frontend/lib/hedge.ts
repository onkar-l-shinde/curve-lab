import { num, pctS, usd } from "./format";

/** Constraints a visitor can set and take away. Everything else is part of a goal or always applies. */
export type Field = "target_duration" | "min_income" | "max_dv01" | "max_stress_loss" | "max_maturity";
export const FIELDS: readonly Field[] = ["target_duration", "min_income", "max_dv01", "max_stress_loss", "max_maturity"];
export interface Stats {
  value: number; dv01: number; duration: number; income: number; stress_loss: number; krdv01: number[]; avg_maturity: number;
  cash: number; yield: number; income_years: number | null; vol: number | null; uneven: number; gap: number | null;
}
type Metric = "dv01" | "stress_loss" | "vol" | "uneven" | "gap";
/** One constraint as the engine applied it. `without` is the answer if only this one were removed; `possible` the nearest number the others allow. */
export interface Limit { key: string; text: string; value: number | null; goal: boolean; shaped?: boolean; without?: Stats | null; conflict?: boolean; possible?: number | null }
export interface Group { value: number; duration: number; income: number; stress_loss: number; cash: number }
export interface Opt {
  feasible: boolean; conflicts?: string[]; objective: string; metric: Metric | null; tenors: string[]; before: Stats; after?: Stats; limits: Limit[]; joint?: boolean; turnover?: number; cost?: number | null;
  all_cash?: boolean; keeping_income?: Stats | null; sold?: Group | null; bought?: Group | null;
  rows?: { name: string; kind: string; maturity: number; before: number; after: number; trade: number }[];
}
export interface Form {
  objective: string; target_duration: number | null; min_income: number | null; max_dv01: number | null; max_stress_loss: number | null; max_maturity: number;
  cash: number; stress_bp: number; stress_slope: number;
  /** The goal each constraint was typed or confirmed for. A constraint without an entry was filled in by the site. */
  by: Partial<Record<Field, string>>;
  /** Requirements kept although they work against the goal, with the goal and number that were agreed to. */
  kept: Partial<Record<Field, string>>;
}

const OFF = { target_duration: null, min_income: null, max_dv01: null, max_stress_loss: null, max_maturity: 30 };
/** What the site fills in for a goal: only what that goal cannot do without. */
const defaults = (objective: string) => ({ ...OFF, target_duration: objective === "match_duration" ? 5 : null });
export const start = (objective = "match_duration"): Form => ({ objective, ...defaults(objective), cash: 0, stress_bp: 200, stress_slope: 0, by: {}, kept: {} });
/** A new goal drops what the site had filled in for the old one and keeps what the visitor typed. */
export function switchGoal(f: Form, objective: string): Form {
  const d = defaults(objective);
  return { ...f, ...Object.fromEntries(FIELDS.map((k) => [k, f.by[k] ? f[k] : d[k]])), objective };
}
const omit = <T extends object>(o: T, k: Field): T => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) as T;
export const setLimit = (f: Form, k: Field, v: number | null): Form => v === null ? removeLimit(f, k) : { ...f, [k]: v, by: { ...f.by, [k]: f.objective } };
export const removeLimit = (f: Form, k: Field): Form => ({ ...f, [k]: defaults(f.objective)[k], by: omit(f.by, k), kept: omit(f.kept, k) });
const agreed = (f: Form, k: Field) => `${f.objective} ${f[k]}`;
export const keepLimit = (f: Form, k: Field): Form => ({ ...f, by: { ...f.by, [k]: f.objective }, kept: { ...f.kept, [k]: agreed(f, k) } });
export const wasKept = (f: Form, k: Field) => f.kept[k] === agreed(f, k);
/** Everything back to where the goal starts, including the cash and the stress scenario. */
export const reset = (f: Form): Form => start(f.objective);
/** The same goal without giving up today's income. */
export const keepIncome = (f: Form, now: Stats): Form => f.objective === "min_dv01" ? switchGoal(f, "min_dv01_income") : setLimit(f, "min_income", Math.floor(now.income * 100) / 100);

/** Not every goal has a use for a duration: funding payments sets its own. */
export const uses = (objective: string, k: Field) => !(objective === "cash_match" && k === "target_duration");
/** What is sent to the engine. scripts/build_site.py prepares answers for start(). */
export const body = (holdings: unknown[], f: Form, liabilities: { year: number; amount: number }[]) => ({
  holdings, objective: f.objective, target_duration: uses(f.objective, "target_duration") ? f.target_duration : null, max_dv01: f.max_dv01, min_income: f.min_income, max_maturity: f.max_maturity, cash: f.cash,
  max_stress_loss: f.max_stress_loss, stress_bp: f.stress_bp, stress_slope: f.stress_slope, liabilities: f.objective === "cash_match" ? liabilities : null,
});

const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 4 });
const money = (v: number) => usd(v, Number.isInteger(v) ? 0 : 2);
export const years = (v: number) => `${n(v)} year${v === 1 ? "" : "s"}`;
export const describe = (k: string, v: number): string => ({
  target_duration: `Duration of exactly ${years(v)}`, min_income: `Annual income of at least ${money(v)}`, max_dv01: `DV01 of at most ${usd(v, 2)}`, max_stress_loss: `Stress loss of at most ${money(v)}`,
  max_maturity: `Maturities up to ${years(v)}`, keep_income: `Annual income stays at ${usd(v, 2)} or more`, budget: `Total cost within the ${usd(v)} you have`,
}[k] ?? "");
const need = (k: string, v: number): string => ({
  target_duration: `${n(v)}-year duration requirement`, min_income: `${money(v)} minimum income requirement`, max_dv01: `${usd(v, 2)} maximum DV01 requirement`, max_stress_loss: `${money(v)} maximum stress loss requirement`, max_maturity: `${n(v)}-year maturity limit`,
}[k] ?? "");
export const textOf = (l: Limit) => (l.value !== null && describe(l.key, l.value)) || l.text[0].toUpperCase() + l.text.slice(1);
export const scenarioText = (f: Pick<Form, "stress_bp" | "stress_slope">) => `yields ${f.stress_bp < 0 ? "down" : "up"} ${n(Math.abs(f.stress_bp))} bp${f.stress_slope ? ` with ${n(Math.abs(f.stress_slope))} bp of ${f.stress_slope > 0 ? "steepening" : "flattening"}` : ""}`;

export interface Active { key: string; text: string; from: "you" | "site" | "goal" | "always" | "unused"; field?: Field }
/** Every constraint in force for these settings, most specific first. `now` is the portfolio before any change, once it is known. */
export function active(f: Form, now?: Stats): Active[] {
  const out: Active[] = [], own = f.objective === "match_duration";
  if (f.objective === "min_dv01_income") out.push({ key: "keep_income", text: now ? describe("keep_income", now.income) : "Annual income stays at today's level or more", from: "goal" });
  if (f.objective === "flatten_krd" && f.target_duration === null) out.push({ key: "keep_duration", text: "At least 80% of today's duration is kept", from: "goal" });
  if (f.objective === "cash_match") out.push({ key: "payments", text: "Every payment is funded from what you have", from: "goal" });
  for (const k of FIELDS) {
    const v = f[k];
    if (v === null) continue;
    if (!uses(f.objective, k)) out.push({ key: k, text: `${describe(k, v)}: this goal does not use it`, from: "unused", field: k });
    else if (own && k === "target_duration") out.push({ key: k, text: describe(k, v), from: "goal" });
    else if (k === "max_maturity" && v === OFF.max_maturity) out.push({ key: k, text: describe(k, v), from: "always" });
    else out.push({ key: k, text: describe(k, v), from: f.by[k] ? "you" : "site", field: k });
  }
  if (f.objective !== "cash_match") out.push({ key: "value", text: `Total value stays ${now ? `at ${usd(now.value)}` : "the same"}`, from: "always" });
  out.push({ key: "short", text: "No short selling; bonds you hold can be kept or sold, not added to", from: "always" });
  return out;
}

const METRICS: Record<Metric, { phrase: string; show: (v: number) => string }> = {
  dv01: { phrase: "your interest-rate risk (DV01)", show: (v) => usd(v, 2) }, stress_loss: { phrase: "your loss in the stress scenario", show: (v) => usd(v) },
  vol: { phrase: "your modelled daily volatility", show: (v) => usd(v, 2) }, uneven: { phrase: "the unevenness of your risk across maturities", show: (v) => usd(v, 2) }, gap: { phrase: "the distance to your target duration", show: (v) => `${num(v)} years` },
};
/** A change too small to show as 0.1% counts as none. */
const SMALL = 5e-4;
const way = (b: number, a: number) => (Math.abs(a - b) <= SMALL * Math.abs(b) + 1e-9 ? 0 : a > b ? 1 : -1);
/** In percent where that means something: not from zero, and not from a scenario gain. */
const change = (b: number, a: number, show: (v: number) => string) => (way(b, a) === 0 ? "no change" : b > 0 && a >= 0 ? pctS(a / b - 1, 1) : `${a > b ? "+" : ""}${show(a - b)}`);

export interface Question { field: Field; text: string }
const LOWERS_DV01 = ["min_dv01", "min_dv01_income"];
/** A requirement typed for another goal that works against the new one. It stays until the visitor decides. */
export function question(f: Form, now?: Stats): Question | null {
  const asks = (k: Field) => f[k] !== null && uses(f.objective, k) && f.by[k] !== undefined && f.by[k] !== f.objective;
  const t = f.target_duration;
  if (t !== null && asks("target_duration")) {
    const field = "target_duration" as const, mine = `Your ${need(field, t)}`, to = now && (t * now.value) / 1e4;
    if (LOWERS_DV01.includes(f.objective)) {
      if (!now || to === undefined) return { field, text: `${mine} fixes the interest-rate risk this goal tries to lower.` };
      const w = way(now.dv01, to);
      return { field, text: w > 0 ? `${mine} will increase your interest-rate risk (DV01) by about ${num((to / now.dv01 - 1) * 100, 0)}%, from ${usd(now.dv01, 2)} to ${usd(to, 2)}.`
        : `${mine} fixes your interest-rate risk (DV01) at ${usd(to, 2)}${w < 0 ? `, ${num((1 - to / now.dv01) * 100, 0)}% below today's` : ", the same as today"}. This goal could not lower it any further.` };
    }
    if (f.objective === "min_stress") return { field, text: `${mine} largely fixes the loss this goal tries to make smaller.` };
    if (f.objective === "min_variance" && now && t > now.duration) return { field, text: `${mine} is longer than today's ${num(now.duration)} years, which usually raises the volatility this goal tries to lower.` };
  }
  if (f.objective === "match_duration" && t !== null && f.max_dv01 !== null && asks("max_dv01") && now && (t * now.value) / 1e4 > f.max_dv01)
    return { field: "max_dv01", text: `A duration of ${years(t)} means a DV01 of ${usd((t * now.value) / 1e4, 2)}, above your maximum of ${usd(f.max_dv01, 2)}. Both cannot hold.` };
  return null;
}

/** Did the answer do what the goal asked? */
export function verdict(r: Opt): "met" | "same" | "worse" {
  if (!r.metric || r.metric === "gap" || !r.after) return "met";
  const w = way(r.before[r.metric] ?? 0, r.after[r.metric] ?? 0);
  return w > 0 ? "worse" : w < 0 ? "met" : "same";
}
/** The goal's own figure before and after, as it appears in sentences. */
export function goalChange(r: Opt) {
  const m = METRICS[r.metric!], b = r.before[r.metric!] ?? 0, a = r.after![r.metric!] ?? 0;
  return { phrase: m.phrase, from: m.show(b), to: m.show(a), by: change(b, a, m.show) };
}
const field = (k: string) => FIELDS.find((x) => x === k);
/** Why an answer raised the figure the goal should lower. Null when it did not. */
export function warning(r: Opt): { fields: Field[]; text: string; instead: string } | null {
  if (verdict(r) !== "worse") return null;
  const key = r.metric!, g = goalChange(r), a = r.after![key] ?? 0;
  const why = r.limits.filter((l) => l.shaped && !l.goal && l.without && way(a, l.without[key] ?? 0) < 0);
  const fields = why.map((l) => field(l.key)).filter((k) => k !== undefined), size = g.by.replace(/^\+/, "");
  const end = `${g.phrase} by ${size}, from ${g.from} to ${g.to}.`;
  if (!why.length) return { fields, text: `Your constraints together increase ${end} Removing a single one would not change that.`, instead: "" };
  const names = why.map((l) => need(l.key, l.value!)), one = names.length === 1;
  const fixed = key === "dv01" && fields.includes("target_duration") ? " An exact duration fixes DV01 at duration × value ÷ 10,000, which leaves this goal nothing to lower." : "";
  return { fields, text: `Your ${names.join(" and your ")} ${one ? "increases" : "each increase"} ${one ? end : `${g.phrase}. Together it goes from ${g.from} to ${g.to}, up ${size}.`}${fixed}`, instead: one ? effect(r, why[0]) : "" };
}
/** What the answer would be without one constraint. */
export function effect(r: Opt, l: Limit): string {
  if (!l.without) return "";
  const key = r.metric && r.metric !== "gap" ? r.metric : "dv01", m = METRICS[key], was = l.without[key] ?? 0;
  if (way(r.after![key] ?? 0, was) === 0 && way(r.after!.income, l.without.income) === 0) return "Without it, the result would be about the same.";
  return `Without it, ${m.phrase} would be ${m.show(was)} and your annual income ${usd(l.without.income)}.`;
}

export interface Row { key: string; label: string; now: string; proposed: string; change: string; effect: "better" | "worse" | "same" | "neutral" }
/** Before and after. The page, its CSV file and the lists of what improves and what gets worse all read from here, so they cannot disagree. */
export function rows(r: Opt, all: boolean): Row[] {
  const b = r.before, a = r.after!, out: Row[] = [];
  const add = (key: string, label: string, x: number | null, y: number | null, show: (v: number) => string, good: -1 | 0 | 1, plain = false, unit = "") => {
    if (x === null && y === null) return;
    const w = x === null || y === null ? 0 : way(x, y);
    out.push({ key, label, now: x === null ? "–" : show(x), proposed: y === null ? "–" : show(y), change: x === null || y === null ? "–" : plain ? (w === 0 ? "no change" : `${y > x ? "+" : ""}${show(y - x)}${unit}`) : change(x, y, show), effect: good === 0 ? "neutral" : w === 0 ? "same" : w === good ? "better" : "worse" });
  };
  const risk = r.metric !== null, d0 = (v: number) => usd(v), d2 = (v: number) => usd(v, 2);
  add("value", "Value", b.value, a.value, d0, 0);
  add("dv01", "Interest-rate risk (DV01)", b.dv01, a.dv01, d2, risk ? -1 : 0);
  add("stress_loss", "Stress loss", b.stress_loss, a.stress_loss, d0, risk ? -1 : 0);
  if (all || r.metric === "vol") add("vol", "Modelled daily volatility", b.vol, a.vol, d2, risk ? -1 : 0);
  if (r.metric === "uneven") add("uneven", "Unevenness across maturities", b.uneven, a.uneven, d2, -1);
  add("income", "Annual coupon income", b.income, a.income, d0, risk ? 1 : 0);
  add("yield", "Average yield", b.yield, a.yield, (v) => `${num(v)}%`, risk ? 1 : 0, true, " pts");
  add("income_years", "Income fixed for, years", b.income_years, a.income_years, (v) => num(v, 1), risk ? 1 : 0, true);
  add("duration", "Duration, years", b.duration, a.duration, (v) => num(v), 0, true);
  add("avg_maturity", "Average maturity, years", b.avg_maturity, a.avg_maturity, (v) => num(v), 0, true);
  add("cash", "Held in cash", b.cash, a.cash, d0, 0, true);
  return out;
}
export const incomeText = (r: Opt) => way(r.before.income, r.after!.income) === 0 ? { text: "Annual income stays at", to: usd(r.after!.income) } : { text: `Annual income goes from ${usd(r.before.income)} to`, to: usd(r.after!.income) };
/** Less risk against less income, in one sentence. */
export function tradeOff(r: Opt): string {
  const b = r.before, a = r.after!, d = way(b.dv01, a.dv01), i = way(b.income, a.income), D = `DV01 ${d > 0 ? "rises" : "falls"} ${pctS(Math.abs(a.dv01 / b.dv01 - 1), 1).replace("+", "")}`, I = b.income > 0 ? `annual income ${i > 0 ? "rises" : "falls"} ${pctS(Math.abs(a.income / b.income - 1), 1).replace("+", "")}` : `annual income ${i > 0 ? `rises to ${usd(a.income)}` : "stays at $0"}`;
  if (d === 0) return i === 0 ? "Neither risk nor income changes." : `Risk stays the same while ${I}.`;
  if (i === 0) return d < 0 ? `${D} with ${b.income > 0 ? "no loss of annual coupon income" : "no coupon income to lose"}.` : `${D} with no extra income in return.`;
  if (d < 0 && i < 0) return `${D} and ${I}: each $100 of yearly income given up removes ${usd(((b.dv01 - a.dv01) / (b.income - a.income)) * 100, 2)} of DV01.`;
  return d < 0 ? `${D} while ${I}.` : i > 0 ? `${D} and ${I}: more income in return for more risk.` : `${D} and ${I}: more risk and less income.`;
}
const WHY: Record<string, string> = {
  min_dv01: "Within your constraints, this goal puts each dollar where it carries the least interest-rate risk. Cash carries none, and short Treasuries carry less than long ones.",
  min_dv01_income: "This goal looks for the instruments that pay the most income for the least interest-rate risk, and holds in cash whatever that income does not need.",
  match_duration: "Many mixes have this duration. This one needs the least trading.",
  flatten_krd: "This goal evens out how much you would lose if the yield at any one of ten maturities rose.",
  min_stress: "This goal moves money towards what loses least in the stress scenario.",
  min_variance: "This goal moves money towards maturities whose daily yield changes over the last five years would have moved your value least.",
  cash_match: "This goal looks for the cheapest holdings whose payments arrive in time, and prefers bonds you already hold when the price difference is small.",
};
/** Why this allocation: the goal's logic, then what was sold and bought. */
export function reasons(r: Opt, objective: string): string[] {
  const out = [WHY[objective] ?? ""], s = r.sold, b = r.bought, a = r.after!, was = r.before.income_years;
  const pays = (g: Group) => `an average duration of ${num(g.duration)} years and pays ${num(g.income * 100)}% of its value a year in coupons`;
  if (r.cost === null && s && b) out.push(s.cash > 0.99 ? `It invests ${usd(s.value)} of cash in instruments with ${pays(b).replace(" and pays ", ", paying ")}.` : b.cash > 0.99 ? `What it sells has ${pays(s)}. The money stays in cash, which has neither.`
    : `What it sells has ${pays(s)}. What it buys has ${pays(b)}${b.cash > 0.005 ? `, counting the ${num(b.cash * 100, 0)}% of it left in cash` : ""}.`);
  else if (r.cost === null) out.push("No trades are needed.");
  if (r.cost === null && was && a.income_years && a.income_years < was * 0.75) out.push(`The income is less certain: its coupons are fixed for ${num(a.income_years, 1)} years on average instead of ${num(was, 1)}. After that the money is reinvested at whatever yields are then, so the income could fall.`);
  const y = r.before.yield - a.yield;
  if (r.cost === null && way(r.before.income, a.income) >= 0 && y >= 0.1) out.push(`Coupons are not all that bonds earn: those priced below face value also gain as they approach it. The average yield falls from ${num(r.before.yield)}% to ${num(a.yield)}%, which is about ${usd((y / 100) * a.value)} a year less at today's yields.`);
  return out.filter(Boolean);
}
/** The nearest number the other constraints allow, rounded to the side that works. */
export function nearest(l: Limit): string {
  const p = l.possible, down = (v: number) => usd(v >= 100 ? Math.floor(v) : Math.floor(v * 100) / 100, v >= 100 ? 0 : 2), up = (v: number) => usd(v >= 100 ? Math.ceil(v) : Math.ceil(v * 100) / 100, v >= 100 ? 0 : 2);
  if (p === null || p === undefined) return "";
  if (l.key === "min_income" || l.key === "keep_income") return `the most the other constraints allow is ${down(p)}`;
  if (l.key === "max_dv01" || l.key === "max_stress_loss") return `the least the other constraints allow is ${l.key === "max_dv01" ? usd(Math.ceil(p * 100) / 100, 2) : up(p)}`;
  if (l.key === "target_duration") return `the closest the other constraints allow is ${num((p < l.value! ? Math.floor(p * 100) : Math.ceil(p * 100)) / 100)} years`;
  return l.key === "budget" ? `these payments would cost ${up(p)}` : "";
}
const VERDICT = { met: "yes", same: "no change was possible", worse: "no" };
/** The result in the words and figures of the page, for the top of its CSV file. */
export function notes(r: Opt): string {
  const w = warning(r), shaped = r.limits.filter((l) => l.shaped).map(textOf);
  return [`Goal achieved: ${VERDICT[verdict(r)]}`, ...rows(r, true).map((x) => `${x.label} ${x.now} to ${x.proposed}${x.change === "–" ? "" : ` (${x.change})`}`), ...(w ? [`Warning: ${w.text}`] : []), r.all_cash ? "The proposed mix is all cash" : "", shaped.length ? `Constraints that shaped the answer: ${shaped.join(" and ")}` : ""].filter(Boolean).join("; ").replaceAll("\u2212", "-").replaceAll("–", "none").replace("×", "x").replace("÷", "/");
}
