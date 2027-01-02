# MFG VisualIQ — Task Tracker

**Last updated:** 2027-01-02  
**Source of truth:** `.planning/tasks.json` (edit via `node scripts/task-tracker.mjs done <ID> --evidence "PR #N"`)  
**Plan:** `.planning/PR-PLAN.md` · **Integration sequence:** `.planning/PR-PLAN.md#integration-sequence`

Progress: **22/24 done** · 1 in progress · 1 not started

## Status legend

| Value | Meaning |
|---|---|
| ✅ Done | `done` |
| 🟡 In progress | `in_progress` |
| ⛔ Blocked | `blocked` |
| ⬜ Not started | `todo` |

## Next up (all dependencies done)

- **S8** — Foundation verification (Shaman) · S6 migration guard corrected. Integrated PG17 host run and Asset Explorer 393px overflow at 390px pending (PR-S8.md). Re-run at P8

## All tasks

| Done | Task | Description | Owner | Depends on | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|
| [x] | **S1** | Foundation transplant and local setup | Shaman | — | ✅ Done | PR #1 |  |
| [x] | **S2** | Roles and plant scope | Shaman | S1 | ✅ Done | PR #4 |  |
| [x] | **S3** | Asset/component API and pump seed | Shaman | S1 | ✅ Done | PR #1 |  |
| [x] | **S4** | 3D viewer ownership and pump model | Shaman | S3 | ✅ Done | PR #4 |  |
| [x] | **S5** | Asset Explorer page integration | Shaman | S3, S4 | ✅ Done | PR #4 |  |
| [x] | **S6** | Telemetry and escalation preservation | Shaman | S1, S2 | ✅ Done | PR #7 | Backend verified: 122/122 SQLite + 122/122 PostgreSQL 17; consumer screens pending (P4/P7) |
| [x] | **S7** | Dashboard/health API contract | Shaman | S2, S3 | ✅ Done | PR #7 | Dashboard API verified; P2 Overview pending (Pragathi) |
| [ ] | **S8** | Foundation verification | Shaman | S1, S2, S3, S4, S5, S6, S7 | 🟡 In progress | PR #7 · backend/PR-S8.md | S6 migration guard corrected. Integrated PG17 host run and Asset Explorer 393px overflow at 390px pending (PR-S8.md). Re-run at P8 |
| [x] | **K1** | Knowledge contracts and ingestion design | Khushi | S1 | ✅ Done | PR #2 | Merged; contract sign-off rows for Shaman/Pragathi still pending |
| [x] | **K2** | PDF/TXT/Markdown ingestion | Khushi | K1 | ✅ Done | PR #10 | Ingestion verified 129/129 SQLite + PostgreSQL suite; PG 17 host recheck remains with S8 (Shaman) |
| [x] | **K3** | Search and retrieval | Khushi | K2, S3 | ✅ Done | PR #12 | Scoped hybrid retrieval verified 133/133 SQLite + PostgreSQL suite; K4/K5 unblocked |
| [x] | **K4** | Knowledge Hub UI | Khushi | K2, K3 | ✅ Done | PR #15 | Knowledge Hub UI + /knowledge/documents endpoints verified: 145 backend + 80 frontend tests; live browser run pending |
| [x] | **K5** | Copilot provider and grounded response | Khushi | K3 | ✅ Done | PR #15 | Local deterministic grounded Copilot verified: 145 backend + 80 frontend tests; Azure provider optional/unwired; K6/K7 unblocked |
| [x] | **K6** | Copilot UI and context | Khushi | K5, S4 | ✅ Done | PR #16 | Copilot UI/context verified: 149 backend + 83 frontend tests, typecheck, lint, build; live browser run pending |
| [x] | **K7** | Explicit agent orchestrator and trace | Khushi | K5, S3, S6, S7 | ✅ Done | PR #16 | Bounded agent trace + scoped runs verified: 149 backend + 83 frontend tests, verify_s8 --sqlite; local JSON run store; unblocks P4/P5/K8 |
| [x] | **K8** | RAG evaluation and AI quality | Khushi | K5, K6, K7 | ✅ Done | PR #17 | Golden RAG eval 8/8 (citation 1.0, abstention 1.0, trace 1.0); 152 backend + 83 frontend tests; retrieval evidence gating tightened |
| [x] | **P1** | VisualIQ shell and design system | Pragathi | S1 | ✅ Done | PR #3 |  |
| [x] | **P2** | Overview dashboard | Pragathi | S7 | ✅ Done | PR #13 | Overview dashboard verified from S7 contract fixture: 52/52 frontend tests, typecheck, lint, build; live browser/backend run pending |
| [x] | **P3** | Asset Studio intake | Pragathi | S1 | ✅ Done | PR #14 | Asset Studio verified: 139/139 backend tests, 75/75 frontend tests, typecheck, lint, build; simulated intake with local metadata persistence; live browser check pending |
| [x] | **P4** | Maintenance Center UI | Pragathi | S6, K7 | ✅ Done | PR #18 | Maintenance Center UI at /maintenance verified: draft/edit/evidence/submit/approve/reject/hold/QA-close/technician/history with loading/empty/error/permission states; 96 frontend + 149 backend tests, typecheck, lint, build; live browser run pending |
| [x] | **P5** | Trace visualization integration | Pragathi | K7 | ✅ Done | PR #18 | Bounded trace UI in Copilot answer flow verified: timeline/context cards/status/duration labels/summaries/sources and loading/error/retry/empty states; 96 frontend tests, typecheck, lint, build; live browser run pending |
| [x] | **P6** | Integrations and Settings/About | Pragathi | S1 | ✅ Done | PR #14 | Integrations and Settings/About verified: 139/139 backend tests, 75/75 frontend tests, typecheck, lint, build; mock/configuration checks honest, local storage probe real; live browser check pending |
| [x] | **P7** | Cross-module UX integration | Pragathi | P1, P2, P3, P4, P5, P6, K4, K6 | ✅ Done | PR #19 | Role-aware landing/nav, authenticated demo live stream with honest labels/retry/latest-event refresh, Maintenance illustrative viewer + query deep links, Copilot query context, and no stale pending controls; 106/106 frontend tests, typecheck, lint and build pass; backend unchanged (151/152; pre-existing K8 Windows temp-cleanup failure unrelated); live browser run pending |
| [ ] | **P8** | Release docs and verification | Pragathi | all | ⬜ Not started | — | Final gate |

## How to mark a task done

1. Confirm the task PR is **merged into `main`** and its verification evidence is recorded.
2. Mark it done: `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>" [--note "..."]`.
3. This updates `.planning/tasks.json` and regenerates this file.
4. Update `.planning/STATE.md` (current phase, next actions) per the verification policy.
5. Commit both files (and the script output) on the owner branch/PR.

Rules: only merged, verified work is `done`; planned, simulated, mocked, or inherited behavior stays `todo`.
