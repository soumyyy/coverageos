from datetime import date
import hashlib
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from app.comparison import ComparisonRequest, analyse
from app.intake_server import app

TODAY = date(2026, 10, 4)
H = hashlib.sha256(b'reviewed matching terms').hexdigest()

def doc(id, first=10000, later=11000, **extra):
    return dict(id=id, reviewed=True, sample=False, document_type='quote', uin='111N150V01',
                cover_paise=1000000000, premium_first_paise=first*100, premium_later_paise=later*100,
                frequency='annual', term_years=35, pay_years=35, illustrated_on='2026-10-01',
                quote_valid_until='2026-10-20', basis=dict(variant=H, exclusions=H, riders=H), **extra)

def request(documents, kind='life'):
    return ComparisonRequest.model_validate(dict(kind=kind, baseline_id=documents[0]['id'], documents=documents,
        preferences=dict(min_cover_paise=1000000000,max_premium_paise=2000000)))

def run(documents): return analyse(request(documents), as_of=TODAY)

def test_only_price_dominating_offer_on_identical_reviewed_basis_gets_followup_priority():
    result=run([doc('a',10000,12000),doc('b',9000,11000)])
    assert result['preferred_followup_document']=='b'
    assert result['payment_authorized'] is False
    assert result['underwriting_verified'] is False
    assert result['final_offer_verified'] is False
    assert result['inputs_retained'] is False

@pytest.mark.parametrize('change',[dict(premium_later_paise=None),dict(quote_valid_until=None),dict(uin=None),dict(basis=dict(variant=H,exclusions=None,riders=H))])
def test_missing_evidence_cannot_win_even_with_a_lower_first_year_price(change):
    candidate=doc('b',100,110);candidate.update(change)
    result=run([doc('a'),candidate]);assert result['preferred_followup_document'] is None
    assert not result['rows'][1]['ready_for_followup']

@pytest.mark.parametrize('change',[dict(quote_valid_until='2026-10-03'),dict(illustrated_on='2026-10-05'),dict(uin='104N127V05'),dict(pay_years=40),dict(document_type='existing_policy')])
def test_expired_future_withdrawn_or_inconsistent_evidence_does_not_qualify(change):
    candidate=doc('b',100,110);candidate.update(change)
    assert not run([doc('a'),candidate])['rows'][1]['ready_for_followup']

def test_teaser_price_and_later_price_tradeoff_is_not_ranked():
    result=run([doc('a',10000,11000),doc('b',9000,12000)])
    assert result['preferred_followup_document'] is None and result['outcome']=='multiple_options'

def test_ties_and_nonmatching_term_or_frequency_are_not_ranked():
    assert run([doc('a'),doc('b')])['preferred_followup_document'] is None
    for change in [dict(term_years=36),dict(frequency='monthly'),dict(cover_paise=2000000000)]:
        d=doc('b',100,110);d.update(change)
        assert not run([doc('a'),d])['rows'][1]['price_comparable']

def test_unknown_budget_or_cover_need_is_not_a_pass():
    body=request([doc('a'),doc('b',100,110)]);body.preferences.min_cover_paise=None
    assert analyse(body,as_of=TODAY)['preferred_followup_document'] is None

def test_health_checks_exact_fingerprints_without_assuming_credited_waits():
    a=doc('a');b=doc('b',9000,10000)
    for d in [a,b]: d.update(uin='HDFHLIP26058V082526',basis=dict(variant=H,exclusions=H,room=H,copay=H,waiting=H,network=H))
    result=analyse(request([a,b],kind='health'),as_of=TODAY)
    assert result['preferred_followup_document']=='b' and not result['continuity_computed']
    b['basis']['waiting']=None
    assert analyse(request([a,b],kind='health'),as_of=TODAY)['preferred_followup_document'] is None

def test_unreviewed_duplicates_and_category_mismatch_are_rejected():
    for docs in [[dict(doc('a'),reviewed=False)],[doc('a'),doc('a')],[dict(doc('a'),uin='HDFHLIP26058V082526')]]:
        with pytest.raises(ValidationError):request(docs)

def test_endpoint_authorization_and_bounded_input_never_echo_personal_values(monkeypatch):
    monkeypatch.setenv('DEMO_MODE','1');monkeypatch.setenv('COVERAGE_RAIL_DEMO_KEY','fixture-key')
    client=TestClient(app);url='/demo/comparison/reviewed-facts';key={'x-coverage-demo-key':'fixture-key'}
    assert client.post(url,json={}).status_code==403
    assert client.post(url,content=b'x'*65537,headers=key).status_code==413
    result=client.post(url,json={'private_note':'SENSITIVE_PLACEHOLDER'},headers=key)
    assert result.status_code==422 and 'SENSITIVE_PLACEHOLDER' not in result.text
    response=client.post(url,content=request([doc('a')]).model_dump_json(),headers=key)
    assert response.status_code==200 and response.json()['payment_authorized'] is False
