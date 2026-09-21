from fastapi import FastAPI

from app.verification.router import router as verification_router

app = FastAPI(title="CoverageOS core")
app.include_router(verification_router)

@app.get("/health")
def health() -> dict:
    return {"ok": True}
