"""In-process fakes of payments (:8100) and insurer-sim (:8200) behind httpx.MockTransport.
Used by the unit tests and by `python -m app.gate demo` without --live. They follow the seams in
docs/plans/sections/rail-slice-interfaces.md section 4 and count every call so tests can prove what was NOT called."""
import json
from datetime import date, timedelta
import httpx
from app.clock import now_iso
from app.contracts.gate import ComparableTerms, FinalTerms, Receipt
from app.contracts.hashing import terms_hash
from app.gate.clients import InsurerSimClient, PaymentsClient
from app.gate.errors import GateTokenInvalid
from app.gate.scenarios import apply_scenario
from app.gate.token import verify_gate_token

RAIL_CAP_PAISE = 10_000_000  # Rs 1 lakh

def _reply(status: int, body: dict) -> httpx.Response:
    return httpx.Response(status, json=body)

def _error(status: int, code: str, message: str = "") -> httpx.Response:
    return _reply(status, {"error": {"code": code, "message": message or code, "details": {}}})

class FakeInsurerSim:
    def __init__(self, scenario: str = "match"):
        self.scenario = scenario
        self.proposals: dict[str, dict] = {}
        self.quotes: dict[str, FinalTerms] = {}
        self.issuances: dict[str, dict] = {}
        self.final_terms_calls = 0
        self.tamper = None  # optional hook: FinalTerms -> FinalTerms applied to each final-terms reply (tests only)
        self.gate = None  # optional hook: called with "final_terms" before each final-terms reply (used to block in concurrency tests)

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def client(self) -> InsurerSimClient:
        return InsurerSimClient("http://sim.test", transport=self.transport())

    def _final(self, context: dict, key: str) -> FinalTerms:
        terms = apply_scenario(self.scenario, ComparableTerms.model_validate(context))
        ref = f"qr_{key}"
        final = FinalTerms(quote_ref=ref, terms=terms, terms_hash=terms_hash(terms), fetched_at=now_iso(),
                           pay_url=f"http://localhost:8200/v1/quotes/{ref}/pay")
        self.quotes[ref] = final
        return final

    def issue(self, quote_ref: str, hash_: str, payment_ref: str) -> httpx.Response:
        final = self.quotes.get(quote_ref)
        if final is None:
            return _error(404, "QUOTE_NOT_FOUND")
        if final.terms_hash != hash_:
            return _error(409, "TERMS_HASH_MISMATCH")
        existing = self.issuances.get(quote_ref)
        if existing and existing["payment_ref"] != payment_ref:
            return _error(409, "ALREADY_ISSUED")
        t = final.terms
        start = date.fromisoformat(t.period_start)
        issuance = {"simulated_policy_ref": "SIM-POL-0001", "period_start": t.period_start,
                    "period_end": (start.replace(year=start.year + 1) - timedelta(days=1)).isoformat(), "product_id": t.product_id,
                    "uin": t.uin, "sum_insured_paise": t.sum_insured_paise, "premium_paise": t.premium_paise, "payment_ref": payment_ref}
        self.issuances[quote_ref] = issuance
        return _reply(200, {"issuance": {k: v for k, v in issuance.items() if k != "payment_ref"}})

    def handle(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        body = json.loads(request.content) if request.content else {}
        if method == "POST" and path == "/v1/proposals":
            pid = f"prop_{len(self.proposals) + 1}"
            self.proposals[pid] = body
            return _reply(200, {"proposal_id": pid})
        if method == "GET" and path.startswith("/v1/proposals/") and path.endswith("/final-terms"):
            pid = path.split("/")[3]
            if pid not in self.proposals:
                return _error(404, "PROPOSAL_NOT_FOUND")
            if self.gate:
                self.gate("final_terms")
            self.final_terms_calls += 1
            final = self._final(self.proposals[pid]["context"], pid)
            return _reply(200, (self.tamper(final) if self.tamper else final).model_dump(mode="json"))
        if method == "POST" and path == "/v1/renewal-quotes":
            self.final_terms_calls += 1
            return _reply(200, self._final(body["context"], f"renew_{self.final_terms_calls}").model_dump(mode="json"))
        if method == "PUT" and path == "/v1/_scenario":
            self.scenario = body["scenario"]
            return _reply(200, {"scenario": self.scenario})
        if method == "POST" and path.startswith("/v1/quotes/") and path.endswith("/issue"):
            return self.issue(path.split("/")[3], body["terms_hash"], body["payment_ref"])
        if method == "GET" and path.startswith("/v1/quotes/") and path.endswith("/issuance"):
            stored = self.issuances.get(path.split("/")[3])
            if stored is None:
                return _error(404, "NOT_ISSUED")
            return _reply(200, {"issuance": {k: v for k, v in stored.items() if k != "payment_ref"}})
        return _error(404, "NOT_FOUND", f"{method} {path}")

class FakePayments:
    """mode 'mock' (200 Receipt) or 'fallback_checkout' (202 pending Receipt, then polling)."""
    def __init__(self, sim: FakeInsurerSim, mode: str = "mock", *, consent_grant_after_polls: int = 1, mandate_active_after_polls: int = 1,
                 fail_executes: int = 0, checkout_polls_pending: int = 2, checkout_outcome: str = "succeeded"):
        self.sim, self.mode = sim, mode
        self.consent_grant_after_polls, self.mandate_active_after_polls = consent_grant_after_polls, mandate_active_after_polls
        self.fail_executes, self.checkout_polls_pending, self.checkout_outcome = fail_executes, checkout_polls_pending, checkout_outcome
        self.calls: list[tuple[str, str]] = []
        self.consent_polls = self.mandate_polls = 0
        self.receipts: dict[str, Receipt] = {}
        self.by_key: dict[str, str] = {}
        self.poll_counts: dict[str, int] = {}
        self.pending_terms: dict[str, tuple[str, str]] = {}  # payment_id -> (quote_ref, terms_hash)
        self.consent_requests: list[dict] = []
        self.mandate_requests: list[dict] = []

    @property
    def execute_calls(self) -> int:
        return sum(1 for m, p in self.calls if (m, p) == ("POST", "/payments/execute"))

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def client(self) -> PaymentsClient:
        return PaymentsClient("http://payments.test", transport=self.transport())

    def _receipt(self, n: int, amount: int, status: str, **kw) -> Receipt:
        return Receipt(payment_id=f"pay_FAKE{n:04d}", amount_paise=amount, status=status, mode=self.mode, created_at=now_iso(), **kw)

    def _execute(self, body: dict) -> httpx.Response:
        try:
            token = verify_gate_token(body["gate_token"])
        except GateTokenInvalid as e:
            return _error(403, "GATE_TOKEN_INVALID", e.reason)
        if (token["approval_id"], token["terms_hash"], token["quote_ref"], token["amount_paise"]) != (
                body["approval_id"], body["terms_hash"], body["quote_ref"], body["amount_paise"]):
            return _error(403, "GATE_TOKEN_INVALID", "body differs from token")
        key = body["idempotency_key"]
        if key in self.by_key:
            r = self.receipts[self.by_key[key]]
            return _reply(202 if r.status == "pending" else 200, r.model_dump(mode="json"))
        n = len(self.receipts) + 1
        if self.mode == "fallback_checkout":
            r = self._receipt(n, body["amount_paise"], "pending", pine_order_id=f"ord_FAKE{n:04d}", checkout_url=f"https://checkout.fake/{n}")
            self.pending_terms[r.payment_id] = (body["quote_ref"], body["terms_hash"])
            status = 202
        elif self.fail_executes > 0:
            self.fail_executes -= 1
            r, status = self._receipt(n, body["amount_paise"], "failed", failure_code="INSUFFICIENT_FUNDS"), 200
        else:
            r, status = self._receipt(n, body["amount_paise"], "succeeded", p3p_receipt="mock-receipt"), 200
            self.sim.issue(body["quote_ref"], body["terms_hash"], r.payment_id)
        self.receipts[r.payment_id] = r
        self.by_key[key] = r.payment_id
        return _reply(status, r.model_dump(mode="json"))

    def _get_payment(self, pid: str) -> httpx.Response:
        r = self.receipts.get(pid)
        if r is None:
            return _error(404, "PAYMENT_NOT_FOUND")
        if r.status == "pending":
            self.poll_counts[pid] = self.poll_counts.get(pid, 0) + 1
            if self.poll_counts[pid] > self.checkout_polls_pending:
                if self.checkout_outcome == "succeeded":
                    r = r.model_copy(update={"status": "succeeded"})
                    self.sim.issue(*self.pending_terms[pid], pid)
                elif self.checkout_outcome == "failed":
                    r = r.model_copy(update={"status": "failed", "failure_code": "CARD_DECLINED"})
                self.receipts[pid] = r
        return _reply(200, r.model_dump(mode="json"))

    def handle(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        self.calls.append((method, path))
        body = json.loads(request.content) if request.content else {}
        if (method, path) == ("POST", "/consents"):
            self.consent_requests.append(body)
            return _reply(201, {"consent_id": "consent_FAKE1", "consent_url": "https://consent.fake/c1", "status": "pending", "terms_binding": "local"})
        if method == "GET" and path.startswith("/consents/"):
            self.consent_polls += 1
            granted = self.consent_polls >= self.consent_grant_after_polls
            return _reply(200, {"consent_id": path.split("/")[2], "status": "granted" if granted else "pending", "terms_binding": "local"})
        if (method, path) == ("POST", "/mandates"):
            self.mandate_requests.append(body)
            if body["amount_paise"] > RAIL_CAP_PAISE:
                return _error(422, "AMOUNT_EXCEEDS_RAIL_CAP")
            if self.mode == "fallback_checkout":
                return _reply(200, {"mandate_id": "checkout", "rail": "CHECKOUT", "status": "active"})
            return _reply(200, {"mandate_id": "mandate_FAKE1", "rail": "UPI_OTM", "status": "pending"})
        if method == "GET" and path.startswith("/mandates/"):
            self.mandate_polls += 1
            active = self.mandate_polls >= self.mandate_active_after_polls
            return _reply(200, {"mandate_id": path.split("/")[2], "rail": "UPI_OTM", "status": "active" if active else "pending"})
        if (method, path) == ("POST", "/payments/execute"):
            return self._execute(body)
        if method == "GET" and path.startswith("/payments/"):
            return self._get_payment(path.split("/")[2])
        return _error(404, "NOT_FOUND", f"{method} {path}")

def make_fakes(mode: str = "mock", scenario: str = "match", **payments_kw) -> tuple[FakePayments, FakeInsurerSim]:
    sim = FakeInsurerSim(scenario)
    return FakePayments(sim, mode, **payments_kw), sim
