"""Receipt carries the tier-3 checkout link and a surfaced failure code (S07 spike findings, 2026-09-20)."""
from app.contracts.gate import Receipt


def _base(**extra):
    return dict(payment_id="pay_T1", amount_paise=2_450_000, created_at="2026-09-25T10:00:00.000000Z", **extra)


def test_pending_checkout_receipt_has_url():
    r = Receipt(**_base(status="pending", mode="fallback_checkout", checkout_url="https://pluraluat.v2.pinepg.in/pay?x=1"))
    assert r.checkout_url.startswith("https://")
    assert r.failure_code is None


def test_failed_receipt_surfaces_code():
    r = Receipt(**_base(status="failed", mode="mock", failure_code="TERMS_HASH_MISMATCH"))
    assert r.failure_code == "TERMS_HASH_MISMATCH"


def test_new_fields_default_to_none():
    r = Receipt(**_base(status="succeeded", mode="mock"))
    assert r.checkout_url is None and r.failure_code is None
