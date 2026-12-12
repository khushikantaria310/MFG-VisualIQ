# MFG VisualIQ — Project Plan

## What This Is

MFG VisualIQ is an enterprise-style manufacturing visual intelligence proof of concept. It combines an interactive equipment workspace, local knowledge retrieval, grounded Copilot assistance, transparent specialist workflow traces, image-to-3D intake simulation, and human-controlled maintenance approval.

The existing PlantGuard repository is a reusable foundation only. It is not treated as proof that VisualIQ requirements are complete.

## Core value

Help a maintenance or reliability user move from **asset → component → evidence → explanation → reviewable maintenance action** without claiming live telemetry, production integrations, real CAD generation, or autonomous machine control.

## Existing foundation assigned to Shaman

The following capabilities already exist in the earlier repository and will be migrated, verified, and adapted by Shaman:

- FastAPI backend and SQLAlchemy database models
- Authentication and role-based access
- PostgreSQL/SQLite support
- Three.js/React Three Fiber asset viewer
- Asset and plant management
- Telemetry simulation
- Work-order escalation workflows
- Document ingestion and RAG search foundation
- AI provider fallback logic
- Approver and technician workspaces
- Automated tests, lint, type checks, and frontend build
- **3D asset viewer ownership, including the procedural/GLB model work**

## Team boundaries

### Shaman — Platform Foundation and 3D Asset Workspace
Owns backend platform migration, schema/migrations/seed, auth/RBAC, plant scope, asset APIs, dashboard data APIs, the complete 3D viewer and pump component model, asset explorer behavior, telemetry/escalation preservation, and baseline test harness.

### Pragathi — Product Shell, Operations UX, Integration, and Release
Owns VisualIQ navigation/design system, Overview experience, Asset Studio UI/API integration, Maintenance Center UI and approval experience, Integrations, Settings/About, cross-module state wiring, E2E integration, README, limitations/backlog, and release verification.

### Khushi — Knowledge, Copilot, and Transparent AI Workflows
Owns document ingestion/chunking/search, embedding/retrieval contracts, knowledge UI, Copilot API/provider contracts, deterministic grounded responses, citation enforcement, agent orchestrator/trace contracts, RAG evaluation, and AI-focused tests.

## Shared contracts before implementation

1. Shaman publishes asset/component/API contracts first.
2. Khushi publishes knowledge chunk, citation, Copilot response, and trace schemas.
3. Pragathi publishes navigation, page, and UI state contracts.
4. All three approve contracts before dependent implementation begins.

## Key decisions

| Decision | Rationale | Outcome |
|---|---|---|
| PostgreSQL primary; SQLite/NumPy fallback | Matches target stack while keeping tests and offline demos usable | PostgreSQL is documented as primary; fallback never implies production equivalence |
| Explicit Python orchestrator; no LangChain/LangGraph | Transparent bounded POC workflows are easier to inspect and test | Typed specialist steps with allowlisted operations |
| Local deterministic AI mode | Azure credentials must not be required | Answers cite retrieved evidence or abstain |
| Existing 3D foundation owned by Shaman | Avoids duplicating the already-built viewer and model work | Pragathi consumes viewer contracts; no competing 3D implementation |
| Feature branches and owner merges | Enables independent review and low-conflict integration | `feat/shaman`, `feat/pragathi`, `feat/khushi` |

## Honesty rule

Only demo implemented and verified behavior. Label synthetic documents, demo geometry, mock adapters, simulated durations, simulated image-to-3D lifecycle, and local AI mode. Never fabricate citations, results, integrations, or test output.
