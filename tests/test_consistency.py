"""The same quantity must agree wherever it is shown, and every explanation must match the data behind it."""
import re

import numpy as np
import pytest

from backend.api import calc as C, models as M
from backend.config import KEY, MODEL_VERSION

DEMO = {d["key"]: d["holdings"] for d in C.demos()}
PRICED = [{**h, "market_price": 97.5 if i % 2 else None, "zspread": 0 if i % 2 else 35} for i, h in enumerate(DEMO["diversified"])]


@pytest.mark.parametrize("h", [DEMO["short"], DEMO["long"], DEMO["ladder"], PRICED], ids=["short", "long", "ladder", "priced"])
def test_optimizer_and_portfolio_report_the_same_risk(h):
    p = C.portfolio(M.PortfolioIn(holdings=h))
    b = C.optimise(M.OptimiseIn(holdings=h, objective="min_dv01", min_income=100))["before"]
    assert b["dv01"] == pytest.approx(p["dv01"], rel=1e-9)
    assert b["duration"] == pytest.approx(p["eff_duration"], rel=1e-9)
    assert b["krdv01"] == pytest.approx([x["v"] for x in p["krdv01"]], abs=1e-6)
    assert b["stress_loss"] == pytest.approx(-p["sensitivity"]["pnl"][p["sensitivity"]["bp"].index(200)], rel=1e-9)


def test_proposed_allocation_really_has_the_duration_and_dv01_reported():
    r = C.optimise(M.OptimiseIn(holdings=DEMO["long"], objective="match_duration", target_duration=5, max_dv01=60))
    assert r["after"]["duration"] == pytest.approx(5, abs=1e-6) and r["after"]["dv01"] <= 60 + 1e-6


@pytest.mark.parametrize("loss", [40, 1234.5, 9000])
def test_distance_shown_follows_from_the_solver_run_used(loss):
    s = C.reverse(M.ReverseIn(holdings=DEMO["diversified"], target_loss=loss))["scenarios"][-1]
    used = [x for x in s["solver"] if x.get("used")]
    assert len(used) == 1 and used[0]["ok"] and used[0]["distance"] == min(x["distance"] for x in s["solver"] if x["ok"])
    assert s["distance"] == pytest.approx(used[0]["distance"] * used[0]["scale"], rel=1e-9)


@pytest.mark.parametrize("key,named,other", [("short", "3-month yield was not published on some days in Dec 2008", "30-year"), ("long", "30-year yield was not published between Feb 2002 and Feb 2006", None)])
def test_skipped_windows_name_the_yield_that_was_missing(st, key, named, other):
    r = C.reverse(M.ReverseIn(holdings=DEMO[key], target_loss=1000))["historical"]
    v = C.portfolio(M.PortfolioIn(holdings=DEMO[key]))["var"]["20"]
    assert named in r["excluded_why"] and v["excluded_why"] == r["excluded_why"] and v["excluded"] == r["excluded"] > 0
    assert other is None or other not in r["excluded_why"]


def test_no_reason_without_skipped_windows(st):
    h = st.hist_shocks(20, 5, start="2015-01-02")
    assert h["excluded"] == 0 and h["why"] == ""


def test_lots_stay_apart_and_keep_their_names():
    a = {**DEMO["long"][0], "id": "X"}
    r = C.portfolio(M.PortfolioIn(holdings=[{**a, "lot": "1"}, {**a, "lot": "2"}, a]))
    assert [h["id"] for h in r["holdings"]] == ["X (lot 1)", "X (lot 2)", "X"]


def test_report_says_what_was_tested():
    from pypdf import PdfReader
    import io
    h = DEMO["diversified"]
    v = C.portfolio(M.PortfolioIn(holdings=h))["value"]
    text = lambda **k: re.sub(r"\s+", " ", " ".join(p.extract_text() for p in PdfReader(io.BytesIO(C.report(M.ReportIn(holdings=h, **k))[1])).pages))
    a = text(target_loss=v * .8, name="Retirement <fund>", window_years=3, max_move=400, allow_negative=False)
    for want in (f"Target loss: ${v * .8:,.2f}, 80.0% of value", "This is the loss entered", "Retirement <fund>", "the last 3 years", "400 bp", "not allowed", f"Model version {MODEL_VERSION}", "UTC", "US dollars", "compounded semiannually", "were left out because"):
        assert want in a, want
    b = text(target_loss=v / 2, target_source="half")
    assert "half of the portfolio's value" in b and "loss entered on the site" not in b
    assert "the loss the site starts with" in text(target_loss=v * .05, target_source="start")
    c = text(target_loss=v * .5, max_move=25)  # nothing can reach it: say so, and promise nothing that is not there
    assert "No parallel move within the limits loses the target of" in c and "and stressed" not in c and "Closest historical windows" not in c
    assert "and stressed" in text(target_loss=5000) and "Closest historical windows" in text(target_loss=5000)
    with pytest.raises(ValueError):
        C.report(M.ReportIn(holdings=h, target_loss=v * 1.1))


def test_page_and_engine_agree_on_the_portfolio_limit():
    import pathlib
    import re

    from backend.config import MAX_HOLDINGS
    from backend.api.main import MAX_BODY
    lots = (pathlib.Path(__file__).parents[1] / "frontend/lib/lots.ts").read_text(encoding="utf-8")
    assert int(re.search(r"MAX_ROWS = (\d+)", lots)[1]) == MAX_HOLDINGS
    row = dict(id="I" * 40, lot="L" * 20, description="D" * 120, face=12345678901.25, coupon=12.125, maturity="2054-11-15", issue="2024-11-15", freq=2, purchase_date="2024-12-02", purchase_price=100.12345678, market_price=100.12345678, zspread=-1234.5678)
    import json
    assert len(json.dumps({"holdings": [row] * MAX_HOLDINGS})) < MAX_BODY


def test_report_on_a_long_portfolio_lists_everything_after_the_analysis():
    import io
    import re

    from pypdf import PdfReader
    h = [dict(id=f"LONG{i:03d}", description="", face=1000 * (i + 1), coupon=4, maturity="2034-11-15") for i in range(60)]
    t = " ".join(x.extract_text() for x in PdfReader(io.BytesIO(C.report(M.ReportIn(holdings=h, target_loss=50000))[1])).pages)
    front, back = t.split("All holdings")
    assert "Method, assumptions and limitations" in front and "20 largest of 60" in front
    assert sorted(set(re.findall(r"LONG\d+", front))) == [f"LONG{i:03d}" for i in range(40, 60)]
    assert sorted(re.findall(r"LONG\d+", back)) == [f"LONG{i:03d}" for i in range(60)]
