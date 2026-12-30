"""Do forward rates forecast future spot rates?  Month-end sample, bootstrapped zero curve."""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.stats import norm

SPECS = {"1y1y": (1, 1), "2y1y": (2, 1), "5y5y": (5, 5)}  # (start, tenor) in years


def panel(st, start: int, tenor: int) -> pd.DataFrame:
    """Forecast at t (forward, and today's spot) aligned with the spot rate `start` years later."""
    s = pd.Series(np.arange(len(st.dates)), st.dates)
    ends = s.groupby(st.dates.to_period("M")).last()
    if st.dates[-1].month == (st.dates[-1] + pd.offsets.BDay(3)).month:
        ends = ends.iloc[:-1]  # the current month is not finished
    c = st.curves[ends.to_numpy()]
    need = c.max_t >= start + tenor
    f = np.where(need, c.fwd(start, start + tenor).ravel(), np.nan) * 100
    z = c.zero([tenor], 0)[:, 0] * 100
    df = pd.DataFrame({"forward": f, "spot": z}, index=ends.index)
    df["realized"] = df["spot"].shift(-12 * start)
    df["realized_month"] = (df.index + 12 * start).astype(str)
    return df


def analyse(st, spec: str) -> dict:
    import statsmodels.api as sm  # imported on first use: large

    a, b = SPECS[spec]
    df = panel(st, a, b)
    x = df.dropna()
    lag = 12 * a - 1  # overlap implies MA(h-1) errors under the null
    ef, en = x["realized"] - x["forward"], x["realized"] - x["spot"]
    score = lambda e: {"me": float(e.mean()), "mae": float(e.abs().mean()), "rmse": float(np.sqrt((e ** 2).mean()))}
    dirn = np.sign(x["forward"] - x["spot"]) == np.sign(x["realized"] - x["spot"])
    mz = sm.OLS(x["realized"], sm.add_constant(x["forward"])).fit(cov_type="HAC", cov_kwds={"maxlags": lag, "use_correction": True})
    joint = mz.wald_test((np.eye(2), np.array([0.0, 1.0])), scalar=True, use_f=False)
    bias = sm.OLS(ef, np.ones(len(ef))).fit(cov_type="HAC", cov_kwds={"maxlags": lag, "use_correction": True})
    dl = ef ** 2 - en ** 2
    dm = sm.OLS(dl, np.ones(len(dl))).fit(cov_type="HAC", cov_kwds={"maxlags": lag, "use_correction": True})
    # Expanding-window out-of-sample test: at t, use only pairs whose outcome is known by t.
    oos = []
    for i in range(len(x)):
        k = i - 12 * a + 1
        if k >= 60:
            X, Y = x["forward"].to_numpy()[:k], x["realized"].to_numpy()[:k]
            s, c = np.polyfit(X, Y, 1)
            oos.append((x["realized"].iloc[i] - c - s * x["forward"].iloc[i], ef.iloc[i], en.iloc[i]))
    o = np.array(oos)
    rm = lambda v: float(np.sqrt((v ** 2).mean()))
    dec = [{"period": f"{d}s", "n": int(len(g)), **score(g)} for d, g in ef.groupby(ef.index.year // 10 * 10)]
    cnt, edges = np.histogram(ef, bins=30)
    roll = ef.pow(2).rolling(36).mean().pow(.5)
    return {"spec": spec, "start_years": a, "tenor_years": b, "n": int(len(x)), "n_independent": int(len(x) / (12 * a)),
            "from": str(x.index[0]), "to": str(x.index[-1]), "forward": score(ef), "no_change": score(en), "directional": float(dirn.mean()),
            "bias_test": {"mean": float(bias.params.iloc[0]), "se": float(bias.bse.iloc[0]), "p": float(bias.pvalues.iloc[0])},
            "mz": {"alpha": float(mz.params.iloc[0]), "beta": float(mz.params.iloc[1]), "se_alpha": float(mz.bse.iloc[0]), "se_beta": float(mz.bse.iloc[1]),
                   "r2": float(mz.rsquared), "joint_p": float(joint.pvalue), "hac_lags": lag},
            "dm": {"mean_loss_diff": float(dm.params.iloc[0]), "stat": float(dm.tvalues.iloc[0]), "p": float(2 * norm.sf(abs(dm.tvalues.iloc[0])))},
            "oos": {"n": len(o), "mz": rm(o[:, 0]), "forward": rm(o[:, 1]), "no_change": rm(o[:, 2])} if len(o) > 24 else None, "by_decade": dec,
            "hist": {"counts": cnt.tolist(), "edges": edges.tolist()},
            "series": {"dates": [str(i) for i in df.index], **{k: [None if np.isnan(v) else round(float(v), 4) for v in df[k]] for k in ("forward", "spot", "realized")},
                       "rolling_rmse": [None if np.isnan(v) else round(float(v), 4) for v in roll.reindex(df.index)]}}
