"""Hedging & Optimization: constraints do what they say, are never relaxed silently, and the result says what it cost. From the report of 1 January 2027."""
import datetime as dt
import io
import re

import numpy as np
import pytest
from scipy.optimize import linprog

from backend.api import calc as C, models as M
from backend.optimization import allocate as A

LAST = dt.date.fromisoformat(C.meta()["last"])
DEMO = {d["key"]: d["holdings"] for d in C.demos()}
bond = lambda i, years, coupon, face=10000, **k: dict(id=i, face=face, coupon=coupon, maturity=str(LAST.replace(year=LAST.year + years, month=5, day=15)), freq=2 if coupon else 0, **k)
SIX = [bond("A", 1, 2.5), bond("B", 2, 3), bond("C", 3, 2.25), bond("D", 4, 2.75), bond("E", 5, 2.5), bond("F", 5, 2)]  # short, with coupons below today's yields
ZERO = [bond("Z1", 3, 0), bond("Z2", 9, 0)]
ONE = [bond("ONE", 8, 4)]
rng = np.random.default_rng(7)
MANY = [bond(f"S{i}", int(rng.integers(1, 29)), float(rng.integers(0, 24) / 4), float(rng.integers(1, 200) * 1000)) for i in range(500)]
BOOKS = {"six": SIX, "one": ONE, "zero": ZERO, "many": MANY, **DEMO}
each = pytest.mark.parametrize("h", BOOKS.values(), ids=BOOKS.keys())


def run(h, objective, **k):
    return C.optimise(M.OptimiseIn(holdings=h, objective=objective, **k))


limit = lambda r, key: next(l for l in r["limits"] if l["key"] == key)


def sound(r):
    """Every answer: nothing short, nothing bought that is already held, value unchanged, and the rows add up to the totals."""
    a, b, rows = r["after"], r["before"], r["rows"]
    assert a["value"] == pytest.approx(b["value"], rel=1e-10, abs=1e-6)
    assert sum(x["after"] for x in rows) == pytest.approx(a["value"], rel=1e-10) and sum(x["trade"] for x in rows) == pytest.approx(0, abs=1e-8 * a["value"])
    assert all(x["after"] >= 0 for x in rows) and all(x["after"] <= x["before"] * (1 + 1e-12) for x in rows if x["kind"] == "held")
    assert all(x["after"] > 1e-5 * a["value"] for x in rows if x["kind"] == "new")  # no purchases that are only rounding
    assert a["dv01"] == pytest.approx(a["duration"] * a["value"] / 1e4, rel=1e-9, abs=1e-9)
    assert a["cash"] == pytest.approx(sum(x["after"] for x in rows if x["kind"] == "cash"), abs=1e-9)


# ---- the reported fault ------------------------------------------------------------------------

def test_exact_duration_pins_dv01_and_the_result_says_what_it_did():
    r = run(SIX, "min_dv01", target_duration=5)
    sound(r)
    a, b, l = r["after"], r["before"], limit(r, "target_duration")
    assert b["duration"] < 5 and a["dv01"] == pytest.approx(5 * b["value"] / 1e4, rel=1e-9) and a["dv01"] > b["dv01"]
    assert r["metric"] == "dv01" and l["shaped"] and not l["goal"]
    clean = run(SIX, "min_dv01")
    assert l["without"]["dv01"] == pytest.approx(clean["after"]["dv01"], abs=1e-9) and l["without"]["income"] == pytest.approx(clean["after"]["income"], abs=1e-9)


@each
@pytest.mark.parametrize("objective", ["min_dv01", "min_dv01_income", "min_stress", "min_variance", "flatten_krd"])
def test_a_goal_alone_never_raises_what_it_lowers(h, objective):
    """With only what the goal itself needs, keeping today's portfolio is always allowed, so the result cannot be worse."""
    r = run(h, objective)
    sound(r)
    assert r["after"][r["metric"]] <= r["before"][r["metric"]] * (1 + 1e-6) + 1e-9


# ---- lowering risk without losing income -------------------------------------------------------

@each
def test_income_is_kept_and_no_mix_has_less_risk(h):
    r = run(h, "min_dv01_income")
    sound(r)
    a, b = r["after"], r["before"]
    assert a["income"] >= b["income"] - 1e-9 * max(1, b["value"]) and a["dv01"] <= b["dv01"] * (1 + 1e-9)
    # The same linear problem, solved by a different method (simplex) from the published rows alone.
    bk, _ = C.S.make_book(M.PortfolioIn(holdings=h))
    risk, pack = bk.risk(), np.vstack([np.ones(10), -np.ones(10)])
    new = [A.par_unit(bk.curve, bk.base, m, pack) for m in A.UNIVERSE]
    dur = np.r_[risk["dv01_pos"] / bk.by_pos, [(v[1] - v[0]) / 2 for *_, v in new], 0]
    inc = np.r_[[p.bond.face * p.bond.coupon / v for p, v in zip(bk.pos, bk.by_pos)], [y for y, *_ in new], 0]
    x = linprog(1e4 * dur, A_ub=[-100 * inc], b_ub=[-100 * b["income"] / bk.value], A_eq=[np.ones(len(dur))], b_eq=[1], bounds=[*((0, v / bk.value) for v in bk.by_pos), *[(0, None)] * (len(new) + 1)], method="highs")
    assert x.status == 0 and a["duration"] == pytest.approx(x.fun, abs=2.1e-3)  # the optimizer's small preference for less trading is worth at most 0.002 years


def test_income_goal_respects_the_other_constraints():
    free = run(SIX, "min_dv01_income")
    need = free["before"]["income"] * 1.3
    r = run(SIX, "min_dv01_income", min_income=need, max_maturity=3)
    sound(r)
    assert r["after"]["income"] >= need - 1e-6 and r["after"]["dv01"] > free["after"]["dv01"] and all(x["maturity"] <= 3 for x in r["rows"] if x["after"] > 0)
    assert limit(r, "min_income")["shaped"] and not limit(r, "keep_income")["shaped"]
    fixed = run(SIX, "min_dv01_income", target_duration=5)  # kept, although it defeats the goal
    assert fixed["after"]["duration"] == pytest.approx(5, abs=1e-9) and limit(fixed, "target_duration")["without"]["dv01"] == pytest.approx(free["after"]["dv01"], rel=1e-6)


def test_proposed_portfolio_priced_from_scratch_has_the_reported_risk_and_income():
    """Buys the proposal as real holdings and values it in the Portfolio Lab. Real dates differ slightly from the model's exact half-years."""
    r = run(SIX, "min_dv01_income", max_maturity=5, min_income=2400)
    st = C.S.store()
    end = len(st.dates) - 1
    h = [{**SIX[[x["id"] for x in SIX].index(x["name"])], "face": 10000 * x["after"] / x["before"]} for x in r["rows"] if x["kind"] == "held" and x["after"] > 0]
    for x in r["rows"]:
        if x["kind"] == "new" and x["after"] > 0:
            y = A.par_unit(st.curve(end), st.base(end), x["maturity"], np.zeros((1, 10)))[0]
            m = LAST.month - 1 + int(x["maturity"] * 12)
            h.append(dict(id=x["name"][:40], face=x["after"], coupon=y * 100, maturity=str(dt.date(LAST.year + m // 12, m % 12 + 1, min(LAST.day, 28)))))
    p, a = C.portfolio(M.PortfolioIn(holdings=h)), r["after"]
    assert p["value"] + a["cash"] == pytest.approx(a["value"], rel=2e-3)
    assert p["dv01"] == pytest.approx(a["dv01"], rel=2e-2)
    assert sum(x["face"] * x["coupon"] / 100 for x in h) == pytest.approx(a["income"], rel=1e-9)


# ---- all cash ----------------------------------------------------------------------------------

def test_all_cash_is_flagged_with_the_income_lost_and_an_alternative():
    r = run(SIX, "min_dv01")
    sound(r)
    assert r["all_cash"] and r["after"]["dv01"] == r["after"]["income"] == r["after"]["yield"] == 0 and r["before"]["income"] > 0 and r["before"]["yield"] > 0
    k, n = r["keeping_income"], run(SIX, "min_dv01_income")["after"]
    assert k["income"] == pytest.approx(r["before"]["income"], rel=1e-9) and k["dv01"] == pytest.approx(n["dv01"], rel=1e-6) and 0 < k["dv01"] < r["before"]["dv01"]
    assert not run(SIX, "min_dv01", min_income=500)["all_cash"] and run(SIX, "min_dv01", min_income=500)["keeping_income"] is None


@pytest.mark.parametrize("objective", ["min_dv01", "min_dv01_income"])
def test_zero_coupon_bonds_have_no_income_to_keep(objective):
    r = run(ZERO, objective)
    sound(r)
    assert r["all_cash"] and r["before"]["income"] == 0 and r["before"]["income_years"] is None and r["keeping_income"] is None
    assert r["before"]["yield"] > 0  # what is really given up
    assert "keep_income" not in [l["key"] for l in r["limits"]]


# ---- constraints that cannot be met ------------------------------------------------------------

@pytest.mark.parametrize("kw,key", [(dict(min_income=1e6), "min_income"), (dict(target_duration=29), "target_duration"), (dict(target_duration=5, max_dv01=1), "max_dv01"), (dict(target_duration=5, max_stress_loss=10), "max_stress_loss")])
def test_impossible_constraints_are_named_with_the_nearest_possible_number(kw, key):
    r = run(SIX, "min_dv01_income", **kw)
    assert not r["feasible"] and "after" not in r and "rows" not in r and not r["joint"]  # no answer is passed off as one
    l = limit(r, key)
    assert l["conflict"] and l["text"] in r["conflicts"] and r["before"]["dv01"] > 0
    better = l["possible"] * {"min_income": 1 - 1e-6, "target_duration": 1 - 1e-6}.get(key, 1 + 1e-6)
    ok = run(SIX, "min_dv01_income", **{**kw, key: better})
    assert ok["feasible"]
    sound(ok)
    assert not run(SIX, "min_dv01_income", **{**kw, key: l["possible"] * {"min_income": 1.01, "target_duration": 1.01}.get(key, .99)})["feasible"]


def test_payments_beyond_the_portfolio_state_their_cost():
    r = run(SIX, "cash_match", liabilities=[dict(year=2, amount=9e4)])
    l = limit(r, "budget")
    assert not r["feasible"] and l["conflict"] and l["possible"] > l["value"] == pytest.approx(r["before"]["value"])
    extra = run(SIX, "cash_match", liabilities=[dict(year=2, amount=9e4)], cash=l["possible"] - l["value"] + 1)
    assert extra["feasible"] and extra["cost"] == pytest.approx(l["possible"], rel=1e-3)
    assert run(SIX, "cash_match", target_duration=3, liabilities=[dict(year=2, amount=9e3)])["ignored"] == ["target_duration"]


def test_a_failed_solver_is_not_reported_as_a_conflict(monkeypatch):
    import cvxpy as cp

    def fail(self, *a, **k):
        raise cp.SolverError("no answer")
    monkeypatch.setattr(cp.Problem, "solve", fail)
    with pytest.raises(ValueError, match="did not reach a reliable answer"):
        run(SIX, "min_dv01")


def test_a_failed_side_question_does_not_lose_the_answer(monkeypatch):
    import cvxpy as cp
    real, calls = cp.Problem.solve, []

    def second_fails(self, *a, **k):
        calls.append(1)
        if len(calls) > 1:
            raise cp.SolverError("no answer")
        return real(self, *a, **k)
    monkeypatch.setattr(cp.Problem, "solve", second_fails)
    r = run(SIX, "min_dv01", target_duration=5)
    sound(r)
    assert len(calls) > 1 and limit(r, "target_duration")["shaped"] and limit(r, "target_duration")["without"] is None


# ---- size and precision ------------------------------------------------------------------------

def test_no_purchases_of_nothing():
    """Two requirements at once used to leave a new bond worth cents in the trades."""
    for income in (2700, 2800, 2900):
        r = run(SIX, "min_dv01", target_duration=6, min_income=income)
        sound(r)
        assert r["after"]["duration"] == pytest.approx(6, abs=1e-9) and r["after"]["income"] >= income - 1e-6


def test_keeping_everything_leaves_no_trace_of_cash():
    """When nothing can be improved, the last bit of a floating-point sum must not show up as a cash position. Whether it did depended on the computer."""
    for k in range(40):
        h = [bond(f"R{i}", 2 + i, 9, 1000 * (k + 1) + 137.31 * i * (k + 3)) for i in range(2 + k % 5)]  # coupons above every new Treasury's
        r = run(h, "min_dv01_income")
        sound(r)
        assert [x["kind"] for x in r["rows"]] == ["held"] * len(h) and r["after"]["cash"] == 0, k


def test_single_bond():
    rich = run([bond("RICH", 9, 9)], "min_dv01_income")  # pays more than any new Treasury: nothing can be changed
    sound(rich)
    assert rich["turnover"] == pytest.approx(0, abs=1e-6) and rich["after"]["dv01"] == pytest.approx(rich["before"]["dv01"], rel=1e-9)
    r = run(ONE, "match_duration", target_duration=3)
    sound(r)
    assert r["after"]["duration"] == pytest.approx(3, abs=1e-9)


@pytest.mark.parametrize("objective,kw", [("min_dv01", dict(target_duration=5)), ("match_duration", dict(target_duration=5)), ("min_dv01_income", {}), ("min_variance", dict(target_duration=5)), ("min_stress", dict(min_income=1e6, max_maturity=10)), ("min_dv01", dict(min_income=1e6, max_dv01=3000))])
def test_500_bonds_keep_their_value_and_every_constraint(objective, kw):
    """The solver's rounding used to lose about $25 of a $39 million portfolio here."""
    r = run(MANY, objective, **kw)
    sound(r)
    a = r["after"]
    assert "target_duration" not in kw or a["duration"] == pytest.approx(kw["target_duration"], abs=1e-9)
    assert a["income"] >= kw.get("min_income", 0) - .005 and a["dv01"] <= kw.get("max_dv01", np.inf) + .005
    assert all(x["maturity"] <= kw.get("max_maturity", 30) for x in r["rows"] if x["after"] > 0)


def test_tiny_position_in_a_large_portfolio_is_not_rounded_away():
    r = run([bond("BIG", 5, 4, 5e7), bond("TINY", 5, 4, 10)], "match_duration", target_duration=C.portfolio(M.PortfolioIn(holdings=[bond("BIG", 5, 4, 5e7), bond("TINY", 5, 4, 10)]))["eff_duration"])
    assert next(x for x in r["rows"] if x["name"] == "TINY")["trade"] == pytest.approx(0, abs=.01)


# ---- the same figures everywhere ---------------------------------------------------------------

def test_now_column_matches_the_exported_report():
    from pypdf import PdfReader
    b = run(SIX, "min_dv01_income")["before"]
    text = re.sub(r"\s+", " ", " ".join(p.extract_text() for p in PdfReader(io.BytesIO(C.report(M.ReportIn(holdings=SIX, target_loss=1000))[1])).pages))
    assert f"worth ${b['value']:,.0f}" in text and f"about ${b['dv01']:,.2f} (DV01)" in text and f"effective duration of {b['duration']:.2f} years" in text
    assert b["income"] == pytest.approx(sum(x["face"] * x["coupon"] / 100 for x in SIX))


def test_the_new_goal_is_offered_by_name():
    assert C.meta()["objectives"]["min_dv01_income"] == "Minimize interest-rate risk while maintaining current income"
    assert set(A.METRIC) | {"cash_match"} == set(A.OBJECTIVES) == set(M.OptimiseIn.model_fields["objective"].annotation.__args__)
