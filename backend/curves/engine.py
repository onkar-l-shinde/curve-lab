"""Exact-fit Treasury curve construction, vectorised over many dates or scenarios.

Method (see METHODOLOGY.md section 2)
  1. Par quotes are interpolated in tenor with a shape-preserving cubic (PCHIP).
  2. t <= 0.5y: money-market instruments, DF = 1 / (1 + y t)  (bond-equivalent simple yield).
     t >  0.5y: semiannual par bonds, bootstrapped in closed form
                DF_n = (1 - c/2 * sum_{k<n} DF_k) / (1 + c/2).
  3. H(t) = -ln DF(t) is interpolated between nodes with PCHIP; H' is the instantaneous forward.
Every quoted tenor of 0.5y or more is a node, so input par bonds reprice to 100 to rounding.
Nothing is produced beyond the longest quoted tenor: those nodes are NaN.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.interpolate import PchipInterpolator

from backend.config import KEY_T, LABELS, YEARS

QUOTE_T = np.array([YEARS[c] for c in LABELS])
SHORT = np.array([0, 1 / 12, 1.5 / 12, 2 / 12, 0.25, 4 / 12])
SEMI = np.arange(1, 61) / 2
TAU = np.concatenate([SHORT, SEMI])
S0 = len(SHORT)  # index of the 0.5y node
KEY_T = np.array(KEY_T)


@dataclass
class Curves:
    """A batch of curves. H and dH have shape (n_curves, len(TAU))."""
    H: np.ndarray
    dH: np.ndarray
    par: np.ndarray  # interpolated par yields at TAU, decimal
    max_t: np.ndarray

    def __len__(self) -> int:
        return len(self.H)

    def __getitem__(self, i) -> "Curves":
        s = np.atleast_1d(np.arange(len(self.H))[i])
        return Curves(self.H[s], self.dH[s], self.par[s], self.max_t[s])

    def _basis(self, t):
        t = np.asarray(t, float)
        i = np.clip(np.searchsorted(TAU, t, "right") - 1, 0, len(TAU) - 2)
        h = TAU[i + 1] - TAU[i]
        return i, h, (t - TAU[i]) / h

    def cum(self, t) -> np.ndarray:
        """H(t) = -ln DF(t); shape (n, len(t)). NaN beyond each curve's support."""
        i, h, u = self._basis(t)
        # At a node take the value itself, so a NaN right-hand neighbour cannot leak in.
        i, h, u = np.where(u == 0, np.maximum(i - 1, 0), i), h, u
        j = (np.asarray(t) > 0) & (u == 0)
        h = TAU[i + 1] - TAU[i]
        u = np.where(j, 1.0, u)
        u2, u3 = u * u, u * u * u
        return (self.H[:, i] * (2 * u3 - 3 * u2 + 1) + self.dH[:, i] * (h * (u3 - 2 * u2 + u))
                + self.H[:, i + 1] * (3 * u2 - 2 * u3) + self.dH[:, i + 1] * (h * (u3 - u2)))

    def df(self, t) -> np.ndarray:
        return np.exp(-self.cum(t))

    def fwd_inst(self, t) -> np.ndarray:
        """Instantaneous continuously compounded forward f(t) = H'(t)."""
        t = np.minimum(np.asarray(t, float), self.max_t.min() - 1e-9)
        i, h, u = self._basis(t)
        return ((self.H[:, i + 1] - self.H[:, i]) * (6 * u - 6 * u * u) / h
                + self.dH[:, i] * (3 * u * u - 4 * u + 1) + self.dH[:, i + 1] * (3 * u * u - 2 * u))

    def fwd(self, t1, t2) -> np.ndarray:
        t1, t2 = np.asarray(t1, float), np.asarray(t2, float)
        return (self.cum(t2) - self.cum(t1)) / (t2 - t1)

    def zero(self, t, m: float = 2) -> np.ndarray:
        """Spot rate, decimal. m = compounding periods a year; m = 0 means continuous."""
        t = np.asarray(t, float)
        z = self.cum(t) / t
        return z if m == 0 else m * np.expm1(z / m)


def cc_to(rate, m):
    """Continuously compounded rate -> m-times-a-year compounding (0 = continuous)."""
    return rate if m == 0 else m * np.expm1(np.asarray(rate) / m)


def build(par_pct: np.ndarray, strict: bool = True) -> Curves:
    """par_pct: (n, 14) par yields in percent at LABELS tenors; NaN = not published.

    Par yields that admit no positive discount function raise if strict, else give a NaN curve.
    """
    P = np.atleast_2d(np.asarray(par_pct, float)) / 100
    n, N = len(P), len(TAU)
    H, dH, par = (np.full((n, N), np.nan) for _ in range(3))
    max_t = np.zeros(n)
    ok = ~np.isnan(P)
    patterns, inv = np.unique(ok, axis=0, return_inverse=True)
    inv = np.ravel(inv)
    for g, pat in enumerate(patterns):
        rows = np.flatnonzero(inv == g)
        x = QUOTE_T[pat]
        if len(x) < 2:
            raise ValueError("At least two quoted tenors are needed to build a curve")
        y = P[np.ix_(rows, pat)]
        k = int(np.searchsorted(TAU, x[-1] + 1e-9))  # number of supported nodes
        tt = TAU[:k]
        # Below the shortest published tenor the yield is held flat (reported as "extended").
        c = PchipInterpolator(x, y, axis=1)(np.clip(tt, x[0], x[-1]))
        D = np.ones((len(rows), k))
        D[:, 1:S0 + 1] = 1 / (1 + c[:, 1:S0 + 1] * tt[1:S0 + 1])
        ann = np.zeros(len(rows))
        for j in range(S0, k):
            if j > S0:
                D[:, j] = (1 - c[:, j] / 2 * ann) / (1 + c[:, j] / 2)
            ann += D[:, j]
        bad = ~(D > 0).all(axis=1)
        if bad.any():
            if strict:
                raise ValueError("These par yields imply a non-positive discount factor")
            D[bad] = 1.0  # placeholder, overwritten with NaN below
        h = -np.log(D)
        H[np.ix_(rows, np.arange(k))] = h
        dH[np.ix_(rows, np.arange(k))] = PchipInterpolator(tt, h, axis=1).derivative()(tt)
        par[np.ix_(rows, np.arange(k))] = c
        H[rows[bad]] = np.nan
        max_t[rows] = x[-1]
    return Curves(H, dH, par, max_t)


# Linear ("triangular") map from shocks at the 10 key tenors to shocks at all 14 quote tenors.
SHOCK_MAP = np.array([np.interp(QUOTE_T, KEY_T, e) for e in np.eye(len(KEY_T))])


def shocked(base_pct: np.ndarray, shocks_bp: np.ndarray) -> Curves:
    """Add par-yield shocks (bp, at the key tenors) to one base curve and re-bootstrap."""
    d = np.atleast_2d(np.asarray(shocks_bp, float)) @ SHOCK_MAP
    return build(np.asarray(base_pct, float) + d / 100, strict=False)
