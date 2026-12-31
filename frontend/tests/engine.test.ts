import { describe, expect, it } from "vitest";
import { answerKey, forToday } from "../lib/engine";

describe("ready-made answers", () => {
  it("builds the same key whatever the field order", () => {
    expect(answerKey("portfolio", { b: 4.0, a: [{ d: null, c: "é" }] })).toBe('portfolio{"a":[{"c":"é","d":null}],"b":4}');
    expect(answerKey("curve?compounding=2")).toBe("curve?compounding=2");
  });
  const at = (s: string) => Date.parse(s);
  it("counts data age from today, not from when the file was written", () => {
    const m = { last: "2026-12-29", age_days: 0, stale: false };
    expect(forToday("meta", m, at("2026-12-30T15:00:00Z"))).toMatchObject({ age_days: 1, stale: false });
    expect(forToday("meta", m, at("2027-01-09T00:00:00Z"))).toMatchObject({ age_days: 11, stale: true });
  });
  it("moves to the next Fed meeting on Washington dates", () => {
    const a = { start: "2027-01-26", end: "2027-01-27", scheduled: true, projections: false }, b = { start: "2027-03-16", end: "2027-03-17", scheduled: true, projections: true };
    const f = { next: { ...a, days: 40 }, upcoming: [a, b] }, next = (t: string) => forToday("fed", f, at(t)).next;
    expect(next("2027-01-20T12:00:00Z")).toMatchObject({ end: "2027-01-27", days: 7 });
    expect(next("2027-01-28T02:00:00Z")).toMatchObject({ end: "2027-01-27", days: 0 });
    expect(next("2027-01-28T12:00:00Z")).toMatchObject({ end: "2027-03-17", days: 48 });
    expect(next("2028-01-01T12:00:00Z")).toBeNull();
  });
});
