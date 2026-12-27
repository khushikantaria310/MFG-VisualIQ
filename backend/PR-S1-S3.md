# S1 and S3 | Backend foundation and scoped asset exploration

## Summary

Bring the reusable FastAPI backend into the repository and expose asset exploration for four roles. Include only the S2 plant-scope prerequisites needed by S3. The branch also includes earlier planning contracts and source staging exclusions relative to cached main at 62d8fe0.

- **S1** preserves the authentication, plan, quota, workspace, document, rule, telemetry and work-order flows. Shared SQLAlchemy mappings, Alembic 0001 through 0003, JWT configuration and isolated tests provide the foundation. AI hooks remain inactive and three AI tests stay deferred.
- **S2 (partial)** updates security, user validation, signup, workspace and telemetry scope. Revision 0004 backfills unambiguous MAIN assignments. The demo seed adds a plant admin. No additional management privileges are granted. Full role permissions, management routes and the remaining endpoint authorization matrix stay with S2.
- **S3** extends asset models in 0005, reuses the assets router and rule/document serializers, adds component tree validation and preserves administrator mutations. The three existing manifests define the canonical component IDs. Metadata fields may be null. The demo NIS motor rating is 0.55 kW.

## API and integration

GET paths under /api/v1/assets include the existing collection and /{asset_id} reads, plus new /{asset_id}/components and /{asset_id}/components/{component_id} reads. All four return 200 for authorized assets. The list filters by organization and effective plant. Foreign items return 404, cross-plant requests by scoped users return 403 and anonymous reads return 401.

See the [filtered FastAPI specification](../.planning/contracts/openapi-assets.json) and [integration and upgrade guide](README.md). Khushi needs the authorized asset, type and component identifiers for knowledge retrieval and Copilot. Pragathi needs the paginated list, component tree, error semantics and demo labels for the explorer. Their contract sign-off awaits confirmation. S4 owns future mesh names and hierarchy changes. No new packages or live plant connections are required.

## Verification evidence

From backend in Windows PowerShell with the existing virtual environment, run the following for isolated SQLite verification.

~~~powershell
$py = '.\.venv\Scripts\python.exe'
$env:TEST_USE_POSTGRES = '0'
& $py -m pytest --collect-only -q
& $py -m pytest -q
& $py -m ruff check .
& $py -m pip check
& $py -I -B scripts/verify_s3.py --sqlite
~~~

- SQLite passed 59/59 tests in 55.20 seconds. Of 36 S1 cases, 34 are unchanged and two role/quota cases supply plant assignments and exercise the new read policy while retaining admin-only checks. Four scope cases, 18 API and contract cases and one migration case were added. One Starlette TestClient/httpx deprecation warning remains. Ruff and pip check passed.
- Fresh SQLite reached the single head 0005_asset_component_metadata. A populated synthetic 0003 fixture preserved edited records, exercised 0004 and 0005 and rolled back and upgraded again on disposable data. The smoke test checked 17 ORM tables, columns and primary and foreign keys.
- Two base and demo seed cycles produced the same SHA-256 fingerprint across 17 tables in one run, 1f3f4b9652be639297b3bcdee04ae8f7b9f2a3ac6eff9b407b321eb8911659e3. Separate fresh runs generate new timestamps and password hashes. Unique counts were 3 plans, 1 organization, 2 plants, 4 users, 3 asset types, 14 parts, 16 metrics, 3 assets, 7 rules and 7 conditions.
- Uvicorn on 127.0.0.1 port 8001 returned HTTP 200 with `{"status":"ok","version":"1.0.0","database":"sqlite","vector_mode":"sqlite_numpy"}`. Swagger, OpenAPI and authenticated reads passed using temporary signed tokens for all four seeded roles. Tests also cover foreign records, missing assignments, denied mutations and invalid inputs.

### Human-confirmed PostgreSQL 17.12 host verification

- All 59/59 PostgreSQL tests passed. Cleanup of the generated test schemas also passed.
- The backup was verified. Migrations 0004 and 0005 succeeded, existing S1 records were preserved and repeated seeding was idempotent.
- All four roles passed verification across all four asset endpoints. With kubectl occupying port 8000, the PostgreSQL-backed health endpoint returned HTTP 200 on port 8001. Swagger and OpenAPI checks passed.
- Native pgvector was unavailable. The PostgreSQL JSON fallback passed verification.

## Acceptance checklist

All 43 technical checks passed. Full S2 implementation remains pending. Human contract sign-off still awaits confirmation.

| Check | Result |
| --- | --- |
| S1 baseline preserved. | PASS |
| Shared plant-scope dependency implemented. | PASS |
| Null plant assignment denied. | PASS |
| Four-role authentication supported. | PASS |
| Plant Admin seeded. | PASS |
| Migration 0004 verified. | PASS |
| Migration 0005 verified. | PASS |
| Exactly one Alembic head. | PASS |
| Fresh SQLite migrations verified. | PASS |
| Existing S1 upgrade verified. | PASS |
| PostgreSQL migrations verified. | PASS |
| Existing data preserved. | PASS |
| Four S3 endpoints implemented. | PASS |
| Asset listing verified. | PASS |
| Search verified. | PASS |
| Filtering verified. | PASS |
| Pagination verified. | PASS |
| Asset detail verified. | PASS |
| Flat components verified. | PASS |
| Component tree verified. | PASS |
| Individual component verified. | PASS |
| Linked rules verified. | PASS |
| Linked documents verified. | PASS |
| Manifest IDs match database. | PASS |
| Demo flags correct. | PASS |
| Rated specifications correct. | PASS |
| Four-role endpoint access verified. | PASS |
| Cross-plant denial verified. | PASS |
| Cross-organization isolation verified. | PASS |
| No unauthorized mutation access. | PASS |
| Missing resources return correct 404. | PASS |
| Unauthenticated access returns 401. | PASS |
| Seed idempotence verified. | PASS |
| SQLite test suite passes. | PASS |
| PostgreSQL test suite passes. | PASS |
| Ruff clean. | PASS |
| pip check clean. | PASS |
| Runtime authenticated smoke tests pass. | PASS |
| OpenAPI artifact generated and validated. | PASS |
| Documentation complete. | PASS |
| No unauthorized files modified. | PASS |
| No secrets committed. | PASS |
| Original source untouched. | PASS |
