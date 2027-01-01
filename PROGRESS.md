# Progress

**2026-12-31. Live at https://curve-lab.app.** What remains is in [TASKS.md](TASKS.md).

## State
- Twelve pages running on one Python engine and official data, refreshed on weekdays.
- All backend, frontend and browser tests pass (counts in [VALIDATION.md](VALIDATION.md)).
- Published on GitHub Pages. GitHub builds, tests and publishes the site after every push and data refresh.
- The container is optional. CI builds it and starts it with a 512 MB memory limit.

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
- Old results stayed readable under a new portfolio's name while it was being calculated. Results now know which portfolio they belong to, and a test reads every painted frame.
- The report replaced an impossible loss target without saying so. It now asks first.
- The 10Y gap to the Federal Reserve curve was traced to input securities.
