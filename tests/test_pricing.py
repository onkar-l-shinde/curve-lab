import datetime as dt

import numpy as np
import pytest

from backend.pricing import bond as B

S, M = dt.date(2026, 5, 15), dt.date(2036, 5, 15)


@pytest.mark.parametrize("y,price", [(.03, 10858.43), (.04, 10000.00), (.05, 9220.54)])
def test_reference_prices(y, price):
    assert round(B.price_from_yield(B.flows(B.Bond(10000, .04, M), S), y, 2, 2), 2) == price


def test_reference_by_annuity_formula():
    # Independent closed form: c * annuity + redemption
    for y in (.03, .05):
        v = (1 + y / 2) ** -20
        assert B.price_from_yield(B.flows(B.Bond(10000, .04, M), S), y, 2, 2) == pytest.approx(200 * (1 - v) / (y / 2) + 10000 * v, abs=1e-8)


def test_schedule_and_accrued():
    fl = B.flows(B.Bond(100, .04, M), dt.date(2026, 8, 3))
    assert fl.prev == dt.date(2026, 5, 15) and fl.next == dt.date(2026, 11, 15) and len(fl.dates) == 20
    assert fl.accrued == pytest.approx(2 * 80 / 184)


def test_month_end_schedule():
    d = B.flows(B.Bond(100, .04, dt.date(2028, 8, 31)), dt.date(2026, 9, 15)).dates
    assert d == [dt.date(2027, 2, 28), dt.date(2027, 8, 31), dt.date(2028, 2, 29), dt.date(2028, 8, 31)]


def test_30_360_and_actual_conventions():
    b = lambda dc: B.flows(B.Bond(100, .06, M, daycount=dc), dt.date(2026, 8, 15)).accrued
    assert b("30/360") == pytest.approx(1.5) and b("ACT/360") == pytest.approx(6 * 92 / 360) and b("ACT/365") == pytest.approx(6 * 92 / 365)


def test_short_first_coupon():
    fl = B.flows(B.Bond(100, .04, M, issue=dt.date(2026, 7, 15)), dt.date(2026, 8, 3))
    assert fl.coupon[0] == pytest.approx(2 * 123 / 184) and fl.accrued == pytest.approx(2 * 19 / 184) and fl.coupon[1] == 2


def test_bill_and_zero():
    fl = B.flows(B.Bond(100, 0, dt.date(2026, 11, 15), 0), S)
    assert B.price_from_yield(fl, .05, 2, 0) == pytest.approx(100 / 1.025)
    fl = B.flows(B.Bond(100, 0, M, 0), S)
    assert B.price_from_yield(fl, .05, 2, 0) == pytest.approx(100 * 1.025 ** -20)
    assert B.yield_risk(fl, .05, 2, 0)["macaulay"] == pytest.approx(10)


@pytest.mark.parametrize("m", [0, 1, 2, 4, 12])
def test_yield_inversion_and_derivatives(m):
    fl = B.flows(B.Bond(100, .055, dt.date(2041, 3, 31)), dt.date(2026, 7, 7))
    P = lambda y: B.price_from_yield(fl, y, m, 2)
    for y in (-.01, .0, .03, .15):
        assert B.solve_yield(fl, P(y), m, 2) == pytest.approx(y, abs=1e-11)
    r, e = B.yield_risk(fl, .04, m, 2), 1e-4
    assert r["modified"] == pytest.approx((P(.04 - e) - P(.04 + e)) / (2 * e * P(.04)), rel=1e-6)
    assert r["convexity"] == pytest.approx((P(.04 - e) + P(.04 + e) - 2 * P(.04)) / (e * e * P(.04)), rel=1e-4)
    assert (np.diff([P(y) for y in np.linspace(-.02, .3, 100)]) < 0).all()


def test_invalid_inputs():
    with pytest.raises(ValueError):
        B.flows(B.Bond(100, .04, S), S)
    with pytest.raises(ValueError):
        B.solve_yield(B.flows(B.Bond(100, .04, M), S), -5, 2, 2)
