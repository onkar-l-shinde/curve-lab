# Launch material

Every figure comes from the app on data through 2026-12-29. Recompute them with `python -m scripts.case_studies`; they will change as new data arrives. Post only what you can explain in your own words.

## LinkedIn post

> Most bond calculators ask: "What if rates rise 1%?"
>
> I wanted the opposite question answered: "What would have to happen for me to lose $10,000?"
>
> So I built Curve Lab, a free fixed income risk tool on US Treasury data back to 1990. You enter a loss. It finds the yield-curve moves that would cause it, then checks whether anything similar has happened.
>
> One example: a hypothetical $100,578 portfolio of long Treasuries.
> - Rates rising 0.87 points at every maturity would cost $10,000.
> - Of 8,213 past 20-day windows, 2 had moves that large for this portfolio.
> - The worst began on December 30, 2008, not in 2022.
>
> It also prices bonds, replays past rate shocks and tests whether forward rates predict anything. Its results are checked against QuantLib and the Federal Reserve's own curve, and the gaps are published.
>
> No login. No API key. Code and limitations are open.
>
> https://curve-lab.app
>
> What would you want to see it break on?

Attach `docs/screenshots/research-graphic.png` or `reverse.png`.

## Technical post

> Reverse stress testing as an optimization problem:
>
> min ΔyᵀΣ⁻¹Δy subject to loss(Δy) ≥ L
>
> The loss is full repricing: shock par yields at ten maturities, re-bootstrap, revalue every cash flow. Σ is a Ledoit-Wolf covariance of daily yield changes. Whitening the problem turns the objective into |x|², and SLSQP starts from several points.
>
> For a 12.3-year-duration Treasury portfolio and a 10% loss over 20 days, a parallel shift needs +88 bp, at distance 6.5. The optimizer reaches the same loss at distance 3.5, with +72 bp at 2Y, +93 at 10Y and +86 at 30Y.
>
> The debugging lesson: key-rate DV01s missed the parallel DV01 by 6e-4. The error shrank with the bump squared, so it was interpolation curvature, not a bug. I made the bump smaller and left the tolerance alone.
>
> Try it: https://curve-lab.app. Code, maths and validation: https://github.com/onkar-l-shinde/curve-lab

## Post for a general audience

> "Government bonds are safe."
>
> They are, if you hold them until they mature. Sell early and it depends on interest rates.
>
> I tested it. Take a 30-year Treasury bought today and sold after two years. Using every two-year change in rates since 1990, it would have returned less than you paid 15% of the time. The worst case turned $100,000 into $77,645, coupons included. A two-year Treasury held to maturity had no such risk.
>
> History is not a forecast, and those periods overlap a lot. But the trade-off is real, and you can try your own numbers: https://curve-lab.app

## 60-second demo script

| Time | On screen | Say |
|---|---|---|
| 0-8 s | Overview | "Most tools ask what happens if rates move. This one asks what it would take to lose a given amount." |
| 8-20 s | Choose the long-duration demo, select Dollars, enter $10,000, Calculate | "This hypothetical portfolio is worth about $100,000. A rise of 87 basis points everywhere loses ten thousand." |
| 20-35 s | Open every scenario; select Least unusual combination | "Curves rarely move in parallel. This is the least unusual combination of moves that causes the same loss, given how yields have moved together." |
| 35-45 s | Historical matches; Replay | "Since 1990, two 20-day windows would have done it. I can replay either one, day by day." |
| 45-54 s | Check the Math | "The bond maths matches QuantLib. The curve is compared with the Federal Reserve's, and the differences are shown." |
| 54-60 s | Overview with address | "Free, no login. The link is below." |

## Case study 1: What breaks a long Treasury portfolio?

**Question.** What moves would cost a hypothetical long-duration portfolio 10% within 20 trading days, and has it happened?

**Setup.** Value $100,578; effective duration 12.32 years. Target loss $10,058. Curve of 2026-12-29. Covariance from the last five years.

| Scenario | 2Y | 10Y | 30Y | Distance |
|---|---|---|---|---|
| Parallel | +88 bp | +88 bp | +88 bp | 6.5 |
| Steepening | -32 bp | +40 bp | +104 bp | 10.5 |
| Belly rise | +410 bp | +362 bp | 0 bp | 44.1 |
| Minimum distance | +72 bp | +93 bp | +86 bp | 3.5 |
| Flattening | - | - | - | Cannot cause this loss |

**Result.** 2 of 8,213 overlapping windows reached the loss: 2001-11-07 to 2001-12-07 ($10,126) and 2008-12-30 to 2009-01-29 ($10,894). Both were separate episodes. The non-overlapping sample gives a 95% interval of 0.04% to 1.37%.

**Reading.** Flattening helps this portfolio, so a scenario set built only from parallel shifts would miss that its risk is mainly in long yields. Both breaches were rebounds in long yields during recessions, not hiking cycles.

**Caveat.** Two events cannot support a probability estimate. The distances depend on the five-year window.

## Case study 2: How wrong is duration in a large move?

**Question.** If the curve change from 2022-03-16 to 2022-10-24 hit today's portfolios at once, how far off would a duration estimate be?

The 2Y rose 255 bp, the 10Y 206 bp and the 30Y 194 bp.

| | Long duration | Diversified |
|---|---|---|
| Value today | $100,578 | $100,374 |
| Full repricing | **-$20,675 (-20.6%)** | **-$11,895 (-11.9%)** |
| Key-rate duration only | -$24,687 | -$13,575 |
| Overstatement | 19% | 14% |
| Parallel shift equal to the 2Y move | -$25,383 | -$14,097 |
| Parallel shift equal to the 10Y move | -$21,338 | -$11,731 |

**Reading.** For a 200 bp move, ignoring convexity overstated the loss by 14% to 19%. Choosing the wrong maturity to describe the move was just as costly: using the 2Y change overstated the loss by 19% to 23%.

**Caveat.** This applies the whole change instantly to today's yields. It excludes seven months of coupons, so it is not what an investor earned in 2022.

## Case study 3: Do forward rates predict future rates?

**Question.** Did the rates implied by the curve forecast better than assuming no change?

**Setup.** Month-end forwards from 1990. Newey-West errors allow for overlap.

| Forward | Forecasts | Independent periods | Average error | RMSE, forward | RMSE, no change | Diebold-Mariano p | Right direction |
|---|---|---|---|---|---|---|---|
| 1-year rate, 1 year ahead | 432 | 36 | -0.56 pp | 1.49 | 1.36 | 0.26 | 55% |
| 1-year rate, 2 years ahead | 420 | 17 | -0.95 pp | 2.22 | 2.15 | 0.64 | 57% |
| 5-year rate, 5 years ahead | 384 | 6 | -1.60 pp | 2.32 | 1.80 | 0.03 | 40% |

**Reading.** Forwards were too high on average at every horizon, and never beat "no change". Only the longest horizon shows a statistically significant difference, and it rests on about six independent periods.

**Caveat.** This does not show that markets are irrational. A forward includes compensation for risk, and most of the sample is a long decline in rates.

## Resume bullets

- Built a full-stack fixed income risk platform (Python, FastAPI, Next.js) that bootstraps Treasury curves for 9,253 trading days since 1990 and fully reprices a portfolio over 8,213 historical windows in about 0.2 seconds.
- Designed a reverse stress-testing engine that finds the statistically least unusual yield-curve move causing a chosen loss, using constrained optimization with a Ledoit-Wolf covariance.
- Validated bond analytics against QuantLib (differences under 1e-10) and zero curves against the Federal Reserve's (7.9 bp mean absolute difference, traced to input securities, not method).

## Portfolio description

**Curve Lab** is a web application for understanding interest-rate risk. Enter a loss, and it works out which yield-curve moves would cause it and whether history contains anything similar. It also covers curve construction, bond pricing, portfolio risk, historical simulation, factor attribution, optimization and forward-rate research. It runs on official US Treasury data, with no login, and publishes its own validation results and limitations.

*Python, FastAPI, NumPy, SciPy, statsmodels, CVXPY, Next.js, TypeScript, ECharts*

## Interview questions to prepare

1. **Why bootstrap par yields instead of using them as discount rates?** A par yield is an average over all of a bond's cash flows. Discounting one cash flow needs the zero rate for that date.
2. **Why PCHIP and not a cubic spline?** It does not overshoot between points, so it avoids spurious oscillation. The cost is less smooth forwards.
3. **Why is DV01 different from duration?** DV01 is dollars per basis point. Duration is the percentage sensitivity. Effective duration = 10,000 × DV01 / value.
4. **Why use Mahalanobis distance?** A 50 bp parallel move and a 50 bp twist are not equally unusual. The covariance puts moves on a common scale.
5. **Why shrink the covariance?** Nearby maturities are almost collinear, so the inverse amplifies noise. Shrinkage stabilizes it.
6. **Is the minimum-distance scenario the most likely one?** Only under a Gaussian model with this covariance, and only approximately. Fat tails and regime changes break it.
7. **Why not quote 2/8,213 as a probability?** The windows overlap and the sample is one history. There are 411 non-overlapping windows.
8. **Why does your 10Y zero differ from the Fed's by 13 bp?** The inputs differ. Putting the Fed's par yields through my bootstrap leaves a gap of 0.06 bp.
9. **What does a Z-spread assume in a stress test?** That liquidity and credit compensation stay fixed. In a real crisis they would not.
10. **Why use Newey-West with 59 lags for the 5y5y test?** Monthly forecasts five years ahead overlap for 59 months, so their errors are correlated.
11. **Why can't flattening hurt the long portfolio?** Long yields fall in that shape, and nearly all of its rate sensitivity is there.
12. **What would you add next?** Actual auctioned bonds, futures hedging with cheapest-to-deliver, and regime-dependent covariance.

## Screenshots to use

| File | Use |
|---|---|
| `reverse.png` | Main image: the feature that sets the project apart |
| `research-graphic.png` | LinkedIn attachment |
| `overview.png` | README and portfolio cover |
| `validation.png` | Technical audiences |
| `simulator.png` | General audiences |
| `mobile-overview.png` | Shows it works on a phone |
