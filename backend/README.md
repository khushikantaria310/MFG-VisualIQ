# MFG VisualIQ backend · S1, S2 and S3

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
- SQLAlchemy models are re-exported by app.models. Domain modules share Base and use type-only imports for cross-module relationships. Revisions 0001 through 0003 retain their original IDs and links. Revision 0003 checks server vector availability and may require CREATE EXTENSION privileges. When vector is available, the migration and ORM call vector_type. This uses the optional pgvector adapter when installed and otherwise emits native VECTOR(768) through SQLAlchemy. This avoids an unavailable Python import while retaining the HNSW index. The original JSON branch remains for servers without vector. S1 and S3 verified PostgreSQL with JSON fallback.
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

The 36 S1 cases include 14 active original tests. Two role/quota cases now exercise the revised access contract. The merged S1 and S3 baseline has 59 cases. Full S2 adds 21 cases. tests/deferred_khushi preserves the Ollama startup test and both Phase E tests outside normal collection. tests/test_s1_foundation.py adds S1 regressions. The workflow test also checks nullable summaries and QA notes. Starlette may warn about the approved httpx TestClient dependency.

SQLite tests use temporary files and a test-only signing key. They override inherited database URLs before importing the app. Only isolated fixtures use create_all. The PostgreSQL test fixture requires TEST_USE_POSTGRES=1 and the exact password-free --disposable-postgres URL supplied by the verifier. It checks server identity before creating a unique schema for each test. Cleanup drops only that generated schema. Production database settings remain configurable.

## S2 role and plant access

Org means all authorized plants in the current organization. Own means the signed-in user's assigned plant. Catalog documents include type and part documents shared within the organization. Plant admins can read the organization catalog, with installed asset counts limited to their plant. Asset tags are unique across the organization. Check-tag reports only the normalized input and availability. An excluded asset must itself be accessible.

| Endpoint group under /api/v1 | admin | plant_admin | technician | approver |
| --- | --- | --- | --- | --- |
| Auth sessions, refresh, password changes | Yes | Yes | Yes | Yes |
| Users, password reset and activation | Org | Own technicians and approvers | Deny | Deny |
| Plans and organization settings | Yes | Deny | Deny | Deny |
| Plants and overview | Org | Own reads | Own overview | Own overview |
| Asset types, models, labels and metrics | Org | Org reads | Deny | Deny |
| Assets and components | Org | Own | Own | Own |
| Asset writes and check-tag | Org | Own | Deny | Deny |
| Rule management | Org | Own | Deny | Deny |
| Dashboard | Org | Own | Own | Own |
| Audit log and command center | Org | Own | Deny | Deny |
| Telemetry reads and fast-forward | Org | Own | Own | Own |
| Telemetry step and fault injection | Org | Own | Own | Deny |
| Telemetry upload | Org | Own | Deny | Deny |
| Alerts, raise work order and dismiss | Org | Own | Own | Own |
| /approver/* | Deny | Deny | Deny | Own |
| /technician/* | Deny | Deny | Own | Deny |
| Document lists and downloads | Org | Own + catalog | Own + catalog | Own + catalog |
| Document upload and deletion | Org | Own plant and asset only | Deny | Deny |
| Linked work-order evidence download | Org | Own | Own | Own |
| AI status | Yes | Deny | Deny | Deny |
| Live WebSocket events | Org | Own | Own | Own |

Use app.security.get_current_user for session identity and require_roles, require_manager, require_admin or require_any_role for protected routes. These dependencies enforce active accounts, supported roles, assignment validity and the password-change gate. Public signup after initial admin provisioning creates only inactive technicians when enabled. Role checks use the current database account.

- **Khushi** Apply resolve_scoped_plant_id before counting, sorting or paginating. Resolve item IDs inside the user's organization first, then apply enforce_plant_scope. Use scoped_asset for asset IDs and app.scope.visible_documents for inherited plant, machine and catalog documents. Validate parent links for knowledge and trace records independently of client IDs.
- **Pragathi** Use GET /api/v1/auth/me for role and plant_id. Omit plant_id to use the default scope. Show only permitted actions. A missing assignment or another plant returns HTTP 403 with `{"code":"forbidden_plant","message":"You do not have permission to access another plant."}`. Missing authentication returns 401, denied roles return 403 forbidden and inaccessible foreign items return 404. Invalid user assignments return 422 validation_error. An admin can repair missing assignments.
- Audit views exclude unassigned activity for scoped users. Fast-forward processes only eligible work-order IDs. The separate scheduled tick still handles all tenants. Live events retain the type and payload envelope. Connections are rechecked before delivery and plant users receive no events without a plant.

## Verify S1 through S8 on Windows

Use Windows PowerShell 5.1 from the repository root. Run each database independently.

```powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1 -SQLite
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1
```

The second command prompts privately for local PostgreSQL 17 credentials. It tests only isolated schemas in plantguard_test on 127.0.0.1 port 5433 and reads the development revision. Both modes run Ruff, pip check, Alembic heads/history, OpenAPI checks, pytest, fresh migration, base seed and two demo seeds, health and authenticated HTTP on port 8000 or 8001. The current head is `0006_knowledge_contract_fields` after `s6_work_order_drafts`. At head the verifier also checks development schema and health read-only. See [S8](PR-S8.md) for exact commands, limitations and the separately confirmed upgrade procedure. Earlier milestone scripts pin older revisions.

## Historical S2 verification

This procedure applied to the S2 checkout and its 0005 database only.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s2.ps1
~~~

Use the masked prompt. The script requires Windows PowerShell 5.1, listener inspection and the backend virtual environment. It restricts its temporary PGPASSFILE to the current account and removes it on exit. The only supported host is PostgreSQL 17.12 at 127.0.0.1 port 5433, role postgres, data directory D:\ganesh_project\postgres_visualiq.

The verifier reads the revision and compares server-side fingerprints for all 17 tables in mfg_visualiq before and after testing. Keep other writers idle so the comparison is meaningful. It neither migrates nor seeds development. Both test URL variables target plantguard_test. The test database must have no user objects or extra schemas. The fixture creates and removes unique schemas, and the wrapper checks cleanup even after a test failure. If unexpected objects remain, inspect them before retrying. The verifier performs no database reset.

The HTTP test uses isolated fixture data, a loopback socket and the real application routes with the background scheduler disabled. The wrapper chooses free port 8000 or 8001 and leaves existing processes alone. For an offline check from backend with 8001 free, run `& $py -I -B scripts/verify_s2.py --sqlite`. Regular pytest uses an ephemeral port by default.

Revision 0004 backfilled only unambiguous MAIN assignments. Revision 0005 was the S2 head. The S1 and S3 host verification used the PostgreSQL JSON fallback. Native pgvector is optional.

## S3 asset reads

Sign in through POST /api/v1/auth/login with your email and password. Retain the HttpOnly cmms_session cookie with credentials enabled or present a valid Bearer access token. Complete any required change through POST /api/v1/auth/change-password. The seeded plant_admin account plantadmin@plantguard.io starts on MAIN with a random password. An admin can issue a temporary password via POST /api/v1/users/{user_id}/reset-password and deliver it privately. Never log credentials or session headers.

All four roles can use these GET paths relative to /api/v1. Admin sees the current organization. Plant admins, technicians and approvers default to their assigned plant. A different requested plant or missing assignment returns 403. Missing authentication returns 401. Unknown or foreign-organization asset IDs and unknown components return 404. Invalid query values such as page zero return 422. A malformed hierarchy produces a generic 500. S2 extends scoped asset changes, tag checks and limited user management to plant admins.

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

## K8 golden RAG evaluation

Run the evaluation on an isolated temporary SQLite database (no development database or cloud keys required):

~~~powershell
Set-Location backend
& $py -m scripts.eval_rag --report .\rag-eval-report.json
~~~

The script prints per-case PASS/FAIL lines, scores citation correctness, expected source hits, abstention, and bounded agent-trace checks, and exits non-zero on any regression. Current synthetic demo corpus result: 8/8 cases, all metrics 1.0, zero work orders created.
