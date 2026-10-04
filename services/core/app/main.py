from fastapi import FastAPI

from app.verification.router import router as verification_router
from app.rail_demo import router as rail_demo_router
from app.intake import router as intake_router
from app.comparison import router as comparison_router

app = FastAPI(title="CoverageOS core")
app.include_router(verification_router)
app.include_router(rail_demo_router)
app.include_router(intake_router)
app.include_router(comparison_router)

@app.get("/health")
def health() -> dict:
    return {"ok": True}
