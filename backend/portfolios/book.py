"""Portfolio valuation and risk. One full-repricing engine is shared by every module."""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass

import numpy as np
from scipy.optimize import brentq

from backend.config import KEY, KEY_T
from backend.curves.engine import Curves, shocked
from backend.pricing import bond as B


BATCH = 400_000  # discount factors evaluated at once; bounds peak memory on small servers
KB = 0.1  # key-rate bump in bp: small, because PCHIP is mildly nonlinear in single-tenor moves


@dataclass
class Position:
    id: str
    description: str
    bond: B.Bond
    purchase_date: dt.date | None = None
    purchase_price: float | None = None  # clean, per 100 face
    market_price: float | None = None  # clean, per 100 face
    zspread: float = 0.0  # decimal, continuous


class Book:
    """Positions valued on one curve date.

    If a market price is given, the Z-spread is solved so the model reproduces it exactly and
    is then held constant in every scenario.  Otherwise the supplied spread (default 0) applies.
    """

    def __init__(self, positions: list[Position], base_pct: np.ndarray, curve: Curves, asof: dt.date):
        if not positions:
            raise ValueError("The portfolio is empty")
        self.pos, self.base, self.curve, self.asof = positions, base_pct, curve, asof
        self.fl = []
        for p in positions:
            try:
                fl = B.flows(p.bond, asof)
            except ValueError as e:
                raise ValueError(f"{p.id}: {e}") from None
            if fl.t[-1] > curve.max_t[0] + 1e-9:
                raise ValueError(f"{p.id}: matures in {fl.t[-1]:.1f} years, beyond the longest Treasury tenor "
                                 f"published on {asof} ({curve.max_t[0]:.0f} years). Curve Lab does not extrapolate.")
            self.fl.append(fl)
        self.owner = np.concatenate([np.full(len(f.t), i) for i, f in enumerate(self.fl)])
        self.t = np.concatenate([f.t for f in self.fl])
        self.cf = np.concatenate([f.cf for f in self.fl])
        self.ut, self.ui = np.unique(self.t, return_inverse=True)
        self.spread = np.zeros(len(positions))
        d0 = curve.df(self.t)[0]
        for i, p in enumerate(positions):
            if p.market_price is not None:
                m = self.owner == i
                try:
                    self.spread[i] = B.solve_zspread(self.fl[i], p.market_price / 100 * p.bond.face + self.fl[i].accrued, d0[m])
                except ValueError as e:
                    raise ValueError(f"{p.id}: {e}") from None
            else:
                self.spread[i] = p.zspread
        self.w = self.cf * np.exp(-self.spread[self.owner] * self.t)
        # Merge payments that fall at the same time: portfolio values need only (ut, uw).
        self.uw = np.bincount(self.ui, self.w)
        self.W = np.zeros((len(self.ut), len(positions)))
        np.add.at(self.W, (self.ui, self.owner), self.w)
        self.by_pos = self.values(curve)[0]
        self.value = float(self.by_pos.sum())
        self.tmax = float(self.t.max())

    def totals(self, c: Curves) -> np.ndarray:
        """Portfolio value under each curve in the batch."""
        step = max(1, BATCH // len(self.ut))
        return np.concatenate([c[k:k + step].df(self.ut) @ self.uw for k in range(0, len(c), step)])

    def values(self, c: Curves) -> np.ndarray:
        """(n_curves, n_positions) values."""
        step = max(1, BATCH // len(self.ut))
        return np.concatenate([c[k:k + step].df(self.ut) @ self.W for k in range(0, len(c), step)])

    def pnl(self, shocks_bp) -> np.ndarray:
        """Instantaneous full-repricing P&L for par-yield shocks at the key tenors."""
        return self.totals(shocked(self.base, shocks_bp)) - self.value

    def pnl_pos(self, shocks_bp) -> np.ndarray:
        return self.values(shocked(self.base, shocks_bp)) - self.by_pos

    # ---- risk -------------------------------------------------------------
    def risk(self) -> dict:
        n = len(KEY)
        E = np.eye(n)
        pack = np.vstack([np.ones(n), -np.ones(n), 25 * np.ones(n), -25 * np.ones(n), KB * E, -KB * E])
        d = self.pnl_pos(pack)
        dv01_pos = (d[1] - d[0]) / 2
        kr_pos = (d[4 + n:] - d[4:4 + n]) / (2 * KB)  # (tenor, position)
        conv_pos = (d[2] + d[3]) / (self.by_pos * 0.0025 ** 2)
        V = self.value
        return {"dv01": float(dv01_pos.sum()), "dv01_pos": dv01_pos, "krdv01": kr_pos.sum(1), "krdv01_pos": kr_pos,
                "eff_duration": float(dv01_pos.sum() / V * 1e4), "eff_duration_pos": dv01_pos / self.by_pos * 1e4,
                "convexity": float((d[2] + d[3]).sum() / (V * 0.0025 ** 2)), "convexity_pos": conv_pos}

    def irr(self) -> float:
        """Single semiannually compounded rate equating all flows with current market value."""
        g = lambda y: float((self.cf * (1 + y / 2) ** (-2 * self.t)).sum()) - self.value
        return brentq(g, -0.5, 5.0, xtol=1e-13)

    def yields(self) -> list[dict]:
        out = []
        for p, fl, v in zip(self.pos, self.fl, self.by_pos):
            f = p.bond.freq or 2
            y = B.solve_yield(fl, float(v), f, p.bond.freq)
            out.append({"ytm": y, **B.yield_risk(fl, y, f, p.bond.freq)})
        return out

    def tenor_attribution(self, shock_bp) -> np.ndarray:
        """Sequential attribution, shortest key tenor first; sums exactly to the scenario P&L."""
        s = np.asarray(shock_bp, float)
        cum = np.tril(np.ones((len(KEY), len(KEY)))) * s
        return np.diff(np.r_[0.0, self.pnl(cum)])


def buckets(t) -> str:
    for hi, name in ((1, "0-1Y"), (3, "1-3Y"), (5, "3-5Y"), (7, "5-7Y"), (10, "7-10Y"), (20, "10-20Y")):
        if t <= hi:
            return name
    return "20-30Y"


BUCKETS = ["0-1Y", "1-3Y", "3-5Y", "5-7Y", "7-10Y", "10-20Y", "20-30Y"]
