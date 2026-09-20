"""Rail-slice CLI: `python -m app.gate demo --scenario match|room_rent_modified|port_underwriting_loading [--live] [--mode ...]`.
Takes the household A fixture recommendation through approval, consent, mandate, final-terms recheck, then pay or pause.
Without --live it runs against the in-process fakes (app.gate.fakes). With --live it talks to payments (:8100) and insurer-sim (:8200)."""
import argparse
import os
import sys
import time
from dataclasses import dataclass
from typing import TextIO
from app import clock
from app.contracts import builders
from app.contracts.common import SourceType
from app.contracts.gate import GateRecord, GateState
from app.gate.clients import InsurerSimClient, PaymentsClient, QuoteRequest
from app.gate.diff import format_rupees
from app.gate.fakes import FakePayments, make_fakes
from app.gate.fixture_registry import FixtureRegistry
from app.gate.machine import GateService
from app.gate.snapshot import create_approval

SCENARIOS = ("match", "room_rent_modified", "port_underwriting_loading")
EXPECTED = {"match": {GateState.paid, GateState.memory_updated}, "room_rent_modified": {GateState.paused_terms_changed},
            "port_underwriting_loading": {GateState.paused_terms_changed}}
ACK = ["BONUS_TRANSFER_TERMS", "ENHANCEMENT_UNDERWRITING"]

@dataclass
class DemoResult:
    scenario: str
    record: GateRecord
    execute_calls: int | None   # known only for the in-process fakes
    reapproved: GateRecord | None = None

    @property
    def ok(self) -> bool:
        return self.record.state in EXPECTED[self.scenario]

def demo_approval(now: str):
    """MEMBER_03 (the daughter who manages the policy) approves; the policyholder MEMBER_01 confirmed by voice (fixture evidence)."""
    evidence = builders.evidence("ev_VOICE_1", SourceType.household_communication).model_copy(update={"confidence": 0.9})
    return create_approval(builders.recommendation_a(), "cand_FIXTURE_MIG", "MEMBER_03", ACK, now, "MEMBER_01", evidence,
                           builders.policy_record_a(), FixtureRegistry(), verification=builders.verification_task())

def _money(paise: int) -> str:
    return format_rupees(paise)

def run_demo(scenario: str, *, live: bool = False, mode: str = "mock", payments_url: str = "http://localhost:8100",
             sim_url: str = "http://localhost:8200", out: TextIO = sys.stdout, reapprove: bool = False,
             sleep=time.sleep) -> DemoResult:
    def say(line: str = "") -> None:
        print(line, file=out)

    fake_pay: FakePayments | None = None
    if live:
        if not os.environ.get("GATE_HMAC_SECRET"):
            raise SystemExit("GATE_HMAC_SECRET must be set for --live (it must equal the payments service's value)")
        payments, sim, wait = PaymentsClient(payments_url), InsurerSimClient(sim_url), sleep
        sim.set_scenario(scenario)
    else:
        os.environ.setdefault("GATE_HMAC_SECRET", "demo-gate-secret-not-for-production")
        fake_pay, fake_sim = make_fakes(mode, scenario)
        payments, sim, wait = fake_pay.client(), fake_sim.client(), (lambda s: None)

    def audit(event: dict) -> None:
        if event["type"] == "payment.initiated":
            say(f"  open this checkout URL and pay: {event['data']['checkout_url']}")

    svc = GateService(payments, sim, sleep=wait, audit=audit)
    approval = demo_approval(clock.now_iso())
    t = approval.terms
    say(f"scenario: {scenario}   mode: {'live services' if live else 'in-process fakes'} ({mode})")
    say(f"approval {approval.approval_id}: {t.product_id} {_money(t.sum_insured_paise)} cover, premium {_money(t.premium_paise)}, "
        f"approved by {approval.approved_by_member_token}, policyholder confirmation {approval.policyholder_confirmation_evidence_id}")
    svc.start(approval, QuoteRequest.for_approval(approval, "persona_a"))
    say(f"consent requested: {svc.consent_url(approval.approval_id)}")
    svc.await_consent(approval.approval_id, timeout_s=180.0 if live else 30.0)
    svc.await_mandate(approval.approval_id)
    say("consent granted, mandate ready; re-checking final terms with the insurer")
    rec = svc.execute(approval.approval_id)
    say(f"state: {rec.state.value}")
    if rec.last_diff:
        for c in rec.last_diff.changes:
            say(f"  [{c.severity.value}/{c.direction.value}] {c.message}")
    if rec.state == GateState.paused_terms_changed:
        say("payment was NOT attempted")
    if rec.receipt:
        say(f"receipt: {rec.receipt.payment_id} {rec.receipt.status} {_money(rec.receipt.amount_paise)} mode={rec.receipt.mode}")
    issuance = svc.issuance(approval.approval_id)
    if issuance:
        say(f"simulated policy: {issuance.simulated_policy_ref} {issuance.period_start} to {issuance.period_end}")
    again = None
    if reapprove and rec.state == GateState.paused_terms_changed:
        again = svc.reapprove(approval.approval_id, "MEMBER_03", ACK,
                              builders.evidence("ev_VOICE_2", SourceType.household_communication).model_copy(update={"confidence": 0.9}))
        need = "new consent required" if again.state == GateState.consent_pending else "existing mandate reused"
        say(f"re-approval {again.approval.approval_id} for {_money(again.approval.max_payable_paise)}: {again.state.value} ({need})")
    return DemoResult(scenario=scenario, record=rec, execute_calls=fake_pay.execute_calls if fake_pay else None, reapproved=again)

def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m app.gate")
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("demo", help="run the household A rail-slice demo")
    d.add_argument("--scenario", choices=SCENARIOS, required=True)
    d.add_argument("--live", action="store_true", help="use the real payments (:8100) and insurer-sim (:8200) services")
    d.add_argument("--mode", choices=("mock", "fallback_checkout"), default=os.environ.get("PINE_MODE", "mock"),
                   help="payment mode the fakes imitate; the real services use their own PINE_MODE")
    d.add_argument("--reapprove", action="store_true", help="after a pause, re-approve the new terms")
    d.add_argument("--payments-url", default=os.environ.get("PAYMENTS_URL", "http://localhost:8100"))
    d.add_argument("--sim-url", default=os.environ.get("INSURER_SIM_URL", "http://localhost:8200"))
    args = ap.parse_args(argv)
    result = run_demo(args.scenario, live=args.live, mode=args.mode, payments_url=args.payments_url, sim_url=args.sim_url,
                      reapprove=args.reapprove)
    if result.execute_calls is not None:
        print(f"payments received {result.execute_calls} execute call(s)")
    return 0 if result.ok else 1
