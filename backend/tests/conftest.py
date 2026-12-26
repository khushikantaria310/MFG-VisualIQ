import os
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker

from s1_target import PG_TEST_URL, POSTGRES_TESTS, checked_test_target

# Guard module-level engines before importing any application code.
os.environ.update(
    POSTGRES_URL=PG_TEST_URL if POSTGRES_TESTS else "",
    DATABASE_URL=PG_TEST_URL if POSTGRES_TESTS else "sqlite:///:memory:",
    SQLITE_FALLBACK_URL="sqlite:///:memory:",
    CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173",
    COOKIE_SECURE="false",
    DEV_MODE="false",
    SECRET_KEY=uuid4().hex,
)

from app.config import get_settings
from app.database import Base, get_db, refresh_vector_mode
from app.main import app
from app.security import reset_rate_limiter
from app.seed import seed_database


def pytest_addoption(parser):
    parser.addoption("--disposable-postgres", help="Explicit local plantguard_test URL for an isolated test schema")


@pytest.fixture()
def isolated_url(tmp_path, monkeypatch, request):
    url = f"sqlite:///{tmp_path / 'test_cmms.db'}"
    admin = None
    if POSTGRES_TESTS:
        target = checked_test_target(request.config.getoption("--disposable-postgres"))
        # libpq can route around a hostname via inherited service or address settings.
        for name in ("PGSERVICE", "PGSERVICEFILE", "PGOPTIONS", "PGPASSWORD"):
            monkeypatch.delenv(name, raising=False)
        monkeypatch.setenv("PGHOSTADDR", "127.0.0.1")
        schema = "test_" + uuid4().hex
        admin = create_engine(target)
        with admin.begin() as conn:
            identity = conn.execute(
                text("SELECT current_database(), host(inet_server_addr()), inet_server_port(), current_user")
            ).one()
            if tuple(identity) != ("plantguard_test", "127.0.0.1", 5433, "postgres"):
                pytest.fail("Refusing unexpected PostgreSQL server or database")
            conn.execute(text(f"CREATE SCHEMA {schema}"))
        url = target.update_query_dict({"options": f"-csearch_path={schema}"}).render_as_string(hide_password=False)

    monkeypatch.setenv("POSTGRES_URL", url if POSTGRES_TESTS else "")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "storage"))
    monkeypatch.setenv("ALLOW_PUBLIC_SIGNUP", "false")
    get_settings.cache_clear()
    try:
        yield url
    finally:
        get_settings.cache_clear()
        if admin is not None:
            with admin.begin() as conn:
                conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))
            admin.dispose()


@pytest.fixture()
def client(isolated_url):
    reset_rate_limiter()
    if isolated_url.startswith("sqlite"):
        engine = create_engine(isolated_url, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def _pragma(dbapi_connection, _record):
            dbapi_connection.execute("PRAGMA foreign_keys=ON")
    else:
        engine = create_engine(isolated_url, pool_pre_ping=True)
    refresh_vector_mode(engine)
    Base.metadata.create_all(bind=engine)

    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    db = TestingSessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    def override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as tc:
            yield tc
    finally:
        app.dependency_overrides.pop(get_db, None)
        engine.dispose()
        get_settings.cache_clear()
