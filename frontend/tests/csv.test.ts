import { describe, expect, it } from "vitest";
import { cell, holdingRows, importCsv, importRows, isoDate, parseCsv, toCsv } from "@/lib/csv";
import { aboutLines, csvFile, facts, unitOf } from "@/lib/exports";
import { bp, bp1, bps, num, pct, usd, usdS } from "@/lib/format";

const head = "SecurityID,Description,FaceValue,CouponRate,IssueDate,MaturityDate,PurchaseDate,PurchasePrice,CouponFrequency,MarketPrice,ZSpread";
describe("CSV import", () => {
  it("loads valid rows and explains rejected ones", () => {
    const r = importCsv(`${head}\nA,"Note, 10Y","10,000",4.25,,2034-11-15,,99.5,2,,\nB,,abc,4,,2034-11-15,,,,,\nC,,1000,4,,2020-01-01,,,,,\nD,,1000,0,,11/15/2030,,,,,`, "2026-12-29");
    expect(r.holdings.map((h) => [h.id, h.face, h.freq])).toEqual([["A", 10000, 2], ["D", 1000, 0]]);
    expect(r.holdings[1].maturity).toBe("2030-11-15");
    expect(r.rejected.map((x) => x.line)).toEqual([3, 4]);
    expect(r.rejected[0].errors[0]).toContain("FaceValue");
    expect(r.rejected[1].errors[0]).toContain("matured");
  });
  it("reports missing columns, empty and oversized files", () => {
    expect(importCsv("a,b\n1,2", "2026-01-01").fatal).toContain("SecurityID");
    expect(importCsv(head, "2026-01-01").fatal).toBeTruthy();
    expect(importCsv(head + "\n" + "A,,1,1,,2040-01-01,,,,,\n".repeat(501), "2026-01-01").fatal).toContain("limit");
  });
  it("round-trips holdings", () => {
    const h = [{ id: "X", description: 'say "hi", ok', face: 5000, coupon: 3.5, maturity: "2031-02-15", issue: null, freq: 2, purchase_date: null, purchase_price: 101.25, market_price: null, zspread: -12 }];
    expect(importCsv(toCsv(holdingRows(h)), "2026-01-01").holdings).toEqual(h);
    // Exported files carry their description above the columns, and lots keep their numbers.
    const lots = [{ ...h[0], lot: "1" }, { ...h[0], lot: "2" }];
    const back = importCsv(csvFile("Holdings", holdingRows(lots), { portfolio: "A, B\n#2", compounding: "x", valuation: "y", scenario: "z", notes: "n", units: "u" }), "2026-01-01");
    expect(back.holdings).toEqual(lots); expect(back.rejected).toEqual([]);
  });
  it("accepts common names, title rows and tabs, and named months", () => {
    const r = importRows([["My bonds"], ["CUSIP", "Par Value", "Coupon", "Maturity", "Broker"], ["912", "1,00,000", "4.25%", "15-Nov-2034", "x"], ["913", "25,000", "4", "Nov 15, 2030", "x"]], "2026-12-29");
    expect(r.holdings.map((h) => [h.id, h.face, h.coupon, h.maturity])).toEqual([["912", 100000, 4.25, "2034-11-15"], ["913", 25000, 4, "2030-11-15"]]);
    expect(importCsv("ID\tFace\tCoupon\tMaturity\nA\t1000\t4\t2034-11-15", "2026-12-29").holdings).toHaveLength(1);
  });
  it("refuses values that could be misread", () => {
    const one = (face: string, c: string, m = "2034-11-15") => importRows([["ID", "Face", "Coupon", "Maturity"], ["A", face, c, m]], "2026-12-29").rejected[0]?.errors.join();
    expect(one("1000", "4,25")).toContain("point for decimals"); expect(one("1000", "0.0425")).toContain("fraction"); expect(one("1000", "4", "15/11/2034")).toContain("month first"); expect(one("1000", "4", "15-Foo-2034")).toBeTruthy();
    expect(importRows([["ID", "Quantity", "Coupon", "Maturity"], ["A", "10", "4", "2034-11-15"]], "2026-12-29").fatal).toContain("Quantity");
  });
  it("rejects impossible dates", () => { expect(isoDate("2026-02-30")).toBeNull(); expect(isoDate("13/01/2026")).toBeNull(); });
  it("handles quotes, CRLF and BOM", () => expect(parseCsv('\uFEFFa,"b ""q"""\r\n1,"x\ny"\r\n')).toEqual([["a", 'b "q"'], ["1", "x\ny"]]));
});
describe("CSV export safety", () => {
  it("neutralizes formulas but keeps negative numbers", () => {
    expect(cell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)"); expect(cell("+1+cmd")).toBe("'+1+cmd"); expect(cell("@x")).toBe("'@x"); expect(cell(-12.5)).toBe("-12.5"); expect(cell("-1+2")).toBe("'-1+2");
    expect(toCsv([["a,b", null]])).toBe('"a,b",\r\n');
  });
});
describe("formatting", () => {
  it("never shows negative zero or hides signs", () => { expect(usd(-0.001)).toBe("$0"); expect(usdS(5)).toBe("+$5"); expect(usd(-1234.5, 2)).toBe("\u2212$1,234.50"); expect(bp(-0.2, 0)).toBe("0 bp"); expect(bp(12)).toBe("+12 bp"); expect(pct(0.0525)).toBe("5.25%"); expect(pct(-0.0001, 1)).toBe("0.0%"); expect(num(null)).toBe("–"); });
});
describe("small moves in basis points", () => {
  it("keeps decimals only where they matter", () => {
    expect([64.36, 5, 5.34, 0.327, -0.051, -0.001, 100].map((v) => bp(v))).toEqual(["+64 bp", "+5 bp", "+5.3 bp", "+0.33 bp", "\u22120.05 bp", "0 bp", "+100 bp"]);
    expect([64.36, 5, 0.327].map(bp1)).toEqual(["+64.4 bp", "+5.0 bp", "+0.33 bp"]);
    expect([64.36, -0.327, 2].map(bps)).toEqual(["64", "0.33", "2"]);
  });
});
describe("file descriptions", () => {
  it("states what a reader needs, one unquoted line each", () => {
    facts.model = "1.1.0"; facts.last = "2026-12-30";
    const l = aboutLines("Reverse stress test", { portfolio: "My, \"big\"\nportfolio", scenario: "Target loss $10,000", compounding: "c", valuation: "v", units: "u" }, new Date("2026-12-31T10:20:30Z"));
    expect(l).toEqual(["# Curve Lab: Reverse stress test", "# Portfolio: My; 'big' portfolio", "# Market data: US Treasury par yields observed 2026-12-30", "# Created: 2026-12-31 10:20 UTC", "# Currency: USD", "# Units: u", "# Compounding: c", "# Valuation: v", "# Scenario: Target loss $10000", "# Model version: Curve Lab 1.1.0"]);
    expect(l.length).toBeLessThan(15); // importRows skips up to 15 lines above the column names
  });
  it("reads units from the chart's own number format", () => {
    expect([usd(1), bp(1), pct(1), "1.00%", "1.000"].map(unitOf)).toEqual(["US dollars", "Basis points", "Fractions (0.05 means 5%)", "Percent (4.25 means 4.25%)", "Plain numbers"]);
  });
});
