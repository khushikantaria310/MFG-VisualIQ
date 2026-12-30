import hashlib
import http.client
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import psycopg
import uvicorn
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, select
from sqlalchemy.orm import configure_mappers

root = Path(__file__).resolve().parents[1]
offline = sys.argv[1:] == ["--sqlite"]
port = 8001 if offline else int(sys.argv[1])
if port not in (8000, 8001) or (not offline and len(sys.argv) != 4):
    raise SystemExit("Run verify_s3.ps1 or use --sqlite")
sys.path.insert(0, str(root))
dev, test = "mfg_visualiq", "plantguard_test"
prefix = "postgresql+psycopg://postgres@127.0.0.1:5433/"
for key in list(os.environ):
    if key.startswith(("PG", "PYTEST_", "PYTHON")):
        del os.environ[key]
os.environ.update(
    PGHOSTADDR="127.0.0.1",
    PGPORT="5433",
    PGCONNECT_TIMEOUT="5",
    DEV_MODE="false",
    SECRET_KEY=secrets.token_urlsafe(48),
    POSTGRES_URL="" if offline else prefix + dev,
    DATABASE_URL="sqlite:///./smoke.db" if offline else prefix + dev,
    TEST_USE_POSTGRES="0",
    SQLITE_FALLBACK_URL="sqlite:///:memory:",
    PYTHONPATH=str(root),
    PYTHONIOENCODING="utf-8",
    PYTHONDONTWRITEBYTECODE="1",
)
if not offline:
    os.environ["PGPASSFILE"] = sys.argv[2]
stage = "preflight"


class VerificationFailure(Exception):
    pass


def check(ok, message):
    if not ok:
        raise VerificationFailure(message)


def identity(conn, name):
    row = conn.execute("""SELECT current_database(), current_user, host(inet_server_addr()),
        inet_server_port(), current_setting('data_directory'), current_setting('server_version_num'),
        current_schema()""").fetchone()
    check(
        row[:4] == (name, "postgres", "127.0.0.1", 5433)
        and Path(row[4]) == Path("D:/ganesh_project/postgres_visualiq")
        and int(row[5]) == 170012
        and row[6] == "public",
        "unexpected server, version, schema or database",
    )


def fresh(name):
    with psycopg.connect(host="127.0.0.1", port=5433, user="postgres", dbname=name) as conn:
        conn.execute("SET TRANSACTION READ ONLY")
        identity(conn, name)
        extra = conn.execute("""SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_'
            AND nspname NOT IN ('public','information_schema')""").fetchall()
        objects = conn.execute("""SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace
            UNION ALL SELECT oid FROM pg_proc WHERE pronamespace='public'::regnamespace
            UNION ALL SELECT oid FROM pg_type WHERE typnamespace='public'::regnamespace""").fetchall()
        check(not extra and not objects, f"{name} is not fresh. Inspect manually. No reset attempted")
        available = conn.execute("SELECT EXISTS (SELECT FROM pg_available_extensions WHERE name='vector')").fetchone()[
            0
        ]
        print(f"PASS 127.0.0.1:5433 {name} postgres 17.12, empty, vector available={available}", flush=True)
        return available


def run(*args, env=None):
    result = subprocess.run(
        [sys.executable, "-B", "-m", *args], env=env, capture_output=True, encoding="utf-8", errors="replace"
    )
    # Do not echo tracebacks, SQL values, fixture parameters or captured credentials.
    if args[0] == "pytest":
        import re

        passed = 0
        for line in result.stdout.splitlines():
            match = re.match(r"^(\d+) passed\b", line)
            if match:
                passed = int(match[1])
                print(line)
            if line.startswith(("FAILED tests/", "ERROR tests/")):
                print(line.split(" - ")[0].split("[")[0])
        check(passed >= 59, "expected all 59 active tests to pass")
    check(result.returncode == 0, f"{args[0]} exit {result.returncode}")


def snapshot(engine, tables):
    digest = hashlib.sha256()
    with engine.connect() as conn:
        for name, table in sorted(tables.items()):
            rows = conn.execute(select(table).order_by(table.c.id)).mappings().all()
            if name in EXPECTED:
                count, keys = EXPECTED[name]
                unique = {tuple(row[k] for k in keys.split()) for row in rows}
                check(len(rows) == len(unique) == count, f"{name} count or duplicate key mismatch")
                print(f"PASS {name} {count} distinct ({keys})")
            if name == "assets":
                check({r["tag"] for r in rows} == {"NIS-01", "PUMP-1", "MACHINE2034"}, "asset tags")
                print("PASS NIS-01 PUMP-1 MACHINE2034")
            digest.update(json.dumps([name, [dict(r) for r in rows]], sort_keys=True, default=str).encode())
    print("PASS seed fingerprint", digest.hexdigest(), flush=True)
    return digest.digest()


def runtime(mode):
    from app.main import app
    from app.database import SessionLocal
    from app.models import User
    from app.security import create_access_token

    dialect = "sqlite" if offline else "postgresql"
    with SessionLocal() as db:
        users = db.scalars(select(User).where(User.is_active.is_(True))).all()
        headers = {
            u.role: {"Authorization": "Bearer " + create_access_token(u.id, u.role)}
            for u in users
            if u.email
            in ("admin@plantguard.io", "plantadmin@plantguard.io", "tech@plantguard.io", "approver@plantguard.io")
        }
    check(set(headers) == {"admin", "plant_admin", "approver", "technician"}, "missing demo roles")

    def get(path, role=None, expected=200):
        client = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        try:
            client.request("GET", path, headers=headers[role] if role else {})
            response = client.getresponse()
            data = response.read()
            check(response.status == expected, f"{role or 'anonymous'} {path}: HTTP {response.status}")
            return data if path == "/docs" else json.loads(data)
        finally:
            client.close()

    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        sock.bind(("127.0.0.1", port))
        server = uvicorn.Server(
            uvicorn.Config(app, host="127.0.0.1", port=port, log_level="critical", access_log=False)
        )
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(200):
                if server.started or not thread.is_alive():
                    break
                time.sleep(0.1)
            check(server.started, "Uvicorn startup failed")
            health = get("/api/v1/health")
            check(health == dict(status="ok", version="1.0.0", database=dialect, vector_mode=mode), "health mismatch")
            print("PASS", port, json.dumps(health))
            base = "/api/v1/assets"
            check(b"swagger-ui" in get("/docs") and base in get("/openapi.json")["paths"], "Swagger or OpenAPI")
            print("PASS Swagger and OpenAPI")
            rows = get(base, "admin")["items"]
            asset = next(a for a in rows if a["tag"] == "NIS-01")
            for query in ["?q=NIS", "?model_key=nis_50_32_160"]:
                check(asset in get(base + query, "admin")["items"], "filter " + query)
            detail = base + "/" + str(asset["id"])
            parts = detail + "/components"
            for path in [base, detail, parts, parts + "/pumpVolute"]:
                check(get(path, expected=401)["code"] == "unauthorized", "anonymous access")
            for role in headers:
                check(asset in get(base, role)["items"], "asset missing")
                check(get(detail, role)["rated_specs"] == {"motor_power_kw": 0.55}, "rated specs")
                listing = get(parts, role)
                check(len(listing["items"]) == 9 and listing["tree"], "pump components")
                check(get(parts + "/pumpVolute", role)["component_id"] == "pumpVolute", "component detail")
                check(
                    get(parts + "/unknownComponent", role, 404)
                    == {"code": "not_found", "message": "Component not found."},
                    "component 404",
                )
                if role != "admin":
                    get(base + "/check-tag?tag=NIS-01", role, 403)
            print("PASS all four GETs: admin, plant_admin, technician, approver, anonymous 401, filters, 403 and 404")
        finally:
            server.should_exit = True
            thread.join(15)
            check(not thread.is_alive(), "server shutdown timed out")


chain = [
    "0001_initial",
    "0002_plant_asset_documents",
    "0003_full_platform_schema",
    "0004_plant_admin_and_scope",
    "0005_asset_component_metadata",
]
EXPECTED = {
    "plans": (3, "name"),
    "organizations": (1, "name"),
    "plants": (2, "org_id code"),
    "users": (4, "email"),
    "asset_types": (3, "org_id model_key"),
    "type_parts": (19, "asset_type_id component_id"),
    "type_metrics": (16, "asset_type_id key"),
    "assets": (3, "org_id tag"),
    "rules": (7, "asset_id name"),
    "rule_conditions": (7, "rule_id metric_key"),
}


def before_upgrade(tables, after=False):
    # Retain per-ID fingerprints only. Include the old business keys, never print account details.
    with psycopg.connect(host="127.0.0.1", port=5433, user="postgres", dbname=dev) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        identity(conn, dev)
        revision = conn.execute("SELECT version_num FROM public.alembic_version").fetchall()
        check(len(revision) == 1 and revision[0][0] in chain[2:], "expected a single revision 0003, 0004 or 0005")
        rev = revision[0][0]
        print("PASS development revision", rev)
        original = {}
        for name in tables:
            query = psycopg.sql.SQL("SELECT to_jsonb(t) FROM public.{} t ORDER BY id").format(
                psycopg.sql.Identifier(name)
            )
            rows = [r[0] for r in conn.execute(query)]
            if name in EXPECTED:
                distinct = {tuple(row[k] for k in EXPECTED[name][1].split()) for row in rows}
                print(name, len(rows), "rows,", len(distinct), "distinct", EXPECTED[name][1])
                check(len(rows) == len(distinct), f"ambiguous {name} keys")
            if name == "assets":
                check({"NIS-01", "PUMP-1", "MACHINE2034"} <= {r["tag"] for r in rows}, "missing S1 assets")
            for row in rows:
                if name == "users" and row["role"] != "admin" and row["plant_id"] is None:
                    if not after and rev == chain[2]:
                        candidates = conn.execute(
                            "SELECT id FROM plants WHERE org_id=%s AND code='MAIN'", (row["org_id"],)
                        ).fetchall()
                        if len(candidates) == 1:
                            row["plant_id"] = candidates[0][0]
                    if row["plant_id"] is None:
                        print("BLOCKED unresolved assignment, denied user ID", row["id"])
                if name == "assets":
                    row.pop("is_demo", None)
                    row.pop("rated_specs", None)
                if name == "asset_types":
                    row.pop("geometry_is_illustrative", None)
                if name == "type_parts":
                    for field in ("function", "material", "notes"):
                        row.pop(field, None)
                original[name, row["id"]] = hashlib.sha256(json.dumps(row, sort_keys=True).encode()).digest()
        return rev, original


def backup(tables):
    dest = Path(sys.argv[3])
    bin_dir = Path("C:/Program Files/PostgreSQL/17/bin")
    # The wrapper pre-creates a unique, empty owner-only file outside the checkout.
    check(
        dest.is_absolute()
        and not dest.resolve().is_relative_to(root.parent)
        and dest.stat().st_size == 0
        and dest.suffix == ".dump",
        "unsafe backup destination",
    )
    subprocess.run(
        [bin_dir / "pg_dump.exe", "-h", "127.0.0.1", "-p", "5433", "-U", "postgres", "-w", "-Fc", "-f", dest, dev],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    toc = subprocess.run([bin_dir / "pg_restore.exe", "--list", dest], check=True, capture_output=True).stdout
    check(
        dest.stat().st_size > 0
        and all(b"TABLE DATA public " + name.encode() + b" " in toc for name in [*tables, "alembic_version"]),
        "backup catalog mismatch",
    )
    subprocess.run(
        [bin_dir / "pg_restore.exe", "--exit-on-error", "--file", os.devnull, dest],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    with dest.open("rb") as stream:
        print("PASS verified archive", dest, "sha256", hashlib.file_digest(stream, "sha256").hexdigest(), flush=True)


def main():
    global stage
    from app.database import Base, engine, refresh_vector_mode
    from app import models  # noqa: F401 -- register mappings

    configure_mappers()
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic").replace("%", "%%"))
    history = ScriptDirectory.from_config(cfg)
    check(
        history.get_heads() == [chain[-1]] and [r.revision for r in history.walk_revisions()] == chain[::-1],
        "unexpected Alembic chain",
    )
    command.heads(cfg)
    tables = Base.metadata.tables
    check(len(tables) == 17, "unexpected table count")
    if offline:
        pending = chain
    else:
        stage = "identity, revision and data inventory"
        check(engine.url.render_as_string() == prefix + dev, "engine URL mismatch")
        rev, original = before_upgrade(tables)
        # Refuse unexpected inventories before any development writes.
        for name, (count, _) in EXPECTED.items():
            actual = sum(table == name for table, _ in original)
            check(actual == count or (name == "users" and actual == 3), f"unexpected S1 inventory for {name}")
        fresh(test)
        stage = "verified backup"
        backup(tables)
        stage = "disposable PostgreSQL migrations and tests"
        env = dict(
            os.environ, POSTGRES_URL=prefix + test, DATABASE_URL=prefix + test, PGDATABASE=test, TEST_USE_POSTGRES="1"
        )
        run(
            "pytest",
            "-q",
            "--tb=no",
            "-c",
            str(root / "pytest.ini"),
            str(root / "tests"),
            "--disposable-postgres",
            prefix + test,
            env=env,
        )
        fresh(test)
        print("PASS isolated PostgreSQL suite and schema cleanup", flush=True)
        pending = chain[chain.index(rev) + 1 :]
        stage = "development confirmation"
        print("Pending migrations:", pending, "then two seed cycles and HTTP verification")
        check(
            input("Type UPGRADE mfg_visualiq to authorize these writes: ").strip() == "UPGRADE mfg_visualiq",
            "confirmation declined. No development writes",
        )
        check(before_upgrade(tables) == (rev, original), "development data changed since backup")
    for revision in pending:
        stage = "migration " + revision
        command.upgrade(cfg, revision)
        print("PASS", stage)
    command.current(cfg)
    stage = "head and ORM compatibility"
    with engine.connect() as conn:
        check(conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == chain[-1], "revision")
    inspector = inspect(engine)
    for name, table in tables.items():
        check({c["name"] for c in inspector.get_columns(name)} == set(table.c.keys()), name + " columns")
        check(inspector.get_pk_constraint(name)["constrained_columns"] == ["id"], name + " PK")
        actual = {
            (tuple(f["constrained_columns"]), f["referred_table"], tuple(f["referred_columns"]))
            for f in inspector.get_foreign_keys(name)
        }
        expected = {((f.parent.name,), f.column.table.name, (f.column.name,)) for f in table.foreign_keys}
        check(actual == expected, name + " FK")
    mode = refresh_vector_mode(engine)
    print("PASS 17 ORM tables and single head", mode)
    if not offline and mode != "pgvector":
        print("BLOCKED optional native vector; using PostgreSQL JSON fallback")
    for cycle in (1, 2):
        stage = f"seed cycle {cycle}"
        run("app.seed")
        run("app.seed", "--demo")
        current = snapshot(engine, tables)
        if cycle == 1:
            first = current
        else:
            check(current == first, "seed changed records")
    print("PASS two matching seed fingerprints")
    if not offline:
        stage = "existing record preservation"
        rev, updated = before_upgrade(tables, after=True)
        check(rev == chain[-1] and original.items() <= updated.items(), "existing records changed")
        print("PASS original IDs and S1 fields preserved including expected 0004 assignments")
    stage = "runtime"
    runtime(mode)
    engine.dispose()


try:
    with tempfile.TemporaryDirectory() as scratch:
        os.chdir(scratch)
        try:
            main()
        finally:
            os.chdir(root)
except Exception as exc:
    print(
        f"FAIL {stage} ({type(exc).__name__})",
        str(exc) if isinstance(exc, VerificationFailure) else "Check the target, service and permissions.",
    )
    sys.exit(1)
