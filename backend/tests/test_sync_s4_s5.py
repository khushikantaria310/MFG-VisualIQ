from types import SimpleNamespace

import pytest

from app.manifests_loader import get_manifest_by_key
from scripts import sync_s4_s5 as sync


def test_snapshot_upgrade_and_noop():
    canonical = get_manifest_by_key(sync.NIS)
    missing = canonical["parts"][4:]
    assert {p["component_id"]: p["parent_component_id"] for p in missing} == sync.PARENTS
    model = SimpleNamespace(manifest_json={**canonical, "parts": canonical["parts"][:4]})
    assert sync.plan({"NIS-01": (None, model, missing)}, canonical) == (missing, True)
    model.manifest_json = canonical
    assert sync.plan({"NIS-01": (None, model, [])}, canonical) == ([], False)


def test_custom_snapshot_is_never_replaced():
    canonical = get_manifest_by_key(sync.NIS)
    model = SimpleNamespace(manifest_json={**canonical, "name": "Edited"})
    with pytest.raises(sync.Blocked, match="Custom"):
        sync.plan({"NIS-01": (None, model, [])}, canonical)


def test_archive_missing_catalog_data_blocks_sync(tmp_path, monkeypatch):
    path = tmp_path / "test.dump"
    path.touch()

    def fake_run(args, **kwargs):
        if args[0].name == "pg_dump.exe":
            path.write_bytes(b"invalid")
        return SimpleNamespace(stdout=b"TABLE DATA public assets postgres")

    monkeypatch.setattr(sync.subprocess, "run", fake_run)
    monkeypatch.setattr(sync, "ROOT", tmp_path / "project" / "backend")
    with pytest.raises(sync.Blocked, match="catalog"):
        sync.backup(SimpleNamespace(scalar=lambda _: "snapshot"), path, ["assets", "type_parts"])
    assert not path.with_suffix(".dump.sha256").exists()


@pytest.mark.parametrize("index,value", [
    (0, "other"), (1, "other"), (2, "other"), (3, 1234), (4, "other"), (5, "other"), (6, "160000")
])
def test_wrong_server_rejected_before_changes(index, value):
    row = [sync.DATABASE, "postgres", "127.0.0.1", 5433, "public", str(sync.DATA), "170012", 1]
    row[index] = value
    db = SimpleNamespace(execute=lambda _: SimpleNamespace(one=lambda: row))
    with pytest.raises(sync.Blocked, match="Unexpected server"):
        sync.identity(db)
