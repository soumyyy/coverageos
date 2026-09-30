import json

from tests.conftest import DL, set_scenario

SHIPMENT = {"name": "Kamla Sharma", "add": "12 Lokhandwala Road, Andheri West", "pin": "400053",
            "phone": "9800000000", "order": "doc_pickup_001", "payment_mode": "Pickup",
            "products_desc": "Signed porting form"}


def create(client, shipments, headers=None):
    return client.post("/delhivery/api/cmu/create.json", headers={**DL, **(headers or {})},
                       data={"format": "json", "data": json.dumps({"shipments": shipments,
                                                                     "pickup_location": {"name": "COVERAGE_MUM"}})})


def test_serviceability(client):
    ok = client.get("/delhivery/c/api/pin-codes/json/", headers=DL, params={"filter_codes": "400053"}).json()
    assert ok["delivery_codes"][0]["postal_code"]["pickup"] == "Y"
    assert client.get("/delhivery/c/api/pin-codes/json/", headers=DL, params={"filter_codes": "999999"}).json() == {"delivery_codes": []}
    emb = client.get("/delhivery/c/api/pin-codes/json/", headers=DL, params={"filter_codes": "194101"}).json()
    assert emb["delivery_codes"][0]["postal_code"]["remarks"] == "Embargo"
    set_scenario(client, "delhivery.serviceability", "not_serviceable", remaining=1)
    assert client.get("/delhivery/c/api/pin-codes/json/", headers=DL, params={"filter_codes": "400053"}).json() == {"delivery_codes": []}


def test_reverse_pickup_created_and_tracked_to_dto(client):
    r = create(client, [SHIPMENT]).json()
    assert r["success"] is True and r["pickups_count"] == 1
    wb = r["packages"][0]["waybill"]
    statuses = [client.get("/delhivery/api/v1/packages/json/", headers=DL, params={"waybill": wb}).json()
                ["ShipmentData"][0]["Shipment"]["Status"]["Status"] for _ in range(6)]
    assert statuses[0] == "Open" and statuses[-1] == "DTO"


def test_create_failures(client):
    bad_pin = create(client, [{**SHIPMENT, "pin": "999999"}]).json()
    assert bad_pin["success"] is False and bad_pin["packages"][0]["remarks"] == ["Non serviceable pincode"]
    broke = create(client, [SHIPMENT], headers={"x-mock-scenario": "insufficient_balance"}).json()
    assert broke["success"] is False and "Insufficient" in broke["rmk"]
    chars = create(client, [{**SHIPMENT, "add": "Flat #4"}]).json()
    assert chars["success"] is False


def test_pickup_failed_and_unknown_waybill(client):
    wb = create(client, [SHIPMENT]).json()["packages"][0]["waybill"]
    r = client.get("/delhivery/api/v1/packages/json/", headers={**DL, "x-mock-scenario": "pickup_failed"}, params={"waybill": wb}).json()
    assert r["ShipmentData"][0]["Shipment"]["Status"]["Status"] == "Pending"
    assert client.get("/delhivery/api/v1/packages/json/", headers=DL, params={"waybill": "0"}).json()["ShipmentData"] == []


def test_pickup_request_rules(client):
    body = {"pickup_time": "11:00:00", "pickup_date": "2026-10-03", "pickup_location": "COVERAGE_MUM", "expected_package_count": 1}
    first = client.post("/delhivery/fm/request/new/", headers=DL, json=body).json()
    assert first["pickup_id"]
    assert client.post("/delhivery/fm/request/new/", headers=DL, json=body).json()["pr_exist"] is True
    far = client.post("/delhivery/fm/request/new/", headers=DL, json={**body, "pickup_location": "X", "pickup_date": "2026-10-20"})
    assert far.status_code == 400
    none = client.post("/delhivery/fm/request/new/", headers={**DL, "x-mock-scenario": "no_pickup_slot"}, json={**body, "pickup_location": "Y"})
    assert none.status_code == 400 and "No field executive" in none.json()["error"]["message"]


def test_token_auth(client):
    assert client.get("/delhivery/c/api/pin-codes/json/", params={"filter_codes": "400053"}).status_code == 401
