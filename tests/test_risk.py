import datetime as dt

import numpy as np
import pytest

from backend.config import KEY
from backend.econometrics import factors, forwards
from backend.historical import simulate as H
from backend.optimization import allocate as A
from backend.portfolios.book import Book, Position
from backend.pricing.bond import Bond
from backend.stress_testing import reverse as R


@pytest.fixture(scope="module")
def end(st):
    return len(st.dates) - 1


@pytest.fixture(scope="module")
def book(st, end):
    d = st.dates[-1].date()
    return Book([Position(f"{n}y", "", Bond(1e5, .04, dt.date(d.year + n, 5, 15))) for n in (2, 10, 29)], st.base(end), st.curve(end), d)


def test_market_price_is_reproduced(st, end):
    d = st.dates[-1].date()
    b = Book([Position("a", "", Bond(1000, .03, dt.date(d.year + 8, 2, 15)), market_price=88.5)], st.base(end), st.curve(end), d)
    assert b.value - b.fl[0].accrued == pytest.approx(885, abs=1e-8)


def test_key_rates_sum_to_dv01(book):
    r = book.risk()
    assert r["krdv01"].sum() == pytest.approx(r["dv01"], rel=1e-4) and r["krdv01_pos"].sum() == pytest.approx(r["krdv01"].sum())


def test_attributions_sum(book):
    s = np.linspace(20, 180, 10)
    assert book.tenor_attribution(s).sum() == pytest.approx(book.pnl(s)[0], abs=1e-6) and book.pnl_pos(s).sum() == pytest.approx(book.pnl(s)[0], abs=1e-6)


def test_long_portfolios_skip_30y_gap(st, book):
    h = st.hist_shocks(20, 29)
    s = h["start"]
    assert h["excluded"] > 900 and not ((s > "2002-02-20") & (s < "2006-02-08")).any()
    assert st.hist_shocks(20, 10)["excluded"] < 50


def test_replay_matches_direct_repricing(st, book):
    r = H.replay(st, book, "2022-03-16", "2022-10-24")
    a, b = st.idx("2022-03-16"), st.idx("2022-10-24")
    assert r["final_pnl"] == pytest.approx(book.pnl((st.key[b] - st.key[a]) * 100)[0]) and r["final_pct"] < -.05
    with pytest.raises(ValueError):
        H.replay(st, book, "2001-01-02", "2003-01-02")


@pytest.mark.parametrize("w,rb,cost,flow", [({2: 1}, 0, 0, 0), ({10: 1}, 6, 5, 0), ({2: .5, 30: .5}, 12, 2, 300), ({.25: 1}, 3, 0, 0)])
def test_simulation_accounting(st, w, rb, cost, flow):
    r = H.simulate(st, 1e5, "2007-01-03", "2024-12-31", w, rb, cost, .05, 0, flow)
    assert abs(r["residual"]) < .01 and r["ending"] == pytest.approx(r["initial"] + r["external_flows"] + r["gain"])


def test_simulation_has_no_lookahead(st):
    a = H.simulate(st, 1e5, "2015-01-02", "2018-06-29", {5: 1}); b = H.simulate(st, 1e5, "2015-01-02", "2021-06-30", {5: 1})
    d = dict(zip(b["series"]["dates"], b["series"]["wealth"]))
    m = [(x, d[t]) for t, x in zip(a["series"]["dates"], a["series"]["wealth"]) if t in d]
    assert len(m) > 200 and all(x == y for x, y in m)


def test_bill_return_tracks_bill_yield(st):
    r = H.simulate(st, 1e5, "2023-01-03", "2023-12-29", {.25: 1}, 3)
    avg = st.par.loc["2023", "3M"].mean() / 100
    assert r["total_return"] == pytest.approx(avg, abs=.004)


def test_pca(st, end):
    d, _ = factors.daily(st, None, end)
    m, S, lam, W = factors.pca(d)
    assert np.allclose(W @ np.diag(lam) @ W.T, S) and np.allclose(W.T @ W, np.eye(10)) and W[:, 0].sum() > 0
    assert factors.analyse(st, None, end)["labels"] == ["Level", "Slope", "Curvature"]


def test_factor_variance_shares(st, book, end):
    a = factors.attribution(st, book, 5, end)
    assert sum(a["share"]) == pytest.approx(1) and sum(x["risk_share"] for x in a["by_security"]) == pytest.approx(1)


def test_forward_alignment(st):
    p = forwards.panel(st, 1, 1)
    assert p["realized"].loc["2015-06"] == p["spot"].loc["2016-06"] and p["realized"].iloc[-1:].isna().all()


@pytest.mark.parametrize("obj,kw", [("min_dv01", dict(min_income=11000)), ("match_duration", dict(target_duration=5)), ("min_variance", dict(target_duration=6)), ("min_stress", dict(min_income=12000))])
def test_optimiser_constraints(st, book, end, obj, kw):
    S, _ = R.covariance(st, 5, 1, end)
    r = A.optimise(st, book, obj, S=S, **kw)
    assert r["feasible"] and r["after"]["value"] == pytest.approx(r["before"]["value"], rel=1e-6)
    if "target_duration" in kw:
        assert r["after"]["duration"] == pytest.approx(kw["target_duration"], abs=1e-4)
    if "min_income" in kw:
        assert r["after"]["income"] >= kw["min_income"] - 1


def test_optimiser_infeasible_names_constraint(st, book):
    r = A.optimise(st, book, "min_dv01", min_income=1e7)
    assert not r["feasible"] and "income" in r["conflicts"][0]


def test_cash_matching_funds_every_payment(st, book):
    r = A.optimise(st, book, "cash_match", liabilities=[(1, 2e4), (4, 5e4)])
    assert r["feasible"] and r["cost"] < 7e4


def test_early_withdrawal(st, end):
    r = H.early_withdrawal(st, end, 1e5, 10, 1, 5e4, .02, 0)
    s = {x["maturity"]: x for x in r["strategies"]}
    assert s[1.0]["matured"] and s[1.0]["loss_frequency"] == 0 and s[30.0]["loss_frequency"] > s[2.0]["loss_frequency"] and 0 < s[30.0]["breakeven_bp"] < s[10.0]["breakeven_bp"]
