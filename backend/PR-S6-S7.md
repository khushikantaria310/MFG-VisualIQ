# S6 and S7 integration handoff

Shaman · feat/shaman · local implementation against origin/main 80ebc8d

S6 extends the existing work_orders table and reuses audit_log and the PlantGuard workspace flows. S7 adds grouped counts and scoped activity to the existing dashboard. Implementation decisions below are Shaman-approved. P4 payload review, K1 reviewer signatures and S6/S7 consumer sign-off remain outstanding. This document records backend and adapter evidence only.

## Integration inventory

All business paths below use `/api/v1` and the existing HttpOnly session or bearer access token. A means Admin, P Plant Admin, T Technician and R Approver. A has organization scope. P, T and R require a valid assigned plant. A and P cannot perform technician or approver operations. Lists accept `plant_id` where supported. Business errors use `{code:string, message:string, fields?:Record<string,string>}`. Expect 401 for missing authentication, 403 for denied roles or `forbidden_plant`, 404 for foreign items, 400 `invalid_transition` for illegal state changes and 422 for invalid payloads.

| Method and path | Roles | Input and result |
|---|---|---|
| GET /work-orders | A P T R | Optional plant_id, status, page and page_size (1–100). Returns {items, total, page, page_size} |
| GET /work-orders/{id} | A P T R | OrderOut with asset, component, source, assignment, timestamps, notes and evidence |
| GET /work-orders/{id}/history | A P T R | HistoryEntry[] sorted by created_at then id, oldest first. Actor user_id can be null for system or unavailable actors |
| POST /work-orders | P T | DraftCreate → 201 OrderOut |
| PATCH /work-orders/{id} | Creator T or own P | DraftPatch → OrderOut. DRAFT only |
| POST /work-orders/{id}/submit | Creator T or own P | No body → pending OrderOut |
| POST /work-orders/{id}/approve | R | Optional Comment → OPEN |
| POST /work-orders/{id}/reject | R | Reject with nonblank reason → DISMISSED |
| POST /work-orders/{id}/evidence | Draft manager or eligible T | Multipart repeated files → updated OrderOut |
| PATCH /technician/work-orders/{id}/repair | T | Repair with repair_notes → OrderOut |
| GET /technician/workspace, /technician/work-orders, /technician/work-orders/{wo_id}, /technician/history | T | Workspace adds assigned_ids and available_ids. Detail includes inherited documents and repair history |
| POST /technician/work-orders/{wo_id}/start, /technician/work-orders/{wo_id}/submit-qa | T | Start has no body. QA takes multipart repair_notes (5+ trimmed characters) and optional files |
| GET /approver/queues, /approver/work-orders, /approver/history | R | pending_approval and qa_queue cards, paginated orders and snapshots |
| POST /approver/work-orders/{wo_id}/approve, /approver/work-orders/{wo_id}/dismiss, /approver/work-orders/{wo_id}/hold, /approver/work-orders/{wo_id}/qa-close | R | Legacy approve and dismiss accept no body. Hold takes hold_reason (3–1000 trimmed characters). Optional closure body contains notes |
| GET /technician/assets, /technician/assets/{asset_id}, /approver/assets, /approver/assets/{asset_id} | T or R respectively | Existing scoped asset context |
| GET /evidence/{filename} | A P T R | Authorized linked download |
| GET /telemetry/assets/{asset_id}, /alerts | A P T R | History and paginated alerts |
| POST /telemetry/assets/{asset_id}/step, /telemetry/assets/{asset_id}/inject-fault | A P T | Step or inject with rule_id and/or metrics |
| POST /telemetry/assets/{asset_id}/upload | A P | Multipart file, CSV or JSON, 10 MiB, finite asset metrics |
| POST /telemetry/fast-forward | A P T R | hours in (0,168], optional plant_id. Returns auto_approved_ids |
| POST /alerts/{alert_id}/raise-work-order, /alerts/{alert_id}/dismiss | A P T R | Raise returns 201 with work_order_id, status, already_exists. Retry returns the linked order even after closure |
| GET/POST /rules, GET/PUT/DELETE /rules/{rule_id}, PATCH /rules/{rule_id}/enabled, POST /rules/{rule_id}/duplicate | A P | Scoped definition, thresholds, part and metric validation |
| GET /dashboard | A P T R | Optional plant_id → Dashboard |
| GET /health | Public | status, version, database, vector_mode. Swagger at /docs and schema at /openapi.json outside API prefix |

### P4 usage and typed examples

Use the [generated work-order schemas](../.planning/contracts/openapi-work-orders.json) for all ten new operations. The following TypeScript examples use the selected asset and existing order. Response projections are subsets of OrderOut.

```ts
type Draft = {
  asset_id: number, title: string, type_part_id?: number | null,
  description?: string | null, safety_notes?: string | null,
  missing_info?: string[] | null, comments?: string | null, evidence_urls?: string[]
}
const draft: Draft = { asset_id: selectedAsset.id, title: "Check coupling",
  safety_notes: "Isolate", missing_info: ["Part number"], comments: "Initial" }
const patch: Partial<Draft> = { description: "Inspect", comments: "Changed" }
const approve = { comments: "Approved" }
const reject = { reason: "Duplicate" }
const repair = { repair_notes: "Adjusted shaft" }
const hold = { hold_reason: "Check parts" }
const close = { notes: "Checked" }
const createdFields = { source: "manual", tier: "INSPECTION_ALERT", status: "DRAFT",
  sla_deadline: null, auto_approve_at: null, alert_id: null, rule_id: null } as const
```

The server derives scope and creator from the selected asset and account. Omit evidence_urls on creation or send []. Upload to that order, then use its returned URLs. PATCH may echo the identical list. Changing the asset after attaching evidence is denied. The server generates filenames, checks PNG/JPEG/WebP/PDF signatures and boundaries, enforces 10 MiB per file and removes staged files if upload or persistence fails. These checks do not provide full decoding or malware scanning.

Use source to label manual requests. INSPECTION_ALERT is only the existing non-null compatibility tier for these orders. No inspection alert, fault, automatic approval or pre-approval SLA is generated. Approval starts a 24-hour SLA. The order exposes comments, safety_notes, rejection_reason and qa_notes as nullable strings and missing_info as a nullable string array. Individual action comments and reasons remain in scoped history. Use the canonical reject endpoint for mandatory reasons. Historical QA text in existing AI columns is preserved. New human QA notes go to qa_notes.

### S6 transition matrix

| From | Action → destination |
|---|---|
| DRAFT | submit → PENDING_APPROVAL |
| PENDING_APPROVAL | approve → OPEN, due telemetry warning → AUTO_APPROVED |
| ON_HOLD | approve → OPEN |
| OPEN, AUTO_APPROVED, ON_HOLD | start → IN_PROGRESS |
| OPEN, AUTO_APPROVED, IN_PROGRESS, ON_HOLD | submit-qa → SUBMITTED_QA |
| SUBMITTED_QA, IN_PROGRESS, OPEN, AUTO_APPROVED | qa-close → CLOSED |
| Any non-terminal except ON_HOLD | hold → ON_HOLD |
| Any non-terminal | reject or legacy dismiss → DISMISSED |
| CLOSED, DISMISSED | Terminal |

Manual requests and warnings still require approval before execution or closure after a hold. The server locks state before checking and claiming work. Only the assigned technician or a technician claiming an available order can write repairs, attach operational evidence or submit QA. Direct closure remains available to Approvers under S6 §4. The UI can prioritize the QA queue.

### Simulation and live events

Show **Demo data — not live plant telemetry** on simulation controls. Active assets replay every 12 seconds. Escalation runs at startup and every 15 seconds. Pytest suppresses scheduler startup. Rules use all/any and gt, gte, lt, lte, eq, between. Normal replay honors duration windows and a 60-second cooldown. Fault injection bypasses duration and cooldown while retaining open duplicate checks.

- EMERGENCY_4H opens immediately with 1–4 hours configured, default 4.
- WARNING_24H_AUTO starts pending. S6 §4 describes the 24-hour default. The existing 1–72 hour configurable delay remains supported. Approval starts a separate 24-hour SLA. Fast-forward shifts eligible telemetry deadlines only.
- INSPECTION_ALERT produces an alert. Authorized conversion opens one order with a 24-hour SLA.

P7 can call `subscribeLiveEvents(receive)` from src/api/liveEvents.ts after sign-in. Dispose on logout, scope change or unmount. WS `/api/v1/ws/live` uses the session cookie with the Vite /api proxy. Server rechecks the account and scope. The adapter backs off from 1 to 30 seconds and stops on 1000, 4401 or 4403. Invalidate scoped data and refetch orders for source and details. Each message is `{type, payload}`.

| Type | Exact payload keys |
|---|---|
| telemetry_point | asset_id, asset_tag, ts, metrics, is_injected |
| alert_created | id, asset_id, type_part_id, tier, title |
| work_order_created | id, asset_id, tier, status, title |
| work_order_updated | id, asset_id, status, title |

Sockets and uploaded replay buffers remain single-process and in memory. There is no durable event replay. Re-fetch after reconnect. Retrying an action on an existing order is state-checked. Repeated independent draft creation, uploads and time advances are separate requests.

## S7 and P2

Use the [dashboard schema](../.planning/contracts/openapi-dashboard.json). Omit plant_id for the default scope. A sees plant_id null organization-wide. Filtered users see their effective plant. The endpoint returns is_demo, demo_notice, plant_id, setup, counts, status_breakdown, recent_activity, recent_runs and quick_actions.

Counts from the SQLite demo timing fixture were:

```json
{"users":4,"plants":2,"asset_types":3,"assets":3,"active_rules":7,"open_alerts":0,"open_work_orders":0,"pending_approvals":0,"documents":0}
```

Existing counts use active users, plants, types and assets, and enabled valid rules. Filtered type totals use installed types. Documents include authorized shared type and part manuals. Setup requires two active users, an active type plus visible document, an active asset and at least one valid rule respectively. all_done requires all four. Active and inactive asset buckets, all nine order states and three open alert tiers retain zero keys. Open orders include OPEN, AUTO_APPROVED, IN_PROGRESS, ON_HOLD and SUBMITTED_QA. Only PENDING_APPROVAL contributes to pending_approvals.

Render the eight latest scoped audit entries ordered by created_at then id descending. Dashboard summaries use entity and action, details_json is null, and actor data is scoped. Keep recent_runs empty until K7. Use the returned id, label and route triples in order:

- asset_explorer · Asset Explorer · /assets
- knowledge_hub · Knowledge Hub · /knowledge
- asset_studio · Asset Studio · /studio

P1 routes exist. Overview, Knowledge Hub and Studio still have placeholders in this baseline. Render zero states with quick actions retained. Handle 401, 403 forbidden_plant and 422 validation_error explicitly.

## Original KT Requirements — G01 to G15

Statuses cover the API. All user-facing acceptance below is FRONTEND HANDOFF. Test references are functions in the active SQLite suite. Unassigned administration screens need placement by Pragathi. P4 review includes field types and evidence/history presentation. No teammate approval is implied.

| Gap | Backend and endpoint | Roles | Test evidence | Remaining UI, owner and review |
|---|---|---|---|---|
| G01 Administration | ALREADY PRESENT · GET /auth/me and management routes | A P | test_read_matrix, test_denied_writes | Pragathi P7 · role navigation and admin workspace placement |
| G02 Plants and documents | ALREADY PRESENT · POST /plants, PATCH /plants/{plant_id}, GET/POST /plants/{plant_id}/documents | A writes plants, P reads own and manages own docs | test_management, test_admin_surfaces_and_public_signup | Pragathi · plant forms, Khushi K2 · ingestion review |
| G03 Machine types, parts and manuals | ALREADY PRESENT · /asset-types, PATCH /asset-types/{type_id}/parts/{part_id}, /asset-types/{type_id}/documents | A writes, P reads catalog, all read authorized manuals | test_phase_b_explode_vector_txt_md_docs_nis_asset_and_three_tier_rules | Pragathi · catalog screens, Khushi · manual indexing. Preserve manifest identities |
| G04 Asset registration | ALREADY PRESENT · POST /assets and GET /assets/check-tag | A P | test_management, test_denied_writes | Pragathi · plant/type selector, separate from P3 image intake |
| G05 Multiple rules and conditions | IMPLEMENTED · /rules and telemetry engine | A P | test_rules_and_websocket | Pragathi · condition editor and enabled state |
| G06 Emergency SLA | ALREADY PRESENT · /rules sla_hours | A P | test_cooldown_and_default_sla, test_rules_and_websocket | Pragathi · 1–4 hour selector |
| G07 Inspection alerts | IMPLEMENTED · /alerts, raise-work-order and dismiss | A P T R | test_concurrent_conversion_and_retry_after_close, test_telemetry_alerts_and_bulk_isolation | Pragathi P4/P7 · scoped alert actions and demo labels |
| G08 Technician landing | ALREADY PRESENT · GET /auth/me and /technician/workspace | T | test_read_matrix | Pragathi P7 · route technicians to work orders |
| G09 Assigned and available queues | IMPLEMENTED · /technician/workspace, start | T | test_concurrent_claim_and_takeover, test_manual_lifecycle | Pragathi P4 · separate queues and refresh on rejected claim |
| G10 Repair notes and evidence | IMPLEMENTED · repair, evidence and download | T, draft manager for draft files, scoped readers | test_draft_access_and_evidence, test_manual_lifecycle | Pragathi P4 · notes save and multipart upload review |
| G11 QA submission | IMPLEMENTED · submit-qa | T | test_hold_never_bypasses_approval, test_workspace_lifecycle_and_evidence | Pragathi P4 · QA form, validation and held resubmission |
| G12 Approval and QA | IMPLEMENTED · /approver/queues and canonical approve/reject | R | test_manual_lifecycle, test_canonical_missing_assignment_and_draft_reject | Pragathi P4 · cards, comments and reason review |
| G13 Combined review | IMPLEMENTED · /work-orders/{id}, history and evidence | R and scoped readers | test_manual_lifecycle, test_draft_access_and_evidence | Pragathi P4 · unified detail and timeline |
| G14 Hold | IMPLEMENTED · /approver/work-orders/{wo_id}/hold | R | test_hold_never_bypasses_approval, test_operational_transition_matrix | Pragathi P4 · display reason and allowed next actions |
| G15 Final QA | IMPLEMENTED · /approver/work-orders/{wo_id}/qa-close | R | test_operational_transition_matrix, test_manual_lifecycle | Pragathi P4 · separate qa_notes and closure confirmation |

## Database and knowledge handoff

Alembic `0005_asset_component_metadata → s6_work_order_drafts` adds source (default telemetry), nullable created_by FK, safety_notes, missing_info JSON, comments, rejection_reason and qa_notes. Existing order IDs, alert links, timestamps, evidence and historical AI text stay in place. Downgrade removes the additional columns and is for disposable fixtures only. The development database was left untouched. Its later upgrade requires a reviewed backup and explicit host confirmation. Historical S2/S3 host scripts pin older revisions and must be reviewed before reuse.

K2 · At fetch, origin/main and the local graph ended at 0005 and neither remote teammate branch supplied another migration. K1 §2.3 proposes `0006_knowledge_contract_fields`. Coordinate the next down_revision with Khushi after fetching again. If S6 merges first the next revision must follow s6_work_order_drafts. Resolve divergence before merge and verify exactly one head. No K2 migration or knowledge code is included. Preserve `on_document_uploaded(db, document, background_tasks)` and the existing document scope rules.

K7 · Use the current `auto_embed_closed_work_order(db, wo) -> None`, `summarize_part_history(db, wo) -> str | None` and `summarize_repair_compliance(db, wo) -> str | None` hooks. Keep AI fields null while unconfigured. Populate recent_runs only from scoped persisted records after consumer review. No provider, retrieval or orchestration changes are included.

## Independent S8 verification

See [PR-S8](PR-S8.md) for current results. PASS on SQLite with 122 active tests, the authenticated Uvicorn lifecycle, all 45 frontend tests and four-role Chrome verification. A real telemetry_point reached the typed adapter through Vite. Dashboard loopback median, P95 and maximum were 11.25, 12.77 and 13.48 ms. Duplicate metric keys and JSON booleans now return 422 on upload. PostgreSQL remains BLOCKED at private authentication. The development upgrade was NOT RUN. Use the S8 host verifier in place of the historical instructions below.

## Historical verification record at dcf0a1d

PowerShell from the repository root. The backend commands use the existing virtual environment. No development database is required.

```powershell
Set-Location backend
$py = '.\.venv\Scripts\python.exe'
$env:TEST_USE_POSTGRES = '0'
& $py -m pytest -q --tb=short --show-capture=no tests/test_s6_migration.py tests/test_s6_workflows.py tests/test_s6_telemetry.py tests/test_s7_dashboard.py -s
& $py -m pytest -q --tb=short --show-capture=no
& $py -m pytest -q --tb=short --show-capture=no tests/test_s7_dashboard.py::test_empty_scope_health_and_demo_timings -s
& $py -m ruff check .
& $py -m pip check
& $py -m alembic heads
& $py -m alembic history
$env:POSTGRES_URL = ''
$env:DATABASE_URL = 'sqlite:///:memory:'
$env:DEV_MODE = 'true'
& $py -m scripts.export_s6_s7
& $py -m scripts.export_s6_s7 --check
Set-Location ..
npm.cmd test -- src/api/liveEvents.test.ts
npm.cmd run typecheck
npm.cmd run lint
git diff --check
git diff --cached --check
```

| Check | Result |
|---|---|
| Focused SQLite | PASS · 15 passed, including populated work-order upgrade and downgrade, race tests and ordered WebSocket delivery |
| Active SQLite suite | PASS · 116 passed including the focused tests, 158.15 s. One Starlette TestClient deprecation warning. Deferred Khushi tests remain outside collection |
| Dashboard timing alone | PASS · 1 passed. SQLite file fixture, seed_demo_data counts above. Authenticated org Admin over in-process FastAPI TestClient. Five warm-ups then 30 sequential GETs measured with perf_counter. Median 15.97 ms, nearest-rank p95 17.07 ms, maximum 17.20 ms |
| Dashboard timing alongside other checks | FAIL for a strict per-request <50 ms bound · median 29.57 ms, p95 45.21 ms, max 57.25 ms. No network latency included in either run |
| Health, Swagger and OpenAPI | PASS · SQLite mode, /docs, /openapi.json, 10 work-order operations on eight paths and one dashboard operation compared with FastAPI |
| Ruff, pip check, Alembic graph, Git whitespace checks | PASS · one head s6_work_order_drafts |
| Live adapter Vitest | PASS · five tests using mock sockets. Backend socket tests separately use FastAPI TestClient |
| Typecheck and ESLint | PASS |
| PostgreSQL 17, JSON/NumPy fallback and optional pgvector runtime | BLOCKED · local 127.0.0.1 port 5433 refused the disposable connection twice before schema setup |
| Browser WS integration, visible demo controls, role landing, P2/P4/P7 end-to-end journeys | NOT RUN · consumer integration pending |
| Independent S6/S7 verification, development upgrade and S8 | NOT RUN · separate sessions |

S3 migration assertions retain the 0005 checks and now verify its exact successor. S2 tests check all nine counts, use a supported NIS metric and an inspection alert for conversion, and compare downloaded bytes to valid PNG input. Phase D now checks human QA text and a null AI summary separately. Negative fixtures cover invalid signatures, empty, oversized and wrong-format uploads, rollback and unauthorized download. No test cases were removed.

### Original follow-up list superseded by PR-S8

1. On a confirmed host with the isolated PostgreSQL 17 instance available and authorized local authentication, repeat the guarded test from backend in a fresh PowerShell process. The first command below was attempted and blocked at connection. Run the second after the first succeeds. Use only plantguard_test on 127.0.0.1 port 5433 with the existing generated-schema safeguards.

```powershell
$py = '.\.venv\Scripts\python.exe'
$env:TEST_USE_POSTGRES = '1'
$target = & $py -c "import sys;sys.path.insert(0,'tests');import s1_target;print(s1_target.PG_TEST_URL)"
& $py -m pytest tests/test_s6_migration.py --disposable-postgres $target -q --tb=short --show-capture=no
if ($LASTEXITCODE -eq 0) {
  & $py -m pytest --disposable-postgres $target -q -s
}
```

2. Review concurrent migration ancestry with K2. Confirm P2/P4 payloads, the warning-delay clarification and manual source rendering. Exercise authenticated WS through the Vite proxy, labels, queues and all role-specific journeys with P7. Recheck latency under intended load.
3. Run independent S6/S7 verification. Schedule any development upgrade separately after backup, review and explicit operator approval. S8 remains a later verification gate.
