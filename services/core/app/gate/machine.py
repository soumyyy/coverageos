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
        self._checkpoint_revision = 0

    def checkpoint(self) -> dict:
        """Private operator storage, never a browser response. Preserve attempt keys and pending orders."""
        with self._lock:
            self._checkpoint_revision += 1
            runs = {}
            for key, rec in self._records.items():
                ctx = self._ctx[key]
                runs[key] = {"record": rec.model_dump(mode="json"), "context": {
                    "request": ctx.request.model_dump(mode="json"), "proposal_id": ctx.proposal_id,
                    "consent_url": ctx.consent_url, "mandate_status": ctx.mandate_status,
                    "mandate_amount_paise": ctx.mandate_amount_paise, "attempt": ctx.attempt,
                    "checkout_url": ctx.checkout_url,
                    "issuance": ctx.issuance.model_dump(mode="json") if ctx.issuance else None,
                }}
            return {"version": 1, "revision": self._checkpoint_revision, "runs": runs,
                    "audit_log": copy.deepcopy(self.audit_log)}

    def restore(self, saved: dict) -> None:
        """Recover a checkpoint without executing anything. Pending payments keep their original key."""
        with self._lock:
            if self._records or saved.get("version") != 1:
                raise ValueError("invalid gate checkpoint")
            records, contexts = {}, {}
            for key, item in saved["runs"].items():
                rec = GateRecord.model_validate(item["record"])
                data = item["context"]
                if key != rec.approval.approval_id or data["attempt"] < 1:
                    raise ValueError("invalid checkpoint approval")
                # These phases precede the persisted `paying` transition and any payment call.
                if rec.state in (S.rechecking, S.matched):
                    rec.history.append({"from": rec.state.value, "to": S.ready.value, "at": self.now(),
                                        "reason": "restart before payment; fresh recheck required"})
                    rec.state = S.ready
                records[key] = rec
                contexts[key] = _Ctx(request=QuoteRequest.model_validate(data["request"]),
                    proposal_id=data.get("proposal_id"), consent_url=data.get("consent_url"),
                    mandate_status=data.get("mandate_status"), mandate_amount_paise=data.get("mandate_amount_paise"),
                    attempt=data["attempt"], checkout_url=data.get("checkout_url"),
                    issuance=Issuance.model_validate(data["issuance"]) if data.get("issuance") else None)
            self._records, self._ctx = records, contexts
            self._checkpoint_revision = saved["revision"]
            self.audit_log = saved["audit_log"]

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

    # ---- execute -----------------------------------------------------------------------------------------------------
    def execute(self, approval_id: str) -> GateRecord:
        with self._lock:
            rec, ctx = self._get(approval_id)
            if ctx.in_progress or rec.state in IN_FLIGHT:
                raise ExecuteInProgress(f"execute already running or payment in flight for {approval_id} ({rec.state.value})")
            if self._expire_if_due(rec):
                return self.get(approval_id)
            self._move(rec, S.rechecking, "execute")  # IllegalTransition unless ready or payment_failed
            ctx.in_progress = True
        try:
            self._run(rec, ctx)
        finally:
            with self._lock:
                ctx.in_progress = False
        return self.get(approval_id)

    def _fetch_final(self, ctx: _Ctx) -> FinalTerms:
        """Never cached: every execute, retries included, asks insurer-sim again."""
        if ctx.request.action.value == "renew":
            return self.sim.renewal_quote(ctx.request)
        if ctx.proposal_id is None:
            ctx.proposal_id = self.sim.create_proposal(ctx.request)
        return self.sim.get_final_terms(ctx.proposal_id)

    def _check(self, approval: ApprovalSnapshot, final: FinalTerms) -> TermDiff:
        """diff_terms plus the two guards that do not depend on it: the amount cap and the final hash."""
        diff = diff_terms(approval.terms, final.terms)
        extra: list[TermChange] = []
        if final.terms.premium_paise > approval.max_payable_paise and not any(c.path == "premium_paise" for c in diff.changes):
            extra.append(TermChange(path="premium_paise", approved=approval.max_payable_paise, final=final.terms.premium_paise,
                                    severity=Severity.material, direction=Direction.worse,
                                    message=f"Premium {format_rupees(final.terms.premium_paise)} is above the approved maximum {format_rupees(approval.max_payable_paise)}"))
        if terms_hash(final.terms) != final.terms_hash:
            extra.append(TermChange(path="terms_hash", approved=None, final=final.terms_hash, severity=Severity.material,
                                    direction=Direction.neutral, message="Insurer terms hash does not match the terms it returned"))
        matched = diff.matched and not extra and final.terms.premium_paise <= approval.max_payable_paise
        return TermDiff(matched=matched, changes=diff.changes + extra)

    def _run(self, rec: GateRecord, ctx: _Ctx) -> None:
        approval = rec.approval
        try:  # nothing here moves money, so any failure returns the record to `ready`
            final = self._fetch_final(ctx)
            diff = self._check(approval, final)
            token = issue_gate_token(approval.approval_id, final.terms_hash, final.quote_ref, final.terms.premium_paise) if diff.matched else None
        except Exception as e:
            self._back_to_ready(rec, e)
            raise
        rec.last_final_terms, rec.last_diff = final, diff
        if not diff.matched:
            self._move(rec, S.paused_terms_changed, "final terms differ from the approval",
                       {"changes": [{"path": c.path, "severity": c.severity.value} for c in diff.changes]})
            return
        self._move(rec, S.matched, "final terms match the approval")
        self._move(rec, S.paying, "payment started")
        self._send(rec, ctx, token)

    def _back_to_ready(self, rec: GateRecord, error: Exception) -> None:
        """Recheck failed before any payment call. A concurrent cancel may already have moved the record; leave that alone."""
        with self._lock:
            if rec.state == S.rechecking:
                self._move(rec, S.ready, "recheck unavailable", {"error": getattr(error, "code", type(error).__name__)})

    def _send(self, rec: GateRecord, ctx: _Ctx, token: str | None = None) -> None:
        """Call payments.execute for the record's last final terms. The idempotency key is per attempt, so replaying it is safe."""
        final, approval_id = rec.last_final_terms, rec.approval.approval_id
        token = token or issue_gate_token(approval_id, final.terms_hash, final.quote_ref, final.terms.premium_paise)
        req = ExecuteRequest(approval_id=approval_id, gate_token=token, quote_ref=final.quote_ref, pay_url=final.pay_url,
                             amount_paise=final.terms.premium_paise, terms_hash=final.terms_hash,
                             idempotency_key=f"{approval_id}:{ctx.attempt}")
        try:
            receipt = self.payments.execute(req)
        except ApiError as e:
            self._fail(rec, ctx, e.code, definitive=True)
            return
        except httpx.HTTPError:
            self._fail(rec, ctx, "PAYMENTS_UNREACHABLE", definitive=False)  # same idempotency key on retry
            return
        except Exception as e:  # e.g. an unparseable 2xx: money may have moved, so stay `paying`; poll_payment replays the same key
            self._emit("payment.outcome_unknown", rec, "payment outcome unknown", {"error": type(e).__name__})
            raise
        self._settle(rec, ctx, receipt)

    # ---- payment outcome ---------------------------------------------------------------------------------------------
    def _settle(self, rec: GateRecord, ctx: _Ctx, receipt: Receipt) -> None:
        rec.receipt = receipt
        if receipt.status == "succeeded":
            self._paid(rec, ctx)
        elif receipt.status == "failed":
            self._fail(rec, ctx, receipt.failure_code or "PAYMENT_FAILED", definitive=True)
        else:
            ctx.checkout_url = receipt.checkout_url
            self._emit("payment.initiated", rec, "payment pending", {"payment_id": receipt.payment_id, "checkout_url": receipt.checkout_url})
            self._poll(rec, ctx)

    def _poll(self, rec: GateRecord, ctx: _Ctx) -> None:
        """Poll GET /payments/:id every poll_interval_s: 180 s in fallback_checkout (a customer is paying by card), 30 s otherwise.
        On timeout the record stays `paying`: the customer may still complete checkout, so a retry must not start a second order."""
        timeout = POLL_TIMEOUT_S.get(rec.receipt.mode, DEFAULT_POLL_TIMEOUT_S)
        for i in range(max(1, int(timeout // self.poll_interval_s))):
            receipt = self.payments.get_payment(rec.receipt.payment_id)
            rec.receipt = receipt
            if receipt.status != "pending":
                self._settle(rec, ctx, receipt)
                return
            self.sleep(self.poll_interval_s)

    def poll_payment(self, approval_id: str) -> GateRecord:
        """Resume a record left in `paying`: after a poll timeout, poll the payment; with no receipt (unknown outcome), replay
        the execute call under the same idempotency key, which payments answers with the original Receipt and no second order."""
        with self._lock:
            rec, ctx = self._get(approval_id)
            if rec.state != S.paying:
                raise IllegalTransition(f"poll_payment from {rec.state.value}")
            if ctx.in_progress:
                raise ExecuteInProgress(approval_id)
            ctx.in_progress = True
        try:
            if rec.receipt is None:
                self._send(rec, ctx)
            else:
                self._poll(rec, ctx)
        finally:
            with self._lock:
                ctx.in_progress = False
        return self.get(approval_id)

    def _fail(self, rec: GateRecord, ctx: _Ctx, code: str, *, definitive: bool) -> None:
        if definitive:
            ctx.attempt += 1  # the next execute gets a fresh idempotency key
        self._move(rec, S.payment_failed, "payment failed", {"failure_code": code})

    def _paid(self, rec: GateRecord, ctx: _Ctx) -> None:
        self._move(rec, S.paid, "payment succeeded", {"payment_id": rec.receipt.payment_id})
        quote_ref = rec.last_final_terms.quote_ref
        for i in range(self.issuance_retries):
            try:
                ctx.issuance = self.sim.get_issuance(quote_ref)
            except Exception:  # issuance is best effort; the payment already succeeded
                ctx.issuance = None
            if ctx.issuance is not None:
                break
            self.sleep(self.poll_interval_s)
        if self.on_paid is not None:
            self.on_paid(copy.deepcopy(rec), ctx.issuance)
            self._move(rec, S.memory_updated, "memory updated")

    # ---- re-approval -------------------------------------------------------------------------------------------------
    def reapprove(self, approval_id: str, approved_by: str, acknowledged_unknowns: list[str],
                  policyholder_confirmation: Evidence | None = None) -> GateRecord:
        """paused_terms_changed -> reapproval_required (old); a new ApprovalSnapshot is built from last_final_terms.
        A premium within the existing mandate reuses it (approved -> ready); a higher premium needs a new consent and mandate.
        `policyholder_confirmation` of type user_input must be minted by the API layer from the policyholder's own session only."""
        with self._lock:
            old, old_ctx = self._get(approval_id)
            if old.state != S.paused_terms_changed or old.last_final_terms is None:
                raise IllegalTransition(f"reapprove from {old.state.value}")
            missing = sorted(set(old.approval.acknowledged_unknowns) - set(acknowledged_unknowns))
            if missing:
                raise UnacknowledgedUnknowns(missing)
            evidence_id = None
            if old.approval.policyholder_confirmation_evidence_id is not None:  # the old approver was not the policyholder
                ok = (policyholder_confirmation is not None and policyholder_confirmation.confidence >= MIN_CONFIRMATION_CONFIDENCE
                      and policyholder_confirmation.source_type in (SourceType.user_input, SourceType.household_communication))
                if not ok:
                    raise PolicyholderNotConfirmed("the changed terms need a fresh policyholder confirmation")
                evidence_id = policyholder_confirmation.id
            final = old.last_final_terms
            now = self.now()
            new_approval = ApprovalSnapshot(
                approval_id=new_id("apr"), recommendation_id=old.approval.recommendation_id, candidate_id=old.approval.candidate_id,
                household_id=old.approval.household_id, terms=final.terms, terms_hash=terms_hash(final.terms),
                acknowledged_unknowns=sorted(set(acknowledged_unknowns)), max_payable_paise=final.terms.premium_paise,
                approved_by_member_token=approved_by, approved_at=now, expires_at=approval_expiry(now, final.terms.period_start),
                supersedes_approval_id=approval_id, policyholder_confirmation_evidence_id=evidence_id)
            reuse = old_ctx.mandate_amount_paise is not None and new_approval.max_payable_paise <= old_ctx.mandate_amount_paise
            consent = None
            if not reuse:  # ask payments first: if it fails nothing has changed and the old record stays paused for a retry
                consent = self.payments.create_consent(new_approval.approval_id, new_approval.max_payable_paise, new_approval.terms_hash,
                                                       new_approval.expires_at, self.return_url)
            self._move(old, S.reapproval_required, "superseded by a new approval", {"new_approval_id": new_approval.approval_id})
            ctx = _Ctx(request=old_ctx.request, proposal_id=old_ctx.proposal_id)  # same proposal: its final terms are what was re-approved
            new = self._register(new_approval, ctx)
            if reuse:
                new.consent_id, new.mandate_id = old.consent_id, old.mandate_id
                ctx.mandate_status, ctx.mandate_amount_paise = "active", old_ctx.mandate_amount_paise
                self._move(new, S.ready, "premium within the existing mandate: mandate reused")
            else:
                new.consent_id, ctx.consent_url = consent.consent_id, consent.consent_url
                self._move(new, S.consent_pending, "new consent requested: premium above the earlier mandate")
        return self.get(new_approval.approval_id)
