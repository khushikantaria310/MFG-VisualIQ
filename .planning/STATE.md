# State: MFG VisualIQ

**Last updated:** 2027-01-01
**Current phase:** Foundation backend, Asset Explorer, K2/K3, P2 and P3/P6 in review; K4/K5 and remaining Pragathi modules next
**Overall status:** 🟢 14/24 tasks done · 1 in progress — see `.planning/TASK-TRACKER.md`

## Repository status

- Public repository: `khushikantaria310/MFG-VisualIQ`
- Default branch: `main` (protected; merge through PRs)
- Features merged on `main` (tracker updated in the task PR itself from K2/K3 onward):
  - **S1, S3** — foundation, plant-scoped asset/component APIs, pump seed (PR #1)
  - **K1** — knowledge contracts and ingestion design (PR #2; cross-owner sign-off waived for POC — see Contract review below)
  - **P1** — VisualIQ shell and design system, 8 module routes (PR #3)
  - **S2, S4, S5** — RBAC/plant scope, interactive 3D viewer (19-part catalog), Asset Explorer (PR #4)
  - Integration sequence corrected (PR #5)
  - Task tracker added and project state refreshed (PR #6)
  - **S6, S7, S8 (verification)** — telemetry/escalation and work-order lifecycle, typed live events, scoped dashboard/health API, migration guards, 122 backend tests and four-role browser checks (PR #7; see `backend/PR-S6-S7.md`, `backend/PR-S8.md`)
  - Task tracker/STATE synced after PR #7, including POC contract-review waiver (PR #8)
  - **K2** — PDF/TXT/Markdown ingestion behind `on_document_uploaded`: migration `0006_knowledge_contract_fields`, extraction, structure-aware chunking, deterministic 768-dim hash embeddings, safe failures, PostgreSQL `search_tsv`; 129/129 tests on SQLite and PostgreSQL (PR #10)
  - **K3** — scoped hybrid retrieval `GET /api/v1/knowledge/search`: ready+approved filter, org/plant/asset/component context, vector cosine + PostgreSQL tsquery/tsrank (SQLite lexical fallback), RRF citations from stored chunk IDs; 133/133 tests on SQLite and PostgreSQL (PR #12)
  - **P2** — Overview dashboard at `/` from S7 `GET /api/v1/dashboard`: scoped KPI cards, asset/work-order/alert breakdowns, recent activity, setup readiness, quick actions, demo notice, and explicit 401/403/422/empty states; 52/52 frontend tests, typecheck, lint and build pass (PR #13; live browser/backend run pending)
  - **P3** — Asset Studio intake at `/studio`: scoped `POST/GET /api/v1/asset-jobs` with PNG/JPEG/WebP signature and size validation, generated storage names, local metadata persistence, lifecycle/task package copy/download, explicit no-script/no-CAD boundaries, and loading/empty/error/view-only states; 139/139 backend tests, 75/75 frontend tests, typecheck, lint and build pass (PR #14; live browser run pending)
  - **P6** — Integrations and Settings/About at `/integrations` and `/settings`: honest mock/configured status cards and checks (`GET /api/v1/integrations`, `POST /api/v1/integrations/{id}/test`), real local-storage probe, Azure configuration-only checks, plus POC/provider/data-location/version/stack/limitations/no-machine-control details (`GET /api/v1/settings/about`); 139/139 backend tests, 75/75 frontend tests, typecheck, lint and build pass (PR #14; live browser run pending)

## Task completion

Canonical tracker: `.planning/TASK-TRACKER.md` (data in `.planning/tasks.json`, CLI in `scripts/task-tracker.mjs`). Tracker updates land in the same PR as the task work.

| Owner | Done | In progress | Remaining |
|---|---|---|---|
| Shaman | S1–S7 | S8 (final recheck + PG 17 host run after K2/K3) | — |
| Khushi | K1, K2, K3 | — | K4–K8 |
| Pragathi | P1, P2, P3, P6 | — | P4, P5, P7, P8 |

**Next up (ready now):** S8 final verification, K4 (Knowledge Hub UI), K5 (Copilot provider). P3/P6 are complete in PR #14 for review.
**Contract review (POC waiver):** Cross-owner sign-off rows in `.planning/contracts/CONTRACTS-INDEX.md` are waived for this POC. Author-verified contracts, generated OpenAPI and tests are the acceptance basis; consumers confirm compatibility through their implementation PRs (P2 for S7 in PR #13, P4 for S6). Retrospective sign-off, if desired, moves to P8.
**Parked:** S8 final gate — backend/PostgreSQL/browser/tool gates passed in PR #7; K2/K3 passed SQLite + a local disposable PostgreSQL run (PG 18); Shaman's host PostgreSQL 17 run, `verify_s8` dev-upgrade branch `s6 → 0006`, and final S8 recheck remain (re-run at P8).

Run `node scripts/task-tracker.mjs` for a live summary and `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"` to mark a merged task done.

## Verification policy

Every completed task must record the exact command run and result. Planned, simulated, mocked, or inherited behavior is never recorded as verified implementation.

## Next actions

1. **K4 — Knowledge Hub UI (Khushi)**: upload/list/search/remove/index status against `/knowledge/search` and document endpoints.
2. **K5 — Copilot provider and grounded response (Khushi)**: local deterministic mode with citations from K3 results, explicit abstention when no approved evidence; must land before K6/K7.
3. **P3, P6 (Pragathi)** complete in PR #14 for review: Asset Studio intake and Integrations/Settings (live browser run pending). Next Pragathi work is P4/P5 after K7 and P7/P8 after dependencies.
4. **Shaman**: host PostgreSQL 17 suite + S8 final recheck; extend `verify_s8.py` dev-upgrade branch for `s6 → 0006`.
5. After K4/K5: K6 (Copilot UI), K7 (agent trace); then P4/P5/K8; then P7; then P8.
6. Fix documentation drift before release: README port/P1 status, root vs `backend/.env.example`, `docs/POC_LIMITATIONS_AND_PRODUCTION_BACKLOG.md`, Playwright config/e2e spec.
7. Keep tracker updates in the task PR itself; mark merged tasks done with `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"`.
