# S2 | Enforce four-role access and isolate plant operations

## PR summary

Complete the remaining S2 permissions from contract 0.1.1 on the merged S1 and S3 foundation. Reuse the four roles, demo accounts, signed sessions, assignment validation, plant resolver, S3 read endpoints and migration 0004. No dependencies, schema changes, new workflow states or frontend changes.

- Centralize account checks in app/security.py and relationship filters in app/scope.py. Scope lists before totals and pagination. Restrict plant administrators to their own technicians and approvers, check both existing and requested assignments, and retain quotas, audit records and last-admin protection.
- Update the user, plant, catalog, asset and rule routers. Validate linked organization, plant, type, part and metric relationships. Preserve the S3 OpenAPI subset and organization-wide tag uniqueness.
- Filter dashboard aggregates, command center, audit activity, documents, evidence, alerts and workspaces. Keep the specialist routes exclusive. Fast-forward now limits the escalation tick to eligible work orders. Scheduled background escalation continues independently.
- Authenticate WebSocket connections with access tokens and check account scope again before delivery. Omit unscoped events for plant users. Keep the existing event envelope.

## Endpoint permissions

Org means organization-wide. Own means the assigned plant. The catalog includes organization-wide type and part documents. The asset type catalog is shared, with plant-specific installation counts for plant admins. New user and asset assignments must also satisfy ownership checks.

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

## Verification

From backend, use the existing virtual environment.

~~~powershell
$py = '.\.venv\Scripts\python.exe'
$env:TEST_USE_POSTGRES = '0'
& $py -m pytest --collect-only -q
& $py -m pytest -q
& $py -m ruff check .
& $py -m pip check
& .\.venv\Scripts\alembic.exe heads
~~~

- **SQLite** 80 collected and 80 passed. Of the 59 baseline cases, 57 are unchanged. The technician dashboard expectation and Plant Admin branch of the S3 authorization matrix now reflect S2. The three AI tests remain deferred. The new 21 cases exercise two organizations and three plants. They check every matrix group, anonymous and missing-assignment requests across business routes, rejected transfers and promotions, invalid parent links, scoped lists and counts, bulk operations and WebSocket delivery. Denied mutation groups compare database, storage and replay-buffer fingerprints.
- **HTTP** Uvicorn on loopback port 8001 passed with isolated SQLite data, real login and refresh for all roles, logout, S3 reads, scoped user and asset operations, denial checks, health HTTP 200, Swagger and OpenAPI. The smoke test uses dependency overrides and disables scheduler startup.
- **Checks** Ruff and pip check passed. One existing Starlette TestClient deprecation warning remains. The single Alembic head is 0005_asset_component_metadata. Disposable migration and seed-idempotence tests passed. The published S3 subset still matches FastAPI.
- **PostgreSQL** BLOCKED. The sandbox could not reach the authorized listener on 127.0.0.1 port 5433. The earlier 59-case PostgreSQL result belongs to S1 and S3. The S2 wrapper parsed successfully and a synthetic failure verified credential escaping, private ACLs and cleanup. The isolated verifier passed offline with SQLite. Live PostgreSQL identity, data preservation, schema cleanup, tests and HTTP evidence remain outstanding.

From the repository root, run the host check in Windows PowerShell.

~~~powershell
powershell.exe -NoProfile -File .\backend\scripts\verify_s2.ps1
~~~

See [README](README.md) for isolation and integration details. Only read-only checks target mfg_visualiq. The mutation suite and HTTP test use disposable structures in plantguard_test. The development fingerprint comparison assumes no concurrent writers. Native pgvector was unavailable in the prior host run and remains optional.

## Integration dependencies and limitations

Khushi can reuse the security dependencies for knowledge, retrieval and trace routes. Pragathi can use /auth/me for navigation and the forbidden_plant response for access errors. Team contract sign-off still needs confirmation. Live delivery and replay remain single-process. S6 aliases, S7 dashboard additions and AI processing stay outside this PR.

## Acceptance checklist

PASS reflects the local implementation and verified SQLite scope. The separate PostgreSQL gate requires host evidence.

| Check | Result |
| --- | --- |
| Existing S1 and S3 functionality preserved. | PASS |
| Four-role authentication preserved. | PASS |
| Shared plant-scope dependencies reused. | PASS |
| Missing non-admin plant assignment denied. | PASS |
| User-management permissions implemented. | PASS |
| Unauthorized role promotion prevented. | PASS |
| Organization and plan restrictions enforced. | PASS |
| Plant CRUD permissions enforced. | PASS |
| Plant overview scoped correctly. | PASS |
| Asset-type read/write permissions enforced. | PASS |
| Asset mutation permissions enforced. | PASS |
| Rules correctly scoped. | PASS |
| Dashboard aggregates isolated. | PASS |
| Audit log and command center isolated. | PASS |
| Telemetry permissions implemented. | PASS |
| Fast-forward operations isolated. | PASS |
| Alert permissions implemented. | PASS |
| Approver workspace restricted. | PASS |
| Technician workspace restricted. | PASS |
| Document read permissions enforced. | PASS |
| Document write permissions enforced. | PASS |
| Evidence downloads authorized. | PASS |
| AI status admin-only. | PASS |
| WebSocket isolation verified. | PASS |
| Cross-plant access denied. | PASS |
| Cross-organization isolation verified. | PASS |
| Unauthorized mutations leave business data unchanged. | PASS |
| Every S2 permission matrix row tested. | PASS |
| Existing 59-test baseline preserved. | PASS |
| All new S2 tests pass. | PASS |
| SQLite verification passes. | PASS |
| PostgreSQL verification passes. | BLOCKED |
| Ruff clean. | PASS |
| pip check clean. | PASS |
| Existing migration history preserved. | PASS |
| Exactly one Alembic head. | PASS |
| Existing S3 OpenAPI contract remains compatible. | PASS |
| Documentation complete. | PASS |
| No unauthorized files modified. | PASS |
| No secrets committed. | PASS |
