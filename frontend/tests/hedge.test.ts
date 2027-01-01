import { describe, expect, it } from "vitest";
import { active, body, describe as say, effect, goalChange, keepIncome, keepLimit, nearest, notes, question, reasons, removeLimit, reset, rows, setLimit, start, switchGoal, tradeOff, uses, verdict, warning, wasKept, type Limit, type Opt, type Stats } from "@/lib/hedge";

// Made-up figures with simple ratios; the engine's own numbers are tested in tests/test_hedging.py.
const st = (p: Partial<Stats> = {}): Stats => ({ value: 80000, dv01: 32, duration: 4, income: 2400, stress_loss: 6000, krdv01: [], avg_maturity: 4.5, cash: 0, yield: 4, income_years: 4.5, vol: 200, uneven: 3, gap: null, ...p });
const before = st(), cash = st({ dv01: 0, duration: 0, income: 0, stress_loss: 0, avg_maturity: 0, cash: 80000, yield: 0, income_years: null, vol: 0, uneven: 0 });
const lim = (p: Partial<Limit>): Limit => ({ key: "target_duration", text: "duration of exactly 6", value: 6, goal: false, shaped: true, without: cash, ...p });
const opt = (p: Partial<Opt>): Opt => ({ feasible: true, objective: "", metric: "dv01", tenors: [], before, after: before, limits: [], cost: null, sold: null, bought: null, all_cash: false, keeping_income: null, turnover: 0, ...p });
const longer = opt({ after: st({ dv01: 48, duration: 6, income: 3000, stress_loss: 8400 }), limits: [lim({})] });

describe("changing the goal", () => {
  it("starts as the ready-made answers expect", () => {
    expect(body([], start(), [{ year: 1, amount: 1 }])).toEqual({ holdings: [], objective: "match_duration", target_duration: 5, max_dv01: null, min_income: null, max_maturity: 30, cash: 0, max_stress_loss: null, stress_bp: 200, stress_slope: 0, liabilities: null });
  });
  it.each(["min_dv01", "min_dv01_income", "flatten_krd", "min_stress", "min_variance", "cash_match"])("drops the site's own duration for %s, without a question", (o) => {
    const f = switchGoal(start(), o);
    expect([f.target_duration, question(f, before)]).toEqual([null, null]);
    expect(switchGoal(f, "match_duration").target_duration).toBe(5);
  });
  it("keeps what was typed, even if it equals the default, until the visitor decides", () => {
    const f = switchGoal(setLimit(start(), "target_duration", 5), "min_dv01");
    expect(f.target_duration).toBe(5);
    expect(question(f, before)).toMatchObject({ field: "target_duration" });
    const kept = keepLimit(f, "target_duration"), gone = removeLimit(f, "target_duration");
    expect([kept.target_duration, question(kept, before), wasKept(kept, "target_duration")]).toEqual([5, null, true]);
    expect([gone.target_duration, question(gone, before)]).toEqual([null, null]);
    expect(wasKept(setLimit(kept, "target_duration", 7), "target_duration")).toBe(false); // another number is another decision
    expect(question(switchGoal(kept, "min_stress"), before)).toMatchObject({ field: "target_duration" });
  });
  it("works out the increase from the portfolio that is open", () => {
    const f = switchGoal(setLimit(start(), "target_duration", 6), "min_dv01");
    expect(question(f, before)!.text).toBe("Your 6-year duration requirement will increase your interest-rate risk (DV01) by about 50%, from $32.00 to $48.00.");
    expect(question(f, st({ dv01: 16, duration: 2 }))!.text).toContain("about 200%, from $16.00 to $48.00");
    expect(question(f, st({ dv01: 64, duration: 8 }))!.text).toBe("Your 6-year duration requirement fixes your interest-rate risk (DV01) at $48.00, 25% below today's. This goal could not lower it any further.");
    expect(question(f)!.text).not.toMatch(/\$|%/); // nothing to work with yet
  });
  it("keeps other typed constraints without asking when they do not get in the way", () => {
    const f = switchGoal(setLimit(setLimit(start(), "min_income", 1000), "max_maturity", 10), "min_dv01");
    expect([f.min_income, f.max_maturity, question(f, before)]).toEqual([1000, 10, null]);
  });
  it("asks when a typed DV01 limit rules out the new goal's duration", () => {
    const f = switchGoal(setLimit(start("min_dv01"), "max_dv01", 20), "match_duration");
    expect(question(f, before)).toEqual({ field: "max_dv01", text: "A duration of 5 years means a DV01 of $40.00, above your maximum of $20.00. Both cannot hold." });
    expect(question(f, st({ value: 30000 }))).toBeNull();
  });
  it("says so when a goal has no use for a typed duration, and sends none", () => {
    const f = switchGoal(setLimit(start(), "target_duration", 7), "cash_match");
    expect(uses("cash_match", "target_duration")).toBe(false);
    expect(body([], f, []).target_duration).toBeNull();
    expect(active(f).find((x) => x.key === "target_duration")).toMatchObject({ from: "unused" });
    expect(switchGoal(f, "match_duration").target_duration).toBe(7);
  });
  it("resets everything except the goal", () => {
    const f = { ...setLimit(setLimit(start("min_stress"), "min_income", 10), "max_dv01", 3), cash: 500, stress_bp: 100 };
    expect(reset(f)).toEqual(start("min_stress"));
  });
  it("lists every constraint and who set it", () => {
    const f = setLimit(start("min_dv01_income"), "max_maturity", 10);
    expect(active(f, before).map((x) => [x.key, x.from])).toEqual([["keep_income", "goal"], ["max_maturity", "you"], ["value", "always"], ["short", "always"]]);
    expect(active(f, before)[0].text).toContain("$2,400.00");
    expect(active(start()).map((x) => [x.key, x.from])).toEqual([["target_duration", "goal"], ["max_maturity", "always"], ["value", "always"], ["short", "always"]]);
  });
  it("keeps income by changing goal, or by a minimum where the goal has no such version", () => {
    expect(keepIncome(start("min_dv01"), before)).toMatchObject({ objective: "min_dv01_income", min_income: null });
    expect(keepIncome(start("min_stress"), st({ income: 1234.567 }))).toMatchObject({ objective: "min_stress", min_income: 1234.56 });
  });
  it("writes small and round numbers as typed", () => expect([say("target_duration", 1), say("target_duration", 2.25), say("min_income", 1500), say("min_income", 99.5)]).toEqual(["Duration of exactly 1 year", "Duration of exactly 2.25 years", "Annual income of at least $1,500", "Annual income of at least $99.50"]));
});

describe("explaining the result", () => {
  it("warns with the calculated increase, the cause and the way out", () => {
    expect(verdict(longer)).toBe("worse");
    const w = warning(longer)!;
    expect(w.fields).toEqual(["target_duration"]);
    expect(w.text).toBe("Your 6-year duration requirement increases your interest-rate risk (DV01) by 50.0%, from $32.00 to $48.00. An exact duration fixes DV01 at duration × value ÷ 10,000, which leaves this goal nothing to lower.");
    expect(w.instead).toBe("Without it, your interest-rate risk (DV01) would be $0.00 and your annual income $0.");
  });
  it("does not blame a constraint that makes no difference", () => {
    const r = opt({ ...longer, limits: [lim({}), lim({ key: "max_maturity", value: 10, without: longer.after! })] });
    expect(warning(r)!.fields).toEqual(["target_duration"]);
    expect(effect(r, r.limits[1])).toContain("about the same");
  });
  it("names several causes, or none when no single one is enough", () => {
    expect(warning(opt({ ...longer, limits: [lim({}), lim({ key: "min_income", value: 3000 })] }))!.text).toContain("6-year duration requirement and your $3,000 minimum income requirement each increase");
    expect(warning(opt({ ...longer, limits: [lim({ without: longer.after! })] }))).toMatchObject({ fields: [] });
  });
  it("stays quiet when the goal was reached or nothing changed", () => {
    expect(warning(opt({ after: cash }))).toBeNull();
    expect([verdict(opt({ after: cash })), verdict(opt({})), verdict(opt({ metric: "gap", after: longer.after }))]).toEqual(["met", "same", "met"]);
  });
  it("sorts every measure into better, worse or neutral", () => {
    const by = Object.fromEntries(rows(longer, false).map((x) => [x.key, x]));
    expect([by.dv01.effect, by.stress_loss.effect, by.income.effect, by.value.effect, by.duration.effect]).toEqual(["worse", "worse", "better", "neutral", "neutral"]);
    expect([by.dv01.change, by.income.change, by.value.change, by.duration.change]).toEqual(["+50.0%", "+25.0%", "no change", "+2.00"]);
  });
  it("gives no percentage where there is nothing to compare with", () => {
    const r = opt({ before: st({ income: 0, stress_loss: -500, income_years: null }), after: st({ income: 300, stress_loss: -700 }) }), by = Object.fromEntries(rows(r, true).map((x) => [x.key, x.change]));
    expect([by.income, by.stress_loss, by.income_years]).toEqual(["+$300", "\u2212$200", "–"]);
  });
  it("weighs risk against income", () => {
    const t = (p: Partial<Stats>, b = before) => tradeOff(opt({ before: b, after: st(p) }));
    expect(t({ dv01: 16, income: 1200 })).toBe("DV01 falls 50.0% and annual income falls 50.0%: each $100 of yearly income given up removes $1.33 of DV01.");
    expect(t({ dv01: 16 })).toBe("DV01 falls 50.0% with no loss of annual coupon income.");
    expect(t({ dv01: 48, income: 3000 })).toBe("DV01 rises 50.0% and annual income rises 25.0%: more income in return for more risk.");
    expect(t({ dv01: 48, income: 1200 })).toContain("more risk and less income");
    expect(t({ dv01: 0, income: 0 }, st({ income: 0 }))).toBe("DV01 falls 100.0% with no coupon income to lose.");
    expect(t({})).toBe("Neither risk nor income changes.");
  });
  it("says what was bought and sold, and when the income is less certain", () => {
    const g = (duration: number, income: number, c = 0) => ({ value: 1000, duration, income, stress_loss: 0, cash: c });
    const t = reasons(opt({ after: st({ income_years: 0.5 }), sold: g(4, 0.03), bought: g(0.3, 0.03, 0.4) }), "min_dv01_income").join(" ");
    expect(t).toContain("What it sells has an average duration of 4.00 years and pays 3.00%");
    expect(t).toContain("40% of it left in cash");
    expect(t).toContain("fixed for 0.5 years on average instead of 4.5");
    expect(reasons(opt({ after: cash, sold: g(4, 0.03), bought: g(0, 0, 1) }), "min_dv01").join(" ")).toContain("stays in cash");
    expect(reasons(opt({ after: st({ yield: 2.5 }) }), "min_dv01_income").join(" ")).toContain("from 4.00% to 2.50%, which is about $1,200 a year less");
    expect(reasons(opt({ after: cash }), "min_dv01").join(" ")).not.toContain("Coupons are not all"); // the lost income is already stated
    expect(reasons(opt({}), "match_duration")).toContain("No trades are needed.");
  });
  it("rounds the nearest possible number to the side that works", () => {
    const at = (key: string, value: number, possible: number | null) => nearest(lim({ key, value, possible }));
    expect([at("min_income", 9000, 3139.91), at("max_dv01", 1, 27.931), at("target_duration", 25, 14.559), at("max_stress_loss", 1, 300.2), at("max_maturity", 1, null)]).toEqual(["the most the other constraints allow is $3,139", "the least the other constraints allow is $27.94", "the closest the other constraints allow is 14.55 years", "the least the other constraints allow is $301", ""]);
  });
  it("puts the page's own figures in the file", () => {
    const t = notes(longer), c = goalChange(longer);
    expect(t).toContain("Goal achieved: no");
    for (const x of rows(longer, true)) expect(t).toContain(`${x.label} ${x.now} to ${x.proposed}`);
    expect(t).toContain(`${c.from} to ${c.to} (${c.by})`);
    expect(t).toMatch(/^[\x20-\x7e]*$/); // plain characters only
  });
});
