"""Every calculation the site can ask for, as plain functions with no web framework.

`main.py` serves these over HTTP. In the hosted site there is no server: a browser worker calls
`dispatch` directly, so both routes run the same code."""
from __future__ import annotations

import datetime as dt
import io
import json
from functools import lru_cache
from urllib.parse import parse_qsl

import numpy as np
from pydantic import ValidationError

from backend.api import models as M
from backend.api import service as S
from backend.config import KEY, LABELS, MODEL_VERSION
from backend.curves.engine import QUOTE_T
from backend.datafeed.fed import policy
from backend.datafeed.store import DataUnavailable, store
from backend.econometrics import factors, forwards
from backend.historical import simulate as H
from backend.optimization import allocate as A
from backend.stress_testing import reverse as R


def meta():
    s = store()
    age = (dt.date.today() - s.dates[-1].date()).days
    src = {k: {a: b for a, b in v.items() if a != "quality"} for k, v in s.meta.items()}
    return {"model": MODEL_VERSION, "first": str(s.dates[0].date()), "last": str(s.dates[-1].date()), "age_days": age, "stale": age > 5, "refresh_error": s.last_error is not None, "n": len(s.dates),
            "retrieved_at": s.meta.get("treasury_par", {}).get("retrieved_at"), "sources": src, "coverage": s.meta.get("treasury_par", {}).get("quality", {}).get("tenor_coverage"),
            "events": [dict(zip(("key", "name", "start", "end"), e)) for e in H.EVENTS], "strategies": {k: v[0] for k, v in H.STRATEGIES.items()}, "objectives": A.OBJECTIVES, "tenors": KEY}


def fed():
    s = store()
    if not s.fed:
        raise DataUnavailable("Federal Reserve policy data has not been collected yet.")
    return policy(s)


def curve(date: dt.date | None = None, compounding: int = 2):
    if compounding not in (0, 1, 2, 4, 12):
        raise ValueError("Compounding must be 0 (continuous), 1, 2, 4 or 12")
    return S.clean(S.curve_payload(date, compounding))


def curve_fit(date: dt.date | None = None):
    s = store()
    return S.fits(s.version, s.idx(date))


def timeline():
    """Month-end par curves for the history slider (observed values only)."""
    s = store()
    last = s.par[LABELS].groupby(s.par.index.to_period("M")).tail(1)
    return S.clean({"tenors": LABELS, "dates": [str(d.date()) for d in last.index], "y": last.to_numpy()})


def par_csv() -> str:
    s = store()
    buf = io.StringIO()
    s.par[LABELS].to_csv(buf, index_label="date")
    return buf.getvalue()


def demos():
    return S.demos()


def bond(q: M.BondIn):
    return S.clean(S.bond_payload(q))


def portfolio(q: M.PortfolioIn):
    return S.clean(S.portfolio_payload(q))


def _reverse(q):
    bk, i = S.make_book(q)
    r = R.run(store(), bk, q.target_loss, q.horizon, i, q.window_years, q.max_move, q.allow_negative, str(q.hist_start) if q.hist_start else None)
    ok = ~np.isnan(bk.base)
    r["base_par"] = np.interp(S.KEY_T, QUOTE_T[ok], bk.base[ok])
    r["asof"] = bk.asof
    return bk, r


def reverse(q: M.ReverseIn):
    return S.clean(_reverse(q)[1])


def replay(q: M.ReplayIn):
    bk, i = S.make_book(q)
    return S.clean(H.replay(store(), bk, str(q.start), str(q.end)))


def simulate(q: M.SimIn):
    if q.strategy == "custom":
        if not q.weights:
            raise ValueError("Enter at least one maturity weight")
        if any(not (k == 0.25 or (0.5 <= k <= 30 and (k * 2).is_integer())) for k in q.weights):
            raise ValueError("Custom maturities must be 0.25 or a multiple of 0.5 between 0.5 and 30 years")
        w = q.weights
    elif q.strategy in H.STRATEGIES:
        w = H.STRATEGIES[q.strategy][1]
    else:
        raise ValueError("Unknown strategy")
    return S.clean(H.simulate(store(), q.amount, str(q.start), str(q.end), dict(w), q.rebalance, q.cost_bp, q.cash_pct / 100, q.contribution, q.withdrawal, q.reinvest))


def early(q: M.EarlyIn):
    s = store()
    return S.clean(H.early_withdrawal(s, len(s.dates) - 1, q.amount, q.plan_years, q.exit_years, q.need, q.max_loss_pct / 100, q.cash))


@lru_cache(maxsize=32)
def _pca(version, years):
    s = store()
    return S.clean(factors.analyse(s, years, len(s.dates) - 1))


def pca(years: float | None = None):
    if years is not None and not 1 <= years <= 40:
        raise ValueError("Window must be between 1 and 40 years")
    return _pca(store().version, years)


def factor_risk(q: M.FactorIn):
    bk, i = S.make_book(q)
    s = store()
    return S.clean({"attribution": factors.attribution(s, bk, q.window_years, i), "simulation": factors.simulate(s, bk, q.window_years, i, q.z), "value": bk.value, "tenors": KEY})


def optimise(q: M.OptimiseIn):
    bk, i = S.make_book(q)
    cov, _ = R.covariance(store(), 5, 1, i)
    return S.clean(A.optimise(store(), bk, q.objective, q.target_duration, q.max_dv01, q.min_income, q.max_maturity, q.cash, q.max_stress_loss, q.stress_bp, q.stress_slope, cov,
                              [(l.year, l.amount) for l in q.liabilities] if q.liabilities else None))


@lru_cache(maxsize=8)
def _fwd(version, spec):
    return S.clean(forwards.analyse(store(), spec))


def fwd(spec: str):
    if spec not in forwards.SPECS:
        raise LookupError("Unknown forward specification")
    return _fwd(store().version, spec)


def report(q: M.ReportIn) -> tuple[str, bytes]:
    from backend.api.report import build_pdf  # imported on first use: large
    bk, r = _reverse(q)
    return str(bk.asof), build_pdf(bk, S.clean(S.portfolio_payload(q)), S.clean(r), q)


GET = {"meta": meta, "fed": fed, "curve": curve, "curve/fit": curve_fit, "timeline": timeline, "demos": demos, "pca": pca}
POST = {"bond": (bond, M.BondIn), "portfolio": (portfolio, M.PortfolioIn), "reverse": (reverse, M.ReverseIn), "replay": (replay, M.ReplayIn), "simulate": (simulate, M.SimIn),
        "early-withdrawal": (early, M.EarlyIn), "factor-risk": (factor_risk, M.FactorIn), "optimise": (optimise, M.OptimiseIn)}
_ARGS = {"date": dt.date.fromisoformat, "compounding": int, "years": float}


def dispatch(path: str, body: str | None = None) -> tuple[int, str, bytes]:
    """Answer one request (`curve?date=2020-01-02`, or a POST path with a JSON body): status, media type, content."""
    route, _, query = path.partition("?")
    try:
        if route == "report.pdf":
            return 200, "application/pdf", report(M.ReportIn.model_validate_json(body or ""))[1]
        if route == "download/par-yields.csv":
            return 200, "text/csv", par_csv().encode()
        if route.startswith("forwards/"):
            out = fwd(route.removeprefix("forwards/"))
        elif route in POST:
            fn, model = POST[route]
            out = fn(model.model_validate_json(body or ""))
        elif route in GET:
            out = GET[route](**{k: _ARGS[k](v) for k, v in parse_qsl(query)})
        else:
            raise LookupError("No such calculation")
        status = 200
    except ValidationError as e:
        status, out = 422, {"detail": [{"loc": ["body", *x["loc"]], "msg": x["msg"]} for x in e.errors(include_url=False, include_context=False, include_input=False)]}
    except DataUnavailable as e:
        status, out = 503, {"detail": str(e)}
    except ValueError as e:
        status, out = 422, {"detail": str(e)}
    except LookupError as e:
        status, out = 404, {"detail": str(e.args[0])}
    return status, "application/json", json.dumps(out, allow_nan=False, separators=(",", ":")).encode()
