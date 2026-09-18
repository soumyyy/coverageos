from fastapi import FastAPI

app = FastAPI(title="CoverageOS core")

@app.get("/health")
def health() -> dict:
    return {"ok": True}
