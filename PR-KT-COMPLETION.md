# MFG VisualIQ sponsor KT completion

Shaman (shaman177) · `feat/shaman` · S8 extension · 2027-01-02

The sponsor workflow starts with registering equipment, continues through monitored conditions and inspection, and ends with technician evidence and human QA. This branch extends the integrated S1–S7, K1–K8 and P1–P7 baseline at `40f8460`. The changes are local. Pragathi owns P8 and release acceptance.

## Acceptance

**S8 technical verification passed.** The POC acceptance evidence combines the SQLite and PostgreSQL 17 backend suites with frontend and Chrome checks against disposable SQLite. The 159-test PostgreSQL baseline predates KT. The tracker keeps S8 in progress until a verified merge into `main`.

| ID | Result | Evidence |
|---|---|---|
| G01 | FULLY IMPLEMENTED AND VERIFIED | Protected Administration navigation and direct URLs, five sections, four roles, mobile drawer and session recovery. A, F |
| G02 | FULLY IMPLEMENTED AND VERIFIED | Plant register, create/edit and state controls, linked equipment and scoped ingestion. The uploaded Markdown guide remained indexed after reload. A |
| G03 | FULLY IMPLEMENTED AND VERIFIED | Manifest-backed type and metric editor, fixed model identities, hierarchy validation, component selection, isolation and metadata persistence. A, asset suite |
| G04 | FULLY IMPLEMENTED AND VERIFIED | Duplicate check, concurrent registration, scoped creation, inherited location, Explorer, real model and reload. A, F |
| G05 | FULLY IMPLEMENTED AND VERIFIED | Rule register and actions, six operators, AND/OR, duration, range checks and summaries. Browser saved two-condition AND rules. Vitest exercised OR. A–D |
| G06 | FULLY IMPLEMENTED AND VERIFIED | Custom emergency and warning times, fixed post-approval deadline, alert-only tier. B–D |
| G07 | FULLY IMPLEMENTED AND VERIFIED | Shared alert filters, captured measurements, equipment links, conversion, persistent order link, idempotent retry and separate dismissal. D |
| G08 | FULLY IMPLEMENTED AND VERIFIED | Explicit technician login at root selects assigned work. Refresh and direct destinations stay in place. C, F, G |
| G09 | FULLY IMPLEMENTED AND VERIFIED | Assigned, available, in progress, QA, hold and history with server filtering before pagination. C, E |
| G10 | FULLY IMPLEMENTED AND VERIFIED | Rechecked technician claim, saved repair notes, valid PNG and authenticated byte-for-byte download. C |
| G11 | FULLY IMPLEMENTED AND VERIFIED | Rechecked multipart QA submission and persisted SUBMITTED_QA. C, E |
| G12 | FULLY IMPLEMENTED AND VERIFIED | Pending, QA, hold and combined terminal queues, decisions and stale-state handling. C, E |
| G13 | FULLY IMPLEMENTED AND VERIFIED | Rechecked approver access to notes, evidence and chronological audit entries on the same order. C |
| G14 | FULLY IMPLEMENTED AND VERIFIED | Rechecked required hold reason and authorized technician resumption. E and S6 tests |
| G15 | FULLY IMPLEMENTED AND VERIFIED | Rechecked human QA close, QA notes, persistence after reload, dashboard and terminal protections. C, E |

## Access and contracts

All actions use existing HttpOnly session cookies and server authorization. Organization scope applies to Admin. The other roles require an assigned plant for plant data. A shared machine catalog is read-only for Plant Admin. The browser uses the existing shell, design tokens, cards, inputs, badges, buttons, native confirmation dialogs and request states.

| Operation | Admin | Plant Admin | Technician | Approver |
|---|---|---|---|---|
| Administration | Organization | Assigned scope | Denied | Denied |
| Plants and plant documents | Manage | Read own plant, upload own documents | Through scoped equipment/knowledge | Through scoped equipment/knowledge |
| Machine types, parts, metrics, manuals | Manage | Read catalog | Scoped equipment context | Scoped equipment context |
| Assets and monitoring rules | Manage | Manage own plant | View equipment | View equipment |
| Inspection conversion and dismissal | Organization | Own plant | Own plant | Own plant |
| Work orders | Read | Manage drafts | Own drafts, eligible claims and execution | Review and decisions |

- The single `/administration` entry resolves to `plants`. Plants, machine-types and assets support list, `new` and numeric detail routes. Rules support list, `new` and `:id/edit`. Alerts also appear under `/maintenance?queue=alerts`. Explicit equipment, Copilot, draft and order links remain usable.
- Under `/api/v1`, the UI reuses `auth/login`, `auth/me`, `auth/logout`, `ws/live`, `plants`, `asset-models`, `asset-types`, part PATCH and metric PUT, `assets/check-tag`, `assets` and their document lists. Uploads use `knowledge/documents` and the existing scoped download path. Ingestion, provenance and approval remain with Knowledge Hub.
- `rules` supports create, inspect/edit, enable/disable, duplicate and confirmed delete. The builder uses actual asset metrics and units, optional component, all/any, gt/gte/lt/lte/eq/between, duration, 60-second read-only cooldown, enabled state and tier-specific settings. Emergency allows 1–4 hours (default 4). Warning waits 1–72 hours (default 24), then has a separate 24-hour completion SLA after approval. Inspection initially creates an alert only.
- `telemetry/assets/{id}/inject-fault` is a demo operation. Injection evaluates enabled rules on the asset and bypasses duration and cooldown. The verifier disables each tested rule after injection. It compares persisted order timestamps to creation and approval times. No live machinery or external CMMS is involved.
- `alerts` includes a scoped linked order ID. Conversion and dismissal reuse `raise-work-order` and `dismiss`. The shared list refreshes after changes, listens for relevant live events and polls every 30 seconds because dismissal has no broadcast.
- `work-orders` supports optional assigned, available and history queue filters. Other tabs use status. Named queues use ten rows per page. The server applies scope, membership and status before counting and paging. Existing draft, evidence, history, technician start/repair/submit-qa and approver actions remain in Maintenance Center. Approve, reject, hold and QA close send optional `Expected-Status`. A mismatch under the existing write lock returns 409. The UI explains the conflict and refreshes the record, history and queue.
- The backend checks the complete manifest ID set and parent graph. It rejects invalid group depth, cycles, cross-type IDs, changes to fixed attachments, incompatible metrics used by rules, unsafe transfers and reassignment of rules with operational history. The database uniqueness constraint remains authoritative for competing tag writes. Existing S6 transitions and tier enum names are preserved.

## Files and ownership

- Backend changes are in `backend/app/components.py`, `backend/app/schemas.py`, `routers/{asset_types,assets,rules,telemetry,work_orders,workspaces}.py` and `work_orders/service.py`. The work-order contract in `.planning/contracts/openapi-work-orders.json` was regenerated. `backend/tests/test_kt_completion.py` adds graph, relationship, concurrent registration/decision, alert-link and queue tests.
- Shared frontend changes cover `src/App.tsx`, `src/app/{navigation.ts,AppShell.tsx,WorkspaceProvider.tsx}`, `src/api/{assets,auth,liveEvents,maintenance}.ts`, `src/components/assets/RequestState.tsx`, `src/pages/{AssetsPage,AssetDetailPage,MaintenancePage,OverviewPage}.tsx`, and `src/components/maintenance/{ApprovalPanel,TechnicianPanel,HistoryTimeline}.tsx`. Session attempts clear stale views and stream state. Overview identifies default timings. Explorer links into registration and preserves the selected component.
- New UI files are `src/api/administration.ts`, `src/pages/AdministrationPage.tsx`, `src/components/administration/` (controls, registers, filters, scoped documents, validation, plant, machine type, component, metric, asset and rule forms), and `src/components/maintenance/{InspectionAlerts,QueueNavigation}.tsx`.
- Verification changes cover `src/app/KTWorkspace.test.tsx`, `src/pages/{Administration,Overview}.test.tsx`, `scripts/verify-kt.mjs`, `scripts/verify-assets.mjs` and `backend/scripts/asset_preview.py`. The Explorer locator now targets the main list so live stream links cannot satisfy it. The Overview test checks explicit defaults. Documentation lives here and in [PR-S8](backend/PR-S8.md).

## Browser evidence

Both Chrome verifiers start Vite on loopback with FastAPI in a fresh temporary directory, schema from SQLAlchemy metadata and synthetic data from the existing seed. The separate S8 verifier exercises Alembic. The preview gives four seeded roles temporary logins with an ephemeral password over stdin. The tests use the real login form, cookie, API and WebSocket. Authenticated HTTP assertions supplement UI actions for timestamps, file contents, duplicate conversion and forbidden transitions. No requests target the development database.

| Journey | Result | Observed in Chrome |
|---|---|---|
| A | PASS | Admin created KT01, attached and indexed a Markdown guide, created a type using NIS geometry, and reloaded a saved impeller edit. The test used MAIN for KT-401 so the seeded plant roles could operate it. It rejected the duplicate NIS-01 tag, rendered KT-401 in Explorer and reloaded multiple saved rules. |
| B | PASS | Two-condition emergency fault created an OPEN order immediately. Persisted deadline minus creation time was two hours. |
| C | PASS | Warning created PENDING_APPROVAL with a three-hour delay. Approver approved and the deadline was 24 hours from approval. Technician used Assigned to me, started, saved notes and submitted a PNG for QA. Approver reviewed notes, downloaded matching bytes, checked history, closed and reloaded. The dashboard closed count rose by one and the activity entry appeared. |
| D | PASS | Inspection produced one alert and zero orders. Conversion persisted an order link. A repeated authenticated request returned the original ID and already_exists. The Maintenance alert view dismissed a separate open alert with confirmation. |
| E | PASS | Technician claimed the inspection order in Available work and submitted it for QA. Approver held it with a reason and the assigned technician resumed it. An empty rejection was blocked on a separate warning. A valid rejection appeared in history and a terminal approval attempt returned 400. |
| F | PASS | Plant Admin registered KT-402 at MAIN, saw read-only plant information, could not open privileged create forms, and received 403 on cross-plant registration and organization plant creation. Technician and Approver had no Administration entry, saw a guarded direct route and received 403 on registration. The S2 suite separately checks organization, document and evidence scope. |
| G | PASS | Technician visited Knowledge Hub, selected the seeded NIS-01 impeller, opened scoped Copilot, received an abstention and trace for an unsupported torque question, and opened a draft with the impeller selected. |

Additional browser checks covered cookie restoration, explicit destinations, signed-out content, WebSocket closure and expiry recovery. At 320, 375, 390, 768, 1024 and 1440 CSS pixels, the nine KT views had no horizontal document overflow. The mobile drawer opened, navigated and closed at 320 px. The existing asset verifier also checks controls and canvas bounds, including 1366 px. These are headless Chrome viewport checks with software WebGL.

The 21 KT screenshots are outside Git. The KT output directory contains `administration`, `plant`, `components`, `registration`, `rule-emergency`, `rule-workorder`, `alerts`, `technician` and `approver` at 375 and 1440 px plus `review.png`, `lifecycle.png` and `copilot.png`. Responsive checks and visual review caught a narrow queue grid and stale approval wording. Both were corrected. The existing LiveStreamBar sizing remains intact.

## Verification and reproduction

Use a fresh PowerShell session at the repository root with the installed frontend tooling, backend virtual environment and Chrome. Both verifiers resolve the existing Playwright installation in the read-only sibling by default. `PLAYWRIGHT_PATH` can point at an existing Playwright module. No package or migration was added.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1 -SQLite
Push-Location backend
$env:DATABASE_URL = 'sqlite:///:memory:'
$env:POSTGRES_URL = ''
$env:TEST_USE_POSTGRES = '0'
$env:DEV_MODE = 'true'
.venv/Scripts/python.exe -m pytest -q tests/test_kt_completion.py
.venv/Scripts/python.exe -m ruff check .
.venv/Scripts/python.exe -m pip check
.venv/Scripts/python.exe -m alembic heads
.venv/Scripts/python.exe -m scripts.export_s6_s7 --check
.venv/Scripts/python.exe -m scripts.eval_rag
Pop-Location
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd test -- --run --reporter=dot
node scripts/task-tracker.mjs verify
$evidence = Join-Path $env:TEMP 'visualiq-kt-evidence'
node scripts/verify-kt.mjs (Join-Path $evidence 'kt')
node scripts/verify-assets.mjs (Join-Path $evidence 'assets')
~~~

| Gate | Outcome |
|---|---|
| Active SQLite | PASS 164/164 in 151.88 s including five KT tests. One Starlette TestClient deprecation warning. |
| Ruff, pip, Alembic and contracts | PASS. One head `0006_knowledge_contract_fields`. Fresh migration, ORM, repeat seed and OpenAPI comparison succeeded. Existing GLBs and procedural geometry unchanged. NIS-01 9, PUMP-1 4, MACHINE2034 6. |
| HTTP | PASS. Loopback health OK on port 8000 with SQLite and sqlite_numpy. Scoped dashboard and manual lifecycle passed. Median 11.19 ms, p95 12.13 ms, maximum 14.25 ms for the dashboard fixture. |
| K8 golden evaluation | PASS 8/8. Five answers, three abstentions, citation correctness, expected source hit rate, abstention and trace pass rate all 1.0. Zero work orders created. |
| Frontend | PASS 123/123 across 17 files, including 17 new tests. TypeScript, ESLint, production build and task tracker verification passed. Vite warned about the 1,026.84 kB minified MachineViewer chunk. |
| Chrome | PASS A–G and existing Explorer, all four roles, three model families, tabs, picking, orbit, explode, isolation, stream and module smoke checks. |
| PostgreSQL 17 after KT | PASS. Shaman confirmed 164/164 tests on the host in 133.67 seconds with 1 warning. Fresh migrations through `0006_knowledge_contract_fields`, ORM compatibility, repeated seeding and all 19 components passed. |
| PostgreSQL health and HTTP | PASS with `postgres_numpy`. API schema, scoped dashboard and HTTP lifecycle passed. Dashboard median 17.22 ms, P95 18.07 ms, maximum 19.14 ms. |
| Development and cleanup | PASS. The development database was already at `0006_knowledge_contract_fields`. No changes were required. Temporary schema and credential cleanup passed. |

The TypeScript suite uses fixtures. Chrome uses real authenticated requests against disposable data. An initial session reset interrupted restoration. Keying resets to session attempts fixed the mobile drawer and P7 restoration tests. A Windows rerun also exposed a temporary SQLite handle at shutdown. The preview now owns cleanup outside the worker process, and both scripts check its exit code. Vite occasionally logged WebSocket connection resets while the test navigated between pages. The real event and logout checks passed. Both final runs printed `PASS preview shutdown and cleanup` and exited 0.

## P8 handoff

1. Give Pragathi the branch SHA, both verification reports and the local screenshot directory. Pragathi owns P8 release verification and acceptance.
2. Repeat the browser checks against the release candidate under the P8 workflow. Keep development upgrades separate from verification.
3. The POC uses the three existing illustrative models. Arbitrary CAD generation and component creation without a mapped mesh are unsupported. The procedural mixer and fixed internal groups keep their mounting points. GLB grouping supports roots and direct children. The existing Studio intake stays separate. Seeded telemetry, demo uploads, software rendering, single-process events and local timings do not establish real plant or production performance.

For future PostgreSQL verification, run the wrapper from the repository root in a fresh PowerShell session. Enter the password at the secure prompt.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s8.ps1
~~~

The wrapper targets disposable test schemas in `plantguard_test` on 127.0.0.1 port 5433. It reads the development revision separately. Do not add an upgrade switch. P8 release acceptance remains open. No push, pull request or merge was performed.
