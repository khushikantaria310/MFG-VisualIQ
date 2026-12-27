# MFG VisualIQ backend · S1 and S3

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

## Migrate, seed and run a fresh disposable database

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

- FastAPI mounts routers under /api/v1. The CMMS Admin API title, @plantguard.io demo domain, cmms_session and cmms_refresh names remain compatible. Security supports HttpOnly JWT cookies, bearer access, rate limiting and admin, plant_admin, technician and approver roles. Credentialed browser origins are limited to localhost and 127.0.0.1 on port 5173.
- SQLAlchemy models are re-exported by app.models. Domain modules share Base and use type-only imports for cross-module relationships. Revisions 0001 through 0003 retain their original IDs and links. Revision 0003 checks server vector availability and may require CREATE EXTENSION privileges. When vector is available, the migration and ORM call vector_type. This uses the optional pgvector adapter when installed and otherwise emits native VECTOR(768) through SQLAlchemy. This avoids an unavailable Python import while retaining the HNSW index. The original JSON branch remains for servers without vector. S1 verified PostgreSQL with JSON fallback. The S3 host run is pending.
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

The 36 S1 cases include 14 active original tests. Two role/quota cases now exercise the revised access contract. S2 and S3 add 23 cases. tests/deferred_khushi preserves the Ollama startup test and both Phase E tests outside normal collection. tests/test_s1_foundation.py adds S1 regressions. The workflow test also checks nullable summaries and QA notes. Starlette may warn about the approved httpx TestClient dependency.

SQLite tests use temporary files and a test-only signing key. They override inherited database URLs before importing the app. Only isolated fixtures use create_all. The PostgreSQL test fixture requires TEST_USE_POSTGRES=1 and the exact password-free --disposable-postgres URL supplied by the verifier. It checks server identity before creating a unique schema for each test. Cleanup drops only that generated schema. Production database settings remain configurable.

## Upgrade the populated S1 database on Windows

Run **only this verifier** from the repository root for the authorized PostgreSQL 17.12 instance. The old S1 script expects empty databases. Keep other writers idle during backup, verification and upgrade. No service changes are required.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s3.ps1
~~~

The script requires Windows PowerShell 5.1, the backend virtual environment, permission to inspect listeners and PostgreSQL 17 tools in Program Files. Enter the password at the masked prompt. The process removes its owner-only PGPASSFILE in a finally block. It checks postgres at 127.0.0.1 port 5433, the data directory D:\ganesh_project\postgres_visualiq, the populated mfg_visualiq inventory and an empty plantguard_test. It accepts the documented S1 demo counts with either three or four users. Unexpected records need review.

The verifier creates an owner-only custom dump in %LOCALAPPDATA%\VisualIQ\Backups and prints the path. Use only a dump marked PASS verified archive. Validation checks the catalog, reads the archive through pg_restore without connecting and prints a SHA-256 digest. No restore is attempted. Protect the backup as private data.

The full suite runs first in temporary schemas on plantguard_test and the script verifies cleanup. Review the pending revisions and backup result before typing **UPGRADE mfg_visualiq**. This authorizes forward migrations, two base/demo seed cycles and an HTTP run with simulated activity. The script compares pre-existing S1 fields by ID, checks seed duplicates and fingerprints, then tests discovery and all reads with short-lived in-memory bearer tokens. It uses free port 8000 or 8001 and shuts down its own server. Keep the sanitized output. On failure inspect the reported stage and retain the backup. Reruns from 0003, 0004 or 0005 skip applied migrations. Never reset or downgrade this database.

- 0004 assigns a missing non-admin plant only for a unique MAIN in the same organization. Review unresolved IDs with an administrator. Access stays denied until assigned. Downgrade retains assignments because their origin cannot be recovered.
- 0005 adds assets.is_demo and rated_specs, asset_types.geometry_is_illustrative and type_parts.function, material and notes. Downgrade discards these fields. Exercise rollback only on disposable data. Revisions 0001 through 0003 are unchanged.

For an independent SQLite smoke run from backend, leave port 8001 free. This uses a temporary directory and isolated settings.

~~~powershell
& $py -I -B scripts/verify_s3.py --sqlite
~~~

## S3 asset reads and partial S2 scope

Sign in through POST /api/v1/auth/login with your email and password. Retain the HttpOnly cmms_session cookie with credentials enabled or present a valid Bearer access token. Complete any required change through POST /api/v1/auth/change-password. The seeded plant_admin account plantadmin@plantguard.io starts on MAIN with a random password. An admin can issue a temporary password via POST /api/v1/users/{user_id}/reset-password and deliver it privately. Never log credentials or session headers.

All four roles can use these GET paths relative to /api/v1. Admin sees the current organization. Plant admins, technicians and approvers default to their assigned plant. A different requested plant or missing assignment returns 403. Missing authentication returns 401. Unknown or foreign-organization asset IDs and unknown components return 404. Invalid query values such as page zero return 422. A malformed hierarchy produces a generic 500. Asset changes, tag checks and user management remain admin-only. Full S2 management permissions and the complete route permission matrix are deferred.

| Path | Result |
| --- | --- |
| /assets | items, total, page and page_size |
| /assets/{asset_id} | Asset metadata, type, specifications, parts, metrics, rules and document metadata |
| /assets/{asset_id}/components | Flat items and nested tree |
| /assets/{asset_id}/components/{component_id} | One type-specific part with linked rules and documents |

**Pragathi** Start with GET /api/v1/assets?q=NIS&model_key=nis_50_32_160&page=1&page_size=20. Search matches literal substrings of name, tag or serial number without case sensitivity. Combine plant_id, asset_type_id, model_key and status (active or inactive). Pages start at 1 and size is 1 through 100. Use sort=name for ascending names or the default created_at for newest first. Follow the returned id to detail and render the tree using component_id. Handle empty lists separately from access errors. Show these labels based on geometry_is_illustrative and is_demo respectively.

- "Illustrative demo geometry - not engineering CAD"
- "Demo data — not live plant telemetry"

**Khushi** Use asset.id for the installation and asset_type_id for the catalog. Preserve the exact manifest component_id string, for example pumpVolute, alongside the asset ID. Component IDs can recur across models. Resolve the authorized organization and plant with app.security.resolve_scoped_plant_id and validate the asset before retrieving knowledge. Carry these IDs into Copilot context and scope document links to the authorized plant, asset and type. Retrieval, ingestion and Copilot generation are deferred.

The generated [OpenAPI subset](../.planning/contracts/openapi-assets.json) includes only the four GET operations and their dependencies. From backend with local settings and the default cookie name, regenerate with the command below. The suite checks equality with FastAPI output.

~~~powershell
& $py -m scripts.export_assets
~~~
