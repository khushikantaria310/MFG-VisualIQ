# S8 foundation verification and combined S6/S7/S8 handoff

Shaman - feat/shaman - 2027-01-02 - **S8 technical verification passed.** Tracker status remains in progress until a verified merge into `main`. Integrated through K8 and P7, including the Windows SQLite cleanup in `741578c`. P8 release E2E remains with Pragathi.

## Sponsor KT extension after the integrated baseline

See [KT completion and handoff](../PR-KT-COMPLETION.md) for the G01–G15 evidence, file map, reproduction commands, role matrix and seven browser journeys. This is a local extension of `40f8460` on `feat/shaman`. Pragathi retains P8 ownership.

| Check | Current verification |
|---|---|
| Disposable SQLite | PASS 164/164 active tests in 151.88 s with one Starlette TestClient deprecation warning. Five new KT tests exercise graph and relationship integrity, duplicate registration, competing decisions, alert links and paged queues. |
| Migration and API | PASS single head `0006_knowledge_contract_fields`, fresh migration, ORM comparison, repeated seed with 9 + 4 + 6 parts, scoped dashboard, manual HTTP lifecycle and live OpenAPI checks. The work-order export includes the optional queue and Expected-Status parameters. Ruff and pip check passed. |
| Health and dashboard | PASS SQLite, sqlite_numpy, port 8000. Dashboard median 11.19 ms, p95 12.13 ms, maximum 14.25 ms. |
| K8 | PASS 8/8 with five answers and three abstentions. Four quality metrics of 1.0 and no created work orders. |
| Frontend | PASS 123/123 in 17 Vitest files, TypeScript, ESLint, production build and task tracker verification. The viewer chunk remains over Vite's warning threshold. |
| Chrome | PASS authenticated journeys A–G and the existing asset suite. All six requested widths passed. Both browser scripts confirmed preview shutdown and cleanup after the Windows fixture correction. Screenshots stay outside Git. |
| PostgreSQL 17 after KT | PASS. Shaman confirmed 164/164 tests on the host in 133.67 seconds with 1 warning. Fresh migrations through `0006_knowledge_contract_fields`, ORM compatibility, repeated seeding and all 19 components passed. |
| PostgreSQL health and HTTP | PASS with `postgres_numpy`. API schema, scoped dashboard and HTTP lifecycle passed. Dashboard median 17.22 ms, P95 18.07 ms, maximum 19.14 ms. |
| Development and cleanup | PASS. The development database was already at `0006_knowledge_contract_fields`. No changes were required. Temporary schema and credential cleanup passed. |

To reproduce the PostgreSQL checks in a fresh PowerShell session at the repository root, run `powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1` and supply the password only at the secure prompt. The default wrapper uses disposable schemas in `plantguard_test` and checks the development revision read-only. No development upgrade is part of this extension.

## Historical integrated verification before KT

**Host evidence supplied by Shaman.** PostgreSQL 17 passed 159/159 active tests. The dashboard median was 17.54 ms, p95 was 23.30 ms and maximum was 23.76 ms. Fresh migrations through `0006_knowledge_contract_fields`, idempotent seeds, all 19 components, PostgreSQL HTTP lifecycle and health passed. The corresponding SQLite baseline passed 159/159. These numbers predate all KT changes.

Run from the repository root with the existing virtual environment and Chrome setup.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1 -SQLite
npm.cmd test -- --run
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
node scripts/verify-assets.mjs
Set-Location backend
.venv/Scripts/python.exe -m pytest -q tests/test_s8_verifier.py --tb=short --show-capture=no
.venv/Scripts/python.exe -m scripts.eval_rag
.venv/Scripts/python.exe -m alembic history
Set-Location ..
node scripts/task-tracker.mjs sync
node scripts/task-tracker.mjs verify
~~~

Condensed output from the integrated runs

~~~text
159 passed, 1 warning in 195.57s (0:03:15)
PASS regression, graph, Ruff, pip and API artifacts
PASS fresh migration, ORM, repeated seed {'MACHINE2034': 6, 'NIS-01': 9, 'PUMP-1': 4}
PASS API schema, scoped dashboard and manual HTTP lifecycle
PASS S8 host checks
11 passed, 1 warning in 8.05s
s6_work_order_drafts -> 0006_knowledge_contract_fields (head), Add knowledge contract fields and deterministic chunk ordering.
PASS K8 golden RAG evaluation (8 cases)
Test Files  15 passed (15)
Tests  106 passed (106)
PASS Vite live adapter
PASS agent trace
NIS viewport 390 { width: 390, outside: [] }
Task tracker OK.
~~~

- SQLite passed all active tests including authentication, four-role isolation, maintenance, dashboard, K1 contracts, ingestion, retrieval, Knowledge Hub, Copilot, agent traces and K8. One Starlette TestClient deprecation warning. Health returned ok on port 8000. Dashboard median, p95 and maximum were 10.69, 11.37 and 11.84 ms. Live asset, work-order and dashboard OpenAPI checks passed.
- The 11 verifier tests are included in 159. The seven new cases cover populated 0005 and S6 upgrades, head validation, unexpected revision, cancellation, revision drift and read-only mode. SQLite fixtures use real Alembic migrations with simulated host identity and backup, local row comparisons and no PostgreSQL locks. Host-only safeguards still require host verification.
- K8 answered five cases and abstained on three. Citation correctness, expected source hit rate, abstention and agent trace pass rate were each 1.0. Zero work orders created.
- Vitest includes P7 integration and Maintenance handoffs. Typecheck, ESLint and production build exited 0. Vite reported large chunks and plugin timing.
- **Chrome mobile recheck.** The empty message in `LiveStreamBar` had 26 px available at 390 px. The word “received” needed 44 px and reached x=392.73. Mobile flex sizing now lets the message move to a new row. Desktop retains `sm:flex-1`. No overflow masking. All four roles selected Impeller successfully. Picking, orbit, explode, isolation, tabs, three models and live telemetry ran. Overview, Asset Studio, Knowledge Hub, Manufacturing Copilot, Maintenance Center, Integrations and Settings/About rendered. A real Copilot request displayed its trace timeline.
- `node scripts/verify-assets.mjs` checks NIS detail after tab switching. Viewport/document scroll widths in CSS pixels were 320/320, 375/375, 390/390, 768/768 and 1440/1440. The test checks horizontal bounds of visible links, buttons, inputs, summaries and canvas, and exercises explode, Impeller selection, isolate, exit and reset at each size.
- After the fix, `npm.cmd test -- src/app/AppShell.test.tsx src/app/P7Integration.test.tsx src/pages/Assets.test.tsx src/components/MachineViewer.test.tsx` passed 23/23 tests across four files. Typecheck, lint and build above passed again. The large chunk warning remains.
- **PostgreSQL 17 baseline confirmed later by the host.** See the 159-test results above. The separate post-KT results appear in the current verification table.

## Historical KT gaps before the extension

These ratings combine the [original API checklist](PR-S6-S7.md) with the merged UI. Verified means active backend and UI tests at their respective boundaries. Vitest uses fixture responses. Release browser journeys remain separate.

| ID | Classification | Integrated evidence and remaining UI |
|---|---|---|
| G01 | Partially implemented | Role navigation and workspace links exist. No administration workspace for managing master data. |
| G02 | Partially implemented | Knowledge Hub supports scoped plant documents. Admin plant creation and editing are absent. |
| G03 | Partially implemented | Catalog selection, component hierarchy and scoped manuals exist. No machine type or subcomponent editor. |
| G04 | Backend only | Missing asset registration, plant/type selectors for registration and tag availability check. Studio handles intake jobs. |
| G05 | Partially implemented | Explorer displays rules. No multi-condition editor or enable/disable controls. |
| G06 | Backend only | No emergency SLA selector for 1-4 hours. |
| G07 | Partially implemented | Overview shows alert totals and live events. No inspection queue with conversion and dismissal actions. |
| G08 | Partially implemented | Technician CTA opens Maintenance. The default root still renders Overview. |
| G09 | Partially implemented | Claim/start exists. No separate assigned/available queues or automatic refresh after a rejected claim. |
| G10 | Fully implemented and verified | Technician start, repair notes, multipart evidence and scoped downloads covered by Maintenance tests and API lifecycle. |
| G11 | Fully implemented and verified | QA submission validates notes and accepts evidence. API tests cover held resubmission. |
| G12 | Partially implemented | Pending approval link, status filters, comments, approval and rejection exist. No dedicated paired approval and QA queues. |
| G13 | Fully implemented and verified | Work-order detail combines notes, history and evidence links. |
| G14 | Fully implemented and verified | Hold requires a reason, displayed in detail. Role and state checks govern resumption. |
| G15 | Fully implemented and verified | Close after QA records separate notes, confirms success and protects terminal orders. |

Sources include `src/App.tsx`, `src/api/auth.ts`, `src/api/maintenance.ts`, the page tests, `src/components/maintenance/`, and `src/app/P7Integration.test.tsx`. No teammate-owned UI changes.

## PR #7 historical baseline (2026-12-31)

The following matrix and output describe the earlier foundation run only. The integrated results above supersede it.

### Acceptance matrix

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
| S8 | BLOCKED | SQLite, PostgreSQL 17, browser and tool gates passed. Historical run before K2 |

### Reproduce from repository root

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

## Historical database evidence and safeguards

One linear head, 0001_initial -> 0002_plant_asset_documents -> 0003_full_platform_schema -> 0004_plant_admin_and_scope -> 0005_asset_component_metadata -> s6_work_order_drafts -> 0006_knowledge_contract_fields. No historical revision edits. SQLite tested empty migration, populated predecessor upgrades, disposable downgrades, column parity across 17 ORM tables, legacy alert, order and audit links, evidence and old QA text, telemetry source defaults and nullable creator FK. Two demo seeds produced identical rows and unique business keys. Total components 19.

Normal PG mode pins the project cluster D:\ganesh_project\postgres_visualiq and checks PostgreSQL 17, IP, port, database, user and schema. Existing test fixtures use generated test_ schemas in plantguard_test. The verifier creates a separate s8_ schema for migration, repeated seed and API checks and verifies removal in finally. Revision 0003 selects the available vector extension or JSON branch. The verifier checks the installed type, mode and 768-value round trip. The other branch requires an appropriately configured test server. Development access uses a read-only transaction for identity and revision.

### Optional development upgrade only

**Development revision check passed.** The post-KT host run confirmed that `mfg_visualiq` on 127.0.0.1 port 5433 was already at `0006_knowledge_contract_fields`. No upgrade is required. The procedure below applies only to older installations.

Only if the host reports 0005 or S6 and the operator wants the upgrade, stop application writers and run the following separately from the repository root.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1 -UpgradeDevelopment
~~~

The mode rejects unexpected ancestry or changed S6 or 0006 source. It inventories public tables and fingerprints original column values including IDs and foreign keys. It exports a consistent snapshot to a unique external custom pg_dump archive under %LOCALAPPDATA%\VisualIQ\Backups, checks table data and full pg_restore decoding, then records SHA-256. Inspect the displayed plan before typing `UPGRADE mfg_visualiq`. From 0005 Alembic applies S6 then 0006. From S6 it applies only 0006. The helper checks the archive again, locks tables, rechecks identity and data and verifies preservation, defaults, schema and health before committing. The locked revision must equal the captured starting revision. Only a 0005 start requires telemetry defaults on all prior orders. Existing S6 fields including manual sources and QA notes participate in the full original-column fingerprint. Newly added document fields must be null on historical rows. At 0006 either mode validates schema, both user relationships, the unique chunk index and health without backup or migration. No reseed or automatic restore. Preserve the verified archive if a check fails. The opt-in path checks the health handler in the transaction without starting a scheduler against development.

## Historical S6 and S7 evidence

- PASS simulation, history, replay, step, injected faults, finite asset-specific CSV/JSON metrics, all/any conditions, part and threshold rejection, rule switches, cooldown, scheduled jobs and fast-forward. Emergency 1-4 hours defaults to four. Warning 1-72 hours defaults to 24 with a separate 24-hour SLA. Inspection conversion is manual and retry-safe.
- PASS canonical list/create/detail/edit/submit/approve/reject/history/evidence and preserved workspaces. The Uvicorn run created and edited a manual draft, submitted, fast-forwarded without approval, approved, claimed, saved repairs, uploaded and downloaded evidence, submitted QA, held, resubmitted, closed and checked history. Tests add rejection, dismissal, no manual alerts, held approval guards, race cases, terminal denials, independent human notes, invalid and oversized uploads, cleanup and scoped downloads. All three (db, wo) hook stubs remain callable.
- PASS all four type/payload events in backend tests including persistence ordering and scope checks. Chrome observed telemetry_point through the real Vite proxy with the session cookie. The other three were tested separately at backend and adapter boundaries. In-memory delivery and replay remain single-process.
- PASS dashboard SQL comparison for all nine seeded counts and grouped plant work orders. Four roles, admin filtering, missing assignment, foreign scope, 401/403/422, empty buckets, latest eight authorized entries, redaction, /assets, /knowledge and /studio actions and empty recent_runs covered. Swagger and live OpenAPI matched the published operations. Regeneration left all three contract files unchanged.
- PASS authenticated admin GET /api/v1/dashboard on disposable file SQLite through loopback Uvicorn. Five warm-ups, 30 sequential requests using one HTTP client, perf_counter including JSON decode, nearest-rank P95. Four active users, two plants, three types, three assets, seven active rules, zero documents, open alerts, open orders and pending approvals. Median 11.25 ms, P95 12.77 ms, maximum 13.48 ms. Port fallback repeat 13.52 / 14.72 / 14.89 ms. These observations do not establish a loaded-service guarantee.

### Corrections

Duplicate CSV headers returned HTTP 200 in the initial regression. Dictionary parsing discarded earlier values, JSON had the same ambiguity and float conversion accepted booleans. The upload parser now rejects all three with 422 and retains valid CSV/JSON support. The browser fixture disabled lifespan, so the WebSocket manager never received the event loop. Enabling normal startup made the browser delivery check pass. A new rule test initially expected 422 for a foreign component. The existing endpoint explicitly returns 400 invalid_part and the test now checks both fields.

## Historical KT backend assessment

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
