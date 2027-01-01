"""Convex reallocation between existing holdings, model par Treasuries and cash."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from backend.config import KEY
from backend.curves.engine import TAU, shocked
from backend.portfolios.book import KB, Book
from backend.stress_testing.reverse import TWIST

UNIVERSE = [0.5, 1, 2, 3, 5, 7, 10, 20, 30]
OBJECTIVES = {"min_dv01": "Lowest total interest-rate risk", "min_dv01_income": "Minimize interest-rate risk while maintaining current income", "match_duration": "Reach a target duration with least trading",
              "flatten_krd": "Spread risk evenly across the curve", "min_stress": "Smallest loss in the chosen scenario",
              "min_variance": "Lowest modelled daily volatility", "cash_match": "Fund a schedule of payments at least cost"}
# What each goal tries to lower, as a name in the before and after figures. Funding payments has a cost instead.
METRIC = {"min_dv01": "dv01", "min_dv01_income": "dv01", "match_duration": "gap", "flatten_krd": "uneven", "min_stress": "stress_loss", "min_variance": "vol"}
ALL_CASH = 0.99  # share of wealth in cash from which an answer is called all cash


def par_unit(curve, base, M, shocks):
    """Values under shocks, per $1 invested in a new par Treasury with maturity M."""
    y = float(np.interp(M, TAU, curve.par[0]))
    t = np.arange(1, int(round(2 * M)) + 1) / 2
    cf = np.full(len(t), y / 2)
    cf[-1] += 1
    return y, t, cf, shocked(base, shocks).df(t) @ cf - 1


@dataclass
class Limit:
    """One constraint. `q` is the limited quantity, so an impossible limit can be answered with the nearest possible number."""
    key: str
    text: str
    con: object
    value: float | None = None
    goal: bool = False  # part of the goal itself, so it cannot be taken away without changing the goal
    q: object = None  # expression to minimise when this limit is dropped
    back: object = None  # turns the minimum of `q` into the units of `value`


def optimise(st, book: Book, objective: str, target_duration=None, max_dv01=None, min_income=None, max_maturity=30.0, cash=0.0,
             max_stress_loss=None, stress_bp=200.0, stress_slope=0.0, S=None, liabilities=None) -> dict:
    import cvxpy as cp  # imported on first use: large

    if objective not in OBJECTIVES:
        raise ValueError("Unknown objective")
    if objective == "match_duration" and target_duration is None:
        raise ValueError("Enter a target duration for this objective")
    if objective == "cash_match" and not liabilities:
        raise ValueError("Enter at least one future payment to fund")
    curve, base = book.curve, book.base
    n = len(KEY)
    scen = stress_bp + stress_slope * TWIST
    # The same bumps as Book.risk, so DV01 here equals DV01 in the Portfolio Lab.
    pack = np.vstack([np.ones(n), -np.ones(n), KB * np.eye(n), -KB * np.eye(n), scen])
    dv = lambda v: (v[1] - v[0]) / 2
    kr_of = lambda v: (v[2 + n:2 + 2 * n] - v[2:2 + n]) / (2 * KB)
    names, kinds, inc, dur, dur_kr, stress, mats, flows, yld = [], [], [], [], [], [], [], [], []
    hp = book.pnl_pos(pack) / book.by_pos
    for i, (p, y) in enumerate(zip(book.pos, book.yields())):
        names.append(p.description or p.id); kinds.append("held"); mats.append(float(book.fl[i].t[-1])); yld.append(y["ytm"])
        inc.append(p.bond.face * p.bond.coupon / book.by_pos[i]); dur.append(dv(hp[:, i])); dur_kr.append(kr_of(hp[:, i])); stress.append(hp[-1, i])
        flows.append((book.fl[i].t, book.fl[i].cf / book.by_pos[i]))
    for M in UNIVERSE:
        if M <= curve.max_t[0]:
            y, t, cf, v = par_unit(curve, base, M, pack)
            names.append(f"New {M:g}-year Treasury at par"); kinds.append("new"); mats.append(M); inc.append(y); yld.append(y)
            dur.append(dv(v)); dur_kr.append(kr_of(v)); stress.append(v[-1]); flows.append((t, cf))
    names.append("Cash"); kinds.append("cash"); mats.append(0.0); inc.append(0.0); yld.append(0.0); dur.append(0.0); dur_kr.append(np.zeros(n)); stress.append(0.0); flows.append((np.zeros(0), np.zeros(0)))
    inc, dur, K, stress, mats, yld = np.array(inc), np.array(dur), np.array(dur_kr), np.array(stress), np.array(mats), np.array(yld)
    N, m = len(names), len(book.pos)
    w0 = np.r_[book.by_pos, np.zeros(N - m - 1), cash]
    total = float(w0.sum())
    income0 = float(inc @ w0)
    # Variables are fractions of total wealth, which keeps the problem well scaled.
    x = cp.Variable(N, nonneg=True)
    x0 = w0 / total
    kr = K.T @ x  # DV01 by tenor per $1 of wealth
    D = 1e4 * (dur @ x)  # effective duration
    trade = cp.norm1(x - x0)
    funding = objective == "cash_match"
    # Always on, and not for the visitor to remove: nothing is sold short, added to, or paid for with money that is not there.
    always = [x[:m] <= x0[:m]] + ([] if funding else [cp.sum(x) == 1])
    L: list[Limit] = []
    if funding:
        L.append(Limit("budget", f"total cost within the ${total:,.0f} you have", cp.sum(x) <= 1, total, True, cp.sum(x), lambda v: v * total))
    ban = [i for i in range(N) if mats[i] > max_maturity + 1e-9]
    if ban:
        L.append(Limit("max_maturity", f"maximum maturity of {max_maturity:g} years", x[ban] == 0, max_maturity))
    if objective == "min_dv01_income" and income0 > 0:
        L.append(Limit("keep_income", f"annual income kept at ${income0:,.2f} or more", 1e2 * (inc @ x) >= 1e2 * income0 / total, income0, True, -(inc @ x), lambda v: -v * total))
    if max_dv01 is not None:
        L.append(Limit("max_dv01", f"DV01 of at most ${max_dv01:,.2f}", D <= max_dv01 / total * 1e4, max_dv01, q=D, back=lambda v: v * total / 1e4))
    if min_income is not None:
        L.append(Limit("min_income", f"annual income of at least ${min_income:,.0f}", 1e2 * (inc @ x) >= 1e2 * min_income / total, min_income, q=-(inc @ x), back=lambda v: -v * total))
    if max_stress_loss is not None:
        L.append(Limit("max_stress_loss", f"scenario loss of at most ${max_stress_loss:,.0f}", -10 * (stress @ x) <= 10 * max_stress_loss / total, max_stress_loss, q=-(stress @ x), back=lambda v: v * total))
    if target_duration is not None and not funding:
        L.append(Limit("target_duration", f"duration of exactly {target_duration:g}", D == target_duration, target_duration, objective == "match_duration", cp.abs(D - target_duration)))
    if objective == "flatten_krd" and target_duration is None:
        L.append(Limit("keep_duration", "at least 80% of current duration is kept", D >= 0.8 * 1e4 * float(dur @ x0), goal=True))
    carry = None
    if objective in ("min_dv01", "min_dv01_income"):
        obj = D + 1e-3 * trade
    elif objective == "match_duration":
        obj = trade
    elif objective == "flatten_krd":
        obj = 1e2 * cp.sum_squares(1e4 * (kr - cp.sum(kr) / n)) + 1e-3 * trade
    elif objective == "min_stress":
        obj = -(stress @ x) * 100 + 1e-3 * trade
    elif objective == "min_variance":
        obj = 1e4 * cp.norm(np.linalg.cholesky(S).T @ kr) + 1e-3 * trade
    else:
        years = sorted({float(a) for a, _ in liabilities})
        need = np.array([sum(v for a, v in liabilities if a == y) for y in years])
        F = np.array([[cf[(t > lo + 1e-9) & (t <= hi + 1e-9)].sum() for t, cf in flows] for lo, hi in zip([0, *years[:-1]], years)])
        carry = cp.Variable(len(years), nonneg=True)  # surplus carried forward at 0%
        for k in range(len(years)):
            prev = carry[k - 1] if k else x[-1]
            L.append(Limit("payment", f"payment of ${need[k]:,.0f} in year {years[k]:g}", prev + F[k] @ x - need[k] / total == carry[k], need[k], True))
        obj = cp.sum(x) + 5e-3 * trade  # break near-ties in favour of bonds already held

    def solve(limits, goal=obj) -> str:
        """Solves and returns "ok" or "impossible". Anything else is a failure of the solver, which must not be reported as a conflict."""
        prob = cp.Problem(cp.Minimize(goal), always + [l.con for l in limits])
        try:
            prob.solve(solver=cp.CLARABEL)
        except cp.SolverError:
            pass
        if prob.status in ("optimal", "optimal_inaccurate"):
            return "ok"
        if prob.status in ("infeasible", "infeasible_inaccurate"):
            return "impossible"
        raise ValueError("The optimizer did not reach a reliable answer for these settings. Nothing was changed; try slightly different numbers.")

    def also(limits, goal=obj) -> bool:
        """A side question about the answer. If the solver fails here the answer still stands, and only this detail is left out."""
        try:
            return solve(limits, goal) == "ok"
        except ValueError:
            return False

    def exact(limits) -> np.ndarray:
        """Dollars in each instrument. The solver leaves dust of up to about a hundred-thousandth of the total in every row, which adds up over hundreds of bonds:
        positions at a limit are put exactly there, and the rest shift as little as possible so that value and every limit in force hold to the cent."""
        raw, top = np.maximum(x.value, 0), np.r_[x0[:m], np.full(N - m, np.inf)]
        near = np.minimum(1e-5, top / 2)
        v = np.where(raw < near, 0, np.where(raw > top - near, top, raw))
        if funding:
            return v * total
        rows = {"max_dv01": 1e4 * dur, "target_duration": 1e4 * dur, "keep_duration": 1e4 * dur, "min_income": 1e2 * inc, "keep_income": 1e2 * inc, "max_stress_loss": -10 * stress}
        goals = {"max_dv01": lambda l: l.value / total * 1e4, "target_duration": lambda l: l.value, "keep_duration": lambda l: 0.8 * 1e4 * float(dur @ x0), "min_income": lambda l: 1e2 * l.value / total,
                 "keep_income": lambda l: 1e2 * l.value / total, "max_stress_loss": lambda l: 10 * l.value / total}
        known = [(rows[l.key], goals[l.key](l), l.key == "target_duration") for l in limits if l.key in rows]
        tight = [k for k in known if k[2] or abs(k[0] @ raw - k[1]) < 1e-4]
        part = (v > 0) & (v < top)
        for use in (tight, [k for k in known if k[2]], []):  # two limits can be almost, but not exactly, reached together
            A, b = np.array([np.ones(N), *(k[0] for k in use)]), np.array([1.0, *(k[1] for k in use)])
            for free in (part, part | (np.arange(N) == N - 1)):  # with too few positions in between, cash may take the difference
                if free.any():
                    u = v.copy()
                    u[free] += np.linalg.lstsq(A[:, free], b - A @ v, rcond=None)[0]
                    if (u >= 0).all() and (u <= top).all() and np.abs(A @ u - b).max() < 1e-10:
                        return np.where(u < 1e-12, 0, u) * total  # the last bit of a sum is not a position
        return v * total

    chol = None if S is None else np.linalg.cholesky(S)

    def stats(v):
        d, s, i = float(dur @ v), v.sum(), float(inc @ v)
        k = K.T @ v
        D_ = d / s * 1e4 if s else 0.0
        return {"value": float(s), "dv01": d, "duration": D_, "income": i, "stress_loss": float(-(stress @ v)), "krdv01": k.tolist(), "avg_maturity": float(mats @ v / s) if s else 0.0,
                "cash": float(v[-1]), "yield": float(yld @ v / s) * 100 if s else 0.0, "income_years": float((mats * inc) @ v / i) if i > 1e-9 * s else None,
                "vol": None if chol is None else float(np.linalg.norm(chol.T @ k)), "uneven": float(np.std(k)), "gap": None if target_duration is None else abs(D_ - target_duration)}

    show = lambda l, **k: {"key": l.key, "text": l.text, "value": None if l.value is None else float(l.value), "goal": l.goal, **k}
    out = {"objective": OBJECTIVES[objective], "metric": METRIC.get(objective), "tenors": KEY, "scenario_bp": scen.tolist(), "before": stats(w0), "ignored": ["target_duration"] if funding and target_duration is not None else []}
    if solve(L) != "ok":
        found = []
        for l in L:
            rest = [o for o in L if o is not l]
            if also(rest, 0 if l.q is None else l.q):
                found.append((l, None if l.q is None else float(l.back(l.q.value) if l.back else D.value)))
        clash = {id(l): near for l, near in found} or {id(l): None for l in L}
        return out | {"feasible": False, "limits": [show(l, conflict=id(l) in clash, possible=clash.get(id(l))) for l in L], "conflicts": [l.text for l in L if id(l) in clash], "joint": not found}
    w = exact(L)
    after = stats(w)
    shaped = [l.con.dual_value is not None and np.abs(np.atleast_1d(l.con.dual_value)).max() > 1e-6 for l in L]
    limits = []
    for l, on in zip(L, shaped):  # what the answer would be without each limit that shaped it
        without = None
        if on and not l.goal:
            rest = [o for o in L if o is not l]
            without = stats(exact(rest)) if also(rest) else None
        limits.append(show(l, shaped=bool(on), without=without))
    all_cash = not funding and w[-1] >= ALL_CASH * total and w0[-1] < ALL_CASH * total
    other = None
    if all_cash and income0 > 0:  # the same goal without giving up today's income
        keep = [*L, Limit("keep_income", "", 1e2 * (inc @ x) >= 1e2 * income0 / total, income0)]
        other = stats(exact(keep)) if also(keep) else None

    def group(d):
        """What is bought or sold, on average per dollar. Cash is part of it: leaving bonds for cash is a choice too."""
        s = float(d.sum())
        return None if s < 1e-9 * total else {"value": s, "duration": float(dur @ d / s * 1e4), "income": float(inc @ d / s), "stress_loss": float(-(stress @ d) / s), "cash": float(d[-1] / s)}

    move = w - w0
    return out | {"feasible": True, "after": after, "limits": limits, "binding": [l.text for l, on in zip(L, shaped) if on], "turnover": float(np.abs(move)[:-1].sum()), "cost": float(w.sum()) if funding else None,
                  "all_cash": bool(all_cash), "keeping_income": other, "sold": group(np.maximum(-move, 0)), "bought": group(np.maximum(move, 0)),
                  "rows": [{"name": names[i], "kind": kinds[i], "maturity": float(mats[i]), "before": float(w0[i]), "after": float(w[i]), "trade": float(w[i] - w0[i])}
                           for i in range(N) if w0[i] > 0 or w[i] > 0]}
