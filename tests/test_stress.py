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


@pytest.mark.parametrize("pct", [.01, .05, .1, .25])
def test_reverse_hits_target(st, book, end, pct):
    r = R.run(st, book, pct * book.value, 20, end, 5)
    s = {x["key"]: x for x in r["scenarios"]}
    assert s["parallel"]["feasible"] and s["min_distance"]["feasible"]
    for x in r["scenarios"]:
        if x["feasible"]:
            assert x["verified"] and -book.pnl(x["shock_bp"])[0] == pytest.approx(pct * book.value, abs=.01)
            assert s["min_distance"]["distance"] <= x["distance"] + 1e-6  # optimality versus every simple shape


def test_min_distance_beats_random_feasible_moves(st, book, end):
    L = .08 * book.value
    S, _ = R.covariance(st, 5, 20, end)
    d, _ = R.min_distance(book, L, S, np.full(10, -1000.), np.full(10, 1000.))
    best = d @ np.linalg.solve(S, d)
    rng = np.random.default_rng(0)
    C = np.linalg.cholesky(S)
    for _ in range(150):
        u = C @ (np.linalg.solve(C, d) + rng.normal(size=10) * .5)
        k, _ = R.solve_shape(book, L, u, np.full(10, -1000.), np.full(10, 1000.))
        if k is not None:
            assert (k * u) @ np.linalg.solve(S, k * u) >= best - 1e-6


def test_infeasible_is_reported(st, book, end):
    r = R.run(st, book, .6 * book.value, 20, end, 5, max_move=100)
    assert not any(x["feasible"] for x in r["scenarios"]) and r["nearest"] == []
    with pytest.raises(ValueError):
        R.run(st, book, 2 * book.value, 20, end, 5)


def test_ledoit_wolf_matches_scikit_learn(st):
    from sklearn.covariance import LedoitWolf
    d = st.hist_shocks(1, 30.0)["d"][-1250:]
    ref = LedoitWolf().fit(d)
    S, a = R.ledoit_wolf(d)
    assert a == pytest.approx(ref.shrinkage_, rel=1e-9) and np.allclose(S, ref.covariance_, rtol=1e-10)
