"""Convex reallocation between existing holdings, model par Treasuries and cash."""
from __future__ import annotations

import numpy as np

from backend.config import KEY
from backend.curves.engine import TAU, shocked
from backend.portfolios.book import KB, Book
from backend.stress_testing.reverse import TWIST

UNIVERSE = [0.5, 1, 2, 3, 5, 7, 10, 20, 30]
OBJECTIVES = {"min_dv01": "Lowest total interest-rate risk", "match_duration": "Reach a target duration with least trading",
              "flatten_krd": "Spread risk evenly across the curve", "min_stress": "Smallest loss in the chosen scenario",
              "min_variance": "Lowest modelled daily volatility", "cash_match": "Fund a schedule of payments at least cost"}


def par_unit(curve, base, M, shocks):
    """Values under shocks, per $1 invested in a new par Treasury with maturity M."""
    y = float(np.interp(M, TAU, curve.par[0]))
    t = np.arange(1, int(round(2 * M)) + 1) / 2
    cf = np.full(len(t), y / 2)
    cf[-1] += 1
    return y, t, cf, shocked(base, shocks).df(t) @ cf - 1


def optimise(st, book: Book, objective: str, target_duration=None, max_dv01=None, min_income=None, max_maturity=30.0, cash=0.0,
             max_stress_loss=None, stress_bp=200.0, stress_slope=0.0, S=None, liabilities=None) -> dict:
    import cvxpy as cp  # imported on first use: large

    curve, base = book.curve, book.base
    n = len(KEY)
    scen = stress_bp + stress_slope * TWIST
    # The same bumps as Book.risk, so DV01 here equals DV01 in the Portfolio Lab.
    pack = np.vstack([np.ones(n), -np.ones(n), KB * np.eye(n), -KB * np.eye(n), scen])
    dv = lambda v: (v[1] - v[0]) / 2
    kr_of = lambda v: (v[2 + n:2 + 2 * n] - v[2:2 + n]) / (2 * KB)
    names, kinds, inc, dur, dur_kr, stress, mats, flows = [], [], [], [], [], [], [], []
    hp = book.pnl_pos(pack) / book.by_pos
    for i, p in enumerate(book.pos):
        names.append(p.description or p.id); kinds.append("held"); mats.append(float(book.fl[i].t[-1]))
        inc.append(p.bond.face * p.bond.coupon / book.by_pos[i]); dur.append(dv(hp[:, i])); dur_kr.append(kr_of(hp[:, i])); stress.append(hp[-1, i])
        flows.append((book.fl[i].t, book.fl[i].cf / book.by_pos[i]))
    for M in UNIVERSE:
        if M <= curve.max_t[0]:
            y, t, cf, v = par_unit(curve, base, M, pack)
            names.append(f"New {M:g}-year Treasury at par"); kinds.append("new"); mats.append(M); inc.append(y if M > 0.5 else y)
            dur.append(dv(v)); dur_kr.append(kr_of(v)); stress.append(v[-1]); flows.append((t, cf))
    names.append("Cash"); kinds.append("cash"); mats.append(0.0); inc.append(0.0); dur.append(0.0); dur_kr.append(np.zeros(n)); stress.append(0.0); flows.append((np.zeros(0), np.zeros(0)))
    inc, dur, K, stress, mats = np.array(inc), np.array(dur), np.array(dur_kr), np.array(stress), np.array(mats)
    N, m = len(names), len(book.pos)
    w0 = np.r_[book.by_pos, np.zeros(N - m - 1), cash]
    total = float(w0.sum())
    # Variables are fractions of total wealth, which keeps the problem well scaled.
    x = cp.Variable(N, nonneg=True)
    x0 = w0 / total
    kr = K.T @ x  # DV01 by tenor per $1 of wealth
    D = 1e4 * (dur @ x)  # effective duration
    cons, tags = [], []

    def add(c, tag):
        cons.append(c); tags.append(tag)

    if objective != "cash_match":
        add(cp.sum(x) == 1, "all wealth is allocated")
    else:
        add(cp.sum(x) <= 1, "cost cannot exceed available wealth")
    add(x[:m] <= x0[:m], "existing bonds can only be kept or sold")
    ban = [i for i in range(N) if mats[i] > max_maturity + 1e-9]
    if ban:
        add(x[ban] == 0, f"maximum maturity of {max_maturity:g} years")
    if max_dv01 is not None:
        add(D * total / 1e4 <= max_dv01, f"DV01 of at most ${max_dv01:,.2f}")
    if min_income is not None:
        add(inc @ x * total >= min_income, f"annual income of at least ${min_income:,.0f}")
    if max_stress_loss is not None:
        add(-(stress @ x) * total <= max_stress_loss, f"scenario loss of at most ${max_stress_loss:,.0f}")
    if target_duration is not None and objective != "cash_match":
        add(D == target_duration, f"duration of exactly {target_duration:g}")
    trade = cp.norm1(x - x0)
    if objective == "min_dv01":
        obj = D + 1e-3 * trade
    elif objective == "match_duration":
        if target_duration is None:
            raise ValueError("Enter a target duration for this objective")
        obj = trade
    elif objective == "flatten_krd":
        obj = 1e2 * cp.sum_squares(1e4 * (kr - cp.sum(kr) / n)) + 1e-3 * trade
        if target_duration is None:
            add(D >= 0.8 * 1e4 * float(dur @ x0), "at least 80% of current duration is kept")
    elif objective == "min_stress":
        obj = -(stress @ x) * 100 + 1e-3 * trade
    elif objective == "min_variance":
        L = np.linalg.cholesky(S)
        obj = 1e4 * cp.norm(L.T @ kr) + 1e-3 * trade
    elif objective == "cash_match":
        if not liabilities:
            raise ValueError("Enter at least one future payment to fund")
        years = sorted({float(a) for a, _ in liabilities})
        need = np.array([sum(v for a, v in liabilities if a == y) for y in years])
        F = np.array([[cf[(t > lo + 1e-9) & (t <= hi + 1e-9)].sum() for t, cf in flows] for lo, hi in zip([0, *years[:-1]], years)])
        carry = cp.Variable(len(years), nonneg=True)  # surplus carried forward at 0%
        for k in range(len(years)):
            prev = carry[k - 1] if k else x[-1]
            add(prev + F[k] @ x - need[k] / total == carry[k], f"payment of ${need[k]:,.0f} in year {years[k]:g}")
        obj = cp.sum(x) + 5e-3 * trade  # break near-ties in favour of bonds already held
    else:
        raise ValueError("Unknown objective")
    prob = cp.Problem(cp.Minimize(obj), cons)
    prob.solve(solver=cp.CLARABEL)
    if prob.status not in ("optimal", "optimal_inaccurate"):
        return {"feasible": False, "status": prob.status, "conflicts": conflicts(cons, tags)}
    w = np.maximum(x.value, 0) * total
    w[w < 1e-6 * total] = 0

    def stats(v):
        d = float(dur @ v)
        s = v.sum()
        return {"value": float(s), "dv01": d, "duration": d / s * 1e4 if s else 0, "income": float(inc @ v), "stress_loss": float(-(stress @ v)),
                "krdv01": (K.T @ v).tolist(), "avg_maturity": float(mats @ v / s) if s else 0}

    binding = [t for c, t in zip(cons, tags) if c.dual_value is not None and np.abs(np.atleast_1d(c.dual_value)).max() > 1e-6
               and t not in ("all wealth is allocated", "existing bonds can only be kept or sold")]
    return {"feasible": True, "status": prob.status, "objective": OBJECTIVES[objective], "tenors": KEY, "scenario_bp": scen.tolist(),
            "before": stats(w0), "after": stats(w), "binding": binding, "turnover": float(np.abs(w - w0)[:-1].sum()), "cost": float(w.sum()) if objective == "cash_match" else None,
            "rows": [{"name": names[i], "kind": kinds[i], "maturity": float(mats[i]), "before": float(w0[i]), "after": float(w[i]), "trade": float(w[i] - w0[i])}
                     for i in range(N) if w0[i] > 0 or w[i] > 0]}


def conflicts(cons, tags) -> list[str]:
    """Constraints whose individual removal makes the problem solvable; if none, all of them jointly."""
    import cvxpy as cp

    out = []
    for i in range(1, len(cons)):
        p = cp.Problem(cp.Minimize(0), cons[:i] + cons[i + 1:])
        p.solve(solver=cp.CLARABEL)
        if p.status in ("optimal", "optimal_inaccurate"):
            out.append(tags[i])
    return out or tags[2:]
