# Curve Lab

**Fixed income analytics and risk intelligence.** Understand the yield curve. Price the risk. Discover your exposure.

Most bond calculators ask for a market move and return a loss. Curve Lab also works backwards: enter a loss, and it finds the yield-curve moves that would cause it, then checks whether anything like them has happened since 1990.

![Overview](docs/screenshots/overview.png)

**Live site:** https://curve-lab.app

## What it does

| Tool | Answers |
|---|---|
| Yield Curves | What are par, zero, forward and discount curves on any trading day since 1990? |
| Bond Pricer | What is this bond worth, and how does it react to rates? |
| Portfolio Lab | What are my value, income, duration, DV01, VaR and concentration? Excel and CSV import with repeated-security checks, CSV export |
| **Reverse Stress Test** | What would make me lose $X? Parallel, twist, belly and minimum-statistical-distance scenarios, with historical matches |
| Historical Simulator | How would 1994, 2008, 2013 or 2022 hit me? How would a strategy have done? What if I sell early? |
| Risk Attribution | How much of my risk is level, slope or curvature (PCA)? |
| Hedging & Optimization | How can I reach a target duration, cut risk with or without keeping my income, or fund payments? |
| Forward Rate Research | Do forward rates predict future rates? |
| Check the Math | Live comparison with the Federal Reserve, Treasury TNC and QuantLib |

No login, no API keys, no paid data. Standard shows plain answers; Advanced adds the full analysis on every page. Both use the same calculations.

![Reverse stress test](docs/screenshots/reverse.png)

## Run it

Needs Python 3.12+ and Node 20.9+. The validated dataset is included. Setup downloads the libraries and takes several minutes.

```bash
python scripts/setup.py
python scripts/start.py      # http://127.0.0.1:8000
```

With Docker: `docker compose up --build`. For frontend work, also run `npm run dev` in `frontend/` (port 3000, proxies the API). API reference: `/api/docs`.

## Test it

```bash
python -m pytest                               # engine and API
python -m pytest -o addopts= tests/e2e         # browser tests; start the server first
cd frontend && npm test                        # import rules and formatting
```

## Validation summary

Data through 2026-12-29. Full tables and caveats are in [VALIDATION.md](VALIDATION.md).

- Bond prices, accrued interest, durations, convexities and yields match QuantLib to better than 1e-10 on 108 cases.
- Zero rates differ from the Fed's independent curve by 7.9 bp on average since 1990, and 4.2 bp over the latest 250 days.
- That gap comes from different input bonds. Feeding the Fed's own par yields through this bootstrap reproduces its zero rates to 0.01-0.65 bp on average, depending on maturity.

## Stack

Next.js, React, TypeScript, Tailwind and ECharts, exported as static files. The engine is Python (NumPy, SciPy, pandas, statsmodels, CVXPY). On the hosted site it runs in the visitor's browser through Pyodide, so there is no server and portfolios stay on the device; locally, FastAPI serves it. Data is Parquet. Reasons are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Data

US Treasury par yields and TNC spot rates; Federal Reserve GSW curve, target rate and meeting calendar. See [DATA_SOURCES.md](DATA_SOURCES.md).

## Limitations

End-of-day data, Treasury rate risk only, instant shocks, no liquidity or tax effects. Read [LIMITATIONS.md](LIMITATIONS.md) before relying on a number. Educational use; not investment advice.

## Possible next steps

Actual auctioned securities from Fiscal Data, TIPS, Treasury futures hedging with cheapest-to-deliver, and regime-dependent covariance.

## Licence

The code is under the [MIT Licence](LICENSE). Data and third-party libraries keep their own terms; see [DATA_SOURCES.md](DATA_SOURCES.md) for the data.

## How it was made

Built with AI assistance.
