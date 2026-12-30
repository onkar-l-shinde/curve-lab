import datetime as dt
from types import SimpleNamespace

import pytest

from backend.datafeed import fed


def row(d, level):
    return f"<tr><td>{d}</td><td>25</td><td>0</td><td>{level}</td></tr>"


def rates_page(extra=""):
    years = "".join(f"<h4>{2000 + i}</h4><table>{row('March 5', f'{1 + i * .25:.2f}-{1.25 + i * .25:.2f}')}</table>" for i in range(20))
    return years + extra


def meeting(m, d):
    return f'<div class="fomc-meeting__month x"><strong>{m}</strong></div>\n<div class="fomc-meeting__date y">{d}</div>'


def cal_page(extra=""):
    names = ["January", "March", "April", "June", "July", "September", "October", "December"]
    return "".join(f"<a>{y} FOMC Meetings</a>" + "".join(meeting(n, "15-16*") for n in names) for y in (2026, 2027)) + extra


def test_rates_parse_and_order():
    r = fed.parse_rates(rates_page())
    assert len(r) == 20 and r[0]["date"] == "2000-03-05" and r[-1]["change_bp"] == 25


@pytest.mark.parametrize("bad", ["<h4>2021</h4>" + row("March 5", "soon"), "<h4>2021</h4>" + row("March 5", "40.00-40.25"), "<h4>2021</h4>" + row("March 5", "9.00-9.25")])
def test_bad_rates_rejected(bad):
    with pytest.raises(fed.FedFormatError):
        fed.parse_rates(rates_page(bad))


def test_redesigned_pages_rejected():
    for f in (fed.parse_rates, fed.parse_meetings):
        with pytest.raises(fed.FedFormatError):
            f("<html>New design</html>")


def test_meetings():
    m = fed.parse_meetings(cal_page("<a>2028 FOMC Meetings</a>" + meeting("Jan/Feb", "31-1") + meeting("August", "22 (notation vote)")))
    assert len(m) == 17 and m[-1]["start"] == "2028-01-31" and m[-1]["end"] == "2028-02-01"


def test_decision_day_and_the_wait_for_confirmation(st):
    real = fed.load_fed()
    f = {"changes": [c for c in real["changes"] if c["date"] <= "2026-12-10"], "meetings": real["meetings"]}
    s = SimpleNamespace(fed=f, par=st.par, dates=st.dates, meta={}, fed_error=None)
    at = lambda *d: fed.policy(s, dt.date(*d))
    assert at(2027, 1, 26)["next"]["days"] == 1
    day = at(2027, 1, 27)
    assert day["next"]["days"] == 0 and day["meetings"][0]["pending"]
    assert at(2027, 1, 28)["meetings"][0]["pending"] and at(2027, 1, 28)["next"]["end"] > "2027-01-28"
    assert not at(2027, 1, 30)["meetings"][0]["pending"]
    f["changes"].append({"date": "2027-01-28", "low": 3.75, "high": 4.0, "change_bp": -25})
    m = at(2027, 1, 28)["meetings"][0]
    assert m["change_bp"] == -25 and not m["pending"]


def test_failed_fed_update_keeps_saved_copy(st, monkeypatch):
    from backend.datafeed import ingest, store as S
    before = st.fed
    monkeypatch.setattr(S, "refresh_fed", lambda: (_ for _ in ()).throw(fed.FedFormatError("changed")))
    monkeypatch.setattr(ingest, "refresh_treasury", lambda: None)
    st.refresh()
    assert st.fed_error and st.last_error is None and st.fed == before
    st.fed_error = None


def test_fed_api(client):
    r = client.get("/api/fed").json()
    assert r["current"] == r["changes"][-1] and len(r["changes"]) >= 61 and r["sources"]["rates"].startswith("https://www.federalreserve.gov/")
