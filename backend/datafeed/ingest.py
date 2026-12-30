"""Download, validate and store official curve data.

Raw source files are kept unmodified (gzip) in data/raw; validated tables go to
data/processed as Parquet; data/metadata/provenance.json records what was
fetched, when, and which quality checks fired.  No value is ever invented:
a missing tenor stays missing.
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import io
import json
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

import numpy as np
import pandas as pd

from backend.config import KEY, LABELS, META, PROCESSED, RAW, TENORS, USER_AGENT, YEARS

TREASURY = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml"
            "?data=daily_treasury_yield_curve&field_tdr_date_value={year}")
GSW = "https://www.federalreserve.gov/data/yield-curve-tables/feds200628.csv"
TNC = "https://home.treasury.gov/system/files/226/{name}"
TNC_BLOCKS = ["03_07.xls", "08_12.xls", "13_17.xls", "18_22.xls", "23_27.xlsx"]
MIN_TENORS = 6
FIRST_YEAR = 1990


class DataQualityError(ValueError):
    pass


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def fetch(url: str, tries: int = 4, timeout: int = 60) -> bytes:
    """GET with exponential back-off. Client errors other than 429 are not retried."""
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                raise
            err = e
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            err = e
        if i < tries - 1:
            time.sleep(2 ** (i + 1))
    raise err


def parse_treasury_xml(blob: bytes) -> pd.DataFrame:
    """One row per published observation date, percent units, NaN where not published."""
    m = "{http://schemas.microsoft.com/ado/2007/08/dataservices/metadata}"
    d = "{http://schemas.microsoft.com/ado/2007/08/dataservices}"
    rows = []
    for p in ET.fromstring(blob).iter(m + "properties"):
        date = p.findtext(d + "NEW_DATE")
        if not date:
            continue
        row = {"date": date[:10]}
        for field, (label, _) in TENORS.items():
            txt = p.findtext(d + field)
            row[label] = float(txt) if txt not in (None, "") else np.nan
        rows.append(row)
    df = pd.DataFrame(rows, columns=["date", *LABELS])
    df["date"] = pd.to_datetime(df["date"])
    return df.set_index("date").sort_index()


def validate_par(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Quality rules. Removes unusable rows and reports exactly what was removed."""
    q: dict = {"rows_in": int(len(df))}
    dup = df.index.duplicated(keep="last")
    q["duplicate_dates_removed"] = int(dup.sum())
    df = df[~dup].astype(float).copy()
    weekend = df.index.day_of_week >= 5
    q["weekend_rows_removed"] = [str(x.date()) for x in df.index[weekend]]
    df = df[~weekend]
    # A literal 0.00 at 2Y+ is the feed's "not published" marker (e.g. 30Y, 2002-06). It is a
    # legitimate observation for bills (2009-15, 2020-21).
    long = [c for c in LABELS if YEARS[c] >= 2]
    q["zero_placeholders_nulled"] = {c: int((df[c] == 0).sum()) for c in long if (df[c] == 0).any()}
    df[long] = df[long].mask(df[long] == 0)
    thin = df.notna().sum(axis=1) < MIN_TENORS
    q["incomplete_rows_removed"] = [str(x.date()) for x in df.index[thin]]
    df = df[~thin]
    bad = (df > 25) | (df < -3)
    q["out_of_range_values_nulled"] = int(bad.sum().sum())
    df = df.mask(bad)
    # Unit check: percent-vs-decimal mix-ups show up as a ~100x level break in the 10Y.
    ten = df["10Y"].dropna()
    ratio = ten / ten.shift()
    if ((ratio > 20) | (ratio < 0.05)).any() or (len(ten) and ten.median() < 0.2):
        raise DataQualityError("10Y series looks like it mixes percent and decimal units")
    jump = df[KEY].diff().abs() > 1.0
    q["daily_moves_over_100bp"] = [f"{i.date()} {c}" for i, r in jump.iterrows() for c in KEY if r[c]]
    gaps = df.index.to_series().diff().dt.days
    q["gaps_over_5_days"] = [f"{i.date()} ({int(g)}d)" for i, g in gaps.items() if g > 5]
    q["rows_out"] = int(len(df))
    q["tenor_coverage"] = {c: {"first": str(s.index[0].date()), "last": str(s.index[-1].date()), "n": int(len(s))}
                           for c in LABELS if len(s := df[c].dropna())}
    return df, q


def _write(df: pd.DataFrame, name: str) -> None:
    PROCESSED.mkdir(parents=True, exist_ok=True)
    tmp = PROCESSED / f"{name}.tmp"
    df.to_parquet(tmp)
    tmp.replace(PROCESSED / f"{name}.parquet")  # atomic: readers never see a half-written file


def _meta(key: str, value: dict) -> None:
    META.mkdir(parents=True, exist_ok=True)
    f = META / "provenance.json"
    m = json.loads(f.read_text()) if f.exists() else {}
    m[key] = value
    f.write_text(json.dumps(m, indent=1))


def refresh_treasury(full: bool = False) -> pd.DataFrame:
    """Incremental by default: only the current year (and the previous one early in January)."""
    folder = RAW / "treasury"
    folder.mkdir(parents=True, exist_ok=True)
    today = dt.date.today()
    years = []
    for y in range(FIRST_YEAR, today.year + 1):
        stale = y == today.year or (y == today.year - 1 and today.month == 1)
        if full or stale or not (folder / f"{y}.xml.gz").exists():
            years.append(y)
    for y in years:
        blob = fetch(TREASURY.format(year=y))
        n = len(parse_treasury_xml(blob))
        if n == 0 and not (y == today.year and today.month == 1):
            raise DataQualityError(f"Treasury feed returned no observations for {y}")
        if n:
            (folder / f"{y}.xml.gz").write_bytes(gzip.compress(blob, mtime=0))
        time.sleep(0.3)  # be polite to a public endpoint
    raw = pd.concat([parse_treasury_xml(gzip.decompress(f.read_bytes()))
                     for f in sorted(folder.glob("*.xml.gz"))])
    df, quality = validate_par(raw)
    _write(df, "par_yields")
    _meta("treasury_par", {
        "source": "US Department of the Treasury, Daily Treasury Par Yield Curve Rates",
        "url": TREASURY, "retrieved_at": now(), "first": str(df.index[0].date()),
        "last": str(df.index[-1].date()), "rows": len(df), "units": "percent, bond-equivalent (semiannual)",
        "quality": quality})
    return df


def refresh_gsw() -> pd.DataFrame:
    blob = fetch(GSW, timeout=180)
    text = blob.decode("utf-8", "replace")
    start = text.index("\nDate,") + 1
    df = pd.read_csv(io.StringIO(text[start:]), na_values=["NA", "-999.99"])
    df["Date"] = pd.to_datetime(df["Date"])
    df = df.set_index("Date").sort_index().loc["1990":]
    par = [f"SVENPY{i:02d}" for i in range(1, 31)]  # GSW par yields: used to separate input from method differences
    df = df[[f"SVENY{i:02d}" for i in range(1, 31)] + par].dropna(how="all")
    df.columns = [str(i) for i in range(1, 31)] + [f"par{i}" for i in range(1, 31)]
    _write(df, "gsw_zero")
    _meta("fed_gsw", {
        "source": "Federal Reserve Board, Gurkaynak-Sack-Wright nominal yield curve (FEDS 2006-28)",
        "url": GSW, "retrieved_at": now(), "first": str(df.index[0].date()), "last": str(df.index[-1].date()),
        "rows": len(df), "units": "percent, continuously compounded zero-coupon"})
    return df


def parse_tnc(blob: bytes) -> pd.DataFrame:
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        d = pd.read_excel(io.BytesIO(blob), header=None, sheet_name=0)
    title = str(d.iloc[1, 0])
    years = d.iloc[3, 2:].ffill().astype(int)
    months = d.iloc[4, 2:].astype(str).str[:3]
    cols = pd.to_datetime([f"{y}-{m}-01" for y, m in zip(years, months)], format="%Y-%b-%d")
    body = d.iloc[6:].dropna(subset=[0])
    out = body.iloc[:, 2:].apply(pd.to_numeric, errors="coerce").T
    out.index, out.columns = cols, body[0].astype(float)
    out = out.loc[:, out.columns <= 30].dropna(how="all")
    out.attrs["title"] = title
    return out


def refresh_tnc() -> None:
    folder = RAW / "tnc"
    folder.mkdir(parents=True, exist_ok=True)
    for kind, prefix, needle in [("tnc_eom", "tnceom_", "End of Month"), ("tnc_avg", "tnc_", "Monthly Average")]:
        parts = []
        for i, b in enumerate(TNC_BLOCKS):
            f = folder / f"{prefix}{b}"
            if not f.exists() or i == len(TNC_BLOCKS) - 1:
                f.write_bytes(fetch(TNC.format(name=f.name)))
            t = parse_tnc(f.read_bytes())
            if needle not in t.attrs["title"]:
                raise DataQualityError(f"{f.name}: expected '{needle}' in title, got '{t.attrs['title']}'")
            parts.append(t)
        df = pd.concat(parts)
        df.columns = [str(c) for c in df.columns]
        df.attrs = {}
        _write(df, kind)
        _meta(kind, {"source": f"US Treasury TNC yield curve, {needle} spot rates", "url": TNC.format(name=prefix + "*"),
                     "retrieved_at": now(), "first": str(df.index[0].date())[:7], "last": str(df.index[-1].date())[:7],
                     "rows": len(df), "units": "percent, semiannually compounded spot"})


def main() -> None:
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("--full", action="store_true", help="re-download every year")
    a.add_argument("--treasury-only", action="store_true")
    o = a.parse_args()
    from .fed import refresh_fed
    df = refresh_treasury(o.full)
    print(f"Treasury par yields: {len(df)} days, {df.index[0].date()} to {df.index[-1].date()}")
    if not o.treasury_only:
        for name, fn in (("Fed policy", refresh_fed), ("GSW", refresh_gsw), ("TNC", refresh_tnc)):
            try:
                fn()
                print(name, "refreshed")
            except Exception as e:  # keep the last validated copy
                print(f"WARNING {name} refresh failed, keeping cached copy: {e}")


if __name__ == "__main__":
    main()
