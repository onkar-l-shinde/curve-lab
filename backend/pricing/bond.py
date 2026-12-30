"""Fixed-rate and zero-coupon bond mathematics.

Time to each cash flow is measured in coupon periods ("street" time):
t_k = (w + k) / f with w = days(settle -> next coupon) / days(in current period).
Payment dates are unadjusted for holidays.  Rates are decimals inside this module.
"""
from __future__ import annotations

import calendar
import datetime as dt
from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import brentq

DAYCOUNTS = ("ACT/ACT", "30/360", "ACT/365", "ACT/360")


def add_months(d: dt.date, n: int, eom: bool) -> dt.date:
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    last = calendar.monthrange(y, m + 1)[1]
    return dt.date(y, m + 1, last if eom else min(d.day, last))


def d30360(a: dt.date, b: dt.date) -> int:
    d1 = min(a.day, 30)
    d2 = 30 if b.day == 31 and d1 == 30 else b.day
    return (b.year - a.year) * 360 + (b.month - a.month) * 30 + d2 - d1


@dataclass
class Bond:
    face: float
    coupon: float  # decimal annual rate
    maturity: dt.date
    freq: int = 2  # 0 = zero coupon
    issue: dt.date | None = None
    daycount: str = "ACT/ACT"


@dataclass
class Flows:
    dates: list
    t: np.ndarray
    coupon: np.ndarray
    principal: np.ndarray
    accrued: float
    prev: dt.date
    next: dt.date
    cf: np.ndarray = field(init=False)

    def __post_init__(self):
        self.cf = self.coupon + self.principal


def flows(b: Bond, settle: dt.date) -> Flows:
    if settle >= b.maturity:
        raise ValueError("Settlement date must be before the maturity date")
    if b.issue and b.issue >= b.maturity:
        raise ValueError("Issue date must be before the maturity date")
    if b.freq not in (0, 1, 2, 4, 12):
        raise ValueError("Coupon frequency must be 0, 1, 2, 4 or 12")
    f = b.freq or 2  # zero-coupon bonds use semiannual quasi-periods
    step = 12 // f
    eom = b.maturity.day == calendar.monthrange(b.maturity.year, b.maturity.month)[1]
    dates, k = [], 0
    while (d := add_months(b.maturity, -step * k, eom)) > settle:
        dates.append(d)
        k += 1
    prev, dates = d, dates[::-1]
    w = (dates[0] - settle).days / (dates[0] - prev).days
    t = (w + np.arange(len(dates))) / f
    prin = np.zeros(len(dates))
    prin[-1] = b.face
    if b.freq == 0:
        return Flows([b.maturity], t[-1:], np.zeros(1), prin[-1:], 0.0, prev, dates[0])
    reg = b.face * b.coupon / f
    cpn = np.full(len(dates), reg)
    start = prev
    if b.issue and prev < b.issue:
        # Short first coupon. Only relevant when the bond was issued inside a quasi-period.
        q = [prev, *dates]
        i = max(j for j, x in enumerate(q) if x <= b.issue)
        if b.issue > q[i]:
            cpn[i] = reg * (q[i + 1] - b.issue).days / (q[i + 1] - q[i]).days
        cpn[:i] = 0
        start = max(prev, min(b.issue, settle))
    days = (settle - start).days
    acc = {"ACT/ACT": reg * days / (dates[0] - prev).days,
           "30/360": b.face * b.coupon * d30360(start, settle) / 360,
           "ACT/365": b.face * b.coupon * days / 365,
           "ACT/360": b.face * b.coupon * days / 360}[b.daycount]
    return Flows(dates, t, cpn, prin, acc, prev, dates[0])


def yield_df(y, t, m: int, simple: bool = False):
    """Discount factors for yield y. m = 0 is continuous. `simple` = final-period convention."""
    if simple:
        return 1 / (1 + y * t)
    return np.exp(-y * t) if m == 0 else (1 + y / m) ** (-m * t)


def _simple(fl: Flows, m: int, f: int) -> bool:
    # Street convention: one remaining payment within one period uses simple interest.
    return len(fl.t) == 1 and m == (f or 2) and fl.t[0] <= 1 / m + 1e-12


def price_from_yield(fl: Flows, y: float, m: int, f: int) -> float:
    return float(fl.cf @ yield_df(y, fl.t, m, _simple(fl, m, f)))


def solve_yield(fl: Flows, dirty: float, m: int, f: int) -> float:
    if dirty <= 0:
        raise ValueError("Price must be positive")
    lo = -0.9 * (m or 1) if m else -5.0
    lo = max(lo, -0.9 / fl.t[-1]) if _simple(fl, m, f) else lo
    g = lambda y: price_from_yield(fl, y, m, f) - dirty
    lo, hi = max(lo, -0.5), 1.0
    while g(hi) > 0 and hi < 1e4:
        hi *= 2
    if g(lo) < 0 or g(hi) > 0:
        raise ValueError("No yield between -50% and the search limit reproduces this price")
    return brentq(g, lo, hi, xtol=1e-14, rtol=1e-14, maxiter=300)


def yield_risk(fl: Flows, y: float, m: int, f: int) -> dict:
    """Closed-form duration and convexity with respect to the quoted yield."""
    s = _simple(fl, m, f)
    d = yield_df(y, fl.t, m, s)
    pv = fl.cf * d
    P = pv.sum()
    if s:
        g = 1 + y * fl.t
        mod, conv = (pv * fl.t / g).sum() / P, (pv * 2 * fl.t ** 2 / g ** 2).sum() / P
    elif m == 0:
        mod, conv = (pv * fl.t).sum() / P, (pv * fl.t ** 2).sum() / P
    else:
        g = 1 + y / m
        mod, conv = (pv * fl.t).sum() / P / g, (pv * fl.t * (fl.t + 1 / m)).sum() / P / g ** 2
    return {"macaulay": float((pv * fl.t).sum() / P), "modified": float(mod), "convexity": float(conv),
            "dv01": float(mod * P * 1e-4)}


def solve_zspread(fl: Flows, dirty: float, disc: np.ndarray) -> float:
    """Constant continuously compounded spread s with sum CF * DF(t) * exp(-s t) = dirty."""
    g = lambda s: float((fl.cf * disc * np.exp(-s * fl.t)).sum()) - dirty
    if g(-0.5) < 0 or g(2.0) > 0:
        raise ValueError("No spread between -5,000 and +20,000 bp reproduces this price")
    return brentq(g, -0.5, 2.0, xtol=1e-14, maxiter=300)
