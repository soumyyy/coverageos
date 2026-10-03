"""Operator-only technical rail rehearsal. Fixture approval is NEVER the Sharma handoff."""
import hmac
import json
import os
import threading
from pathlib import Path
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict

from app.clock import now_iso
from app.contracts.gate import GateState
from app.gate.cli import demo_approval
from app.gate.clients import ApiError, InsurerSimClient, PaymentsClient, QuoteRequest
from app.gate.errors import ConsentNotGranted, GateError, IllegalTransition, MandateNotActive
from app.gate.machine import GateService

router = APIRouter(prefix="/demo/checkout", tags=["Operator sandbox checkout"])
_manager_lock = threading.Lock()


class StartRun(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    scenario: Literal["match", "room_rent_modified"]
    acknowledge_fixture: Literal[True]


class Exchange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str
    state: str


class RailDemo:
    def __init__(self, payments, sim, *, mode, path: Path, return_url, health=None, sleep=None):
        self.mode, self.path, self.health = mode, path, health
        self._lock, self._file_lock = threading.RLock(), threading.Lock()
        self._runs, self._keys, self._errors = {}, {}, {}
        self._active = None
        self._saved_revision = -1
        self.gate = GateService(payments, sim, return_url=return_url, audit=lambda event: self.persist(),
                               **({"sleep": sleep} if sleep else {}))
        if path.exists():
            saved = json.loads(path.read_text())
            if saved["mode"] != mode:
                raise ValueError("checkpoint mode changed; reconcile the previous run before switching modes")
            self._runs, self._keys = saved["runs"], saved["keys"]
            self.gate.restore(saved["gate"])
            self._saved_revision = saved["gate"]["revision"]

    def persist(self):
        saved = {"mode": self.mode, "runs": self._runs.copy(), "keys": self._keys.copy(),
                 "gate": self.gate.checkpoint()}
        with self._file_lock:
            if saved["gate"]["revision"] <= self._saved_revision:
                return
            self.path.parent.mkdir(parents=True, exist_ok=True)
            temp = self.path.with_suffix(".tmp")
            fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as file:
                json.dump(saved, file)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temp, self.path)
            self._saved_revision = saved["gate"]["revision"]

    def info(self):
        if self.health:
            payment, sim = self.health()
            if payment.get("mode") != self.mode or sim.get("merchant_mode") != self.mode:
                raise HTTPException(503, "Rail service modes do not match the configured rehearsal mode")
        approval = demo_approval(now_iso())
        return {"mode": self.mode, "fixture": True, "amount_paise": approval.max_payable_paise,
                "terms": approval.terms.model_dump(mode="json"), "terms_hash": approval.terms_hash,
                "consent_return_url": os.environ.get("GRANTEX_REDIRECT_URI", "https://example.com/grantex/callback"),
                "note": "Separate technical fixture. Synthetic policyholder confirmation; simulated insurer and issuance. Not the Sharma recommendation."}

    def start(self, body: StartRun):
        with self._lock:
            key = str(body.request_id)
            if key in self._keys:
                run = self._keys[key]
                if self._runs[run]["scenario"] != body.scenario:
                    raise HTTPException(409, "The request ID belongs to a different scenario")
                return self.view(run)
            self.info()  # Check mode before requesting consent.
            approval = demo_approval(now_iso())
            run = approval.approval_id
            self._runs[run] = {"scenario": body.scenario}
            self._keys[key] = run
            try:
                self.gate.start(approval, QuoteRequest.for_approval(approval, "persona_a"))
            finally:
                self.persist()
            return self.view(run)

    def refresh(self, run):
        with self._lock:
            rec = self.gate.get(run)
            try:
                if rec.state == GateState.consent_pending:
                    self.gate.on_consent(run)
                if self.gate.get(run).state == GateState.mandate_pending:
                    self.gate.on_mandate_active(run)
            except (ConsentNotGranted, MandateNotActive):
                pass
            self.persist()
            return self.view(run)

    def view(self, run):
        rec = self.gate.get(run)
        receipt = rec.receipt.model_dump(mode="json") if rec.receipt else None
        if receipt:
            receipt.pop("p3p_receipt", None)
        issuance = self.gate.issuance(run)
        return {"run_id": run, "mode": self.mode, "fixture": True, "state": rec.state.value,
                "scenario": self._runs[run]["scenario"], "busy": self._active == run,
                "approval": rec.approval.model_dump(mode="json"), "consent_url": self.gate.consent_url(run),
                "checkout_url": self.gate.checkout_url(run), "receipt": receipt,
                "diff": rec.last_diff.model_dump(mode="json") if rec.last_diff else None,
                "issuance": issuance.model_dump(mode="json") if issuance else None,
                "history": rec.history, "error": self._errors.get(run)}

    def execute(self, run):
        with self._lock:
            rec = self.gate.get(run)
            if self._active == run:
                return self.view(run)
            if self._active:
                raise HTTPException(409, "Another rail test is still in progress")
            if rec.state not in (GateState.ready, GateState.payment_failed, GateState.paying):
                raise IllegalTransition("Consent must be granted before execution; paused or completed runs cannot execute")
            self.info()
            self._active = run
            self._errors.pop(run, None)
            def work():
                try:
                    if rec.state == GateState.paying:
                        self.gate.poll_payment(run)  # Read the original order; never start another one.
                    else:
                        self.gate.sim.set_scenario(self._runs[run]["scenario"])
                        self.gate.execute(run)
                except Exception as exc:
                    self._errors[run] = getattr(exc, "code", "RAIL_REQUEST_FAILED")
                finally:
                    self.persist()
                    self._active = None
            threading.Thread(target=work, daemon=True, name="coverage-rail-demo").start()
            return self.view(run)

    def exchange(self, run, body: Exchange):
        # Use the provider callback's original state validation, not a raw code exchange.
        rec = self.gate.get(run)
        if rec.state != GateState.consent_pending or not body.code or len(body.code) > 4096 or not body.state:
            raise HTTPException(409, "A pending consent and its returned code/state are required")
        result = self.gate.payments.exchange_consent_callback(rec.consent_id, body.code, body.state)
        if result.consent_id != rec.consent_id:
            raise HTTPException(409, "Consent callback belongs to another run")
        return self.refresh(run)

    def cancel(self, run):
        with self._lock:
            self.gate.cancel(run, "operator stopped the technical rehearsal")
            self.persist()
            return self.view(run)


def operator(request: Request):
    key = os.environ.get("COVERAGE_RAIL_DEMO_KEY", "")
    if os.environ.get("DEMO_MODE") != "1" or not key:
        raise HTTPException(404, "Rail rehearsal is disabled")
    supplied = request.headers.get("x-coverage-demo-key", "")
    if not hmac.compare_digest(supplied, key):
        raise HTTPException(403, "Operator session required")


def manager(request: Request, _=Depends(operator)):
    with _manager_lock:
        return _manager(request)


def _manager(request: Request):
    if getattr(request.app.state, "rail_demo", None):
        return request.app.state.rail_demo
    # Only local services; no browser-supplied URLs, credentials, amount or gate token.
    mode = os.environ.get("PINE_MODE", "mock")
    if mode not in ("mock", "fallback_checkout") or not os.environ.get("GATE_HMAC_SECRET"):
        raise HTTPException(503, "Configure mock or fallback_checkout and the shared gate secret")
    pay_url = os.environ.get("PAYMENTS_URL", "http://127.0.0.1:8100")
    sim_url = os.environ.get("INSURER_SIM_URL", "http://127.0.0.1:8200")
    def health():
        with httpx.Client(timeout=5) as client:
            return client.get(pay_url + "/health").raise_for_status().json(), client.get(sim_url + "/health").raise_for_status().json()
    try:
        service = RailDemo(PaymentsClient(pay_url), InsurerSimClient(sim_url), mode=mode,
                          path=Path(os.environ.get("COVERAGE_RAIL_STATE_PATH", "data/rail-demo.json")),
                          return_url=os.environ.get("COVERAGE_WEB_URL", "http://127.0.0.1:3100") + "/sandbox-checkout",
                          health=health)
    except Exception:
        raise HTTPException(503, "Rail session storage needs reconciliation before starting a new run") from None
    request.app.state.rail_demo = service
    return service


def respond(call):
    try:
        return call()
    except GateError as exc:
        raise HTTPException(exc.http_status, exc.code) from None
    except ApiError as exc:
        raise HTTPException(502, exc.code) from None
    except httpx.HTTPError:
        raise HTTPException(503, "Rail service unavailable") from None


@router.get("/info")
def info(service=Depends(manager)):
    return respond(service.info)


@router.post("/runs", status_code=201)
def start(body: StartRun, service=Depends(manager)):
    return respond(lambda: service.start(body))


@router.get("/runs/{run}")
def status(run: str, service=Depends(manager)):
    return respond(lambda: service.refresh(run))


@router.post("/runs/{run}/execute", status_code=202)
def execute(run: str, service=Depends(manager)):
    return respond(lambda: service.execute(run))


@router.post("/runs/{run}/callback")
def exchange(run: str, body: Exchange, service=Depends(manager)):
    return respond(lambda: service.exchange(run, body))


@router.post("/runs/{run}/cancel")
def cancel(run: str, service=Depends(manager)):
    return respond(lambda: service.cancel(run))
