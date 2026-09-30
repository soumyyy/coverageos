"""Root app. Each connector is its own sub-app with its own OpenAPI spec, so each registers separately:
  /pine        Pine Labs mock + capability 1 (conditional payment)     -> /pine/openapi.json
  /gnani       capability 2 (verified consent)                         -> /gnani/openapi.json
  /bima-sugam  capability 3 (policy and quote rail)                    -> /bima-sugam/openapi.json
  /delhivery   Delhivery mock                                          -> /delhivery/openapi.json
Operator controls live under /_mock (x-admin-key).
Run: uvicorn railsmock.main:create_app --factory"""
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel

from railsmock import delhivery, demo_data, gnani_consent, pine, policy_rail, scenarios
from railsmock.config import Settings, load
from railsmock.store import Store


class ScenarioSet(BaseModel):
    target: str
    scenario: str
    remaining: int | None = None   # None = until changed; n = only the next n requests


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load()
    store = Store(settings.db_path)
    app = FastAPI(title="Coverage rails mock", version="1.0", docs_url="/_docs", openapi_url="/_openapi.json")
    app.state.settings, app.state.store = settings, store

    app.mount("/pine", pine.build(settings, store))
    app.mount("/gnani", gnani_consent.build(settings, store))
    app.mount("/bima-sugam", policy_rail.build(settings, store))
    app.mount("/delhivery", delhivery.build(settings, store))

    def admin(x_admin_key: str = Header(default="")) -> None:
        if x_admin_key != settings.admin_key:
            raise HTTPException(401, {"code": "UNAUTHORIZED", "message": "Missing or invalid x-admin-key"})

    @app.get("/health")
    def health():
        return {"status": "ok", "today": settings.today().isoformat(), "renewal_date": settings.renewal_date.isoformat()}

    @app.get("/_mock/scenarios", dependencies=[Depends(admin)])
    def list_scenarios():
        return {"targets": {t: list(scenarios.allowed(t)) for t in scenarios.TARGETS},
                "active": store.items(scenarios.NS)}

    @app.post("/_mock/scenarios", dependencies=[Depends(admin)])
    def set_scenario(body: ScenarioSet):
        return scenarios.set_scenario(store, body.target, body.scenario, body.remaining)

    @app.post("/_mock/reset", dependencies=[Depends(admin)])
    def reset():
        store.clear()
        return {"status": "reset"}

    @app.get("/_mock/state", dependencies=[Depends(admin)])
    def state():
        return {ns: store.items(ns) for ns in (pine.NS_ORDER, policy_rail.NS_POLICY_ORDER, policy_rail.NS_ISSUED,
                                               gnani_consent.NS_EVIDENCE, delhivery.NS_SHIPMENT, delhivery.NS_PICKUP,
                                               scenarios.NS)}

    @app.get("/_mock/demo-household", dependencies=[Depends(admin)])
    def demo_household():
        """Seed data for the Google Sheet (Coverage's own Insurance Memory), not part of any rail."""
        return demo_data.household(settings)

    return app

