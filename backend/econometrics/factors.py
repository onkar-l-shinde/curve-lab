"""PCA of daily par-yield changes and factor-based portfolio risk."""
from __future__ import annotations

import numpy as np
import pandas as pd

from backend.config import KEY


def daily(st, years: float | None, end: int):
    h = st.hist_shocks(1, 30.0, end=end)
    d, e = h["d"], h["end"]
    if years:
        k = e >= e[-1] - np.timedelta64(int(years * 365.25), "D")
        d, e = d[k], e[k]
    if len(d) < 60:
        raise ValueError("Fewer than 60 complete daily observations in this window")
    return d, e


def orient(W: np.ndarray) -> np.ndarray:
    """Fix eigenvector signs: PC1 raises yields on average; PC2 raises long versus short yields;
    PC3 raises the belly versus the wings; others have a positive largest loading."""
    W = W.copy()
    n = W.shape[1]
    s = [W[:, 0].sum(), W[-3:, 1].mean() - W[:3, 1].mean(), W[3:7, 2].mean() - (W[:2, 2].mean() + W[-2:, 2].mean()) / 2]
    s += [W[np.abs(W[:, j]).argmax(), j] for j in range(3, n)]
    return W * np.where(np.array(s) < 0, -1, 1)


def label(w: np.ndarray, j: int) -> str:
    """Name a factor only when its loadings show the matching number of sign changes."""
    big = w[np.abs(w) > 0.05]
    changes = int((np.diff(np.sign(big)) != 0).sum())
    return {(0, 0): "Level", (1, 1): "Slope", (2, 2): "Curvature"}.get((j, changes), f"PC{j + 1} (no standard label)")


def pca(d: np.ndarray):
    m = d.mean(0)
    S = np.cov(d.T)
    lam, W = np.linalg.eigh(S)
    lam, W = lam[::-1], orient(W[:, ::-1])
    return m, S, lam, W


def analyse(st, years, end) -> dict:
    d, e = daily(st, years, end)
    m, S, lam, W = pca(d)
    F = (d - m) @ W
    cum = np.cumsum(F[:, :3], 0)
    step = max(1, len(e) // 1500)
    vol = pd.DataFrame(d, index=e, columns=KEY).rolling(60).std() * np.sqrt(252)
    cor = pd.Series(d[:, KEY.index("2Y")], e).rolling(120).corr(pd.Series(d[:, KEY.index("10Y")], e))
    roll = []
    for k in range(250, len(d) + 1, max(21, len(d) // 150)):
        _, _, l, w = pca(d[k - 250:k])
        roll.append({"date": str(e[k - 1].date()), "evr": (l[:3] / l.sum()).tolist()})
    f = lambda a: [None if np.isnan(x) else round(float(x), 5) for x in a]
    return {"tenors": KEY, "n": len(d), "from": str(e[0].date()), "to": str(e[-1].date()), "cov": S.tolist(),
            "corr": np.corrcoef(d.T).tolist(), "eigenvalues": lam.tolist(), "evr": (lam / lam.sum()).tolist(),
            "loadings": W[:, :3].T.tolist(), "labels": [label(W[:, j], j) for j in range(3)],
            "sd_bp": np.sqrt(lam[:3]).tolist(),
            "reconstruction_error": float(np.abs(W @ np.diag(lam) @ W.T - S).max()),
            "scores": {"dates": [str(x.date()) for x in e[::step]], "cum": [f(cum[::step, j]) for j in range(3)]},
            "rolling_vol": {"dates": [str(x.date()) for x in e[::step]], **{k: f(vol[k].to_numpy()[::step]) for k in ("2Y", "10Y", "30Y")}},
            "rolling_corr": {"dates": [str(x.date()) for x in e[::step]], "v": f(cor.to_numpy()[::step])}, "rolling_pca": roll}


def attribution(st, book, years, end, horizon: int = 1) -> dict:
    """Split the variance of linearised daily P&L between the factors."""
    d, _ = daily(st, years, end)
    _, S, lam, W = pca(d)
    r = book.risk()
    k = -r["krdv01"]  # P&L per +1bp at each key tenor
    expo = k @ W  # P&L per +1bp unit of factor
    var = expo ** 2 * lam
    tot = float(k @ S @ k)
    ks = -r["krdv01_pos"]
    cov_pos = (ks.T @ S @ k) / tot if tot else np.zeros(len(book.pos))
    sd3 = np.sqrt(lam[:3])
    full = book.pnl_pos(sd3[:, None] * W[:, :3].T)
    return {"daily_sd": float(np.sqrt(tot)), "share": (var / tot).tolist(), "labels": [label(W[:, j], j) for j in range(3)],
            "pnl_1sd": full.sum(1).tolist(), "sd_bp": sd3.tolist(),
            "by_security": [{"id": p.id, "description": p.description, "risk_share": float(cov_pos[i]), "pnl_1sd": full[:, i].tolist()}
                            for i, p in enumerate(book.pos)]}


def simulate(st, book, years, end, z: list[float]) -> dict:
    d, _ = daily(st, years, end)
    _, _, lam, W = pca(d)
    shock = W[:, :3] @ (np.array(z[:3], float) * np.sqrt(lam[:3]))
    p = book.pnl_pos(shock)[0]
    return {"shock_bp": shock.tolist(), "pnl": float(p.sum()), "pnl_pct": float(p.sum() / book.value),
            "by_security": [{"id": q.id, "description": q.description, "pnl": float(x)} for q, x in zip(book.pos, p)]}
