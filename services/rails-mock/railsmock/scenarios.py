"""Scenario switches. An operator sets the scenario for a target before a run (POST /_mock/scenarios), or a single
request overrides it with the X-Mock-Scenario header. The agent never sees which scenario is active."""
import asyncio

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, Response

from railsmock.config import Settings
from railsmock.store import Store

INFRA = ("ok", "timeout", "server_error", "malformed")

# target -> scenarios beyond the infra ones
TARGETS: dict[str, tuple[str, ...]] = {
    "pine.orders": (),
    "pine.pay": ("payment_failed", "insufficient_funds", "pending"),
    "policy.policy": (),
    "policy.quotes": (),
    "policy.order": ("room_rent_cap_added", "underwriting_loading", "version_revised", "quote_expired", "port_declined"),
    "policy.issue": ("issue_pending",),
    "gnani.consent": (),
    "delhivery.serviceability": ("not_serviceable",),
    "delhivery.create": ("insufficient_balance",),
    "delhivery.pickup": ("no_pickup_slot",),
    "delhivery.track": ("pickup_failed",),
}

NS = "scenario"


def allowed(target: str) -> tuple[str, ...]:
    return INFRA + TARGETS[target]


def set_scenario(store: Store, target: str, name: str, remaining: int | None) -> dict:
    if target not in TARGETS:
        raise HTTPException(400, {"code": "UNKNOWN_TARGET", "targets": sorted(TARGETS)})
    if name not in allowed(target):
        raise HTTPException(400, {"code": "UNKNOWN_SCENARIO", "allowed": list(allowed(target))})
    if name == "ok":
        store.delete(NS, target)
        return {"target": target, "scenario": "ok", "remaining": None}
    entry = {"scenario": name, "remaining": remaining}
    store.put(NS, target, entry)
    return {"target": target, **entry}


def take(store: Store, target: str, request: Request) -> str:
    """The scenario for this request. A stored scenario with a remaining count is used up one request at a time."""
    header = request.headers.get("x-mock-scenario")
    if header:
        if header not in allowed(target):
            raise HTTPException(400, {"code": "UNKNOWN_SCENARIO", "allowed": list(allowed(target))})
        return header
    entry = store.get(NS, target)
    if not entry:
        return "ok"
    if entry["remaining"] is not None:
        left = entry["remaining"] - 1
        if left <= 0:
            store.delete(NS, target)
        else:
            store.put(NS, target, {**entry, "remaining": left})
    return entry["scenario"]


async def infra_failure(name: str, settings: Settings) -> Response | None:
    """A response for the infra scenarios, or None to carry on normally."""
    if name == "timeout":
        await asyncio.sleep(settings.timeout_s)
        return JSONResponse({"code": "GATEWAY_TIMEOUT", "message": "Upstream did not respond in time"}, status_code=504)
    if name == "server_error":
        return JSONResponse({"code": "INTERNAL_SERVER_ERROR", "message": "Unexpected internal server error"}, status_code=503)
    if name == "malformed":
        return Response('{"status": "PROCESS', status_code=200, media_type="application/json")
    return None
