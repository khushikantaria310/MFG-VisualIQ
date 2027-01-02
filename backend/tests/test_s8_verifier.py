from inspect import signature
from unittest.mock import Mock

import pytest
from alembic import command
from sqlalchemy import MetaData, create_engine, inspect, text
from sqlalchemy.orm import Session

from app.models import utcnow
from app.work_orders import hooks
from scripts import verify_s8 as verifier


def test_guarded_migration_connection(isolated_url):
    cfg = verifier.graph()
    engine = create_engine(isolated_url)
    try:
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, verifier.REVISION)
            assert conn.scalar(text("SELECT version_num FROM alembic_version")) == verifier.REVISION
            command.upgrade(cfg, verifier.HEAD)
            assert conn.scalar(text("SELECT version_num FROM alembic_version")) == verifier.HEAD
            with Session(conn) as db:
                verifier.validate_schema(db)
    finally:
        engine.dispose()


def test_wrong_identity_and_unreviewed_revision_refused(monkeypatch):
    db = Mock()
    db.execute.return_value.one.return_value = (
        verifier.DATABASE, "postgres", "127.0.0.1", 5433, "public", str(verifier.DATA), 170012, 123
    )
    with pytest.raises(verifier.Blocked):
        verifier.identity(db, verifier.TEST)
    db.scalars.return_value.all.return_value = [verifier.REVISION, verifier.HEAD]
    with pytest.raises(verifier.Blocked):
        verifier.revision(db)
    monkeypatch.setattr(verifier, "REVIEWED", "changed")
    with pytest.raises(verifier.Blocked):
        verifier.graph()


def test_port_fallback_without_stopping_listener(monkeypatch):
    sockets = [Mock(), Mock()]
    sockets[0].bind.side_effect = OSError
    monkeypatch.setattr(verifier.socket, "socket", Mock(side_effect=sockets))
    assert verifier.bind() is sockets[1]
    sockets[0].bind.assert_called_once_with(("127.0.0.1", 8000))
    sockets[0].close.assert_called_once()
    sockets[1].bind.assert_called_once_with(("127.0.0.1", 8001))


def test_work_order_hook_boundary():
    for hook in (hooks.auto_embed_closed_work_order, hooks.summarize_part_history, hooks.summarize_repair_compliance):
        assert list(signature(hook).parameters) == ["db", "wo"]
        assert hook(Mock(), Mock()) is None


@pytest.fixture
def development_fixture(isolated_url, monkeypatch, tmp_path):
    """Exercise the real migration transaction without connecting to development."""
    engine = create_engine(isolated_url)
    archive = tmp_path / "fixture.dump"
    archive.write_bytes(b"fixture")

    class FixtureSession(Session):
        def execute(self, statement, *args, **kwargs):
            if engine.dialect.name == "sqlite" and str(statement).startswith(("SET ", "LOCK TABLE")):
                return None
            return super().execute(statement, *args, **kwargs)

        def scalars(self, statement, *args, **kwargs):
            # The fixture's search path points only to the disposable schema.
            return super().scalars(text(str(statement).replace("public.alembic_version", "alembic_version")),
                                   *args, **kwargs)

    def snapshot(db, columns):
        result = {}
        for name, fields in columns.items():
            rows = db.execute(text(f'SELECT {fields} FROM "{name}" ORDER BY id')).all()
            result[name] = len(rows), rows
        return result

    monkeypatch.setattr(verifier, "create_engine", lambda *a, **kw: engine)
    monkeypatch.setattr(verifier, "Session", FixtureSession)
    monkeypatch.setattr(verifier, "identity", lambda db, name: 123)
    monkeypatch.setattr(verifier, "tables_for", lambda db: sorted(inspect(db.connection()).get_table_names()))
    monkeypatch.setattr(verifier, "quote", lambda db, name: engine.dialect.identifier_preparer.quote_identifier(name))
    if engine.dialect.name == "sqlite":
        monkeypatch.setattr(verifier, "records", snapshot)
    monkeypatch.setattr(verifier, "backup", Mock(return_value=verifier.checksum(archive)))
    try:
        yield engine, archive
    finally:
        engine.dispose()


@pytest.mark.parametrize("start", [verifier.REVISION, verifier.S6, verifier.HEAD])
def test_development_upgrade_preserves_history(development_fixture, monkeypatch, start):
    engine, archive = development_fixture
    command.upgrade(verifier.graph(), start)
    old = MetaData()
    old.reflect(engine)
    now = utcnow()
    with engine.begin() as conn:
        def add(table, **values):
            return conn.execute(old.tables[table].insert().values(**values)).inserted_primary_key[0]

        plan = add("plans", name="Basic")
        org = add("organizations", plan_id=plan, name="Legacy")
        plant = add("plants", org_id=org, code="MAIN", name="Main")
        kind = add("asset_types", org_id=org, name="Pump", code="L", category="Pump", model_key="legacy")
        asset = add("assets", org_id=org, plant_id=plant, asset_type_id=kind, tag="X", name="Pump", created_at=now)
        extra = {} if start == verifier.REVISION else {"source": "manual", "qa_notes": "Accepted"}
        add("work_orders", org_id=org, plant_id=plant, asset_id=asset, tier="EMERGENCY_4H", title="Old",
            status="CLOSED", created_at=now, updated_at=now, evidence_urls=["/api/v1/evidence/old.jpg"], **extra)
        add("documents", org_id=org, plant_id=plant, title="Legacy", kind="manual", file_name="old.txt",
            file_path="old.txt", size_bytes=10, status="ready", revision="1.0", approval_status="approved",
            provenance="synthetic", uploaded_at=now)
    confirm = Mock(return_value="UPGRADE mfg_visualiq")
    monkeypatch.setattr("builtins.input", confirm)
    upgrade = Mock(wraps=command.upgrade)
    monkeypatch.setattr(command, "upgrade", upgrade)
    verifier.development(archive)
    assert confirm.call_count == verifier.backup.call_count == upgrade.call_count == int(start != verifier.HEAD)
    with Session(engine) as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == verifier.HEAD
        verifier.validate_schema(db)


@pytest.mark.parametrize("case", ["unexpected", "cancel", "drift", "readonly"])
def test_development_refuses_unsafe_upgrade(development_fixture, monkeypatch, case):
    engine, archive = development_fixture
    command.upgrade(verifier.graph(), verifier.S6)
    if case == "unexpected":
        with engine.begin() as conn:
            conn.execute(text("UPDATE alembic_version SET version_num='unexpected'"))

    def confirm(prompt):
        if case == "drift":
            with engine.begin() as conn:
                conn.execute(text("UPDATE alembic_version SET version_num=:rev"), {"rev": verifier.REVISION})
            return "UPGRADE mfg_visualiq"
        return "no"

    monkeypatch.setattr("builtins.input", confirm)
    monkeypatch.setattr(command, "upgrade", Mock(side_effect=AssertionError("Unexpected migration")))
    if case == "readonly":
        verifier.development(None)
    else:
        message = {"unexpected": "Expected development", "cancel": "Cancelled", "drift": "Database changed"}
        with pytest.raises(verifier.Blocked, match=message[case]):
            verifier.development(archive)
    assert verifier.backup.call_count == int(case in ("cancel", "drift"))
