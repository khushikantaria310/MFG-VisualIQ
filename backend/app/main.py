import asyncio
from contextlib import asynccontextmanager
import os
from fastapi import Depends, FastAPI
from sqlalchemy.orm import Session
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select, text

from app.config import get_settings
from app.database import SessionLocal, engine, get_db, get_vector_mode, log_database_mode
from app.errors import register_exception_handlers
from app.models import Plan
from app.routers import (
    asset_jobs,
    asset_types,
    assets,
    auth,
    copilot,
    dashboard,
    documents,
    integrations,
    knowledge,
    plans,
    plants,
    rules,
    settings as settings_router,
    telemetry,
    users,
    workspaces,
    work_orders,
)
from app.scheduler import start_scheduler, stop_scheduler
from app.seed import seed_database
from app.ws_manager import ws_manager

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ws_manager.set_loop(asyncio.get_running_loop())
    if not os.environ.get("PYTEST_CURRENT_TEST"):
        log_database_mode(engine)
        # Alembic owns the schema. Populate an empty catalog only after migration.
        with SessionLocal() as db:
            if db.scalar(select(Plan.id).limit(1)) is None:
                seed_database(db)
        start_scheduler()
    try:
        yield
    finally:
        if not os.environ.get("PYTEST_CURRENT_TEST"):
            stop_scheduler()


app = FastAPI(title="CMMS Admin API", version="1.0.0", lifespan=lifespan)


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)
app.include_router(auth.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(plans.router, prefix="/api/v1")
app.include_router(plants.router, prefix="/api/v1")
app.include_router(asset_types.router, prefix="/api/v1")
app.include_router(documents.router, prefix="/api/v1")
app.include_router(knowledge.router, prefix="/api/v1")
app.include_router(copilot.router, prefix="/api/v1")
app.include_router(assets.router, prefix="/api/v1")
app.include_router(rules.router, prefix="/api/v1")
app.include_router(dashboard.router, prefix="/api/v1")
app.include_router(work_orders.router, prefix="/api/v1")
app.include_router(workspaces.router, prefix="/api/v1")
app.include_router(telemetry.router, prefix="/api/v1")
app.include_router(asset_jobs.router, prefix="/api/v1")
app.include_router(integrations.router, prefix="/api/v1")
app.include_router(settings_router.router, prefix="/api/v1")


@app.get("/api/v1/health")
def health_check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "version": app.version,
        "database": db.get_bind().dialect.name,
        "vector_mode": get_vector_mode(),
    }
