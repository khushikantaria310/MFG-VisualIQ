# S1 Foundation Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Pragathi, Khushi | **Date:** 2026-12-16 | **Version:** 0.2.2

---

## Changelog (v0.2.1 -> v0.2.2)

- Bumped version to `0.2.2` and date to `2026-12-16`.
- Referenced `S2-roles-plant-scope-contract.md` (`v0.1.1`) as the authority for the four roles (`admin`, `plant_admin`, `technician`, `approver`) and plant-scope dependency (`resolve_scoped_plant_id`) in Section 9 and cross-references.
- Noted Python `3.12+` project target (author-verified on Python `3.14.4`, consistent with `S8-verification-contract.md`).

## Changelog (v0.2 -> v0.2.1)

- Bumped version to `0.2.1` (`Status: PROPOSED FOR REVIEW | Date: 2026-12-13`).
- Replaced the single v0.2 work-order close hook in `backend/app/work_orders/hooks.py` with the three exact original `app.rag_hook` functions (`auto_embed_closed_work_order`, `summarize_part_history`, `summarize_repair_compliance`), documenting signatures, original return types, S1 not-configured stub behavior, and response fields fed [`app/rag_hook.py`, `app/routers/workspaces.py`].
- Kept `GET /api/v1/ai/status` (`require_admin`, `workspaces.py:174`) in S1 as a fixed not-configured stub matching `get_ai_status_summary()` keys [`app/ai_status.py:46-70`]; real provider logic stays with Khushi (K5) and Pragathi's Integrations page (P6) builds against this route.
- Added per-test analysis for every test calling `/api/v1/ai/status` or the three work-order hook sites, confirming the **14 of 17 stay in S1, 3 deferred to Khushi** split.
- Updated **Decisions** and **Sign-off** tables for the three work-order hooks and `/api/v1/ai/status` stub, and added `_source/backend/app/ai_status.py` to the Evidence log.

## Changelog (v0.1 -> v0.2)

- Updated status to `PROPOSED FOR REVIEW` and version to `0.2`.
- Added **Decisions** table near the top and **Sign-off** table at the end.
- Kept `app/quotas.py` and `app/routers/documents.py` in S1 (`move` instead of `skip`) because existing routers and tests depend on them; removed them from the SKIP list.
- Kept `app/rag_hook.py` out of S1 (`skip`) and replaced its call sites in `workspaces.py` and `documents.py` with documented no-op extension hooks in `backend/app/work_orders/hooks.py` and `on_document_uploaded` for Khushi to implement in K-tasks.
- Updated test baseline to **14 of 17 tests stay in S1, 3 deferred to Khushi** (`test_phase_e_ai_and_rag.py` [2] + `test_ollama_startup_check_falls_back_to_mock` in `test_phase_a_rbac_and_schema.py` [1]), with a per-file breakdown table.
- Locked S1 work-order routes to existing `/api/v1/approver/...` and `/api/v1/technician/...` endpoints; deferred thin `/api/v1/work-orders` aliases (`API_CONTRACTS.md`) to S6.
- Removed `pillow` and `numpy` from S1 `requirements.txt`; kept all other core packages.
- Prohibited `Base.metadata.create_all()` at app startup/middleware outside tests; Alembic (`alembic upgrade head`) is the sole schema path and added to Done criteria.
- Set `DEV_MODE` default to `False` in `backend/app/config.py` (changed from `True` in `_source`) and `DEV_MODE=true` in `.env.example` for local dev.
- Left PlantGuard legacy names (`@plantguard.io`, `cmms_session` / `cmms_refresh`, `plantguard_test`) unchanged in S1, noting a follow-up rename PR after S1 is green.
- Confirmed `500` JSON error handler, port `8000`, and `GET /api/v1/health` shape `{status, version, database, vector_mode}` as S1 scope.
- Removed resolved open questions; kept only open items with assigned owners (`pillow` -> Pragathi) and added `_source/backend/app/rag_hook.py` to the Evidence log.

---

## Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| `quotas.py` & `documents.py` | Keep both in S1 (`move`); `documents.py` uses no-op ingestion hook | Khushi (hook), Pragathi |
| Work-order hooks (`rag_hook.py`) | Skip `rag_hook.py`; define `backend/app/work_orders/hooks.py` with the 3 original names/signatures (`auto_embed_closed_work_order`, `summarize_part_history`, `summarize_repair_compliance`) as not-configured S1 stubs | Khushi |
| `GET /api/v1/ai/status` stub | Keep route (`require_admin`) in S1 returning a fixed not-configured stub matching `get_ai_status_summary()` keys; real implementation in K5 | Khushi, Pragathi (P6 consumes route) |
| Document ingestion hook | Replace `rag_service.ingest_document*` in `documents.py` with `on_document_uploaded` no-op hook | Khushi |
| Test baseline | 14 of 17 tests stay in S1; 3 AI/Ollama tests move to Khushi | Khushi |
| Work-order routes | Keep `/api/v1/approver/...` and `/api/v1/technician/...` in S1; add `/api/v1/work-orders` aliases in S6 | Pragathi (P4 builds on existing routes first) |
| S1 `requirements.txt` | Remove `pillow` and `numpy`; keep remaining 15 core/test/lint packages; AI/RAG deps stay with Khushi | Pragathi (dependency consolidation) |
| Schema initialization | Remove `Base.metadata.create_all()` from app startup/middleware; Alembic only | Team (informational) |
| `DEV_MODE` default | Default `False` in `backend/app/config.py`; set `DEV_MODE=true` in `.env.example` | Team (informational) |
| PlantGuard naming | Keep `@plantguard.io`, `cmms_session`/`cmms_refresh`, `plantguard_test` in S1; rename in follow-up PR | Team (informational) |
| Health & 500 handler | Keep port `8000`, `500` JSON handler, and `{status, version, database, vector_mode}` | Pragathi, Khushi |

---

## 1. Purpose and scope

S1 transplants the reusable backend foundation from `_source/backend/` into `backend/` at the repository root and makes it runnable locally without Docker or cloud AI keys [`PR-PLAN.md` S1; `REQUIREMENTS.md` PLAT-01].

**What S1 delivers:**
- Clean `backend/` package layout with modular models, routers, work-order module boundary, Alembic migrations, and idempotent seed CLI [`PR-PLAN.md` S1].
- Explicit `.env` configuration loading (`pydantic-settings`), PostgreSQL primary database support, and SQLite fallback for local dev and tests [`app/config.py`, `app/database.py`, `.env.example`].
- Working `GET /api/v1/health` endpoint [`app/main.py`].
- Existing authentication, user/plant/asset-type/asset/rule/quota/document-storage CRUD, telemetry simulation, escalation tick, and `/approver/*` + `/technician/*` work-order workflows preserved with **14 of 17** baseline tests passing (3 AI/Ollama tests deferred to Khushi) and `ruff` clean.

**What S1 does not deliver:**
- **S2:** `plant_admin` role and consistent plant-scope enforcement (`resolve_scoped_plant_id`) across all business endpoints [`PR-PLAN.md` S2].
- **S3:** Public-to-authenticated Asset Explorer endpoints (`GET /api/v1/assets/{id}/components`, `is_demo` / `geometry_is_illustrative` flags, component metadata) [`PR-PLAN.md` S3].
- **S6:** Thin `/api/v1/work-orders` aliases from `API_CONTRACTS.md` [`PR-PLAN.md` S6; `API_CONTRACTS.md`].
- **K1–K8 (Khushi):** Knowledge ingestion/chunking/search (`rag_service`), AI providers (`ai_router`, `ai_status`), Copilot, and agent trace modules [`PR-PLAN.md` K1–K8].
- **P1–P8 (Pragathi):** Frontend shell, Overview UI, Asset Studio, Maintenance UI, Integrations, Settings/About [`PR-PLAN.md` P1–P8].
- Dockerfiles or container orchestration [`REQUIREMENTS.md` PLAT-01].

---

## 2. Repository layout

Target directory tree under `backend/` (PROPOSED split from `_source/backend/` to match the "Shared-file ownership" table in `.planning/PR-PLAN.md`):

| Path | Purpose | Owner | Rule / Notes |
|---|---|---|---|
| `backend/app/main.py` | FastAPI app, lifespan, CORS, router mounting, health route | Shaman | Foundation entrypoint [`app/main.py`] |
| `backend/app/config.py` | `Settings` loaded from `.env` | Shaman | Explicit `.env` loading [`app/config.py`] |
| `backend/app/database.py` | SQLAlchemy engine, `SessionLocal`, `Base`, `get_db` | Shaman | PG primary + SQLite fallback [`app/database.py`] |
| `backend/app/errors.py` | `ApiException` and exception handlers (incl. `500` JSON) | Shaman | Shared JSON error shape [`app/errors.py`] |
| `backend/app/security.py` | Password hashing, JWT cookies/headers, `get_current_user`, `require_roles` | Shaman | Auth & RBAC [`app/security.py`] |
| `backend/app/audit.py` | `write_audit` helper | Shaman | Audit trail [`app/audit.py`] |
| `backend/app/quotas.py` | Organization plan usage & quota checks | Shaman | Preserved in S1 [`app/quotas.py`] |
| `backend/app/schemas.py` | Shared Pydantic v2 request/response schemas (or `app/schemas/` PROPOSED) | Shaman | Typed API schemas [`app/schemas.py`] |
| `backend/app/models/` | Split SQLAlchemy ORM models package (PROPOSED; currently `app/models.py`) | Shaman | Final owner; Khushi proposes knowledge fields [`PR-PLAN.md`] |
| `backend/app/work_orders/` | Work-order workflow service, `hooks.py` (`auto_embed_closed_work_order`, `summarize_part_history`, `summarize_repair_compliance`) | Shaman | Pragathi consumes API; Khushi implements `hooks.py` in K-tasks [`PR-PLAN.md`] |
| `backend/app/routers/` | Versioned `/api/v1` routers (`auth`, `users`, `plans`, `plants`, `asset_types`, `assets`, `rules`, `dashboard`, `telemetry`, `documents`, `work_orders`) | Shaman | Platform/asset/WO routes; Khushi owns ingestion hook & adds copilot/trace routes later [`PR-PLAN.md`] |
| `backend/app/knowledge/` | Knowledge ingestion, chunking, retrieval (added in K1–K3; optional `hooks.py` for `on_document_uploaded`) | Khushi | Shaman reviews auth/scope integration [`PR-PLAN.md`] |
| `backend/app/agents/`, `backend/app/providers/` | Bounded agent orchestrator & AI providers (not in S1) | Khushi | Added in K3–K7 [`PR-PLAN.md`] |
| `backend/app/manifests/` | Canonical machine `.manifest.json` files + `manifests_loader.py` | Shaman | Single source of truth for S3/S4 [`app/manifests/`] |
| `backend/app/data/` | Simulated replay inputs (`pump_telemetry.csv`, `mixer_telemetry.json`) | Shaman | Demo telemetry [`app/data/`] |
| `backend/app/telemetry_engine.py`, `scheduler.py`, `ws_manager.py` | Telemetry replay, rule evaluation, escalation tick, WebSocket manager | Shaman | Preserved in S1/S6 [`app/telemetry_engine.py`] |
| `backend/app/seed/` (or `backend/app/seed.py`) | Idempotent base and `--demo` seeding | Shaman | Base/demo assets & users; Khushi owns synthetic KB doc seeding [`PR-PLAN.md`, `app/seed.py`] |
| `backend/alembic/` & `backend/alembic.ini` | Alembic migrations (`0001`–`0003`) | Shaman | Final owner; Khushi proposes knowledge fields [`PR-PLAN.md`] |
| `backend/tests/` | Pytest suite (`conftest.py`, `test_*.py`) | Shaman (platform) / Each owner (module tests) | Owners add module tests without rewriting others [`PR-PLAN.md`] |
| `backend/scripts/` | Utility scripts (e.g., seed/reset helpers) | Shaman (ops) / Khushi (`eval_rag.py`) | `eval_rag.py` deferred to K8 [`PR-PLAN.md`] |
| `backend/requirements.txt` | Python package requirements | Pragathi consolidates; all propose | No unreviewed dependency additions [`PR-PLAN.md`] |
| `backend/pytest.ini`, `backend/ruff.toml` | Test and lint config | Shaman | Baseline quality config [`pytest.ini`, `ruff.toml`] |

---

## 3. Migration map

### 3.1 File migration map (`_source/backend/` -> `backend/`)

| Old path (`_source/backend/...`) | New location (`backend/...`) | Action | Notes |
|---|---|---|---|
| `app/__init__.py` | `app/__init__.py` | `move` | Package marker |
| `app/main.py` | `app/main.py` | `move` | Remove `ai_status` import/call, `ai` router mount, and `Base.metadata.create_all()` outside tests [`app/main.py`] |
| `app/config.py` | `app/config.py` | `move` | Set `DEV_MODE: bool = False` (PROPOSED); skip AI-only settings (`GEMINI_*`, `GROQ_*`, `OLLAMA_*`, `AI_*`); align `SQLITE_FALLBACK_URL` (PROPOSED) |
| `app/database.py` | `app/database.py` | `move` | PG primary + SQLite fallback [`app/database.py`] |
| `app/errors.py` | `app/errors.py` | `move` | Add `500` JSON handler (PROPOSED) [`app/errors.py`] |
| `app/security.py` | `app/security.py` | `move` | JWT + bcrypt + rate limiter + role deps [`app/security.py`] |
| `app/audit.py` | `app/audit.py` | `move` | Audit log writer [`app/audit.py`] |
| `app/quotas.py` | `app/quotas.py` | `move` | **Kept in S1** (used by `users.py`, `assets.py`, `plans.py`, `documents.py`, `test_roles_and_quotas.py`) [`app/quotas.py`] |
| `app/schemas.py` | `app/schemas.py` | `keep` | Or `split` per domain later |
| `app/models.py` | `app/models/` package | `split` | PROPOSED: split by domain (see Section 3.2) |
| `app/manifests_loader.py` | `app/manifests_loader.py` | `move` | Loads 3 manifests [`app/manifests_loader.py`] |
| `app/manifests/*.manifest.json` | `app/manifests/*.manifest.json` | `move` | 3 files (`chlf_12_20`, `fanel_mikser`, `nis_50_32_160`) |
| `app/data/*` | `app/data/*` | `move` | `pump_telemetry.csv`, `mixer_telemetry.json` |
| `app/scheduler.py` | `app/scheduler.py` | `move` | APScheduler escalation & telemetry replay [`app/scheduler.py`] |
| `app/ws_manager.py` | `app/ws_manager.py` | `move` | WebSocket live broadcast manager [`app/ws_manager.py`] |
| `app/telemetry_engine.py` | `app/telemetry_engine.py` | `move` | Rule eval + escalation tick [`app/telemetry_engine.py`] |
| `app/seed.py` | `app/seed.py` (or `app/seed/`) | `split` | Remove `rag_service.ingest_document_sync` & synthetic KB doc seeding in S1 (deferred to Khushi K2) [`app/seed.py`] |
| `app/routers/auth.py` | `app/routers/auth.py` | `move` | Auth endpoints [`app/routers/auth.py`] |
| `app/routers/users.py` | `app/routers/users.py` | `move` | Keep `quotas.py` usage [`app/routers/users.py`] |
| `app/routers/plans.py` | `app/routers/plans.py` | `move` | Keep `quotas.py` usage [`app/routers/plans.py`] |
| `app/routers/plants.py` | `app/routers/plants.py` | `move` | Plant CRUD [`app/routers/plants.py`] |
| `app/routers/asset_types.py` | `app/routers/asset_types.py` | `move` | Asset type & manifest part routes [`app/routers/asset_types.py`] |
| `app/routers/assets.py` | `app/routers/assets.py` | `move` | Keep `quotas.py` & `doc_to_out` usage [`app/routers/assets.py`] |
| `app/routers/rules.py` | `app/routers/rules.py` | `move` | 3-tier rule CRUD [`app/routers/rules.py`] |
| `app/routers/dashboard.py` | `app/routers/dashboard.py` | `move` | Dashboard, audit log, command center [`app/routers/dashboard.py`] |
| `app/routers/telemetry.py` | `app/routers/telemetry.py` | `move` | Telemetry, alerts, WS live [`app/routers/telemetry.py`] |
| `app/routers/documents.py` | `app/routers/documents.py` | `move` | **Kept in S1**; replace `rag_service.ingest_document*` calls with `on_document_uploaded` no-op hook (Section 3.3) [`app/routers/documents.py`] |
| `app/routers/workspaces.py` | `app/work_orders/` + `app/routers/work_orders.py` | `split` | PROPOSED: keep `/approver/*`, `/technician/*`, and `GET /api/v1/ai/status` (`require_admin` stub); replace `rag_hook.py` import with `app/work_orders/hooks.py` (Section 3.3) [`app/routers/workspaces.py`] |
| `app/routers/ai.py` | — | `skip` | **SKIP list** (Khushi K5) |
| `alembic.ini`, `alembic/*` | `alembic.ini`, `alembic/*` | `move` | Revisions `0001_initial`, `0002_plant_asset_documents`, `0003_full_platform_schema` |
| `pytest.ini`, `ruff.toml` | `pytest.ini`, `ruff.toml` | `move` | Test and lint config |
| `requirements.txt` | `requirements.txt` | `split` | Keep 15 core/test/lint packages; remove `pillow` & `numpy`; AI/RAG deps to Khushi (Section 12) |
| `tests/` (`conftest.py`, `test_auth.py`, `test_assets_and_rules.py`, `test_roles_and_quotas.py`, `test_phase_b_admin.py`, `test_phase_c_telemetry_and_escalation.py`, `test_phase_d_workflows.py`) | `tests/*` | `move` | 11 tests stay intact |
| `tests/test_phase_a_rbac_and_schema.py` | `tests/test_phase_a_rbac_and_schema.py` | `split` | 3 tests stay in S1; `test_ollama_startup_check_falls_back_to_mock` moves to Khushi |
| `tests/test_phase_e_ai_and_rag.py` | — | `skip` | Both tests move to Khushi K2–K8 |
| `scripts/eval_rag.py` | — | `skip` | Moves to Khushi K8 |
| `app/rag_service.py` | — | `skip` | **SKIP list** (Khushi K2/K3) |
| `app/rag_hook.py` | — | `skip` | **SKIP list** (replaced by `app/work_orders/hooks.py` no-op hook) |
| `app/ai_router.py` | — | `skip` | **SKIP list** (Khushi K5) |
| `app/ai_models.json` | — | `skip` | **SKIP list** (Khushi K5) |
| `app/ai_status.py` | — | `skip` | **SKIP list** (Khushi K5 / Pragathi P6) |
| `Dockerfile` | — | `skip` | **SKIP list** (no Docker requirement) |
| `storage/` | — | `skip` | **SKIP list** (runtime local files) |
| `.ruff_cache` | — | `skip` | **SKIP list** (tool cache) |

### 3.2 `app/models.py` class split map (PROPOSED)

Every class currently in `_source/backend/app/models.py` maps to a target module under `backend/app/models/` (with `backend/app/models/__init__.py` re-exporting all models so `alembic/env.py` sees `Base.metadata`):

| Existing class (`_source/backend/app/models.py`) | Target module (PROPOSED) | Notes |
|---|---|---|
| `EmbeddingVector` | `app/models/types.py` | `TypeDecorator` for `Vector(768)` / `JSON` [`app/models.py`] |
| `SearchTSVector` | `app/models/types.py` | `TypeDecorator` for `TSVECTOR` / `Text` [`app/models.py`] |
| `Plan` | `app/models/org.py` | Organization plan limits [`app/models.py`] |
| `Organization` | `app/models/org.py` | Tenant organization [`app/models.py`] |
| `Plant` | `app/models/org.py` | Physical plant (`MAIN`, `PLANT-B`) [`app/models.py`] |
| `User` | `app/models/user.py` | Accounts, roles, `plant_id` [`app/models.py`] |
| `AssetType` | `app/models/asset.py` | Machine catalog & `manifest_json` [`app/models.py`] |
| `TypePart` | `app/models/asset.py` | Component definitions & `explode_vector` [`app/models.py`] |
| `TypeMetric` | `app/models/asset.py` | Sensor metric ranges [`app/models.py`] |
| `Asset` | `app/models/asset.py` | Plant machine instances [`app/models.py`] |
| `Document` | `app/models/document.py` | Shared document metadata (Khushi proposes K1 fields) [`app/models.py`, `PR-PLAN.md`] |
| `DocChunk` | `app/models/document.py` | Chunk/embedding storage for K1–K3 [`app/models.py`] |
| `Rule` | `app/models/rules.py` | 3-tier threshold rules [`app/models.py`] |
| `RuleCondition` | `app/models/rules.py` | Metric conditions per rule [`app/models.py`] |
| `TelemetryStream` | `app/models/telemetry.py` | Replay stream cursor per asset [`app/models.py`] |
| `TelemetryPoint` | `app/models/telemetry.py` | Recorded/injected metric points [`app/models.py`] |
| `Alert` | `app/models/work_order.py` | Triggered alerts (`OPEN`, `RAISED_WO`, `DISMISSED`, `ACKNOWLEDGED`) [`app/models.py`] |
| `WorkOrder` | `app/models/work_order.py` | Escalated/manual work orders & QA state [`app/models.py`] |
| `AuditLog` | `app/models/audit.py` | Action audit entries [`app/models.py`] |

### 3.3 Extension hooks for Khushi (PROPOSED — needs sign-off: Khushi)

`_source/backend/app/rag_hook.py` is **not** moved to S1. Verified call sites across `_source/backend/`:
- `app/routers/workspaces.py` imports and calls three functions from `app.rag_hook`: `auto_embed_closed_work_order`, `summarize_part_history`, and `summarize_repair_compliance` [`app/routers/workspaces.py:28-32`]. (`assets.py` and `documents.py` have no `rag_hook` calls.)
- `app/routers/documents.py` calls `ingest_document` / `ingest_document_sync` from `app/rag_service.py` inside `_schedule_or_run_ingest` [`app/routers/documents.py:15, 27-32, 220, 294, 368`].

#### Work-order hooks module (`backend/app/work_orders/hooks.py`)

Defines the **exact three original function names and signatures** from `_source/backend/app/rag_hook.py` so call sites in `workspaces.py` / `work_orders` only change their import path (`from app.work_orders.hooks import ...`):

| Function & exact signature | Original return type | Call sites & response fields fed | S1 stub behaviour |
|---|---|---|---|
| `auto_embed_closed_work_order(db: Session, wo: WorkOrder) -> None` [`app/rag_hook.py:53`] | `None` (mutates `wo.ai_summary` if empty [`app/rag_hook.py:61-62`]) | `approver_qa_close_work_order` [`app/routers/workspaces.py:408`]; feeds `WorkOrder.ai_summary` -> `"ai_summary"` in `_wo_to_dict` [`app/routers/workspaces.py:101`] | No-op (`return None`); leaves `wo.ai_summary` as `None` (`null` in JSON) |
| `summarize_part_history(db: Session, wo: WorkOrder) -> str \| None` (original: `-> str` [`app/rag_hook.py:8`]) | `str` [`app/rag_hook.py:8`] | `approver_queues` [`app/routers/workspaces.py:233`] -> `pending_approval[]."ai_breakdown_summary"`; `technician_work_order_detail` [`app/routers/workspaces.py:677`] -> `"part_history_summary"` | Returns `None` (`null` in JSON; not configured) |
| `summarize_repair_compliance(db: Session, wo: WorkOrder) -> str \| None` (original: `-> str` [`app/rag_hook.py:34`]) | `str` [`app/rag_hook.py:34`] | `approver_queues` [`app/routers/workspaces.py:242`] -> `qa_queue[]."ai_compliance_summary"`; `approver_qa_close_work_order` [`app/routers/workspaces.py:396, 399`] & `technician_submit_qa` [`app/routers/workspaces.py:770`] -> `WorkOrder.ai_compliance_summary` -> `"ai_compliance_summary"` [`app/routers/workspaces.py:102`] | Returns `None` (`null` in JSON; not configured). *(At `workspaces.py:396`, when `body.notes` is provided, caller formats `(wo.ai_compliance_summary or summarize_repair_compliance(db, wo) or "Not configured") + " | QA note: ..."` so `None` is never stringified as `"None"`.)* |

```python
from sqlalchemy.orm import Session
from app.models import WorkOrder


def auto_embed_closed_work_order(db: Session, wo: WorkOrder) -> None:
    """No-op in S1. Khushi implements closed-WO RAG indexing in K-tasks."""
    return None


def summarize_part_history(db: Session, wo: WorkOrder) -> str | None:
    """Not configured in S1 (returns None). Khushi implements summary in K-tasks."""
    return None


def summarize_repair_compliance(db: Session, wo: WorkOrder) -> str | None:
    """Not configured in S1 (returns None). Khushi implements compliance summary in K-tasks."""
    return None
```

#### Document upload hook (`backend/app/knowledge/hooks.py` or `backend/app/documents/hooks.py`)

```python
def on_document_uploaded(
    db: Session,
    document: Document,
    background_tasks: BackgroundTasks | None = None,
) -> None:
    """No-op in S1 (leaves document.status='pending'). Khushi implements ingestion in K2."""
    return None
```
*(Called from `_schedule_or_run_ingest` in `app/routers/documents.py`. `test_phase_b_admin.py:34` explicitly allows `"pending"`, `"processing"`, or `"ready"`.)*

---

## 4. How to run, no Docker

All commands below are for **Windows PowerShell** from `backend/`. No Docker is required [`REQUIREMENTS.md` PLAT-01].

**Database selection & `DATABASE_URL` formats:**
- **PostgreSQL (primary):** `postgresql+psycopg://postgres:postgres@localhost:5432/mfg_visualiq` [`.env.example`]. (`config.py` `normalize_database_url` also normalizes `postgres://` and `postgresql://` to `postgresql+psycopg://` [`app/config.py`].)
- **SQLite (dev and default test fallback):** `sqlite:///./mfg_visualiq.db` [`.env.example`] (`_source/backend/app/config.py` currently defaults to `sqlite:///./cmms_dev.db`). Default `pytest` uses an isolated temporary SQLite file `<tmp_path>/test_cmms.db` [`tests/conftest.py`]; setting `$env:TEST_USE_POSTGRES = "1"` runs tests against PostgreSQL database `plantguard_test` [`tests/conftest.py`].
- **Schema initialization rule:** `Base.metadata.create_all()` must **NOT** run at app startup or in request middleware outside tests. Run `alembic upgrade head` before starting the server.

1. **Setup (Python 3.12+ virtual environment & dependencies; staged backend verified on Python 3.14.4):**
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   Copy-Item ..\.env.example .env
   ```

2. **Migrate (Alembic is the sole schema path; reads `DATABASE_URL` via `alembic/env.py`):**
   ```powershell
   alembic upgrade head
   ```

3. **Seed (idempotent; base catalog or `--demo` synthetic dataset):**
   ```powershell
   python -m app.seed
   python -m app.seed --demo
   ```

4. **Start server (local dev on port 8000):**
   ```powershell
   uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
   ```

5. **Run tests (SQLite fallback by default):**
   ```powershell
   pytest
   ```
   *(Optional PostgreSQL test run: `$env:TEST_USE_POSTGRES = "1"; pytest` [`tests/conftest.py`].)*

6. **Run lint:**
   ```powershell
   ruff check .
   ```

---

## 5. Environment variables

Sources: `.env.example`, `_source/backend/app/config.py`, and `_source/backend/tests/conftest.py`. AI-related configuration and environment variables (`AZURE_OPENAI_*`, `AZURE_AI_SEARCH_*`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY`, `XAI_API_KEY`, `MISTRAL_API_KEY`, `OLLAMA_*`, `AI_*`) are **skipped in S1** and belong to Khushi. No real secret values are listed.

| Name | Purpose | Default | Required |
|---|---|---|---|
| `DATABASE_URL` | Primary database connection string | `sqlite:///./cmms_dev.db` in `_source` (`sqlite:///./mfg_visualiq.db` in `.env.example`, PROPOSED to align) | No (has default; required for PG) |
| `POSTGRES_URL` | Precedence override checked before `DATABASE_URL` [`app/config.py`] | Unset | No |
| `SQLITE_FALLBACK_URL` | Documented fallback URL in `.env.example` (not read in `_source/backend/app/config.py` — PROPOSED) | `sqlite:///./mfg_visualiq.db` | No |
| `SECRET_KEY` | HS256 JWT signing secret [`app/security.py`] | `dev-cmms-secret-key-change-in-production` [`app/config.py`] | Yes in non-dev; set in `.env` |
| `STORAGE_DIR` | Local upload directory for `documents` and `evidence` [`app/config.py`] | `./storage` | No |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins [`app/config.py`] | `http://localhost:5173,http://127.0.0.1:5173` | No |
| `ALLOW_PUBLIC_SIGNUP` | Allow public technician signup after first admin exists [`app/routers/auth.py`] | `False` | No |
| `COOKIE_SECURE` | Set `Secure` flag on auth cookies [`app/security.py`] | `False` (unless `VERCEL=1`) | No |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Access JWT lifetime in minutes [`app/config.py`] | `720` | No |
| `REFRESH_TOKEN_EXPIRE_DAYS` | Refresh JWT lifetime in days [`app/config.py`] | `7` | No |
| `AUTH_COOKIE_NAME` | Access cookie name [`app/config.py`] | `cmms_session` | No |
| `REFRESH_COOKIE_NAME` | Refresh cookie name [`app/config.py`] | `cmms_refresh` | No |
| `DEV_MODE` | Enables `POST /api/v1/auth/dev-switch` [`app/routers/auth.py`] | `False` in `backend/app/config.py` (PROPOSED; currently `True` in `_source/backend/app/config.py`); `DEV_MODE=true` in `.env.example` (PROPOSED; currently omitted in `.env.example`) | No |
| `TEST_USE_POSTGRES` | Switches `pytest` fixture to PostgreSQL `plantguard_test` [`tests/conftest.py`] | Unset (`0`) | No |

---

## 6. API basics

- **Base path:** `/api/v1` for all routers and `GET /api/v1/health` [`app/main.py`, `API_CONTRACTS.md`].
- **Local ports:** Backend `8000` (`http://127.0.0.1:8000` / `http://localhost:8000`, PROPOSED standard Uvicorn port); Frontend Vite dev server `5173` (from `CORS_ORIGINS` default).
- **CORS origins:** `http://localhost:5173`, `http://127.0.0.1:5173` with `allow_credentials=True`, `allow_methods=["*"]`, `allow_headers=["*"]` [`app/main.py`, `app/config.py`, `.env.example`].
- **Pagination format:** Paginated list endpoints (`assets`, `asset-types`, `plants`, `users`, `rules`, `audit-log`, `alerts`, `approver/work-orders`, `approver/history`, `approver/assets`, `technician/work-orders`, `technician/history`, `technician/assets`) return:
  ```json
  {
    "items": [],
    "total": 0,
    "page": 1,
    "page_size": 20
  }
  ```
  Query parameters: `page` (`int`, default `1`, `>= 1`) and `page_size` (`int`, default `20`, `1..100`; `audit-log` defaults to `25`) [`app/routers/*.py`].
- **Date/time format:** ISO 8601 UTC `datetime` strings (`DateTime(timezone=True)`, generated via `utcnow()` in `app/models.py`); `Date` (`YYYY-MM-DD`) for `installed_on`, `date_from`, and `date_to` [`app/schemas.py`, `app/routers/dashboard.py`].
- **ID types:** Auto-incrementing integers (`int`) for all SQLAlchemy primary/foreign keys [`app/models.py`]. (`component_id` on `TypePart` is a string identifier; see S3 contract.)

---

## 7. Error format

All handled errors return one consistent JSON shape [`app/errors.py`]:

```json
{
  "code": "string_error_code",
  "message": "Human-readable explanation.",
  "fields": {
    "field_name": "Optional per-field validation detail."
  }
}
```
- `fields` is omitted when not applicable [`app/errors.py`].
- **Status codes used in existing code** [`app/errors.py`, `app/routers/*.py`, `app/security.py`, `app/quotas.py`]:
  - `400`: Bad request / invalid state transition (`invalid_transition`, `invalid_plant`, `invalid_asset_type`, `invalid_model`, `invalid_part`, `duplicate_part`, `invalid_current_password`, `password_unchanged`, `last_admin`, `cannot_deactivate_self`, `plan_inactive`, `invalid_filename`).
  - `401`: Missing, expired, or invalid credentials/token (`unauthorized`, `invalid_credentials`).
  - `403`: Role/plant/account/quota denial (`forbidden`, `forbidden_plant`, `account_inactive`, `password_change_required`, `signup_closed`, `quota_exceeded`).
  - `404`: Missing resource (`not_found`, `asset_not_found`, `part_not_found`, `file_missing`).
  - `409`: Uniqueness/state conflict (`conflict`, `email_in_use`, `duplicate_tag`, `duplicate_code`, `duplicate_name`, `in_use`, `quota_exceeded`).
  - `413`: Upload exceeds max bytes (`file_too_large`).
  - `422`: Request validation / domain validation error (`validation_error`, `out_of_range`, `invalid_metric`, `invalid_sla`, `invalid_auto_approve`, `missing_notify_roles`, `invalid_file_type`, `empty_file`, `invalid_telemetry_file`).
  - `429`: Login rate limit exceeded (`rate_limited`).
- **PROPOSED (`500`):** `_source/backend/app/errors.py` does not currently register a catch-all `Exception` handler. S1 adds a `500` handler returning `{"code": "internal_error", "message": "An unexpected error occurred."}` with no stack trace leaked [`REQUIREMENTS.md` PLAT-03].

---

## 8. Authentication

- **Login:** `POST /api/v1/auth/login` accepts `{"email": "<email>", "password": "<password>"}` [`app/routers/auth.py`, `app/schemas.py`]. Failed attempts are rate-limited per `<client_ip>:<email>` (max 10 attempts per 300 seconds, then `429 rate_limited`) [`app/security.py`].
- **Credential transport:**
  - Login, first-admin signup, refresh, and dev-switch issue HS256 JWTs and set two `HttpOnly`, `SameSite=Lax` cookies: `cmms_session` (access) and `cmms_refresh` (refresh) [`app/security.py`].
  - Clients authenticate either via the `cmms_session` cookie or via `Authorization: Bearer <access_token>` (`_extract_token` checks cookie first, then `Authorization` header) [`app/security.py`].
  - WebSocket `/api/v1/ws/live` reads `cmms_session` cookie or `?token=` query parameter [`app/routers/telemetry.py`].
- **Logout:** `POST /api/v1/auth/logout` deletes `cmms_session` and `cmms_refresh` cookies and returns `{"ok": true}` [`app/routers/auth.py`].
- **Current user endpoint (`GET /api/v1/auth/me`):** Returns `UserOut` [`app/routers/auth.py`, `app/schemas.py`]:
  - `id` (`int`), `org_id` (`int`), `plant_id` (`int | null`), `email` (`str`), `full_name` (`str`), `role` (`str`), `is_active` (`bool`), `must_change_password` (`bool`), `last_login_at` (`datetime | null`), `created_at` (`datetime`).
- **Exact existing auth routes** [`app/routers/auth.py`]:
  - `GET /api/v1/auth/signup-status`
  - `POST /api/v1/auth/signup`
  - `POST /api/v1/auth/login`
  - `POST /api/v1/auth/refresh`
  - `POST /api/v1/auth/dev-switch` *(enabled only when `DEV_MODE=True`)*
  - `POST /api/v1/auth/logout`
  - `POST /api/v1/auth/change-password`
  - `GET /api/v1/auth/me`

---

## 9. Roles

`S2-roles-plant-scope-contract.md` (`v0.1.1`) is the authority for the four-role model (`admin`, `plant_admin`, `technician`, `approver`), permission matrix, and `resolve_scoped_plant_id` plant-scope dependency. Comparison of planned roles in `PR-PLAN.md` / `S2` vs existing `_source/backend/` (`app/schemas.py`, `app/security.py`, `app/models.py`):

| Role | Exists today? | Notes |
|---|---|---|
| `admin` | Yes | Org-wide administrator (`plant_id = null`); enforced via `require_admin` [`app/security.py`] |
| `plant_admin` (`PROPOSED`) | No | Defined in `S2-roles-plant-scope-contract.md` & `REQUIREMENTS.md` PLAT-02; arrives in S2 |
| `technician` | Yes | Enforced via `require_technician`; plant-scoped (`resolve_scoped_plant_id` in S2) [`app/security.py`] |
| `approver` | Yes | Enforced via `require_approver`; plant-scoped (`resolve_scoped_plant_id` in S2) [`app/security.py`] |

**Seeded DEMO users per role** (emails only; no passwords; PlantGuard domain kept in S1) [`app/seed.py`]:
- **`admin` (DEMO):** `admin@plantguard.io` (`plant_id = null`)
- **`plant_admin` (DEMO, `PROPOSED` in S2):** `plantadmin@plantguard.io` (assigned to `MAIN` plant, see `S2`)
- **`approver` (DEMO):** `approver@plantguard.io` (assigned to `MAIN` plant)
- **`technician` (DEMO):** `tech@plantguard.io` (assigned to `MAIN` plant)

*Full 4-role plant-scope enforcement (`resolve_scoped_plant_id`) arrives in **S2** [`S2-roles-plant-scope-contract.md`, `PR-PLAN.md` S2].*

---

## 10. Health endpoint

- **Existing route (`_source/backend/app/main.py`):** `GET /api/v1/health` executes `SELECT 1` against the configured database and currently returns `{"status": "ok", "vector_mode": "<mode>"}`.
- **S1 contract response (PROPOSED additions):**
  ```json
  {
    "status": "ok",
    "version": "1.0.0",
    "database": "sqlite",
    "vector_mode": "sqlite_numpy"
  }
  ```
  - `status`: `"ok"` [`app/main.py`]
  - `version`: application version string (`app.version` in `app/main.py`) (PROPOSED)
  - `database`: active SQLAlchemy dialect (`"sqlite"` or `"postgresql"`) (PROPOSED)
  - `vector_mode`: preserved for backward compatibility (`"sqlite_numpy"`, `"postgres_numpy"`, or `"pgvector"`) [`app/database.py`]

---

## 11. Existing features that must keep working

**Baseline statement:** 17 pytest tests pass and `ruff` is clean on the staged `_source/backend/` baseline. For S1, **14 of 17 tests stay in S1 and 3 are deferred to Khushi**.

### Preserved routes

- **Telemetry & Alerts (`app/routers/telemetry.py`):**
  - `GET /api/v1/telemetry/assets/{asset_id}`
  - `POST /api/v1/telemetry/assets/{asset_id}/step`
  - `POST /api/v1/telemetry/assets/{asset_id}/inject-fault`
  - `POST /api/v1/telemetry/assets/{asset_id}/upload`
  - `POST /api/v1/telemetry/fast-forward`
  - `GET /api/v1/alerts`
  - `POST /api/v1/alerts/{alert_id}/raise-work-order`
  - `POST /api/v1/alerts/{alert_id}/dismiss`
  - `WS /api/v1/ws/live`
- **Escalation & Work Orders (`app/routers/workspaces.py` -> `app/work_orders/` + `app/routers/work_orders.py`, `app/telemetry_engine.py`):**
  - Keep existing `/approver/...` and `/technician/...` routes in S1 (Pragathi's P4 can build on these first; thin `/api/v1/work-orders` aliases from `API_CONTRACTS.md` arrive in **S6**, not S1):
  - `GET /api/v1/evidence/{filename}`
  - `GET /api/v1/approver/queues`
  - `GET /api/v1/approver/work-orders`
  - `POST /api/v1/approver/work-orders/{wo_id}/approve`
  - `POST /api/v1/approver/work-orders/{wo_id}/dismiss`
  - `POST /api/v1/approver/work-orders/{wo_id}/qa-close`
  - `POST /api/v1/approver/work-orders/{wo_id}/hold`
  - `GET /api/v1/approver/history`, `GET /api/v1/approver/assets`, `GET /api/v1/approver/assets/{asset_id}`
  - `GET /api/v1/technician/workspace`
  - `GET /api/v1/technician/work-orders`, `GET /api/v1/technician/work-orders/{wo_id}`
  - `POST /api/v1/technician/work-orders/{wo_id}/start`
  - `POST /api/v1/technician/work-orders/{wo_id}/submit-qa`
  - `GET /api/v1/technician/history`, `GET /api/v1/technician/assets`, `GET /api/v1/technician/assets/{asset_id}`
  - `GET /api/v1/plants/{plant_id}/overview`
- **Documents (`app/routers/documents.py`, ingestion replaced by no-op hook):**
  - `GET/POST /api/v1/asset-types/{type_id}/documents`, `GET/POST /api/v1/plants/{plant_id}/documents`, `GET/POST /api/v1/assets/{asset_id}/documents`, `GET /api/v1/documents/{doc_id}/download`, `DELETE /api/v1/documents/{doc_id}`
- **AI Status Stub (`app/routers/workspaces.py:174-176` -> `work_orders` / `ai_status` stub):**
  - `GET /api/v1/ai/status` (`require_admin` [`app/routers/workspaces.py:175`]): kept in S1 as a fixed not-configured stub preserving the exact keys of `get_ai_status_summary()` [`app/ai_status.py:46-70`]; `fallback_mode` enum is `"mock" | "ollama" | "not_configured"` (`"not_configured"` in S1 stub). Real implementation moves to Khushi (K5); Pragathi's Integrations page (P6) builds against this stable route.
  ```json
  {
    "providers": [
      {"name": "gemini", "configured": false},
      {"name": "groq", "configured": false},
      {"name": "cerebras", "configured": false},
      {"name": "openrouter", "configured": false},
      {"name": "xai", "configured": false},
      {"name": "mistral", "configured": false},
      {
        "name": "ollama",
        "configured": false,
        "reachable": false,
        "chat_model": null,
        "embed_model": null,
        "installed_models": []
      }
    ],
    "provider_order": [],
    "ollama_reachable": false,
    "ollama_message": "Not configured in S1 foundation stub.",
    "fallback_mode": "not_configured"
  }
  ```
- **Rules, Quotas, & Core Admin (`app/routers/rules.py`, `assets.py`, `asset_types.py`, `plants.py`, `users.py`, `plans.py`, `dashboard.py`):**
  - `GET/POST /api/v1/rules`, `GET/PUT/DELETE /api/v1/rules/{rule_id}`, `PATCH /api/v1/rules/{rule_id}/enabled`, `POST /api/v1/rules/{rule_id}/duplicate`
  - `GET/POST /api/v1/assets`, `GET /api/v1/assets/check-tag`, `GET/PATCH /api/v1/assets/{asset_id}`, `POST /api/v1/assets/{asset_id}/deactivate|reactivate`
  - `GET /api/v1/asset-models`, `GET/POST /api/v1/asset-types`, `GET/PATCH /api/v1/asset-types/{type_id}`, `PATCH /api/v1/asset-types/{type_id}/parts/{part_id}`, `GET/PUT /api/v1/asset-types/{type_id}/metrics`
  - `GET/POST /api/v1/plants`, `GET/PATCH /api/v1/plants/{plant_id}`, `GET/POST /api/v1/users`, `PATCH /api/v1/users/{user_id}`, `GET/POST/PATCH /api/v1/plans`, `GET /api/v1/organization`, `POST /api/v1/organization/plan`, `GET /api/v1/dashboard`, `GET /api/v1/audit-log`, `GET /api/v1/command-center`

### Tests affected by hooks and `/api/v1/ai/status`

| Test (`_source/backend/tests/`) | What it calls / asserts | Disposition | S1 stub requirement |
|---|---|---|---|
| `test_three_roles_login_refresh_and_mutual_rbac_blocks` [`test_phase_a_rbac_and_schema.py:104-196`] | Calls `GET /api/v1/ai/status` at `:115` (Admin `200`), `:170` (Approver `403`), `:195` (Technician `403`) | **Stays in S1** | Route exists with `require_admin` and returns `200` JSON stub |
| `test_ollama_startup_check_falls_back_to_mock` [`test_phase_a_rbac_and_schema.py:198-207`] | Directly imports `check_ollama_startup` & `get_ai_status_summary` from `app.ai_status` | **Moves to Khushi** | `app/ai_status.py` is skipped in S1 |
| `test_phase_d_tier1_tier2_tier3_lifecycles_and_plant_rbac` [`test_phase_d_workflows.py:38-280`] | Calls `technician/work-orders/{id}` (`summarize_part_history`), `submit-qa` (`summarize_repair_compliance`), `approver/queues` (`summarize_part_history`, `summarize_repair_compliance`), `qa-close` (`summarize_repair_compliance`, `auto_embed_closed_work_order`); makes no assertions on summary text | **Stays in S1** | All 3 hook functions return `None` without raising |
| `test_phase_e_rag_ingestion_hybrid_retrieval_abstention_and_wo_auto_embed` [`test_phase_e_ai_and_rag.py:75-257`] | Closes work order (`auto_embed_closed_work_order`) and queries `/api/v1/ai/chat` for indexed repair notes | **Moves to Khushi** | `rag_service.py` & `routers/ai.py` skipped in S1 |

### Test baseline split (`14 of 17, 3 deferred`)

| Test file (`_source/backend/tests/`) | Total | Stays in S1 | Moves to Khushi | Details |
|---|---|---|---|---|
| `test_auth.py` | 4 | 4 | 0 | `test_first_signup_creates_admin_and_closes_second_signup`, `test_public_signup_creates_inactive_technician`, `test_login_rate_limiting`, `test_forced_password_change` |
| `test_assets_and_rules.py` | 1 | 1 | 0 | `test_asset_type_part_rename_document_upload_asset_and_rule_validation` |
| `test_roles_and_quotas.py` | 2 | 2 | 0 | `test_non_admin_gets_403_on_admin_endpoints`, `test_quotas_for_users_assets_documents_and_plan_switch` |
| `test_phase_a_rbac_and_schema.py` | 4 | 3 | 1 | Stays: Alembic scratch migration, CHLF 4 parts + explode vectors, 3-role RBAC + plant scope. Moves to Khushi: `test_ollama_startup_check_falls_back_to_mock` (imports `ai_status`) |
| `test_phase_b_admin.py` | 1 | 1 | 0 | `test_phase_b_explode_vector_txt_md_docs_nis_asset_and_three_tier_rules` |
| `test_phase_c_telemetry_and_escalation.py` | 2 | 2 | 0 | `test_phase_c_three_tier_fault_injection_dedup_and_fast_forward`, `test_phase_c_csv_upload_and_duration_window_evaluation` |
| `test_phase_d_workflows.py` | 1 | 1 | 0 | `test_phase_d_tier1_tier2_tier3_lifecycles_and_plant_rbac` |
| `test_phase_e_ai_and_rag.py` | 2 | 0 | 2 | Moves to Khushi: `test_phase_e_router_failover_cooldown_vision_filter_and_mock_fallback`, `test_phase_e_rag_ingestion_hybrid_retrieval_abstention_and_wo_auto_embed` |
| **Total** | **17** | **14** | **3** | **S1 PR must report: "14 of 17, 3 deferred"** |

---

## 12. Dependencies

### Kept in `backend/requirements.txt` for S1

Derived from `_source/backend/requirements.txt` (`pillow` and `numpy` removed; needs sign-off from Pragathi):

- `fastapi>=0.115.0`
- `uvicorn[standard]>=0.32.0`
- `sqlalchemy>=2.0.35`
- `alembic>=1.14.0`
- `psycopg[binary]>=3.2.3`
- `pydantic>=2.9.0`
- `pydantic-settings>=2.6.0`
- `bcrypt>=4.2.0`
- `PyJWT>=2.9.0`
- `python-multipart>=0.0.12`
- `email-validator>=2.2.0`
- `apscheduler>=3.10.4`
- `pytest>=8.3.0`
- `httpx>=0.27.0`
- `ruff>=0.8.0`

### Proposed for the knowledge owner (Khushi), not in S1

- `litellm>=1.60.0` *(in `_source/backend/requirements.txt`)*
- `pymupdf4llm>=0.0.17` / `pymupdf*` *(`pymupdf4llm>=0.0.17` in `_source/backend/requirements.txt`)*
- `pgvector>=0.3.6` *(in `_source/backend/requirements.txt`; `models.py` `EmbeddingVector` imports `pgvector.sqlalchemy` lazily only when PostgreSQL `vector` extension is active)*
- `numpy>=2.0.0` *(in `_source/backend/requirements.txt`; unused in S1)*
- `openai` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `onnxruntime` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `tiktoken` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `huggingface-hub` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `boto3` *(PROPOSED — not in `_source/backend/requirements.txt`)*

---

## 13. Done criteria for S1

- [ ] Backend transplants cleanly to `backend/` and starts locally on port `8000` with `uvicorn` without Docker [`PR-PLAN.md` S1]
- [ ] `Base.metadata.create_all()` does NOT run at app startup or middleware outside tests; `alembic upgrade head` works on an empty DB (SQLite and PostgreSQL) as the sole schema path [`PR-PLAN.md` S1]
- [ ] `python -m app.seed` and `python -m app.seed --demo` succeed, and running seed twice creates no duplicates [`PR-PLAN.md` S1]
- [ ] `GET /api/v1/health` returns `200` with `{"status": "ok", "version": ..., "database": ..., "vector_mode": ...}` [`PR-PLAN.md` S1]
- [ ] Unhandled exceptions return `500` JSON (`{"code": "internal_error", ...}`) with no stack trace
- [ ] `DEV_MODE` defaults to `False` in `backend/app/config.py` and `.env.example` sets `DEV_MODE=true`
- [ ] Pytest passes **14 of 17** baseline tests (3 AI/Ollama tests deferred to Khushi)
- [ ] `ruff check .` is clean on `backend/`

---

## 14. Honest limitations and demo-data notes

- All telemetry streams (`pump_telemetry.csv`, `mixer_telemetry.json`), fault injections, and escalation fast-forwards are **DEMO / simulated**; no live PLC, SCADA, or machine control exists [`app/telemetry_engine.py`, `REQUIREMENTS.md`].
- Default `SECRET_KEY` (`dev-cmms-secret-key-change-in-production`) in `app/config.py` and `DEV_MODE=true` in `.env.example` are strictly for local POC development [`app/config.py`].
- Legacy PlantGuard naming (`@plantguard.io` demo emails, `cmms_session` / `cmms_refresh` cookies, `plantguard_test` PostgreSQL test DB, `CMMS Admin API` FastAPI title) is intentionally preserved in S1 and scheduled for a follow-up rename PR after S1 is green [`app/seed.py`, `app/config.py`, `tests/conftest.py`].
- Document uploads via `app/routers/documents.py` store files locally and persist metadata in S1, but chunking/embedding/search is a no-op until Khushi implements `on_document_uploaded` in K2.
- Rate limiting (`_LOGIN_ATTEMPTS`), WebSocket connections (`ws_manager`), and custom uploaded telemetry replay buffers (`_CUSTOM_REPLAY_BUFFERS`) are in-memory single-process structures [`app/security.py`, `app/ws_manager.py`, `app/telemetry_engine.py`].

---

## 15. Open questions and items I could not verify

1. **Pillow (`pillow>=11.0.0`) for P3 (Owner: Pragathi):** Removed from S1 `requirements.txt` because it has zero imports in `_source/backend/app/`. Confirm whether Pragathi will add `pillow` back in P3 (Asset Studio image intake) or wants it consolidated now.
2. **Note on command execution:** `pytest` and `ruff` were not executed in this documentation-only pass (read-only command constraint); test counts (`17`, split `14 / 3`) and call sites were verified by static inspection of `_source/backend/`.

---

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Khushi | `backend/app/work_orders/hooks.py` (3 original names/signatures) & `on_document_uploaded`, `GET /api/v1/ai/status` stub shape (K5 replaces), skipped AI/RAG files, and 14/3 test split | | |
| Pragathi | `GET /api/v1/ai/status` stub route/shape for P6 Integrations, keeping `/approver/*` & `/technician/*` routes for P4 first (aliases in S6), `requirements.txt` minus `pillow`/`numpy`, health/error shapes | | |

---

## Evidence log

Files read to produce this contract:
- `.planning/PR-PLAN.md`
- `.planning/ROADMAP.md`
- `.planning/REQUIREMENTS.md`
- `.planning/PROJECT_PLAN.md`
- `.planning/STATE.md`
- `.planning/contracts/API_CONTRACTS.md`
- `.planning/contracts/UI_CONTRACTS.md`
- `.planning/contracts/S2-roles-plant-scope-contract.md`
- `.planning/contracts/S8-verification-contract.md`
- `README.md`
- `.env.example`
- `_source/backend/requirements.txt`
- `_source/backend/alembic.ini`
- `_source/backend/pytest.ini`
- `_source/backend/ruff.toml`
- `_source/backend/alembic/env.py`
- `_source/backend/alembic/versions/0001_initial.py`
- `_source/backend/alembic/versions/0002_plant_asset_documents.py`
- `_source/backend/alembic/versions/0003_full_platform_schema.py`
- `_source/backend/app/main.py`
- `_source/backend/app/config.py`
- `_source/backend/app/database.py`
- `_source/backend/app/errors.py`
- `_source/backend/app/security.py`
- `_source/backend/app/models.py`
- `_source/backend/app/schemas.py`
- `_source/backend/app/seed.py`
- `_source/backend/app/audit.py`
- `_source/backend/app/quotas.py`
- `_source/backend/app/rag_hook.py`
- `_source/backend/app/ai_status.py`
- `_source/backend/app/manifests_loader.py`
- `_source/backend/app/scheduler.py`
- `_source/backend/app/ws_manager.py`
- `_source/backend/app/telemetry_engine.py`
- `_source/backend/app/routers/auth.py`
- `_source/backend/app/routers/users.py`
- `_source/backend/app/routers/plans.py`
- `_source/backend/app/routers/plants.py`
- `_source/backend/app/routers/asset_types.py`
- `_source/backend/app/routers/assets.py`
- `_source/backend/app/routers/rules.py`
- `_source/backend/app/routers/dashboard.py`
- `_source/backend/app/routers/telemetry.py`
- `_source/backend/app/routers/workspaces.py`
- `_source/backend/app/routers/documents.py`
- `_source/backend/app/routers/ai.py`
- `_source/backend/tests/conftest.py`
- `_source/backend/tests/test_auth.py`
- `_source/backend/tests/test_assets_and_rules.py`
- `_source/backend/tests/test_roles_and_quotas.py`
- `_source/backend/tests/test_phase_a_rbac_and_schema.py`
- `_source/backend/tests/test_phase_b_admin.py`
- `_source/backend/tests/test_phase_c_telemetry_and_escalation.py`
- `_source/backend/tests/test_phase_d_workflows.py`
- `_source/backend/tests/test_phase_e_ai_and_rag.py`
