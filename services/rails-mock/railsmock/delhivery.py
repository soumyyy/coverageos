"""Delhivery mock (mock data, not on Coverage's main path). Paths, auth and field names follow Delhivery's B2C
developer docs (docs/research/2026-09-20-delhivery-rail.md): pincode serviceability, shipment creation, tracking,
and pickup requests. Used for an older policyholder who cannot upload: pick up the paper policy or a signed
porting form, and deliver the printed policy and health card."""
import json
from datetime import date, datetime, timedelta, timezone

from fastapi import Depends, FastAPI, Form, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from railsmock import scenarios
from railsmock.config import IST, Settings
from railsmock.store import Store

NS_SHIPMENT, NS_PICKUP = "dl_shipment", "dl_pickup"
CLIENT = "COVERAGE"

PINCODES = {
    "400053": ("Mumbai", "MH", "BOM/ANW"), "400076": ("Mumbai", "MH", "BOM/PWI"),
    "110001": ("New Delhi", "DL", "DEL/CNP"), "560001": ("Bengaluru", "KA", "BLR/MGR"),
    "600001": ("Chennai", "TN", "MAA/PKT"), "302001": ("Jaipur", "RJ", "JAI/CSP"),
}
EMBARGOED = {"194101": ("Leh", "LA")}
FORWARD_STEPS = [("Manifested", "UD", "Shipment details manifested"), ("In Transit", "UD", "Shipment picked up"),
                 ("Dispatched", "UD", "Out for delivery"), ("Delivered", "DL", "Delivered to consignee")]
REVERSE_STEPS = [("Open", "PU", "Pickup request created"), ("Scheduled", "PU", "Pickup scheduled"),
                 ("In Transit", "PU", "Picked up from customer"), ("Dispatched", "PU", "Out for delivery to origin"),
                 ("DTO", "DL", "Delivered to origin; POD received")]
FORBIDDEN_CHARS = set("&#%;\\")


def _now_ist() -> str:
    return datetime.now(IST).isoformat(timespec="seconds")


class PickupRequest(BaseModel):
    pickup_time: str
    pickup_date: str
    pickup_location: str
    expected_package_count: int = 1


def build(settings: Settings, store: Store) -> FastAPI:
    app = FastAPI(
        root_path_in_servers=False,
        servers=[{"url": f"{settings.public_base_url}/delhivery"}],
        title="Delhivery (mock)",
        version="1.0",
        description="Mock of Delhivery B2C APIs with the same paths and fields. Authenticate with "
                    "'Authorization: Token <key>'.",
    )

    def auth(authorization: str = Header(default="")) -> None:
        if authorization.removeprefix("Token ").strip() != settings.delhivery_token:
            raise HTTPException(401, {"detail": "Authentication credentials were not provided."})

    async def gate(target: str, request: Request):
        name = scenarios.take(store, target, request)
        return name, await scenarios.infra_failure(name, settings)

    def postal(pin: str) -> dict | None:
        if pin in PINCODES:
            district, state, sort = PINCODES[pin]
            return {"district": district, "pin": int(pin), "max_amount": 0.0, "pre_paid": "Y", "cash": "Y",
                    "pickup": "Y", "repl": "Y", "cod": "Y", "country_code": "IN", "sort_code": sort,
                    "is_oda": "N", "state_code": state, "max_weight": 0.0, "remarks": ""}
        if pin in EMBARGOED:
            district, state = EMBARGOED[pin]
            return {"district": district, "pin": int(pin), "max_amount": 0.0, "pre_paid": "N", "cash": "N",
                    "pickup": "N", "repl": "N", "cod": "N", "country_code": "IN", "sort_code": "",
                    "is_oda": "Y", "state_code": state, "max_weight": 0.0, "remarks": "Embargo"}
        return None

    @app.get("/c/api/pin-codes/json/", dependencies=[Depends(auth)])
    async def serviceability(request: Request, filter_codes: str = Query(...)):
        name, failure = await gate("delhivery.serviceability", request)
        if failure is not None:
            return failure
        codes = []
        for pin in filter_codes.split(","):
            pin = pin.strip()
            p = postal(pin)
            if p and not (name == "not_serviceable"):
                codes.append({"postal_code": p})
        return {"delivery_codes": codes}

    @app.post("/api/cmu/create.json", dependencies=[Depends(auth)])
    async def create_shipment(request: Request, format: str = Form(...), data: str = Form(...)):
        name, failure = await gate("delhivery.create", request)
        if failure is not None:
            return failure
        if format != "json":
            return {"success": False, "rmk": "format key must be json", "packages": [], "package_count": 0}
        if FORBIDDEN_CHARS & set(data):
            return {"success": False, "rmk": "Special characters & # % ; \\ are not allowed in the data", "packages": [], "package_count": 0}
        try:
            payload = json.loads(data)
            shipments = payload["shipments"]
            assert isinstance(shipments, list) and shipments
        except (ValueError, KeyError, AssertionError):
            return {"success": False, "rmk": "Invalid data: expected {\"shipments\": [...], \"pickup_location\": {...}}",
                    "packages": [], "package_count": 0}
        if name == "insufficient_balance":
            return {"success": False, "rmk": "Insufficient wallet balance. Please recharge your wallet.",
                    "package_count": len(shipments),
                    "packages": [{"status": "Fail", "waybill": "", "refnum": s.get("order", ""),
                                  "remarks": ["Insufficient balance"]} for s in shipments]}
        packages = []
        for s in shipments:
            missing = [k for k in ("name", "add", "pin", "phone", "order", "payment_mode") if not s.get(k)]
            pin = str(s.get("pin", ""))
            p = postal(pin)
            if missing:
                packages.append({"status": "Fail", "waybill": "", "refnum": s.get("order", ""),
                                 "remarks": [f"Missing mandatory field(s): {', '.join(missing)}"]})
                continue
            if not p or p["pre_paid"] != "Y":
                packages.append({"status": "Fail", "waybill": "", "refnum": s["order"], "serviceable": False,
                                 "remarks": ["Non serviceable pincode"]})
                continue
            waybill = f"{1490000000000 + store.next_seq('waybill')}"
            reverse = s["payment_mode"] == "Pickup"
            store.put(NS_SHIPMENT, waybill, {"waybill": waybill, "order": s["order"], "reverse": reverse, "step": 0,
                                             "origin": p["district"], "consignee": s["name"], "created": _now_ist(),
                                             "products_desc": s.get("products_desc", "")})
            packages.append({"status": "Success", "client": CLIENT, "sort_code": p["sort_code"], "remarks": [],
                             "waybill": waybill, "cod_amount": 0, "payment": s["payment_mode"],
                             "serviceable": True, "refnum": s["order"]})
        ok = all(pk["status"] == "Success" for pk in packages)
        return {"success": ok, "rmk": None if ok else "Some packages failed", "package_count": len(packages),
                "upload_wbn": f"UPL{store.next_seq('upload'):010d}", "packages": packages,
                "prepaid_count": sum(1 for s in shipments if s.get("payment_mode") == "Prepaid"),
                "pickups_count": sum(1 for s in shipments if s.get("payment_mode") == "Pickup"),
                "cod_count": 0, "cod_amount": 0, "replacement_count": 0}

    @app.get("/api/v1/packages/json/", dependencies=[Depends(auth)])
    async def track(request: Request, waybill: str = Query(default=""), ref_ids: str = Query(default="")):
        name, failure = await gate("delhivery.track", request)
        if failure is not None:
            return failure
        wanted = [w.strip() for w in waybill.split(",") if w.strip()][:50]
        if not wanted and ref_ids:
            refs = {r.strip() for r in ref_ids.split(",")}
            wanted = [w for w, s in store.items(NS_SHIPMENT).items() if s["order"] in refs]
        data = []
        for w in wanted:
            s = store.get(NS_SHIPMENT, w)
            if not s:
                continue
            steps = REVERSE_STEPS if s["reverse"] else FORWARD_STEPS
            if name == "pickup_failed" and s["reverse"]:
                status, stype, instr = "Pending", "PU", "Pickup failed: customer not available. Re-attempt required."
            else:
                s["step"] = min(s["step"] + 1, len(steps) - 1) if s.get("tracked") else s["step"]
                s["tracked"] = True
                store.put(NS_SHIPMENT, w, s)
                status, stype, instr = steps[s["step"]]
            now = _now_ist()
            data.append({"Shipment": {
                "AWB": w, "ReferenceNo": s["order"], "OrderType": "Pickup" if s["reverse"] else "Prepaid",
                "Origin": s["origin"], "Destination": s["origin"], "PickUpDate": s["created"],
                "Status": {"Status": status, "StatusType": stype, "StatusDateTime": now,
                           "StatusLocation": s["origin"], "Instructions": instr},
                "Scans": [{"ScanDetail": {"Scan": st, "ScanType": ty, "ScanDateTime": now,
                                          "ScannedLocation": s["origin"], "Instructions": ins}}
                          for st, ty, ins in steps[: s["step"] + 1]],
            }})
        if not data:
            return {"ShipmentData": [], "Error": "No such waybill or Order Id found"}
        return {"ShipmentData": data}

    @app.post("/fm/request/new/", dependencies=[Depends(auth)])
    async def pickup_request(body: PickupRequest, request: Request):
        name, failure = await gate("delhivery.pickup", request)
        if failure is not None:
            return failure
        try:
            day = date.fromisoformat(body.pickup_date)
        except ValueError:
            return JSONResponse({"error": {"message": "pickup_date must be YYYY-MM-DD"}}, status_code=400)
        today = settings.today()
        if day < today or day > today + timedelta(days=7):
            return JSONResponse({"error": {"message": "Pickup date must be within the next 7 days"}}, status_code=400)
        if name == "no_pickup_slot":
            return JSONResponse({"error": {"message": "No field executive available for the requested slot. Try another date or time."}},
                                status_code=400)
        open_req = store.get(NS_PICKUP, body.pickup_location)
        if open_req and open_req["pickup_date"] >= today.isoformat():
            return {"pr_exist": True, "message": "An open pickup request already exists for this location",
                    "pickup_id": open_req["pickup_id"]}
        record = {"pickup_id": 80000000 + store.next_seq("pickup"), "pickup_location_name": body.pickup_location,
                  "client_name": CLIENT, "pickup_date": body.pickup_date, "pickup_time": body.pickup_time,
                  "expected_package_count": body.expected_package_count, "incoming_center_name": "Mumbai_Andheri_PC"}
        store.put(NS_PICKUP, body.pickup_location, record)
        return record

    return app
