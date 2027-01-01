"""Reverse stress testing: from a target loss back to the curve moves that produce it.

All shocks are instantaneous changes in par yields at the ten key tenors, in basis points.
Every reported scenario is verified by full repricing; nothing is reported as feasible otherwise.
"""
from __future__ import annotations

import numpy as np
from scipy.optimize import brentq, minimize
from scipy.special import ndtr

from backend.config import KEY, KEY_T
from backend.portfolios.book import Book

T = np.array(KEY_T)
_lo = np.log(T / 5)
TWIST = np.where(T >= 5, _lo / np.log(30 / 5), _lo / np.log(5 / 0.25))  # -1 at 3M, 0 at 5Y, +1 at 30Y
BELLY = 1 - np.abs(TWIST)  # 0 at 3M and 30Y, +1 at 5Y
SHAPES = {
    "parallel": ("Parallel shift", np.ones(len(T)), "Every maturity moves by the same amount."),
    "steepening": ("Steepening", TWIST, "Short rates fall and long rates rise, pivoting at 5 years."),
    "flattening": ("Flattening", -TWIST, "Short rates rise and long rates fall, pivoting at 5 years."),
    "butterfly": ("Belly rise (curvature)", BELLY, "Middle maturities rise while 3M and 30Y stay put."),
}
TOL = 1e-6  # relative tolerance on the achieved loss


def ledoit_wolf(X: np.ndarray) -> tuple[np.ndarray, float]:
    """Ledoit-Wolf (2004) shrinkage towards a scaled identity. Written out to keep scikit-learn out of
    the production image's memory; tests/test_stress.py checks it against scikit-learn."""
    X = X - X.mean(0)
    n, p = X.shape
    S = X.T @ X / n
    mu = np.trace(S) / p
    d2 = ((S - mu * np.eye(p)) ** 2).sum() / p
    b2 = (((X ** 2).T @ (X ** 2)).sum() / n - (S ** 2).sum()) / (n * p)
    a = min(b2, d2) / d2 if d2 else 0.0
    return (1 - a) * S + a * mu * np.eye(p), float(a)


def covariance(st, years: float | None, horizon: int, end: int):
    """Ledoit-Wolf shrunk covariance of daily par-yield changes, scaled to the horizon (bp^2)."""
    h = st.hist_shocks(1, 30.0, end=end)
    d, ends = h["d"], h["end"]
    if years:
        keep = ends >= ends[-1] - np.timedelta64(int(years * 365.25), "D")
        d, ends = d[keep], ends[keep]
    if len(d) < 60:
        raise ValueError("Fewer than 60 complete daily observations in the calibration window")
    S, a = ledoit_wolf(d)
    S = S * horizon
    return S, {"n_days": len(d), "from": str(ends[0].date()), "to": str(ends[-1].date()),
               "shrinkage": a, "condition_number": float(np.linalg.cond(S)),
               "scaling": f"daily covariance x {horizon} (assumes serially uncorrelated daily changes)"}


def limits(book: Book, max_move: float, allow_negative: bool):
    lo, hi = -np.full(len(T), max_move), np.full(len(T), max_move)
    if not allow_negative:
        ok = ~np.isnan(book.base)
        from backend.curves.engine import QUOTE_T
        y = np.interp(T, QUOTE_T[ok], book.base[ok]) * 100
        lo = np.maximum(lo, -np.maximum(y, 0))
    return lo, hi


def solve_shape(book: Book, L: float, s: np.ndarray, lo, hi):
    """Smallest k >= 0 with loss(k * s) = L inside the limits, else the largest attainable loss."""
    with np.errstate(divide="ignore", invalid="ignore"):
        cap = np.where(s > 1e-12, hi / s, np.where(s < -1e-12, lo / s, np.inf)).min()
    ks = np.linspace(0, max(cap, 0), 161)
    loss = -book.pnl(ks[:, None] * s)
    # Very large twists can admit no positive discount function; the search stops before them.
    nan = np.flatnonzero(np.isnan(loss))
    if len(nan):
        ks, loss = ks[: nan[0]], loss[: nan[0]]
    hit = np.flatnonzero(loss >= L)
    if not len(hit):
        j = int(loss.argmax())
        return None, {"max_loss": float(max(loss[j], 0)), "at_bp": float(ks[j])}
    j = hit[0]
    f = lambda k: float(-book.pnl(k * s)[0]) - L
    return brentq(f, ks[j - 1], ks[j], xtol=1e-9, rtol=1e-13), {"max_loss": float(loss.max()), "at_bp": float(ks[loss.argmax()])}


def min_distance(book: Book, L: float, S: np.ndarray, lo, hi):
    """min d' S^-1 d  subject to  V(Y + d) - V(Y) <= -L  and per-tenor limits.

    Solved in whitened coordinates x (d = C x, C C' = S), where the objective is |x|^2, by SLSQP
    from several starting points with constraint gradients from central-difference repricing.
    """
    C = np.linalg.cholesky(S)
    n = len(T)
    V = book.value
    g = lambda x: (-book.pnl(C @ x)[0] - L) / V
    eps = 1.0

    def dg(x):
        d = C @ x
        p = book.pnl(np.vstack([d + eps * np.eye(n), d - eps * np.eye(n)]))
        return C.T @ (-(p[:n] - p[n:]) / (2 * eps)) / V

    g0 = dg(np.zeros(n))
    starts = {"linear": g0 * (L / V) / (g0 @ g0)}
    Ci = np.linalg.inv(C)
    for name in ("parallel", "steepening", "butterfly"):
        k, _ = solve_shape(book, L, SHAPES[name][1], lo, hi)
        if k is not None:
            starts[name] = Ci @ (k * SHAPES[name][1])
    cons = [{"type": "ineq", "fun": g, "jac": dg},
            {"type": "ineq", "fun": lambda x: np.r_[hi - C @ x, C @ x - lo] / 100, "jac": lambda x: np.vstack([-C, C]) / 100}]
    runs = []
    for name, x0 in starts.items():
        if not np.isfinite(g(x0)):
            continue
        r = minimize(lambda x: x @ x, x0, jac=lambda x: 2 * x, constraints=cons, method="SLSQP",
                     options={"maxiter": 60, "ftol": 1e-9})
        d = C @ r.x
        ok = g(r.x) >= -1e-5 and (d <= hi + 1e-3).all() and (d >= lo - 1e-3).all()
        runs.append({"start": name, "distance": float(np.sqrt(r.x @ r.x)), "ok": bool(ok), "iterations": int(r.nit), "x": r.x})
    good = [r for r in runs if r["ok"]]
    diag = [{k: v for k, v in r.items() if k != "x"} for r in runs]
    if not good:
        return None, diag
    best = min(range(len(runs)), key=lambda i: runs[i]["distance"] if runs[i]["ok"] else np.inf)
    d, scale = C @ runs[best]["x"], 1.0
    # Polish: rescale by a factor ~1 so the full-repricing loss equals the target to rounding.
    f = lambda k: float(-book.pnl(k * d)[0]) - L
    if f(0.99) < 0 < f(1.01):
        scale = brentq(f, 0.99, 1.01, xtol=1e-14)
        d = d * scale
    diag[best] |= {"used": True, "scale": float(scale)}
    return np.clip(d, lo, hi), diag


def wilson(k: int, n: int, z: float = 1.959964):
    if n == 0:
        return [None, None]
    p, z2 = k / n, z * z
    c, w = (p + z2 / (2 * n)) / (1 + z2 / n), z / (1 + z2 / n) * np.sqrt(p * (1 - p) / n + z2 / (4 * n * n))
    return [float(max(c - w, 0)), float(min(c + w, 1))]


def describe(book: Book, d: np.ndarray, S: np.ndarray, L: float | None = None) -> dict:
    pos = book.pnl_pos(d)[0]
    P = float(pos.sum())
    tenor = book.tenor_attribution(d)
    out = {"shock_bp": d.tolist(), "pnl": P, "loss": -P, "loss_pct": -P / book.value, "remaining_value": book.value + P,
           "distance": float(np.sqrt(d @ np.linalg.solve(S, d))),
           "by_security": [{"id": p.id, "description": p.description, "pnl": float(x)} for p, x in zip(book.pos, pos)],
           "by_tenor": [{"tenor": k, "pnl": float(x)} for k, x in zip(KEY, tenor)]}
    if L is not None:
        out["target_error"] = float(-P - L)
        out["verified"] = bool(abs(-P - L) <= max(TOL * book.value, 0.01))
    return out


def episodes(start, end, loss, L, limit=8):
    """Group overlapping breaching windows into distinct episodes, worst first."""
    hit = np.flatnonzero(loss >= L)
    groups: list[list[int]] = []
    for i in hit:
        if groups and start[i] <= end[groups[-1][-1]]:
            groups[-1].append(i)
        else:
            groups.append([i])
    rows = []
    for g in groups:
        j = max(g, key=lambda i: loss[i])
        rows.append({"from": str(start[g[0]].date()), "to": str(end[g[-1]].date()), "windows": len(g),
                     "worst_loss": float(loss[j]), "worst_start": str(start[j].date()), "worst_end": str(end[j].date())})
    return sorted(rows, key=lambda r: -r["worst_loss"])[:limit], len(rows)


def historical(st, book: Book, horizon: int, L: float, end: int, start: str | None = None) -> dict:
    h = st.hist_shocks(horizon, book.tmax, start=start, end=end)
    if len(h["d"]) < 30:
        raise ValueError("Fewer than 30 usable historical windows for this horizon and start date")
    loss = -book.pnl(h["d"])
    n, k = len(loss), int((loss >= L).sum())
    # Non-overlapping subset: every `horizon`-th window counted back from the most recent.
    ind = loss[::-1][::horizon]
    ki, ni = int((ind >= L).sum()), len(ind)
    j = int(loss.argmax())
    ep, n_ep = episodes(h["start"], h["end"], loss, L)
    cnt, edges = np.histogram(-loss, bins=60)
    return {"n_windows": n, "n_breaches": k, "frequency": k / n, "n_independent": ni, "k_independent": ki,
            "independent_frequency": ki / ni, "wilson95": wilson(ki, ni), "excluded": h["excluded"], "excluded_why": h["why"],
            "first": str(h["start"][0].date()), "last": str(h["end"][-1].date()),
            "worst": {"loss": float(loss[j]), "loss_pct": float(loss[j] / book.value), "start": str(h["start"][j].date()),
                      "end": str(h["end"][j].date()), "shock_bp": h["d"][j].tolist()},
            "episodes": ep, "n_episodes": n_ep, "hist": {"counts": cnt.tolist(), "edges": edges.tolist()}, "_h": h, "_loss": loss}


def nearest(hist: dict, d: np.ndarray, S: np.ndarray, L: float, k: int = 5) -> list[dict]:
    """Actual windows closest to shock d in Mahalanobis distance; one per overlapping cluster."""
    h, loss = hist["_h"], hist["_loss"]
    C = np.linalg.cholesky(S)
    X = np.linalg.solve(C, h["d"].T).T
    x = np.linalg.solve(C, d)
    dist = np.linalg.norm(X - x, axis=1)
    cos = X @ x / (np.linalg.norm(X, axis=1) * np.linalg.norm(x) + 1e-300)
    out, used = [], []
    for i in np.argsort(dist):
        if any(h["start"][i] <= h["end"][j] and h["start"][j] <= h["end"][i] for j in used):
            continue
        used.append(i)
        out.append({"start": str(h["start"][i].date()), "end": str(h["end"][i].date()), "distance": float(dist[i]),
                    "similarity": float(cos[i]), "loss": float(loss[i]), "breached": bool(loss[i] >= L),
                    "shock_bp": h["d"][i].tolist()})
        if len(out) == k:
            break
    return out


def heatmap(book: Book):
    """P&L (% of value) over a level x slope grid; slope tilts around the 5-year point."""
    lv, sl = np.arange(-300, 301, 50), np.arange(-200, 201, 50)
    D = np.array([a + b * TWIST for b in sl for a in lv], float)
    return {"level": lv.tolist(), "slope": sl.tolist(),
            "pnl_pct": (book.pnl(D) / book.value).reshape(len(sl), len(lv)).tolist()}


def run(st, book: Book, L: float, horizon: int, end: int, years: float | None, max_move: float = 1000,
        allow_negative: bool = True, hist_start: str | None = None) -> dict:
    if not 0 < L < book.value:
        raise ValueError(f"The target loss must be above zero and below the portfolio value ({book.value:,.2f})")
    S, cal = covariance(st, years, horizon, end)
    lo, hi = limits(book, max_move, allow_negative)
    scen = []
    for key, (name, s, text) in SHAPES.items():
        k, cap = solve_shape(book, L, s, lo, hi)
        row = {"key": key, "name": name, "definition": text, "feasible": k is not None, "max_loss_in_limits": cap["max_loss"]}
        if k is not None:
            row |= {"size_bp": k, **describe(book, k * s, S, L)}
        scen.append(row)
    d, diag = min_distance(book, L, S, lo, hi)
    row = {"key": "min_distance", "name": "Minimum statistical distance", "feasible": d is not None, "solver": diag,
           "definition": "This is the smallest move, measured against how yields have moved together historically, that reaches the loss."}
    if d is not None:
        row |= describe(book, d, S, L)
        row["gaussian_tail"] = float(ndtr(-row["distance"]))
    else:
        row["max_loss_in_limits"] = max(r["max_loss_in_limits"] for r in scen)
    scen.append(row)
    H = historical(st, book, horizon, L, end, hist_start)
    ref = d if d is not None else next((np.array(r["shock_bp"]) for r in scen if r["feasible"]), None)
    near = nearest(H, ref, S, L) if ref is not None else []
    hist = {k: v for k, v in H.items() if not k.startswith("_")}
    return {"value": book.value, "target_loss": L, "target_pct": L / book.value, "horizon": horizon, "tenors": KEY,
            "scenarios": scen, "historical": hist, "nearest": near, "calibration": cal, "heatmap": heatmap(book),
            "limits": {"max_move_bp": max_move, "allow_negative": allow_negative}}
