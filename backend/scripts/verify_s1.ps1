#requires -Version 5.1
# Run in a dedicated Windows PowerShell 5.1 process. No global environment edits.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $python -PathType Leaf)) { throw 'FAIL Missing backend virtual environment' }

$port = $null
try { $listeners = @(Get-NetTCPConnection -State Listen) }
catch { throw 'BLOCKED Cannot inspect host listeners in this PowerShell session' }
foreach ($candidate in 8000, 8001) {
    $owners = @($listeners | Where-Object { $_.LocalPort -eq $candidate })
    if (!$owners.Count) { $port = $candidate; break }
    foreach ($listener in $owners) {
        $ownerName = (Get-Process -Id $listener.OwningProcess).ProcessName
        Write-Host "BLOCKED port $candidate in use by $ownerName (PID $($listener.OwningProcess))"
    }
}
if (!$port) { throw 'BLOCKED Both runtime ports are occupied' }

# Create the password file with an owner-only ACL before any password bytes are written.
$passFile = Join-Path ([IO.Path]::GetTempPath()) ("s1-" + [guid]::NewGuid().ToString('N') + ".pgpass")
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [Security.AccessControl.FileSecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me, 'FullControl', 'Allow'))
$created = $false
$stream = $null
$secret = $null
try {
    $stream = [IO.FileStream]::new($passFile, [IO.FileMode]::CreateNew,
        [Security.AccessControl.FileSystemRights]::FullControl, [IO.FileShare]::None,
        4096, [IO.FileOptions]::None, $acl)
    $created = $true
    $secret = Read-Host 'PostgreSQL password for postgres at 127.0.0.1 port 5433' -AsSecureString
    if (!$secret.Length) { throw 'FAIL Empty password' }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try {
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
        if ($plain -match "[\r\n\x00]") { throw 'FAIL Invalid pgpass line character' }
        $escaped = $plain.Replace('\', '\\').Replace(':', '\:')
        foreach ($database in 'mfg_visualiq', 'plantguard_test') {
            $bytes = [Text.Encoding]::UTF8.GetBytes("127.0.0.1:5433:$($database):postgres:$escaped" + [char]10)
            try { $stream.Write($bytes, 0, $bytes.Length) }
            finally { [Array]::Clear($bytes, 0, $bytes.Length) }
        }
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $plain = $escaped = $null
    }
    $stream.Dispose()
    $stream = $null

    # The embedded verifier uses only the existing virtual environment.
    $verify = @'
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

root = Path(sys.argv[1]).resolve()
port = int(sys.argv[3])
sys.path.insert(0, str(root))
dev, test = "mfg_visualiq", "plantguard_test"
prefix = "postgresql+psycopg://postgres@127.0.0.1:5433/"
for key in list(os.environ):
    if key.startswith(("PG", "PYTEST_", "PYTHON")):
        del os.environ[key]
os.environ.update(PGPASSFILE=sys.argv[2], PGHOSTADDR="127.0.0.1", PGPORT="5433",
                  PGCONNECT_TIMEOUT="5", DEV_MODE="false", SECRET_KEY=secrets.token_urlsafe(48),
                  POSTGRES_URL=prefix + dev, DATABASE_URL=prefix + dev, TEST_USE_POSTGRES="0",
                  SQLITE_FALLBACK_URL="sqlite:///:memory:", PYTHONPATH=str(root),
                  PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1")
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
    check(row[:4] == (name, "postgres", "127.0.0.1", 5433) and
          Path(row[4]) == Path("D:/ganesh_project/postgres_visualiq") and
          int(row[5]) == 170012 and row[6] == "public", "unexpected server, version, schema or database")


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
        available = conn.execute("SELECT EXISTS (SELECT FROM pg_available_extensions WHERE name='vector')").fetchone()[0]
        print(f"PASS 127.0.0.1:5433 {name} postgres 17.12, empty, vector available={available}", flush=True)
        return available


def run(*args, env=None):
    result = subprocess.run([sys.executable, "-B", "-m", *args], env=env,
                            capture_output=True, encoding="utf-8", errors="replace")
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
        check(passed >= 36, "expected all 36 active tests to pass")
    check(result.returncode == 0, f"{args[0]} exit {result.returncode}")


def snapshot(engine, tables):
    expected = {
        "plans": (3, "name"), "organizations": (1, "name"), "plants": (2, "org_id code"),
        "users": (3, "email"), "asset_types": (3, "org_id code"),
        "type_parts": (14, "asset_type_id component_id"), "type_metrics": (16, "asset_type_id key"),
        "assets": (3, "org_id tag"), "rules": (7, "asset_id name"),
        "rule_conditions": (7, "rule_id metric_key"),
    }
    digest = hashlib.sha256()
    with engine.connect() as conn:
        for name, table in sorted(tables.items()):
            rows = conn.execute(select(table).order_by(table.c.id)).mappings().all()
            if name in expected:
                count, keys = expected[name]
                unique = {tuple(row[k] for k in keys.split()) for row in rows}
                check(len(rows) == len(unique) == count, f"{name} count or duplicate key mismatch")
                print(f"PASS {name} {count} distinct ({keys})")
            if name == "assets":
                check({r["tag"] for r in rows} == {"NIS-01", "PUMP-1", "MACHINE2034"}, "asset tags")
                print("PASS NIS-01 PUMP-1 MACHINE2034")
            digest.update(json.dumps([name, [dict(r) for r in rows]], sort_keys=True, default=str).encode())
    print("PASS seed fingerprint", digest.hexdigest(), flush=True)
    return digest.digest()


def runtime(vector):
    from app.main import app

    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        sock.bind(("127.0.0.1", port))
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port,
                                               log_level="critical", access_log=False))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(200):
                if server.started or not thread.is_alive():
                    break
                time.sleep(.1)
            check(server.started, "Uvicorn startup failed")
            for path in ["/api/v1/health", "/docs", "/openapi.json"]:
                client = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
                try:
                    client.request("GET", path)
                    response = client.getresponse()
                    data = response.read()
                    check(response.status == 200, f"{path} HTTP {response.status}")
                    if path.endswith("health"):
                        body = json.loads(data)
                        check(body == {"status":"ok", "version":"1.0.0", "database":"postgresql",
                                      "vector_mode":"pgvector" if vector else "postgres_numpy"}, "health mismatch")
                        print(json.dumps(body))
                    elif path == "/docs":
                        check(b"swagger-ui" in data, "Swagger content")
                    else:
                        check("/api/v1/health" in json.loads(data)["paths"], "OpenAPI content")
                    print(f"PASS port {port} {path} HTTP 200")
                finally:
                    client.close()
        finally:
            server.should_exit = True
            thread.join(15)
            check(not thread.is_alive(), "server shutdown timed out")


def main():
    global stage
    stage = "fresh database checks"
    vector = fresh(dev)
    fresh(test)
    from app.database import Base, engine, refresh_vector_mode
    from app import models  # Register the whole mapper graph.
    configure_mappers()
    check(engine.url.render_as_string() == prefix + dev, "engine URL mismatch")
    with engine.connect() as conn:
        check(conn.exec_driver_sql("SELECT current_database(), inet_server_port()").one() == (dev, 5433),
              "SQLAlchemy connection mismatch")
    stage = "Alembic history"
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic").replace("%", "%%"))
    history = ScriptDirectory.from_config(cfg)
    chain = ["0001_initial", "0002_plant_asset_documents", "0003_full_platform_schema"]
    check(history.get_heads() == [chain[-1]] and
          [r.revision for r in history.walk_revisions()] == chain[::-1], "unexpected migration history")
    for revision in chain:
        stage = "migration " + revision
        command.upgrade(cfg, revision)
        with engine.connect() as conn:
            check(conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == revision,
                  "current revision mismatch")
        print("PASS", stage, flush=True)

    stage = "schema and vector compatibility"
    metadata = Base.metadata.tables
    inspector = inspect(engine)
    check(len(metadata) == 17 and set(inspector.get_table_names()) == set(metadata) | {"alembic_version"},
          "unexpected application tables")
    for name, table in metadata.items():
        columns = inspector.get_columns(name)
        check({c["name"] for c in columns} == set(table.c.keys()), f"{name} column mismatch")
        check(inspector.get_pk_constraint(name)["constrained_columns"] == ["id"], f"{name} primary key")
        actual = {(tuple(f["constrained_columns"]), f["referred_table"], tuple(f["referred_columns"]))
                  for f in inspector.get_foreign_keys(name)}
        expected = {((f.parent.name,), f.column.table.name, (f.column.name,)) for f in table.foreign_keys}
        check(actual == expected, f"{name} foreign keys")
    mode = refresh_vector_mode(engine)
    check(mode == ("pgvector" if vector else "postgres_numpy"), "database mode mismatch")
    with engine.connect() as conn:
        types = dict(conn.exec_driver_sql("""SELECT attname, format_type(atttypid, atttypmod)
            FROM pg_attribute WHERE attrelid='public.doc_chunks'::regclass AND attnum>0""").all())
        indexes = dict(conn.exec_driver_sql("""SELECT indexname, indexdef FROM pg_indexes
            WHERE schemaname='public' AND tablename='doc_chunks'""").all())
        check(types["embedding"] == ("vector(768)" if vector else "json"), "embedding type")
        check(types["search_tsv"] == "tsvector" and
              "USING gin (search_tsv)" in indexes["ix_doc_chunks_search_tsv_gin"], "text-search index")
        check(conn.exec_driver_sql("SELECT to_tsvector('simple','pump') @@ to_tsquery('simple','pump')").scalar_one(),
              "text-search query")
        if vector:
            check("USING hnsw (embedding vector_cosine_ops)" in indexes["ix_doc_chunks_embedding_hnsw"], "HNSW")
            embedding = models.DocChunk.__table__.c.embedding.type
            from sqlalchemy import cast, literal
            probe = [1.0] + [0.0] * 767
            check(conn.execute(select(cast(literal(probe, type_=embedding), embedding))).scalar_one() == probe,
                  "vector round trip")
            print("PASS native vector round trip and HNSW")
        else:
            print("BLOCKED native vector extension unavailable. PASS PostgreSQL JSON fallback")
        print("PASS 17 ORM tables, columns, PK/FK, embedding", types["embedding"], "TSVECTOR and GIN")

    for cycle in (1, 2):
        stage = f"seed cycle {cycle}"
        run("app.seed")
        run("app.seed", "--demo")
        current = snapshot(engine, metadata)
        if cycle == 1:
            original = current
        else:
            check(current == original, "seed changed records")
    print("PASS identical records across both cycles", flush=True)
    stage = "PostgreSQL pytest"
    fresh(test)
    test_env = dict(os.environ, POSTGRES_URL=prefix + test, DATABASE_URL=prefix + test,
                    PGDATABASE=test, TEST_USE_POSTGRES="1")
    run("pytest", "-q", "--tb=no", "-c", str(root / "pytest.ini"), str(root / "tests"),
        "--disposable-postgres", prefix + test, env=test_env)
    fresh(test)
    print("PASS PostgreSQL tests and generated-schema cleanup", flush=True)
    stage = "PostgreSQL Uvicorn smoke test"
    runtime(vector)
    engine.dispose()


try:
    # Keep settings, storage and child processes away from any real .env.
    with tempfile.TemporaryDirectory() as scratch:
        os.chdir(scratch)
        try:
            main()
        finally:
            os.chdir(root)
except Exception as exc:
    print(f"FAIL {stage} ({type(exc).__name__})",
          str(exc) if isinstance(exc, VerificationFailure) else "Check the approved instance and local permissions.")
    sys.exit(1)
'@
    $verify | & $python -I -B - $root $passFile $port
    if ($LASTEXITCODE -ne 0) { throw "FAIL S1 verification exited with code $LASTEXITCODE" }
} finally {
    try {
        if ($null -ne $secret) { $secret.Dispose() }
        if ($null -ne $stream) { $stream.Dispose() }
    } finally {
        if ($created) {
            [IO.File]::Delete($passFile)
            if ([IO.File]::Exists($passFile)) { throw 'FAIL Temporary credential cleanup' }
            Write-Host 'PASS Temporary credential file removed'
        }
    }
}
Write-Host 'PASS S1 PostgreSQL verification completed'
