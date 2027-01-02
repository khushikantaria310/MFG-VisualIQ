# State: MFG VisualIQ

**Last updated:** 2027-01-02
**Current phase:** Maintenance Center UI, bounded trace visualization, K8 RAG evaluation and P7 cross-module UX integration complete; S8 final verification remains, then P8 release gate
**Overall status:** 🟢 22/24 tasks done · 1 in progress · 1 not started — see `.planning/TASK-TRACKER.md`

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
  - **K6** — Copilot UI at `/copilot` + Asset Explorer slot: reusable `CopilotPanel` with grounded answers, citation source previews/download links, sections, follow-ups, abstention and scoped errors, asset/component context selector, and compact panel in `CopilotContextSlot`; 149/149 backend + 83/83 frontend tests, typecheck, lint, build and `verify_s8 --sqlite` pass (PR #16; live browser run pending)
  - **K7** — explicit bounded agent orchestrator/trace in `backend/app/agents/`: fixed allowlisted steps (Asset Context, Knowledge Retrieval, Diagnostic Assistant, Parts Lookup, optional Maintenance Draft), simulated-duration labels, source refs, local JSON run store under `STORAGE_DIR/copilot-runs`, `run_id` on chat, `GET /api/v1/copilot/runs/{run_id}` with org/plant scope; 149/149 backend + 83/83 frontend tests, typecheck, lint, build and `verify_s8 --sqlite` pass (PR #16; local JSON persistence, no migration; live browser run pending)
  - **P4** — Maintenance Center UI at `/maintenance`: scoped work-order queue with status filter, local demo drafts with validation, safety notes/missing information, evidence uploads/links, submit for approval, approver approve/reject comments/hold/QA-close, technician start/repair/submit-QA, and history timeline with explicit loading/empty/error/401/403/422/read-only states; 96/96 frontend + 149/149 backend tests, typecheck, lint and build pass (PR #18; live browser run pending)
  - **P5** — bounded trace visualization integrated into the Copilot answer flow: fetches `GET /api/v1/copilot/runs/{run_id}` and renders explicit bounded/simulated labels, context/posture cards, and Asset Context, Knowledge Retrieval, Diagnostic Assistant, Parts Lookup, and optional Maintenance Draft steps with status, duration labels, summaries, source refs and source cards; loading/error/retry/empty states covered; 96/96 frontend tests, typecheck, lint and build pass (PR #18; live browser run pending)
  - **K8** — golden-question RAG evaluation in `backend/app/knowledge/evaluation.py` + `backend/scripts/eval_rag.py`: 6 synthetic corpus docs, 8 golden cases across plant/asset-type/asset/part contexts, draft exclusion, unmatched and cross-plant abstention, citation correctness, expected-source hits, bounded agent-trace checks, deterministic JSON report; fixed retrieval evidence gating (content-token coverage/vector threshold) so hash-collision noise abstains; **8/8 PASS, all metrics 1.0, zero work orders created**; 152/152 backend (SQLite + PostgreSQL) + 96/96 frontend tests, typecheck, lint, build, ruff and `verify_s8 --sqlite` pass (PR #17)
  - **P7** — Cross-module UX integration: role-aware landing/sidebar guidance and role CTA for Admin, Plant Admin, Technician and Approver; authenticated `/api/v1/ws/live` demo stream with `Demo events only` labeling, connecting/live/reconnecting/offline/unauthorized/unavailable statuses, retry and latest-event navigation; Overview/Maintenance refresh on live events; Maintenance illustrative viewer with loading/error/retry and Asset/Copilot handoffs; `order`/`status`/`asset`/`component` query state; drafts and Copilot hydrate context from deep links; stale pending quick-action and placeholder copy removed; 106/106 frontend tests (`npm test -- --run`), `npm run typecheck`, `npm run lint` and `npm run build` pass; backend unchanged (`pytest -q`: 151/152; pre-existing Windows-only K8 eval temp-cleanup failure unrelated) (PR #19; live browser run pending)

## Task completion

Canonical tracker: `.planning/TASK-TRACKER.md` (data in `.planning/tasks.json`, CLI in `scripts/task-tracker.mjs`). Tracker updates land in the same PR as the task work.

| Owner | Done | In progress | Remaining |
|---|---|---|---|
| Shaman | S1–S7 | S8 (final recheck + PG 17 host run after K2–K8) | — |
| Khushi | K1, K2, K3, K4, K5, K6, K7, K8 | — | — |
| Pragathi | P1, P2, P3, P4, P5, P6, P7 | — | P8 |

**Next up (ready now):** S8 final verification (Shaman). P8 remains blocked until S8.
**Contract review (POC waiver):** Cross-owner sign-off rows in `.planning/contracts/CONTRACTS-INDEX.md` are waived for this POC. Author-verified contracts, generated OpenAPI and tests are the acceptance basis; consumers confirm compatibility through their implementation PRs (P2 for S7 in PR #13, P4 for S6). Retrospective sign-off, if desired, moves to P8.
**Parked:** S8 final gate — backend/PostgreSQL/browser/tool gates passed in PR #7; K2–K8 passed SQLite + local disposable PostgreSQL run (PG 18) and `verify_s8 --sqlite`; Shaman's host PostgreSQL 17 run, `verify_s8` dev-upgrade branch `s6 → 0006`, and final S8 recheck remain (re-run at P8).

Run `node scripts/task-tracker.mjs` for a live summary and `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"` to mark a merged task done.

## Verification policy

Every completed task must record the exact command run and result. Planned, simulated, mocked, or inherited behavior is never recorded as verified implementation.

## Next actions

1. **P8 — Release docs and verification (Pragathi)**: README rewrite, Windows/macOS/Linux setup/reset, limitations/backlog doc, Playwright config/happy path, final gates (after S8).
2. **Shaman**: host PostgreSQL 17 suite + S8 final recheck; extend `verify_s8.py` dev-upgrade branch for `s6 → 0006`; final S8 verification at P8.
3. Fix documentation drift before release: README port/P1 status, root vs `backend/.env.example`, `docs/POC_LIMITATIONS_AND_PRODUCTION_BACKLOG.md`, Playwright config/e2e spec.
4. Keep tracker updates in the task PR itself; mark merged tasks done with `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"`.
