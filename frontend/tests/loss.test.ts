import { beforeEach, describe, expect, it } from "vitest";
import { inBox, inDollars, isStart, START } from "@/lib/loss";
import { stressBody, useApp } from "@/lib/store";

describe("loss to test", () => {
  beforeEach(() => useApp.setState({ loss: START }));
  it("starts at 5% of whichever portfolio is open", () => {
    expect(useApp.getState().loss).toEqual({ unit: "pct", n: 5 });
    expect([100531.57971567899, 44221470, 1000, 30].map((v) => inDollars(START, v))).toEqual([5027, 2211074, 50, 1.5]);
    expect(stressBody(useApp.getState(), inDollars(START, 1e6)!).target_loss).toBe(50000);
  });
  it("waits for the value instead of guessing one", () => {
    expect(inDollars(START, undefined)).toBeUndefined();
    expect(inBox(START, "usd", undefined)).toBeNull();
    expect(inDollars({ unit: "usd", n: 750 }, undefined)).toBe(750);
  });
  it("keeps what was typed: a percentage follows the portfolio, dollars do not", () => {
    const p = { unit: "pct", n: 12.5 } as const, d = { unit: "usd", n: 10000 } as const;
    expect([inDollars(p, 1000), inDollars(p, 80000)]).toEqual([125, 10000]);
    expect([inDollars(d, 1000), inDollars(d, 80000)]).toEqual([10000, 10000]);
    expect([isStart(START), isStart(p), isStart({ unit: "usd", n: 5 })]).toEqual([true, false, false]);
  });
  it("shows the same loss in either unit", () => {
    expect([inBox(START, "pct", 100531.58), inBox(START, "usd", 100531.58)]).toEqual([5, 5027]);
    expect([inBox({ unit: "usd", n: 10000 }, "usd", 80000), inBox({ unit: "usd", n: 10000 }, "pct", 80000)]).toEqual([10000, 12.5]);
  });
  it("never rounds a small loss to nothing", () => { expect(inDollars({ unit: "pct", n: 0.0001 }, 100)).toBe(0.01); });
});
