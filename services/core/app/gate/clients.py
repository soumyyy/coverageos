"""Typed httpx clients for payments (:8100) and insurer-sim (:8200). Seams are fixed in docs/plans/sections/rail-slice-interfaces.md section 4."""
from typing import Literal
import httpx
from pydantic import BaseModel, ConfigDict
from app.contracts.continuity import Action
from app.contracts.gate import ApprovalSnapshot, FinalTerms, Receipt

class ApiError(Exception):
    """A non-2xx reply carrying the shared error envelope {"error": {code, message, details}}."""
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(f"{status} {code}: {message}")
        self.status, self.code, self.message, self.details = status, code, message, details or {}

class Wire(BaseModel):
    model_config = ConfigDict(extra="ignore")  # tolerate fields the other service adds

class ConsentCreated(Wire):
    consent_id: str
    consent_url: str | None = None
    status: Literal["pending", "granted", "denied", "expired"] = "pending"
    terms_binding: str | None = None

class ConsentStatus(Wire):
    consent_id: str
    status: Literal["pending", "granted", "denied", "expired"]
    terms_binding: str | None = None

class Mandate(Wire):
    mandate_id: str
    rail: str | None = None
    status: Literal["pending", "active", "failed", "expired"]

class ExecuteRequest(Wire):
    approval_id: str
    gate_token: str
    quote_ref: str
    pay_url: str
    amount_paise: int
    terms_hash: str
    idempotency_key: str

class Issuance(Wire):
    simulated_policy_ref: str
    period_start: str
    period_end: str
    product_id: str
    uin: str
    sum_insured_paise: int
    premium_paise: int

class QuoteRequest(Wire):
    """What insurer-sim needs to rebuild final terms. `context` is the approved ComparableTerms (S10 section 2)."""
    action: Action
    product_id: str
    sum_insured_paise: int
    member_tokens: list[str]
    persona_id: str
    period_start: str
    context: dict
    policy_token: str | None = None

    @classmethod
    def for_approval(cls, approval: ApprovalSnapshot, persona_id: str, policy_token: str | None = None) -> "QuoteRequest":
        t = approval.terms
        return cls(action=t.action, product_id=t.product_id, sum_insured_paise=t.sum_insured_paise, member_tokens=t.member_tokens,
                   persona_id=persona_id, period_start=t.period_start, context=t.model_dump(mode="json"), policy_token=policy_token)

    def proposal_body(self) -> dict:
        return self.model_dump(mode="json", exclude={"policy_token"})

    def renewal_body(self) -> dict:
        return self.model_dump(mode="json", exclude={"action"})

def _raise_for_error(resp: httpx.Response) -> None:
    if resp.is_success:
        return
    try:
        err = resp.json()["error"]
        raise ApiError(resp.status_code, err["code"], err.get("message", ""), err.get("details"))
    except (ValueError, KeyError, TypeError):
        raise ApiError(resp.status_code, "HTTP_ERROR", resp.text[:200]) from None

class _Base:
    def __init__(self, base_url: str, *, transport: httpx.BaseTransport | None = None, timeout: float = 15.0):
        self._http = httpx.Client(base_url=base_url, transport=transport, timeout=timeout)

    def _call(self, method: str, path: str, body: dict | None = None) -> httpx.Response:
        resp = self._http.request(method, path, json=body)
        _raise_for_error(resp)
        return resp

    def close(self) -> None:
        self._http.close()

class PaymentsClient(_Base):
    def __init__(self, base_url: str = "http://localhost:8100", **kw):
        super().__init__(base_url, **kw)

    def create_consent(self, approval_id: str, max_txn_paise: int, terms_hash: str, expires_at: str, return_url: str) -> ConsentCreated:
        body = dict(approval_id=approval_id, max_txn_paise=max_txn_paise, terms_hash=terms_hash, expires_at=expires_at, return_url=return_url)
        return ConsentCreated.model_validate(self._call("POST", "/consents", body).json())

    def get_consent(self, consent_id: str) -> ConsentStatus:
        return ConsentStatus.model_validate(self._call("GET", f"/consents/{consent_id}").json())

    def exchange_consent_callback(self, consent_id: str, code: str, state: str) -> ConsentStatus:
        return ConsentStatus.model_validate(self._call("POST", f"/consents/{consent_id}/callback", {"code": code, "state": state}).json())

    def create_mandate(self, approval_id: str, consent_id: str, amount_paise: int) -> Mandate:
        body = dict(approval_id=approval_id, consent_id=consent_id, amount_paise=amount_paise)
        return Mandate.model_validate(self._call("POST", "/mandates", body).json())

    def get_mandate(self, mandate_id: str) -> Mandate:
        return Mandate.model_validate(self._call("GET", f"/mandates/{mandate_id}").json())

    def execute(self, req: ExecuteRequest) -> Receipt:
        """200 (mock, sandbox) or 202 (fallback_checkout, status pending) both carry a Receipt."""
        return Receipt.model_validate(self._call("POST", "/payments/execute", req.model_dump(mode="json")).json())

    def get_payment(self, payment_id: str) -> Receipt:
        return Receipt.model_validate(self._call("GET", f"/payments/{payment_id}").json())

class InsurerSimClient(_Base):
    def __init__(self, base_url: str = "http://localhost:8200", **kw):
        super().__init__(base_url, **kw)

    def create_proposal(self, req: QuoteRequest) -> str:
        return self._call("POST", "/v1/proposals", req.proposal_body()).json()["proposal_id"]

    def get_final_terms(self, proposal_id: str) -> FinalTerms:
        return FinalTerms.model_validate(self._call("GET", f"/v1/proposals/{proposal_id}/final-terms").json())

    def renewal_quote(self, req: QuoteRequest) -> FinalTerms:
        return FinalTerms.model_validate(self._call("POST", "/v1/renewal-quotes", req.renewal_body()).json())

    def get_issuance(self, quote_ref: str) -> Issuance | None:
        resp = self._http.get(f"/v1/quotes/{quote_ref}/issuance")
        if resp.status_code == 404:
            return None
        _raise_for_error(resp)
        body = resp.json()
        return Issuance.model_validate(body.get("issuance", body))

    def set_scenario(self, scenario: str) -> None:
        """Operator control; the real service only answers when DEMO_MODE=1."""
        self._call("PUT", "/v1/_scenario", {"scenario": scenario})
