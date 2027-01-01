"""Build the hosted site: plain files only, no server. Run: python -m scripts.build_site [--skip-frontend] [--serve PORT]

site/            the exported pages
site/api/        ready-made answers for the market pages and the example portfolios
site/engine/     the Python engine and its data, for a visitor's own numbers
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import os
import shutil
import subprocess
import tarfile
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

import backend  # noqa: F401  (sets thread limits before the engine loads)
from backend.api import calc as C
from backend.config import DATA, LABELS, ROOT
from backend.datafeed.store import store
from backend.econometrics.forwards import SPECS
from backend.validation import checks

SITE, CACHE, FRONT = ROOT / "site", ROOT / ".tools" / "engine", ROOT / "frontend"
# Every downloaded file is pinned by hash, so the engine cannot change unless this file does.
PYODIDE = "314.0.8"
PYODIDE_SHA512 = "74Wq1kXOC+CCEzAfxuRAO701nAcCMLjf8NrwvWpu8S41dVMXwXmLQ05dYB+F4e46AdnGo0oq7YHSVUpHsoarLQ=="
RUNTIME = ("pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json")
GROUPS = {"core": ["numpy", "pandas", "scipy", "pydantic"], "optimise": ["cvxpy-base", "clarabel"], "report.pdf": ["matplotlib", "pillow", "charset-normalizer"]}
REPORTLAB = ("reportlab-5.2.0-py3-none-any.whl", "f4a845887546f3df3fe67b5efc48742daa3bf5540a756921e1e3253f0cd70629")
norm = lambda s: s.lower().replace("_", "-").replace(".", "-")


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; build)"}), timeout=60) as r:
        return r.read()


def cached(name: str, url, sha256: str) -> Path:
    f = CACHE / name
    if not f.exists():
        b = get(url() if callable(url) else url)
        if hashlib.sha256(b).hexdigest() != sha256:
            raise SystemExit(f"{name}: unexpected content")
        f.write_bytes(b)
    elif hashlib.sha256(f.read_bytes()).hexdigest() != sha256:
        raise SystemExit(f"{f}: file is damaged; delete it and run again")
    return f


def engine(out: Path) -> dict:
    """Self-hosted Python runtime and packages. Returns bytes to download for each group."""
    CACHE.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True)
    tgz = CACHE / f"pyodide-{PYODIDE}.tgz"
    b = tgz.read_bytes() if tgz.exists() else get(f"https://registry.npmjs.org/pyodide/-/pyodide-{PYODIDE}.tgz")
    if base64.b64encode(hashlib.sha512(b).digest()).decode() != PYODIDE_SHA512:
        raise SystemExit("pyodide: unexpected content")
    tgz.write_bytes(b)
    with tarfile.open(fileobj=io.BytesIO(b)) as t:
        for n in RUNTIME:
            (out / n).write_bytes(t.extractfile(f"package/{n}").read())
    pk = {norm(k): v for k, v in json.loads((out / "pyodide-lock.json").read_text())["packages"].items()}
    size, seen = {"core": sum((out / n).stat().st_size for n in RUNTIME if not n.endswith(".mjs"))}, set()
    for g, names in GROUPS.items():
        todo, files = [norm(n) for n in names], []
        while todo:
            k = todo.pop()
            if k not in seen:
                seen.add(k)
                files.append(pk[k])
                todo += [norm(d) for d in pk[k]["depends"]]
        with ThreadPoolExecutor(6) as ex:
            got = list(ex.map(lambda p: cached(p["file_name"], f"https://cdn.jsdelivr.net/pyodide/v{PYODIDE}/full/{p['file_name']}", p["sha256"]), files))
        if g == "report.pdf":
            meta = lambda: next(u["url"] for u in json.loads(get("https://pypi.org/pypi/reportlab/5.2.0/json"))["urls"] if u["filename"] == REPORTLAB[0])
            got.append(cached(REPORTLAB[0], meta, REPORTLAB[1]))
        for f in got:
            shutil.copy(f, out / f.name)
        size[g] = size.get(g, 0) + sum(f.stat().st_size for f in got)
    return size


def bundle() -> bytes:
    """The engine's own code and data. Yields are stored at full precision."""
    st, buf = store(), io.BytesIO()
    npz = io.BytesIO()
    np.savez_compressed(npz, y=st.par[LABELS].to_numpy(), dates=st.dates.to_numpy())
    files = {f.relative_to(ROOT).as_posix(): f.read_bytes() for f in sorted((ROOT / "backend").rglob("*.py")) if f.parent.name != "validation"}
    files |= {"data/processed/par_yields.npz": npz.getvalue(), "data/processed/fed.json": (DATA / "processed/fed.json").read_bytes(), "data/metadata/provenance.json": (DATA / "metadata/provenance.json").read_bytes()}
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for k, v in files.items():
            z.writestr(zipfile.ZipInfo(k, (2020, 1, 1, 0, 0, 0)), v, zipfile.ZIP_DEFLATED)
    return buf.getvalue()


def plain(o):
    """Numbers as JavaScript writes them (4, not 4.0), so both sides build the same key."""
    if isinstance(o, dict):
        return {k: plain(v) for k, v in o.items()}
    if isinstance(o, list):
        return [plain(v) for v in o]
    return int(o) if isinstance(o, float) and o.is_integer() else o


def key(path: str, body=None) -> str:
    return path + ("" if body is None else json.dumps(plain(body), sort_keys=True, separators=(",", ":"), ensure_ascii=False))


def requests() -> list[tuple[str, dict | None]]:
    """What each page asks for before a visitor changes anything. tests/e2e/test_browser_engine.py fails if a page's defaults drift from this."""
    m, last = C.meta(), str(store().dates[-1].date())
    ten = f"{int(last[:4]) + 10}{'-02-28' if last[4:] == '-02-29' else last[4:]}"
    out = [(p, None) for p in ("meta", "fed", "curve", "curve?compounding=2", "curve/fit", "timeline", "demos", "download/par-yields.csv", "pca", "pca?years=1", "pca?years=3", "pca?years=5", "pca?years=10", *(f"forwards/{s}" for s in SPECS))]
    out.append(("bond", {"face": 10000, "coupon": 4, "maturity": ten, "settle": last, "issue": None, "freq": 2, "daycount": "ACT/ACT", "compounding": 2, "mode": "yield", "ytm": 4, "clean": 100, "zspread": 0, "purchase_price": None}))
    out += [("simulate", {"amount": 100000, "start": "2010-01-04", "end": last, "strategy": s, "rebalance": 6, "cost_bp": 2, "cash_pct": 0, "contribution": 0, "withdrawal": 0, "reinvest": True, "weights": None}) for s in m["strategies"]]
    out.append(("early-withdrawal", {"amount": 100000, "plan_years": 10, "exit_years": 2, "need": 50000, "max_loss_pct": 3, "cash": 0}))
    for d in C.demos():
        h = {"holdings": d["holdings"]}
        value = json.loads(C.dispatch("portfolio", json.dumps(h))[2])["value"]
        out += [("portfolio", h),
                ("reverse", {**h, "target_loss": int(value * 5 / 100 + .5), "horizon": 20, "window_years": 5, "max_move": 1000, "allow_negative": True, "hist_start": None}),
                ("factor-risk", {**h, "window_years": 5, "z": [1, 0, 0]}),
                ("optimise", {**h, "objective": "match_duration", "target_duration": 5, "max_dv01": None, "min_income": None, "max_maturity": 30, "cash": 0, "max_stress_loss": None, "stress_bp": 200, "stress_slope": 0, "liabilities": None})]
        out += [("replay", {**h, "start": e["start"], "end": e["end"]}) for e in m["events"]] + [("replay", {**h, "start": "2022-03-16", "end": "2022-10-24"})]
    return out


def answers(out: Path, version: str) -> dict:
    (out / version).mkdir(parents=True)
    index = {}

    def save(k, content, ext="json"):
        name = f"{version}/{hashlib.sha256(k.encode()).hexdigest()[:16]}.{ext}"
        (out / name).write_bytes(content)
        index[k] = name

    for path, body in requests():
        status, kind, content = C.dispatch(path, None if body is None else json.dumps(body))
        if status == 200:  # a refusal (such as missing yields in an old period) is left to the engine to explain
            save(key(path, body), content, "csv" if kind == "text/csv" else "json")
        elif path != "replay":
            raise SystemExit(f"{path}: {status} {content[:300]!r}")
    v = checks.saved(store().version) or C.S.clean(checks.run(store()))
    save("validation", json.dumps(v, allow_nan=False, separators=(",", ":")).encode())
    return index


def pages(skip: bool):
    if not skip:
        node = ROOT / ".tools" / "node"
        env = {**os.environ, "NEXT_PUBLIC_BROWSER": "1", "NEXT_TELEMETRY_DISABLED": "1"}
        if node.exists():
            env["PATH"] = f"{node}{os.pathsep}{env['PATH']}"
        subprocess.run([shutil.which("npm", path=env["PATH"]), "run", "build"], cwd=FRONT, env=env, check=True)
    if SITE.exists():
        shutil.rmtree(SITE)
    shutil.copytree(FRONT / "out-browser", SITE)
    # Next's client asks for `__next.bond.__PAGE__.txt`; the export stores `__next.bond/__PAGE__.txt`. A file host cannot map one to the other.
    for d in [d for d in SITE.rglob("__next.*") if d.is_dir()]:
        for f in d.rglob("*.txt"):
            shutil.copy(f, d.parent / ".".join([d.name, *f.relative_to(d).parts]))
    (SITE / ".nojekyll").touch()


def build(skip_frontend=False):
    pages(skip_frontend)
    sizes = engine(SITE / "engine" / "py")
    w = SITE / "engine" / "worker.mjs"
    w.write_text(w.read_text(encoding="utf8").replace('"REPORTLAB"', json.dumps(REPORTLAB[0])), encoding="utf8", newline="\n")
    app = bundle()
    sizes["core"] += len(app)
    version = hashlib.sha256(app + w.read_bytes()).hexdigest()[:12]
    (SITE / "engine" / f"app-{version}.zip").write_bytes(app)
    index = answers(SITE / "api", version)
    (SITE / "api" / "index.json").write_text(json.dumps({"version": version, "app": f"app-{version}.zip", "sizes": sizes, "files": index}, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
    mb = lambda p: sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) / 1e6
    print(f"site {mb(SITE):.1f} MB, ready-made answers {len(index)} files {mb(SITE / 'api'):.1f} MB, engine download MB", {k: round(v / 1e6, 1) for k, v in sizes.items()})


def serve(port: int):
    """Preview exactly what a file host would send, including its 404 page."""
    from functools import partial
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

    class H(SimpleHTTPRequestHandler):
        extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm"}

        def log_message(self, *a):
            pass

        def send_error(self, code, message=None, explain=None):
            if code != 404:
                return super().send_error(code, message, explain)
            b = (SITE / "404.html").read_bytes()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(b)

    ThreadingHTTPServer.request_queue_size = 128  # browsers open many connections at once
    print(f"http://127.0.0.1:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), partial(H, directory=str(SITE))).serve_forever()


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--skip-frontend", action="store_true", help="reuse the last page build")
    a.add_argument("--serve", type=int, metavar="PORT", help="only preview the last build")
    a = a.parse_args()
    serve(a.serve) if a.serve else build(a.skip_frontend)
