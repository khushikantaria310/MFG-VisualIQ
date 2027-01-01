# State: MFG VisualIQ

**Last updated:** 2027-01-01
**Current phase:** Knowledge/Copilot backend and Knowledge Hub UI in review (K4/K5); K6 Copilot UI and K7 agent trace next
**Overall status:** 🟢 16/24 tasks done · 1 in progress · 7 not started — see `.planning/TASK-TRACKER.md`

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
  - **K4** — Knowledge Hub UI at `/knowledge` plus `GET/POST/DELETE /api/v1/knowledge/documents`: scoped listing/filters/pagination, generic scope upload dispatch, delete, upload form with validation, ingestion/provenance/approval status list, cited search panel, view-only/managers states; 145/145 backend + 80/80 frontend tests, typecheck, lint, build and `verify_s8 --sqlite` pass (PR #15; live browser run pending)
  - **K5** — grounded local Copilot `POST /api/v1/copilot/chat`: deterministic local provider over K3 approved citations, verbatim excerpts, sourced facts/hypotheses/suggested actions, follow-ups, asset/component context, explicit abstention with empty citations, `Local demo AI mode` label; 145/145 backend + 80/80 frontend tests, typecheck, lint, build and `verify_s8 --sqlite` pass (PR #15; Azure provider optional/unwired; live browser run pending)

## Task completion

Canonical tracker: `.planning/TASK-TRACKER.md` (data in `.planning/tasks.json`, CLI in `scripts/task-tracker.mjs`). Tracker updates land in the same PR as the task work.

| Owner | Done | In progress | Remaining |
|---|---|---|---|
| Shaman | S1–S7 | S8 (final recheck + PG 17 host run after K2/K3) | — |
| Khushi | K1, K2, K3, K4, K5 | — | K6, K7, K8 |
| Pragathi | P1, P2, P3, P6 | — | P4, P5, P7, P8 |

**Next up (ready now):** S8 final verification (Shaman), K6 (Copilot UI), K7 (agent orchestrator and trace).
**Contract review (POC waiver):** Cross-owner sign-off rows in `.planning/contracts/CONTRACTS-INDEX.md` are waived for this POC. Author-verified contracts, generated OpenAPI and tests are the acceptance basis; consumers confirm compatibility through their implementation PRs (P2 for S7 in PR #13, P4 for S6). Retrospective sign-off, if desired, moves to P8.
**Parked:** S8 final gate — backend/PostgreSQL/browser/tool gates passed in PR #7; K2/K3/K4/K5 passed SQLite + local disposable PostgreSQL run (PG 18) and `verify_s8 --sqlite`; Shaman's host PostgreSQL 17 run, `verify_s8` dev-upgrade branch `s6 → 0006`, and final S8 recheck remain (re-run at P8).

Run `node scripts/task-tracker.mjs` for a live summary and `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"` to mark a merged task done.

## Verification policy

Every completed task must record the exact command run and result. Planned, simulated, mocked, or inherited behavior is never recorded as verified implementation.

## Next actions

1. **K6 — Copilot UI and context (Khushi)**: Copilot UI using `/api/v1/copilot/chat`, citations/source previews, follow-ups, and selected asset/component context via `CopilotContextSlot`; uses S4/S5 viewer selection.
2. **K7 — Explicit agent orchestrator and trace (Khushi)**: bounded specialist steps with status/source refs/simulated-duration label; unblocks P4/P5 and K8.
3. **K8 — RAG evaluation and AI quality (Khushi)**: golden questions, citation correctness, no-evidence abstention, agent trace tests after K6/K7.
4. **Pragathi**: P4/P5 wait on K7; P7 waits on K4/K6 + P1–P6; P8 final gate; doc-drift fixes can ride along.
5. **Shaman**: host PostgreSQL 17 suite + S8 final recheck; extend `verify_s8.py` dev-upgrade branch for `s6 → 0006`.
6. Fix documentation drift before release: README port/P1 status, root vs `backend/.env.example`, `docs/POC_LIMITATIONS_AND_PRODUCTION_BACKLOG.md`, Playwright config/e2e spec.
7. Keep tracker updates in the task PR itself; mark merged tasks done with `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"`.
