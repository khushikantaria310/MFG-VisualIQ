# S8 foundation verification and combined S6/S7/S8 handoff

Shaman, feat/shaman, 2026-12-31. Ready for code review. **BLOCKED for final integration** until the stable K2 integration recheck. No development changes, push or PR.

## Acceptance matrix

The PASS rows cover SQLite, host-confirmed PostgreSQL 17, frontend and local HTTP checks. Development migration status is tracked separately.

| Task | Status | Evidence |
|---|---|---|
| S1 | PASS | Fresh Alembic initialization, CLI seeds, normal Uvicorn startup, JWT/key and refresh tests, CORS, safe errors, pip check, no Docker or Azure credentials needed |
| S2 | PASS | test_s2_matrix and test_s2_scope cover four-role reads and mutations, assignment and promotion, anonymous and foreign access, live session revocation, plant isolation and evidence |
| S3 | PASS | Four asset GETs, filters, paging, component hierarchy and metadata, manuals and rules, seed uniqueness and OpenAPI |
| S4 | PASS | Both original GLBs and procedural mixer, NIS internals, manifest IDs, selection priority, hide/isolate/explode, WebGL fallback, maximum observed 84 of 95 draw calls |
| S5 | PASS | List and detail navigation, authenticated search and filters, synchronized tree selection, tabs, late responses, offline and empty states, four-role Chrome and viewport checks |
| S6 | PASS | Phase C/D, S2 and S6 tests, live HTTP lifecycle and typed adapter. Consumer screens remain pending |
| S7 | PASS | Nine sections, independent SQL, scoped activity, Swagger, health and loopback latency |
| S8 | BLOCKED | SQLite, PostgreSQL 17, browser and tool gates passed. Recheck after K2 stabilizes |

## Reproduce from repository root

Use Windows PowerShell 5.1 and the existing backend virtual environment. The two database commands are independent. Run one at a time.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1 -SQLite
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1
~~~

The first command ran locally. Shaman confirmed the second on the host. Enter the postgres password privately when prompted. The verifier reserves an owner-only temporary pgpass file, clears the BSTR and byte buffer, disposes the secure input and removes the file in finally. Use powershell.exe for the Windows ACL constructor. No credentials in command arguments. The verifier binds loopback port 8000 or 8001 and shuts down only its own server. Keep the machine idle for timing.

Executed frontend and standalone checks, with condensed output below. Chrome uses installed Playwright from the read-only sibling project. The build runs tsc --noEmit and vite build.

~~~powershell
npm.cmd run test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
node scripts/verify-assets.mjs
Set-Location backend
$py = '.\.venv\Scripts\python.exe'
& $py -m py_compile scripts/verify_s8.py
& $py -m ruff check .
& $py -m pip check
& $py -m alembic heads
& $py -m alembic history
$env:DEV_MODE='true'
$env:DATABASE_URL='sqlite:///:memory:'
$env:POSTGRES_URL=''
& $py -m scripts.export_assets
& $py -m scripts.export_s6_s7
& $py -m scripts.export_s6_s7 --check
Set-Location ..
~~~

For direct SQLite test diagnostics from backend use `$env:TEST_USE_POSTGRES='0'` and `& $py -m pytest -q --tb=short --show-capture=no`. The verifier runs `python -m pytest -q --tb=no --show-capture=no` and uses the existing explicit --disposable-postgres target only in PG mode. It runs Alembic upgrade via the Python API, then `python -m app.seed` and `python -m app.seed --demo` twice inside a new disposable database or schema. Ordinary API fixtures also use ORM-created tables. Migrated databases are checked separately.

~~~text
122 passed, 1 warning in 108.65s (0:01:48)
All checks passed!
No broken requirements found.
s6_work_order_drafts (head)
PASS 4 GET operations, 13 schemas
PASS work-orders 8 paths
PASS dashboard 1 paths
PASS fresh migration, ORM, repeated seed {'MACHINE2034': 6, 'NIS-01': 9, 'PUMP-1': 4}
PASS port 8000 {'status': 'ok', 'version': '1.0.0', 'database': 'sqlite', 'vector_mode': 'sqlite_numpy'}
PASS API schema, scoped dashboard and manual HTTP lifecycle
PASS S8 host checks
Test Files  7 passed (7)
Tests  45 passed (45)
PASS Vite live adapter
~~~

- SQLite PASS 122/122 active. Original S1 baseline 14 of 17, 3 deferred. The same three AI/Ollama cases remain in tests/deferred_khushi outside collection. Starlette warns about its httpx TestClient integration. No active cases disabled.
- Frontend PASS 45/45 including five adapter cases. Typecheck, ESLint and production build returned 0. Vite warned about chunks above 500 kB and plugin timing. Chrome with SwiftShader exercised all four roles and checked overflow down to 390 px. Peak calls were 84 NIS, 59 CHLF and 51 mixer. This measures draw calls, not hardware FPS.
- PostgreSQL 17 PASS 122/122 active tests on the host. Fresh migrations, repeated seeds, all 19 components, PostgreSQL health, scoped dashboard and manual HTTP lifecycle passed. Temporary schema and credential cleanup passed. Dashboard median 17.2 ms, P95 22.1 ms, maximum 22.48 ms, all below 50 ms. The host report did not specify the vector mode.
- Script checks PASS for parsing, Python compilation, invalid private input cleanup in PowerShell 5.1, wrong identity, unexpected ancestry, supplied Alembic connection and fallback binding. A second disposable smoke run held port 8000, verified HTTP on 8001 and confirmed the original listener remained open. The final embedding round trip ran in that smoke check. The Python environment has no NumPy package. The mode label describes the JSON storage fallback. Numerical AI retrieval was NOT RUN.

## Database evidence and safeguards

One linear head, 0001_initial -> 0002_plant_asset_documents -> 0003_full_platform_schema -> 0004_plant_admin_and_scope -> 0005_asset_component_metadata -> s6_work_order_drafts. No historical revision edits. SQLite tested empty migration, populated predecessor upgrades, disposable downgrades, column parity across 17 ORM tables, legacy alert, order and audit links, evidence and old QA text, telemetry source defaults and nullable creator FK. Two demo seeds produced identical rows and unique business keys. Total components 19.

Normal PG mode pins the project cluster D:\ganesh_project\postgres_visualiq and checks PostgreSQL 17, IP, port, database, user and schema. Existing test fixtures use generated test_ schemas in plantguard_test. The verifier creates a separate s8_ schema for migration, repeated seed and API checks and verifies removal in finally. Revision 0003 selects the available vector extension or JSON branch. The verifier checks the installed type, mode and 768-value round trip. The other branch requires an appropriately configured test server. Development access uses a read-only transaction for identity and revision.

### Optional development upgrade only

**Development revision check BLOCKED.** The read-only connection to `mfg_visualiq` on 127.0.0.1 port 5433 required a private password. The isolated host results do not establish the current development revision. No upgrade was attempted during this documentation update.

Only if the host reports 0005 and the operator wants the upgrade, stop application writers and run the following separately from the repository root.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1 -UpgradeDevelopment
~~~

The mode rejects unexpected ancestry or changed S6 source. It inventories public tables and fingerprints original column values including IDs and foreign keys. It exports a consistent snapshot to a unique external custom pg_dump archive under %LOCALAPPDATA%\VisualIQ\Backups, checks table data and full pg_restore decoding, then records SHA-256. Inspect the displayed plan before typing `UPGRADE mfg_visualiq`. Only the reviewed S6 revision can run. The helper checks the archive again, locks tables, rechecks identity and data and verifies preservation, defaults, schema and health before committing. A repeat at S6 validates schema and health without writes. No reseed or automatic restore. Preserve the verified archive if a check fails. The opt-in path checks the health handler in the transaction without starting a scheduler against development.

## S6 and S7 evidence

- PASS simulation, history, replay, step, injected faults, finite asset-specific CSV/JSON metrics, all/any conditions, part and threshold rejection, rule switches, cooldown, scheduled jobs and fast-forward. Emergency 1-4 hours defaults to four. Warning 1-72 hours defaults to 24 with a separate 24-hour SLA. Inspection conversion is manual and retry-safe.
- PASS canonical list/create/detail/edit/submit/approve/reject/history/evidence and preserved workspaces. The Uvicorn run created and edited a manual draft, submitted, fast-forwarded without approval, approved, claimed, saved repairs, uploaded and downloaded evidence, submitted QA, held, resubmitted, closed and checked history. Tests add rejection, dismissal, no manual alerts, held approval guards, race cases, terminal denials, independent human notes, invalid and oversized uploads, cleanup and scoped downloads. All three (db, wo) hook stubs remain callable.
- PASS all four type/payload events in backend tests including persistence ordering and scope checks. Chrome observed telemetry_point through the real Vite proxy with the session cookie. The other three were tested separately at backend and adapter boundaries. In-memory delivery and replay remain single-process.
- PASS dashboard SQL comparison for all nine seeded counts and grouped plant work orders. Four roles, admin filtering, missing assignment, foreign scope, 401/403/422, empty buckets, latest eight authorized entries, redaction, /assets, /knowledge and /studio actions and empty recent_runs covered. Swagger and live OpenAPI matched the published operations. Regeneration left all three contract files unchanged.
- PASS authenticated admin GET /api/v1/dashboard on disposable file SQLite through loopback Uvicorn. Five warm-ups, 30 sequential requests using one HTTP client, perf_counter including JSON decode, nearest-rank P95. Four active users, two plants, three types, three assets, seven active rules, zero documents, open alerts, open orders and pending approvals. Median 11.25 ms, P95 12.77 ms, maximum 13.48 ms. Port fallback repeat 13.52 / 14.72 / 14.89 ms. These observations do not establish a loaded-service guarantee.

### Corrections

Duplicate CSV headers returned HTTP 200 in the initial regression. Dictionary parsing discarded earlier values, JSON had the same ambiguity and float conversion accepted booleans. The upload parser now rejects all three with 422 and retains valid CSV/JSON support. The browser fixture disabled lifespan, so the WebSocket manager never received the event loop. Enabling normal startup made the browser delivery check pass. A new rule test initially expected 422 for a foreign component. The existing endpoint explicitly returns 400 invalid_part and the test now checks both fields.

## KT backend assessment

Each PASS concerns backend coverage only. See [S6/S7](PR-S6-S7.md) for route payloads and individual test names. A, P, T and R mean Admin, Plant Admin, Technician and Approver. Scope is organization for A and assigned plant for others.

| Gap | Status | Verified boundary |
|---|---|---|
| G01 | PASS | auth/me and management reads A/P, privileged writes restricted |
| G02 | PASS | plants A writes, plant documents A/own P |
| G03 | PASS | asset-types, parts and manuals A manages, P reads, authorized scoped downloads |
| G04 | PASS | assets and check-tag A/P |
| G05 | PASS | rules and conditions A/P |
| G06 | PASS | rules SLA bounds and defaults A/P |
| G07 | PASS | alerts, conversion and dismissal all scoped roles |
| G08 | PASS | technician/workspace and identity T |
| G09 | PASS | assigned/available lists and atomic start T |
| G10 | PASS | repair and evidence assigned or claiming T, eligible draft managers |
| G11 | PASS | submit-qa T |
| G12 | PASS | approver/queues and decisions R |
| G13 | PASS | authorized evidence and chronological history including R |
| G14 | PASS | hold with nonblank reason R, guarded resumption |
| G15 | PASS | qa-close R, terminal protection |

## Proposed combined PR description

**S6/S7/S8 - scoped maintenance, Overview API and repeatable foundation verification**

Extends work-order persistence, workflows, evidence and escalation, adds typed live events, Vite forwarding, scoped dashboard metrics and generated API subsets. Includes backend migration/config, models, routers, services, scripts, tests, browser verification and handoff docs. Use `git diff --name-only origin/main...HEAD` for the file inventory. S1-S5, P1 and K1 retained. Fetch found no incoming main commits beyond 80ebc8d. No divergence or merge was needed.

- P2 renders the nine sections, demo notice and empty states. P4 reviews draft fields, manual source, queues, attachments, history and QA. P7 owns navigation, technician landing, management placement, session-bound subscriptions and visible demo labels. These journeys are NOT RUN.
- Tracker lists K2 as unstarted. PR-PLAN sequence step 3 requires stable S6/S7 and K2. Re-fetch before merge, coordinate any sibling migration with Khushi, recheck one head, review the pinned verifier and migration expectations, rerun both databases and frontend gates, and recheck document scoping, ingestion hooks and dashboard totals. K7 owns real scoped run persistence and AI hooks. P8/K8 release journeys and golden-question evaluation remain NOT RUN.
- Code review can proceed with the K2 recheck and frontend handoffs pending. Do not claim cross-team release completion.
