# The models, explained

Plain explanations of what each model does, why it is used and where it fails. Formulas are in [METHODOLOGY.md](../METHODOLOGY.md).

**Yield curve bootstrap.** Treasury publishes the coupon at which a new bond of each maturity would be worth exactly 100. The bootstrap starts with the shortest and works outward: once earlier cash flows can be valued, only the final payment is unknown, so its discount factor can be solved. *Weakness:* maturities between published points depend on the interpolation method.

**Nelson-Siegel and Svensson.** These describe a whole curve with four or six numbers: a long-run level, a slope and one or two humps. They are easy to interpret but do not hit every observed yield, so the app shows them for comparison and never prices with them.

**Bond pricing and yield.** A price is the sum of discounted payments. Yield is the single rate that reproduces the price. *Weakness:* yield assumes one rate for every date, which is why it can mislead when comparing different coupons.

**Duration, convexity and DV01.** Duration says roughly what percentage a bond loses for a one-point rise in yield. Convexity corrects for the curve in that relationship. DV01 is the same idea in dollars per basis point. *Weakness:* good for small moves; in the 2022 case study, duration alone overstated losses by 14% to 19%.

**Key-rate duration.** Splits DV01 by maturity, showing which part of the curve matters. Two portfolios with the same duration can react very differently to a twist.

**Z-spread.** The constant added to the Treasury curve that makes the model match a market price. It holds everything the curve does not explain. *Weakness:* it is held fixed in scenarios.

**Historical VaR and expected shortfall.** Every past yield change is applied to today's holdings. VaR is the loss exceeded in 1% of cases; expected shortfall is the average loss in those cases. *Weakness:* limited to what has happened since 1990.

**Reverse stress test.** Starts from a loss and solves for the move. Simple shapes need one number to be found. The minimum-distance version searches over ten maturities at once for the move that is least unusual, given how yields have moved together. *Weakness:* "unusual" is defined by the chosen history.

**Principal component analysis.** Finds the few patterns that explain most curve movement. Over the last five years, three patterns explain about 96% of it, usually called level, slope and curvature. *Weakness:* the patterns shift over time and carry no economic cause.

**Historical simulation.** Buys and holds hypothetical Treasuries through real yield history, revaluing daily. The gain is split into coupons, the passage of time, yield changes, cash interest and costs, and the parts add up to the total. *Weakness:* it uses constant-maturity bonds, not actual auctions.

**Early-sale analysis.** Prices a bond on a future sale date under every past curve change of the same length. It shows why a bond that repays in full can still lose money if sold early.

**Portfolio optimization.** Finds holdings that meet a goal within limits. The problems are convex, so the solver finds the best objective value or reports which constraints conflict. Each constraint that shaped the answer is shown with the result without it, and an answer that raises the risk its goal should lower is flagged. *Weakness:* the answer is only as good as the goal, and costs are excluded.

**Forward-rate tests.** Compare what the curve implied with what happened. Mincer-Zarnowitz asks whether forwards are unbiased; Diebold-Mariano asks whether they beat a "no change" forecast. *Weakness:* long horizons leave very few independent periods.
