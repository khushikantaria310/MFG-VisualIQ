"""Private helper for sync_s4_s5.ps1. No demo seeding or migration commands."""
import hashlib
import json
import os
import secrets
import subprocess
import sys
import tempfile
from pathlib import Path

from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parents[1]
BIN = Path("C:/Program Files/PostgreSQL/17/bin")
DATA = Path("D:/ganesh_project/postgres_visualiq")
DATABASE = "mfg_visualiq"
REVISION = "0005_asset_component_metadata"
NIS = "nis_50_32_160"
MACHINES = {"NIS-01": (NIS, 9), "PUMP-1": ("chlf_12_20", 4), "MACHINE2034": ("fanel_mikser", 6)}
PARENTS = {
    "impeller": "pumpVolute", "seal": "pumpVolute", "shaft": "adapterBracket",
    "bearings": "adapterBracket", "coupling": "adapterBracket",
}


class Blocked(Exception):
    pass


def check(ok, reason):
    if not ok:
        raise Blocked(reason)


def identity(db):
    row = db.execute(text("""SELECT current_database(), current_user, host(inet_server_addr()),
        inet_server_port(), current_schema(), current_setting('data_directory'),
        current_setting('server_version_num'), (pg_control_system()).system_identifier""")).one()
    check(tuple(row[:5]) == (DATABASE, "postgres", "127.0.0.1", 5433, "public")
          and Path(row[5]) == DATA and int(row[6]) // 10000 == 17, "Unexpected server, directory or database")
    check(db.scalars(text("SELECT version_num FROM public.alembic_version")).all() == [REVISION],
          "Expected exactly Alembic revision " + REVISION)
    return row[7]


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def backup(db, dest, tables):
    check(dest.is_absolute() and dest.suffix == ".dump" and dest.stat().st_size == 0
          and not dest.resolve().is_relative_to(ROOT.parent), "Unsafe archive path")
    snapshot = db.scalar(text("SELECT pg_export_snapshot()"))
    dump = [BIN / "pg_dump.exe", "-h", "127.0.0.1", "-p", "5433", "-U", "postgres",
            "-w", "-Fc", "--snapshot", snapshot, "-f", dest, DATABASE]
    restore = BIN / "pg_restore.exe"
    subprocess.run(dump, check=True, capture_output=True)
    toc = subprocess.run([restore, "--list", dest], check=True, capture_output=True).stdout
    check(dest.stat().st_size and all(b"TABLE DATA public " + t.encode() + b" " in toc for t in tables),
          "Backup catalog missing table data")
    subprocess.run([restore, "--exit-on-error", "--file", os.devnull, dest], check=True, capture_output=True)
    digest = checksum(dest)
    with dest.with_suffix(".dump.sha256").open("x", encoding="utf-8") as out:
        out.write(f"{digest}  {dest.name}\n")
    print("PASS verified backup", dest, "\nSHA-256", digest, flush=True)
    return digest


def tables_for(db):
    from app.database import Base

    names = sorted(inspect(db.connection()).get_table_names(schema="public"))
    check(set(Base.metadata.tables) | {"alembic_version"} <= set(names), "Missing application tables")
    return names


def quote(db, name):
    return "public." + db.connection().dialect.identifier_preparer.quote_identifier(name)


def fingerprint(db, tables, target=None, inserted=()):
    """Stream sorted records, masking only the approved snapshot and newly inserted rows."""
    result = {}
    for name in tables:
        column, where, args = "row_to_json(t)::text", "", {}
        if name == "asset_types" and target is not None:
            column = "CASE WHEN id=:target THEN (to_jsonb(t)-'manifest_json')::text ELSE row_to_json(t)::text END"
            args["target"] = target
        if name == "type_parts" and inserted:
            where = " WHERE NOT (id = ANY(:ids))"
            args["ids"] = list(inserted)
        query = text(f"SELECT {column} AS record FROM {quote(db, name)} t{where} ORDER BY 1")
        digest, count = hashlib.sha256(), 0
        for value in db.scalars(query.execution_options(yield_per=500), args):
            digest.update(value.encode() + b"\x00")
            count += 1
        result[name] = count, digest.digest()
    return result


def inventory(db, manifests, report=False):
    from app.models import Asset, AssetType

    records = {}
    for tag, (key, size) in MACHINES.items():
        rows = db.execute(select(Asset, AssetType).join(AssetType, Asset.asset_type_id == AssetType.id)
                          .where(Asset.tag == tag)).all()
        check(len(rows) == 1, f"{tag} missing or ambiguous")
        asset, model = rows[0]
        manifest = manifests[key]
        check(asset.org_id == model.org_id and model.code == manifest["code"] and model.model_key == key,
              f"{tag} does not reference its canonical type")
        expected = {p["component_id"]: p for p in manifest["parts"]}
        check(len(expected) == len(manifest["parts"]) == size, f"{tag} invalid canonical count")
        if key == NIS:
            check({k: p["parent_component_id"] for k, p in expected.items() if p["parent_component_id"]} == PARENTS,
                  "Canonical NIS hierarchy changed")
        actual = {p.component_id: p for p in model.parts}
        missing = expected.keys() - actual.keys()
        check(len(actual) == len(model.parts) and actual.keys() <= expected.keys()
              and (not missing or (key == NIS and missing <= PARENTS.keys())), f"{tag} unexpected parts")
        for cid, part in actual.items():
            check(part.parent_component_id == expected[cid]["parent_component_id"]
                  and part.explode_vector == expected[cid]["explode_vector"], f"{tag}/{cid} parent or vector mismatch")
        if report:
            print(f"{tag} asset={asset.id} type={model.id} parts={len(actual)}/{size}",
                  ", ".join(f"{p.component_id}#{p.id}" for p in model.parts))
        records[tag] = asset, model, [p for k, p in expected.items() if k in missing]
    check(len({a.org_id for a, _, _ in records.values()}) == 1, "Mixed asset organizations")
    return records


def plan(records, canonical):
    _, model, missing = records["NIS-01"]
    stored = model.manifest_json
    if stored is not None and stored != canonical:
        check(isinstance(stored, dict) and isinstance(stored.get("parts"), list)
              and {**stored, "parts": canonical["parts"]} == canonical, "Custom NIS snapshot needs review")
        parts = stored["parts"]
        check(all(p in canonical["parts"] for p in parts)
              and len({p["component_id"] for p in parts}) == len(parts), "Custom snapshot parts need review")
    return missing, stored != canonical


def apply(db, model, canonical):
    from app.seed import seed_manifest_parts

    seed_manifest_parts(db, model, canonical)
    if model.manifest_json != canonical:
        model.manifest_json = canonical
    db.flush()
    db.expire_all()


def verify_api(db, records):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.database import get_db
    from app.models import User
    from app.security import create_access_token

    # No lifespan, scheduler, login side effects or auth overrides. As in verify_s3,
    # sign process-local tokens for active accounts and use the real role guards.
    client = TestClient(app)
    app.dependency_overrides[get_db] = lambda: db
    try:
        for tag, (asset, model, _) in records.items():
            base = f"/api/v1/assets/{asset.id}/components"
            check(client.get(base).status_code == 401, "Expected anonymous denial")
            users = db.scalars(select(User).where(
                User.org_id == asset.org_id, User.is_active.is_(True), User.must_change_password.is_(False),
                (User.role == "admin") | (User.plant_id == asset.plant_id)
            ).order_by(User.id))
            roles = {}
            for user in users:
                roles.setdefault(user.role, user.id)
            check("admin" in roles, "Missing active administrator for API checks")
            expected = {p.component_id: p for p in model.parts}
            for role, uid in roles.items():
                headers = {"Authorization": "Bearer " + create_access_token(uid, role)}

                def get(path):
                    response = client.get(path, headers=headers)
                    check(response.status_code == 200, f"{tag} {role} API returned {response.status_code}")
                    return response.json()

                def verify(item, parent):
                    key = item["component_id"]
                    part = expected.get(key)
                    check(part is not None and part.id == item["id"] and part.label == item["label"]
                          and part.parent_component_id == parent == item["parent_component_id"]
                          and part.explode_vector == item["explode_vector"], f"{tag} API component mismatch")
                    return key

                def walk(nodes, parent=None):
                    for node in nodes:
                        key = verify(node, parent)
                        yield key
                        yield from walk(node["children"], key)

                listing = get(base)
                check(sorted(walk(listing["tree"])) == sorted(expected)
                      and sorted(i["component_id"] for i in listing["items"]) == sorted(expected),
                      f"{tag} nested tree mismatch")
                for key, part in expected.items():
                    item = get(base + "/" + key)
                    check(item["asset_id"] == asset.id and verify(item, part.parent_component_id) == key,
                          f"{tag} wrong component detail")
            print("PASS", tag, "authenticated tree and details:", ", ".join(sorted(roles)))
    finally:
        app.dependency_overrides.pop(get_db, None)
        client.close()


def synchronize(engine, dest):
    from app.manifests_loader import load_all_manifests
    from app import models  # noqa: F401 - register all mapped tables before inspection

    manifests = {m["model_key"]: m for m in load_all_manifests()}
    canonical = manifests[NIS]
    with Session(engine) as db, db.begin():
        db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        cluster = identity(db)
        print(f"PASS postgres@127.0.0.1:5433/{DATABASE} public {REVISION}")
        tables = tables_for(db)
        records = inventory(db, manifests, report=True)
        missing, update = plan(records, canonical)
        target = records["NIS-01"][1].id
        if not missing and not update:
            verify_api(db, records)
            print("Already synchronized: 9 + 4 + 6 = 19. No writes or backup needed.")
            return
        before = fingerprint(db, tables)
        digest = backup(db, dest, tables)

    print(f"Proposed changes for NIS asset_type_id={target}:")
    for part in missing:
        print("INSERT type_parts", json.dumps(part), "function/material/notes=NULL")
    if update:
        print("SET asset_types.manifest_json =", json.dumps(canonical, ensure_ascii=True))
    check(input(f"Type SYNC {DATABASE} to commit after verification: ") == "SYNC " + DATABASE, "Cancelled")
    check(checksum(dest) == digest, "Archive changed after validation")

    with Session(engine) as db, db.begin():
        db.execute(text("SET LOCAL lock_timeout = '5s'"))
        check(identity(db) == cluster and tables_for(db) == tables, "Database identity or table set changed")
        # Block competing writers only during the guarded transaction, never at the prompt.
        names = ", ".join(quote(db, t) for t in tables)
        db.connection().exec_driver_sql(f"LOCK TABLE {names} IN SHARE ROW EXCLUSIVE MODE")
        check(fingerprint(db, tables) == before, "Data changed since backup. Re-run with writers paused")
        records = inventory(db, manifests)
        model = records["NIS-01"][1]
        check(model.id == target and plan(records, canonical) == (missing, update), "Plan changed")
        protected = fingerprint(db, tables, target)
        apply(db, model, canonical)
        after = inventory(db, manifests, report=True)
        check(plan(after, canonical) == ([], False), "Incomplete synchronization")
        additions = {p["component_id"]: p["label"] for p in missing}
        inserted = [p.id for p in model.parts if additions.get(p.component_id) == p.label]
        check(len(inserted) == len(missing), "Incorrect new labels")
        first = fingerprint(db, tables)
        apply(db, model, canonical)
        verify_api(db, inventory(db, manifests))
        check(first == fingerprint(db, tables), "Second pass or API changed records")
        check(protected == fingerprint(db, tables, target, inserted), "Existing records changed")
        print(f"PASS 19 parts, idempotence and protected rows across {len(tables)} tables")
    print("PASS committed verified NIS changes")


def main():
    check(len(sys.argv) == 3 and sys.stdin.isatty(), "Run sync_s4_s5.ps1 in an interactive console")
    password, dest = map(Path, sys.argv[1:])
    check(password.is_absolute() and password.is_file(), "Missing temporary pgpass")
    for key in list(os.environ):
        if key.startswith("PG"):
            del os.environ[key]
    url = f"postgresql+psycopg://postgres@127.0.0.1:5433/{DATABASE}"
    os.environ.update(PGPASSFILE=str(password), PGHOSTADDR="127.0.0.1", PGPORT="5433", PGCONNECT_TIMEOUT="5",
                      PGOPTIONS="-c search_path=public", POSTGRES_URL=url, DATABASE_URL=url,
                      SECRET_KEY=secrets.token_urlsafe(48), DEV_MODE="false", SQLITE_FALLBACK_URL="sqlite:///:memory:")
    sys.path.insert(0, str(ROOT))
    original = Path.cwd()
    with tempfile.TemporaryDirectory() as temp:
        os.chdir(temp)
        try:
            from app.database import engine

            try:
                synchronize(engine, dest)
            finally:
                engine.dispose()
        finally:
            os.chdir(original)


if __name__ == "__main__":
    try:
        main()
    except Blocked as exc:
        sys.exit(f"STOP: {exc}")
    except (EOFError, KeyboardInterrupt):
        sys.exit("Interrupted. Check state before retrying.")
    except Exception as exc:
        # Never echo SQL, parameters, credentials or captured subprocess diagnostics.
        sys.exit(f"STOP: {type(exc).__name__}. Inspect the last completed step. No automatic restore.")
