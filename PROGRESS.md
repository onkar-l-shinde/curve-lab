# Progress

**2026-12-29. Working locally, tested, not deployed.** What remains is in [TASKS.md](TASKS.md).

## State
- Twelve pages running on one Python engine and official data through 2026-12-29.
- All backend, frontend and browser tests pass (counts in [VALIDATION.md](VALIDATION.md)).
- Container and CI files are written but have never run: Docker was not available.

## Decisions worth remembering
- The hosted site is plain files; the Python engine runs in the visitor's browser. FastAPI serves the same code locally.
- No database: no user data is stored.
- FRED was left out because of its redistribution terms.
- Key-rate bump is 0.1 bp to keep interpolation curvature out of the sum check.
- Large libraries load on first use, and validation can be served from file, to fit 512 MB hosts.

## Problems found by testing
- Extreme twists can imply a curve with no positive discount function. These are now rejected.
- The Export menu closed before a click registered in Safari. Fixed.
- Standard and Advanced looked the same on several pages. They now differ on every page, and a test enforces it.
- Excel files that mark cells as numbers lost their date and percent formats on import. Fixed.
- The Content Security Policy blocked chart image downloads. Fixed.
- The 10Y gap to the Federal Reserve curve was traced to input securities.
