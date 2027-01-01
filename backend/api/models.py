"""Request models. Limits here are the first line of defence against oversized or malformed input."""
from __future__ import annotations

import datetime as dt
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.config import MAX_HOLDINGS

Num = dict(allow_inf_nan=False)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Holding(Strict):
    id: str = Field(min_length=1, max_length=40)
    lot: str = Field("", max_length=20, description="tells separate purchases of one security apart")
    description: str = Field("", max_length=120)
    face: float = Field(gt=0, le=1e11, **Num)
    coupon: float = Field(ge=0, le=25, **Num, description="annual rate, percent")
    maturity: dt.date
    issue: dt.date | None = None
    freq: Literal[0, 1, 2, 4, 12] = 2
    purchase_date: dt.date | None = None
    purchase_price: float | None = Field(None, gt=0, le=1000, **Num)
    market_price: float | None = Field(None, gt=0, le=1000, **Num)
    zspread: float = Field(0, ge=-2000, le=10000, **Num, description="bp")

    @property
    def label(self) -> str:
        return f"{self.id} (lot {self.lot})" if self.lot else self.id


class PortfolioIn(Strict):
    holdings: list[Holding] = Field(min_length=1, max_length=MAX_HOLDINGS)
    asof: dt.date | None = None


class BondIn(Strict):
    face: float = Field(10000, gt=0, le=1e11, **Num)
    coupon: float = Field(ge=0, le=25, **Num)
    maturity: dt.date
    settle: dt.date
    issue: dt.date | None = None
    freq: Literal[0, 1, 2, 4, 12] = 2
    daycount: Literal["ACT/ACT", "30/360", "ACT/365", "ACT/360"] = "ACT/ACT"
    compounding: Literal[0, 1, 2, 4, 12] = 2
    mode: Literal["yield", "price", "curve"] = "yield"
    ytm: float | None = Field(None, ge=-5, le=100, **Num)
    clean: float | None = Field(None, gt=0, le=1000, **Num)
    zspread: float = Field(0, ge=-2000, le=10000, **Num)
    purchase_price: float | None = Field(None, gt=0, le=1000, **Num)


class ReverseIn(PortfolioIn):
    target_loss: float = Field(gt=0, **Num)
    horizon: int = Field(20, ge=1, le=250)
    window_years: float | None = Field(5, ge=1, le=40)
    max_move: float = Field(1000, ge=25, le=2000)
    allow_negative: bool = True
    hist_start: dt.date | None = None


class ReportIn(ReverseIn):
    name: str = Field("", max_length=80)
    target_source: Literal["entered", "start", "half"] = "entered"


class ReplayIn(PortfolioIn):
    start: dt.date
    end: dt.date


class SimIn(Strict):
    amount: float = Field(100000, gt=0, le=1e11, **Num)
    start: dt.date
    end: dt.date
    strategy: str = Field("10y", max_length=20)
    weights: dict[float, float] | None = Field(None, max_length=12)
    rebalance: int = Field(6, ge=0, le=60)
    cost_bp: float = Field(0, ge=0, le=200, **Num)
    cash_pct: float = Field(0, ge=0, le=95, **Num)
    contribution: float = Field(0, ge=0, le=1e9, **Num)
    withdrawal: float = Field(0, ge=0, le=1e9, **Num)
    reinvest: bool = True


class EarlyIn(Strict):
    amount: float = Field(gt=0, le=1e11, **Num)
    plan_years: float = Field(ge=0.5, le=30, **Num)
    exit_years: float = Field(gt=0, le=10, **Num)
    need: float = Field(ge=0, le=1e11, **Num)
    max_loss_pct: float = Field(2, ge=0, le=100, **Num)
    cash: float = Field(0, ge=0, le=1e11, **Num)


class FactorIn(PortfolioIn):
    window_years: float | None = Field(5, ge=1, le=40)
    z: list[float] = Field([0, 0, 0], min_length=3, max_length=3)


class Liability(Strict):
    year: float = Field(gt=0, le=30, **Num)
    amount: float = Field(gt=0, le=1e11, **Num)


class OptimiseIn(PortfolioIn):
    objective: Literal["min_dv01", "min_dv01_income", "match_duration", "flatten_krd", "min_stress", "min_variance", "cash_match"]
    target_duration: float | None = Field(None, ge=0, le=30, **Num)
    max_dv01: float | None = Field(None, ge=0, **Num)
    min_income: float | None = Field(None, ge=0, **Num)
    max_maturity: float = Field(30, ge=0.5, le=30, **Num)
    cash: float = Field(0, ge=0, le=1e11, **Num)
    max_stress_loss: float | None = Field(None, ge=0, **Num)
    stress_bp: float = Field(200, ge=-500, le=500, **Num)
    stress_slope: float = Field(0, ge=-300, le=300, **Num)
    liabilities: list[Liability] | None = Field(None, max_length=40)
