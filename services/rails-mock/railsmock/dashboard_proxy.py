"""Optional fixed-loopback dashboard proxy; connector routes remain independent."""
import os
import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

LIMIT = 8 * 1024 * 1024
DROP = {'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
        'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length', 'content-encoding'}


def mount(app: FastAPI, http: httpx.AsyncClient):
    if os.environ.get('COVERAGE_DASHBOARD_PROXY') != '1': return

    @app.api_route('/dashboard', methods=['GET', 'HEAD', 'POST'], include_in_schema=False)
    @app.api_route('/dashboard/{path:path}', methods=['GET', 'HEAD', 'POST'], include_in_schema=False)
    async def dashboard(request: Request, path: str = ''):
        chunks, size = [], 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > LIMIT:
                return JSONResponse({'error': 'PDF must be 8 MB or smaller.'}, status_code=413)
            chunks.append(chunk)
        # Fixed origin, never an arbitrary endpoint from a query or header.
        url = 'http://127.0.0.1:8796' + request.url.path
        if request.url.query: url += '?' + request.url.query
        headers = {k: v for k, v in request.headers.items() if k.lower() not in DROP}
        headers['x-forwarded-proto'] = 'https'  # Public ingress is the existing TLS tunnel.
        try:
            upstream = await http.request(request.method, url, headers=headers,
                                          content=b''.join(chunks), timeout=35, follow_redirects=False)
        except httpx.HTTPError:
            return JSONResponse({'error': 'Dashboard is temporarily unavailable.'}, status_code=502)
        response = Response(upstream.content, status_code=upstream.status_code)
        response.raw_headers = [(k, v) for k, v in upstream.headers.raw if k.decode().lower() not in DROP]
        response.raw_headers.append((b'content-length', str(len(upstream.content)).encode()))
        return response
