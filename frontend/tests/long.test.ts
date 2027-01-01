import { describe, expect, it } from "vitest";
import { findHoldings, largest, pageAt } from "@/lib/long";
import type { Holding } from "@/lib/types";

const h = (id: string, p: Partial<Holding> = {}): Holding => ({ id, description: "", face: 1000, coupon: 4, maturity: "2034-11-15", issue: null, freq: 2, purchase_date: null, purchase_price: null, market_price: null, zspread: 0, ...p });

describe("long lists", () => {
  it("never shows a page that no longer exists", () => {
    expect([pageAt(0, 0), pageAt(3, 120), pageAt(1, 50), pageAt(1, 51), pageAt(Infinity, 500)]).toEqual([0, 2, 0, 1, 9]);
  });
  it("finds holdings by name, lot, description, coupon and maturity, in portfolio order", () => {
    const hs = [h("T-2034"), h("UTIL", { lot: "2", description: "Power company", coupon: 5.125, maturity: "2040-02-15" }), h("ZERO", { coupon: 0 })];
    expect(findHoldings(hs, "  ")).toEqual([0, 1, 2]);
    expect(findHoldings(hs, "2034")).toEqual([0, 2]);
    expect(findHoldings(hs, "nov 2034 zero")).toEqual([2]);
    for (const q of ["lot 2", "POWER", "5.125", "2040-02"]) expect(findHoldings(hs, q)).toEqual([1]);
    expect(findHoldings(hs, "nothing")).toEqual([]);
  });
  it("keeps the largest bars whatever their sign, and loses nothing from the total", () => {
    expect(largest(["a", "b"], [1, 2], 2)).toBeNull();
    expect(largest(["a", "b", "c", "d"], [1, -9, 5, null], 2)).toEqual({ cats: ["b", "c"], data: [-9, 5], rest: 1 });
  });
});
