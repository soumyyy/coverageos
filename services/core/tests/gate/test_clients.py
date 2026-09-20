import httpx
import pytest
from app.contracts import builders
from app.gate.clients import ApiError, ExecuteRequest, PaymentsClient, QuoteRequest
from app.gate.fakes import make_fakes
from app.gate.token import issue_gate_token

HASH = "sha256:" + "d" * 64

def exec_req(key="k1", amount=5_200_000, token_amount=None, quote_ref="qr_prop_1"):
    tok = issue_gate_token("apr_C1", HASH, quote_ref, amount if token_amount is None else token_amount)
    return ExecuteRequest(approval_id="apr_C1", gate_token=tok, quote_ref=quote_ref, pay_url="http://localhost:8200/v1/quotes/x/pay",
                          amount_paise=amount, terms_hash=HASH, idempotency_key=key)

def quote_request():
    return QuoteRequest.for_approval(builders.approval_a(), "persona_a")

def test_consent_and_mandate_round_trip():
    pay, _ = make_fakes()
    c = pay.client()
    consent = c.create_consent("apr_C1", 5_200_000, HASH, "2026-09-28T10:00:00.000000Z", "http://localhost:3000/return")
    assert (consent.consent_id, consent.status, consent.terms_binding) == ("consent_FAKE1", "pending", "local")
    assert pay.consent_requests[0]["max_txn_paise"] == 5_200_000 and pay.consent_requests[0]["terms_hash"] == HASH
    assert c.get_consent(consent.consent_id).status == "granted"
    assert c.create_mandate("apr_C1", consent.consent_id, 5_200_000).status == "pending"
    assert c.get_mandate("mandate_FAKE1").status == "active"

def test_mandate_over_rail_cap_is_a_typed_error():
    pay, _ = make_fakes()
    with pytest.raises(ApiError) as e:
        pay.client().create_mandate("apr_C1", "consent_FAKE1", 10_000_001)
    assert (e.value.status, e.value.code) == (422, "AMOUNT_EXCEEDS_RAIL_CAP")

def test_fallback_checkout_mandate_is_a_no_op_that_is_active():
    pay, _ = make_fakes("fallback_checkout")
    m = pay.client().create_mandate("apr_C1", "consent_FAKE1", 5_200_000)
    assert (m.mandate_id, m.rail, m.status) == ("checkout", "CHECKOUT", "active")

def test_execute_mock_returns_a_succeeded_receipt_and_replays_by_idempotency_key():
    pay, sim = make_fakes()
    sim.quotes["qr_prop_1"] = builders.final_terms_match_a().model_copy(update={"terms_hash": HASH, "quote_ref": "qr_prop_1"})
    r1 = pay.client().execute(exec_req())
    r2 = pay.client().execute(exec_req())
    assert r1.status == "succeeded" and r1.mode == "mock" and r1 == r2 and len(pay.receipts) == 1

def test_execute_fallback_checkout_is_pending_with_a_checkout_url_then_polls_to_succeeded():
    pay, sim = make_fakes("fallback_checkout", checkout_polls_pending=1)
    sim.quotes["qr_prop_1"] = builders.final_terms_match_a().model_copy(update={"terms_hash": HASH, "quote_ref": "qr_prop_1"})
    c = pay.client()
    r = c.execute(exec_req())
    assert (r.status, r.mode, r.checkout_url, r.pine_order_id) == ("pending", "fallback_checkout", "https://checkout.fake/1", "ord_FAKE0001")
    assert c.get_payment(r.payment_id).status == "pending"
    assert c.get_payment(r.payment_id).status == "succeeded"
    assert "qr_prop_1" in sim.issuances

def test_execute_with_a_tampered_or_mismatched_token_is_403():
    pay, _ = make_fakes()
    with pytest.raises(ApiError) as e:
        pay.client().execute(exec_req(amount=5_200_000, token_amount=100))
    assert (e.value.status, e.value.code) == (403, "GATE_TOKEN_INVALID")
    bad = exec_req().model_copy(update={"gate_token": "nope"})
    with pytest.raises(ApiError) as e:
        pay.client().execute(bad)
    assert e.value.code == "GATE_TOKEN_INVALID" and pay.receipts == {}

def test_insurer_sim_proposal_final_terms_and_issuance():
    _, sim = make_fakes(scenario="room_rent_modified")
    c = sim.client()
    pid = c.create_proposal(quote_request())
    final = c.get_final_terms(pid)
    assert final.quote_ref == "qr_prop_1" and final.terms.premium_paise == 4_836_000 and sim.final_terms_calls == 1
    assert c.get_issuance(final.quote_ref) is None
    sim.issue(final.quote_ref, final.terms_hash, "pay_1")
    assert c.get_issuance(final.quote_ref).simulated_policy_ref == "SIM-POL-0001"

def test_insurer_sim_renewal_quote_and_unknown_proposal():
    _, sim = make_fakes()
    c = sim.client()
    assert c.renewal_quote(quote_request()).terms.premium_paise == 5_200_000
    with pytest.raises(ApiError) as e:
        c.get_final_terms("prop_missing")
    assert e.value.code == "PROPOSAL_NOT_FOUND"

def test_issue_rejects_wrong_hash_and_a_second_payment_ref():
    _, sim = make_fakes()
    final = sim.client().get_final_terms(sim.client().create_proposal(quote_request()))
    assert sim.issue(final.quote_ref, "sha256:wrong", "p1").status_code == 409
    assert sim.issue(final.quote_ref, final.terms_hash, "p1").status_code == 200
    assert sim.issue(final.quote_ref, final.terms_hash, "p1").status_code == 200  # idempotent replay
    assert sim.issue(final.quote_ref, final.terms_hash, "p2").status_code == 409

def test_non_envelope_errors_still_raise_api_error():
    client = PaymentsClient("http://x.test", transport=httpx.MockTransport(lambda r: httpx.Response(502, text="bad gateway")))
    with pytest.raises(ApiError) as e:
        client.get_consent("c")
    assert (e.value.status, e.value.code) == (502, "HTTP_ERROR")
