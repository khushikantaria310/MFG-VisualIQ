# S7 Dashboard & Overview Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Pragathi | **Date:** 2026-12-16 | **Version:** 0.1.1

---

## Changelog (v0.1 -> v0.1.1)

- Bumped version to `0.1.1` and date to `2026-12-16`.
- Locked `recent_runs: []` in `/dashboard` for Khushi to populate in K7; removed resolved open question.
- Marked `/assets` quick-action target as backed by `S5` and `/knowledge` + `/studio` as `PROPOSED` (confirmed by Pragathi).
- Aligned `is_demo`, `demo_notice`, and `"Illustrative demo geometry - not engineering CAD"` consistency with `S3`/`S4`/`S5`, and added `DRAFT` (`PROPOSED`) to `status_breakdown.work_orders`.

---

## 1. Purpose and consumers

S7 defines the stable Overview dashboard API payload backed by seeded SQL counts and activity logs [`PR-PLAN.md` S7; `REQUIREMENTS.md` ASSET-01].

**Consumers:**
- **P2 (Pragathi):** Renders Overview KPI cards, maintenance/asset status breakdown, recent activity, quick actions, and the required `"Demo data — not live plant telemetry"` label [`PR-PLAN.md` P2; `UI_CONTRACTS.md`].

---

## 2. Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| Endpoint path | Keep `GET /api/v1/dashboard` (`API_CONTRACTS.md`) and extend it backward-compatibly rather than creating a competing route | Pragathi |
| Backward compatibility | Preserve existing `setup`, `counts`, and `recent_activity` keys from `app/routers/dashboard.py:115-131` | Pragathi |
| Added P2 sections | Add `is_demo`, `demo_notice`, `status_breakdown`, `quick_actions` (`/assets` via S5; `/knowledge` & `/studio` `PROPOSED`), and `recent_runs` (`[]` for K7) (`PROPOSED`) | Pragathi |
| Plant & role scope | Open to all authenticated roles via S2 `resolve_scoped_plant_id`; non-admins see own `plant_id` only (`PROPOSED`) | Pragathi |
| Demo honesty flag | Include `is_demo: true` and `demo_notice` consistently with `S3`; UI uses `"Demo data — not live plant telemetry"` and `"Illustrative demo geometry - not engineering CAD"` [`UI_CONTRACTS.md`, `S4`] | Pragathi |

---

## 3. Endpoint comparison (`dashboard.py` & `UI_CONTRACTS.md`)

- **Existing `GET /api/v1/dashboard` [`app/routers/dashboard.py:43-131`]:** Requires `require_admin`; returns `setup` (`has_team`, `has_asset_types_ready`, `has_assets`, `has_rules`, `all_done`), `counts` (`users`, `plants`, `asset_types`, `assets`, `active_rules`), and `recent_activity` (last 8 `AuditLogOut` rows).
- **Added for P2 / `UI_CONTRACTS.md` (`PROPOSED`):**
  - Open access to all 4 S2 roles (`admin`, `plant_admin`, `technician`, `approver`) with optional `?plant_id=` query parameter (enforced by S2 `resolve_scoped_plant_id`).
  - `is_demo` (`bool`) and `demo_notice` (`"Demo data — not live plant telemetry"` [`UI_CONTRACTS.md`]).
  - Additional `counts` keys: `open_alerts`, `open_work_orders`, `pending_approvals`, `documents`.
  - `status_breakdown`: counts grouped by asset status, work-order status, and alert tier.
  - `quick_actions`: navigation targets (`/assets` backed by `S5`; `/knowledge` and `/studio` `PROPOSED`, matching `UI_CONTRACTS.md` / `ROADMAP.md` Phase 2).
  - `recent_runs`: stays as an empty list `[]` in `/dashboard` for Khushi to fill in K7.

---

## 4. Response schema & DEMO example

**Endpoint:** `GET /api/v1/dashboard?plant_id={optional_int}`

| Field | Type | Required | Notes |
|---|---|---|---|
| `is_demo` | `bool` | Yes (`PROPOSED`) | Always `true` on seeded POC data (consistent with `S3`) |
| `demo_notice` | `str` | Yes (`PROPOSED`) | `"Demo data — not live plant telemetry"` [`UI_CONTRACTS.md`] |
| `plant_id` | `int \| null` | Yes (`PROPOSED`) | Scoped plant ID (`null` when org-wide `admin`) |
| `setup` | `object` | Yes | Existing 5 booleans (`has_team`, `has_asset_types_ready`, `has_assets`, `has_rules`, `all_done`) [`app/routers/dashboard.py:116-122`] |
| `counts` | `object` | Yes | Existing (`users`, `plants`, `asset_types`, `assets`, `active_rules`) + `PROPOSED` (`open_alerts`, `open_work_orders`, `pending_approvals`, `documents`) |
| `status_breakdown` | `object` | Yes (`PROPOSED`) | `{assets: {active, inactive}, work_orders: {...}, alerts: {...}}` |
| `recent_activity` | `list[AuditLogOut]` | Yes | Last 8 audit entries [`app/routers/dashboard.py:99-104`; `app/schemas.py:366-378`]; `details_json` & `user_email` nullable |
| `recent_runs` | `list[object]` | Yes (`PROPOSED`) | `[]` in `/dashboard`; Khushi populates in K7 |
| `quick_actions` | `list[object]` | Yes (`PROPOSED`) | `[{id, label, route}]`: `/assets` (`S5`), `/knowledge` (`PROPOSED`), `/studio` (`PROPOSED`) |

```json
{
  "is_demo": true,
  "demo_notice": "Demo data — not live plant telemetry",
  "plant_id": null,
  "setup": {
    "has_team": true,
    "has_asset_types_ready": true,
    "has_assets": true,
    "has_rules": true,
    "all_done": true
  },
  "counts": {
    "users": 4,
    "plants": 2,
    "asset_types": 3,
    "assets": 3,
    "active_rules": 7,
    "open_alerts": 0,
    "open_work_orders": 0,
    "pending_approvals": 0,
    "documents": 4
  },
  "status_breakdown": {
    "assets": { "active": 3, "inactive": 0 },
    "work_orders": {
      "DRAFT": 0,
      "PENDING_APPROVAL": 0,
      "OPEN": 0,
      "AUTO_APPROVED": 0,
      "IN_PROGRESS": 0,
      "ON_HOLD": 0,
      "SUBMITTED_QA": 0,
      "CLOSED": 0,
      "DISMISSED": 0
    },
    "alerts": { "EMERGENCY_4H": 0, "WARNING_24H_AUTO": 0, "INSPECTION_ALERT": 0 }
  },
  "recent_activity": [],
  "recent_runs": [],
  "quick_actions": [
    { "id": "asset_explorer", "label": "Asset Explorer", "route": "/assets" },
    { "id": "knowledge_hub", "label": "Knowledge Hub", "route": "/knowledge" },
    { "id": "asset_studio", "label": "Asset Studio", "route": "/studio" }
  ]
}
```

---

## 5. Role behaviour, empty state, errors, stability & performance

- **Role & plant scope (depends on S2):** `admin` sees org-wide totals (`plant_id: null`) or filtered by `?plant_id=`. `plant_admin`, `technician`, and `approver` see metrics/activity filtered to `current_user.plant_id`; requesting a different `plant_id` returns `403 forbidden_plant` [`app/security.py:207-211`].
- **Empty database state:** All `counts` and `status_breakdown` values are `0`, `setup.*` booleans are `false`, `recent_activity` and `recent_runs` are `[]`, and `quick_actions` still returns the static navigation list.
- **Errors:** `401 unauthorized` (unauthenticated), `403 forbidden_plant` (cross-plant `?plant_id=`), `422 validation_error` (non-int `plant_id`).
- **Stability rule:** Seeded DEMO metrics are deterministic; any field removal or rename requires a contract version bump and advance notice to **Pragathi**.
- **Performance:** Uses grouped SQL `COUNT` queries (no per-asset loops); target response `< 50 ms` on the local demo dataset.

---

## 6. Done criteria for S7

- [ ] `GET /api/v1/dashboard` serves stable seeded DEMO payload matching P2 Overview needs [`PR-PLAN.md` S7]
- [ ] Per-role tests verify `admin` (org-wide + `?plant_id=`), `plant_admin`, `technician`, and `approver` scoping + `403 forbidden_plant`
- [ ] Empty-database test verifies zeroed counts and `[]` arrays with HTTP `200`
- [ ] Unauthenticated request returns `401`

---

## 7. Honest limitations

- `recent_runs` returns `[]` until Khushi implements K7 agent/Copilot run persistence.
- `quick_actions` routes `/knowledge` and `/studio` are `PROPOSED` (`/assets` is backed by `S5`).

---

## 8. Open questions

1. **Proposed quick-action routes (Owner: Pragathi):** Confirm `PROPOSED` P1 router paths `/knowledge` (Knowledge Hub) and `/studio` (Asset Studio); `/assets` is confirmed by `S5`.

---

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Pragathi | Overview payload shape, `quick_actions` routes, `status_breakdown` keys, and role-scoped behaviour | | |

---

## Evidence log

- `.planning/PR-PLAN.md`, `ROADMAP.md`, `REQUIREMENTS.md`, `contracts/API_CONTRACTS.md`, `contracts/UI_CONTRACTS.md`, `contracts/S1-foundation-contract.md`, `contracts/S2-roles-plant-scope-contract.md`
- `_source/backend/app/routers/dashboard.py`, `schemas.py`, `models.py`, `seed.py`
