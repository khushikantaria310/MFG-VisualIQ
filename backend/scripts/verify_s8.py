"""Windows host verifier. Invoke via verify_s8.ps1 in a dedicated process."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import socket
from statistics import median
import subprocess
import sys
import tempfile
import threading
import time
from uuid import uuid4

import httpx
import uvicorn
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, literal, select, text
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.sync_s4_s5 import DATA, DATABASE, REVISION, MACHINES, Blocked, backup, check, checksum, quote, tables_for
from tests.s1_target import PG_TEST_URL

ROOT = Path(__file__).resolve().parents[1]
S6 = "s6_work_order_drafts"
HEAD = "0006_knowledge_contract_fields"
REVIEWED = "418d84578c47440a94ff1e92bed013ce01719522dc6b5b58cb7c317a17d5669f"
REVIEWED_K2 = "98ebd7c7881558754b8ca018186606c0b5b8a0b1eb3db24841481340c9e8bef9"
TEST = "plantguard_test"


def graph():
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "alembic").replace("%", "%%"))
    scripts = ScriptDirectory.from_config(cfg)
    check(scripts.get_heads() == [HEAD], "Expected one K2 head. Review migration ancestry.")
    pending = list(scripts.iterate_revisions(HEAD, REVISION))
    check(
        len(pending) == 2
        and pending[0].down_revision == S6
        and pending[1].down_revision == REVISION,
        "Unexpected migration chain",
    )
    source = Path(pending[1].path).read_text(encoding="utf8")
    check(hashlib.sha256(source.encode()).hexdigest() == REVIEWED, "S6 migration changed. Review required.")
    source_k2 = Path(pending[0].path).read_text(encoding="utf8")
    check(
        hashlib.sha256(source_k2.encode()).hexdigest() == REVIEWED_K2,
        "K2 migration changed. Review required.",
    )
    return cfg


def identity(db, name, schema="public"):
    row = db.execute(text("""SELECT current_database(), current_user, host(inet_server_addr()),
        inet_server_port(), current_schema(), current_setting('data_directory'),
        current_setting('server_version_num'), (pg_control_system()).system_identifier""")).one()
    check(tuple(row[:5]) == (name, "postgres", "127.0.0.1", 5433, schema)
          and Path(row[5]) == DATA and int(row[6]) // 10000 == 17, "Unexpected database, cluster or PostgreSQL version")
    return row[7]


def revision(db):
    rows = db.scalars(text("SELECT version_num FROM public.alembic_version")).all()
    check(rows in ([REVISION], [S6], [HEAD]), "Expected development at 0005, S6 or K2 only")
    return rows[0]


def records(db, columns):
    # Project only original columns. This covers IDs, foreign keys, evidence, timestamps and JSON.
    result = {}
    for name, fields in columns.items():
        query = f"SELECT row_to_json(r)::text FROM (SELECT {fields} FROM {quote(db, name)}) r ORDER BY 1"
        digest = hashlib.sha256()
        count = 0
        for value in db.connection().exec_driver_sql(query).scalars():
            digest.update(value.encode() + b"\0")
            count += 1
        result[name] = count, digest.digest()
    return result


def validate_schema(db):
    from app.database import Base
    inspector = inspect(db.connection())
    for table in Base.metadata.tables.values():
        check({c["name"] for c in inspector.get_columns(table.name)} == set(table.c.keys()), table.name + " mismatch")
    for table, column in (("work_orders", "created_by"), ("documents", "approved_by")):
        check(any(k["constrained_columns"] == [column] and k["referred_table"] == "users"
                  and k["referred_columns"] == ["id"]
                  for k in inspector.get_foreign_keys(table)), f"Invalid {table}.{column} relationship")
    check(any(i["unique"] and i["column_names"] == ["document_id", "chunk_index"]
              and i["name"] == "uq_doc_chunks_document_id_chunk_index"
              for i in inspector.get_indexes("doc_chunks")), "Missing unique chunk index")


def development(dest):
    from app.database import refresh_vector_mode
    from app.main import health_check

    url = PG_TEST_URL.replace(TEST, DATABASE)
    engine = create_engine(url, connect_args={"options": "-csearch_path=public -cdefault_transaction_read_only=on"})
    try:
        with Session(engine) as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            cluster = identity(db, DATABASE)
            current = revision(db)
            print("PASS read-only development identity and revision", current, flush=True)
            if current == HEAD:
                validate_schema(db)
                refresh_vector_mode(engine)
                check(health_check(db)["status"] == "ok", "Development health")
                print("PASS already upgraded. No changes.")
                return
            if not dest:
                return
            names = tables_for(db)
            inspector = inspect(db.connection())
            escape = engine.dialect.identifier_preparer.quote_identifier
            columns = {n: ", ".join(escape(c["name"]) for c in inspector.get_columns(n))
                       for n in names if n != "alembic_version"}
            before = records(db, columns)
            print("Existing row counts", {n: v[0] for n, v in before.items()})
            digest = backup(db, dest, names)
        if current == REVISION:
            print(f"{current} -> {S6}: add work order source (default telemetry), safety_notes, "
                  "comments, rejection_reason, qa_notes, missing_info and nullable creator FK.")
        print(f"{S6} -> {HEAD}: add nullable document approved_by FK, approved_at and indexed_at, "
              "and unique doc_chunks(document_id, chunk_index). No seed.")
        check(input("Type UPGRADE mfg_visualiq to proceed: ") == "UPGRADE mfg_visualiq", "Cancelled before upgrade")
        check(checksum(dest) == digest, "Archive changed")
        cfg = graph()
        with Session(engine) as db, db.begin():
            db.execute(text("SET TRANSACTION READ WRITE"))
            db.execute(text("SET LOCAL lock_timeout = '5s'"))
            check(identity(db, DATABASE) == cluster, "Cluster changed")
            for name in names:
                db.execute(text(f"LOCK TABLE {quote(db, name)} IN SHARE ROW EXCLUSIVE MODE"))
            check(revision(db) == current and names == tables_for(db) and records(db, columns) == before,
                  "Database changed after backup. Stop writers and retry.")
            cfg.attributes["connection"] = db.connection()
            command.upgrade(cfg, HEAD)
            check(revision(db) == HEAD and records(db, columns) == before, "Preservation check failed")
            if current == REVISION:
                check(not db.scalar(text("""SELECT count(*) FROM work_orders WHERE source IS NULL OR source <> 'telemetry'
                    OR created_by IS NOT NULL OR safety_notes IS NOT NULL OR missing_info IS NOT NULL
                    OR comments IS NOT NULL OR rejection_reason IS NOT NULL OR qa_notes IS NOT NULL""")), "S6 defaults")
            check(not db.scalar(text("""SELECT count(*) FROM documents WHERE approved_by IS NOT NULL
                OR approved_at IS NOT NULL OR indexed_at IS NOT NULL""")), "Knowledge defaults")
            validate_schema(db)
            refresh_vector_mode(engine)
            check(health_check(db)["status"] == "ok", "Development health")
        print("PASS committed reviewed migration and verified preservation")
    finally:
        engine.dispose()


def regression(pg):
    args = ["pytest", "-q", "--tb=no", "--show-capture=no"]
    if pg:
        args.extend(["--disposable-postgres", PG_TEST_URL])
    for task in (["ruff", "check", "."], ["pip", "check"], ["alembic", "heads"], ["alembic", "history"],
                 ["scripts.export_s6_s7", "--check"], args):
        print("Running", *task, flush=True)
        result = subprocess.run([sys.executable, "-m", *task], cwd=ROOT, capture_output=True, encoding="utf8",
                                errors="replace")
        for line in result.stdout.splitlines():
            if line.startswith(("FAILED tests/", "ERROR tests/")):
                print(line.split(" - ")[0].split("[")[0])
            if " passed" in line and line[:1].isdigit():
                print(line)
        check(result.returncode == 0, f"{task[0]} failed. Run that gate separately for diagnostics.")
    print("PASS regression, graph, Ruff, pip and API artifacts")


def bind():
    for port in (8000, 8001):
        sock = socket.socket()
        try:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            sock.bind(("127.0.0.1", port))
            return sock
        except OSError:
            sock.close()
    raise Blocked("Both ports 8000 and 8001 are occupied. Retry when one is free.")


def http_checks(engine, port, mode):
    from app.models import User
    from app.security import create_access_token
    from scripts.export_assets import asset_spec, TARGET
    from scripts.export_s6_s7 import subset

    with Session(engine) as db:
        headers = {u.role: {"Authorization": "Bearer " + create_access_token(u.id, u.role)}
                   for u in db.scalars(select(User))}
        asset = db.scalar(text("SELECT id FROM assets WHERE tag='NIS-01'"))
        counts = {name: db.scalar(text("SELECT count(*) FROM " + table)) for name, table in {
            "users": "users WHERE is_active", "plants": "plants WHERE is_active",
            "assets": "assets WHERE status='active'", "asset_types": "asset_types WHERE is_active",
            "active_rules": "rules WHERE is_enabled", "documents": "documents",
            "open_alerts": "alerts WHERE status='OPEN'", "pending_approvals": "work_orders WHERE status='PENDING_APPROVAL'",
            "open_work_orders": "work_orders WHERE status IN ('OPEN','AUTO_APPROVED','IN_PROGRESS','ON_HOLD','SUBMITTED_QA')"
        }.items()}
    with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=10) as client:
        def request(path, role="admin", method="GET", **kwargs):
            response = client.request(method, "/api/v1" + path, headers=headers.get(role, {}), **kwargs)
            check(response.is_success, f"{method} {path} HTTP {response.status_code}")
            return response.json()

        health = request("/health", None)
        check(health["status"] == "ok" and health["database"] == engine.dialect.name and
              health["vector_mode"] == mode, "Health mismatch")
        print("PASS port", port, health)
        check("Swagger UI" in client.get("/docs").text, "Swagger")
        spec = client.get("/openapi.json").json()
        for artifact in (asset_spec(), subset("work-orders"), subset("dashboard")):
            for path, methods in artifact["paths"].items():
                for method, operation in methods.items():
                    check(spec["paths"][path][method] == operation, "OpenAPI mismatch " + path)
        check(asset_spec() == json.loads(TARGET.read_text(encoding="utf8")), "Asset artifact")
        check(request("/dashboard")["counts"] == counts, "Seed SQL vs dashboard")
        for role in ("admin", "technician", "approver", "plant_admin"):
            request("/dashboard", role)
        samples = []
        for i in range(35):
            start = time.perf_counter()
            request("/dashboard")
            if i >= 5:
                samples.append((time.perf_counter() - start) * 1000)
        print("PASS" if max(samples) < 50 else "FAIL", "dashboard <50 ms", counts,
              "median/p95/max", *(round(n, 2) for n in (median(samples), sorted(samples)[28], max(samples))))
        tech, reviewer = "technician", "approver"
        order = request("/work-orders", tech, "POST", json={"asset_id": asset, "title": "S8 inspection"})
        path = "/work-orders/" + str(order["id"])
        request(path, tech, "PATCH", json={"comments": "Adjusted"})
        request(path + "/submit", tech, "POST")
        request("/telemetry/fast-forward", reviewer, "POST", json={"hours": 168})
        check(request(path)["status"] == "PENDING_APPROVAL", "Manual approval bypass")
        request(path + "/approve", reviewer, "POST")
        request("/technician" + path + "/start", tech, "POST")
        request("/technician" + path + "/repair", tech, "PATCH", json={"repair_notes": "Aligned shaft"})
        from base64 import b64decode
        png = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
        url = request(path + "/evidence", tech, "POST",
                      files={"files": ("proof.png", png, "image/png")})["evidence_urls"][0]
        check(url.startswith("/api/v1/evidence/") and client.get(url, headers=headers[reviewer]).content == png,
              "Evidence download")
        qa = "/technician" + path + "/submit-qa"
        request(qa, tech, "POST", data={"repair_notes": "Aligned shaft"})
        request("/approver" + path + "/hold", reviewer, "POST", json={"hold_reason": "Recheck"})
        request(qa, tech, "POST", data={"repair_notes": "Alignment verified"})
        closed = request("/approver" + path + "/qa-close", reviewer, "POST", json={"notes": "Accepted"})
        check(closed["status"] == "CLOSED" and closed["qa_notes"] == "Accepted" and
              closed["ai_compliance_summary"] is None and request(path + "/history")[-1]["action"] == "qa_close",
              "QA closure or history")
        print("PASS API schema, scoped dashboard and manual HTTP lifecycle")
        check(max(samples) < 50, "Dashboard exceeded target. Recheck on idle host.")


def smoke(url):
    os.environ.update(DATABASE_URL=url, POSTGRES_URL="" if url.startswith("sqlite") else url)
    from app.database import engine, refresh_vector_mode, Base
    from app.main import app

    try:
        with engine.connect() as conn:
            if engine.dialect.name == "postgresql":
                identity(conn, TEST, os.environ["S8_SCHEMA"])
            check(not inspect(conn).get_table_names(), "Smoke schema must be empty")
        command.upgrade(graph(), HEAD)
        mode = refresh_vector_mode(engine)
        with Session(engine) as db:
            from app.models.types import EmbeddingVector

            validate_schema(db)
            vector = [0.5, -0.25] * 384
            check(db.scalar(select(literal(vector, type_=EmbeddingVector(768)))) == vector,
                  "Embedding storage round trip")
            if engine.dialect.name == "postgresql":
                kind = db.scalar(text("""SELECT udt_name FROM information_schema.columns
                    WHERE table_schema=current_schema() AND table_name='doc_chunks' AND column_name='embedding'"""))
                check((kind, mode) in {("json", "postgres_numpy"), ("vector", "pgvector")}, "Vector fallback")
        first = None
        for args in ([], ["--demo"], ["--demo"]):
            subprocess.run([sys.executable, "-m", "app.seed", *args], cwd=ROOT, capture_output=True, check=True)
            if args:
                with engine.connect() as conn:
                    rows = {name: conn.execute(select(t).order_by(t.c.id)).all()
                            for name, t in Base.metadata.tables.items()}
                    if first is not None:
                        check(rows == first, "Repeated seed changed data")
                    first = rows
                    parts = dict(conn.execute(text("""SELECT a.tag,count(p.id) FROM assets a
                        JOIN type_parts p ON a.asset_type_id=p.asset_type_id GROUP BY a.tag""")).all())
                    check(parts == {k: v[1] for k, v in MACHINES.items()}, "Unexpected component counts")
        print("PASS fresh migration, ORM, repeated seed", parts)
        with bind() as sock:
            server = uvicorn.Server(uvicorn.Config(app, log_level="critical", access_log=False))
            thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
            thread.start()
            try:
                for _ in range(200):
                    if server.started or not thread.is_alive():
                        break
                    time.sleep(.05)
                check(server.started, "Uvicorn startup failed")
                http_checks(engine, sock.getsockname()[1], mode)
            finally:
                server.should_exit = True
                thread.join(10)
                check(not thread.is_alive(), "Server shutdown timeout")
    finally:
        engine.dispose()


def postgres():
    engine = create_engine(PG_TEST_URL)
    schema = "s8_" + uuid4().hex
    try:
        with engine.begin() as conn:
            cluster = identity(conn, TEST)
            print("PASS PostgreSQL 17 test identity. Vector available/installed:",
                  conn.execute(text("""SELECT EXISTS(SELECT FROM pg_available_extensions WHERE name='vector'),
                  EXISTS(SELECT FROM pg_extension WHERE extname='vector')""")).one())
        regression(True)
        with engine.begin() as conn:
            check(identity(conn, TEST) == cluster, "Test cluster changed")
            conn.exec_driver_sql("CREATE SCHEMA " + schema)
        try:
            os.environ["S8_SCHEMA"] = schema
            smoke(PG_TEST_URL + "?options=-csearch_path%3D" + schema)
        finally:
            with engine.begin() as conn:
                check(identity(conn, TEST) == cluster, "Cleanup cluster changed")
                conn.exec_driver_sql("DROP SCHEMA " + schema + " CASCADE")
                check(schema not in inspect(conn).get_schema_names(), "Smoke schema cleanup failed")
            print("PASS smoke schema removed")
    finally:
        engine.dispose()


def main():
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--sqlite", action="store_true")
    group.add_argument("--passfile", type=Path)
    parser.add_argument("--upgrade", type=Path)
    args = parser.parse_args()
    check(not args.upgrade or args.passfile, "Upgrade requires private authentication")
    for key in list(os.environ):
        if key.startswith(("PG", "PYTEST_", "PYTHON", "S2_SMOKE")):
            del os.environ[key]
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(PGHOSTADDR="127.0.0.1", PGPORT="5433", PGCONNECT_TIMEOUT="5",
                          DEV_MODE="false", SECRET_KEY=secrets.token_urlsafe(48), PYTHONDONTWRITEBYTECODE="1",
                          DATABASE_URL="sqlite:///:memory:", POSTGRES_URL="", STORAGE_DIR=tmp,
                          TEST_USE_POSTGRES="0" if args.sqlite else "1")
        graph()
        if args.sqlite:
            regression(False)
            smoke("sqlite:///" + Path(tmp, "smoke.db").as_posix())
        else:
            os.environ["PGPASSFILE"] = str(args.passfile.resolve(strict=True))
            if not args.upgrade:
                postgres()
            development(args.upgrade)
    print("PASS S8 host checks")


if __name__ == "__main__":
    try:
        main()
    except Blocked as exc:
        sys.exit(f"BLOCKED {exc}")
    except (EOFError, KeyboardInterrupt):
        sys.exit("BLOCKED Interrupted. Check the reported revision before retrying.")
    except Exception as exc:
        # Avoid leaking driver parameters, SQL, credentials or captured test output.
        import traceback
        frame = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename == __file__][-1]
        sys.exit(f"FAIL {type(exc).__name__} in {frame.name} line {frame.lineno}. "
                 "Check the last gate, PostgreSQL 17 port 5433, authentication and tool paths.")
