"""FastAPI application: JSON API plus the exported Next.js site, one process, one origin."""
from __future__ import annotations

import asyncio
import datetime as dt
import io
import logging
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from functools import lru_cache

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.api import models as M
from backend.api import service as S
from backend.config import AUTO_REFRESH, KEY, LABELS, RATE_LIMIT_PER_MIN, REFRESH_HOURS, STATIC, VALIDATION_MODE, MAX_HEAVY
from backend.curves.engine import QUOTE_T
from backend.datafeed.fed import policy
from backend.datafeed.store import DataUnavailable, store
from backend.econometrics import factors, forwards
from backend.historical import simulate as H
from backend.optimization import allocate as A
from backend.stress_testing import reverse as R
from backend.validation import checks

log = logging.getLogger("curvelab")
_vlock = threading.Lock()
MAX_BODY = 256 * 1024


@lru_cache(maxsize=2)
def _validation(version: str):
    return S.clean(checks.run(store()))


def validation():
    ready = checks.saved(None if VALIDATION_MODE == "cached" else store().version)
    if ready:
        return ready
    with _vlock:  # one computation, shared by all waiting requests
        return _validation(store().version)


async def _refresher():
    while True:
        await asyncio.to_thread(store().refresh)
        await asyncio.to_thread(validation)
        await asyncio.sleep(REFRESH_HOURS * 3600)


@asynccontextmanager
async def lifespan(app):
    store()
    tasks = [asyncio.create_task(_refresher() if AUTO_REFRESH else asyncio.to_thread(validation))]
    yield
    for t in tasks:
        t.cancel()


app = FastAPI(title="Curve Lab API", version="1.0.0", lifespan=lifespan, docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1000)
_hits: dict[str, deque] = defaultdict(deque)
# Large calculations take turns. Running several at once is no faster on one small CPU, and their
# combined memory can exceed a 512 MB host.
_turn = asyncio.Semaphore(MAX_HEAVY)
HEAVY = ("/api/pca", "/api/forwards", "/api/curve/fit", "/api/download")


@app.middleware("http")
async def guard(req: Request, call_next):
    if req.url.path.startswith("/api/") and req.url.path != "/api/health":
        if int(req.headers.get("content-length") or 0) > MAX_BODY:
            return JSONResponse({"detail": "Request is too large (256 KB limit)"}, 413)
        ip, now = req.client.host if req.client else "?", time.monotonic()
        q = _hits[ip]
        while q and q[0] < now - 60:
            q.popleft()
        if len(q) >= RATE_LIMIT_PER_MIN:
            return JSONResponse({"detail": "Too many requests. Please wait a minute."}, 429, {"Retry-After": "30"})
        q.append(now)
        if len(_hits) > 10000:
            for k in [k for k, v in _hits.items() if not v or v[-1] < now - 60]:
                del _hits[k]
    if (req.method == "POST" and req.url.path != "/api/bond") or req.url.path.startswith(HEAVY):
        async with _turn:
            r = await call_next(req)
    else:
        r = await call_next(req)
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["Referrer-Policy"] = "no-referrer"
    r.headers["X-Frame-Options"] = "DENY"
    r.headers["Content-Security-Policy"] = ("default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
                                            "font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'") if not req.url.path.startswith("/api/docs") else "frame-ancestors 'none'"
    if req.method == "POST":
        r.headers["Cache-Control"] = "no-store"  # portfolios are never cached or logged
    return r


@app.exception_handler(ValueError)
async def bad_value(_, e):
    return JSONResponse({"detail": str(e)}, 422)


@app.exception_handler(DataUnavailable)
async def no_data(_, e):
    return JSONResponse({"detail": str(e)}, 503)


@app.get("/api/health")
def health():
    s = store()
    age = (dt.date.today() - s.dates[-1].date()).days
    return {"status": "ok", "data_through": str(s.dates[-1].date()), "age_days": age, "stale": age > 5, "refresh_error": bool(s.last_error)}


@app.get("/api/meta")
def meta():
    s = store()
    age = (dt.date.today() - s.dates[-1].date()).days
    src = {k: {a: b for a, b in v.items() if a != "quality"} for k, v in s.meta.items()}
    return {"first": str(s.dates[0].date()), "last": str(s.dates[-1].date()), "age_days": age, "stale": age > 5, "refresh_error": s.last_error is not None, "n": len(s.dates),
            "retrieved_at": s.meta.get("treasury_par", {}).get("retrieved_at"), "sources": src, "coverage": s.meta.get("treasury_par", {}).get("quality", {}).get("tenor_coverage"),
            "events": [dict(zip(("key", "name", "start", "end"), e)) for e in H.EVENTS], "strategies": {k: v[0] for k, v in H.STRATEGIES.items()}, "objectives": A.OBJECTIVES, "tenors": KEY}


@app.get("/api/fed")
def fed():
    s = store()
    if not s.fed:
        raise DataUnavailable("Federal Reserve policy data has not been collected yet.")
    return policy(s)


@app.get("/api/curve")
def curve(date: dt.date | None = None, compounding: int = 2):
    if compounding not in (0, 1, 2, 4, 12):
        raise ValueError("Compounding must be 0 (continuous), 1, 2, 4 or 12")
    return S.clean(S.curve_payload(date, compounding))


@app.get("/api/curve/fit")
def curve_fit(date: dt.date | None = None):
    s = store()
    return S.fits(s.version, s.idx(date))


@app.get("/api/timeline")
def timeline():
    """Month-end par curves for the history slider (observed values only)."""
    s = store()
    last = s.par[LABELS].groupby(s.par.index.to_period("M")).tail(1)
    return S.clean({"tenors": LABELS, "dates": [str(d.date()) for d in last.index], "y": last.to_numpy()})


@app.get("/api/download/par-yields.csv")
def download():
    s = store()
    buf = io.StringIO()
    s.par[LABELS].to_csv(buf, index_label="date")
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="curvelab-treasury-par-yields.csv"'})


@app.get("/api/demos")
def demos():
    return S.demos()


@app.post("/api/bond")
def bond(q: M.BondIn):
    return S.clean(S.bond_payload(q))


@app.post("/api/portfolio")
def portfolio(q: M.PortfolioIn):
    return S.clean(S.portfolio_payload(q))


def _reverse(q):
    bk, i = S.make_book(q)
    r = R.run(store(), bk, q.target_loss, q.horizon, i, q.window_years, q.max_move, q.allow_negative, str(q.hist_start) if q.hist_start else None)
    ok = ~np.isnan(bk.base)
    r["base_par"] = np.interp(S.KEY_T, QUOTE_T[ok], bk.base[ok])
    r["asof"] = bk.asof
    return bk, r


@app.post("/api/reverse")
def reverse(q: M.ReverseIn):
    return S.clean(_reverse(q)[1])


@app.post("/api/replay")
def replay(q: M.ReplayIn):
    bk, i = S.make_book(q)
    return S.clean(H.replay(store(), bk, str(q.start), str(q.end)))


@app.post("/api/simulate")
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


@app.post("/api/early-withdrawal")
def early(q: M.EarlyIn):
    s = store()
    return S.clean(H.early_withdrawal(s, len(s.dates) - 1, q.amount, q.plan_years, q.exit_years, q.need, q.max_loss_pct / 100, q.cash))


@lru_cache(maxsize=32)
def _pca(version, years):
    s = store()
    return S.clean(factors.analyse(s, years, len(s.dates) - 1))


@app.get("/api/pca")
def pca(years: float | None = None):
    if years is not None and not 1 <= years <= 40:
        raise ValueError("Window must be between 1 and 40 years")
    return _pca(store().version, years)


@app.post("/api/factor-risk")
def factor_risk(q: M.FactorIn):
    bk, i = S.make_book(q)
    s = store()
    return S.clean({"attribution": factors.attribution(s, bk, q.window_years, i), "simulation": factors.simulate(s, bk, q.window_years, i, q.z), "value": bk.value, "tenors": KEY})


@app.post("/api/optimise")
def optimise(q: M.OptimiseIn):
    bk, i = S.make_book(q)
    cov, _ = R.covariance(store(), 5, 1, i)
    return S.clean(A.optimise(store(), bk, q.objective, q.target_duration, q.max_dv01, q.min_income, q.max_maturity, q.cash, q.max_stress_loss, q.stress_bp, q.stress_slope, cov,
                              [(l.year, l.amount) for l in q.liabilities] if q.liabilities else None))


@lru_cache(maxsize=8)
def _fwd(version, spec):
    return S.clean(forwards.analyse(store(), spec))


@app.get("/api/forwards/{spec}")
def fwd(spec: str):
    if spec not in forwards.SPECS:
        raise HTTPException(404, "Unknown forward specification")
    return _fwd(store().version, spec)


@app.get("/api/validation")
def validate():
    return validation()


@app.post("/api/report.pdf")
def report(q: M.ReverseIn):
    from backend.api.report import build_pdf
    bk, r = _reverse(q)
    pdf = build_pdf(store(), bk, S.clean(S.portfolio_payload(q)), S.clean(r))
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="curvelab-risk-report-{bk.asof}.pdf"'})


@app.api_route("/api/{rest:path}", methods=["GET", "POST"], include_in_schema=False)
def api_404(rest: str):
    raise HTTPException(404, "No such API endpoint")


class Site(StaticFiles):
    """Static export. Next's client asks for `__next.bond.__PAGE__.txt`, but the export stores
    `__next.bond/__PAGE__.txt`; map one to the other so page prefetching works."""

    def lookup_path(self, path: str):
        full, st = super().lookup_path(path)
        head, _, name = path.replace("\\", "/").rpartition("/")
        if st is None and name.startswith("__next.") and name.endswith(".txt"):
            parts = name[len("__next."):-len(".txt")].split(".")
            return super().lookup_path("/".join(filter(None, [head, "__next." + parts[0], *parts[1:]])) + ".txt")
        return full, st


if STATIC.exists():
    app.mount("/", Site(directory=STATIC, html=True), name="site")

    @app.exception_handler(404)
    async def nf(req: Request, e):
        page = STATIC / "404.html"
        if req.url.path.startswith("/api/") or not page.exists():
            return JSONResponse({"detail": getattr(e, "detail", "Not found")}, 404)
        return FileResponse(page, 404)
