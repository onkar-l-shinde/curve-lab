"""In-memory access to the validated datasets, with safe background refresh."""
from __future__ import annotations

import datetime as dt
import json
import logging
import threading

import numpy as np
import pandas as pd

from backend.config import KEY, LABELS, META, PROCESSED
from backend.curves.engine import Curves, build
from .fed import load_fed, refresh_fed

log = logging.getLogger("curvelab")


class DataUnavailable(RuntimeError):
    pass


class Store:
    def __init__(self):
        self.lock = threading.Lock()
        self.last_error: str | None = None
        self.fed_error: str | None = None
        self.load()

    def load(self):
        f, z = PROCESSED / "par_yields.parquet", PROCESSED / "par_yields.npz"
        if f.exists():
            par = pd.read_parquet(f)
        elif z.exists():  # the browser copy: same numbers, readable without the large parquet library
            with np.load(z) as a:
                par = pd.DataFrame(a["y"], pd.DatetimeIndex(a["dates"], name="date"), LABELS)
        else:
            raise DataUnavailable("No validated Treasury dataset. Run: python -m backend.datafeed.ingest")
        curves = build(par[LABELS].to_numpy())
        opt = {n: pd.read_parquet(p) if (p := PROCESSED / f"{n}.parquet").exists() else None
               for n in ("gsw_zero", "tnc_eom", "tnc_avg")}
        meta = json.loads((META / "provenance.json").read_text()) if (META / "provenance.json").exists() else {}
        # Swap everything at once so a request never sees a half-updated store.
        self.fed = load_fed()
        self.par, self.curves, self.bench, self.meta = par, curves, opt, meta
        self.dates = par.index
        self.key = par[KEY].to_numpy()
        self.version = f"{par.index[-1].date()}-{len(par)}"

    def refresh(self):
        """Fetch new observations. Any failure leaves the last validated copy in service."""
        from .ingest import refresh_treasury
        if not self.lock.acquire(blocking=False):
            return
        try:
            try:  # separate, so a change to one site never blocks the other
                refresh_fed()
                self.fed_error = None
            except Exception as e:
                self.fed_error = f"{type(e).__name__}: {e}"
                log.warning("Fed policy refresh failed, serving saved copy: %s", self.fed_error)
            refresh_treasury()
            self.load()
            self.last_error = None
        except Exception as e:
            self.last_error = f"{type(e).__name__}: {e}"
            log.warning("refresh failed, serving cached data: %s", self.last_error)
        finally:
            self.lock.release()

    def idx(self, date: str | dt.date | None) -> int:
        """Row of the latest observation on or before `date` (None = latest available)."""
        if date is None:
            return len(self.dates) - 1
        i = int(self.dates.searchsorted(pd.Timestamp(date), side="right")) - 1
        if i < 0:
            raise ValueError(f"No Treasury observation on or before {date}; data starts {self.dates[0].date()}")
        return i

    def idx_or_none(self, date) -> int | None:
        i = int(self.dates.searchsorted(pd.Timestamp(date), side="right")) - 1
        return i if i >= 0 else None

    def curve(self, i: int) -> Curves:
        return self.curves[i]

    def base(self, i: int) -> np.ndarray:
        return self.par[LABELS].to_numpy()[i]

    def hist_shocks(self, h: int, tmax: float, start: str | None = None, end: int | None = None):
        """h-observation changes in par yields (bp) at the key tenors.

        A window counts only if every tenor the portfolio needs was published on both dates.
        20Y is missing before Oct 1993 and is interpolated between the 10Y and 30Y *changes*;
        30Y is missing Feb 2002 - Feb 2006, so portfolios longer than 20 years skip those windows.
        """
        K = self.key[: (end + 1) if end is not None else None]
        d = (K[h:] - K[:-h]) * 100
        s0, s1 = self.dates[: len(K) - h], self.dates[h: len(K)]
        i20, i30 = KEY.index("20Y"), KEY.index("30Y")
        gap = np.isnan(d[:, i20])
        d[gap, i20] = (d[gap, i20 - 1] + d[gap, i30]) / 2
        if tmax <= 20:
            m = np.isnan(d[:, i30])
            d[m, i30] = d[m, i20]
        ok = ~np.isnan(d).any(axis=1)
        if start:
            inwin = s0 >= pd.Timestamp(start)
        else:
            inwin = np.ones(len(d), bool)
        out = inwin & ~ok
        return {"start": s0[ok & inwin], "end": s1[ok & inwin], "d": d[ok & inwin], "excluded": int(out.sum()), "why": self._why(K, d, out, h)}

    def _why(self, K, d, out, h: int) -> str:
        """Names the yields that were really missing, and when, for the windows left out."""
        parts = []
        for j, k in enumerate(KEY):
            hit = out & np.isnan(d[:, j])
            if not hit.any():
                continue
            row = np.flatnonzero(hit)
            gone = [i for i in np.unique(np.r_[row, row + h]) if np.isnan(K[i, j])]
            a, b = (f"{self.dates[i]:%b %Y}" for i in (gone[0], gone[-1])) if gone else ("", "")
            unit = {"M": "month", "Y": "year"}[k[-1]]
            parts.append((int(hit.sum()), f"the {k[:-1]}-{unit} yield was not published" + (f" on some days in {a}" if a and a == b else f" between {a} and {b}" if a else "")))
        return " and ".join(t + (f" ({n:,} windows)" if len(parts) > 1 else "") for n, t in parts)


_store: Store | None = None


def store() -> Store:
    global _store
    if _store is None:
        _store = Store()
    return _store
