# MFG VisualIQ

Manufacturing visual intelligence workspace for exploring demo plant assets, understanding equipment through grounded knowledge, preparing maintenance workflows, and inspecting transparent AI-assisted traces.

## Team
- Shaman (`shaman177`) — Existing platform foundation, backend, RBAC, database, 3D asset viewer, asset/plant management, telemetry, escalation workflows, RAG foundation, AI fallback, approver/technician workspaces, and platform tests
- Khushi (`khushikantaria310`) — Product shell, VisualIQ UX, Overview dashboard, Asset Studio, Maintenance Center UI, Integrations, Settings/About, integration quality, and release documentation
- Pragathi (`pragathiprabhu13`) — Knowledge Hub, ingestion/search, grounded Copilot contracts and UX, explicit agent workflow traces, RAG evaluation, and AI-focused tests

## Product scope
See `.planning/PROJECT_PLAN.md` for the full architecture and implementation plan. Requirements are tracked in `.planning/REQUIREMENTS.md`; execution is tracked in `.planning/ROADMAP.md`, `.planning/PR-PLAN.md`, and `.planning/STATE.md`.

## Technology
- Frontend: React, TypeScript, Vite, Tailwind CSS, shadcn/ui-compatible components, Lucide, React Three Fiber, Drei, React Router, TanStack Query, Zustand, Recharts, React Hook Form, Zod
- Backend: Python 3.12+, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, Uvicorn
- Data: PostgreSQL as the primary local database; SQLite/NumPy fallback for isolated development and tests; optional pgvector
- AI: provider interfaces for local deterministic mode and optional Azure OpenAI; citations only from retrieved chunks
- Quality: Pytest, HTTPX, Ruff, Vitest, TypeScript, ESLint, Playwright, and a golden-question RAG evaluation

## Repository workflow
```text
main
├── feat/shaman
├── feat/khushi
└── feat/pragathi
```

No direct pushes to `main`. Every feature is developed on the owner branch, opened as a PR, reviewed, tested, and merged by that branch owner after the required approvals. See `.planning/PR-PLAN.md`.

## Local setup
The exact setup commands will be finalized in the implementation PRs. Local development must not require Docker or Azure credentials. PostgreSQL is the primary supported database; deterministic local AI mode is always available without cloud keys.

## Honesty rule
This is a proof of concept. Demo data, illustrative geometry, mock integrations, simulated job lifecycles, and deterministic AI mode must be explicitly labelled. No citation, integration, telemetry, AI capability, test result, or production-readiness claim may be presented unless it has been verified.
