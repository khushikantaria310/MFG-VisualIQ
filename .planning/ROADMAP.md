# Roadmap: MFG VisualIQ

**Delivery target:** staged proof-of-concept delivery  
**Team:** Shaman, Khushi, Pragathi

## Phase 0 — Contracts and repository setup

- Create branch ownership and contribution rules
- Freeze API/domain boundaries
- Define asset/component, knowledge/citation, Copilot/trace, work-order, and UI contracts
- Record current foundation limitations honestly

**Deliverable:** clean repo, planning docs, contracts, branches, and runnable baseline.

## Phase 1 — Foundation and Asset Explorer (Shaman)

- Migrate reusable FastAPI/SQLAlchemy/Alembic foundation
- Add/verify demo roles, plant scope, seeded centrifugal pump, component metadata
- Preserve telemetry/escalation and existing test coverage
- Complete 3D viewer with selectable named component nodes
- Publish `/api/v1/health`, dashboard, assets, components contracts

**Deliverable:** user can open the demo pump, rotate/zoom, select impeller/bearing, and see metadata.

## Phase 2 — Product shell and Overview (Pragathi)

- VisualIQ navigation and premium industrial theme
- Overview metrics/activity/status cards backed by API data
- Responsive layout, loading/error/empty states, demo labels
- Quick actions into Asset Explorer, Knowledge Hub, and Asset Studio

**Deliverable:** coherent product shell around the foundation.

## Phase 3 — Knowledge Hub and Copilot (Khushi)

- PDF/TXT/Markdown ingestion with pending/processing/ready/failed status
- Chunk metadata, approved filtering, local full text and vector fallback
- Seed synthetic knowledge documents
- Grounded Copilot response, citations, source preview, abstention, follow-ups
- Knowledge/Copilot UI and contract tests

**Deliverable:** component-specific questions receive evidence-backed answers without Azure credentials.

## Phase 4 — Agent trace and Maintenance Center (Khushi + Pragathi)

- Pragathi: typed bounded orchestrator and trace API
- Khushi: trace visualization and Maintenance Center interface
- Shaman: adapt existing work-order persistence/state APIs without duplicating them
- Draft, edit, submit, approve/reject, comments, history, safety/missing info

**Deliverable:** user can inspect a trace and submit/approve/reject a local demo work order.

## Phase 5 — Asset Studio, Integrations, Settings (Khushi)

- Validated image intake and persisted simulated jobs
- Downloadable/copyable task prompt package
- Integration status and mock/real check behavior
- Settings/About and limitation disclosure

**Deliverable:** image-to-3D intake and integration journeys are honest and usable.

## Phase 6 — Integration, evaluation, and release

- Golden-question RAG evaluation
- API, frontend, unit, and Playwright happy path
- README, environment setup, seed/reset, limitations/backlog
- Full cross-owner review and final demo walkthrough

**MVP if schedule is constrained:** dashboard → pump component selection → seeded knowledge search → grounded local Copilot citation → work-order draft/approval.

## Dependency order

1. Contracts
2. Shaman foundation and asset APIs
3. Khushi shell and Pragathi knowledge contracts in parallel
4. Pragathi Copilot/trace backend and Khushi module UIs
5. Cross-module integration
6. Verification and documentation
