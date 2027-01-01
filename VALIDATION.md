# Validation

Generated from the run stored in `data/processed/validation.json`, on data through 2026-12-29. The app shows the same checks under **Check the Math**. To recompute: `python -m backend.validation.checks`.

## What agreement means here

- **Exact checks** (par repricing, identities, QuantLib) should hold to rounding error. They test the implementation.
- **Comparisons with other curves** should be close but not equal. They use different bonds and smoothing, so they test plausibility.

## 1. Par bonds reprice to 100

100,510 published yields were repriced on their own bootstrapped curves. The largest error is 5.7e-14 per 100 of face (tolerance 1e-08).

## 2. QuantLib 1.44.1, 108 bonds

| Measure | Largest difference | Tolerance |
|---|---|---|
| Dirty price | 6.4e-13 | 1e-08 |
| Accrued interest | 1.1e-14 | 1e-08 |
| Macaulay duration | 6.4e-14 | 1e-08 |
| Modified duration | 6.4e-14 | 1e-08 |
| Convexity | 2.4e-12 | 1e-06 |
| Yield, bp | 2.6e-11 | 1e-06 |

## 3. Federal Reserve GSW zero curve

9,231 days, 1990-01-02 to 2026-12-24. Differences are Curve Lab minus GSW, in basis points, on continuously compounded zero rates.

| Maturity | Mean absolute | RMSE | Bias | Largest | Days |
|---|---|---|---|---|---|
| 1Y | 7.24 | 10.05 | -6.06 | 55.78 | 9,231 |
| 2Y | 2.75 | 4.06 | -1.52 | 28.47 | 9,231 |
| 3Y | 3.52 | 5.01 | -2.65 | 31.38 | 9,231 |
| 5Y | 3.42 | 4.81 | -2.78 | 27.49 | 9,231 |
| 7Y | 4.00 | 7.09 | -2.84 | 54.36 | 9,231 |
| 10Y | 13.49 | 17.97 | -13.39 | 70.71 | 9,231 |
| 15Y | 13.00 | 16.80 | -12.61 | 73.15 | 9,231 |
| 20Y | 7.75 | 10.18 | -1.86 | 44.03 | 9,231 |
| 30Y | 17.08 | 22.39 | -8.61 | 95.51 | 8,237 |
| **All** | **7.92** | 12.42 | -5.78 | 95.51 | |
| Latest 250 days | 4.19 | 5.55 | -2.18 | 27.77 | |

**Why 10Y differs by 13 bp.** The gap could come from the inputs or from the method. To separate them, GSW's own par yields were run through this bootstrap and compared with GSW's own zero rates. Almost none of the gap remains, so it comes from the inputs. A likely reason is that Treasury's curve is anchored on recently issued bonds, which tend to trade at a premium, while GSW excludes them.

| Maturity | Par-yield input gap (mean abs., bp) | Method gap (mean abs., bp) | Method gap (largest, bp) |
|---|---|---|---|
| 1Y | 7.36 | 0.152 | 2.88 |
| 2Y | 2.85 | 0.031 | 0.66 |
| 3Y | 3.57 | 0.023 | 0.28 |
| 5Y | 3.42 | 0.015 | 0.16 |
| 7Y | 3.73 | 0.014 | 0.55 |
| 10Y | 11.63 | 0.056 | 0.74 |
| 20Y | 5.27 | 0.603 | 7.72 |
| 30Y | 8.99 | 0.651 | 8.90 |

## 4. Treasury TNC spot curve

| Series | Months | Mean absolute, bp | RMSE | Bias | Largest |
|---|---|---|---|---|---|
| Month-end, 2003-01 to 2026-11 | 287 | 4.61 | 7.46 | -2.58 | 73.88 |
| Monthly average, 2003-01 to 2026-11 | 287 | 4.41 | 7.18 | -2.48 | 70.26 |

## 5. Internal identities

| Check | Error | Tolerance | Unit |
|---|---|---|---|
| Price falls as yield rises (largest step, must be negative) | 0.0e+00 | 0 | - |
| Yield recovered from price | 7.8e-12 | 1e-06 | bp |
| Modified duration vs finite difference | 1.1e-06 | 0.0001 | years |
| Convexity vs finite difference | 5.6e-06 | 0.01 | - |
| DV01 vs 1bp repricing | 1.1e-08 | 1e-06 | per 100 face |
| Discount factors positive on every date (count of violations) | 0.0e+00 | 0 | - |
| Forward / spot identity | 0.0e+00 | 1e-12 | - |
| Zero rate reconstructs discount factor | 1.4e-15 | 1e-12 | - |
| Integral of instantaneous forward vs -ln DF(10) | 1.1e-16 | 1e-07 | - |
| Key-rate DV01s sum to parallel DV01 (relative) | 4.2e-06 | 0.0001 | - |
| Portfolio value equals sum of independent bond values | 5.8e-11 | 1e-06 | $ |
| Reverse stress: worst gap between achieved and target loss | 4.2e-09 | 0.01 | $ |
| PCA factors rebuild the covariance matrix | 1.1e-13 | 1e-09 | bp² |
| Simulation: attribution adds up to total gain | 4.0e-11 | 0.01 | $ |

One finding is worth recording. With 1 bp bumps, key-rate DV01s missed the parallel DV01 by about 6e-4, above the 1e-4 tolerance. The gap shrank with the square of the bump, which identified it as curvature in the PCHIP interpolation. The bump was reduced to 0.1 bp; the tolerance was not changed.

## 6. Reference bond

$10,000 face, 4% semiannual coupon, 10 years: $10,858.43 at 3%, $10,000.00 at 4% and $9,220.54 at 5%. Checked against the closed-form annuity formula.

## 7. Automated tests

| Suite | Tests | Result |
|---|---|---|
| Pricing, curves and data, portfolio risk, Fed data | 57 | Pass |
| Reverse stress and API | 19 | Pass |
| Consistency between pages, reports and explanations | 15 | Pass |
| Hedging and optimization | 78 | Pass |
| Frontend (import rules, repeated securities, limits, long lists, formatting, file descriptions, loss to test, constraints and result explanations) | 56 | Pass |
| Browser, Microsoft Edge | 63, and 6 more on the hosted copy | Pass |
| Browser, Firefox | 63 | Pass |
| Browser, WebKit (Safari's engine) | 63 | Pass |

Run locally on Windows on 2027-01-01. The consistency tests check that the optimizer and the Portfolio Lab report the same DV01, duration and key-rate risk, that the distance shown follows from the solver run used, and that skipped windows name the yield that was really missing. The optimization tests solve the income-keeping goal again with a different method (simplex) for nine portfolios, price a proposed allocation from scratch in the Portfolio Lab, and cover impossible constraints, zero-coupon bonds, a single bond and 500 bonds. Browser tests check that Standard and Advanced differ on all twelve pages, cover each at phone width, and fail on any script error or failed request. Safari on a real Apple device was not tested.

## Not validated

- Prices of actual traded Treasuries.
- Whether the minimum-distance scenario has any forecasting value. No claim is made that it does.
- Behaviour under many simultaneous users.
