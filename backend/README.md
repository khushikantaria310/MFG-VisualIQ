# MFG VisualIQ backend · S1

Run these commands in Windows PowerShell from the repository root. Python 3.12+ is required. Docker, AI services and cloud keys are unnecessary.

## Local setup

~~~powershell
Set-Location backend
python -m venv .venv
$py = '.\.venv\Scripts\python.exe'
$al = '.\.venv\Scripts\alembic.exe'
& $py -m pip install -r requirements.txt
& $py -m pip check
if (!(Test-Path .env)) { Copy-Item .env.example .env }
~~~

Pydantic Settings reads the backend working directory's `.env` as UTF-8. Process variables override file values for the same key. The example enables the local role switcher. The code defaults to `DEV_MODE=false`. Keep the switcher and demo data local. Only `DEV_MODE=true` allows an omitted `SECRET_KEY`. In that case settings generate an ephemeral key and restarting the process invalidates previous sessions. When development mode is off, configure a nonempty private signing key before running the app, Alembic or seeds. Blank values are always rejected. A supplied key is used unchanged in both modes. Configure a private, stable random key for persistent sessions, set secure cookies over HTTPS and disable dev mode. Never commit local settings or credentials.

## Choose a database before migrating

The first nonempty setting wins, in order of `POSTGRES_URL`, `DATABASE_URL` and `SQLITE_FALLBACK_URL`. The last defaults to `sqlite:///./mfg_visualiq.db`. A failed PostgreSQL connection stops the operation. Check for inherited overrides before using SQLite. Do not print connection strings containing credentials.

For PostgreSQL, provision a dedicated empty local database and a role with schema privileges. Use local libpq authentication or a private configuration file. For example, with an existing local PostgreSQL installation and authorized role, set `DATABASE_URL=postgresql+psycopg://postgres@127.0.0.1:5433/mfg_visualiq` in the private file and leave `POSTGRES_URL` unset. Both postgres:// and postgresql:// are normalized to psycopg. Use a separate disposable database for verification.

For a fresh local SQLite run, leave both higher-priority URLs unset in the file and shell. To reset safely, stop the server and select a new file and storage directory. Check first that POSTGRES_URL is absent in both places. Keep the previous database and uploads intact.

~~~powershell
$run = [guid]::NewGuid().ToString('N')
$env:DATABASE_URL = "sqlite:///./$run.db"
$env:STORAGE_DIR = "./storage/$run"
~~~

## Migrate, seed and run

~~~powershell
& $al heads
& $al upgrade head
& $al current
& $py -m app.seed
& $py -m app.seed --demo
& $py -m uvicorn app.main:app --host 127.0.0.1 --port 8000
~~~

Run migrations before starting. Alembic owns schema creation. The lifespan seeds the base catalog if the migrated plans table is empty. Base seed provides plans, organization, plant and machine catalog. Use first-admin signup on a base-only database. Optional demo seed switches the demo organization to Professional and adds sample users, a second plant, MACHINE2034, PUMP-1, NIS-01 and rules. Use only on disposable data. Both seed commands can be repeated.

From another PowerShell window, check connectivity and API discovery.

~~~powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8000/docs
Invoke-RestMethod http://127.0.0.1:8000/openapi.json
~~~

Swagger UI is at /docs. Health executes SELECT 1 and returns status, app version, SQLAlchemy dialect and the legacy vector_mode string. If another service owns 8000, choose a free port such as 8001 in both windows. Stop your own foreground server with Ctrl+C.

## Architecture and interfaces

- FastAPI mounts routers under /api/v1. The CMMS Admin API title, @plantguard.io demo domain, cmms_session and cmms_refresh names remain compatible. Security supports HttpOnly JWT cookies, bearer access, rate limiting and admin, technician and approver roles. Credentialed browser origins are limited to localhost and 127.0.0.1 on port 5173.
- SQLAlchemy models are re-exported by app.models. Domain modules share Base and use type-only imports for cross-module relationships. Revisions 0001 through 0003 retain their original IDs and links. Revision 0003 checks server vector availability and may require CREATE EXTENSION privileges. When vector is available, the migration and ORM call vector_type. This uses the optional pgvector adapter when installed and otherwise emits native VECTOR(768) through SQLAlchemy. This avoids an unavailable Python import while retaining the HNSW index. The original JSON branch remains for servers without vector. PostgreSQL execution still needs verification.
- app.main drops the AI router mount and Ollama startup probe. No request middleware creates tables. The scheduler runs catch-up, escalation and replay. WebSocket /api/v1/ws/live broadcasts objects with type and payload. Rate limits, sockets and uploaded replay buffers are single-process. Use a single worker. Telemetry, fault injection and fast-forward are simulated. There is no connection to live industrial controls.
- app.routers.workspaces retains /approver and /technician routes. Its ai_status import became the fixed admin-only /api/v1/ai/status response. The rag_hook import became app.work_orders.hooks. auto_embed_closed_work_order, summarize_part_history and summarize_repair_compliance return None. Human QA notes remain visible.
- app.routers.documents replaces both rag_service ingestion paths with app.documents.hooks.on_document_uploaded for plant, asset type and asset uploads. Validation, quotas, metadata, local storage and download remain active. Documents stay pending. app.seed omits synthetic knowledge files and ingest_document_sync. AI settings, provider clients, retrieval and AI chat are deferred. Legacy vector_mode values do not imply NumPy or search is installed.

## Tests and lint

~~~powershell
$env:TEST_USE_POSTGRES = '0'
& $py -m pytest --collect-only -q
& $py -m pytest -q
& $py -m ruff check .
& $py -m pip check
~~~

The baseline contains 14 active original tests. tests/deferred_khushi preserves the Ollama startup test and both Phase E tests outside normal collection. tests/test_s1_foundation.py adds S1 regressions. The workflow test also checks nullable summaries and QA notes. Starlette may warn about the approved httpx TestClient dependency.

SQLite tests use temporary files and a test-only signing key. They override inherited database URLs before importing the app. Only isolated fixtures use create_all. The PostgreSQL test fixture requires TEST_USE_POSTGRES=1 and the exact password-free --disposable-postgres URL supplied by the verifier. It checks server identity before creating a unique schema for each test. Cleanup drops only that generated schema. Production database settings remain configurable.

## Verify PostgreSQL 17.12 on Windows

Use Windows PowerShell 5.1 from the repository root. Run once on the two fresh, authorized databases. The verifier targets only postgres at 127.0.0.1 port 5433 in D:\ganesh_project\postgres_visualiq. It requires the existing backend virtual environment and permission to inspect local listeners. No service management or software installation is needed.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s1.ps1
~~~

Enter the database password only at the masked prompt. The script uses a temporary owner-only PGPASSFILE with escaped values for the two databases. It removes the file in a finally block on success or failure. The verification process generates its own short-lived signing key, runs outside the project settings directory and leaves your shell settings alone.

Both databases must be fresh. The script checks server identity, data directory, database names, schemas and public objects before migrations. It applies 0001 through 0003 to mfg_visualiq, checks the ORM, text search and actual embedding type, then seeds twice and compares all records. It passes both database URL variables pointing at plantguard_test to the test subprocess. The application smoke test runs on mfg_visualiq and can add simulated telemetry. It uses port 8000 or falls back to 8001 without stopping existing processes.

Keep the output for the verification report. If the script stops after migrations or seeding, preserve the databases and inspect the reported stage before retrying. It intentionally refuses to reset or overwrite a populated database. If the vector extension is unavailable, the verifier reports native vector checks separately and checks the JSON fallback. No extension software is installed.
