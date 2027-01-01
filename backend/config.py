"""Paths and settings. Everything configurable comes from environment variables."""
import os
from pathlib import Path

MODEL_VERSION = "1.1.0"  # raise when a method changes a number; METHODOLOGY.md lists what changed
ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.getenv("CURVELAB_DATA_DIR", ROOT / "data"))
RAW, PROCESSED, META = DATA / "raw", DATA / "processed", DATA / "metadata"
STATIC = Path(os.getenv("CURVELAB_STATIC_DIR", ROOT / "frontend" / "out"))
AUTO_REFRESH = os.getenv("CURVELAB_AUTO_REFRESH", "1") == "1"
REFRESH_HOURS = float(os.getenv("CURVELAB_REFRESH_HOURS", "6"))
RATE_LIMIT_PER_MIN = int(os.getenv("CURVELAB_RATE_LIMIT_PER_MIN", "240"))
MAX_HOLDINGS = 500  # positions in one portfolio; the same number as MAX_ROWS in frontend/lib/lots.ts
MAX_HEAVY = int(os.getenv("CURVELAB_MAX_HEAVY", "1"))  # large calculations allowed at the same time
# "live" recomputes validation when data changes; "cached" serves the saved run (small servers).
VALIDATION_MODE = os.getenv("CURVELAB_VALIDATION", "live")
USER_AGENT = "Mozilla/5.0 (compatible; CurveLab-data-refresh)"

# Published Treasury constant-maturity tenors: XML field -> (label, years)
TENORS = {
    "BC_1MONTH": ("1M", 1 / 12), "BC_1_5MONTH": ("1.5M", 1.5 / 12), "BC_2MONTH": ("2M", 2 / 12),
    "BC_3MONTH": ("3M", 0.25), "BC_4MONTH": ("4M", 4 / 12), "BC_6MONTH": ("6M", 0.5),
    "BC_1YEAR": ("1Y", 1.0), "BC_2YEAR": ("2Y", 2.0), "BC_3YEAR": ("3Y", 3.0),
    "BC_5YEAR": ("5Y", 5.0), "BC_7YEAR": ("7Y", 7.0), "BC_10YEAR": ("10Y", 10.0),
    "BC_20YEAR": ("20Y", 20.0), "BC_30YEAR": ("30Y", 30.0),
}
LABELS = [v[0] for v in TENORS.values()]
YEARS = {v[0]: v[1] for v in TENORS.values()}
KEY = ["3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]  # shock / risk-factor tenors
KEY_T = [YEARS[k] for k in KEY]
