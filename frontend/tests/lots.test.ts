import { beforeEach, describe, expect, it } from "vitest";
import { combine, freeId, ignore, label, MAX_ROWS, principal, repeats, separate } from "@/lib/lots";
import { useApp } from "@/lib/store";
import type { Holding } from "@/lib/types";

const h = (id: string, p: Partial<Holding> = {}): Holding => ({ id, description: "", face: 1000, coupon: 4, maturity: "2034-11-15", issue: null, freq: 2, purchase_date: null, purchase_price: null, market_price: null, zspread: 0, ...p });
const names = (x: Holding[]) => x.map(label);

describe("repeated securities", () => {
  it("finds them whatever the case, and says how they differ", () => {
    expect(repeats([h("A"), h("B")])).toEqual([]);
    expect(repeats([h("A"), h("a ")]).map((g) => g.rows.length)).toEqual([2]);
    expect(repeats([h("A"), h("A"), h("B"), h("B", { face: 5 }), h("C"), h("C", { coupon: 5 })]).map((g) => g.same)).toEqual(["identical", "terms", "different"]);
    expect(repeats([h("A", { lot: "1" }), h("A", { lot: "2" }), h("A")])).toEqual([]);
  });
  it("combines only what can be added without losing information", () => {
    const { holdings: [x], apart } = combine([h("A", { purchase_price: 90, purchase_date: "2024-01-02" }), h("A", { face: 3000, purchase_price: 98, purchase_date: "2025-01-02" })]);
    expect([x.face, x.purchase_price, x.purchase_date, apart]).toEqual([4000, 96, null, 0]);
    const mix = combine([h("A"), h("A", { coupon: 5 }), h("A", { purchase_price: 90 }), h("A"), h("B")]);
    expect(names(mix.holdings)).toEqual(["A (lot 1)", "A (lot 2)", "A (lot 3)", "B"]);
    expect(principal(mix.holdings)).toBe(5000);
    expect(mix.apart).toBe(1);
  });
  it("numbers lots without clashing with existing names", () => {
    expect(names(separate([h("A"), h("A"), h("A", { lot: "1" }), h("B")]))).toEqual(["A (lot 2)", "A (lot 3)", "A (lot 1)", "B"]);
    expect(names(separate([h("A", { lot: "x" }), h("A", { lot: "x" })]))).toEqual(["A (lot x-1)", "A (lot x-2)"]);
    for (const f of [separate, ignore, (x: Holding[]) => combine(x).holdings]) expect(repeats(f([h("A"), h("A"), h("A", { lot: "1" }), h("a", { coupon: 1 })]))).toEqual([]);
  });
  it("ignores all but the first row", () => expect(ignore([h("A", { face: 7 }), h("A"), h("B")]).map((x) => x.face)).toEqual([7, 1000]));
  it("finds a free name", () => expect(freeId([h("bond-1"), h("BOND-3")], (n) => `BOND-${n}`)).toBe("BOND-2"));
});
describe("portfolio limit", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => h(`S${i}`));
  beforeEach(() => { useApp.setState({ holdings: [], name: "", demo: null, save: false }); });
  it("refuses a security above the limit and changes nothing", () => {
    const { setHoldings } = useApp.getState();
    expect(setHoldings(many(MAX_ROWS), "Full")).toBe(true);
    const before = useApp.getState().holdings;
    expect(setHoldings([...before, h("X")], "Other")).toBe(false);
    expect(useApp.getState().holdings).toBe(before); expect(useApp.getState().name).toBe("Full");
    expect(setHoldings(before.slice(1))).toBe(true); expect(useApp.getState().holdings).toHaveLength(MAX_ROWS - 1);
  });
  it("still lets an oversized saved portfolio be reduced", () => {
    useApp.setState({ holdings: many(MAX_ROWS + 5) });
    expect(useApp.getState().setHoldings(many(MAX_ROWS + 4))).toBe(true);
  });
});
