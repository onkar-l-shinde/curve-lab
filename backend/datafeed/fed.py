"""Federal Reserve policy: target-rate changes and FOMC meeting dates, from the Board's own public pages."""
from __future__ import annotations

import datetime as dt
import html
import json
import re

from backend.config import PROCESSED

RATES = "https://www.federalreserve.gov/monetarypolicy/openmarket.htm"
CALENDAR = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
FILE = PROCESSED / "fed.json"


class FedFormatError(RuntimeError):
    """The page no longer looks as expected. The saved copy stays in use."""


def _text(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).replace("\u2013", "-").strip()


def parse_rates(page: str) -> list[dict]:
    """Rate changes, oldest first. Dates are the ones the Board lists; levels are percent."""
    out = []
    parts = re.split(r"<h4[^>]*>\s*(\d{4})\s*</h4>", page)
    for year, body in zip(parts[1::2], parts[2::2]):
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", body, re.S):
            c = [_text(x) for x in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
            if len(c) != 4:
                continue
            d = re.match(r"([A-Za-z]{3})[a-z]*\.? (\d{1,2})", c[0])
            v = re.fullmatch(r"(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?", c[3])
            if not d or not v:
                raise FedFormatError(f"unreadable rate row {c}")
            lo, hi = float(v[1]), float(v[2] or v[1])
            out.append({"date": dt.date(int(year), MONTHS.index(d[1].lower()) + 1, int(d[2])).isoformat(), "low": lo, "high": hi})
    out.sort(key=lambda r: r["date"])
    out = [r for i, r in enumerate(out) if i == 0 or (r["low"], r["high"]) != (out[i - 1]["low"], out[i - 1]["high"])]
    if len(out) < 20:
        raise FedFormatError(f"only {len(out)} rate changes found")
    for a, b in zip([None] + out, out):
        b["change_bp"] = None if a is None else round((b["high"] - a["high"]) * 100)
        if not (0 <= b["low"] <= b["high"] <= b["low"] + 0.25 <= 25) or (a and abs(b["change_bp"]) > 150):
            raise FedFormatError(f"implausible rate {b}")
    return out


def parse_meetings(page: str) -> list[dict]:
    """Meetings, oldest first. `end` is the decision day."""
    out = []
    parts = re.split(r"(\d{4}) FOMC Meetings</a>", page)
    for year, body in zip(parts[1::2], parts[2::2]):
        for m, d in re.findall(r'fomc-meeting__month[^>]*>(.*?)</div>\s*<div class="[^"]*fomc-meeting__date[^>]*>(.*?)</div>', body, re.S):
            m, d = _text(m), _text(d)
            if re.search(r"notation|cancel", d, re.I):
                continue
            days = re.match(r"(\d{1,2})(?:\s*-\s*(\d{1,2}))?", d)
            names = [MONTHS.index(x[:3].lower()) + 1 for x in re.split(r"\s*/\s*", m) if x[:3].lower() in MONTHS]
            if not days or not names:
                raise FedFormatError(f"unreadable meeting {m!r} {d!r}")
            start = dt.date(int(year), names[0], int(days[1]))
            end = dt.date(int(year), names[-1], int(days[2] or days[1]))
            if not 0 <= (end - start).days <= 4:
                raise FedFormatError(f"implausible meeting {m!r} {d!r}")
            out.append({"start": start.isoformat(), "end": end.isoformat(), "projections": "*" in d, "scheduled": "unscheduled" not in d.lower()})
    out = sorted({r["end"]: r for r in out}.values(), key=lambda r: r["end"])
    if len(out) < 16:
        raise FedFormatError(f"only {len(out)} meetings found")
    return out


def refresh_fed() -> dict:
    from .ingest import _meta, fetch, now
    get = lambda u: fetch(u).decode("utf-8", "replace")
    new = {"changes": parse_rates(get(RATES)), "meetings": parse_meetings(get(CALENDAR))}
    old = load_fed()
    if old and new["changes"][-1]["date"] < old["changes"][-1]["date"]:
        raise FedFormatError("the page lists fewer rate changes than the saved copy")
    if old:  # the calendar page drops old years; keep the meetings already collected
        first = new["meetings"][0]["end"]
        new["meetings"] = [m for m in old["meetings"] if m["end"] < first] + new["meetings"]
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(new, indent=1), encoding="utf8")
    tmp.replace(FILE)
    _meta("fed_policy", {"source": "Federal Reserve Board, target federal funds rate and FOMC calendar", "url": RATES, "retrieved_at": now(),
                         "first": new["changes"][0]["date"], "last": new["changes"][-1]["date"], "rows": len(new["changes"]), "units": "percent"})
    return new


def load_fed() -> dict | None:
    return json.loads(FILE.read_text(encoding="utf8")) if FILE.exists() else None


def policy(st, today: dt.date | None = None) -> dict:
    """What the app shows: current target, next meeting, and how yields moved on each decision day."""
    f = st.fed
    # Washington date, so a decision day does not start early or late for the server's time zone.
    today = today or (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)).date()
    iso = today.isoformat()
    past = [m for m in f["meetings"] if m["end"] <= iso]
    rows = []
    i2, i10 = st.par.columns.get_loc("2Y"), st.par.columns.get_loc("10Y")
    y = st.par.to_numpy()
    for m in past:
        d = dt.date.fromisoformat(m["end"])
        # The Board dates a change on the decision day or the next business day.
        hit = next((c for c in f["changes"] if d <= dt.date.fromisoformat(c["date"]) <= d + dt.timedelta(days=4)), None)
        level = hit or next((c for c in reversed(f["changes"]) if c["date"] <= m["end"]), None)
        k = st.dates.searchsorted(str(d))
        seen = 0 < k < len(st.dates) and st.dates[k].date() == d
        move = lambda j: round(float(y[k, j] - y[k - 1, j]) * 100, 1) if seen else None
        rows.append({**m, "change_bp": hit["change_bp"] if hit else 0, "low": level["low"], "high": level["high"],
                     # Right after a meeting, silence on the rates page may only mean it is not updated yet.
                     "pending": hit is None and (today - d).days < 3, "y2_bp": move(i2), "y10_bp": move(i10)})
    nxt = next((m for m in f["meetings"] if m["end"] > iso and m["scheduled"]), None) if not rows or not rows[-1]["pending"] or rows[-1]["end"] != iso else rows[-1]
    return {"current": f["changes"][-1], "previous": f["changes"][-2], "changes": f["changes"], "meetings": rows[::-1],
            "next": nxt and {**{k: nxt[k] for k in ("start", "end", "projections")}, "days": (dt.date.fromisoformat(nxt["end"]) - today).days},
            "upcoming": [m for m in f["meetings"] if m["end"] > iso], "retrieved_at": st.meta.get("fed_policy", {}).get("retrieved_at"), "refresh_error": st.fed_error is not None,
            "sources": {"rates": RATES, "calendar": CALENDAR}}
