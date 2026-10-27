"""FastAPI 서버 진입점.

실행: uvicorn backend.main:app --reload
"""

from __future__ import annotations

from fastapi import FastAPI

app = FastAPI(title="shoulder-measure")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
