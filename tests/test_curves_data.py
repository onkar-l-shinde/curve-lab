import numpy as np
import pandas as pd
import pytest

from backend.config import KEY, LABELS
from backend.curves.engine import QUOTE_T, build, shocked
from backend.datafeed.ingest import DataQualityError, parse_treasury_xml, validate_par
from backend.validation import checks


def test_flat_curve_has_flat_zeros_and_forwards():
    c = build(np.full(14, 4.0))
    assert np.allclose(c.zero(np.arange(1, 61) / 2, 2), .04, atol=1e-13)


def test_every_historical_input_reprices(st):
    r = checks.par_repricing(st)
    assert r["pass"] and r["history_n"] > 90000


def test_no_extrapolation(st):
    i = st.idx("2004-06-30")
    c = st.curve(i)
    assert c.max_t[0] == 20 and np.isnan(c.df([20.5, 30])).all() and not np.isnan(c.df([19.9, 20])).any()


def test_negative_yields_allowed():
    c = build(np.linspace(-1, 1, 14))
    assert c.df([1.0])[0, 0] > 1


def test_impossible_curve():
    p = np.full(14, 2.0); p[-1] = 60
    with pytest.raises(ValueError):
        build(p)
    assert np.isnan(build(p, strict=False).df([5.0])).all()


def test_shock_map_partition(st):
    a = shocked(st.base(-1), np.full(10, 37.0)); b = build(st.base(-1) + .37)
    assert np.allclose(a.H, b.H)


def test_gsw_method_error_small(st):
    r = checks.gsw(st)
    assert all(s["method_mad"] < 1 for s in r["sources"])
    assert r["recent"]["mad"] < 10


def test_tnc_close(st):
    r = checks.tnc(st)
    assert r["tnc_eom"]["mad"] < 8 and r["tnc_avg"]["mad"] < 8


def test_dataset_integrity(st):
    d = st.par
    assert d.index.is_unique and d.index.is_monotonic_increasing and (d.index.day_of_week < 5).all()
    assert str(d.index[0].date()) == "1990-01-02" and d["30Y"].loc["2002-03-01":"2006-02-01"].isna().all()
    # Spot values published by Treasury
    assert d.loc["1990-01-02", "10Y"] == 7.94 and d.loc["2020-03-09", "10Y"] == 0.54


def _frame(v=4.0, n=30):
    return pd.DataFrame(v, pd.bdate_range("2024-01-01", periods=n), LABELS)


def test_validation_rules():
    f = _frame(); f.iloc[3] = np.nan; f.loc[f.index[5], "30Y"] = 0; f.loc[f.index[5], "1M"] = 0
    f = pd.concat([f, f.iloc[[7]], pd.DataFrame(4.0, [pd.Timestamp("2024-01-06")], LABELS)]).sort_index()
    d, q = validate_par(f)
    assert q["duplicate_dates_removed"] == 1 and q["weekend_rows_removed"] == ["2024-01-06"] and len(q["incomplete_rows_removed"]) == 1
    assert np.isnan(d.loc[f.index.unique()[5 if f.index.unique()[5].day_of_week < 5 else 6]]["30Y"]) or d["30Y"].isna().sum() == 1
    assert d["1M"].isna().sum() == 0


def test_unit_mixup_detected():
    f = _frame(); f.iloc[15:] = .04
    with pytest.raises(DataQualityError):
        validate_par(f)


def test_xml_null_and_missing_fields():
    x = b'''<feed xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">
    <m:properties><d:NEW_DATE>2024-01-02T00:00:00</d:NEW_DATE><d:BC_10YEAR>3.95</d:BC_10YEAR><d:BC_30YEAR m:null="true"/></m:properties></feed>'''
    d = parse_treasury_xml(x)
    assert d["10Y"].iloc[0] == 3.95 and np.isnan(d["30Y"].iloc[0])
