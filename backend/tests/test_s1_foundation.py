import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session, configure_mappers

from s1_target import checked_test_target

from app.config import Settings
from app.database import Base, get_db
from app.main import app
from app.models.types import vector_type
from app.seed import seed_database, seed_demo_data
from app.ws_manager import LiveConnectionManager


def test_health(client, isolated_url):
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    dialect = isolated_url.split("+")[0].split(":")[0]
    body = response.json()
    assert body == {"status": "ok", "version": app.version, "database": dialect, "vector_mode": body["vector_mode"]}
    if dialect == "sqlite":
        assert body["vector_mode"] == "sqlite_numpy"
    else:
        assert body["vector_mode"] in {"postgres_numpy", "pgvector"}


def test_failed_health_query_returns_safe_error(monkeypatch):
    class BrokenSession:
        def execute(self, query):
            assert str(query) == "SELECT 1"
            raise RuntimeError("private database details")

    monkeypatch.setitem(app.dependency_overrides, get_db, BrokenSession)
    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/api/v1/health")
    assert response.status_code == 500
    assert response.json() == {"code": "internal_error", "message": "An unexpected error occurred."}


def test_settings_defaults_and_precedence(monkeypatch):
    for key in ("DEV_MODE", "POSTGRES_URL", "DATABASE_URL", "SQLITE_FALLBACK_URL"):
        monkeypatch.delenv(key, raising=False)
    settings = Settings(_env_file=None)
    assert settings.DEV_MODE is False
    assert settings.normalized_database_url == "sqlite:///./mfg_visualiq.db"
    monkeypatch.setenv("SQLITE_FALLBACK_URL", "sqlite:///fallback.db")
    assert Settings(_env_file=None).normalized_database_url == "sqlite:///fallback.db"
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/primary")
    assert Settings(_env_file=None).normalized_database_url == "postgresql+psycopg://localhost/primary"
    monkeypatch.setenv("POSTGRES_URL", "postgres://localhost/override")
    assert Settings(_env_file=None).normalized_database_url == "postgresql+psycopg://localhost/override"


def test_admin_status_and_document_round_trip(client):
    url = "/api/v1/ai/status"
    assert client.get(url).status_code == 401
    signup = client.post(
        "/api/v1/auth/signup",
        json={"email": "foundation@example.com", "full_name": "Foundation Admin", "password": "LocalTest123!"},
    )
    assert signup.status_code == 201
    response = client.get(url)
    assert response.status_code == 200
    assert response.json() == {
        "providers": [
            *(
                {"name": name, "configured": False}
                for name in ("gemini", "groq", "cerebras", "openrouter", "xai", "mistral")
            ),
            {
                "name": "ollama",
                "configured": False,
                "reachable": False,
                "chat_model": None,
                "embed_model": None,
                "installed_models": [],
            },
        ],
        "provider_order": [],
        "ollama_reachable": False,
        "ollama_message": "Not configured in S1 foundation stub.",
        "fallback_mode": "not_configured",
    }
    plant = client.get("/api/v1/plants").json()["items"][0]
    upload = client.post(
        f"/api/v1/plants/{plant['id']}/documents",
        data={"title": "Test manual", "kind": "manual"},
        files={"file": ("manual.txt", b"manual contents", "text/plain")},
    )
    assert upload.status_code == 201
    doc = upload.json()
    assert doc["status"] == "pending"
    assert client.get(f"/api/v1/documents/{doc['id']}/download").content == b"manual contents"


def test_migrated_schema_and_seed_idempotence(isolated_url):
    configure_mappers()
    root = Path(__file__).resolve().parents[1]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic"))
    command.upgrade(cfg, "head")
    engine = create_engine(isolated_url)
    try:
        inspector = inspect(engine)
        tables = Base.metadata.tables
        assert len(tables) == 17
        for name, table in tables.items():
            assert {c["name"] for c in inspector.get_columns(name)} == set(table.c.keys())
        with Session(engine, autoflush=False) as db:

            def snapshot():
                seed_database(db)
                seed_demo_data(db)
                return {n: db.execute(select(t).order_by(t.c.id)).all() for n, t in tables.items()}

            first = snapshot()
            assert first == snapshot()
            assert {row.tag for row in first["assets"]} == {"NIS-01", "PUMP-1", "MACHINE2034"}
            assert not first["documents"] and not first["doc_chunks"]
            for name, keys in {
                "plans": "name",
                "organizations": "name",
                "plants": "org_id code",
                "users": "email",
                "asset_types": "org_id code",
                "type_parts": "asset_type_id component_id",
                "type_metrics": "asset_type_id key",
                "assets": "org_id tag",
                "rules": "asset_id name",
            }.items():
                rows = first[name]
                assert rows and len(rows) == len({tuple(getattr(row, k) for k in keys.split()) for row in rows})
    finally:
        engine.dispose()


def test_vector_ddl_without_postgres_connection():
    assert str(vector_type(768).compile(dialect=postgresql.dialect())).upper() == "VECTOR(768)"


def test_live_event_envelope_and_plant_filter():
    manager = LiveConnectionManager()
    current, other = AsyncMock(), AsyncMock()

    async def send():
        await manager.connect(current, 1, 2)
        await manager.connect(other, 1, 3)
        await manager.broadcast("work_order_created", {"id": 5}, org_id=1, plant_id=2)

    asyncio.run(send())
    current.send_text.assert_awaited_once()
    assert json.loads(current.send_text.await_args.args[0]) == {"type": "work_order_created", "payload": {"id": 5}}
    other.send_text.assert_not_awaited()


def test_import_does_not_connect_to_configured_database(tmp_path):
    target = tmp_path / "untouched.db"
    env = dict(os.environ, POSTGRES_URL="", DATABASE_URL=f"sqlite:///{target}")
    env["PYTHONPATH"] = str(Path(__file__).resolve().parents[1])
    subprocess.run(
        [sys.executable, "-c", "import app.main"],
        cwd=tmp_path,
        env=env,
        check=True,
    )
    assert not target.exists()


def test_dev_switch_and_cors(client):
    assert client.post("/api/v1/auth/dev-switch", json={"user_id": 1}).status_code == 403
    for origin in ("http://localhost:5173", "http://127.0.0.1:5173"):
        response = client.options(
            "/api/v1/health",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
            },
        )
        assert response.headers["access-control-allow-origin"] == origin
        assert response.headers["access-control-allow-credentials"] == "true"
    assert (
        "access-control-allow-origin"
        not in client.get("/api/v1/health", headers={"Origin": "https://example.com"}).headers
    )


@pytest.mark.parametrize("dev_mode", [True, False], ids=["development", "nondevelopment"])
@pytest.mark.parametrize("provided", [True, False], ids=["provided", "absent"])
def test_signing_key_policy(monkeypatch, dev_mode, provided):
    import secrets

    monkeypatch.setenv("DEV_MODE", str(dev_mode))
    monkeypatch.delenv("SECRET_KEY", raising=False)
    if provided:
        key = secrets.token_urlsafe(48)
        monkeypatch.setenv("SECRET_KEY", key)
        settings = Settings(_env_file=None)
        assert secrets.compare_digest(settings.SECRET_KEY, key)
        assert key not in repr(settings)
    elif dev_mode:
        first = Settings(_env_file=None)
        second = Settings(_env_file=None)
        assert first.SECRET_KEY and not secrets.compare_digest(first.SECRET_KEY, second.SECRET_KEY)
    else:
        with pytest.raises(ValidationError, match="nonempty SECRET_KEY") as exc:
            Settings(_env_file=None)
        assert "input_value" not in str(exc.value)


def test_blank_key_rejected_even_in_dev_mode():
    with pytest.raises(ValidationError, match="nonempty SECRET_KEY"):
        Settings(_env_file=None, DEV_MODE=True, SECRET_KEY="   ")


@pytest.mark.parametrize(
    "target",
    [
        None,
        "postgresql+psycopg://postgres@127.0.0.1/plantguard_test",
        "postgresql+psycopg://postgres@127.0.0.1:5432/plantguard_test",
        "postgresql+psycopg://postgres@localhost:5433/plantguard_test",
        "postgresql+psycopg://postgres@127.0.0.1:5433/mfg_visualiq",
        "postgresql+psycopg://postgres@127.0.0.1:5433/plantguard_test?options=override",
        "postgresql://postgres@127.0.0.1:5433/plantguard_test",
    ],
)
def test_disposable_target_rejected_before_connect(target):
    with pytest.raises(ValueError, match="approved"):
        checked_test_target(target)


def test_disposable_target_accepted_without_connecting():
    url = checked_test_target("postgresql+psycopg://postgres@127.0.0.1:5433/plantguard_test")
    assert (url.host, url.port, url.database) == ("127.0.0.1", 5433, "plantguard_test")
