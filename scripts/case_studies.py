"""Recompute every number quoted in docs/LAUNCH.md. Run: python -m scripts.case_studies"""
import json

import numpy as np

from backend.api import models as M
from backend.api import service as S
from backend.config import KEY
from backend.datafeed.store import store
from backend.econometrics.forwards import SPECS, analyse
from backend.historical.simulate import replay, simulate
from backend.optimization.allocate import optimise
from backend.stress_testing import reverse as R


def main():
    st = store()
    D = {d["key"]: d for d in S.demos()}
    out = {"data_through": str(st.dates[-1].date())}
    books = {k: S.make_book(M.PortfolioIn(holdings=D[k]["holdings"])) for k in ("long", "diversified")}
    bk, end = books["long"]
    r = R.run(st, bk, 0.1 * bk.value, 20, end, 5)
    g = lambda s: {"feasible": s["feasible"], **({"10Y": s["shock_bp"][7], "2Y": s["shock_bp"][3], "30Y": s["shock_bp"][9], "distance": s["distance"]} if s["feasible"] else {})}
    out["case1_long_10pct"] = {"value": bk.value, "eff_duration": bk.risk()["eff_duration"], **{s["key"]: g(s) for s in r["scenarios"]},
                               "history": {k: r["historical"][k] for k in ("n_breaches", "n_windows", "n_episodes", "n_independent", "wilson95")}, "worst": r["historical"]["worst"], "episodes": r["historical"]["episodes"]}
    for k, (b, _) in books.items():
        x = replay(st, b, "2022-03-16", "2022-10-24")
        shock = np.array(x["shocks"][-1])
        dur_only = -float(b.risk()["krdv01"] @ shock)
        w = b.risk()["krdv01"]
        parallel = float(w @ shock / w.sum())  # one shift with the same DV01-weighted size
        out[f"case2_2022_{k}"] = {"actual_pct": x["final_pct"], "actual": x["final_pnl"], "shock": dict(zip(KEY, shock.tolist())), "first_order": dur_only,
                                  "dv01_weighted_shift": parallel, "parallel_10y": float(b.pnl(np.full(10, shock[7]))[0]), "parallel_2y": float(b.pnl(np.full(10, shock[3]))[0]), "parallel_weighted": float(b.pnl(np.full(10, parallel))[0]), "value": b.value}
    for s in SPECS:
        f = analyse(st, s)
        out[f"case3_{s}"] = {k: f[k] for k in ("n", "n_independent", "from", "to", "forward", "no_change", "directional", "dm", "mz", "bias_test")}
    b = books["diversified"][0]
    base = optimise(st, b, "min_dv01", min_income=1)["before"]
    out["extra_income_risk"] = {"before": {k: base[k] for k in ("dv01", "income", "duration")}}
    for f in (1.0, .97, .95):
        z = optimise(st, b, "min_dv01", min_income=base["income"] * f)
        out["extra_income_risk"][f"keep_{f:.0%}"] = {k: z["after"][k] for k in ("dv01", "income", "duration")} if z["feasible"] else z["conflicts"]
    b = books["long"][0]
    out["extra_steepening"] = {n: float(b.pnl(100 * R.SHAPES[n][1])[0] / b.value) for n in ("parallel", "steepening", "flattening", "butterfly")}
    print(json.dumps(S.clean(out), indent=1))


if __name__ == "__main__":
    main()
