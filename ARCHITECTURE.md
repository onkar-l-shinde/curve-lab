# Architecture

```
Browser (static Next.js export)  --JSON-->  FastAPI  -->  engine (pure Python)  -->  Parquet in memory
                                              ^ background refresh from home.treasury.gov
```

One process, one origin, one container.

| Decision | Reason |
|---|---|
| The hosted copy has no server: the same Python engine runs in the visitor's browser (Pyodide, in a worker) | Portfolios never leave the device, nothing sleeps, and any file host will do. The cost is a 36 MB download the first time a visitor uses their own numbers |
| Market pages and example portfolios load ready-made answers | They open at once, and work on devices that cannot run the engine |
| Locally, FastAPI serves the same pages and calls the same functions (`backend/api/calc.py`) | Quick to develop against, and the reference that the browser engine is tested against |
| All finance in Python, none in the browser | One engine for every page, both display modes, the PDF and the tests |
| Curves vectorised over dates and scenarios | About 8,000 historical windows are fully repriced in roughly 0.2 s, so linear approximations are unnecessary |
| Parquet and pandas, no DuckDB or PostgreSQL | About 9,000 rows by 14 columns fit in memory; there is no user data to store |
| Portfolio kept in browser memory | Saved to local storage only after opt-in. Requests carry holdings in POST bodies, never URLs |

## Layout

- `backend/datafeed`: download, validate, store, refresh
- `backend/curves`: bootstrap (`engine.py`), Nelson-Siegel and Svensson (`parametric.py`)
- `backend/pricing`, `backend/portfolios`: bond mathematics; `Book`, the repricing object every module uses
- `backend/stress_testing`, `historical`, `econometrics`, `optimization`, `validation`: one concern each
- `backend/api`: request limits (`models.py`), assembly (`service.py`), routes (`main.py`), PDF (`report.py`)
- `frontend/components/pages`: one file per tool

## Failure behaviour

A failed refresh leaves the last validated dataset in service, and the header says so. Datasets are written to a temporary file and swapped in. With no dataset the server refuses to start; it never substitutes synthetic data.

## Security

Strict request models with size limits, 256 KB body cap, per-address rate limit, Content Security Policy, no user-supplied URLs or paths, no access log in the container, and formula-injection protection on CSV export.
