import pytest
from app.contracts.gate import GateRecord, GateState
from app.gate.errors import IllegalTransition, UnknownApproval
from app.gate.machine import TRANSITIONS
from tests.gate.helpers import Rig

ALL = list(GateState)
LEGAL = [(a, b) for a in ALL for b in TRANSITIONS[a]]
ILLEGAL = [(a, b) for a in ALL for b in ALL if b not in TRANSITIONS[a]]

def test_table_covers_every_state():
    assert set(TRANSITIONS) == set(ALL)

def test_terminal_states_have_no_exits():
    assert all(not TRANSITIONS[s] for s in (GateState.memory_updated, GateState.reapproval_required, GateState.cancelled, GateState.expired))

def test_paying_cannot_be_cancelled():
    assert GateState.cancelled not in TRANSITIONS[GateState.paying]

@pytest.mark.parametrize("a,b", ILLEGAL, ids=[f"{a.value}->{b.value}" for a, b in ILLEGAL])
def test_every_illegal_pair_raises(a, b):  # S06 acceptance 5
    rig = Rig()
    rec = GateRecord(approval=rig.approval, state=a, history=[])
    with pytest.raises(IllegalTransition):
        rig.svc._move(rec, b, "test")
    assert rec.state == a and rec.history == []

@pytest.mark.parametrize("a,b", LEGAL, ids=[f"{a.value}->{b.value}" for a, b in LEGAL])
def test_every_legal_pair_moves_and_is_recorded(a, b):
    rig = Rig()
    rec = GateRecord(approval=rig.approval, state=a, history=[])
    rig.svc._move(rec, b, "test")
    assert rec.state == b and rec.history[-1]["from"] == a.value and rec.history[-1]["to"] == b.value
    assert rig.svc.audit_log[-1]["type"] == ("gate.paused" if b == GateState.paused_terms_changed else f"gate.{b.value}")

def test_unknown_approval_id():
    with pytest.raises(UnknownApproval):
        Rig().svc.get("apr_nope")
