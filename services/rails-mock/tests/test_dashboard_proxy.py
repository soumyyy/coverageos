import httpx
from fastapi.testclient import TestClient
from railsmock.main import create_app


def test_proxy_is_opt_in_and_preserves_connector_health(settings, monkeypatch):
    monkeypatch.delenv('COVERAGE_DASHBOARD_PROXY', raising=False)
    client = TestClient(create_app(settings))
    assert client.get('/dashboard').status_code == 404
    assert client.get('/health').status_code == 200


def test_proxy_fixed_origin_headers_body_and_assets(settings, monkeypatch):
    monkeypatch.setenv('COVERAGE_DASHBOARD_PROXY', '1')
    calls = []
    def respond(request):
        calls.append(request)
        return httpx.Response(200, content=b'hello dashboard', headers={'Content-Type':'text/plain', 'Cache-Control':'no-store'})
    http = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    client = TestClient(create_app(settings, http))
    response = client.post('/dashboard/api/intake?q=1', headers={'origin':'https://coverage.eclipsn.com','host':'coverage.eclipsn.com'}, content=b'%PDF-demo')
    assert response.status_code == 200
    assert response.text == 'hello dashboard'
    assert response.headers['content-length'] == str(len(response.content))
    assert str(calls[0].url) == 'http://127.0.0.1:8796/dashboard/api/intake?q=1'
    assert calls[0].headers['x-forwarded-proto'] == 'https'
    assert calls[0].headers['origin'] == 'https://coverage.eclipsn.com'
    assert calls[0].content == b'%PDF-demo'
    assert client.get('/dashboard/_next/static/a.js').status_code == 200
    assert client.get('/health').status_code == 200
    assert client.get('/bima-sugam/openapi.json').status_code == 200


def test_oversize_upload_never_reaches_dashboard(settings, monkeypatch):
    monkeypatch.setenv('COVERAGE_DASHBOARD_PROXY', '1')
    calls = []
    def respond(request): calls.append(request); return httpx.Response(200)
    client = TestClient(create_app(settings, httpx.AsyncClient(transport=httpx.MockTransport(respond))))
    assert client.post('/dashboard/api/intake', content=b'x' * (8*1024*1024+1)).status_code == 413
    assert calls == []
