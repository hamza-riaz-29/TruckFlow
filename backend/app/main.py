"""FastAPI application entry point.

Run:  uvicorn app.main:app --reload --port 8000
Docs: http://localhost:8000/docs
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError

from .config import settings
from . import db
from .routers import auth, users, fleet, operations, maps, finance, reports, system


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.JWT_SECRET in ("change-this-secret-in-production", "replace-with-a-long-random-string"):
        print("[security] WARNING: JWT_SECRET is still the default value. Set a long random string in backend/.env "
              "before deploying (e.g. python -c \"import secrets; print(secrets.token_urlsafe(48))\").")
    db.create_indexes()
    from .seed import ensure_super_admin, seed_demo_data
    ensure_super_admin()
    if settings.SEED_DEMO_DATA and db.trucks.count_documents({}) == 0:
        seed_demo_data()
    yield


app = FastAPI(title="TruckFlow — Truck Dispatching System API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware, allow_origins=settings.CORS_ORIGINS, allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"], expose_headers=["Content-Disposition"],
)


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    """Turn pydantic errors into one readable message for the UI."""
    msgs = []
    for e in exc.errors():
        field = " ".join(str(x) for x in e.get("loc", [])[1:]).replace("_", " ")
        msgs.append(f"{field}: {e.get('msg', 'invalid')}".strip(": "))
    return JSONResponse(status_code=422, content={"detail": "; ".join(msgs) or "Invalid input"})


for r in (auth, users, fleet, operations, maps, finance, reports, system):
    app.include_router(r.router)


@app.get("/api/health")
def health():
    try:
        db.client.admin.command("ping")
        mongo = "ok"
    except Exception as e:  # pragma: no cover
        mongo = f"error: {e}"
    return {"status": "ok", "mongo": mongo}
