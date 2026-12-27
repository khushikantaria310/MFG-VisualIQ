# S2 Roles & Plant-Scope Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Khushi, Pragathi | **Date:** 2026-12-16 | **Version:** 0.1.1

---

## Changelog (v0.1 -> v0.1.1)

- Bumped version to `0.1.1` and date to `2026-12-16`.
- Locked `plant_admin` as read-only on org-wide `asset-types` and `asset_type` documents (only `admin` can create/edit/delete them).
- Specified `plant_id` non-null rules are enforced in the service/Pydantic layer (`422 validation_error`) and tests, not with a database `CHECK` constraint.
- Confirmed `resolve_scoped_plant_id` as the canonical dependency name and `403 forbidden_plant` when any non-admin has `plant_id = null`.
- Removed resolved open questions (`asset_type` doc writes and DB `CHECK` constraint).

---

## 1. Purpose and consumers

S2 enforces the four-role model (`admin`, `plant_admin`, `technician`, `approver`) and plant-scoped access across every business endpoint [`PR-PLAN.md` S2; `REQUIREMENTS.md` PLAT-02; `API_CONTRACTS.md`].

**Consumers:**
- **S3 / S5 / S7 (Shaman):** Uses the single plant-scope dependency on asset, component, and dashboard endpoints.
- **K2 / K3 / K5 / K7 (Khushi):** Reuses the exact same plant-scope dependency on knowledge upload, retrieval, Copilot, and agent trace endpoints [`PR-PLAN.md` Shared-file ownership].
- **P1 / P4 / P6 (Pragathi):** Renders role-appropriate navigation and permission states from `GET /api/v1/auth/me` [`UI_CONTRACTS.md`].

---

## 2. Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| `plant_admin` scope | Manages users, assets, rules, and plant/asset docs in own `plant_id` only; read-only on org-wide `asset-types` and `asset_type` docs; cannot modify plans, org settings, or other plants (`PROPOSED`) | Khushi, Pragathi |
| `admin` scope | Org-wide across all plants (`plant_id = null`) [`app/security.py:204`] | Pragathi, Khushi |
| `technician` & `approver` scope | Strictly plant-scoped (`plant_id` required, non-null) (`PROPOSED`) | Khushi, Pragathi |
| `plant_id` enforcement | Service/Pydantic layer (`422` on create/update) and tests, NOT a DB `CHECK` constraint; runtime non-admin with `plant_id = null` gets `403 forbidden_plant` (`PROPOSED`) | Khushi, Pragathi |
| Cross-plant access error | Keep HTTP `403` with `{"code": "forbidden_plant", "message": "You do not have permission to access another plant."}` [`app/security.py:207-211`] | Pragathi, Khushi |
| List filtering | Non-admin roles automatically filter list queries to `current_user.plant_id`; passing another `plant_id` returns `403 forbidden_plant` [`app/routers/workspaces.py:118-121`] | Khushi, Pragathi |
| Shared dependency | Single reusable FastAPI dependency `resolve_scoped_plant_id` wrapping `enforce_plant_scope` (`PROPOSED`) | Khushi |

---

## 3. Roles: today vs S2

| Role string | Exists today? | `plant_id` requirement | Capabilities |
|---|---|---|---|
| `admin` | Yes [`app/schemas.py:5`] | Optional (`null` for org-wide) [`app/seed.py:186`] | Org-wide admin: plans, org, plants, asset types, all-plant assets/users/rules/docs, `/ai/status`; denied on `/approver/*` and `/technician/*` [`test_phase_a_rbac_and_schema.py:115-117`] |
| `plant_admin` | No (`PROPOSED`) | **Required (non-null)** (`PROPOSED`) | Own-plant admin: manage `technician`/`approver` users, assets, rules, telemetry upload, and plant/asset docs in own plant only; read own plant & asset-type catalog (`PROPOSED`) |
| `technician` | Yes [`app/schemas.py:5`] | **Required (non-null)** (`PROPOSED`; nullable in `_source` [`app/models.py:111`]) | Own-plant technician WO queue, start/submit QA, step/inject fault, raise/dismiss alerts, read assets/components/docs [`app/routers/workspaces.py`, `telemetry.py`] |
| `approver` | Yes [`app/schemas.py:5`] | **Required (non-null)** (`PROPOSED`; nullable in `_source` [`app/models.py:111`]) | Own-plant approver queues, approve/dismiss/hold/QA-close WOs, fast-forward, raise/dismiss alerts, read assets/components/docs [`app/routers/workspaces.py`, `telemetry.py`] |

---

## 4. Permission matrix

Cells: **Allow** (all org plants) | **Own plant** (enforced via `plant_id == current_user.plant_id`) | **Deny** (`403 forbidden`). Auth still accepts `cmms_session` cookie or `Authorization: Bearer` [`app/security.py:124-132`].

| Endpoint group | `admin` | `plant_admin` (`PROPOSED`) | `technician` | `approver` |
|---|---|---|---|---|
| `auth` (`/signup`, `/login`, `/refresh`, `/logout`, `/me`, `/change-password`) | Allow | Allow | Allow | Allow |
| `users` (`/users*`) | Allow | Own plant (non-admin roles only) | Deny | Deny |
| `plans` (`/plans*`, `/organization*`) [`app/routers/plans.py`] | Allow | Deny | Deny | Deny |
| `plants` (`/plants*` CRUD vs `/plants/{id}/overview`) | Allow | Own plant read (`GET`), Deny write | Deny CRUD / Own plant `overview` | Deny CRUD / Own plant `overview` |
| `asset-types` (`/asset-models`, `/asset-types*`) | Allow | Read (`GET`) Allow, Deny write | Deny | Deny |
| `assets` read (`GET /assets*`, `/components*` per S3) | Allow | Own plant | Own plant | Own plant |
| `assets` write (`POST/PATCH/deactivate/reactivate`, `/check-tag`) | Allow | Own plant | Deny | Deny |
| `rules` (`/rules*`) | Allow | Own plant | Deny | Deny |
| `dashboard` (`/dashboard` vs `/audit-log`, `/command-center`) | Allow | Own plant | Own plant `/dashboard`, Deny `/audit-log` & `/command-center` | Own plant `/dashboard`, Deny `/audit-log` & `/command-center` |
| `telemetry` (`GET`, `/fast-forward` vs `/step`, `/inject-fault` vs `/upload`) | Allow | Own plant | Own plant (Deny `/upload`) | Own plant (Deny `/step`, `/inject-fault`, `/upload`) |
| `alerts` (`GET /alerts`, `/raise-work-order`, `/dismiss`) | Allow | Own plant | Own plant | Own plant |
| `work orders (approver)` (`/approver/*`) | Deny [`test_phase_a_rbac_and_schema.py:116`] | Deny | Deny [`test_phase_d_workflows.py:176`] | Own plant |
| `work orders (technician)` (`/technician/*`) | Deny [`test_phase_a_rbac_and_schema.py:117`] | Deny | Own plant | Deny [`test_phase_d_workflows.py:177`] |
| `documents` read (`GET /*/documents`, `/download`) | Allow | Own plant (+ org type docs) | Own plant (+ org type docs) | Own plant (+ org type docs) |
| `documents` write (`POST /*/documents`, `DELETE /documents/{id}`) | Allow | Own plant (`plant` & `asset` docs only; Deny `asset_type` docs) | Deny | Deny |
| `ai/status` (`GET /api/v1/ai/status` stub) | Allow | Deny | Deny [`test_phase_a_rbac_and_schema.py:195`] | Deny [`test_phase_a_rbac_and_schema.py:170`] |

---

## 5. Plant-scope rule, list filtering, and shared dependency

- **Existing helper [`app/security.py:202-211`]:** `enforce_plant_scope(user, plant_id)` passes for `admin` and raises `403 forbidden_plant` (`"You do not have permission to access another plant."`) when `user.plant_id != plant_id`.
- **S2 gap fix (`PROPOSED`):** Existing `enforce_plant_scope` skips the check if `user.plant_id is None` [`app/security.py:206`]. In S2, any non-admin user (`plant_admin`, `technician`, `approver`) with `plant_id is None` is rejected with `403 forbidden_plant`.
- **Single dependency (`PROPOSED`):** Expose `resolve_scoped_plant_id(requested_plant_id: int | None = None, current_user: User = Depends(get_current_user)) -> int | None` (plus `enforce_plant_scope(current_user, resource.plant_id)` for item-level routes).
- **List endpoints:** For `admin`, `resolve_scoped_plant_id` returns `requested_plant_id` (`None` = all plants). For non-admin roles, passing a different `plant_id` raises `403 forbidden_plant`; otherwise queries filter by `current_user.plant_id` (matching `_plant_scope_filter` in [`app/routers/workspaces.py:118-121`]).

---

## 6. Data changes and seeded DEMO users

- **Schema / validation (`PROPOSED`):**
  - Update `UserRole` literal in `app/schemas.py:5` and `User.role` comment in `app/models.py:117` to `"admin" | "plant_admin" | "approver" | "technician"`.
  - Enforce `plant_id` non-null in `UserCreateRequest` / `UserUpdateRequest` and user service layer when `role != "admin"` (`422 validation_error`); no DB `CHECK` constraint (`PROPOSED`).
  - **Migration (`PROPOSED`):** Alembic revision `0004_plant_admin_and_scope` (no column rename needed since `users.role` is `String(32)` and `users.plant_id` exists from `0003`; backfills any non-admin null `plant_id` to `MAIN` plant if present).
- **Seeded DEMO users (emails only, no passwords) [`app/seed.py:185-189`]:**
  - `admin`: `admin@plantguard.io` (DEMO, `plant_id = null`)
  - `plant_admin`: `plantadmin@plantguard.io` (DEMO, `PROPOSED`, assigned to `MAIN` plant)
  - `approver`: `approver@plantguard.io` (DEMO, assigned to `MAIN` plant)
  - `technician`: `tech@plantguard.io` (DEMO, assigned to `MAIN` plant)

---

## 7. Integration with Khushi's knowledge & retrieval endpoints

Khushi's `backend/app/knowledge/`, Copilot, and agent endpoints (`K2`–`K7`) must import `resolve_scoped_plant_id` and `enforce_plant_scope` from `app.security` rather than re-implementing plant checks [`PR-PLAN.md` Shared-file ownership]:
- Plant-scoped and asset-scoped chunks/documents filter by `resolve_scoped_plant_id(plant_id)` and verify `enforce_plant_scope(current_user, asset.plant_id)` (matching `app/routers/ai.py:30-42`).
- Asset-type / part catalog documents remain readable across plants within the same `org_id` unless restricted by `plant_id`.

---

## 8. Done criteria for S2

- [ ] `admin`, `plant_admin`, `technician`, and `approver` roles and plant scope enforced on all endpoints [`PR-PLAN.md` S2]
- [ ] `plant_admin` cannot access plans, org settings, other plants, or create `admin` users
- [ ] Non-admin access to another plant's resource returns `403 forbidden_plant`
- [ ] List endpoints filter to `current_user.plant_id` for non-admin roles; `admin` sees all plants
- [ ] Pytest covers **every row group in the permission matrix**, including every allow, own-plant, and `403` denial case
- [ ] Existing 14 S1 tests remain green and `ruff check .` passes

---

## 9. Honest limitations

- Single-organization (`org_id`) tenancy only; multi-tenant enterprise OIDC/RBAC is out of scope [`REQUIREMENTS.md`].
- Legacy `@plantguard.io` demo emails remain until the post-S1 rename PR.

---

## 10. Open questions

None (settled in v0.1.1).

---

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Khushi | `resolve_scoped_plant_id` / `enforce_plant_scope` integration for K2–K7 and permission matrix | | |
| Pragathi | 4-role matrix (`plant_admin`, `admin`, `technician`, `approver`) and `403 forbidden_plant` handling for UI | | |

---

## Evidence log

- `.planning/PR-PLAN.md`, `REQUIREMENTS.md`, `contracts/API_CONTRACTS.md`, `contracts/UI_CONTRACTS.md`, `contracts/S1-foundation-contract.md`, `contracts/S3-asset-component-contract.md`
- `_source/backend/app/security.py`, `models.py`, `schemas.py`, `seed.py`, `routers/*.py`, `tests/test_phase_a_rbac_and_schema.py`, `tests/test_phase_d_workflows.py`, `tests/test_roles_and_quotas.py`
