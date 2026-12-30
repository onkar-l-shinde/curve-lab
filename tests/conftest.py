import os

os.environ.setdefault("CURVELAB_AUTO_REFRESH", "0")
os.environ.setdefault("CURVELAB_RATE_LIMIT_PER_MIN", "100000")
import backend  # noqa: F401  (sets thread limits before NumPy loads)
import pytest


@pytest.fixture(scope="session")
def st():
    from backend.datafeed.store import store
    return store()


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient
    from backend.api.main import app
    return TestClient(app)


@pytest.fixture(scope="session")
def demos(client):
    return {d["key"]: d["holdings"] for d in client.get("/api/demos").json()}
