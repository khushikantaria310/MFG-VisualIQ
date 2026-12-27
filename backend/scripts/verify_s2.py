"""Host-side S2 checks. Only the test subprocess is allowed to write to a database."""

import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import psycopg
from psycopg import sql
from alembic.config import Config
from alembic.script import ScriptDirectory

ROOT = Path(__file__).resolve().parents[1]
DEV = "mfg_visualiq"
TEST = "plantguard_test"
URL = "postgresql+psycopg://postgres@127.0.0.1:5433/plantguard_test"
HEAD = "0005_asset_component_metadata"
TABLES = """asset_types type_parts type_metrics assets audit_log documents doc_chunks
    plans organizations plants rules rule_conditions telemetry_streams telemetry_points
    users alerts work_orders""".split()


class Failed(Exception):
    pass


def check(ok, message):
    if not ok:
        raise Failed(message)


def inspect_target(name):
    check(name in (DEV, TEST), "Unknown database")
    with psycopg.connect(
        host="127.0.0.1", port=5433, user="postgres", dbname=name, options="-c default_transaction_read_only=on"
    ) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        row = conn.execute("""SELECT current_database(), current_user, host(inet_server_addr()),
            inet_server_port(), current_setting('data_directory'), current_setting('server_version_num'),
            current_schema(), current_setting('transaction_read_only')""").fetchone()
        check(
            row[:4] == (name, "postgres", "127.0.0.1", 5433)
            and Path(row[4]) == Path("D:/ganesh_project/postgres_visualiq")
            and row[5:] == ("170012", "public", "on"),
            "Unexpected PostgreSQL identity or permissions",
        )
        if name == TEST:
            extra = conn.execute("""SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_'
                AND nspname NOT IN ('public','information_schema')""").fetchall()
            objects = conn.execute("""SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace
                UNION ALL SELECT oid FROM pg_proc WHERE pronamespace='public'::regnamespace
                UNION ALL SELECT oid FROM pg_type WHERE typnamespace='public'::regnamespace""").fetchall()
            check(not extra and not objects, "plantguard_test is not empty. Inspect manually. No reset attempted.")
            return
        check(
            conn.execute("SELECT version_num FROM public.alembic_version").fetchall() == [(HEAD,)],
            "Development revision must be 0005",
        )
        # Compare only server-computed digests. No record contents leave the database.
        snapshot = {}
        for table in TABLES:
            query = sql.SQL("""SELECT count(*), md5(string_agg(md5(to_jsonb(t)::text), '' ORDER BY id))
                FROM public.{} t""").format(sql.Identifier(table))
            snapshot[table] = conn.execute(query).fetchone()
        check(snapshot["assets"][0] >= 3 and snapshot["users"][0] >= 4, "Missing expected S3 inventory")
        return snapshot


def suite(port, offline):
    target = "sqlite:///:memory:" if offline else URL
    env = dict(
        os.environ,
        PYTHONPATH=str(ROOT),
        PYTHONIOENCODING="utf-8",
        PYTHONDONTWRITEBYTECODE="1",
        POSTGRES_URL="" if offline else URL,
        DATABASE_URL=target,
        SQLITE_FALLBACK_URL="sqlite:///:memory:",
        TEST_USE_POSTGRES="0" if offline else "1",
        S2_SMOKE_PORT=port,
    )
    if not offline:
        env["PGDATABASE"] = TEST
    args = [
        sys.executable,
        "-B",
        "-m",
        "pytest",
        "-c",
        str(ROOT / "pytest.ini"),
        str(ROOT / "tests"),
        "-q",
        "--color=no",
        "--disable-warnings",
        "--tb=no",
    ]
    if not offline:
        args.extend(["--disposable-postgres", URL])
    with tempfile.TemporaryDirectory() as scratch:

        def invoke(option):
            result = subprocess.run(
                [*args, option], cwd=scratch, env=env, capture_output=True, encoding="utf-8", errors="replace"
            )
            check(result.returncode == 0, f"pytest {option} exited {result.returncode}")
            return result.stdout

        collected = re.search(r"(\d+) tests collected", invoke("--collect-only"))
        check(collected and int(collected[1]) >= 80, "Unexpected collection count")
        output = invoke("-s")
        passed = re.search(r"(\d+) passed\b", output)
        check(passed and passed[1] == collected[1], "Incomplete suite")
        dialect = "sqlite" if offline else "postgresql"
        check(
            f"S2_HTTP_PASS port={port} database={dialect} health=200 docs=200 openapi=200 roles=4" in output,
            "Missing authenticated runtime evidence",
        )
        print(f"PASS {dialect} {passed[1]}/{collected[1]} cases including migration and repeated test seeds")
        print(f"PASS port {port} health 200, Swagger, OpenAPI, login, refresh, S3 reads and S2 role checks")


def main():
    offline = sys.argv[1:] == ["--sqlite"]
    check(offline or (len(sys.argv) == 3 and sys.argv[1] in ("8000", "8001")), "Use verify_s2.ps1 or --sqlite")
    for key in list(os.environ):
        if key.startswith(("PG", "PYTEST_", "PYTHON")) or key in ("POSTGRES_URL", "DATABASE_URL", "SECRET_KEY"):
            del os.environ[key]
    cfg = Config()
    cfg.set_main_option("script_location", str(ROOT / "alembic").replace("%", "%%"))
    check(ScriptDirectory.from_config(cfg).get_heads() == [HEAD], "Expected a single head at 0005")
    print("PASS Alembic single head", HEAD, flush=True)
    if offline:
        suite("8001", True)
        return
    os.environ.update(PGHOSTADDR="127.0.0.1", PGPORT="5433", PGPASSFILE=sys.argv[2], PGCONNECT_TIMEOUT="5")
    original = inspect_target(DEV)
    inspect_target(TEST)
    print("PASS PostgreSQL 17.12 identity, read-only development 0005, empty plantguard_test", flush=True)
    try:
        suite(sys.argv[1], False)
    finally:
        inspect_target(TEST)
        print("PASS disposable schema cleanup")
        check(inspect_target(DEV) == original, "Development data changed during verification")
        print("PASS development revision and 17 table fingerprints unchanged")


if __name__ == "__main__":
    try:
        main()
    except Failed as exc:
        sys.exit(f"FAIL {exc}")
    except psycopg.OperationalError:
        sys.exit("BLOCKED PostgreSQL connection or authentication unavailable on 127.0.0.1:5433")
    except Exception as exc:
        sys.exit(f"FAIL verification ({type(exc).__name__}). Inspect permissions and local configuration.")
