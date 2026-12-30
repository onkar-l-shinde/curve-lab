"""Nelson-Siegel and Nelson-Siegel-Svensson smoothed fits.

Parameters are chosen to minimise par-yield errors at the quoted tenors, so a
fit residual is directly readable in basis points.  These are *smoothed* models:
they do not reprice the inputs exactly, unlike the bootstrap.
"""
import numpy as np
from scipy.optimize import least_squares

from .engine import QUOTE_T


def loadings(t, taus):
    t = np.maximum(np.asarray(t, float), 1e-8)
    a = t / taus[0]
    f = -np.expm1(-a) / a
    cols = [np.ones_like(t), f, f - np.exp(-a)]
    if len(taus) == 2:
        b = t / taus[1]
        cols.append(-np.expm1(-b) / b - np.exp(-b))
    return np.column_stack(cols)


def zero_cc(t, beta, taus):
    return loadings(t, taus) @ beta


def forward_cc(t, beta, taus):
    t = np.asarray(t, float)
    f = beta[0] + beta[1] * np.exp(-t / taus[0]) + beta[2] * t / taus[0] * np.exp(-t / taus[0])
    if len(taus) == 2:
        f = f + beta[3] * t / taus[1] * np.exp(-t / taus[1])
    return f


def par_from_zero(tenors, beta, taus):
    """Par yields (decimal) implied by the parametric curve, same conventions as the bootstrap."""
    grid = np.arange(1, 61) / 2
    D = np.exp(-zero_cc(grid, beta, taus) * grid)
    A = np.cumsum(D)
    out = []
    for t in tenors:
        if t <= 0.5:
            out.append((np.exp(zero_cc([t], beta, taus)[0] * t) - 1) / t)
        else:
            k = int(round(t * 2)) - 1
            out.append(2 * (1 - D[k]) / A[k])
    return np.array(out)


def fit(par_pct_row, curve, svensson=True):
    ok = ~np.isnan(par_pct_row)
    T, y = QUOTE_T[ok], par_pct_row[ok] / 100
    z = curve.zero(T, 0)[0]
    grid = [(a, b) for a in (0.5, 1, 2, 4) for b in (5, 10, 18)] if svensson else [(a,) for a in (0.4, 0.8, 1.5, 3, 6, 10)]
    starts = []
    for taus in grid:
        X = loadings(T, taus)
        beta = np.linalg.lstsq(np.vstack([X, 1e-3 * np.eye(X.shape[1])]), np.r_[z, np.zeros(X.shape[1])], rcond=None)[0]
        starts.append((np.sum((X @ beta - z) ** 2), beta, taus))
    starts.sort(key=lambda s: s[0])
    nb = 4 if svensson else 3
    best = None
    for _, beta, taus in starts[:3]:
        r = least_squares(lambda p: 1e4 * (par_from_zero(T, p[:nb], np.exp(p[nb:])) - y),
                          np.r_[beta, np.log(taus)], max_nfev=200,
                          bounds=(np.r_[[-1.0] * nb, [np.log(0.1)] * len(taus)], np.r_[[1.0] * nb, [np.log(35)] * len(taus)]))
        if best is None or r.cost < best.cost:
            best = r
    beta, taus = best.x[:nb], np.exp(best.x[nb:])
    e = best.fun
    rss, n, k = float(e @ e), len(T), len(best.x)
    return {"beta": beta, "tau": taus, "tenors": T, "resid_bp": e, "rmse_bp": float(np.sqrt(rss / n)),
            "max_abs_bp": float(np.abs(e).max()), "aicc": float(n * np.log(rss / n) + 2 * k + 2 * k * (k + 1) / (n - k - 1)) if n > k + 1 else None,
            "converged": bool(best.success)}
