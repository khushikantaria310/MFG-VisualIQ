from inspect import signature
from unittest.mock import Mock

import pytest
from alembic import command
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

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
