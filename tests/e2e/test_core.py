"""Acceptance steps 1-14, 18-20: curve, bond, portfolio, reverse stress, exports, no login."""
import re

from .conftest import SHOTS, advanced

NAV = lambda p, name: p.get_by_role("navigation", name="Main").get_by_role("link", name=name).click()


def test_overview_and_breaking_point(page):
    page.goto("/")
    page.get_by_role("img", name=re.compile("Treasury par yield curve")).wait_for()
    page.get_by_text(re.compile(r"Observed end-of-day yields, \w+ \d+, 20\d\d")).wait_for()
    page.get_by_role("button", name="Calculate My Breaking Point").click()
    page.get_by_text(re.compile(r"Yields rising \d+ basis points")).wait_for()
    page.get_by_text(re.compile("^Calculating")).first.wait_for(state="hidden")
    page.screenshot(path=f"{SHOTS}/overview.png")
    page.get_by_role("link", name="See every scenario").click()
    page.get_by_role("button", name="Least unusual combination").wait_for()


def test_curves_compare_and_history(page):
    page.goto("/curves/")
    advanced(page)
    page.get_by_text("Smoothed models compared").wait_for()
    page.get_by_label("Curve date").fill("2023-07-04")
    page.get_by_text("No observation that day; showing Jul 3, 2023").wait_for()
    page.get_by_role("button", name="vs Aug 2020").click()
    page.get_by_label("Show change").check()
    page.get_by_role("button", name="Forward", exact=False).first.click()
    page.get_by_text("Smoothed models compared").wait_for()
    s = page.get_by_label("Month", exact=True)
    s.fill("120")
    page.get_by_role("button", name="Analyze this date").click()
    page.get_by_role("cell", name="5Y").first.wait_for()
    with page.expect_download() as d:
        page.get_by_role("button", name="Download CSV").click()
    assert "par_yield_pct_observed" in open(d.value.path()).read()


def test_bond_reference_prices(page):
    page.goto("/bond/")
    page.get_by_role("button", name="Load textbook example").click()
    for shock, price in (("−100 bp", "$10,858.43"), ("+100 bp", "$9,220.54")):
        page.get_by_role("button", name=shock, exact=True).click()
        page.get_by_test_id("shocked").filter(has_text=price).wait_for()
    page.get_by_label("Rate change in basis points").fill("0")
    page.get_by_test_id("shocked").filter(has_text="$10,000.00").wait_for()
    page.screenshot(path=f"{SHOTS}/bond.png")
    page.get_by_role("button", name="A market price").click()
    page.get_by_label("Clean price per 100 of face").fill("95")
    page.get_by_text("$9,500.00").first.wait_for()
    page.get_by_role("button", name="Add to portfolio").click()
    NAV(page, "Portfolio Lab")
    page.get_by_role("cell", name="BOND-1", exact=True).wait_for()


def test_portfolio_csv_edit_and_exports(page):
    page.goto("/portfolio/")
    page.get_by_role("button", name="Import holdings").click()
    page.get_by_text("Which files work:").wait_for()
    page.screenshot(path=f"{SHOTS}/import.png")
    with page.expect_download() as d:
        page.get_by_role("button", name="Download template").click()
    head = open(d.value.path()).read().splitlines()[0]
    csv = f"{head}\nUST-A,Note,50000,4.25,2024-11-15,2034-11-15,,99,2,,0\nUST-B,Bond,50000,4.5,2024-11-15,2054-11-15,,,2,,0\nUST-C,Bond,oops,4,,2040-01-15,,,,,"
    page.get_by_label("Import holdings file").set_input_files({"name": "mine.csv", "mimeType": "text/csv", "buffer": csv.encode()})
    page.get_by_text("2 of 3 rows loaded.").wait_for()
    page.get_by_label("FaceValue").fill("20000")
    page.get_by_role("button", name="Check and add").click()
    page.get_by_role("cell", name="UST-C", exact=True).wait_for()
    page.get_by_role("button", name="Duplicate").first.click()
    page.get_by_role("cell", name="UST-A-copy", exact=True).wait_for()
    page.get_by_role("button", name="Delete UST-A-copy").click()
    page.get_by_role("button", name="Edit", exact=True).first.click()
    page.get_by_label("Face value held").fill("60000")
    page.get_by_role("button", name="Save security").click()
    page.get_by_role("cell", name="60,000").wait_for()
    page.get_by_text("Export", exact=True).click()
    with page.expect_download(timeout=40000) as d:
        page.get_by_role("button", name="Portfolio risk report (PDF)").click()
    assert open(d.value.path(), "rb").read(5) == b"%PDF-"
    page.get_by_label("Save this portfolio in this browser").check()
    page.reload()
    page.get_by_role("cell", name="UST-B", exact=True).wait_for()
    page.screenshot(path=f"{SHOTS}/portfolio.png")
    page.get_by_role("button", name="Delete my data").click()
    page.get_by_text("No holdings yet").wait_for()
    assert page.evaluate("localStorage.length") == 0


def test_excel_import(page, tmp_path):
    """Title row, other column names, real date cells and a percent-formatted coupon."""
    import datetime as dt
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    for row in (["My bonds"], [], ["CUSIP", "Par Value", "Coupon", "Maturity"], ["EXCEL-A", 25000, 0.0425, dt.date(2034, 11, 15)], ["EXCEL-B", 10000, 0.045, dt.date(2054, 11, 15)]):
        ws.append(row)
    for r in (4, 5):
        ws.cell(r, 3).number_format = "0.00%"
    wb.save(tmp_path / "bonds.xlsx")
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    page.get_by_label("Import holdings file").set_input_files(tmp_path / "bonds.xlsx")
    page.get_by_text("2 of 2 rows loaded.").wait_for()
    row = page.get_by_role("row").filter(has_text="EXCEL-A")
    row.wait_for()
    assert all(x in row.inner_text() for x in ("25,000", "4.250%", "Nov 15, 2034"))
    page.get_by_label("Import holdings file").set_input_files({"name": "x.xlsx", "mimeType": "application/octet-stream", "buffer": b"not excel"})
    page.get_by_text("could not be read").wait_for()
    page.get_by_label("Import holdings file").set_input_files({"name": "x.pdf", "mimeType": "application/pdf", "buffer": b"%PDF"})
    page.get_by_text("That file type cannot be read").wait_for()


def test_reverse_full_and_infeasible(page):
    page.goto("/reverse/")
    page.get_by_role("button", name="Long-Duration Treasury Portfolio").click()
    page.get_by_text("Has anything like this happened?").wait_for()
    page.get_by_role("button", name="Least unusual combination").wait_for()
    advanced(page)
    page.get_by_role("heading", name="Solver diagnostics").wait_for()
    page.get_by_text("Loss achieved").scroll_into_view_if_needed()
    page.screenshot(path=f"{SHOTS}/reverse.png", full_page=True)
    page.get_by_role("button", name="Flattening").click()
    page.get_by_role("button", name="Percent", exact=True).click()
    page.get_by_label("Loss to test").fill("60")
    page.get_by_role("button", name="Calculate", exact=True).click()
    page.get_by_text("cannot produce a loss").wait_for()
    page.get_by_role("button", name="Dollars").click()
    page.get_by_label("Loss to test").fill("8000")
    page.get_by_role("button", name="Calculate", exact=True).click()
    page.get_by_role("button", name="Minimum statistical distance").click()
    with page.expect_download() as d:
        page.get_by_role("button", name="Download research graphic").click()
    d.value.save_as(f"{SHOTS}/research-graphic.png")
    page.get_by_role("button", name="Replay").first.click()
    page.get_by_text("Gain or loss as the episode unfolds").wait_for()


def test_chart_exports_and_table(page):
    page.goto("/")
    page.get_by_role("button", name="Table", exact=True).first.click()
    page.get_by_role("columnheader", name="Par yield (observed)").wait_for()
    page.get_by_role("button", name="Chart", exact=True).first.click()
    for t, magic in (("PNG", b"\x89PNG"), ("SVG", b"<svg"), ("CSV", b'"Maturity')):
        with page.expect_download() as d:
            page.get_by_role("button", name=t, exact=True).first.click()
        ok = open(d.value.path(), "rb").read(9).startswith(magic)
        assert ok, t


def test_fed(page):
    page.goto("/fed/")
    ix = page.request.get("/api/index.json")  # present only in the hosted copy
    r = page.request.get("/api/" + (ix.json()["files"]["fed"] if ix.ok else "fed")).json()
    page.get_by_text("target rate is").wait_for()
    text = page.locator("main").inner_text()
    assert f"{r['current']['low']:.2f}% to {r['current']['high']:.2f}%" in text
    assert page.locator("main canvas, main svg").count()
    with page.expect_download() as d:
        page.get_by_role("button", name="Download CSV").click()
    assert "decision_date" in open(d.value.path(), encoding="utf-8-sig").readline()
    page.wait_for_load_state("networkidle")  # leaving mid-load makes Firefox report cancelled scripts
    page.goto("/")
    page.get_by_text("Federal Reserve target rate").wait_for()
