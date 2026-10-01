from dataclasses import replace
from datetime import date

import pytest
from fastapi.testclient import TestClient

from railsmock.config import load
from railsmock.main import create_app

API = {"x-api-key": "k-api"}
ADMIN = {"x-admin-key": "k-admin"}
PINE = {"Authorization": "Bearer k-pine"}
DL = {"Authorization": "Token k-dl"}


@pytest.fixture
def settings(tmp_path):
    return replace(load(), api_key="k-api", admin_key="k-admin", pine_static_token="k-pine", delhivery_token="k-dl",
                   db_path=str(tmp_path / "t.sqlite3"), timeout_s=0.01, media_dir=str(tmp_path / "media"),
                   renewal_date=date(2026, 11, 15), today_override=date(2026, 10, 2))


@pytest.fixture
def client(settings):
    return TestClient(create_app(settings))


def set_scenario(client, target, scenario, remaining=None):
    r = client.post("/_mock/scenarios", headers=ADMIN, json={"target": target, "scenario": scenario, "remaining": remaining})
    assert r.status_code == 200, r.text
