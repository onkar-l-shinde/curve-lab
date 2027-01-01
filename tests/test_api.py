import json

import pytest


def ok(r):
    assert r.status_code == 200, r.text[:400]
    json.loads(r.text, parse_constant=lambda c: pytest.fail("NaN in JSON"))
    return r.json()


def test_gets(client):
    h = ok(client.get("/api/health"))
    assert h["status"] == "ok"
    ok(client.get("/api/meta")); ok(client.get("/api/timeline")); ok(client.get("/api/curve/fit")); ok(client.get("/api/pca?years=5"))
    c = ok(client.get("/api/curve?date=2004-07-04&compounding=0"))
    assert c["date"] == "2004-07-02" and not c["exact"] and "30Y" in c["missing"]
    assert ok(client.get("/api/forwards/1y1y"))["n"] > 300
    assert client.get("/api/download/par-yields.csv").text.startswith("date,1M")


def test_errors(client):
    assert client.get("/api/curve?date=1980-01-01").status_code == 422
    assert client.get("/api/nope").status_code == 404 and client.get("/api/forwards/x").status_code == 404
    assert client.post("/api/portfolio", json={"holdings": []}).status_code == 422
    assert client.post("/api/portfolio", content="x" * 600000).status_code == 413


def test_bond_reference(client):
    b = {"face": 10000, "coupon": 4, "maturity": "2036-05-15", "settle": "2026-05-15", "mode": "yield", "ytm": 4}
    r = ok(client.post("/api/bond", json=b))
    g = dict(zip(r["grid"]["bp"], r["grid"]["price"]))
    assert (round(g[-100], 2), round(g[0], 2), round(g[100], 2)) == (10858.43, 10000.00, 9220.54)
    p = ok(client.post("/api/bond", json={**b, "mode": "price", "clean": r["clean"] / 100}))
    assert p["ytm"] == pytest.approx(4)
    assert ok(client.post("/api/bond", json={**b, "mode": "curve"}))["zspread"] == pytest.approx(0, abs=1e-6)


@pytest.mark.parametrize("key", ["short", "intermediate", "long", "ladder", "diversified"])
def test_demo_workflows(client, demos, key):
    h = {"holdings": demos[key]}
    p = ok(client.post("/api/portfolio", json=h))
    assert sum(x["value"] for x in p["holdings"]) == pytest.approx(p["value"])
    r = ok(client.post("/api/reverse", json={**h, "target_loss": p["value"] * .03}))
    assert r["scenarios"][0]["feasible"]
    ok(client.post("/api/replay", json={**h, "start": "2022-03-16", "end": "2022-10-24"}))
    ok(client.post("/api/factor-risk", json={**h, "z": [1, -2, 0]}))
    ok(client.post("/api/optimise", json={**h, "objective": "match_duration", "target_duration": 1.5}))


def test_pdf(client, demos):
    r = client.post("/api/report.pdf", json={"holdings": demos["diversified"], "target_loss": 10000})
    assert r.status_code == 200 and r.content[:5] == b"%PDF-" and len(r.content) > 50000


def test_simulation_and_early(client):
    ok(client.post("/api/simulate", json={"start": "2010-01-04", "end": "2014-12-31", "strategy": "ladder"}))
    ok(client.post("/api/simulate", json={"start": "2010-01-04", "end": "2014-12-31", "strategy": "custom", "weights": {"2": 50, "7": 50}}))
    r = client.post("/api/simulate", json={"start": "2002-06-03", "end": "2004-12-31", "strategy": "30y"})
    assert r.status_code == 422 and "not published" in r.json()["detail"]
    ok(client.post("/api/early-withdrawal", json={"amount": 100000, "plan_years": 5, "exit_years": 1, "need": 50000}))


def test_validation_page(client):
    v = ok(client.get("/api/validation"))
    assert v["par"]["pass"] and all(x["pass"] for x in v["numerical"]) and all(x["pass"] for x in v["quantlib"]["rows"])


def test_heavy_calculations_take_turns(demos, monkeypatch):
    import threading
    import time
    from concurrent.futures import ThreadPoolExecutor

    from fastapi.testclient import TestClient

    from backend.api import main
    lock, now, most = threading.Lock(), [0], [0]
    real = main.S.make_book

    def slow(q):
        with lock:
            now[0] += 1
            most[0] = max(most[0], now[0])
        time.sleep(.15)
        try:
            return real(q)
        finally:
            with lock:
                now[0] -= 1
    monkeypatch.setattr(main.S, "make_book", slow)
    body = {"holdings": demos["short"], "z": [1, 0, 0]}
    # As a context manager the test client uses one event loop, like the real server.
    with TestClient(main.app) as c, ThreadPoolExecutor(4) as ex:
        codes = list(ex.map(lambda _: c.post("/api/factor-risk", json=body).status_code, range(4)))
    assert codes == [200] * 4 and most[0] == 1
