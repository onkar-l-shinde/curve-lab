# Limitations

**Data**
- Yields are end-of-day and indicative. They are not executable prices, and there is no intraday data.
- Treasury constant-maturity yields describe hypothetical par securities. An actual bond can trade away from the curve because of liquidity, specialness or coupon effects. Enter its market price to capture that gap as a constant spread.

**Scope**
- Fixed-rate and zero-coupon bonds only. No TIPS, floaters, callables, mortgages, credit risk, futures or currencies.
- Corporate bonds can be entered, but only their Treasury-rate risk is measured. Spreads stay constant in every scenario.

**Scenarios**
- Shocks are instantaneous. Losses exclude carry, taxes, bid-offer costs and forced-sale discounts.
- "Minimum statistical distance" depends on the covariance estimate and its window. It is not the most likely future.
- Historical frequency describes 1990 to today. Overlapping windows are not independent; the interval from non-overlapping windows is wide for that reason.
- Daily yield changes are scaled to longer horizons by assuming no serial correlation.

**Historical tools**
- The simulator buys hypothetical par bonds on the constant-maturity curve, not actual auctions. It reinvests at the curve without bid-offer cost unless one is entered.
- Replays apply past changes to today's yield level. The same change could mean something different at another level.

**Research**
- The 5-year, 5-year-ahead forward sample holds about six independent periods. Its p-values are fragile, even with Newey-West errors.
- Errors against forwards mix forecast error with term premium. They cannot be separated here.

**Validation**
- Agreement with QuantLib shows the formulas are implemented consistently. It does not show that the model suits a given decision.
- The GSW and TNC curves are also estimates, not ground truth.

**Operations**
- Rate limiting is per process and held in memory.
- On a free host, the first visit after a quiet period can take about a minute.

Educational use only. Not investment advice.
- The free host has a tenth of a processor. Large calculations take turns so the server stays within its memory, so they can take many seconds when several people use the site at once.
