"""Live validation results shown on the "Check the Math" page. Everything is computed on request."""
from __future__ import annotations

import datetime as dt
import json

import numpy as np
import pandas as pd

from backend.config import LABELS, PROCESSED, YEARS
from backend.curves.engine import QUOTE_T, build
from backend.pricing import bond as B


def par_repricing(st) -> dict:
    """Internal consistency: do bootstrapped discount factors return each input instrument to 100?"""
    i = len(st.dates) - 1
    rows = []
    for l in LABELS:
        y, T = st.par[l].iloc[i], YEARS[l]
        if np.isnan(y):
            continue
        rows.append({"tenor": l, "par_yield": float(y), "price": float(_par_price(st.curves[i:i + 1], T, np.array([y]))[0])})
    for r in rows:
        r["error"] = r["price"] - 100
        r["pass"] = abs(r["error"]) < 1e-8
    worst, n = 0.0, 0
    for l in LABELS:
        y = st.par[l].to_numpy()
        ok = ~np.isnan(y)
        e = np.abs(_par_price(st.curves[ok], YEARS[l], y[ok]) - 100)
        worst, n = max(worst, float(e.max())), n + int(ok.sum())
    return {"date": str(st.dates[i].date()), "tolerance": 1e-8, "rows": rows, "history_n": n, "history_max_error": worst, "pass": worst < 1e-8}


def _par_price(c, T, y):
    if T <= 0.5:
        return 100 * (1 + y / 100 * T) * c.df([T])[:, 0]
    D = c.df(np.arange(1, int(round(2 * T)) + 1) / 2)
    return y / 2 * D.sum(1) + 100 * D[:, -1]


def _dev(d: pd.DataFrame) -> dict:
    v = d.to_numpy().ravel()
    v = v[~np.isnan(v)]
    return {"n": int(len(v)), "mad": float(np.abs(v).mean()), "rmse": float(np.sqrt((v ** 2).mean())), "max": float(np.abs(v).max()), "bias": float(v.mean())}


def _by(d: pd.DataFrame) -> list:
    return [{"maturity": float(c), **_dev(d[[c]])} for c in d.columns if d[c].notna().any()]


def gsw(st) -> dict | None:
    """External: our continuously compounded zeros minus the Fed's GSW zeros, same dates, bp."""
    g = st.bench["gsw_zero"]
    if g is None:
        return None
    mats = [1, 2, 3, 5, 7, 10, 15, 20, 30]
    z = pd.DataFrame(st.curves.zero(mats, 0) * 100, st.dates, mats)
    b = g[[str(m) for m in mats]].set_axis(mats, axis=1)
    d = ((z - b) * 100).dropna(how="all")
    # Separate the two sources of difference. (a) Input: Treasury par minus GSW par yield.
    # (b) Method: push GSW's own par yields through this bootstrap and compare with GSW's zeros.
    method = None
    if "par10" in g:
        q = [t for t in mats if f"{t}Y" in LABELS]
        P = np.full((len(g), len(LABELS)), np.nan)
        for t in q:
            P[:, LABELS.index(f"{t}Y")] = g[f"par{t}"]
        P[:, LABELS.index("6M")] = 2 * np.expm1(g["1"] / 200) * 100  # GSW has no 6M; flat front end from its 1Y zero
        ok = ~np.isnan(P).all(axis=1) & ~np.isnan(P[:, LABELS.index("10Y")])
        me = pd.DataFrame((build(P[ok]).zero(q, 0) * 100 - g.loc[ok, [str(t) for t in q]].to_numpy()) * 100, g.index[ok], q)
        inp = pd.DataFrame({t: (st.par[f"{t}Y"] - g[f"par{t}"]) * 100 for t in q}).dropna(how="all")
        method = [{"maturity": t, "input_mad": _dev(inp[[t]])["mad"], "input_bias": _dev(inp[[t]])["bias"], "method_mad": _dev(me[[t]])["mad"],
                   "method_max": _dev(me[[t]])["max"]} for t in q]
    m = d.abs().mean(axis=1).resample("ME").mean().dropna()
    return {**_dev(d), "days": len(d), "from": str(d.index[0].date()), "to": str(d.index[-1].date()), "by_maturity": _by(d),
            "recent": _dev(d.iloc[-250:]), "sources": method, "series": {"dates": [str(x.date())[:7] for x in m.index], "mad": m.round(3).tolist()}}


def tnc(st) -> dict | None:
    """External: semiannual spot rates versus Treasury TNC, month-end to month-end and average to average."""
    out = {}
    mats = [1, 2, 3, 5, 7, 10, 20, 30]
    z = pd.DataFrame(st.curves.zero(mats, 2) * 100, st.dates, mats)
    per = z.index.to_period("M")
    ours = {"tnc_eom": z.groupby(per).last(), "tnc_avg": z.groupby(per).mean()}
    # A partly missing month would bias an average, so months with gaps are dropped.
    ours["tnc_avg"] = ours["tnc_avg"].where(z.isna().groupby(per).sum() == 0)
    for k, o in ours.items():
        t = st.bench[k]
        if t is None:
            continue
        t = t[[f"{float(m)}" for m in mats]].set_axis(mats, axis=1)
        t.index = t.index.to_period("M")
        d = ((o - t) * 100).dropna(how="all")
        out[k] = {**_dev(d), "months": len(d), "from": str(d.index[0]), "to": str(d.index[-1]), "by_maturity": _by(d)}
    return out or None


def quantlib() -> dict | None:
    """External: closed-form bond maths against QuantLib on a grid of bonds, including mid-period settlement."""
    try:
        import QuantLib as ql
    except ImportError:
        return None
    qd = lambda d: ql.Date(d.day, d.month, d.year)
    rows = []
    for settle in (dt.date(2026, 5, 15), dt.date(2026, 8, 3), dt.date(2024, 2, 29)):
        for mat in (dt.date(2028, 11, 15), dt.date(2036, 5, 15), dt.date(2056, 2, 15), dt.date(2031, 8, 31)):
            for c in (0.0125, 0.04, 0.0675):
                for y in (0.01, 0.045, 0.09):
                    b = B.Bond(100, c, mat)
                    fl = B.flows(b, settle)
                    ours = {"dirty": B.price_from_yield(fl, y, 2, 2), "accrued": fl.accrued, **B.yield_risk(fl, y, 2, 2)}
                    eom = mat == dt.date(2031, 8, 31)
                    sch = ql.Schedule(qd(B.add_months(mat, -6 * 70, eom)), qd(mat), ql.Period(ql.Semiannual), ql.NullCalendar(),
                                      ql.Unadjusted, ql.Unadjusted, ql.DateGeneration.Backward, eom)
                    dc = ql.ActualActual(ql.ActualActual.ISMA, sch)
                    q = ql.FixedRateBond(0, 100.0, sch, [c], dc)
                    s = qd(settle)
                    ql.Settings.instance().evaluationDate = s
                    r = ql.InterestRate(y, dc, ql.Compounded, ql.Semiannual)
                    acc = q.accruedAmount(s)
                    clean = ql.BondFunctions.cleanPrice(q, r, s)
                    theirs = {"dirty": clean + acc, "accrued": acc, "macaulay": ql.BondFunctions.duration(q, r, ql.Duration.Macaulay, s),
                              "modified": ql.BondFunctions.duration(q, r, ql.Duration.Modified, s), "convexity": ql.BondFunctions.convexity(q, r, s)}
                    iy = B.solve_yield(fl, theirs["dirty"], 2, 2)
                    rows.append({**{k: abs(ours[k] - theirs[k]) for k in theirs}, "yield_bp": abs(iy - y) * 1e4})
    f = pd.DataFrame(rows)
    tol = {"dirty": 1e-8, "accrued": 1e-8, "macaulay": 1e-8, "modified": 1e-8, "convexity": 1e-6, "yield_bp": 1e-6}
    return {"version": ql.__version__, "n": len(f), "rows": [{"measure": k, "max_error": float(f[k].max()), "tolerance": t, "pass": bool(f[k].max() < t)} for k, t in tol.items()]}


def numerical(st) -> list[dict]:
    """Internal numerical-consistency checks on today's curve and a reference portfolio."""
    from backend.econometrics.factors import daily, pca
    from backend.historical.simulate import simulate
    from backend.portfolios.book import Book, Position
    from backend.stress_testing import reverse as R
    out = []

    def add(name, err, tol, unit=""):
        out.append({"check": name, "error": float(err), "tolerance": tol, "unit": unit, "pass": bool(abs(err) <= tol)})

    i = len(st.dates) - 1
    asof = st.dates[i].date()
    b = B.Bond(100, 0.04, dt.date(asof.year + 10, 5, 15))
    fl = B.flows(b, asof)
    P = lambda y: B.price_from_yield(fl, y, 2, 2)
    ys = np.linspace(-0.01, 0.2, 400)
    add("Price falls as yield rises (largest step, must be negative)", max(np.diff([P(y) for y in ys]).max(), 0), 0)
    add("Yield recovered from price", max(abs(B.solve_yield(fl, P(y), 2, 2) - y) for y in ys[::20]) * 1e4, 1e-6, "bp")
    r, e = B.yield_risk(fl, 0.045, 2, 2), 1e-4
    add("Modified duration vs finite difference", r["modified"] - (P(.045 - e) - P(.045 + e)) / (2 * e * P(.045)), 1e-4, "years")
    add("Convexity vs finite difference", r["convexity"] - (P(.045 + e) + P(.045 - e) - 2 * P(.045)) / (e * e * P(.045)), 1e-2)
    add("DV01 vs 1bp repricing", r["dv01"] - (P(.045 - e) - P(.045 + e)) / 2, 1e-6, "per 100 face")
    H = st.curves.H
    add("Discount factors positive on every date (count of violations)", int((~(np.exp(-H[~np.isnan(H)]) > 0)).sum()), 0)
    c = st.curve(i)
    t = np.linspace(0.25, 29.5, 118)
    add("Forward / spot identity", np.abs(c.cum(t + .5) - c.cum(t) - .5 * c.fwd(t, t + .5)).max(), 1e-12)
    add("Zero rate reconstructs discount factor", np.abs((1 + c.zero(t, 2) / 2) ** (-2 * t) - c.df(t)).max(), 1e-12)
    from scipy.integrate import quad
    add("Integral of instantaneous forward vs -ln DF(10)", quad(lambda u: c.fwd_inst([u])[0, 0], 0, 10, limit=400, points=QUOTE_T[QUOTE_T < 10])[0] - c.cum([10.])[0, 0], 1e-7)
    ps = [Position(str(k), "", B.Bond(1e5, .04, dt.date(asof.year + n, 5, 15))) for k, n in enumerate((2, 5, 10, 29))]
    bk = Book(ps, st.base(i), c, asof)
    rk = bk.risk()
    add("Key-rate DV01s sum to parallel DV01 (relative)", rk["krdv01"].sum() / rk["dv01"] - 1, 1e-4)
    add("Portfolio value equals sum of independent bond values", bk.value - sum(Book([p], st.base(i), c, asof).value for p in ps), 1e-6, "$")
    rev = R.run(st, bk, 0.1 * bk.value, 20, i, 5)
    add("Reverse stress: worst gap between achieved and target loss", max(abs(s["target_error"]) for s in rev["scenarios"] if s["feasible"]), 0.01, "$")
    d, _ = daily(st, 5, i)
    _, S, lam, W = pca(d)
    add("PCA factors rebuild the covariance matrix", np.abs(W @ np.diag(lam) @ W.T - S).max(), 1e-9, "bp²")
    sim = simulate(st, 1e5, "2015-01-02", "2024-12-31", {2: .5, 10: .5}, 6, 2, .05, 0, 100)
    add("Simulation: attribution adds up to total gain", sim["residual"], 0.01, "$")
    return out


def saved(version: str | None):
    """The stored run, if it exists and (when a version is given) matches the current data."""
    f = PROCESSED / "validation.json"
    if not f.exists():
        return None
    v = json.loads(f.read_text(encoding="utf8"))
    return v if version is None or v.get("version") == version else None


def run(st) -> dict:
    return {"version": st.version, "computed_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "data_through": str(st.dates[-1].date()),
            "par": par_repricing(st), "gsw": gsw(st), "tnc": tnc(st), "quantlib": quantlib(), "numerical": numerical(st),
            "data_quality": st.meta.get("treasury_par", {}).get("quality")}


if __name__ == "__main__":  # python -m backend.validation.checks : compute and store the run
    from backend.api.service import clean
    from backend.datafeed.store import store
    result = clean(run(store()))
    (PROCESSED / "validation.json").write_text(json.dumps(result), encoding="utf8")
    bad = [c["check"] for c in result["numerical"] if not c["pass"]] + ([] if result["par"]["pass"] else ["par repricing"])
    bad += [r["measure"] for r in (result["quantlib"] or {"rows": []})["rows"] if not r["pass"]]
    raise SystemExit(f"FAILED: {bad}" if bad else print("All validation checks pass"))
