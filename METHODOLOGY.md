# Methodology

Rates are decimals and time is in years unless stated. *Y* is the vector of par yields.

## 1. Data
Treasury constant-maturity yields are bond-equivalent and describe hypothetical par securities. An exact 0.00 at 2 years or longer is treated as missing. Rows with fewer than six maturities are removed. Nothing else is altered.

## 2. Curve
1. Par yields are interpolated in maturity with PCHIP (Fritsch-Carlson).
2. For t ≤ 0.5: DF(t) = 1 / (1 + y·t). Below the shortest published maturity, y is held flat.
3. For t = 1, 1.5, ... : DF_n = (1 − c_n/2 · Σ_{k<n} DF_k) / (1 + c_n/2), with the sum over half-year nodes.
4. H(t) = −ln DF(t) is interpolated with PCHIP between nodes. The instantaneous forward is H′(t).

Discount factors are positive by construction and may exceed 1 when yields are negative. There is no value beyond the longest published maturity. A shocked par curve that admits no positive discount function is rejected.

**Smoothed fits.** Nelson-Siegel and Svensson parameters minimise squared par-yield errors by non-linear least squares from several starting points. They are never used for pricing.

## 3. Bonds
Schedules run backwards from maturity with the month-end rule. t_k = (w + k)/f, where w is the fraction of the current coupon period remaining. P = Σ CF_k (1 + y/m)^(−m·t_k), with simple interest when one payment remains. Accrued interest defaults to actual/actual (ICMA). Yield and spread are solved with Brent's method. The Z-spread s is continuously compounded: P = Σ CF·DF(t)·e^(−s·t).

## 4. Portfolio risk
A supplied market price fixes each bond's Z-spread, which is then constant in scenarios. Shocks apply to par yields at ten key maturities (3M to 30Y), are interpolated linearly to the published ones, and the curve is rebuilt.
- DV01 = [V(−1bp) − V(+1bp)]/2. Effective duration = 10⁴·DV01/V. Convexity uses ±25 bp.
- Key-rate DV01 uses 0.1 bp bumps rescaled to 1 bp. Larger single-point bumps make PCHIP's non-linearity visible.
- The optimizer uses the same parallel and key-rate bumps, so its "Now" column equals the Portfolio Lab.
- IRR solves Σ CF(1 + r/2)^(−2t) = V for all flows together.
- VaR and expected shortfall are quantiles and tail means of full-repricing losses under past h-day yield changes.

## 5. Reverse stress testing
**The loss L.** It starts at 5% of the portfolio's value, a round number to begin with and not a forecast. Any percentage or dollar amount can be entered instead. A percentage is turned into whole dollars (cents below $100) before solving.

**Shapes.** Parallel; twist τ(T), with −1 at 3M, 0 at 5Y and +1 at 30Y, linear in log maturity on each side; flattening −τ; belly 1−|τ|. For each, the smallest k ≥ 0 with loss(k·s) = L is bracketed on a 160-step grid, then solved with Brent's method.

**Minimum statistical distance.** min ΔY′Σ⁻¹ΔY subject to V(Y+ΔY) − V(Y) ≤ −L and per-maturity limits. With Σ = CC′ and ΔY = Cx the objective is |x|². SLSQP runs from a linear solution and from each feasible shape, with gradients by repricing. The converged run with the smallest distance is used and then rescaled so the loss matches exactly; the distance shown is the one after rescaling, and both are listed in the solver diagnostics. For long-only bonds V is close to convex in yields (interpolation adds small departures), so the set of moves with V ≤ V₀ − L is close to convex and the minimum should be unique. Multiple starts check this in practice.

Σ is the Ledoit-Wolf estimate from daily changes times the horizon, assuming no serial correlation. The first-order Gaussian tail probability Φ(−d) is shown in Advanced mode as a model property only.

**History.** Actual h-day changes are applied to today's book. The nearest windows minimise Mahalanobis distance to the scenario; overlapping matches are dropped. The frequency uses all windows; the 95% Wilson interval uses every h-th window. Breaches that overlap in time form one episode. A window is left out when a yield the portfolio needs was not published on its first or last day; the page names the maturities and dates that were actually missing.

## 6. Historical tools
**Replay** adds cumulative changes since the start date to today's curve; holdings do not age.

**Simulation** buys hypothetical par Treasuries at that day's yield, values them daily at their true age, and acts on the first trading day of each month. Daily change is split in order into coupon income (accrual plus payments), time (value on yesterday's curve today, minus yesterday's value, minus accrual) and yields (the rest). Interest on cash and costs are separate. The residual is shown and should be zero. Returns are time-weighted. With reset "never", proceeds are reinvested when a bond matures and otherwise every 12 months.

**Early sale** prices a new par bond at the sale date on today's curve plus each past change over the same span. Coupons are held without interest.

| Event | Window |
|---|---|
| 1994 sell-off | 1994-02-03 to 1994-11-07 |
| 2000-2002 | 2000-03-24 to 2002-10-09 |
| 2008 crisis | 2008-09-12 to 2008-12-31 |
| Taper tantrum | 2013-05-21 to 2013-09-05 |
| COVID-19 | 2020-02-19 to 2020-03-23 |
| 2022 tightening | 2022-03-16 to 2022-10-24 |
| Regional banks | 2023-03-08 to 2023-03-24 |

These windows are a judgement: they start near the triggering event and end near the yield or equity extreme.

## 7. PCA
Eigen-decomposition of the covariance of daily changes at ten maturities. Signs: PC1 raises yields on average, PC2 raises long versus short, PC3 raises the middle versus the ends. A label is used only if loadings above 0.05 in size change sign 0, 1 or 2 times. Factor j's share of portfolio variance is λ_j(k′w_j)²/k′Σk.

## 8. Optimization
Holdings are dollar amounts, so DV01, income and scenario loss are linear and the problems are linear or convex quadratic (CVXPY, Clarabel). Existing bonds may be kept or sold. The purchase universe is par Treasuries from 6 months to 30 years. Small trading penalties break ties. Nothing is sold short, and the total value stays the same except when payments are funded.

**Lowest risk while keeping income.** With x the dollars in each instrument, d and c the DV01 and yearly coupon per dollar, and x₀ today's holdings: min d′x subject to c′x ≥ c′x₀, 1′x = 1′x₀, x ≥ 0, no more of a held bond than today, and any other constraints. Keeping today's portfolio always satisfies the goal's own constraints, so DV01 cannot rise unless another constraint forces it. Coupons are counted at each bond's yearly coupon rate. Cash earns nothing.

**A duration target and DV01.** DV01 = duration × value ÷ 10,000, and value is fixed. An exact duration therefore fixes DV01, and a goal of lowering DV01 has nothing left to do. The page drops its own default duration when the goal changes, asks before keeping one that was typed, and warns when an answer raises the figure its goal should lower.

**What each constraint costs.** Every constraint with a non-zero dual value that is not part of the goal is removed once and the problem solved again. The page shows that result next to the constraint. An answer with at least 99% in cash is called all cash and shown with the income lost and, if there was income, the same goal solved with today's income kept.

**When nothing fits.** Each constraint is left out in turn. If the others then have a solution, the constraint is named with the nearest number they allow (for example the highest possible income). If no single removal helps, all are listed together. Nothing is relaxed automatically.

**Precision.** The interior-point solution leaves up to about a hundred-thousandth of the total in every row. Positions at a limit are set exactly there and the rest move by the least-squares correction that restores the total and every limit in force.

## 9. Forward rates
Month-end continuously compounded forwards f(h, h+n) against the zero rate observed 12h months later. Newey-West standard errors use 12h − 1 lags. Mincer-Zarnowitz regression with a joint Wald test; Diebold-Mariano on squared errors against no change; an expanding-window regression that uses only outcomes known at each date.

## Model versions
The version is written in every exported file and report. It rises when a method changes a number.
- **1.2.0** (1 January 2027): new goal, lowest interest-rate risk while keeping current income. Proposed allocations keep the portfolio's value and every limit in force exactly; before, the solver's rounding could lose up to about a millionth of the value, $25 on a $39 million portfolio of 500 bonds.
- **1.1.0** (31 December 2026): the optimizer measures DV01 and duration with a parallel ±1 bp repricing and key-rate DV01 with 0.1 bp bumps, as the Portfolio Lab does. Before, it added up ten single-maturity ±1 bp bumps, which could differ in the fourth decimal.
- **1.0.0**: first public version.

## References
- Diebold, F. and Mariano, R. (1995). Comparing Predictive Accuracy. *Journal of Business & Economic Statistics* 13(3).
- Fritsch, F. and Carlson, R. (1980). Monotone Piecewise Cubic Interpolation. *SIAM Journal on Numerical Analysis* 17(2).
- Gürkaynak, R., Sack, B. and Wright, J. (2006). The U.S. Treasury Yield Curve: 1961 to the Present. FEDS 2006-28.
- Ledoit, O. and Wolf, M. (2004). A Well-Conditioned Estimator for Large-Dimensional Covariance Matrices. *Journal of Multivariate Analysis* 88(2).
- Litterman, R. and Scheinkman, J. (1991). Common Factors Affecting Bond Returns. *Journal of Fixed Income* 1(1).
- Nelson, C. and Siegel, A. (1987). Parsimonious Modeling of Yield Curves. *Journal of Business* 60(4).
- Newey, W. and West, K. (1987). A Simple, Positive Semi-definite, Heteroskedasticity and Autocorrelation Consistent Covariance Matrix. *Econometrica* 55(3).
- Svensson, L. (1994). Estimating and Interpreting Forward Interest Rates: Sweden 1992-1994. NBER Working Paper 4871.
- US Treasury, [Treasury Yield Curve Methodology](https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics/treasury-yield-curve-methodology).
