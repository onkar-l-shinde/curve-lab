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

**Hedging and optimization**
- Keeping current income counts a year of coupons at today's rates. The lowest-risk way to earn it is often six-month Treasuries, whose income is only fixed until they mature. The page shows how long the income is fixed for and how the average yield changes.
- New bonds are hypothetical Treasuries at par from 6 months to 30 years. Trading costs, taxes and minimum sizes are left out, and a bond already held can be kept or sold but not added to.
- Cash is assumed to earn nothing. A real money-market balance would earn interest.
- The target duration is exact, not a range.
- The PDF report covers the portfolio as it is. A proposed allocation is exported as CSV.

**Research**
- The 5-year, 5-year-ahead forward sample holds about six independent periods. Its p-values are fragile, even with Newey-West errors.
- Errors against forwards mix forecast error with term premium. They cannot be separated here.

**Validation**
- Agreement with QuantLib shows the formulas are implemented consistently. It does not show that the model suits a given decision.
- The GSW and TNC curves are also estimates, not ground truth.

**Operations**
- Rate limiting is per process and held in memory.
- A portfolio holds up to 500 positions. Above 50, lists are shown 50 at a time with a search; charts with a bar for each bond draw the 20 largest and state the total of the others, and their tables and CSV files keep every bond. Repeated securities are combined, kept as numbered lots or ignored, as the visitor chooses.
- The first calculation with your own numbers downloads about 36 MB. On computers with a fast connection this starts quietly a few seconds after a tool opens; on phones and with data saver on, only once a field is used. It then takes a while to start (15 to 25 seconds on the development laptop, not counting the download). Old phones may not have enough memory; the market pages and example portfolios still work there.
- The hosted copy uses slightly different library versions from the local one, because it is limited to those built for browsers. A test compares both on 24 calculations before each publish.

Educational use only. Not investment advice.
