# S1 Foundation Contract

**Status:** DRAFT | **Owner:** Shaman | **Reviewers:** Pragathi, Khushi | **Date:** 2026-12-13 | **Version:** 0.1

---

## 1. Purpose and scope

S1 transplants the reusable backend foundation from `_source/backend/` into `backend/` at the repository root and makes it runnable locally without Docker or cloud AI keys [`PR-PLAN.md` S1; `REQUIREMENTS.md` PLAT-01].

**What S1 delivers:**
- Clean `backend/` package layout with modular models, routers, work-order module boundary, Alembic migrations, and idempotent seed CLI [`PR-PLAN.md` S1].
- Explicit `.env` configuration loading (`pydantic-settings`), PostgreSQL primary database support, and SQLite fallback for local dev and tests [`app/config.py`, `app/database.py`, `.env.example`].
- Working `GET /api/v1/health` endpoint [`app/main.py`].
- Existing authentication, user/plant/asset-type/asset/rule CRUD, telemetry simulation, escalation tick, and work-order workflows preserved with baseline `pytest` and `ruff` checks passing.

**What S1 does not deliver:**
- **S2:** `Plant Admin` role and consistent plant-scope enforcement across all business endpoints [`PR-PLAN.md` S2].
- **S3:** Public-to-authenticated Asset Explorer endpoints (`GET /api/v1/assets/{id}/components`, `is_demo` / `geometry_is_illustrative` flags, component metadata) [`PR-PLAN.md` S3].
- **K1–K8 (Khushi):** Knowledge Hub ingestion, `rag_service`, `rag_hook`, `ai_router`, Copilot, and agent trace modules [`PR-PLAN.md` K1–K8].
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
| `backend/app/errors.py` | `ApiException` and exception handlers | Shaman | Shared JSON error shape [`app/errors.py`] |
| `backend/app/security.py` | Password hashing, JWT cookies/headers, `get_current_user`, `require_roles` | Shaman | Auth & RBAC [`app/security.py`] |
| `backend/app/audit.py` | `write_audit` helper | Shaman | Audit trail [`app/audit.py`] |
| `backend/app/schemas.py` | Shared Pydantic v2 request/response schemas (or `app/schemas/` PROPOSED) | Shaman | Typed API schemas [`app/schemas.py`] |
| `backend/app/models/` | Split SQLAlchemy ORM models package (PROPOSED; currently `app/models.py`) | Shaman | Final owner; Khushi proposes knowledge fields [`PR-PLAN.md`] |
| `backend/app/work_orders/` | Work-order workflow service & domain logic (PROPOSED; split from `workspaces.py` / `telemetry_engine.py`) | Shaman | Pragathi consumes API; no duplicate persistence [`PR-PLAN.md`] |
| `backend/app/routers/` | Versioned `/api/v1` routers (`auth`, `users`, `plants`, `asset_types`, `assets`, `rules`, `dashboard`, `telemetry`, `work_orders`) | Shaman | Platform/asset/WO routes; Khushi adds knowledge/copilot/trace routes later [`PR-PLAN.md`] |
| `backend/app/knowledge/` | Knowledge ingestion, chunking, retrieval (not in S1) | Khushi | Shaman reviews auth/scope integration [`PR-PLAN.md`] |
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
| `app/main.py` | `app/main.py` | `move` | Remove `ai_status` and `ai`/`documents` router imports in S1 (PROPOSED) |
| `app/config.py` | `app/config.py` | `move` | Keep core settings; document `SQLITE_FALLBACK_URL` handling (PROPOSED) |
| `app/database.py` | `app/database.py` | `move` | PG primary + SQLite fallback [`app/database.py`] |
| `app/errors.py` | `app/errors.py` | `move` | Add `500` JSON handler (PROPOSED) |
| `app/security.py` | `app/security.py` | `move` | JWT + bcrypt + rate limiter + role deps [`app/security.py`] |
| `app/audit.py` | `app/audit.py` | `move` | Audit log writer [`app/audit.py`] |
| `app/schemas.py` | `app/schemas.py` | `keep` | Or `split` per domain later |
| `app/models.py` | `app/models/` package | `split` | PROPOSED: split by domain (see Section 3.2) |
| `app/manifests_loader.py` | `app/manifests_loader.py` | `move` | Loads 3 manifests [`app/manifests_loader.py`] |
| `app/manifests/*.manifest.json` | `app/manifests/*.manifest.json` | `move` | 3 files (`chlf_12_20`, `fanel_mikser`, `nis_50_32_160`) |
| `app/data/*` | `app/data/*` | `move` | `pump_telemetry.csv`, `mixer_telemetry.json` |
| `app/scheduler.py` | `app/scheduler.py` | `move` | APScheduler escalation & telemetry replay [`app/scheduler.py`] |
| `app/ws_manager.py` | `app/ws_manager.py` | `move` | WebSocket live broadcast manager [`app/ws_manager.py`] |
| `app/telemetry_engine.py` | `app/telemetry_engine.py` | `move` | Rule eval + escalation tick [`app/telemetry_engine.py`] |
| `app/seed.py` | `app/seed.py` (or `app/seed/`) | `split` | Remove `rag_service.ingest_document_sync` call & synthetic KB doc seeding in S1 (deferred to Khushi K2) |
| `app/routers/auth.py` | `app/routers/auth.py` | `move` | Auth endpoints [`app/routers/auth.py`] |
| `app/routers/users.py` | `app/routers/users.py` | `move` | Decouple from `quotas.py` if `quotas.py` is skipped (PROPOSED) |
| `app/routers/plans.py` | `app/routers/plans.py` | `move` | Decouple from `quotas.py` if `quotas.py` is skipped (PROPOSED) |
| `app/routers/plants.py` | `app/routers/plants.py` | `move` | Plant CRUD [`app/routers/plants.py`] |
| `app/routers/asset_types.py` | `app/routers/asset_types.py` | `move` | Asset type & manifest part routes [`app/routers/asset_types.py`] |
| `app/routers/assets.py` | `app/routers/assets.py` | `move` | Decouple from `quotas.py` if skipped (PROPOSED) |
| `app/routers/rules.py` | `app/routers/rules.py` | `move` | 3-tier rule CRUD [`app/routers/rules.py`] |
| `app/routers/dashboard.py` | `app/routers/dashboard.py` | `move` | Dashboard, audit log, command center [`app/routers/dashboard.py`] |
| `app/routers/telemetry.py` | `app/routers/telemetry.py` | `move` | Telemetry, alerts, WS live [`app/routers/telemetry.py`] |
| `app/routers/workspaces.py` | `app/work_orders/` + `app/routers/work_orders.py` | `split` | PROPOSED: extract WO logic into `app/work_orders/`; remove `rag_hook` & `ai_status` calls in S1 |
| `app/routers/documents.py` | — | `skip` (or defer to K1/K2) | Knowledge upload/ingest belongs to Khushi [`PR-PLAN.md`]; currently imported by `assets.py` & `plants.py` for `doc_to_out` |
| `app/routers/ai.py` | — | `skip` | Deferred to Khushi K5 [`PR-PLAN.md`] |
| `alembic.ini`, `alembic/*` | `alembic.ini`, `alembic/*` | `move` | Revisions `0001_initial`, `0002_plant_asset_documents`, `0003_full_platform_schema` |
| `pytest.ini`, `ruff.toml` | `pytest.ini`, `ruff.toml` | `move` | Test and lint config |
| `requirements.txt` | `requirements.txt` | `split` | Keep core runtime/test deps; move AI/RAG deps to Khushi list (Section 12) |
| `tests/conftest.py`, `test_auth.py`, `test_assets_and_rules.py`, `test_roles_and_quotas.py`, `test_phase_a_rbac_and_schema.py`, `test_phase_b_admin.py`, `test_phase_c_telemetry_and_escalation.py`, `test_phase_d_workflows.py` | `tests/*` | `move` | Adapt tests that touch skipped files (`quotas.py`, `ai_status.py`, `documents.py`) — see Section 11 & 15 |
| `tests/test_phase_e_ai_and_rag.py` | — | `skip` | Deferred to Khushi K2–K8 |
| `scripts/eval_rag.py` | — | `skip` | Deferred to Khushi K8 |
| `app/rag_service.py` | — | `skip` | **SKIP list** (Khushi K2/K3) |
| `app/rag_hook.py` | — | `skip` | **SKIP list** (Khushi/S6 integration) |
| `app/ai_router.py` | — | `skip` | **SKIP list** (Khushi K5) |
| `app/ai_models.json` | — | `skip` | **SKIP list** (Khushi K5) |
| `app/ai_status.py` | — | `skip` | **SKIP list** (Khushi K5 / Pragathi P6) |
| `app/quotas.py` | — | `skip` | **SKIP list** (see Section 15 regarding `users.py`, `assets.py`, `plans.py`, `test_roles_and_quotas.py`) |
| `Dockerfile` | — | `skip` | **SKIP list** (no Docker requirement) |
| `storage/` | — | `skip` | **SKIP list** (runtime local files) |
| `.ruff_cache` | — | `skip` | **SKIP list** (tool cache) |

### 3.2 `app/models.py` class split map (PROPOSED)

Every class currently in `_source/backend/app/models.py` maps to a target module under `backend/app/models/` (with `backend/app/models/__init__.py` re-exporting all models so `alembic/env.py` sees `Base.metadata`):

| Existing class (`_source/backend/app/models.py`) | Target module (PROPOSED) | Notes |
|---|---|---|
| `EmbeddingVector` | `app/models/types.py` (or `app/knowledge/` in K1) | `TypeDecorator` for `Vector(768)` / `JSON` [`app/models.py`] |
| `SearchTSVector` | `app/models/types.py` (or `app/knowledge/` in K1) | `TypeDecorator` for `TSVECTOR` / `Text` [`app/models.py`] |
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

---

## 4. How to run, no Docker

All commands below are for **Windows PowerShell** from `backend/` (once S1 is transplanted from `_source/backend/`). No Docker is required [`REQUIREMENTS.md` PLAT-01].

**Database selection & `DATABASE_URL` formats:**
- **PostgreSQL (primary):** `postgresql+psycopg://postgres:postgres@localhost:5432/mfg_visualiq` [`.env.example`]. (`config.py` `normalize_database_url` also normalizes `postgres://` and `postgresql://` to `postgresql+psycopg://` [`app/config.py`].)
- **SQLite (dev and default test fallback):** `sqlite:///./mfg_visualiq.db` [`.env.example`] (note: `_source/backend/app/config.py` currently defaults to `sqlite:///./cmms_dev.db`). Default `pytest` uses an isolated temporary SQLite file `<tmp_path>/test_cmms.db` [`tests/conftest.py`]; setting `$env:TEST_USE_POSTGRES = "1"` runs tests against PostgreSQL database `plantguard_test` [`tests/conftest.py`].

1. **Setup (Python 3.12+ virtual environment & dependencies):**
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   Copy-Item ..\.env.example .env
   ```
   *(Edit `.env` to choose PostgreSQL `DATABASE_URL` or SQLite `DATABASE_URL=sqlite:///./mfg_visualiq.db`.)*

2. **Migrate (uses `DATABASE_URL` from `.env` via `alembic/env.py`):**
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

Sources: `.env.example`, `_source/backend/app/config.py`, and `_source/backend/tests/conftest.py`. No real secret values are listed.

| Name | Purpose | Default | Required |
|---|---|---|---|
| `DATABASE_URL` | Primary database connection string | `sqlite:///./cmms_dev.db` in `_source` (`sqlite:///./mfg_visualiq.db` in `.env.example`, PROPOSED to align) | No (has default; required for PG) |
| `POSTGRES_URL` | Precedence override checked before `DATABASE_URL` [`app/config.py`] | Unset | No |
| `SQLITE_FALLBACK_URL` | Documented fallback URL in `.env.example` (not read in `_source/backend/app/config.py` — PROPOSED) | `sqlite:///./mfg_visualiq.db` | No |
| `SECRET_KEY` | HS256 JWT signing secret [`app/security.py`] | `dev-cmms-secret-key-change-in-production` [`app/config.py`] | Yes in non-dev; set in `.env` |
| `STORAGE_DIR` | Local upload directory outside frontend public dir [`app/config.py`] | `./storage` | No |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins [`app/config.py`] | `http://localhost:5173,http://127.0.0.1:5173` | No |
| `ALLOW_PUBLIC_SIGNUP` | Allow public technician signup after first admin exists [`app/routers/auth.py`] | `False` | No |
| `COOKIE_SECURE` | Set `Secure` flag on auth cookies [`app/security.py`] | `False` (unless `VERCEL=1`) | No |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Access JWT lifetime in minutes [`app/config.py`] | `720` | No |
| `REFRESH_TOKEN_EXPIRE_DAYS` | Refresh JWT lifetime in days [`app/config.py`] | `7` | No |
| `AUTH_COOKIE_NAME` | Access cookie name [`app/config.py`] | `cmms_session` | No |
| `REFRESH_COOKIE_NAME` | Refresh cookie name [`app/config.py`] | `cmms_refresh` | No |
| `DEV_MODE` | Enables `POST /api/v1/auth/dev-switch` [`app/routers/auth.py`] | `True` | No |
| `TEST_USE_POSTGRES` | Switches `pytest` fixture to PostgreSQL `plantguard_test` [`tests/conftest.py`] | Unset (`0`) | No |

*Note: Optional AI/Azure variables in `.env.example` (`AZURE_OPENAI_*`, `AZURE_AI_SEARCH_*`) and `_source/backend/app/config.py` (`GEMINI_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `OPENROUTER_API_KEY`, `XAI_API_KEY`, `MISTRAL_API_KEY`, `OLLAMA_*`, `AI_*`) are not required in S1 and belong to Khushi's K5 provider configuration.*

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
- **PROPOSED (`500`):** `_source/backend/app/errors.py` does not currently register a catch-all `Exception` handler. S1 proposes adding a `500` handler returning `{"code": "internal_error", "message": "An unexpected error occurred."}` with no stack trace leaked [`REQUIREMENTS.md` PLAT-03].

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

Comparison of planned roles in `PR-PLAN.md` / `REQUIREMENTS.md` (`PLAT-02`) vs existing `_source/backend/` (`app/schemas.py`, `app/security.py`, `app/models.py`):

| Role | Exists today? | Notes |
|---|---|---|
| `Admin` (`admin`) | Yes | Org-wide administrator (`plant_id = null`); enforced via `require_admin` [`app/security.py`] |
| `Plant Admin` (`plant_admin`, PROPOSED) | No | Listed in `PR-PLAN.md` S2 & `REQUIREMENTS.md` PLAT-02; not present in `_source/backend/` `UserRole` literal [`app/schemas.py`] |
| `Technician` (`technician`) | Yes | Enforced via `require_technician`; plant-scoped in telemetry/workspace routes when `plant_id` is set [`app/security.py`] |
| `Approver` (`approver`) | Yes | Enforced via `require_approver`; plant-scoped in telemetry/workspace routes when `plant_id` is set [`app/security.py`] |

**Seeded DEMO users per role** (emails only; no passwords) [`app/seed.py`]:
- **Admin (DEMO):** `admin@plantguard.io` (`plant_id = null`)
- **Plant Admin:** None seeded in `_source` (PROPOSED for S2)
- **Approver (DEMO):** `approver@plantguard.io` (assigned to `MAIN` plant)
- **Technician (DEMO):** `tech@plantguard.io` (assigned to `MAIN` plant)

*Plant-scope rules (including `Plant Admin` and consistent plant-scope enforcement across all business endpoints) arrive in **S2** [`PR-PLAN.md` S2].*

---

## 10. Health endpoint

- **Existing route (`_source/backend/app/main.py`):** `GET /api/v1/health` executes `SELECT 1` against the configured database and returns:
  ```json
  {
    "status": "ok",
    "vector_mode": "sqlite_numpy"
  }
  ```
  *(Values for `vector_mode` in `app/database.py`: `"sqlite_numpy"`, `"postgres_numpy"`, or `"pgvector"`.)*
- **PROPOSED S1 alignment:** Keep `"status": "ok"` and `"vector_mode"` for backward compatibility, and optionally add `"database"` (`"sqlite"` | `"postgresql"`) and `"version"` (`"0.1.0"`) once agreed with Pragathi and Khushi.

---

## 11. Existing features that must keep working

**Baseline statement:** 17 pytest tests pass and `ruff` is clean on the staged `_source/backend/` baseline.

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
- **Escalation & Work Orders (`app/routers/workspaces.py`, `app/telemetry_engine.py`):**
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
- **Rules & Core Admin (`app/routers/rules.py`, `assets.py`, `asset_types.py`, `plants.py`, `users.py`, `plans.py`, `dashboard.py`):**
  - `GET/POST /api/v1/rules`, `GET/PUT/DELETE /api/v1/rules/{rule_id}`, `PATCH /api/v1/rules/{rule_id}/enabled`, `POST /api/v1/rules/{rule_id}/duplicate`
  - `GET/POST /api/v1/assets`, `GET /api/v1/assets/check-tag`, `GET/PATCH /api/v1/assets/{asset_id}`, `POST /api/v1/assets/{asset_id}/deactivate|reactivate`
  - `GET /api/v1/asset-models`, `GET/POST /api/v1/asset-types`, `GET/PATCH /api/v1/asset-types/{type_id}`, `PATCH /api/v1/asset-types/{type_id}/parts/{part_id}`, `GET/PUT /api/v1/asset-types/{type_id}/metrics`
  - `GET/POST /api/v1/plants`, `GET/PATCH /api/v1/plants/{plant_id}`, `GET/POST /api/v1/users`, `PATCH /api/v1/users/{user_id}`, `GET /api/v1/dashboard`, `GET /api/v1/audit-log`, `GET /api/v1/command-center`

### Baseline test coverage (`_source/backend/tests/`, 17 tests total)

| Test file | Count | What it covers | S1 note |
|---|---|---|---|
| `test_auth.py` | 4 | First-admin signup, public signup, login rate limiting, forced password change | Keep as-is |
| `test_assets_and_rules.py` | 1 | Asset types, part rename, doc upload/download, plant/asset CRUD, rule validation, dashboard, command center | Touches `documents` upload |
| `test_roles_and_quotas.py` | 2 | Non-admin 403 checks; user/asset/plan quota limits | Touches `quotas.py` (on SKIP list — see Section 15) |
| `test_phase_a_rbac_and_schema.py` | 4 | Alembic upgrade from scratch, CHLF 4 parts + explode vectors, 3-role RBAC + plant scope, Ollama mock fallback | `test_ollama_startup_check_falls_back_to_mock` imports `ai_status.py` (on SKIP list) |
| `test_phase_b_admin.py` | 1 | Explode vector update, NIS asset creation, `.md`/`.txt` upload, 3-tier rules | Touches `documents` upload |
| `test_phase_c_telemetry_and_escalation.py` | 2 | CSV replay, 3-tier fault injection, dedup, fast-forward auto-approve, duration window, Tier 3 raise-WO | Keep as-is |
| `test_phase_d_workflows.py` | 1 | Full Tier 1/2/3 WO lifecycles, evidence upload/download, QA close, hold, plant RBAC | Calls `workspaces.py` (which currently imports `rag_hook.py`) |
| `test_phase_e_ai_and_rag.py` | 2 | AI router failover/cooldown & RAG hybrid retrieval/abstention/auto-embed | Deferred to Khushi (uses `ai_router.py` & `rag_service.py`) |

---

## 12. Dependencies

### Kept in `backend/requirements.txt` for S1

Derived from `_source/backend/requirements.txt` (core API, ORM, auth, scheduler, test, and lint):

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
- `pillow>=11.0.0` *(Note: not imported in `_source/backend/app/` today; confirm with Pragathi if kept now for P3 image validation or deferred)*
- `pytest>=8.3.0`
- `httpx>=0.27.0`
- `ruff>=0.8.0`

### Proposed for the knowledge owner (Khushi), not in S1

- `litellm>=1.60.0` *(in `_source/backend/requirements.txt`)*
- `pymupdf4llm>=0.0.17` / `pymupdf*` *(`pymupdf4llm>=0.0.17` in `_source/backend/requirements.txt`)*
- `pgvector>=0.3.6` *(in `_source/backend/requirements.txt`; `models.py` `EmbeddingVector` only imports `pgvector.sqlalchemy` lazily when PostgreSQL `vector` extension is active)*
- `numpy>=2.0.0` *(in `_source/backend/requirements.txt`; unused in S1 when `rag_service.py` is skipped)*
- `openai` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `onnxruntime` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `tiktoken` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `huggingface-hub` *(PROPOSED — not in `_source/backend/requirements.txt`)*
- `boto3` *(PROPOSED — not in `_source/backend/requirements.txt`)*

---

## 13. Done criteria for S1

- [ ] Backend transplants cleanly to `backend/` and starts locally with `uvicorn` without Docker [`PR-PLAN.md` S1]
- [ ] `alembic upgrade head` works on an empty DB (SQLite and PostgreSQL) [`PR-PLAN.md` S1]
- [ ] `python -m app.seed` and `python -m app.seed --demo` succeed, and running seed twice creates no duplicates [`PR-PLAN.md` S1]
- [ ] `GET /api/v1/health` returns `200` with `{"status": "ok", ...}` [`PR-PLAN.md` S1]
- [ ] Baseline `pytest` suite passes (17 existing tests preserved/scoped accurately — see Section 15)
- [ ] `ruff check .` is clean on `backend/`

---

## 14. Honest limitations and demo-data notes

- All telemetry streams (`pump_telemetry.csv`, `mixer_telemetry.json`), fault injections, and escalation fast-forwards are **DEMO / simulated**; no live PLC, SCADA, or machine control exists [`app/telemetry_engine.py`, `REQUIREMENTS.md`].
- Default `SECRET_KEY` (`dev-cmms-secret-key-change-in-production`) and `DEV_MODE=True` in `app/config.py` are strictly for local POC development [`app/config.py`].
- `ensure_db_initialized()` in `app/main.py` calls `Base.metadata.create_all()` on startup/request outside pytest, and `seed_database` seeds `@plantguard.io` / `CMMS Admin API` legacy names [`app/main.py`, `app/seed.py`].
- Rate limiting (`_LOGIN_ATTEMPTS`), WebSocket connections (`ws_manager`), and custom uploaded telemetry replay buffers (`_CUSTOM_REPLAY_BUFFERS`) are in-memory single-process structures [`app/security.py`, `app/ws_manager.py`, `app/telemetry_engine.py`].
- `test_phase_a_rbac_and_schema.py` and `tests/conftest.py` hardcode `plantguard_test` as the PostgreSQL test database name [`tests/conftest.py`].

---

## 15. Open questions and items I could not verify

1. **UNKNOWN (SKIP list vs existing imports):** `quotas.py`, `ai_status.py`, and `rag_hook.py` are on the S1 SKIP list, but `_source/backend/app/routers/users.py`, `assets.py`, `plans.py`, `workspaces.py`, `main.py`, `tests/test_roles_and_quotas.py`, and `tests/test_phase_a_rbac_and_schema.py` import them. Should S1 stub/decouple those calls (breaking `test_roles_and_quotas` quota checks and `test_ollama_startup_check_falls_back_to_mock`), or keep minimal `quotas.py` until plans are removed?
2. **UNKNOWN (17 tests vs skipping AI/RAG):** `tests/test_phase_e_ai_and_rag.py` contains 2 of the 17 baseline tests and imports `app.ai_router` (SKIP list). Does S1 keep 15 active tests (deferring 2 to Khushi) or how should the 17-test baseline be tracked across S1?
3. **UNKNOWN (`workspaces.py` vs `API_CONTRACTS.md` work-order routes):** `API_CONTRACTS.md` lists `GET/POST/PATCH /api/v1/work-orders`, `/approve`, `/reject`, whereas `_source/backend/app/routers/workspaces.py` implements `/api/v1/approver/work-orders/*` and `/api/v1/technician/work-orders/*`. Confirm whether `/api/v1/work-orders` aliases are added in S6 or if Pragathi's P4 consumes the existing routes.
4. **UNKNOWN (`documents.py` in S1):** `_source/backend/app/routers/assets.py` imports `doc_to_out` from `documents.py`, and `test_assets_and_rules.py` + `test_phase_b_admin.py` upload documents via `documents.py`. Confirm whether `documents.py` stays temporarily in S1 (with ingest stubbed) or is replaced before S1 merges.
5. **UNKNOWN (`Pillow` dependency):** `pillow>=11.0.0` is in `_source/backend/requirements.txt` but has zero imports in `_source/backend/app/`. Confirm with Pragathi whether to keep it in S1 for P3 or add it in P3.
6. **Note on command execution:** `pytest` and `ruff` were not executed in this documentation-only pass (read-only command constraint); test counts (`17`) were verified by static inspection of `_source/backend/tests/test_*.py`.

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
