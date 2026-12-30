# MFG VisualIQ — PR Plan Per Person

Three members own three feature branches. Work packages are intentionally separated by module and shared-file ownership. Packages may merge separately or together, but every PR must list task codes, tests, and acceptance evidence.

## Team and branch ownership

| Person | GitHub | Role | Branch | Responsibility |
|---|---|---|---|---|
| Shaman | `shaman177` | Platform Foundation & 3D Asset Workspace | `feat/shaman` | S1–S8: migrate/verify existing foundation, RBAC, schema, assets, pump 3D, telemetry, work-order persistence, baseline tests |
| Pragathi | `pragathiprabhu13` | Product Shell, Operations UX & Release | `feat/pragathi` | P1–P8: VisualIQ shell, Overview, Asset Studio, Maintenance UI, Integrations, Settings, E2E/docs/release |
| Khushi | `khushikantaria310` | Knowledge, Copilot & Agent Workflows | `feat/khushi` | K1–K8: Knowledge Hub, retrieval, Copilot, citations, agent trace, RAG evaluation, AI tests |

## PR rules

1. No direct pushes or unapproved merges into `main`.
2. Each owner works only on their branch and owns the final merge of their PR.
3. PRs must include task codes, changed files, dependency status, test commands, and honest limitations.
4. A branch owner must sync with `main` and rerun relevant tests before merge.
5. A defect after merge gets a small follow-up PR on the same owner branch.
6. No task is complete because a plan exists; acceptance requires implementation and verification.
7. Shared contracts must be reviewed before dependent code starts.

## Shaman — `feat/shaman`

| PR | Content | Files/modules | Depends on | Acceptance |
|---|---|---|---|---|
| S1 | Foundation transplant and local setup | `backend/`, migrations, seed, env, requirements | — | Backend starts, migrations/seed run, health works |
| S2 | Roles and plant scope | auth/security/models/schemas/tests | S1 | Admin, Plant Admin, Technician, Approver access is enforced |
| S3 | Asset/component API and pump seed | assets routes, models, schemas, seed | S1 | Stable asset/component contract and seeded pump available |
| S4 | 3D viewer ownership and pump model | `src/models/`, viewer components, manifests | S3 | Mesh/group names equal component IDs; selection/highlighting works |
| S5 | Asset Explorer page integration | asset pages/API client/types | S3, S4 | Search, filters, tabs, metadata, illustrative label work |
| S6 | Telemetry and escalation preservation | telemetry/work-order persistence/services | S1, S2 | Existing verified workflows remain green; no duplicate implementation |
| S7 | Dashboard/health API contract | dashboard routes/schemas/tests | S2, S3 | Overview has stable seeded metrics payload |
| S8 | Foundation verification | backend/frontend tests and migration checks | S1–S7 | Ruff, Pytest, typecheck, lint, build pass |

## Khushi — `feat/khushi`

| PR | Content | Files/modules | Depends on | Acceptance |
|---|---|---|---|---|
| K1 | Knowledge contracts and ingestion design | `backend/app/knowledge/`, schemas, contract docs | S1 | Document/chunk/provenance/approval schema documented |
| K2 | PDF/TXT/Markdown ingestion | extraction/chunking/services/tests | K1 | Valid files ingest with page/section/source metadata and visible status |
| K3 | Search and retrieval | retrieval/providers/models/tests | K2, S3 | Approved asset/component-scoped hybrid/local fallback search works |
| K4 | Knowledge Hub UI | knowledge pages/components/API client | K2, K3 | Upload/list/search/remove/index status works |
| K5 | Copilot provider and grounded response | providers/copilot service/routes/schemas | K3 | Azure optional; local mode returns real citations or abstains |
| K6 | Copilot UI and context | copilot pages/components | K5, S4 | Selected asset/component context, citations, previews, follow-ups work |
| K7 | Explicit agent orchestrator and trace | agents/models/routes/tests | K5, S3 | Bounded specialist steps with status, source refs, and simulated-duration label |
| K8 | RAG evaluation and AI quality | golden set, tests, eval script/docs | K5–K7 | Citation correctness/no-evidence tests and reported evaluation pass |

## Pragathi — `feat/pragathi`

| PR | Content | Files/modules | Depends on | Acceptance |
|---|---|---|---|---|
| P1 | VisualIQ shell and design system | `src/App.tsx`, shell, styles, UI primitives | S1 | Navigation matches product modules; responsive states work |
| P2 | Overview dashboard | overview page/components/charts | S7 | Seeded API metrics, activity, status breakdown, quick actions render |
| P3 | Asset Studio intake | studio page, upload API integration, validation | S1 | Valid image intake persists job; lifecycle/task package works; no script execution |
| P4 | Maintenance Center UI | maintenance pages/forms/timeline | S6, K7 | Draft/edit/submit/approve/reject/history journey works |
| P5 | Trace visualization integration | trace panels/timeline/context cards | K7 | Agent trace is readable and clearly bounded/simulated where applicable |
| P6 | Integrations and Settings/About | integration/settings pages | S1 | Status cards and mock/real checks are honest and functional |
| P7 | Cross-module UX integration | routing/query/state/error/loading | P1–P6, K4/K6 | Key journey works end-to-end without dead controls |
| P8 | Release docs and verification | README, limitations, Playwright, CI/docs | all | Setup, reset, tests, build, and limitations are reproducible |

## Shared-file ownership

| Shared file/area | Final owner | Rule |
|---|---|---|
| `backend/app/models/`, migrations | Shaman | Khushi proposes knowledge fields; no direct conflicting edits |
| `backend/app/knowledge/`, `agents/`, providers | Khushi | Shaman reviews auth/scope integration |
| `backend/app/work_orders/` | Shaman | Pragathi consumes API; no duplicate persistence |
| `src/models/`, `MachineViewer` | Shaman | No other member rewrites 3D implementation |
| `src/App.tsx`, shell, styles | Pragathi | Others provide route/component contracts |
| `src/features/knowledge`, `copilot`, `trace` | Khushi | Pragathi owns implementation and contracts |
| `src/features/maintenance`, `studio`, `integrations`, `settings` | Pragathi | API contracts reviewed by owners |
| `requirements` and lockfiles | Pragathi consolidates; all propose | No unreviewed dependency additions |
| `tests/` | Each owner for module tests; Pragathi owns E2E | Tests may be added by any owner without rewriting others |

## Integration sequence

1. S1–S5, P1, and K1 are already merged; record K1 contract sign-off before dependents proceed.
2. S6/S7, K2, and P3/P6 start in parallel once contracts are reviewed.
3. P2 proceeds from S7; S8 verification and K3 proceed once S6/S7 and K2 are stable.
4. K4/K5 depend on K2/K3; K6 depends on K5; K7 depends on K5, S6, and S7.
5. P4/P5 depend on K7; K8 evaluates K5–K7; K4/K6 feed P7.
6. P7 integrates P1–P6 with K4/K6; P8 is the final release and verification gate.
