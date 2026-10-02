"""The main path as the agent will walk it: policy -> quotes -> insurer order -> conditional pay -> issue."""
from tests.conftest import API, PINE, set_scenario

POLICY = "SHF-2019-004821"
Q = "q_migrate_suraksha_plus"


def quote(client, ref=Q):
    quotes = client.get(f"/bima-sugam/v1/policies/{POLICY}/quotes", headers=API).json()["quotes"]
    return next(q for q in quotes if q["quote_ref"] == ref)


def order(client, q, approval="appr_1", headers=None):
    return client.post(f"/bima-sugam/v1/quotes/{q['quote_ref']}/orders", headers={**API, **(headers or {})},
                       json={"approval_id": approval, "approved_terms_hash": q["terms_hash"]})


def pay(client, order_id, q, approval="appr_1", amount=None):
    return client.post(f"/pine/api/pay/v1/orders/{order_id}/conditional-pay", headers=PINE, json={
        "approval_id": approval, "approved_terms_hash": q["terms_hash"],
        "approved_amount": {"value": amount or q["terms"]["premium_paise"], "currency": "INR"}})


def test_policy_has_continuity_and_porting_window(client):
    p = client.get(f"/bima-sugam/v1/policies/{POLICY}", headers=API).json()
    assert p["renewal_date"] == "2026-11-15"
    assert p["porting_window"] == {"opens": "2026-09-16", "closes": "2026-10-16"}
    c = p["members"][0]["continuity"]
    assert c["pre_existing_disease_waiting"]["status"] == "completed"
    assert c["moratorium"]["status"] == "completed"


def test_quotes_carry_hashes_and_four_options(client):
    body = client.get(f"/bima-sugam/v1/policies/{POLICY}/quotes", headers=API).json()
    assert body["porting_window"]["open_today"] is True
    assert [q["action"] for q in body["quotes"]] == ["renew", "migrate", "port", "port"]
    assert all(q["terms_hash"].startswith("sha256:") for q in body["quotes"])


def test_happy_path_pays_and_issues_exactly_once(client):
    q = quote(client)
    o = order(client, q).json()
    assert o["terms_match_approval"] is True and o["differences_from_quote"] == []
    r = pay(client, o["order_id"], q)
    assert r.status_code == 200 and r.json()["data"]["status"] == "PROCESSED"
    first = client.post(f"/bima-sugam/v1/quotes/{Q}/issue", headers=API, json={"payment_ref": o["order_id"]}).json()
    again = client.post(f"/bima-sugam/v1/quotes/{Q}/issue", headers=API, json={"payment_ref": o["order_id"]}).json()
    assert first["status"] == "ISSUED" and again["policy_number"] == first["policy_number"]
    assert again["idempotent_replay"] is True


def test_room_rent_cap_added_is_refused_by_pine_and_nothing_charged(client):
    set_scenario(client, "policy.order", "room_rent_cap_added", remaining=1)
    q = quote(client)
    o = order(client, q).json()
    assert o["terms_match_approval"] is False
    fields = {d["field"] for d in o["differences_from_quote"]}
    assert {"room_rent", "room_rent_limit_paise_per_day", "proportionate_deduction"} <= fields
    r = pay(client, o["order_id"], q)
    assert r.status_code == 409 and r.json()["code"] == "TERMS_MISMATCH"
    got = client.get(f"/pine/api/pay/v1/orders/{o['order_id']}", headers=PINE).json()["data"]
    assert got["status"] == "CREATED" and got["payments"] == []


def test_underwriting_loading_raises_amount_above_approval(client):
    set_scenario(client, "policy.order", "underwriting_loading", remaining=1)
    q = quote(client)
    o = order(client, q).json()
    assert o["amount"]["value"] == (q["terms"]["premium_paise"] * 118 + 50) // 100
    assert o["underwriting_note"]
    assert pay(client, o["order_id"], q).json()["code"] == "TERMS_MISMATCH"


def test_amount_cap_enforced_even_when_terms_match(client):
    q = quote(client)
    o = order(client, q).json()
    r = pay(client, o["order_id"], q, amount=q["terms"]["premium_paise"] - 100)
    assert r.status_code == 422 and r.json()["code"] == "AMOUNT_EXCEEDS_APPROVAL"


def test_insufficient_funds_leaves_order_open_for_retry(client):
    q = quote(client)
    o = order(client, q).json()
    set_scenario(client, "pine.pay", "insufficient_funds", remaining=1)
    failed = pay(client, o["order_id"], q).json()["data"]
    assert failed["status"] == "ATTEMPTED"
    assert failed["payments"][-1]["error_detail"]["code"] == "INSUFFICIENT_FUNDS"
    issue = client.post(f"/bima-sugam/v1/quotes/{Q}/issue", headers=API, json={"payment_ref": o["order_id"]})
    assert issue.status_code == 409 and issue.json()["code"] == "PAYMENT_NOT_COMPLETE"
    assert pay(client, o["order_id"], q).json()["data"]["status"] == "PROCESSED"


def test_pending_payment_settles_on_next_read(client):
    q = quote(client)
    o = order(client, q).json()
    set_scenario(client, "pine.pay", "pending", remaining=1)
    r = pay(client, o["order_id"], q)
    assert r.status_code == 202 and r.json()["data"]["status"] == "PENDING"
    assert client.get(f"/pine/api/pay/v1/orders/{o['order_id']}", headers=PINE).json()["data"]["status"] == "PROCESSED"


def test_same_approval_replays_but_other_approval_is_refused(client):
    q = quote(client)
    o = order(client, q).json()
    pay(client, o["order_id"], q)
    assert pay(client, o["order_id"], q).json()["idempotent_replay"] is True
    assert pay(client, o["order_id"], q, approval="appr_2").json()["code"] == "ORDER_ALREADY_PROCESSED"


def test_order_is_idempotent_per_approval(client):
    q = quote(client)
    assert order(client, q).json()["order_id"] == order(client, q).json()["order_id"]


def test_port_declined_and_window_closed(client, settings):
    q = quote(client, "q_port_nirmal_arogya")
    r = order(client, q, headers={"x-mock-scenario": "port_declined"})
    assert r.status_code == 422 and r.json()["code"] == "PORT_DECLINED"


def test_port_window_closed_outside_window(tmp_path, settings):
    from dataclasses import replace
    from datetime import date
    from fastapi.testclient import TestClient
    from railsmock.main import create_app
    late = TestClient(create_app(replace(settings, today_override=date(2026, 10, 20), db_path=str(tmp_path / "late.db"))))
    q = quote(late, "q_port_nirmal_arogya")
    r = order(late, q)
    assert r.status_code == 422 and r.json()["code"] == "PORT_WINDOW_CLOSED"
    assert late.get(f"/bima-sugam/v1/policies/{POLICY}/quotes", headers=API).json()["porting_window"]["open_today"] is False


def test_quote_expired(client):
    q = quote(client)
    r = order(client, q, headers={"x-mock-scenario": "quote_expired"})
    assert r.status_code == 410


def test_infra_scenarios(client):
    q = quote(client)
    assert order(client, q, headers={"x-mock-scenario": "timeout"}).status_code == 504
    assert order(client, q, headers={"x-mock-scenario": "server_error"}).status_code == 503
    bad = order(client, q, headers={"x-mock-scenario": "malformed"})
    assert bad.status_code == 200 and bad.text == '{"status": "PROCESS'


def test_scenario_remaining_count_runs_out(client):
    set_scenario(client, "policy.quotes", "server_error", remaining=1)
    assert client.get(f"/bima-sugam/v1/policies/{POLICY}/quotes", headers=API).status_code == 503
    assert client.get(f"/bima-sugam/v1/policies/{POLICY}/quotes", headers=API).status_code == 200


def test_auth_required(client):
    assert client.get(f"/bima-sugam/v1/policies/{POLICY}").status_code == 401
    assert client.get("/pine/api/pay/v1/orders/x").status_code == 401
    assert client.get("/_mock/state").status_code == 401


def test_pine_token_flow(client, settings):
    r = client.post("/pine/api/auth/v1/token", json={"client_id": settings.pine_client_id,
                                                      "client_secret": settings.pine_client_secret})
    token = r.json()["access_token"]
    assert client.get("/pine/api/pay/v1/orders/none", headers={"Authorization": f"Bearer {token}"}).status_code == 404
    assert client.post("/pine/api/auth/v1/token", json={"client_id": "x", "client_secret": "y"}).status_code == 401


def test_each_connector_has_its_own_openapi(client):
    for prefix in ("pine", "gnani", "bima-sugam", "delhivery"):
        spec = client.get(f"/{prefix}/openapi.json").json()
        assert spec["paths"], prefix


def test_openapi_servers_point_at_public_base(client, settings):
    spec = client.get("/pine/openapi.json").json()
    assert spec["servers"] == [{"url": f"{settings.public_base_url}/pine"}]


def test_public_pages_for_meta(client):
    assert "privacy policy" in client.get("/privacy").text
    assert "DELETE" in client.get("/data-deletion").text


def test_api_key_accepted_in_common_header_styles(client):
    url = f"/bima-sugam/v1/policies/{POLICY}"
    for headers, params in (({"x-api-key": "k-api"}, {}), ({"Authorization": "Bearer k-api"}, {}),
                            ({"Authorization": "ApiKey k-api"}, {}), ({"api-key": "k-api"}, {}), ({}, {"api_key": "k-api"})):
        assert client.get(url, headers=headers, params=params).status_code == 200, headers
    assert client.get(url, headers={"Authorization": "Bearer wrong"}).status_code == 401
