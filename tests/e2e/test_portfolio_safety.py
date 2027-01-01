"""A portfolio never breaks, double-counts or shows numbers that belong to another one. From the review of 31 December 2026."""
import re

import pytest
from playwright.sync_api import expect

from .conftest import advanced
from .test_core import NAV

HEAD = "SecurityID,FaceValue,CouponRate,MaturityDate"
ROW = lambda i, face=10000, c=4, m="2034-11-15": f"{i},{face},{c},{m}"


def upload(page, rows, name="mine.csv", head=HEAD):
    page.get_by_label("Import holdings file").set_input_files({"name": name, "mimeType": "text/csv", "buffer": "\n".join([head, *rows]).encode()})


def market_value(page):
    return page.locator("main").get_by_text("Market value", exact=True).locator("xpath=../..").locator(".font-mono").first.inner_text()


def cell(page, name):
    return page.get_by_role("cell", name=name, exact=True)


def table_rows(page):
    """Names in the holdings table, which is the first one with Delete buttons."""
    return page.locator("main table", has=page.get_by_role("button", name=re.compile("^Delete "))).first.locator("tbody tr td:first-child").all_inner_texts()


def test_security_501_is_refused_and_nothing_is_lost(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW(f"S{i}") for i in range(500)])
    page.get_by_text("500 of 500 rows loaded.").wait_for()
    page.get_by_text("is worth").wait_for()
    page.get_by_role("button", name="Add security").click()
    page.get_by_text("already has 500 securities").wait_for(timeout=4000)
    page.get_by_role("button", name="Duplicate").last.click()
    page.get_by_text("already has 500 securities").wait_for()
    page.wait_for_timeout(200)
    assert page.get_by_text("already has 500 securities").bounding_box()["y"] > 50  # the page moves to the message
    NAV(page, "Bond Pricer")
    page.get_by_role("button", name="Add to portfolio").click()
    page.get_by_text("already has 500 securities").wait_for()
    NAV(page, "Portfolio Lab")
    page.get_by_role("button", name="Delete S0", exact=True).click()
    page.get_by_role("button", name="Delete S0", exact=True).wait_for(state="hidden")
    page.get_by_role("button", name="Add security").click()
    page.get_by_label("Security ID").fill("NEW-500")
    page.get_by_role("button", name="Save security").click()
    page.get_by_role("button", name="Delete NEW-500").wait_for()  # its page, the last, is shown
    assert page.get_by_text("Could not calculate").count() == 0


def test_long_portfolio_is_shown_in_pages_with_a_search(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW(f"S{i}", 10000 + i, m=f"{2030 + i % 20}-11-15") for i in range(120)])
    page.get_by_text("is worth").wait_for()
    assert table_rows(page) == [f"S{i}" for i in range(50)]
    page.get_by_role("button", name="Next").last.click()
    page.get_by_text("51 to 100 of 120").first.wait_for()
    assert table_rows(page) == [f"S{i}" for i in range(50, 100)]
    page.wait_for_timeout(200)
    assert page.get_by_label("Find a holding").bounding_box()["y"] > 50  # back at the top of the list
    # A search looks at every page, and its buttons act on the security in that row.
    page.get_by_label("Find a holding").fill("s119")
    page.get_by_text("1 of 120", exact=True).wait_for()
    assert table_rows(page) == ["S119"] and cell(page, "10,119").count() == 1
    page.get_by_role("button", name="Edit", exact=True).click()
    assert page.get_by_label("Security ID").input_value() == "S119"
    page.get_by_label("Face value held").fill("77000")
    page.get_by_role("button", name="Save security").click()
    cell(page, "77,000").wait_for()
    page.get_by_role("button", name="Delete S119").click()
    page.get_by_text("No holding matches").wait_for()
    page.get_by_label("Find a holding").fill("")
    page.get_by_text("1 to 50 of 119").first.wait_for()
    advanced(page)
    page.get_by_role("navigation", name="Pages of risk by bond").get_by_role("button", name="Next").click()
    page.get_by_role("navigation", name="Pages of risk by bond").get_by_text("51 to 100 of 119").wait_for()
    # A new file starts again from the first page with no search.
    page.get_by_label("Find a holding").fill("S7")
    upload(page, [ROW(f"Z{i}") for i in range(60)], "second.csv")
    page.get_by_text("second is worth").wait_for()
    page.locator("[data-stale]").first.wait_for(state="detached")
    assert table_rows(page) == [f"Z{i}" for i in range(50)]


def test_chart_of_many_bonds_keeps_them_all_in_the_file(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW(f"S{i}", 1000 * (i + 1)) for i in range(60)])
    page.get_by_text("is worth").wait_for()
    NAV(page, "Reverse Stress Test")
    chart = page.locator("figure", has=page.get_by_role("img", name=re.compile("Chart: Loss by security")))
    chart.wait_for()
    said = chart.get_by_role("img").get_attribute("aria-label")
    rest = float(re.search(r"20 largest of 60\. All others together: \u2212\$([\d,]+)", said)[1].replace(",", ""))
    with page.expect_download() as d:
        chart.get_by_role("button", name="SVG").click()
    svg = open(d.value.path(), encoding="utf-8").read()
    assert "All others together" in svg and ">S59<" in svg and ">S40<" in svg and ">S39<" not in svg
    with page.expect_download() as d:
        chart.get_by_role("button", name="CSV").click()
    rows = dict(re.findall(r"^(S\d+),(-?[\d.e-]+)", open(d.value.path(), encoding="utf-8").read(), re.M))
    assert len(rows) == 60
    assert abs(sum(float(v) for k, v in rows.items() if int(k[1:]) < 40) + rest) < 1


def test_a_file_full_of_mistakes_stays_manageable(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW(f"S{i}", "oops") for i in range(300)])
    page.get_by_text("Showing the first 20 of 300").wait_for()
    assert page.get_by_role("button", name="Check and add").count() == 20
    page.get_by_role("button", name="Discard line 2", exact=True).click()
    page.get_by_text("Showing the first 20 of 299").wait_for()
    page.get_by_role("button", name="Discard all").click()
    page.get_by_text("300 discarded.").wait_for()


def test_a_bond_that_cannot_be_priced_can_still_be_deleted(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW("GOOD"), ROW("CENTURY", m="2110-11-15")])
    page.get_by_text("beyond the longest Treasury tenor").wait_for()
    page.problems.clear()
    page.get_by_role("button", name="Delete CENTURY").click(timeout=4000)
    page.get_by_text("is worth").wait_for()
    assert cell(page, "GOOD").count() == 1


@pytest.mark.parametrize("choice,face,ids", [("Combine positions", "$50,000", ["A"]), ("Keep separate lots", "$50,000", ["A (lot 1)", "A (lot 2)"]), ("Ignore repeated rows", "$30,000", ["A"])])
def test_repeated_securities_need_a_choice(page, choice, face, ids):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW("A", 20000), ROW("A", 20000), ROW("B", 10000)])
    page.get_by_text("appear more than once").wait_for(timeout=4000)
    assert page.get_by_text("is worth").count() == 0  # nothing is counted before the visitor chooses
    page.get_by_role("button", name=choice).click()
    page.get_by_text("is worth").wait_for()
    for i in [*ids, "B"]:
        assert cell(page, i).count() == 1, i
    page.locator("main").get_by_text(face, exact=True).first.wait_for()
    # Every position can be edited afterwards.
    page.get_by_role("button", name="Edit", exact=True).first.click()
    page.get_by_label("Face value held").fill("21000")
    page.get_by_role("button", name="Save security").click()
    cell(page, "21,000").wait_for()


def test_old_numbers_never_appear_under_a_new_portfolio(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW("OLD1"), ROW("OLD2")], "small.csv")
    page.get_by_text("is worth").wait_for()
    old = market_value(page)
    # Look at every painted frame: whatever is readable must describe one portfolio only.
    page.evaluate("""() => { window.frames_ = []; const look = () => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('[data-stale]').forEach((e) => e.remove());
      window.frames_.push(m.textContent); requestAnimationFrame(look); }; look(); }""")
    if "8100" not in page.url and "curve-lab.app" not in page.url:  # the local server answers too fast to show the gap
        page.route("**/api/portfolio", lambda r: (page.wait_for_timeout(700), r.continue_()))
    upload(page, [ROW(f"N{i}") for i in range(100)], "large.csv")
    page.get_by_text("$1,000,000").first.wait_for()
    frames = page.evaluate("window.frames_")
    mixed = [f for f in frames if "100 of 100 rows loaded" in f and old in f]
    assert not mixed, f"{len(mixed)} of {len(frames)} frames show the old value {old} after the new file loaded"


def test_overview_answer_follows_the_portfolio(page):
    page.goto("/")
    page.get_by_role("button", name="Calculate My Breaking Point").click()
    page.get_by_text("Long-Duration Treasury Portfolio is worth").wait_for()
    a = page.get_by_text("Long-Duration Treasury Portfolio is worth").inner_text()
    page.locator("main select").first.select_option("short")
    page.get_by_text("Short-Term Treasury Portfolio is worth").wait_for()
    page.wait_for_timeout(400)
    page.locator("[data-stale]").first.wait_for(state="detached")
    b = page.get_by_text("Short-Term Treasury Portfolio is worth").inner_text()
    money = lambda s: re.search(r"worth (\$[\d,]+)", s)[1]
    assert money(a) != money(b), (a, b)


def test_pdf_never_swaps_the_loss_target(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW("A", 5000)])
    page.get_by_text("is worth").wait_for()
    NAV(page, "Reverse Stress Test")
    page.get_by_role("button", name="Percent", exact=True).click()
    page.get_by_label("Loss to test").fill("110")
    page.get_by_role("button", name="Calculate", exact=True).click()
    page.get_by_text("must be above zero and below the portfolio value").wait_for()
    page.problems.clear()
    got = []
    page.on("download", lambda d: got.append(d))
    page.get_by_text("Export", exact=True).click()
    page.get_by_role("button", name="Portfolio risk report (PDF)").click()
    page.get_by_text("cannot be used in the report").wait_for(timeout=15000)
    assert not got
    with page.expect_download(timeout=90000) as d:
        page.get_by_role("button", name=re.compile("Use half the portfolio")).click()
    assert open(d.value.path(), "rb").read(5) == b"%PDF-"


def test_loss_starts_at_five_percent_and_keeps_what_is_typed(page):
    money = lambda t: float(t.replace("$", "").replace(",", ""))
    box, calc = page.get_by_label("Loss to test"), page.get_by_role("button", name="Calculate", exact=True)
    pick = lambda name: page.locator("main label", has_text="Portfolio").locator("select").select_option(label=f"{name} (demo)")

    def asked():
        """Loss asked for and value of the portfolio, from the settled page."""
        page.get_by_text("Has anything like this happened?").wait_for()
        page.locator("[data-stale]").first.wait_for(state="detached")
        loss = money(re.search(r"Requested (\$[\d,.]+)", page.get_by_text("Requested $").inner_text())[1])
        return loss, loss + money(re.search(r"leaving (\$[\d,]+)", page.locator("[aria-label=Answer]").inner_text())[1])

    page.goto("/")
    page.get_by_text("Example answer").wait_for()
    assert box.input_value() == "5"
    page.goto("/reverse/")
    page.get_by_role("button", name="Long-Duration Treasury Portfolio").click()
    loss, value = asked()
    assert box.input_value() == "5" and abs(loss / value - .05) < 1e-4
    page.get_by_role("button", name="Dollars", exact=True).click()
    expect(box).to_have_value(f"{loss:.0f}")
    assert page.get_by_text("Settings changed").count() == 0
    for _ in range(25):  # the box changes together with the unit: what is typed next must replace the number, not join it
        page.get_by_role("button", name="Percent", exact=True).click()
        box.fill("12")
        assert box.input_value() == "12"
        page.get_by_role("button", name="Dollars", exact=True).click()
        box.fill("700")
        assert box.input_value() == "700"
    page.get_by_role("button", name="Percent", exact=True).click()
    box.fill("12")
    page.get_by_text("Settings changed").wait_for()
    calc.click()
    page.get_by_text("Settings changed").wait_for(state="detached")
    loss, value = asked()
    assert abs(loss / value - .12) < 1e-4
    pick("Diversified Treasury Portfolio")
    page.locator("[aria-label=Answer]", has_text="(12.0%)").wait_for()
    page.get_by_text("Ways Diversified Treasury Portfolio could lose").wait_for()
    other, value = asked()
    assert other != loss and abs(other / value - .12) < 1e-4
    page.get_by_role("button", name="Dollars", exact=True).click()
    box.fill("3,000")
    calc.click()
    page.get_by_text("Requested $3,000.00").wait_for()
    pick("Treasury Bond Ladder")
    page.get_by_text("Ways Treasury Bond Ladder could lose $3,000").wait_for()
    assert asked()[0] == 3000
    expect(box).to_have_value("3,000")
    NAV(page, "Overview")
    page.get_by_role("button", name="Calculate My Breaking Point").click()
    page.get_by_text(re.compile(r"at every maturity would cost \$3,000 ")).wait_for()


def test_corrected_and_discarded_rows_are_counted(page):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, [ROW("A"), ROW("B", "oops"), ROW("C", "bad")])
    page.get_by_text("1 of 3 rows loaded.").wait_for()
    page.get_by_label("FaceValue").first.fill("20000")
    page.get_by_role("button", name="Check and add").first.click()
    page.get_by_text("2 of 3 rows loaded, including 1 you corrected.").wait_for(timeout=4000)
    page.get_by_role("button", name="Discard all").click()
    page.get_by_text("1 discarded.").wait_for()


def test_fed_chart_table_runs_forward_in_time(page):
    page.goto("/fed/")
    page.get_by_text("target rate is").wait_for()
    page.wait_for_load_state("networkidle")
    with page.expect_download() as d:
        page.get_by_role("button", name="CSV", exact=True).first.click()
    dates = re.findall(r"^(\d{4}-\d\d-\d\d),", open(d.value.path(), encoding="utf-8").read(), re.M)
    assert len(dates) > 200 and dates == sorted(dates)


def test_stress_csv_is_rectangular_and_explains_itself(page):
    import csv
    page.goto("/reverse/")
    page.get_by_role("button", name="Long-Duration Treasury Portfolio").click()
    page.get_by_role("button", name="Flattening").wait_for()
    with page.expect_download() as d:
        page.get_by_role("button", name="Download CSV").first.click()
    text = open(d.value.path(), encoding="utf-8").read()
    rows = [r for r in csv.reader(text.splitlines()) if r and not r[0].startswith("#")]
    assert len({len(r) for r in rows}) == 1, [len(r) for r in rows]
    for word in ("Portfolio: Long-Duration", "Market data", "Created", "Currency: USD", "Compounding", "Valuation", "Scenario", "Model version", "Units"):
        assert f"# {word}" in text, word


def test_small_moves_and_short_portfolios_are_described_correctly(page):
    page.goto("/reverse/")
    page.get_by_role("button", name="Short-Term Treasury Portfolio").click()
    page.get_by_text("Has anything like this happened?").wait_for()
    page.get_by_text("3-month yield was not published").wait_for(timeout=8000)
    assert page.get_by_text("30-year yield was not published").count() == 0
    page.get_by_role("button", name="Dollars", exact=True).click()
    page.get_by_label("Loss to test").fill("20")
    page.get_by_role("button", name="Calculate", exact=True).click()
    advanced(page)
    page.get_by_text("Loss achieved").wait_for()
    page.locator("[data-stale]").first.wait_for(state="detached")
    assert re.search(r"[+−]0\.\d\d\b", page.locator("main table").first.inner_text())
    page.get_by_text(re.compile("Used the lowest")).wait_for()


def test_holdings_as_cards_on_a_phone(phone):
    phone.goto("/portfolio/")
    phone.get_by_role("button", name="Diversified Treasury Portfolio").click()
    phone.get_by_text("is worth").wait_for()
    card = phone.locator("main details", has=phone.locator("summary", has_text="T-20")).first
    card.wait_for(timeout=4000)
    card.locator("summary").click()
    card.get_by_role("button", name="Edit").wait_for()
    assert phone.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1
    upload(phone, [ROW(f"S{i}") for i in range(500)])
    phone.get_by_text("mine is worth").wait_for()
    assert phone.locator("main details", has=phone.locator("summary", has_text=re.compile(r"^S\d"))).count() == 50
    phone.get_by_label("Find a holding").fill("S499")
    phone.get_by_text("1 of 500", exact=True).wait_for()
    assert phone.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1
    phone.goto("/")
    phone.get_by_role("button", name="Diversified Treasury Portfolio").click()
    phone.locator("main select").first.wait_for()
    assert phone.evaluate("(() => { const s = document.querySelector('main select'); return s.getBoundingClientRect().right - s.closest('section').getBoundingClientRect().right; })()") < 0
