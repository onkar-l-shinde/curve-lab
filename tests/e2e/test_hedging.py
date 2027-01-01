"""Hedging & Optimization as a visitor uses it: a requirement never works against a new goal unnoticed. From the report of 1 January 2027."""
import re

import pytest

from .conftest import advanced
from .test_core import NAV
from .test_portfolio_safety import ROW, upload

SIX = [ROW("A", 10000, 2.5, "2028-05-15"), ROW("B", 10000, 3, "2029-02-15"), ROW("C", 10000, 2.25, "2029-11-15"), ROW("D", 10000, 2.75, "2030-08-15"), ROW("E", 10000, 2.5, "2031-05-15"), ROW("F", 10000, 2, "2031-11-15")]
GOAL = lambda page: page.get_by_label("Goal", exact=True)
DURATION = lambda page: page.get_by_label(re.compile("^Target duration"))
INCOME = lambda page: page.get_by_label(re.compile("^Minimum annual income"))
press = lambda page, name: page.get_by_role("button", name=name, exact=True).click()
listed = lambda page: page.get_by_role("group", name="Active constraints")


def hedging(page, rows):
    page.goto("/portfolio/")
    page.get_by_text("No holdings yet").wait_for()
    upload(page, rows)
    page.get_by_text("is worth").wait_for()
    if page.viewport_size["width"] < 1000:
        page.get_by_role("button", name="Menu").click()
        page.get_by_role("navigation", name="Main").get_by_role("link", name="Hedging & Optimization").click()
    else:
        NAV(page, "Hedging & Optimization")
    page.get_by_text("This hypothetical mix changes duration").wait_for()


def table(page):
    """The before and after table as {measure: (now, proposed, change)}."""
    t = page.locator("main section", has=page.get_by_role("heading", name="Before and after", exact=True)).last.locator("tbody tr")
    return {r[0]: tuple(r[1:]) for r in ([c.strip() for c in row.split("\t")] for row in t.evaluate_all("rs => rs.map(r => [...r.cells].map(c => c.innerText).join('\\t'))"))}


dollars = lambda s: float(s.replace("$", "").replace(",", "").replace("\u2212", "-"))


def test_the_default_duration_goes_away_and_all_cash_is_explained(page):
    hedging(page, SIX)
    listed(page).get_by_text("Duration of exactly 5 years").wait_for()
    GOAL(page).select_option("min_dv01")
    assert DURATION(page).input_value() == "" and listed(page).get_by_text("Duration of exactly").count() == 0
    assert page.get_by_role("button", name="Keep requirement").count() == 0  # it was the site's number, so there is nothing to ask
    press(page, "Find allocation")
    box = page.get_by_role("alert", name="This answer is all cash")
    box.wait_for()
    t = table(page)
    assert t["Interest-rate risk (DV01)"][1:] == ("$0.00", "\u2212100.0%") and t["Annual coupon income"] == ("$1,500", "$0", "\u2212100.0%")
    assert "$1,500 a year" in box.inner_text() and "all of your coupon income" in box.inner_text()
    press(page, "Keep my current income instead")
    page.get_by_text("with no loss of annual coupon income").wait_for()
    assert GOAL(page).input_value() == "min_dv01_income"
    n = table(page)
    assert n["Annual coupon income"] == ("$1,500", "$1,500", "no change") and n["Value"][2] == "no change" and 0 < dollars(n["Interest-rate risk (DV01)"][1]) < dollars(n["Interest-rate risk (DV01)"][0])
    assert n["Interest-rate risk (DV01)"][1] in page.get_by_role("region", name="Answer").inner_text()
    page.get_by_text("Goal achieved").wait_for()
    page.get_by_text("The income is less certain").wait_for()  # short bonds must be reinvested


def test_a_typed_duration_is_kept_only_if_the_visitor_says_so(page):
    hedging(page, SIX)
    DURATION(page).fill("6")
    GOAL(page).select_option("min_dv01")
    ask = page.get_by_role("alert", name="Keep this requirement for the new goal?")
    ask.wait_for()
    said = re.search(r"increase your interest-rate risk \(DV01\) by about (\d+)%, from \$([\d.]+\d) to \$([\d.]+\d)", ask.inner_text())
    assert DURATION(page).input_value() == "6" and page.get_by_role("button", name="Find allocation").is_disabled()
    ask.get_by_role("button", name="Review constraints").click()
    assert DURATION(page).evaluate("e => e === document.activeElement")
    press(page, "Keep requirement")
    ask.wait_for(state="detached")
    press(page, "Find allocation")
    warn = page.get_by_role("alert", name="This answer raises the risk you asked to lower")
    warn.wait_for()
    now, then, change = table(page)["Interest-rate risk (DV01)"]
    assert (dollars(now), dollars(then)) == (float(said[2]), float(said[3])) and abs(float(change.strip("+%")) - int(said[1])) <= .5  # the estimate before equals the result after
    assert change.strip("+") in warn.inner_text() and "You chose to keep it" in warn.inner_text()
    page.get_by_text("Goal not achieved").wait_for()
    # Typed while this goal is selected: the result asks instead.
    DURATION(page).fill("7")
    press(page, "Find allocation")
    warn.get_by_role("button", name="Keep requirement").click()
    warn.get_by_text("You chose to keep it").wait_for()
    press(page, "Remove requirement")
    page.get_by_role("alert", name="This answer is all cash").wait_for()
    assert DURATION(page).input_value() == "" and warn.count() == 0
    # The same choice can be refused at once, and another goal starts clean.
    GOAL(page).select_option("match_duration")
    DURATION(page).fill("3")
    GOAL(page).select_option("min_dv01_income")
    press(page, "Remove requirement")
    assert DURATION(page).input_value() == "" and page.get_by_role("button", name="Find allocation").is_enabled()


def test_impossible_constraints_are_named_and_reset_clears_them(page):
    hedging(page, SIX)
    GOAL(page).select_option("min_dv01_income")
    INCOME(page).fill("9000")
    press(page, "Find allocation")
    box = page.get_by_role("alert", name="No allocation meets all of these constraints")
    box.wait_for()
    most = re.search(r"the most the other constraints allow is \$([\d,]+)", box.inner_text())[1].replace(",", "")
    assert "Nothing was relaxed for you" in box.inner_text() and page.get_by_role("region", name="Answer").count() == 0 and INCOME(page).input_value() == "9000"
    INCOME(page).fill(most)
    press(page, "Find allocation")
    page.get_by_role("region", name="Answer").wait_for()
    assert dollars(table(page)["Annual coupon income"][1]) >= float(most)
    advanced(page)
    page.get_by_label(re.compile("^Maximum DV01")).fill("1")
    page.get_by_label("Longest maturity allowed").fill("7")
    assert listed(page).get_by_text("Set by you").count() == 3
    press(page, "Reset constraints")
    assert listed(page).get_by_text("Set by you").count() == 0 and INCOME(page).input_value() == "" and page.get_by_label("Longest maturity allowed").input_value() == "30" and GOAL(page).input_value() == "min_dv01_income"
    page.get_by_text("Settings changed since the last calculation").wait_for()


def test_the_file_says_what_the_page_says(page):
    hedging(page, SIX)
    DURATION(page).fill("5.5")
    GOAL(page).select_option("min_dv01")
    press(page, "Keep requirement")
    press(page, "Find allocation")
    page.get_by_text("Goal not achieved").wait_for()
    advanced(page)
    with page.expect_download() as d:
        press(page, "Download CSV")
    text = open(d.value.path(), encoding="utf-8-sig").read()
    plain = lambda s: re.sub(r"(?<=\d),(?=\d{3})", "", s).replace("\u2212", "-")
    shown = table(page)
    assert len(shown) >= 10 and "Goal achieved: no" in text and "Warning: Your 5.5-year duration requirement increases" in text and "Duration of exactly 5.5 years" in text and "Goal: Lowest total interest-rate risk" in text
    for name, (now, then, _) in shown.items():
        assert f"{plain(name).replace(',', ';')} {plain(now)} to {plain(then)}" in text, name
    rows = [r.split(",") for r in text.splitlines() if r and not r.startswith("#")][1:]
    assert round(sum(float(r[3]) for r in rows)) == dollars(shown["Value"][1]) and abs(sum(float(r[4]) for r in rows)) < 1e-4


def test_zero_coupon_bonds(page):
    hedging(page, [ROW("Z1", 10000, 0, "2030-11-15"), ROW("Z2", 20000, 0, "2036-11-15")])
    GOAL(page).select_option("min_dv01_income")
    press(page, "Find allocation")
    box = page.get_by_role("alert", name="This answer is all cash")
    box.wait_for()
    assert "pay no coupons" in box.inner_text() and "average yield of" in box.inner_text() and box.get_by_role("button", name="Keep my current income instead").count() == 0
    box.get_by_role("button", name="Review constraints").click()
    assert DURATION(page).evaluate("e => e === document.activeElement")


def test_500_bonds(page):
    hedging(page, [ROW(f"S{i}", 1000 * (1 + i % 90), (i % 24) / 4, f"{2028 + i % 27}-{1 + i % 12:02d}-15") for i in range(500)])
    GOAL(page).select_option("min_dv01_income")
    press(page, "Find allocation")
    page.get_by_text("with no loss of annual coupon income").wait_for()
    t = table(page)
    assert t["Value"][0] == t["Value"][1] and t["Annual coupon income"][0] == t["Annual coupon income"][1]


@pytest.mark.parametrize("dark", [False, True])
def test_phone(phone, dark):
    page = phone
    hedging(page, SIX)
    if dark:
        page.get_by_role("button", name="Switch to dark theme").click()
    DURATION(page).fill("6")
    GOAL(page).select_option("min_dv01")
    press(page, "Keep requirement")
    press(page, "Find allocation")
    page.get_by_text("Goal not achieved").wait_for()
    wide = "() => document.documentElement.scrollWidth <= innerWidth"
    assert page.evaluate(wide)
    t = page.locator("main section", has=page.get_by_role("heading", name="Before and after", exact=True)).last.locator("table")
    assert t.evaluate("e => e.scrollWidth <= e.parentElement.clientWidth + 1"), "the change column is cut off"
    press(page, "Remove requirement")
    page.get_by_role("alert", name="This answer is all cash").wait_for()
    assert page.evaluate(wide)
