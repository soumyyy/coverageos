"""Gate state machine (S06 section 5). All network I/O goes through the typed clients; all time through `now` and `sleep`."""
import copy
import threading
import time
from dataclasses import dataclass
from typing import Callable
import httpx
from app import clock
from app.contracts.common import Evidence, SourceType
from app.contracts.gate import ApprovalSnapshot, Direction, FinalTerms, GateRecord, GateState, Receipt, Severity, TermChange, TermDiff
from app.contracts.hashing import terms_hash
from app.gate.clients import ApiError, ExecuteRequest, InsurerSimClient, Issuance, PaymentsClient, QuoteRequest
from app.gate.diff import diff_terms, format_rupees
from app.gate.errors import (
    ConsentNotGranted, ExecuteInProgress, IllegalTransition, MandateNotActive, PolicyholderNotConfirmed, UnacknowledgedUnknowns, UnknownApproval)
from app.gate.snapshot import MIN_CONFIRMATION_CONFIDENCE, approval_expiry
from app.gate.token import issue_gate_token
from app.ids import new_id

S = GateState
TRANSITIONS: dict[GateState, frozenset[GateState]] = {
    S.approved: frozenset({S.consent_pending, S.ready, S.cancelled, S.expired}),  # approved -> ready only when a re-approval reuses the mandate
    S.consent_pending: frozenset({S.mandate_pending, S.cancelled, S.expired}),
    S.mandate_pending: frozenset({S.ready, S.cancelled, S.expired}),
    S.ready: frozenset({S.rechecking, S.cancelled, S.expired}),
    S.rechecking: frozenset({S.matched, S.paused_terms_changed, S.ready, S.cancelled}),  # -> ready when insurer-sim cannot be reached
    S.matched: frozenset({S.paying, S.cancelled}),
    S.paying: frozenset({S.paid, S.payment_failed}),  # never cancellable: money may be in flight
    S.paid: frozenset({S.memory_updated}),
    S.payment_failed: frozenset({S.rechecking, S.cancelled, S.expired}),
    S.paused_terms_changed: frozenset({S.reapproval_required, S.cancelled, S.expired}),
    S.memory_updated: frozenset(), S.reapproval_required: frozenset(), S.cancelled: frozenset(), S.expired: frozenset(),
}
IN_FLIGHT = frozenset({S.rechecking, S.matched, S.paying})
POLL_TIMEOUT_S = {"fallback_checkout": 180.0}
DEFAULT_POLL_TIMEOUT_S = 30.0

@dataclass
class _Ctx:
    request: QuoteRequest
    proposal_id: str | None = None
    consent_url: str | None = None
    mandate_status: str | None = None
    mandate_amount_paise: int | None = None
    attempt: int = 1
    in_progress: bool = False
    checkout_url: str | None = None
    issuance: Issuance | None = None

class GateService:
    def __init__(self, payments: PaymentsClient, sim: InsurerSimClient, *, now: Callable[[], str] = clock.now_iso,
                 sleep: Callable[[float], None] = time.sleep, audit: Callable[[dict], None] | None = None,
                 on_paid: Callable[[GateRecord, Issuance | None], None] | None = None,
                 return_url: str = "http://localhost:3000/approval/return", poll_interval_s: float = 2.0, issuance_retries: int = 5):
        self.payments, self.sim, self.now, self.sleep = payments, sim, now, sleep
        self.audit_log: list[dict] = []
        self._audit = audit
        self.on_paid, self.return_url = on_paid, return_url
        self.poll_interval_s, self.issuance_retries = poll_interval_s, issuance_retries
        self._records: dict[str, GateRecord] = {}
        self._ctx: dict[str, _Ctx] = {}
        self._lock = threading.RLock()

    # ---- bookkeeping -------------------------------------------------------------------------------------------------
    def _emit(self, type_: str, rec: GateRecord, summary: str, data: dict | None = None) -> None:
        event = {"type": type_, "household_id": rec.approval.household_id, "at": self.now(), "summary": summary,
                 "data": {"approval_id": rec.approval.approval_id, **(data or {})}}
        self.audit_log.append(event)
        if self._audit:
            self._audit(event)

    def _get(self, approval_id: str) -> tuple[GateRecord, _Ctx]:
        try:
            return self._records[approval_id], self._ctx[approval_id]
        except KeyError:
            raise UnknownApproval(approval_id) from None

    def get(self, approval_id: str) -> GateRecord:
        with self._lock:
            return copy.deepcopy(self._get(approval_id)[0])

    def consent_url(self, approval_id: str) -> str | None:
        return self._get(approval_id)[1].consent_url

    def checkout_url(self, approval_id: str) -> str | None:
        return self._get(approval_id)[1].checkout_url

    def issuance(self, approval_id: str) -> Issuance | None:
        return self._get(approval_id)[1].issuance

    def _move(self, rec: GateRecord, to: GateState, reason: str, data: dict | None = None) -> None:
        """The only place state changes. Illegal pairs raise; every move lands in history and the audit log."""
        with self._lock:
            if to not in TRANSITIONS[rec.state]:
                raise IllegalTransition(f"{rec.state.value} -> {to.value}")
            rec.history.append({"from": rec.state.value, "to": to.value, "at": self.now(), "reason": reason})
            rec.state = to
            kind = "paused" if to == S.paused_terms_changed else to.value
            self._emit(f"gate.{kind}", rec, f"{rec.approval.approval_id}: {rec.history[-1]['from']} -> {to.value} ({reason})", data)

    def _register(self, approval: ApprovalSnapshot, ctx: _Ctx) -> GateRecord:
        with self._lock:
            if approval.approval_id in self._records:
                raise IllegalTransition(f"approval {approval.approval_id} already started")
            rec = GateRecord(approval=approval, state=S.approved, history=[])
            self._records[approval.approval_id], self._ctx[approval.approval_id] = rec, ctx
            self._emit("gate.approved", rec, f"approval {approval.approval_id} created", {"terms_hash": approval.terms_hash})
            return rec

    def _expire_if_due(self, rec: GateRecord) -> bool:
        with self._lock:
            if rec.state not in IN_FLIGHT and TRANSITIONS[rec.state] & {S.expired} and self.now() > rec.approval.expires_at:
                self._move(rec, S.expired, "past expires_at")
                return True
            return False

    def _until(self, fn: Callable[[], GateRecord], timeout_s: float, retry_on: type[Exception]) -> GateRecord:
        tries = max(1, int(timeout_s // self.poll_interval_s))
        for i in range(tries):
            try:
                return fn()
            except retry_on:
                if i == tries - 1:
                    raise
                self.sleep(self.poll_interval_s)
        raise AssertionError("unreachable")

    # ---- consent and mandate -----------------------------------------------------------------------------------------
    def start(self, approval: ApprovalSnapshot, request: QuoteRequest) -> GateRecord:
        """approved -> consent_pending."""
        ctx = _Ctx(request=request)
        rec = self._register(approval, ctx)
        consent = self.payments.create_consent(approval.approval_id, approval.max_payable_paise, approval.terms_hash,
                                               approval.expires_at, self.return_url)
        rec.consent_id, ctx.consent_url = consent.consent_id, consent.consent_url
        self._move(rec, S.consent_pending, "consent requested")
        return self.get(approval.approval_id)

    def on_consent(self, approval_id: str) -> GateRecord:
        """consent_pending -> mandate_pending, once payments reports the consent granted."""
        rec, ctx = self._get(approval_id)
        if self._expire_if_due(rec):
            return self.get(approval_id)
        if rec.state != S.consent_pending:
            raise IllegalTransition(f"on_consent from {rec.state.value}")
        status = self.payments.get_consent(rec.consent_id).status
        if status == "pending":
            raise ConsentNotGranted("consent is still pending")
        if status in ("denied", "expired"):
            self._move(rec, S.cancelled if status == "denied" else S.expired, f"consent {status}")
            return self.get(approval_id)
        mandate = self.payments.create_mandate(approval_id, rec.consent_id, rec.approval.max_payable_paise)
        rec.mandate_id, ctx.mandate_status, ctx.mandate_amount_paise = mandate.mandate_id, mandate.status, rec.approval.max_payable_paise
        self._move(rec, S.mandate_pending, "consent granted, mandate created")
        return self.get(approval_id)

    def on_mandate_active(self, approval_id: str) -> GateRecord:
        """mandate_pending -> ready."""
        rec, ctx = self._get(approval_id)
        if self._expire_if_due(rec):
            return self.get(approval_id)
        if rec.state != S.mandate_pending:
            raise IllegalTransition(f"on_mandate_active from {rec.state.value}")
        if ctx.mandate_status != "active":
            ctx.mandate_status = self.payments.get_mandate(rec.mandate_id).status
        if ctx.mandate_status == "pending":
            raise MandateNotActive("mandate is still pending")
        if ctx.mandate_status in ("failed", "expired"):
            self._move(rec, S.cancelled, f"mandate {ctx.mandate_status}")
            return self.get(approval_id)
        self._move(rec, S.ready, "mandate active")
        return self.get(approval_id)

    def await_consent(self, approval_id: str, timeout_s: float = 180.0) -> GateRecord:
        return self._until(lambda: self.on_consent(approval_id), timeout_s, ConsentNotGranted)

    def await_mandate(self, approval_id: str, timeout_s: float = 30.0) -> GateRecord:
        return self._until(lambda: self.on_mandate_active(approval_id), timeout_s, MandateNotActive)

    # ---- cancel ------------------------------------------------------------------------------------------------------
    def cancel(self, approval_id: str, reason: str) -> GateRecord:
        with self._lock:
            rec, _ = self._get(approval_id)
            self._move(rec, S.cancelled, reason)
            return self.get(approval_id)
