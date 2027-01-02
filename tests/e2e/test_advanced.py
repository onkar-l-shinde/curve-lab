"""Acceptance steps 15-17 and every remaining page, plus themes, mobile, keyboard and errors."""
import re

import pytest

from .conftest import NAME, SHOTS, advanced
from .test_core import NAV

PAGES = ["", "curves", "fed", "bond", "portfolio", "reverse", "history", "attribution", "hedging", "forwards", "validation", "methodology"]


def load(page, name="Diversified Treasury Portfolio"):
    page.goto("/portfolio/")
    page.get_by_role("button", name=name).click()
    page.get_by_text("is worth").wait_for()


@pytest.mark.parametrize("path", PAGES)
def test_standard_and_advanced_differ(page, path):
    """Every page must show clearly more in Advanced, outside any closed section, and return to Standard."""
    load(page)
    if path:
        page.get_by_role("navigation", name="Main").locator(f'a[href="/{path}/"]').click()
    else:
        NAV(page, "Overview")
    bar = page.get_by_role("button", name="Show Advanced")
    bar.wait_for()
    size = lambda: page.evaluate("[document.querySelector('main').innerText.length, document.querySelectorAll('main h2, main th').length + document.querySelectorAll('main .katex-display').length]")

    def settled():
        """Size once nothing is loading and it has stopped changing."""
        old = None
        for _ in range(40):
            page.wait_for_timeout(500)
            new = size()
            if new == old and not page.locator("main [role=status]", has_text="…").count():
                return new
            old = new
        raise AssertionError("page never settled")

    std = settled()
    bar.click()
    adv = settled()
    print(path or "overview", std, adv)
    assert adv[0] > std[0] * 1.1 and adv[1] >= std[1] + 3, (std, adv)
    page.get_by_role("button", name="Back to Standard").click()
    bar.wait_for()


def test_history_three_tools(page):
    load(page)
    NAV(page, "Historical Simulator")
    page.get_by_role("button", name="2013 taper tantrum").click()
    page.get_by_text("Treasury yields repeated their moves from May 21, 2013").wait_for()
    page.get_by_role("button", name="Play", exact=True).click()
    page.get_by_role("button", name="Pause").wait_for()
    page.get_by_role("button", name="2000-2002 equity downturn").click()
    page.problems.clear()
    page.get_by_text("Curve Lab does not invent the missing yields").wait_for()
    page.problems[:] = [x for x in page.problems if "422" not in x]
    page.get_by_role("button", name="Invest through history").click()
    page.get_by_text("Where the gain came from").wait_for()
    advanced(page)
    page.get_by_text("Monthly returns", exact=True).first.wait_for()
    page.screenshot(path=f"{SHOTS}/simulator.png", full_page=True)
    page.get_by_role("button", name="Sell before maturity").click()
    page.get_by_text("Why can a safe bond lose money?").wait_for()
    page.screenshot(path=f"{SHOTS}/early.png", full_page=True)


def test_attribution(page):
    load(page)
    NAV(page, "Risk Attribution")
    page.get_by_label("Slope").fill("-2")
    page.get_by_text("Portfolio change:").wait_for()
    advanced(page)
    page.get_by_text("How stable is the first pattern?").wait_for()
    page.wait_for_timeout(600)
    page.screenshot(path=f"{SHOTS}/attribution.png", full_page=True)


def test_hedging(page):
    load(page)
    NAV(page, "Hedging & Optimization")
    page.get_by_text("This hypothetical mix changes duration").wait_for()
    page.get_by_label("Goal").select_option("min_dv01")
    page.get_by_label(re.compile("Target duration")).fill("")
    page.get_by_label(re.compile("Minimum annual income")).fill("900000")
    page.get_by_role("button", name="Find allocation").click()
    page.get_by_text("No allocation meets all of these constraints").wait_for()
    page.get_by_label(re.compile("Minimum annual income")).fill("")
    page.get_by_label("Goal").select_option("cash_match")
    page.get_by_role("button", name="Add payment").click()
    page.get_by_role("button", name="Find allocation").click()
    advanced(page)
    page.get_by_text("Funding these payments would cost").wait_for()
    page.screenshot(path=f"{SHOTS}/hedging.png", full_page=True)


def test_forwards_and_validation(page):
    page.goto("/forwards/")
    page.get_by_role("button", name="Advanced", exact=True).click()
    page.get_by_text("Diebold-Mariano vs no change").wait_for()
    page.get_by_role("button", name="5-year rate, 5 years ahead").click()
    page.get_by_text("About 6 independent", exact=True).wait_for()
    page.screenshot(path=f"{SHOTS}/forwards.png", full_page=True)
    NAV(page, "Check the Math")
    page.get_by_text("pass/fail checks pass").wait_for(timeout=40000)
    assert page.get_by_text("✕ Fail").count() == 0
    page.screenshot(path=f"{SHOTS}/validation.png", full_page=True)


def test_dark_theme_dialog_and_keyboard(page):
    page.goto("/")
    page.get_by_role("button", name=re.compile("Switch to dark")).click()
    page.get_by_role("button", name="Calculate My Breaking Point").click()
    page.get_by_text(re.compile(r"Yields rising \d+")).wait_for()
    page.screenshot(path=f"{SHOTS}/overview-dark.png")
    advanced(page)
    page.get_by_role("button", name="What is DV01?").first.click()
    page.get_by_role("dialog").wait_for()
    page.keyboard.press("Escape")
    page.get_by_role("dialog").wait_for(state="hidden")
    page.reload()
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    if NAME == "webkit":  # by default Safari leaves links out of the Tab order
        page.get_by_role("link", name="Skip to content").focus()
    else:
        page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.textContent") == "Skip to content"


def test_not_found_page(page):
    page.goto("/nothing-here/")
    page.get_by_role("heading", name="Page not found").wait_for()
    page.problems.clear()


@pytest.mark.parametrize("path", PAGES[:6])
def test_mobile_a(phone, path):
    mobile(phone, path)


@pytest.mark.parametrize("path", PAGES[6:])
def test_mobile_b(phone, path):
    mobile(phone, path)


def mobile(phone, path):
    phone.goto("/portfolio/")
    phone.get_by_role("button", name="Diversified Treasury Portfolio").click()
    phone.get_by_label("Save this portfolio in this browser").check()
    phone.goto(f"/{path}/" if path else "/")
    phone.get_by_role("heading", level=1).wait_for()
    assert phone.get_by_role("contentinfo").get_by_role("link", name="View the code on GitHub").get_attribute("href") == "https://github.com/onkar-l-shinde/curve-lab"
    phone.wait_for_load_state("networkidle")
    phone.wait_for_timeout(300)
    assert phone.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, "page scrolls sideways"
    phone.get_by_role("button", name="Show Advanced").click()
    phone.wait_for_load_state("networkidle")
    phone.wait_for_timeout(300)
    assert phone.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, "Advanced scrolls sideways"
    phone.get_by_role("button", name="Back to Standard").click()
    if path in ("", "reverse"):
        phone.screenshot(path=f"{SHOTS}/mobile-{path or 'overview'}.png")
    phone.get_by_role("button", name="Menu").click()
    phone.get_by_role("link", name="Yield Curves").first.wait_for()
