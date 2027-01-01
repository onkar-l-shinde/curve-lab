"""FastAPI application: JSON API plus the exported Next.js site, one process, one origin."""
from __future__ import annotations

import asyncio
import datetime as dt
import logging
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from functools import lru_cache

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.api import calc as C
from backend.api import models as M
from backend.api import service as S
from backend.config import AUTO_REFRESH, MODEL_VERSION, RATE_LIMIT_PER_MIN, REFRESH_HOURS, STATIC, VALIDATION_MODE, MAX_HEAVY
from backend.datafeed.store import DataUnavailable, store
from backend.validation import checks

log = logging.getLogger("curvelab")
_vlock = threading.Lock()
MAX_BODY = 512 * 1024  # a full portfolio with long names and descriptions is about 400 KB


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


app = FastAPI(title="Curve Lab API", version=MODEL_VERSION, lifespan=lifespan, docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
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
            return JSONResponse({"detail": "Request is too large (512 KB limit)"}, 413)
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


for _path, _fn in C.GET.items():
    app.get(f"/api/{_path}")(_fn)
for _path, (_fn, _) in C.POST.items():
    app.post(f"/api/{_path}")(_fn)


@app.get("/api/download/par-yields.csv")
def download():
    return Response(C.par_csv(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="curvelab-treasury-par-yields.csv"'})


@app.get("/api/forwards/{spec}")
def fwd(spec: str):
    try:
        return C.fwd(spec)
    except LookupError as e:
        raise HTTPException(404, str(e.args[0])) from None


@app.get("/api/validation")
def validate():
    return validation()


@app.post("/api/report.pdf")
def report(q: M.ReportIn):
    asof, pdf = C.report(q)
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="curvelab-risk-report-{asof}.pdf"'})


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
