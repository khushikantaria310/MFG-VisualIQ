# State: MFG VisualIQ

**Last updated:** 2027-01-01
**Current phase:** Foundation backend, Asset Explorer and K2 ingestion merged; K3 retrieval next; remaining modules starting
**Overall status:** 🟢 10/24 tasks done · 1 in progress — see `.planning/TASK-TRACKER.md`

## Repository status

- Public repository: `khushikantaria310/MFG-VisualIQ`
- Default branch: `main` (protected; merge through PRs)
- Features merged on `main`:
  - **S1, S3** — foundation, plant-scoped asset/component APIs, pump seed (PR #1)
  - **K1** — knowledge contracts and ingestion design (PR #2; cross-owner sign-off waived for POC — see Contract review below)
  - **P1** — VisualIQ shell and design system, 8 module routes (PR #3)
  - **S2, S4, S5** — RBAC/plant scope, interactive 3D viewer (19-part catalog), Asset Explorer (PR #4)
  - Integration sequence corrected (PR #5)
  - Task tracker added and project state refreshed (PR #6)
  - **S6, S7, S8 (verification)** — telemetry/escalation and work-order lifecycle, typed live events, scoped dashboard/health API, migration guards, 122 backend tests and four-role browser checks (PR #7; see `backend/PR-S6-S7.md`, `backend/PR-S8.md`)
  - Task tracker/STATE synced after PR #7, including POC contract-review waiver (PR #8)
  - **K2** — PDF/TXT/Markdown ingestion behind `on_document_uploaded`: migration `0006_knowledge_contract_fields`, extraction, structure-aware chunking, deterministic 768-dim hash embeddings, safe failures, PostgreSQL `search_tsv`; 129/129 tests on SQLite and PostgreSQL (PR #10; see `.planning/contracts/K1-knowledge-ingestion-contract.md`)

## Task completion

Canonical tracker: `.planning/TASK-TRACKER.md` (data in `.planning/tasks.json`, CLI in `scripts/task-tracker.mjs`).

| Owner | Done | In progress | Remaining |
|---|---|---|---|
| Shaman | S1–S7 | S8 (final recheck + PG 17 host run after K2) | — |
| Khushi | K1, K2 | — | K3–K8 |
| Pragathi | P1 | — | P2–P8 |

**Next up (ready now):** K3 (retrieval, critical path), P2, P3, P6.
**Contract review (POC waiver):** Cross-owner sign-off rows in `.planning/contracts/CONTRACTS-INDEX.md` are waived for this POC. Author-verified contracts, generated OpenAPI and tests are the acceptance basis; consumers confirm compatibility through their implementation PRs (P2 for S7, P4 for S6). Retrospective sign-off, if desired, moves to P8.
**Parked:** S8 final gate — backend/PostgreSQL/browser/tool gates passed in PR #7; K2 passed SQLite + a local disposable PostgreSQL run (PG 18) and `verify_s8 --sqlite`; Shaman's host PostgreSQL 17 run, `verify_s8` dev-upgrade branch `s6 → 0006`, and final S8 recheck remain (re-run at P8).

Run `node scripts/task-tracker.mjs` for a live summary and `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"` to mark a merged task done.

## Verification policy

Every completed task must record the exact command run and result. Planned, simulated, mocked, or inherited behavior is never recorded as verified implementation.

## Next actions

1. **K3 — Search and retrieval (Khushi)**: hybrid vector + lexical RRF over ready+approved chunks, scoped by org/plant, citations from persisted `doc_chunks.id`; decide NumPy vs pure-Python cosine (NumPy is not in `requirements.txt`).
2. **P2, P3, P6 (Pragathi)** in parallel: Overview dashboard from `openapi-dashboard.json`, Asset Studio intake, Integrations/Settings.
3. **Shaman**: host PostgreSQL 17 suite + S8 final recheck; extend `verify_s8.py` dev-upgrade branch for `s6 → 0006`; review `0006` ownership note if desired.
4. After K3: K4 and K5; then K6/K7; then P4/P5/K8; then P7; then P8.
5. Fix documentation drift before release: README port/P1 status, root vs `backend/.env.example`, `docs/POC_LIMITATIONS_AND_PRODUCTION_BACKLOG.md`, Playwright config/e2e spec.
6. Mark each merged task done with `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>"` and update this file after every merged PR.
