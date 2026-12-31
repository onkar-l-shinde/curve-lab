"""Browser tests against a running server: set CURVELAB_URL (default http://127.0.0.1:8000).

CURVELAB_BROWSER picks a Playwright channel ("msedge", "chrome") or engine ("chromium", "firefox", "webkit").
"""
import os

import pytest
from playwright.sync_api import sync_playwright

URL = os.getenv("CURVELAB_URL", "http://127.0.0.1:8000")
NAME = os.getenv("CURVELAB_BROWSER", "msedge" if os.name == "nt" else "chromium")
SHOTS = os.getenv("CURVELAB_SHOTS", "docs/screenshots")


def advanced(page):
    page.get_by_role("button", name="Show Advanced").click()


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(channel=NAME) if NAME in ("msedge", "chrome") else getattr(p, NAME).launch()
        yield b
        b.close()


def _open(browser, **kw):
    ctx = browser.new_context(base_url=URL, accept_downloads=True, **kw)
    page = ctx.new_page()
    page.set_default_timeout(90000 if os.getenv("CURVELAB_STATIC_SITE") else 20000)  # the hosted copy starts its engine in the browser
    page.problems = []
    # Not faults: requests the page cancels itself when an input changes, and Firefox's own notices (2152398850 is its code for a cancelled load, try_table a remark about the Python runtime's build).
    cancelled = ("ERR_ABORTED", "NS_BINDING_ABORTED", "Load request cancelled")
    page.on("console", lambda m: page.problems.append(f"console: {m.text}") if m.type in ("error", "warning") and "MathML" not in m.text and "accentunder" not in m.text and "microtasks" not in m.text and "2152398850" not in m.text and "try_table" not in m.text else None)
    page.on("pageerror", lambda e: page.problems.append(f"exception: {e}"))
    page.on("requestfailed", lambda r: page.problems.append(f"failed: {r.url} {r.failure}") if not any(x in (r.failure or "") for x in cancelled) else None)
    page.on("response", lambda r: page.problems.append(f"{r.status}: {r.url}") if r.status >= 400 else None)
    return ctx, page


@pytest.fixture
def page(browser):
    ctx, p = _open(browser, viewport={"width": 1440, "height": 900})
    yield p
    ctx.close()
    assert not p.problems, p.problems


@pytest.fixture
def phone(browser):
    ctx, p = _open(browser, viewport={"width": 390, "height": 844}, device_scale_factor=2, **({} if NAME == "firefox" else {"is_mobile": True}), has_touch=True)
    yield p
    ctx.close()
    assert not p.problems, p.problems
