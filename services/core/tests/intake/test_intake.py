import json
import pymupdf
import pytest
from fastapi.testclient import TestClient
from app.intake import inspect_pdf
from app.main import app


def pdf(text):
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((40, 40), text, fontsize=9)
    data = doc.tobytes()
    doc.close()
    return data


def test_unknown_layout_never_invents_premiums_or_returns_identity():
    result = inspect_pdf(pdf('Health insurance\nName: PRIVATE PERSON\nPolicy number: PRIVATE-123\nPremium: Rs 9000'))
    assert result['kind'] == 'health'
    assert result['fields'] == {}
    assert 'PRIVATE' not in json.dumps(result)
    assert result['document_type'] == 'unclassified'


def test_invalid_pdf_and_long_document_are_rejected():
    with pytest.raises(ValueError): inspect_pdf(b'not pdf')
    doc = pymupdf.open()
    for _ in range(41): doc.new_page()
    with pytest.raises(ValueError, match='40 pages'): inspect_pdf(doc.tobytes())
    doc.close()


def test_scanned_document_requires_manual_review():
    doc = pymupdf.open(); doc.new_page()
    result = inspect_pdf(doc.tobytes()); doc.close()
    assert result['text_readable'] is False
    assert result['fields'] == {}


def test_private_intake_disabled_and_auth_required(monkeypatch):
    client = TestClient(app)
    monkeypatch.delenv('DEMO_MODE', raising=False)
    assert client.post('/demo/intake/pdf', content=pdf('test')).status_code == 404
    monkeypatch.setenv('DEMO_MODE', '1')
    monkeypatch.setenv('COVERAGE_RAIL_DEMO_KEY', 'test-key')
    assert client.post('/demo/intake/pdf', content=pdf('test')).status_code == 403
    result = client.post('/demo/intake/pdf', content=pdf('Health insurance'), headers={'x-coverage-demo-key':'test-key'})
    assert result.status_code == 200
    assert result.json()['kind'] == 'health'


def test_stream_size_limit(monkeypatch):
    monkeypatch.setenv('DEMO_MODE', '1')
    monkeypatch.setenv('COVERAGE_RAIL_DEMO_KEY', 'test-key')
    response = TestClient(app).post('/demo/intake/pdf', content=b'x' * (8 * 1024 * 1024 + 1), headers={'x-coverage-demo-key':'test-key'})
    assert response.status_code == 413
