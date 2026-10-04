"""Hosted transient document reader and reviewed-fact comparison. No payment or voice routes are mounted."""
from fastapi import FastAPI
from app.intake import router
from app.comparison import router as comparison_router

app = FastAPI(title='Coverage document reader', docs_url=None, openapi_url=None)
app.include_router(router)
app.include_router(comparison_router)

@app.get('/health')
def health():
    return {'ok': True, 'service': 'document_reader', 'storage': 'transient'}
