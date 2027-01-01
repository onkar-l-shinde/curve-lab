"""The hosted copy: no server, so the engine runs in the visitor's browser. Needs the built site:

python -m scripts.build_site && python -m scripts.build_site --serve 8100
CURVELAB_URL=http://127.0.0.1:8100 CURVELAB_STATIC_SITE=1 python -m pytest -o addopts= tests/e2e
"""
import json
import math
import os
import re
import time

import pytest

from .conftest import URL, advanced
from .test_core import NAV

pytestmark = pytest.mark.skipif(not os.getenv("CURVELAB_STATIC_SITE"), reason="tests the hosted copy only")
ENGINE = re.compile(r"/engine/")
CONNECTION = "Object.defineProperty(Navigator.prototype, 'connection', {configurable: true, get: () => ({%s})})"

# Same worker, same messages as lib/engine.ts, but bypassing the ready-made answers.
ASK = """async (jobs) => {
  const ix = await (await fetch('/api/index.json')).json(), out = [];
  const w = new Worker(URL.createObjectURL(new Blob([`import "${location.origin}/engine/worker.mjs"`], {type: 'text/javascript'})), {type: 'module'});
  for (const [path, body] of jobs) {
    const t = performance.now();
    out.push(await new Promise((ok, no) => {
      w.onerror = (e) => no(new Error('worker: ' + e.message));
      w.onmessage = ({data: m}) => { if (m.failed) ok({path, error: m.error}); else if (m.status) ok({path, status: m.status, ms: performance.now() - t, text: m.type === 'application/pdf' ? String.fromCharCode(...m.bytes.slice(0, 5)) : new TextDecoder().decode(m.bytes)}); };
      w.postMessage({id: 1, app: ix.app, path, body: body ? JSON.stringify(body) : undefined});
    }));
  }
  w.terminate();
  return out;
}"""


def jobs():
    from backend.api import calc as C
    d = {x["key"]: x["holdings"] for x in C.demos()}
    last = C.meta()["last"]
    own = [{**d["long"][0], "id": "MINE", "face": 12345, "market_price": 97.5}, {**d["short"][1], "zspread": 35}]
    h = {"holdings": own}
    opt = {**h, "stress_bp": 150, "stress_slope": 25}
    return [("bond", {"coupon": 3.3, "maturity": "2041-05-20", "settle": last, "mode": "curve", "zspread": 12}), ("portfolio", h), ("reverse", {**h, "target_loss": 900, "horizon": 10}),
            ("reverse", {"holdings": d["diversified"], "target_loss": 7000, "horizon": 20}), ("replay", {**h, "start": "2013-05-21", "end": "2013-09-05"}), ("replay", {"holdings": d["long"], "start": "2002-03-01", "end": "2002-10-09"}),
            ("simulate", {"start": "2008-01-02", "end": "2016-06-30", "strategy": "10y"}), ("early-withdrawal", {"amount": 50000, "plan_years": 7, "exit_years": 3, "need": 20000}),
            ("factor-risk", {**h, "window_years": 3, "z": [1, -2, 0.5]}), ("pca?years=7", None), ("curve?date=2007-06-12&compounding=0", None), ("curve/fit?date=2019-08-28", None),
            *[("optimise", {**opt, "objective": o, **x}) for o, x in (("min_dv01", {}), ("min_dv01", {"target_duration": 8}), ("min_dv01_income", {}), ("min_dv01_income", {"min_income": 700, "max_maturity": 10}), ("match_duration", {"target_duration": 4}), ("flatten_krd", {}), ("min_stress", {"max_maturity": 10}), ("min_variance", {"min_income": 300}),
                                                                      ("cash_match", {"cash": 9000, "liabilities": [{"year": 2, "amount": 3000}]}), ("min_dv01", {"min_income": 9e6}))],
            ("bond", {"coupon": 99, "maturity": "2030-01-01", "settle": last}), ("report.pdf", {**h, "target_loss": 900})]


# Results found by an iterative solver agree to the solver's own tolerance; everything else to rounding.
SOLVED = {"reverse": 1e-4, "optimise": 1e-3, "curve/fit": 1e-2}
SKIP = {"iterations", "nfev", "seconds", "message", "elapsed_ms", "diagnostics"}


def differ(a, b, tol, where=""):
    """Largest differences between two results, as (place, one, other)."""
    if isinstance(a, dict) and isinstance(b, dict):
        if a.keys() != b.keys():
            return [(where, sorted(a), sorted(b))]
        return [x for k in a if k not in SKIP for x in differ(a[k], b[k], tol, f"{where}.{k}")]
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return [(where, len(a), len(b))]
        scale = max([abs(x) for x in a if isinstance(x, (int, float))], default=0)
        return [x for i, (p, q) in enumerate(zip(a, b)) for x in differ(p, q, tol, f"{where}[{i}]") if not (isinstance(p, (int, float)) and isinstance(q, (int, float)) and abs(p - q) <= tol * scale)]
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        return [] if math.isclose(a, b, rel_tol=tol, abs_tol=max(tol, 1e-7)) else [(where, a, b)]
    return [] if a == b else [(where, a, b)]


def test_same_answers_as_the_reference_engine(page):
    from backend.api import calc as C
    page.goto("/methodology/")
    todo = jobs()
    t = time.time()
    got = page.evaluate(ASK, todo)
    print(f"\n{time.time() - t:.0f}s for {len(todo)}")
    bad = []
    for (path, body), g in zip(todo, got):
        status, kind, content = C.dispatch(path, body and json.dumps(body))
        if "error" in g or g["status"] != status:
            bad.append((path, g.get("error", "")[-600:] or g["status"], status))
            continue
        print(f"{path:38}{g['status']} {g['ms']:8.0f} ms")
        if kind == "application/pdf":
            assert g["text"] == "%PDF-"
            continue
        tol = SOLVED.get(path.split("?")[0], 1e-8)
        d = differ(json.loads(content), json.loads(g["text"]), tol)
        if d:
            bad.append((path, body and body.get("objective"), len(d), d[:6]))
    assert not bad, "\n".join(map(str, bad))


@pytest.fixture
def seen(page):
    urls = []
    page.on("request", lambda r: urls.append(r.url))
    return urls


def test_examples_need_no_engine(page, seen):
    """Every page, with an example portfolio and default settings, works from ready-made files alone. Data saver also stops quiet loading."""
    page.add_init_script(CONNECTION % "saveData: true, effectiveType: '4g'")
    page.goto("/")
    page.get_by_role("button", name="Calculate My Breaking Point").click()
    page.get_by_text(re.compile(r"Yields rising \d+ basis points")).wait_for()
    for name in ("Yield Curves", "Fed Policy", "Bond Pricer", "Portfolio Lab", "Reverse Stress Test", "Historical Simulator", "Risk Attribution", "Hedging & Optimization", "Forward Rate Research", "Check the Math", "Methodology"):
        NAV(page, name)
        page.get_by_role("heading", level=1).wait_for()
        page.wait_for_timeout(700)
        page.wait_for_load_state("networkidle")
        page.locator("main [role=status]", has_text="…").first.wait_for(state="hidden")
        assert not [u for u in seen if ENGINE.search(u)], f"{name} asked for the engine"
        if name == "Historical Simulator":
            for b in ("Invest through history", "Sell before maturity"):
                page.get_by_role("button", name=b).click()
                page.wait_for_timeout(900)
            assert not [u for u in seen if ENGINE.search(u)], f"{b} asked for the engine"


def test_engine_loads_quietly_on_a_fast_connection(page):
    """A few seconds after a tool opens, without a word; other pages never ask."""
    page.add_init_script(CONNECTION % "saveData: false, effectiveType: '4g'")
    got = []
    page.on("request", lambda r: got.append(r.url) if ENGINE.search(r.url) else None)
    page.goto("/fed/")
    page.get_by_text("target rate is").wait_for()
    page.wait_for_timeout(5000)
    assert not got
    with page.expect_request(ENGINE):
        NAV(page, "Portfolio Lab")
    page.wait_for_timeout(500)
    assert page.get_by_text("Getting the calculator ready").count() == 0


def test_own_numbers_stay_on_the_device(page):
    """A visitor's portfolio is calculated without any request carrying data or leaving this site."""
    sent = []
    page.context.on("request", lambda r: sent.append((r.method, r.url, r.post_data)))
    page.goto("/bond/")
    page.get_by_label("Coupon").first.fill("5.125")
    page.get_by_text("Getting the calculator ready:").wait_for()
    page.get_by_text("Getting the calculator ready:").wait_for(state="hidden", timeout=90000)
    page.get_by_role("button", name="Add to portfolio").click()
    NAV(page, "Portfolio Lab")
    page.get_by_text("My portfolio is worth").wait_for(timeout=60000)
    page.get_by_text("Your portfolio is not sent anywhere").wait_for()
    assert any(ENGINE.search(u) for _, u, _ in sent)
    odd = [x for x in sent if x[0] not in ("GET", "HEAD") or x[2] or not x[1].startswith((URL, "blob:" + URL, "data:"))]
    assert not odd, odd
    # The page's own policy blocks any other destination.
    assert not page.problems, page.problems
    with page.expect_console_message(lambda m: re.search("Content.Security.Policy", m.text)):  # Firefox reports it a moment later
        blocked = page.evaluate("fetch('https://example.com/').then(() => 'sent', () => 'blocked')")
    assert blocked == "blocked"
    page.problems.clear()


@pytest.mark.parametrize("break_it", ["old", "offline"])
def test_device_that_cannot_calculate(page, break_it):
    """The examples still work, and the page says plainly why the visitor's own numbers do not."""
    if break_it == "old":
        page.add_init_script("delete window.WebAssembly")
    else:
        page.route(ENGINE, lambda r: r.abort())
    page.goto("/portfolio/")
    page.get_by_role("button", name="Diversified Treasury Portfolio").click()
    page.get_by_text("is worth").wait_for()
    NAV(page, "Bond Pricer")
    page.get_by_label("Coupon").first.fill("5.125")
    page.get_by_text("could not run the calculation" if break_it == "old" else re.compile("could not (be downloaded|run the calculation)")).first.wait_for()
    page.problems.clear()
