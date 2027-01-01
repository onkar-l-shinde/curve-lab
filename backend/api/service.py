"""Turns validated requests into engine calls. No financial formula lives in the web layer."""
from __future__ import annotations

import datetime as dt
from functools import lru_cache

import numpy as np

from backend.config import KEY, KEY_T, LABELS, YEARS
from backend.curves.engine import TAU, cc_to
from backend.curves.parametric import fit, forward_cc, zero_cc
from backend.datafeed.store import store
from backend.portfolios.book import BUCKETS, Book, Position, buckets
from backend.pricing import bond as B
from backend.stress_testing import reverse as R


def clean(o):
    """Recursively convert NumPy types and turn NaN/inf into null for strict JSON."""
    if isinstance(o, dict):
        return {(k if isinstance(k, str) else str(k)): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, np.ndarray):
        return clean(o.tolist())
    if isinstance(o, (bool, np.bool_)):
        return bool(o)
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, (float, np.floating)):
        return float(o) if np.isfinite(o) else None
    if isinstance(o, dt.date):
        return str(o)
    return o


def make_book(req) -> tuple[Book, int]:
    st = store()
    i = st.idx(req.asof)
    asof = st.dates[i].date()
    pos = [Position(h.label, h.description, B.Bond(h.face, h.coupon / 100, h.maturity, h.freq if h.coupon else 0, h.issue),
                    h.purchase_date, h.purchase_price, h.market_price, h.zspread / 1e4) for h in req.holdings]
    return Book(pos, st.base(i), st.curve(i), asof), i


def curve_payload(date, m: int) -> dict:
    st = store()
    i = st.idx(date)
    c, d = st.curve(i), st.dates[i]
    prior = {"day": i - 1, "week": st.idx_or_none(d - np.timedelta64(7, "D")), "month": st.idx_or_none(d - np.timedelta64(30, "D"))}
    row = st.par[LABELS].iloc[i]
    rows, last = [], 0.0
    for l in LABELS:
        if np.isnan(row[l]):
            continue
        T = YEARS[l]
        ch = {k: (row[l] - st.par[l].iloc[j]) * 100 if j is not None and j >= 0 else None for k, j in prior.items()}
        rows.append({"tenor": l, "t": T, "par": row[l], "zero": c.zero([T], m)[0, 0] * 100, "forward": cc_to(c.fwd(last, T), m).ravel()[0] * 100,
                     "from": last, "df": c.df([T])[0, 0], **{f"chg_{k}": v for k, v in ch.items()}})
        last = T
    mx = c.max_t[0]
    t = np.unique(np.r_[np.linspace(1 / 12, 2, 24), np.arange(2, mx + .01, .25)])
    t = t[t <= mx]
    par = np.interp(t, TAU[~np.isnan(c.par[0])], c.par[0][~np.isnan(c.par[0])])
    g = row.get
    return {"date": str(d.date()), "requested": str(date) if date else None, "exact": date is None or str(d.date()) == str(date), "rows": rows,
            "missing": [l for l in LABELS if np.isnan(row[l])], "max_t": mx, "min_t": rows[0]["t"], "compounding": m,
            "dense": {"t": t, "par": par * 100, "zero": c.zero(t, m)[0] * 100, "forward": cc_to(c.fwd_inst(t)[0], m) * 100, "df": c.df(t)[0]},
            "spreads": {"s2s10": (g("10Y") - g("2Y")) * 100, "s3m10": (g("10Y") - g("3M")) * 100}}


@lru_cache(maxsize=256)
def fits(version: str, i: int) -> dict:
    st = store()
    c, row = st.curve(i), st.base(i)
    t = np.unique(np.r_[np.linspace(1 / 12, 2, 24), np.arange(2, c.max_t[0] + .01, .25)])
    out = {"date": str(st.dates[i].date()), "t": t, "exact_zero": c.zero(t, 0)[0] * 100}
    for k, sv in (("ns", False), ("nss", True)):
        r = fit(row, c, sv)
        out[k] = {"zero": zero_cc(t, r["beta"], r["tau"]) * 100, "forward": forward_cc(t, r["beta"], r["tau"]) * 100, "beta": r["beta"], "tau": r["tau"],
                  "rmse_bp": r["rmse_bp"], "max_abs_bp": r["max_abs_bp"], "aicc": r["aicc"], "converged": r["converged"],
                  "residuals": [{"t": a, "bp": b} for a, b in zip(r["tenors"], r["resid_bp"])]}
    return clean(out)


def bond_payload(q) -> dict:
    b = B.Bond(q.face, q.coupon / 100, q.maturity, q.freq if q.coupon else 0, q.issue, q.daycount)
    fl = B.flows(b, q.settle)
    f, m = b.freq, q.compounding
    st = store()
    curve = None
    note = None
    try:
        i = st.idx(q.settle)
        c = st.curve(i)
        if (dt.date.fromisoformat(str(q.settle)) - st.dates[i].date()).days > 10:
            note = f"Settlement is after the latest Treasury observation; the {st.dates[i].date()} curve is used."
        if fl.t[-1] <= c.max_t[0] + 1e-9:
            curve = c
        else:
            note = f"Matures beyond the longest published tenor ({c.max_t[0]:.0f}Y); curve-based results are not available."
    except ValueError as e:
        note = str(e)
    disc = curve.df(fl.t)[0] if curve is not None else None
    if q.mode == "yield":
        if q.ytm is None:
            raise ValueError("Enter a yield to maturity")
        y = q.ytm / 100
        if m and 1 + y / m <= 0:
            raise ValueError("Yield is too negative for this compounding convention")
        dirty = B.price_from_yield(fl, y, m, f)
    elif q.mode == "price":
        if q.clean is None:
            raise ValueError("Enter a clean price per 100 of face value")
        dirty = q.clean / 100 * q.face + fl.accrued
        y = B.solve_yield(fl, dirty, m, f)
    else:
        if curve is None:
            raise ValueError(note or "No curve available for this settlement date")
        dirty = float((fl.cf * disc * np.exp(-q.zspread / 1e4 * fl.t)).sum())
        y = B.solve_yield(fl, dirty, m, f)
    clean_px = dirty - fl.accrued
    risk = B.yield_risk(fl, y, m, f)
    simple = B._simple(fl, m, f)
    lo = max(-1000, int(np.ceil((-0.9 * (m or 100) - y) * 1e4)))
    bp = np.arange(lo, 1001)
    ys = y + bp / 1e4
    grid = np.array([fl.cf @ B.yield_df(v, fl.t, m, simple) for v in ys])
    x = bp / 1e4
    D, C = risk["modified"], risk["convexity"]
    ydf = B.yield_df(y, fl.t, m, simple)
    out = {"dirty": dirty, "clean": clean_px, "accrued": fl.accrued, "ytm": y * 100, "price_pct": clean_px / q.face * 100, "current_yield": q.coupon * q.face / clean_px if clean_px > 0 else None,
           "premium": clean_px - q.face, "total_coupons": float(fl.coupon.sum()), "principal": q.face, **risk, "prev_coupon": fl.prev, "next_coupon": fl.next,
           "years": fl.t[-1], "final_period_simple": simple, "note": note, "curve_date": str(st.dates[i].date()) if curve is not None else None,
           "gain": {"cost_clean": q.purchase_price / 100 * q.face, "unrealized": clean_px - q.purchase_price / 100 * q.face} if q.purchase_price else None,
           "grid": {"bp": bp, "price": np.round(grid, 6), "duration_only": np.round(dirty * (1 - D * x), 6), "with_convexity": np.round(dirty * (1 - D * x + C * x * x / 2), 6)}}
    if curve is not None:
        book = Book([Position("bond", "", B.Bond(q.face, q.coupon / 100, q.maturity, b.freq, q.issue, q.daycount), market_price=clean_px / q.face * 100)], st.base(i), curve, q.settle)
        r = book.risk()
        out |= {"zspread": book.spread[0] * 1e4, "eff_duration": r["eff_duration"], "eff_convexity": r["convexity"], "krdv01": [{"tenor": k, "v": v} for k, v in zip(KEY, r["krdv01"])],
                "curve_value": float(fl.cf @ disc)}
    out["flows"] = [{"date": d, "t": t, "coupon": a, "principal": p, "zero": curve.zero([t], 2)[0, 0] * 100 if curve is not None else None,
                     "df_curve": disc[j] if disc is not None else None, "df": ydf[j], "pv": (a + p) * ydf[j]}
                    for j, (d, t, a, p) in enumerate(zip(fl.dates, fl.t, fl.coupon, fl.principal))]
    return out


def portfolio_payload(req) -> dict:
    st = store()
    bk, i = make_book(req)
    r, ys, V = bk.risk(), bk.yields(), bk.value
    hold = []
    cost_known = [(p, v) for p, v in zip(bk.pos, bk.by_pos) if p.purchase_price]
    for k, (p, fl) in enumerate(zip(bk.pos, bk.fl)):
        v = float(bk.by_pos[k])
        cl = v - fl.accrued
        hold.append({"id": p.id, "description": p.description, "face": p.bond.face, "coupon": p.bond.coupon * 100, "maturity": p.bond.maturity, "years": fl.t[-1],
                     "value": v, "accrued": fl.accrued, "clean_price": cl / p.bond.face * 100, "ytm": ys[k]["ytm"] * 100, "modified": ys[k]["modified"], "eff_duration": r["eff_duration_pos"][k],
                     "convexity": r["convexity_pos"][k], "dv01": r["dv01_pos"][k], "weight": v / V, "risk_share": r["dv01_pos"][k] / r["dv01"], "zspread": bk.spread[k] * 1e4,
                     "priced_from": "market price" if p.market_price else "Treasury curve" + (" + spread" if p.zspread else ""),
                     "gain": cl - p.purchase_price / 100 * p.bond.face if p.purchase_price else None, "krdv01": r["krdv01_pos"][:, k]})
    bucket_v, bucket_r = dict.fromkeys(BUCKETS, 0.0), dict.fromkeys(BUCKETS, 0.0)
    for h in hold:
        bucket_v[buckets(h["years"])] += h["value"]
        bucket_r[buckets(h["years"])] += h["dv01"]
    cal: dict = {}
    sched = []
    for p, fl in zip(bk.pos, bk.fl):
        for d, c, q in zip(fl.dates, fl.coupon, fl.principal):
            y = cal.setdefault(d.year, {"year": d.year, "coupon": 0.0, "principal": 0.0})
            y["coupon"] += c
            y["principal"] += q
            sched.append({"date": d, "id": p.id, "coupon": c, "principal": q})
    sched.sort(key=lambda s: s["date"])
    yr = [cal[y] for y in sorted(cal)]
    top = max(yr, key=lambda y: y["coupon"] + y["principal"])
    tot_cf = sum(y["coupon"] + y["principal"] for y in yr)
    nxt = sum(s["coupon"] for s in sched if (s["date"] - bk.asof).days <= 365)
    bp = np.arange(-300, 301, 25)
    pnl = bk.pnl(np.repeat(bp[:, None], len(KEY), 1))
    var = {}
    for h in (1, 20):
        H = st.hist_shocks(h, bk.tmax, end=i)
        L = -bk.pnl(H["d"])
        q = {str(a): float(np.quantile(L, a)) for a in (.95, .99)}
        cnt, e = np.histogram(-L, 50)
        var[str(h)] = {"var95": q["0.95"], "var99": q["0.99"], "es95": float(L[L >= q["0.95"]].mean()), "es99": float(L[L >= q["0.99"]].mean()), "n": len(L), "n_independent": len(L[::h]), "excluded": H["excluded"], "excluded_why": H["why"],
                       "from": str(H["start"][0].date()), "to": str(H["end"][-1].date()), "counts": cnt, "edges": e}
    prin = sum(p.bond.face for p in bk.pos)
    return {"asof": bk.asof, "value": V, "principal": prin, "accrued": sum(f.accrued for f in bk.fl), "coupon_total": sum(float(f.coupon.sum()) for f in bk.fl), "coupon_12m": nxt,
            "cost": sum(p.purchase_price / 100 * p.bond.face for p, _ in cost_known) if cost_known else None, "cost_coverage": len(cost_known) / len(bk.pos),
            "gain": sum(h["gain"] for h in hold if h["gain"] is not None) if cost_known else None, "irr": bk.irr() * 100, "wam": float(sum(h["years"] * p.bond.face for h, p in zip(hold, bk.pos)) / prin),
            "modified": sum(h["modified"] * h["weight"] for h in hold), "eff_duration": r["eff_duration"], "convexity": r["convexity"], "dv01": r["dv01"],
            "krdv01": [{"tenor": k, "v": v} for k, v in zip(KEY, r["krdv01"])], "holdings": hold, "buckets": [{"bucket": b, "value": bucket_v[b], "dv01": bucket_r[b]} for b in BUCKETS],
            "calendar": yr, "schedule": sched[:2000], "concentration": {"year": top["year"], "share": (top["coupon"] + top["principal"]) / tot_cf}, "sensitivity": {"bp": bp, "pnl": pnl}, "var": var}


def demos() -> list[dict]:
    """Demonstration portfolios: hypothetical Treasuries with coupons set near today's par yields."""
    st = store()
    c, d = st.curve(len(st.dates) - 1), st.dates[-1].date()

    def note(n, face):
        mat = dt.date(d.year + n, d.month, 15)
        cp = round(float(np.interp(n, TAU, c.par[0])) * 800) / 8
        return {"id": f"T-{mat.year}{'-' + str(mat.month) if n < 1 else ''}", "description": f"Hypothetical {n}-year Treasury {cp:g}%", "face": face, "coupon": cp, "maturity": str(mat), "freq": 2, "zspread": 0}

    P = [("short", "Short-Term Treasury Portfolio", "Low rate risk; matures within three years", [(1, 40000), (2, 35000), (3, 25000)]),
         ("intermediate", "Intermediate Treasury Portfolio", "Concentrated in 3- to 10-year notes", [(3, 25000), (5, 35000), (7, 25000), (10, 15000)]),
         ("long", "Long-Duration Treasury Portfolio", "High rate risk; 10 to 30 years", [(10, 20000), (20, 40000), (30, 40000)]),
         ("ladder", "Treasury Bond Ladder", "Equal maturities, one to ten years", [(n, 10000) for n in range(1, 11)]),
         ("diversified", "Diversified Treasury Portfolio", "Spread across the whole curve", [(1, 15000), (2, 15000), (5, 25000), (10, 20000), (20, 10000), (30, 15000)])]
    return [{"key": k, "name": n, "summary": s, "holdings": [note(a, f) for a, f in h]} for k, n, s, h in P]
