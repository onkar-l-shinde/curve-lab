"""Historical shock replay, investment simulation and early-withdrawal analysis."""
from __future__ import annotations

import datetime as dt

import numpy as np
import pandas as pd
from scipy.optimize import brentq

from backend.config import KEY, LABELS, YEARS
from backend.curves.engine import TAU, shocked
from backend.pricing.bond import add_months

# Windows run between local yield extremes or conventionally dated stress periods; see METHODOLOGY.md.
EVENTS = [
    ("1994", "1994 bond market sell-off", "1994-02-03", "1994-11-07"),
    ("2000", "2000-2002 equity downturn", "2000-03-24", "2002-10-09"),
    ("2008", "2008 global financial crisis", "2008-09-12", "2008-12-31"),
    ("2013", "2013 taper tantrum", "2013-05-21", "2013-09-05"),
    ("2020", "2020 COVID-19 disruption", "2020-02-19", "2020-03-23"),
    ("2022", "2022 Fed tightening cycle", "2022-03-16", "2022-10-24"),
    ("2023", "2023 regional banking stress", "2023-03-08", "2023-03-24"),
]


def replay(st, book, start: str, end: str) -> dict:
    """Apply the realised cumulative curve change since `start` to today's portfolio, day by day."""
    a, b = st.idx(start), st.idx(end)
    if b <= a:
        raise ValueError("The end date must be after the start date")
    K = st.key[a:b + 1]
    d = (K - K[0]) * 100
    i20, i30 = KEY.index("20Y"), KEY.index("30Y")
    notes = []
    if np.isnan(d[:, i20]).any():
        d[:, i20] = np.where(np.isnan(d[:, i20]), (d[:, i20 - 1] + d[:, i30]) / 2, d[:, i20])
        notes.append("The 20-year yield was not published on some of these dates; its change is interpolated between the 10- and 30-year changes.")
    if np.isnan(d[:, i30]).any():
        if book.tmax > 20:
            raise ValueError("The 30-year yield was not published for part of this period (Feb 2002 - Feb 2006), and this portfolio "
                             "holds cash flows beyond 20 years. Curve Lab does not invent the missing yields; choose another period.")
        d[:, i30] = np.where(np.isnan(d[:, i30]), d[:, i20], d[:, i30])
    keep = ~np.isnan(d).any(1)
    d, dates = d[keep], st.dates[a:b + 1][keep]
    pnl = book.pnl(d)
    step = max(1, len(d) // 400)
    ix = np.unique(np.r_[np.arange(0, len(d), step), len(d) - 1, pnl.argmin()])
    pos = book.pnl_pos(d[-1])[0]
    return {"start": str(dates[0].date()), "end": str(dates[-1].date()), "dates": [str(x.date()) for x in dates[ix]],
            "pnl": pnl[ix].tolist(), "shocks": np.round(d[ix], 2).tolist(), "tenors": KEY, "final_pnl": float(pnl[-1]),
            "final_pct": float(pnl[-1] / book.value), "worst_pnl": float(pnl.min()), "worst_date": str(dates[pnl.argmin()].date()),
            "value": book.value, "notes": notes, "by_tenor": [{"tenor": k, "pnl": float(x)} for k, x in zip(KEY, book.tenor_attribution(d[-1]))],
            "by_security": [{"id": p.id, "description": p.description, "pnl": float(x)} for p, x in zip(book.pos, pos)]}


# --------------------------------------------------------------------------- strategy simulation
STRATEGIES = {
    "bills": ("Rolling 3-month Treasury bills", {0.25: 1}), "2y": ("2-year Treasury", {2: 1}), "5y": ("5-year Treasury", {5: 1}),
    "10y": ("10-year Treasury", {10: 1}), "30y": ("30-year Treasury", {30: 1}),
    "ladder": ("1-10 year ladder", {i: .1 for i in range(1, 11)}), "barbell": ("Barbell (2Y / 30Y)", {2: .5, 30: .5}),
    "bullet": ("Bullet (7Y)", {7: 1}),
}


def df_rows(st, rows, t):
    """DF for a (days, flows) matrix of times, each row on its own historical curve."""
    H, dH = st.curves.H, st.curves.dH
    i = np.clip(np.searchsorted(TAU, t, "left") - 1, 0, len(TAU) - 2)
    h = TAU[i + 1] - TAU[i]
    u = (t - TAU[i]) / h
    r = rows[:, None]
    u2, u3 = u * u, u * u * u
    return np.exp(-(H[r, i] * (2 * u3 - 3 * u2 + 1) + dH[r, i] * h * (u3 - 2 * u2 + u) + H[r, i + 1] * (3 * u2 - 2 * u3) + dH[r, i + 1] * h * (u3 - u2)))


class Lot:
    """A hypothetical Treasury issued at par on the day it is bought (3-month bills are bought at a discount)."""

    def __init__(self, st, i: int, M: float, amount: float):
        d = st.dates[i].date()
        c = float(np.interp(M, TAU, st.curves.par[i])) if M >= 0.5 else float(st.curves.par[i][np.argmin(abs(TAU - M))])
        if np.isnan(c):
            raise ValueError(f"The {M:g}-year Treasury yield was not published on {d}. Choose dates or a strategy the data supports.")
        self.M = M
        if M <= 0.5:
            self.dates, self.c, price = [d, add_months(d, round(M * 12), False)], 0.0, 1 / (1 + c * M)
        else:
            self.dates, self.c, price = [add_months(d, 6 * k, False) for k in range(int(round(2 * M)) + 1)], c, 1.0
        self.face = amount / price
        self.yld = c
        self.ord = np.array([x.toordinal() for x in self.dates])
        self.per = M if M <= 0.5 else 0.5

    def path(self, st, days, ords):
        """Dirty value and accrued (per 1 face) on each day, on today's and on the prior day's curve."""
        k = np.clip(np.searchsorted(self.ord, ords, "right"), 1, len(self.ord) - 1)  # next payment index
        w = (self.ord[k] - ords) / (self.ord[k] - self.ord[k - 1])
        j = np.arange(1, len(self.ord))
        t = (w[:, None] + (j[None, :] - k[:, None])) * self.per
        live = (self.ord[1:][None, :] > ords[:, None])
        cf = np.full(len(j), self.c / 2 if self.per == 0.5 and self.M > 0.5 else 0.0)
        cf[-1] += 1
        t0 = np.where(live, t, 0.25)
        cfm = np.where(live, cf, 0.0)
        now = np.where(live, df_rows(st, days, t0), 0.0)
        prev = np.where(live, df_rows(st, np.maximum(days - 1, 0), t0), 0.0)
        acc = np.where(ords < self.ord[-1], self.c / 2 * (1 - w), 0.0)
        # cash paid in (previous day, day]
        lag = np.r_[ords[0], ords[:-1]]
        paid = ((self.ord[1:][None, :] > lag[:, None]) & (self.ord[1:][None, :] <= ords[:, None]))
        return (cfm * now).sum(1), (cfm * prev).sum(1), acc, paid @ cf, paid[:, -1].astype(float)


def simulate(st, amount: float, start: str, end: str, weights: dict[float, float], rebalance: int = 6, cost_bp: float = 0,
             cash_w: float = 0, contribution: float = 0, withdrawal: float = 0, reinvest: bool = True) -> dict:
    """Daily mark-to-model simulation. Decisions on day i use only the curve published for day i.

    rebalance = months between resets to target; 0 = hold every bond to maturity and buy new ones
    with the proceeds.  Idle cash earns the previous day's 3-month yield if `reinvest`, else nothing.
    """
    a, b = int(st.dates.searchsorted(pd.Timestamp(start))), st.idx(end)
    if b - a < 40:
        raise ValueError("Choose a period with at least 40 trading days")
    tot = sum(weights.values())
    if tot <= 0 or min(weights.values()) < 0:
        raise ValueError("Strategy weights must be non-negative and sum to more than zero")
    weights = {float(k): v / tot for k, v in weights.items() if v > 0}
    if rebalance:  # never leave a matured bond sitting in cash until a later reset
        rebalance = min(rebalance, max(1, round(min(weights) * 12)))
    ords_all = np.array([d.toordinal() for d in st.dates])
    ms = pd.Series(st.dates[a:b + 1]).dt.to_period("M")
    firsts = [a] + [a + i for i in range(1, len(ms)) if ms[i] != ms[i - 1] and i > 5] + [b]
    bill = st.key[:, 0] / 100
    lots: list[Lot] = []
    cash = amount
    comp = dict.fromkeys(("coupon", "rolldown", "rates", "cash_interest", "costs"), 0.0)
    received = dict(coupons=0.0, principal=0.0)
    dates, wealth, rets, flows_net = [a], [], [1.0], [0.0]
    short_of_cash = None

    def buy(i, amt_by_m):
        nonlocal cash
        for M, amt in amt_by_m.items():
            if amt > 0.005:
                fee = amt * cost_bp / 1e4
                comp["costs"] -= fee
                cash -= amt
                lots.append(Lot(st, i, M, amt - fee))

    buy(a, {M: w * (1 - cash_w) * cash for M, w in weights.items()})
    val = lambda i: [float(x.path(st, np.array([i]), ords_all[[i]])[0][0]) * x.face for x in lots]
    wealth.append(sum(val(a)) + cash)
    for s, (i0, i1) in enumerate(zip(firsts[:-1], firsts[1:])):
        days = np.arange(i0, i1 + 1)
        o = ords_all[days]
        dt_ = np.diff(o) / 365
        V = np.zeros(len(days))
        paid = np.zeros(len(days))
        matured = False
        for x in lots:
            v, vp, acc, pay, prin = x.path(st, days, o)
            if np.isnan(v).any():
                raise ValueError(f"The curve needed to value a {x.M:g}-year holding was not published between "
                                 f"{st.dates[i0].date()} and {st.dates[i1].date()} (30-year yields are missing Feb 2002 - Feb 2006).")
            V += v * x.face
            paid += pay * x.face
            earned = np.diff(acc) + pay[1:] - prin[1:]
            comp["coupon"] += earned.sum() * x.face
            comp["rates"] += (v - vp)[1:].sum() * x.face
            comp["rolldown"] += (vp[1:] - v[:-1] + pay[1:] - earned).sum() * x.face
            received["principal"] += prin[1:].sum() * x.face
            received["coupons"] += (pay - prin)[1:].sum() * x.face
            matured |= bool(prin[1:].any())
        W = [V[0] + cash]
        for k in range(1, len(days)):
            it = cash * bill[days[k] - 1] * dt_[k - 1] if reinvest and not np.isnan(bill[days[k] - 1]) else 0.0
            comp["cash_interest"] += it
            cash += it + paid[k]
            W.append(V[k] + cash)
        W = np.array(W)
        r = W[1:] / W[:-1]
        dates += days[1:].tolist()
        wealth += W[1:].tolist()
        rets += r.tolist()
        flows_net += [0.0] * len(r)
        lots = [x for x in lots if x.ord[-1] > o[-1]]
        if i1 == b:
            break
        net = contribution - withdrawal
        if net:
            net = max(net, -W[-1])
            cash += net
            flows_net[-1] = net
            if W[-1] + net <= 1e-6:
                short_of_cash = str(st.dates[i1].date())
                wealth[-1] = 0.0
                break
        mv = val(i1)
        W1 = sum(mv) + cash
        do = (s + 1) % rebalance == 0 if rebalance else (matured or (s + 1) % 12 == 0)
        if rebalance and do:
            fee = sum(mv) * cost_bp / 1e4
            comp["costs"] -= fee
            cash += sum(mv) - fee
            lots = []
            buy(i1, {M: w * (1 - cash_w) * cash for M, w in weights.items()})
        elif cash < cash_w * W1 - 1e-9 and sum(mv) > 0 and cash < 0:
            need = min(-cash / (1 - cost_bp / 1e4), sum(mv))
            for x in lots:
                x.face *= 1 - need / sum(mv)
            comp["costs"] -= need * cost_bp / 1e4
            cash += need * (1 - cost_bp / 1e4)
        elif do and cash > cash_w * W1:
            spare = cash - cash_w * W1
            longest = max(weights)
            buy(i1, {longest: spare} if len(weights) > 5 else {M: w * spare for M, w in weights.items()})
        if net or cost_bp:
            # Trading costs are charged to the day's return; external flows are not.
            after = sum(val(i1)) + cash
            rets[-1] *= (after - net) / W[-1]
            wealth[-1] = after
    dates = dates[: len(wealth)]
    ix = st.dates[dates]
    w = np.array(wealth)
    r = np.array(rets[: len(w)])
    twr = np.cumprod(r)
    yrs = (ix[-1] - ix[0]).days / 365.25
    dd = twr / np.maximum.accumulate(twr) - 1
    j = int(dd.argmin())
    pk = int(twr[: j + 1].argmax())
    rec = np.flatnonzero(twr[j:] >= twr[pk])
    s = pd.Series(twr, ix)
    mo = s.resample("ME").last()
    mret = (mo / mo.shift(1).fillna(1.0) - 1)
    mret.index = mret.index.strftime("%Y-%m")
    ext = float(sum(flows_net[: len(w)]))
    gain = float(w[-1] - amount - ext)
    step = max(1, len(w) // 1200)
    q = np.unique(np.r_[np.arange(0, len(w), step), len(w) - 1])
    return {"start": str(ix[0].date()), "end": str(ix[-1].date()), "initial": amount, "ending": float(w[-1]), "external_flows": ext,
            "total_return": float(twr[-1] - 1), "annualized_return": float(twr[-1] ** (1 / yrs) - 1) if yrs >= 1 and twr[-1] > 0 else None,
            "annualized_vol": float(np.log(r[1:]).std(ddof=1) * np.sqrt(252)) if (r > 0).all() else None, "max_drawdown": float(dd.min()),
            "drawdown_from": str(ix[pk].date()), "drawdown_to": str(ix[j].date()),
            "recovery_date": str(ix[j + rec[0]].date()) if len(rec) and dd.min() < 0 else None,
            "best_month": [mret.idxmax(), float(mret.max())], "worst_month": [mret.idxmin(), float(mret.min())],
            "coupons_received": received["coupons"], "principal_received": received["principal"], "attribution": comp,
            "gain": gain, "residual": float(gain - sum(comp.values())), "depleted": short_of_cash,
            "series": {"dates": [str(x.date()) for x in ix[q]], "wealth": np.round(w[q], 2).tolist(), "twr": np.round(twr[q], 6).tolist(),
                       "drawdown": np.round(dd[q], 6).tolist()},
            "monthly": {"month": mret.index.tolist(), "ret": np.round(mret.to_numpy(), 6).tolist()}}


# --------------------------------------------------------------------------- early withdrawal
def early_withdrawal(st, i: int, amount: float, plan_y: float, exit_y: float, need: float, max_loss_pct: float, cash: float) -> dict:
    """Buy a model par Treasury today, sell it after `exit_y` years.

    Exit curves = today's curve + every historical curve change over a window of the same length.
    Coupons received before exit are held as cash without reinvestment (conservative).
    """
    base = st.base(i)
    c0 = st.curve(i)
    if not 0 < exit_y <= plan_y <= c0.max_t[0]:
        raise ValueError("The withdrawal must fall after today and no later than the planned end date (30 years at most)")
    h = max(1, round(exit_y * 250))
    H = st.hist_shocks(h, 30.0, end=i)
    if len(H["d"]) < 60:
        raise ValueError("Not enough history for a withdrawal date this far away")
    cv = shocked(base, H["d"])
    snap = lambda y: max(0.5, round(y * 2) / 2)
    cands = {}
    for M, why in [(0.5, "6-month bill"), (snap(exit_y), "Matched to withdrawal date"), (snap(plan_y), "Matched to planned end date"),
                   (2, "2-year note"), (5, "5-year note"), (10, "10-year note"), (30, "30-year bond")]:
        if M <= c0.max_t[0]:
            cands.setdefault(float(M), why)
    out = []
    for M, why in sorted(cands.items()):
        y = float(np.interp(M, TAU, c0.par[0]))
        n = int(round(2 * M))
        t = np.arange(1, n + 1) / 2
        cf = np.full(n, y / 2)
        cf[-1] += 1
        left = t > exit_y + 1e-9
        got = float(cf[~left].sum())  # includes principal if already matured
        inc = float((np.full(n, y / 2)[~left]).sum())
        tr, cr = t[left] - exit_y, cf[left]
        price = cv.df(tr) @ cr if left.any() else np.zeros(len(cv))
        flat = float(c0.df(tr)[0] @ cr) if left.any() else 0.0
        tot = amount * (price + got)
        loss = amount - tot
        be = None
        if left.any():
            grid = np.arange(-300.0, 2001.0, 100.0)
            v = shocked(base, np.repeat(grid[:, None], 10, 1)).df(tr) @ cr + got - 1
            cross = np.flatnonzero((v[:-1] >= 0) & (v[1:] < 0))  # NaN (no valid curve) never matches
            if len(cross):
                f = lambda k: float(shocked(base, np.full(10, k)).df(tr)[0] @ cr) + got - 1
                be = brentq(f, grid[cross[0]], grid[cross[0] + 1])
        p05 = float(np.quantile(tot, 0.05))
        j = int(tot.argmin())
        out.append({"maturity": M, "label": why, "yield": y, "held_to_maturity": amount * (1 + y * M), "income_to_exit": amount * inc,
                    "exit_value_unchanged": amount * (flat + got), "principal_loss_p05": max(0.0, amount * (1 - float(np.quantile(price, 0.05)))) if left.any() else 0.0,
                    "breakeven_bp": be, "loss_frequency": float((loss > 0.005).mean()), "exceeds_limit_frequency": float((loss > max_loss_pct * amount).mean()),
                    "median": float(np.median(tot)), "p05": p05, "worst": float(tot[j]), "worst_start": str(H["start"][j].date()),
                    "worst_end": str(H["end"][j].date()), "shortfall_p05": max(0.0, need - p05 - cash), "shortfall_worst": max(0.0, need - float(tot[j]) - cash),
                    "cash_buffer": max(0.0, need - float(tot[j])), "matured": not left.any()})
    return {"strategies": out, "n_windows": len(H["d"]), "n_independent": len(H["d"][::h]), "excluded": H["excluded"], "excluded_why": H["why"], "window_days": h,
            "first": str(H["start"][0].date()), "last": str(H["end"][-1].date())}
