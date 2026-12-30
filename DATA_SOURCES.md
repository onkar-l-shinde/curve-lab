# Data sources

All sources are public, free and need no key. The repository includes the processed files so the app starts without a download.

| Dataset | Publisher | Coverage in this release | Used for |
|---|---|---|---|
| [Daily Treasury Par Yield Curve Rates](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve) (XML feed) | US Treasury | 1990-01-02 to 2026-12-29, 9,253 days, up to 14 maturities | Every calculation |
| [GSW nominal yield curve](https://www.federalreserve.gov/data/nominal-yield-curve.htm) (`feds200628.csv`) | Federal Reserve Board | 1990-01-02 to 2026-12-24 | Validation only |
| Treasury Nominal Coupon-Issue (TNC) spot rates, month-end and monthly average | US Treasury | 2003-01 to 2026-11 | Validation only |
| [Target federal funds rate](https://www.federalreserve.gov/monetarypolicy/openmarket.htm) and [FOMC calendar](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm) | Federal Reserve Board | Rate changes from 2003-06-25, meetings from 2021 | Fed Policy page |

Exact URLs, retrieval times and quality results are in `data/metadata/provenance.json`.

## Cleaning

- One row, 2010-10-11, is removed because it has too few maturities. No other row is altered or filled.
- Checked on every refresh: duplicates, weekend dates, values out of range, daily moves over 100 bp and gaps over five days. None of these occur in this release.
- Known gaps: 20Y starts 1993-10-01; 30Y is missing from February 2002 to February 2006; 1M starts 2001-07-31; 2M, 4M and 1.5M start in 2018, 2022 and 2025. Dates without 30Y have no curve beyond their longest maturity.

## Refresh

The server checks for new Treasury data, Fed rate changes and meeting dates every six hours. The GitHub workflow `refresh-data.yml` does the same on weekday mornings and evenings, reruns validation and commits only if every check passes. By hand: `python -m backend.datafeed.ingest` (add `--full` to rebuild from 1990).

## Redistribution

- The Federal Reserve Board states that information on its site is in the public domain unless otherwise indicated, and asks to be credited ([disclaimer](https://www.federalreserve.gov/disclaimer.htm)).
- Treasury rate data is produced by a US federal agency. Works of the US government are not subject to US copyright (17 U.S.C. § 105). No reuse statement specific to these rate pages was found, so this rests on the general rule.
- FRED is deliberately not used, because its terms add conditions on redistribution.
- Neither the Treasury nor the Federal Reserve endorses this project. No seals or logos are used.
