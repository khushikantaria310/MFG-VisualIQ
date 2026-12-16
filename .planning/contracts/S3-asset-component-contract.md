# S3 Asset & Component Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Pragathi, Khushi | **Date:** 2026-12-16 | **Version:** 0.2.1

---

## Changelog (v0.2 -> v0.2.1)

- Bumped version to `0.2.1` and date to `2026-12-16`.
- Replaced S3-local hook names (`require_plant_scoped_asset`, `get_effective_plant_id`) with S2's canonical `resolve_scoped_plant_id` (and `enforce_plant_scope`).
- Noted `.glb` file verification and node inspection (`chlf-t-12-20.glb`, `nis-f-50-32-160.glb`) as resolved by `S4-viewer-3d-contract.md` (`v0.1.1`).
- Standardized geometry label text to `"Illustrative demo geometry - not engineering CAD"` and role names to `admin`, `plant_admin`, `technician`, `approver`.

## Changelog (v0.1 -> v0.2)

- Updated status to `PROPOSED FOR REVIEW` and version to `0.2`.
- Added **Decisions** table near the top and **Sign-off** table at the end.
- Updated `GET /api/v1/assets` query filters to keep `asset_type_id` (`int`, existing) and **add** `model_key` (`str`, PROPOSED); removed `asset_type` query parameter.
- Clarified Section 4 & 5 pump parts scope: S4 adds `impeller`, `shaft`, `bearings`, `coupling`, and `seal` to `nis_50_32_160` only (`chlf_12_20` later if time allows), without inventing `component_id` strings; added an **ILLUSTRATIVE** nesting proposal (`impeller`, `seal` under `pumpVolute`; `shaft`, `bearings`, `coupling` under `adapterBracket`).
- Added nullable `function`, `material`, and `notes` to `TypePart` (`type_parts`); fixed asset-level `manufacturer` to `null`; populated `rated_specs` solely from facts present in manifest names/descriptions (`{"motor_power_kw": 0.55}` for `nis_50_32_160`, `null` for `chlf_12_20` and `fanel_mikser`); required generic `is_demo`-marked descriptions.
- Clarified access control: all four S3 endpoints require authentication for all roles via the single plant-scope dependency hook; enforcement arrives in S2.
- Replaced resolved open questions with remaining open items and assigned owners (`S4 geometry`, `team`).

---

## Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| Asset query filters | Keep `asset_type_id` (existing) and add `model_key`; do not add `asset_type` | Pragathi, Khushi |
| Pump parts scope | S4 adds `impeller`, `shaft`, `bearings`, `coupling`, `seal` to `nis_50_32_160` only (`chlf_12_20` later if time allows); no invented IDs | Shaman (S4), Pragathi, Khushi |
| Illustrative component nesting | `impeller` & `seal` under `pumpVolute`; `shaft`, `bearings` & `coupling` under `adapterBracket` (finalized in S4 against real geometry) | Shaman (S4), Pragathi |
| Component & asset metadata | Add nullable `function`, `material`, `notes` to `TypePart`; `manufacturer` stays `null`; `rated_specs` from manifest facts only (`0.55` kW on `nis_50_32_160`, else `null`) | Pragathi, Khushi |
| Endpoint access | All roles (`admin`, `plant_admin`, `technician`, `approver`) authenticated via S2 `resolve_scoped_plant_id`; enforcement arrives in S2 | Pragathi, Khushi |

---

## 1. Purpose and consumers

This contract freezes the asset, component, and manifest API shapes and identifiers before dependent backend and UI implementation starts [`PR-PLAN.md` Rule 7, S3].

**Consumers:**
- **K3 (Khushi):** Filters approved knowledge retrieval by `asset_id`, `asset_type_id`, and `component_id` [`PR-PLAN.md` K3].
- **K6 / K7 (Khushi):** Passes selected `asset_id` and `component_id` as Copilot context and into the bounded `Asset Context` agent trace step [`PR-PLAN.md` K6, K7; `REQUIREMENTS.md` COP-01, AGENT-01].
- **P2 (Pragathi):** Displays seeded demo asset counts and links from Overview quick actions into Asset Explorer [`PR-PLAN.md` P2; `UI_CONTRACTS.md`].
- **S4 (Shaman):** Binds 3D Three.js / GLB mesh/group names strictly to `component_id` values and uses `explode_vector` [`PR-PLAN.md` S4; `REQUIREMENTS.md` ASSET-03].
- **S5 (Shaman):** Renders Asset Explorer search, filters, tabs, component tree, metadata, synchronized 3D selection, and illustrative geometry labels [`PR-PLAN.md` S5; `REQUIREMENTS.md` ASSET-02].

---

## 2. Naming rules

- **`component_id` is immutable:** `component_id` is a stable string (`String(120)` in `TypePart` [`app/models.py`]), unique within an `asset_type` (`uq_type_parts_component` [`app/models.py`]), never renamed, and equal to the 3D mesh/group name [`PR-PLAN.md` S4; `REQUIREMENTS.md` ASSET-03].
- **Labels may change; IDs may not:** Display `label` may be edited via `PATCH /api/v1/asset-types/{type_id}/parts/{part_id}` without changing `component_id` [`app/routers/asset_types.py`, `tests/test_assets_and_rules.py`].
- **Casing actually used in manifests:** **camelCase** (for example `baseFrame`, `adapterBracket`, `pumpVolute`, `electricMotor`) [`_source/backend/app/manifests/*.manifest.json`].
- **Child-part path style actually used in manifests:** Flat `parts` array with an explicit `parent_component_id` field (`str | null`); all entries currently have `"parent_component_id": null` (no slash/dot hierarchical paths like `parent/child` are used) [`_source/backend/app/manifests/*.manifest.json`, `app/models.py`].

---

## 3. Manifest comparison

Programmatic comparison between `_source/backend/app/manifests/*.manifest.json` and `_source/src/models/manifests/*.manifest.json`:

| Machine (`model_key`) | Backend path | Frontend path | Identical? |
|---|---|---|---|
| `chlf_12_20` | `_source/backend/app/manifests/chlf_12_20.manifest.json` | `_source/src/models/manifests/chlf_12_20.manifest.json` | **Identical** (text & JSON, 1493 bytes) |
| `fanel_mikser` | `_source/backend/app/manifests/fanel_mikser.manifest.json` | `_source/src/models/manifests/fanel_mikser.manifest.json` | **Identical** (text & JSON, 1913 bytes) |
| `nis_50_32_160` | `_source/backend/app/manifests/nis_50_32_160.manifest.json` | `_source/src/models/manifests/nis_50_32_160.manifest.json` | **Identical** (text & JSON, 1544 bytes) |

**Single source of truth (PROPOSED):** `backend/app/manifests/` [`app/manifests_loader.py`]. The backend seeds `AssetType`, `TypePart`, `TypeMetric`, and `manifest_json` from `backend/app/manifests/`, and the frontend consumes component lists from the S3 API rather than maintaining an independent hand-edited manifest copy.

---

## 4. Demo pump component table (`nis_50_32_160`)

Programmatically extracted from `_source/backend/app/manifests/nis_50_32_160.manifest.json`:
- Machine metadata in manifest: `model_key`: `"nis_50_32_160"`, `name`: `"NIS(F)50-32-160 (0.55)"`, `code`: `"NIS-50-32-160"`, `category`: `"End-Suction Centrifugal Pump"`, `source_type`: `"CAD_STEP"`, `model_url`: `"/models/nis-f-50-32-160.glb"`.

### Existing parts in `nis_50_32_160.manifest.json`

| `component_id` | `label` | `parent_component_id` | `explode_vector` | `function` / `material` / `notes` |
|---|---|---|---|---|
| `baseFrame` | `Mounting Base Frame` | `null` | `[0, -0.13, 0]` | `null` (PROPOSED nullable columns) |
| `adapterBracket` | `Lantern Adapter Bracket` | `null` | `[0.02, 0.05, 0]` | `null` (PROPOSED nullable columns) |
| `pumpVolute` | `Pump Volute Casing` | `null` | `[0.18, 0.03, 0]` | `null` (PROPOSED nullable columns) |
| `electricMotor` | `Electric Motor` | `null` | `[-0.18, 0.03, 0]` | `null` (PROPOSED nullable columns) |

### To be added in S4 (`nis_50_32_160` only; IDs NOT invented here)

- **Impeller** (proposed concept; exact `component_id` defined in S4)
- **Shaft** (proposed concept; exact `component_id` defined in S4)
- **Bearings** (proposed concept; exact `component_id` defined in S4)
- **Coupling** (proposed concept; exact `component_id` defined in S4)
- **Seal** (proposed concept; exact `component_id` defined in S4)

### Illustrative component nesting proposal (**ILLUSTRATIVE** — final decision in S4 against the real geometry)

| Proposed concept | Illustrative `parent_component_id` | Rationale |
|---|---|---|
| Impeller | `pumpVolute` | Rotating hydraulic element housed inside volute casing |
| Seal | `pumpVolute` | Shaft seal mounted at the volute backplate/stuffing box |
| Shaft | `adapterBracket` | Drive shaft spanning the lantern adapter bracket |
| Bearings | `adapterBracket` | Support bearings seated in the bracket/bearing housing |
| Coupling | `adapterBracket` | Motor-to-pump shaft coupling inside the lantern bracket |

*(See Appendix A for `chlf_12_20.manifest.json` and `fanel_mikser.manifest.json` component tables.)*

---

## 5. Gap list

`ROADMAP.md` Phase 1 deliverable requires the user to *"open the demo pump, rotate/zoom, select impeller/bearing, and see metadata"*, and `REQUIREMENTS.md` (`ASSET-03`) states: *"Centrifugal pump includes casing, impeller, shaft, bearings, coupling, motor, and seal with mesh/group names equal to component IDs."*

**Findings in current manifests:**
- `nis_50_32_160.manifest.json` contains **neither** `impeller` **nor** `bearing` (only `baseFrame`, `adapterBracket`, `pumpVolute`, `electricMotor`).
- `chlf_12_20.manifest.json` also contains **neither** `impeller` **nor** `bearing` (only `mountingBase`, `pumpCasing`, `portPlugs`, `electricMotor`).

**Scope decision for S4:**
- S4 adds the five missing parts (`impeller`, `shaft`, `bearings`, `coupling`, `seal`) to **`nis_50_32_160` only**; `chlf_12_20` may be expanded later if time allows.
- Adding the 3D mesh/group nodes and updating `nis_50_32_160.manifest.json` is owned by the **3D owner (S4, Shaman)**. Exact `component_id` strings are not invented in this contract until S4 creates the real 3D mesh/group names.

---

## 6. Current state in `_source/backend`

- **Models & tables [`app/models.py`, `alembic/versions/`]:**
  - `Plant` (`plants`): `id`, `org_id`, `name`, `code`, `location`, `is_active`
  - `AssetType` (`asset_types`): `id`, `org_id`, `name`, `code`, `category`, `description`, `model_key`, `source_type`, `model_url`, `manifest_json`, `is_active`
  - `TypePart` (`type_parts`): `id`, `asset_type_id`, `component_id`, `label`, `parent_component_id`, `explode_vector`
  - `TypeMetric` (`type_metrics`): `id`, `asset_type_id`, `key`, `label`, `unit`, `min_value`, `max_value`
  - `Asset` (`assets`): `id`, `org_id`, `asset_type_id`, `plant_id`, `name`, `tag`, `serial_no`, `installed_on`, `telemetry_stream_id`, `status`, `notes`, `created_at`
- **Existing routes [`app/routers/assets.py`, `workspaces.py`]:**
  - `GET /api/v1/assets` (`require_admin` only; filters: `q`, `plant_id`, `asset_type_id`, `status`, `sort`, `page`, `page_size`)
  - `GET /api/v1/assets/{asset_id}` (`require_admin` only; returns `AssetDetailOut`)
  - `GET /api/v1/approver/assets` & `/approver/assets/{asset_id}` (`require_approver`)
  - `GET /api/v1/technician/assets` & `/technician/assets/{asset_id}` (`require_technician`)
- **Existing seed [`app/seed.py`]:**
  - `seed_database()` seeds `MAIN` plant and all 3 `AssetType`s + `TypePart`s + `TypeMetric`s.
  - `seed_demo_data()` seeds `PLANT-B`, 3 demo users, 3 demo assets (`MACHINE2034`, `PUMP-1`, `NIS-01`), and rules.
- **Differences from the S3 contract below:**
  - `GET /api/v1/assets` and `GET /api/v1/assets/{id}` currently enforce `require_admin` instead of all authenticated roles through the single plant-scope dependency (`PROPOSED`).
  - `GET /api/v1/assets` currently filters by `asset_type_id` (`int`); S3 keeps `asset_type_id` and adds `model_key` (`str`, `PROPOSED`).
  - `GET /api/v1/assets/{id}/components` and `GET /api/v1/assets/{id}/components/{component_id}` do **not exist** yet (`PROPOSED`).
  - `is_demo`, `geometry_is_illustrative`, `manufacturer`, `model`, `rated_specs`, `location`, and `TypePart` `function`, `material`, `notes` do **not exist** yet (`PROPOSED`).

---

## 7. Endpoints

All endpoints below are under `/api/v1`, require authentication for **all roles** via the single plant-scope dependency (plant-scope enforcement arrives in **S2**), and are **PROPOSED** (new routes or schema/auth updates to existing routes).

### 7.1 `GET /api/v1/assets` (PROPOSED updates to existing route)

- **Purpose:** List and search assets visible to the authenticated user (scoped by `org_id` and plant-scope dependency).
- **Query params:**
  - `q` (`string`, optional): case-insensitive substring match on `name`, `tag`, `serial_no` [`app/routers/assets.py`]
  - `plant_id` (`int`, optional): filter by plant ID [`app/routers/assets.py`]
  - `asset_type_id` (`int`, optional): filter by `Asset.asset_type_id` (existing [`app/routers/assets.py`])
  - `model_key` (`string`, optional, PROPOSED): filter by `AssetType.model_key` (e.g., `nis_50_32_160`)
  - `status` (`string`, optional): `"active"` | `"inactive"` [`app/routers/assets.py`]
  - `page` (`int`, default `1`, `>= 1`) [`app/routers/assets.py`]
  - `page_size` (`int`, default `20`, `1..100`) [`app/routers/assets.py`]

| Field | Type | Required | Notes |
|---|---|---|---|
| `items` | `list[AssetOut]` | Yes | Paginated asset summary objects [`app/routers/assets.py`] |
| `items[].id` | `int` | Yes | Asset primary key [`app/schemas.py`] |
| `items[].org_id` | `int` | Yes | Organization ID [`app/schemas.py`] |
| `items[].asset_type_id` | `int` | Yes | AssetType ID [`app/schemas.py`] |
| `items[].asset_type_name` | `str` | Yes | AssetType display name [`app/schemas.py`] |
| `items[].asset_type_code` | `str` | Yes | AssetType code [`app/schemas.py`] |
| `items[].model_key` | `str` | Yes | Manifest key [`app/schemas.py`] |
| `items[].model_url` | `str \| null` | Yes (PROPOSED) | From `AssetType.model_url` [`app/models.py`] |
| `items[].plant_id` | `int` | Yes | Plant ID [`app/schemas.py`] |
| `items[].plant_name` | `str` | Yes | Plant name [`app/schemas.py`] |
| `items[].plant_code` | `str` | Yes | Plant code [`app/schemas.py`] |
| `items[].name` | `str` | Yes | Asset name [`app/schemas.py`] |
| `items[].tag` | `str` | Yes | Unique org tag [`app/schemas.py`] |
| `items[].serial_no` | `str \| null` | Yes | Serial number [`app/schemas.py`] |
| `items[].installed_on` | `date \| null` | Yes | Installation date [`app/schemas.py`] |
| `items[].status` | `str` | Yes | `"active"` \| `"inactive"` [`app/schemas.py`] |
| `items[].is_demo` | `bool` | Yes (PROPOSED) | `true` for seeded demo assets |
| `items[].geometry_is_illustrative` | `bool` | Yes (PROPOSED) | `true` for illustrative POC 3D geometry |
| `items[].manufacturer` | `str \| null` | Yes (PROPOSED) | Stays `null` on seeded demo assets |
| `items[].model` | `str \| null` | Yes (PROPOSED) | Manifest `name` |
| `items[].location` | `str \| null` | Yes (PROPOSED) | Plant or asset location (`null` if unset) |
| `items[].notes` | `str \| null` | Yes | Generic demo description when `is_demo` is `true` [`app/schemas.py`] |
| `items[].rules_count` | `int` | Yes | Count of rules on asset [`app/schemas.py`] |
| `items[].created_at` | `datetime` | Yes | ISO 8601 UTC [`app/schemas.py`] |
| `total` | `int` | Yes | Total matching rows [`app/routers/assets.py`] |
| `page` | `int` | Yes | Current page [`app/routers/assets.py`] |
| `page_size` | `int` | Yes | Page size [`app/routers/assets.py`] |

**JSON example (DEMO):**
```json
{
  "items": [
    {
      "id": 3,
      "org_id": 1,
      "asset_type_id": 3,
      "asset_type_name": "NIS(F)50-32-160 (0.55)",
      "asset_type_code": "NIS-50-32-160",
      "model_key": "nis_50_32_160",
      "model_url": "/models/nis-f-50-32-160.glb",
      "plant_id": 1,
      "plant_name": "Main plant",
      "plant_code": "MAIN",
      "name": "Transfer Pump NIS-01",
      "tag": "NIS-01",
      "serial_no": "NIS-2025-055",
      "installed_on": null,
      "status": "active",
      "is_demo": true,
      "geometry_is_illustrative": true,
      "manufacturer": null,
      "model": "NIS(F)50-32-160 (0.55)",
      "location": "Primary facility",
      "notes": "Synthetic demo asset: NIS(F)50-32-160 (0.55) end-suction transfer pump.",
      "rules_count": 2,
      "created_at": "2026-12-13T12:00:00Z"
    }
  ],
  "total": 1,
  "page": 1,
  "page_size": 20
}
```

**Errors:**
- `401`: `{"code": "unauthorized", "message": "Sign in to continue."}` [`app/security.py`]
- `403` (S2 plant scope): `{"code": "forbidden_plant", "message": "You do not have permission to access another plant."}` [`app/security.py`]

---

### 7.2 `GET /api/v1/assets/{id}` (PROPOSED updates to existing route)

- **Purpose:** Fetch full asset detail, metadata, parts, metrics, documents, and rules for Asset Explorer and Copilot context.
- **Path param:** `id` (`int`, required).

| Field | Type | Required | Notes |
|---|---|---|---|
| *(All `AssetOut` fields)* | — | Yes | Same summary fields as Section 7.1 [`app/schemas.py`] |
| `rated_specs` | `dict \| null` | Yes (PROPOSED) | Only facts present in code/manifest descriptions (`{"motor_power_kw": 0.55}` on `nis_50_32_160`, else `null`) |
| `parts` | `list[TypePartOut]` | Yes | Flat component list (includes `function`, `material`, `notes`) [`app/schemas.py`] |
| `metrics` | `list[TypeMetricOut]` | Yes | Metric catalog with min/max/unit [`app/schemas.py`] |
| `documents` | `list[DocumentOut]` | Yes | Asset-type scoped documents [`app/schemas.py`] |
| `machine_documents` | `list[DocumentOut]` | Yes | Asset-instance documents [`app/schemas.py`] |
| `plant_documents` | `list[DocumentOut]` | Yes | Plant-scoped documents [`app/schemas.py`] |
| `rules` | `list[RuleOut]` | Yes | Rules configured on asset [`app/schemas.py`] |

**JSON example (DEMO):**
```json
{
  "id": 3,
  "org_id": 1,
  "asset_type_id": 3,
  "asset_type_name": "NIS(F)50-32-160 (0.55)",
  "asset_type_code": "NIS-50-32-160",
  "model_key": "nis_50_32_160",
  "model_url": "/models/nis-f-50-32-160.glb",
  "plant_id": 1,
  "plant_name": "Main plant",
  "plant_code": "MAIN",
  "name": "Transfer Pump NIS-01",
  "tag": "NIS-01",
  "serial_no": "NIS-2025-055",
  "installed_on": null,
  "status": "active",
  "is_demo": true,
  "geometry_is_illustrative": true,
  "manufacturer": null,
  "model": "NIS(F)50-32-160 (0.55)",
  "location": "Primary facility",
  "rated_specs": {
    "motor_power_kw": 0.55
  },
  "notes": "Synthetic demo asset: NIS(F)50-32-160 (0.55) end-suction transfer pump.",
  "rules_count": 2,
  "created_at": "2026-12-13T12:00:00Z",
  "parts": [
    {
      "id": 11,
      "asset_type_id": 3,
      "component_id": "baseFrame",
      "label": "Mounting Base Frame",
      "parent_component_id": null,
      "explode_vector": [0.0, -0.13, 0.0],
      "function": null,
      "material": null,
      "notes": null
    }
  ],
  "metrics": [
    {
      "id": 12,
      "asset_type_id": 3,
      "key": "pump_temperature",
      "label": "Pump temperature",
      "unit": "°C",
      "min_value": 0.0,
      "max_value": 150.0
    }
  ],
  "documents": [],
  "machine_documents": [],
  "plant_documents": [],
  "rules": []
}
```

**Errors:**
- `401`: `{"code": "unauthorized", "message": "Sign in to continue."}` [`app/security.py`]
- `404`: `{"code": "not_found", "message": "Asset not found."}` [`app/routers/assets.py`]

---

### 7.3 `GET /api/v1/assets/{id}/components` (PROPOSED)

- **Purpose:** Return both the flat list and nested parent/child tree of components for an asset, with nullable component metadata.
- **Path param:** `id` (`int`, required).

| Field | Type | Required | Notes |
|---|---|---|---|
| `asset_id` | `int` | Yes | Asset primary key |
| `model_key` | `str` | Yes | Manifest key (`nis_50_32_160`, etc.) |
| `is_demo` | `bool` | Yes | `true` for seeded demo assets |
| `geometry_is_illustrative` | `bool` | Yes | `true` for illustrative POC 3D geometry |
| `items` | `list[ComponentOut]` | Yes | Flat list of components ordered by `TypePart.id` |
| `tree` | `list[ComponentTreeNode]` | Yes | Nested hierarchy grouped by `parent_component_id` |
| `*.id` | `int` | Yes | `TypePart.id` |
| `*.component_id` | `str` | Yes | Stable 3D mesh/group identifier |
| `*.label` | `str` | Yes | Human-readable label |
| `*.parent_component_id` | `str \| null` | Yes | Parent `component_id` or `null` |
| `*.explode_vector` | `list[float]` | Yes | `[x, y, z]` 3D explode offset |
| `*.function` | `str \| null` | Yes | Nullable `TypePart.function` (PROPOSED) |
| `*.material` | `str \| null` | Yes | Nullable `TypePart.material` (PROPOSED) |
| `*.notes` | `str \| null` | Yes | Nullable `TypePart.notes` (PROPOSED) |
| `tree[].children` | `list[ComponentTreeNode]` | Yes | Recursive child nodes (`[]` if leaf) |

**JSON example (DEMO):**
```json
{
  "asset_id": 3,
  "model_key": "nis_50_32_160",
  "is_demo": true,
  "geometry_is_illustrative": true,
  "items": [
    {
      "id": 11,
      "component_id": "baseFrame",
      "label": "Mounting Base Frame",
      "parent_component_id": null,
      "explode_vector": [0.0, -0.13, 0.0],
      "function": null,
      "material": null,
      "notes": null
    },
    {
      "id": 12,
      "component_id": "adapterBracket",
      "label": "Lantern Adapter Bracket",
      "parent_component_id": null,
      "explode_vector": [0.02, 0.05, 0.0],
      "function": null,
      "material": null,
      "notes": null
    },
    {
      "id": 13,
      "component_id": "pumpVolute",
      "label": "Pump Volute Casing",
      "parent_component_id": null,
      "explode_vector": [0.18, 0.03, 0.0],
      "function": null,
      "material": null,
      "notes": null
    },
    {
      "id": 14,
      "component_id": "electricMotor",
      "label": "Electric Motor",
      "parent_component_id": null,
      "explode_vector": [-0.18, 0.03, 0.0],
      "function": null,
      "material": null,
      "notes": null
    }
  ],
  "tree": [
    {
      "id": 11,
      "component_id": "baseFrame",
      "label": "Mounting Base Frame",
      "parent_component_id": null,
      "explode_vector": [0.0, -0.13, 0.0],
      "function": null,
      "material": null,
      "notes": null,
      "children": []
    },
    {
      "id": 12,
      "component_id": "adapterBracket",
      "label": "Lantern Adapter Bracket",
      "parent_component_id": null,
      "explode_vector": [0.02, 0.05, 0.0],
      "function": null,
      "material": null,
      "notes": null,
      "children": []
    },
    {
      "id": 13,
      "component_id": "pumpVolute",
      "label": "Pump Volute Casing",
      "parent_component_id": null,
      "explode_vector": [0.18, 0.03, 0.0],
      "function": null,
      "material": null,
      "notes": null,
      "children": []
    },
    {
      "id": 14,
      "component_id": "electricMotor",
      "label": "Electric Motor",
      "parent_component_id": null,
      "explode_vector": [-0.18, 0.03, 0.0],
      "function": null,
      "material": null,
      "notes": null,
      "children": []
    }
  ]
}
```

**Errors:**
- `401`: `{"code": "unauthorized", "message": "Sign in to continue."}` [`app/security.py`]
- `404`: `{"code": "not_found", "message": "Asset not found."}` [`app/routers/assets.py`]

---

### 7.4 `GET /api/v1/assets/{id}/components/{component_id}` (PROPOSED)

- **Purpose:** Return single component details, metadata, and linked rules/documents for Asset Explorer selection and Copilot/trace context.
- **Path params:** `id` (`int`, required), `component_id` (`str`, required).

| Field | Type | Required | Notes |
|---|---|---|---|
| `asset_id` | `int` | Yes | Asset primary key |
| `asset_name` | `str` | Yes | Asset display name |
| `asset_tag` | `str` | Yes | Asset tag |
| `model_key` | `str` | Yes | Manifest key |
| `is_demo` | `bool` | Yes | `true` for seeded demo assets |
| `geometry_is_illustrative` | `bool` | Yes | `true` for illustrative POC 3D geometry |
| `id` | `int` | Yes | `TypePart.id` |
| `component_id` | `str` | Yes | Stable 3D mesh/group identifier |
| `label` | `str` | Yes | Display label |
| `parent_component_id` | `str \| null` | Yes | Parent `component_id` or `null` |
| `explode_vector` | `list[float]` | Yes | `[x, y, z]` 3D explode offset |
| `function` | `str \| null` | Yes | Nullable `TypePart.function` (PROPOSED) |
| `material` | `str \| null` | Yes | Nullable `TypePart.material` (PROPOSED) |
| `notes` | `str \| null` | Yes | Nullable `TypePart.notes` (PROPOSED) |
| `rules` | `list[RuleOut]` | Yes | Rules on this asset linked to this `type_part_id` |
| `documents` | `list[DocumentOut]` | Yes | Documents linked to this `type_part_id` |

**JSON example (DEMO):**
```json
{
  "asset_id": 3,
  "asset_name": "Transfer Pump NIS-01",
  "asset_tag": "NIS-01",
  "model_key": "nis_50_32_160",
  "is_demo": true,
  "geometry_is_illustrative": true,
  "id": 12,
  "component_id": "adapterBracket",
  "label": "Lantern Adapter Bracket",
  "parent_component_id": null,
  "explode_vector": [0.02, 0.05, 0.0],
  "function": null,
  "material": null,
  "notes": null,
  "rules": [],
  "documents": []
}
```

**Errors:**
- `401`: `{"code": "unauthorized", "message": "Sign in to continue."}` [`app/security.py`]
- `404` (unknown asset): `{"code": "not_found", "message": "Asset not found."}` [`app/routers/assets.py`]
- `404` (unknown component, PROPOSED): `{"code": "not_found", "message": "Component not found."}`

---

## 8. Required flags and metadata on seeded content

- **Required flags (PROPOSED):**
  - `is_demo: true` on all seeded demo assets (`NIS-01`, `PUMP-1`, `MACHINE2034`).
  - `geometry_is_illustrative: true` on all seeded demo assets (supports label `"Illustrative demo geometry - not engineering CAD"` [`UI_CONTRACTS.md`, `S4`]).
- **Generic demo descriptions:** Demo asset `notes` / descriptions must remain generic synthetic descriptions and carry `is_demo: true`; no vendor claims may be invented.
- **Asset metadata fields:**
  - `manufacturer` (PROPOSED): stays `null` (not in code or manifests; do not invent vendor names).
  - `model` (PROPOSED): manifest `name` (`"NIS(F)50-32-160 (0.55)"`, `"CHLF(T)12-20"`, `"Fanel Mikser"`) [`app/manifests/*.manifest.json`].
  - `rated_specs` (PROPOSED): derived **only** from facts present in code or manifest descriptions:
    - `nis_50_32_160`: `{"motor_power_kw": 0.55}` (from `"0.55 kW motor"` in `nis_50_32_160.manifest.json` `description` and `(0.55)` in `name`).
    - `chlf_12_20` and `fanel_mikser`: `null` (no numeric rated specs in manifests or code).
  - `location` (PROPOSED): `Plant.location` (`"Primary facility"` for `MAIN`, `"South Packaging Wing"` for `PLANT-B` [`app/seed.py`]); asset-level sub-location is `null` unless set.
  - `installed_on` (exists): `Asset.installed_on` (`date | None`, currently `null` in `seed_demo_data` [`app/models.py`, `app/seed.py`]).
- **Component metadata fields on `TypePart` (`type_parts`, PROPOSED nullable columns):**
  - `function`: `str | null` (defaults to `null`; populated only from explicit manifest/seed facts, never invented).
  - `material`: `str | null` (defaults to `null`).
  - `notes`: `str | null` (defaults to `null`).

---

## 9. Plant scope hook

All S3 asset and component endpoints require authentication for **all roles** (`admin`, `plant_admin`, `technician`, `approver`) and route through S2's `resolve_scoped_plant_id` dependency (and `enforce_plant_scope(current_user, asset.plant_id)` from `app/security.py`). Full plant-scope enforcement across the four roles arrives in **S2** [`S2-roles-plant-scope-contract.md`, `PR-PLAN.md` S2].

---

## 10. Seed

When `python -m app.seed --demo` runs [`app/seed.py`]:
1. **Plants (DEMO):**
   - `MAIN` ("Main plant", `"Primary facility"`)
   - `PLANT-B` ("Plant B — Bottling", `"South Packaging Wing"`)
2. **Primary demo pump (DEMO):**
   - Tag `NIS-01` ("Transfer Pump NIS-01", `nis_50_32_160`, serial `NIS-2025-055`, `is_demo: true`, `geometry_is_illustrative: true`) in `MAIN` plant, with all manifest `TypePart` components (`baseFrame`, `adapterBracket`, `pumpVolute`, `electricMotor`, plus S4 additions once added to `nis_50_32_160.manifest.json`).
3. **Secondary demo assets (DEMO):**
   - Tag `PUMP-1` ("Booster Pump 1", `chlf_12_20`, serial `CHLF-2024-101`, `is_demo: true`, `geometry_is_illustrative: true`) in `MAIN` plant.
   - Tag `MACHINE2034` ("Mixer Line 2", `fanel_mikser`, serial `FM-2024-034`, `is_demo: true`, `geometry_is_illustrative: true`) in `MAIN` plant.
4. **Idempotence:** Seeding checks `(org_id, code)` for plants, `(org_id, model_key)` for asset types, `(asset_type_id, component_id)` for parts, and `(org_id, tag)` for assets, so running seed twice creates **no duplicates** [`app/seed.py`].

---

## 11. Change rules

- **Additive fields allowed:** Adding new optional fields to asset or component responses is allowed without breaking existing consumers.
- **Breaking changes restricted:** Removing or renaming any response field or any `component_id` requires a contract version bump (`0.x` -> `0.(x+1)` or `1.0`) and advance notice to **Khushi** (K3/K6/K7) and **Pragathi** (P2/S5).

---

## 12. Consumer notes

- **For Khushi (K3, K6, K7):** Use `asset.id`, `asset.asset_type_id`, and `TypePart.component_id` (not display `label`) when scoping retrieval chunks, Copilot context, and agent trace `Asset Context` payloads. Expect `404` for unknown `asset_id` or `component_id`, and preserve `is_demo` / `geometry_is_illustrative` awareness when surfacing asset summaries.
- **For Pragathi (P2, S5):** `GET /api/v1/assets` uses standard `{items, total, page, page_size}` pagination and supports `asset_type_id` and `model_key` filters. Always display `"Illustrative demo geometry - not engineering CAD"` when `geometry_is_illustrative` is `true` and `"Demo data — not live plant telemetry"` when `is_demo` is `true` [`UI_CONTRACTS.md`, `S4`]. Use `GET /api/v1/assets/{id}/components` `tree` for the hierarchy sidebar and `items` for flat lookup.
- **For S4 3D work (Shaman):** Every selectable mesh/group in the Three.js / GLB scene must have its `.name` equal to a `component_id` in `backend/app/manifests/<model_key>.manifest.json`. Add `impeller`, `shaft`, `bearings`, `coupling`, and `seal` to `nis_50_32_160.manifest.json` and the viewer (Option A procedural overlay, resolved in `S4`) before S4 acceptance, finalize the illustrative parent-child nesting against real geometry, and keep `explode_vector` values synchronized with the manifest.

---

## 13. Done criteria for S3

- [ ] Stable asset/component contract approved and `/api/v1/assets*` endpoints implemented [`PR-PLAN.md` S3]
- [ ] Seeded demo pump (`NIS-01` / `nis_50_32_160`) and secondary demo assets (`PUMP-1`, `MACHINE2034`) available with `is_demo: true` and `geometry_is_illustrative: true` [`PR-PLAN.md` S3]
- [ ] Pytest covers `GET /api/v1/assets` list, search (`q`), filters (`plant_id`, `asset_type_id`, `model_key`, `status`), and pagination
- [ ] Pytest covers `GET /api/v1/assets/{id}` detail with `is_demo: true`, `geometry_is_illustrative: true`, `manufacturer: null`, and `rated_specs`
- [ ] Pytest covers `GET /api/v1/assets/{id}/components` returning both flat `items` (including nullable `function`, `material`, `notes`) and nested `tree`
- [ ] Pytest covers `GET /api/v1/assets/{id}/components/{component_id}` and unknown `component_id` returning `404`
- [ ] Pytest covers unauthenticated requests returning `401` on all four endpoints (and authenticated access for all roles via S2 `resolve_scoped_plant_id`)
- [ ] Pytest verifies seed idempotence (running seed twice creates no duplicates)
- [ ] Pytest asserts every seeded `TypePart.component_id` equals its manifest `parts[].component_id`

---

## 14. Honest limitations

- Both pump manifests (`nis_50_32_160`, `chlf_12_20`) currently contain only 4 coarse outer assemblies and lack `impeller`, `shaft`, `bearings`, `coupling`, and `seal` parts (`ASSET-03` gap).
- `fanel_mikser` has `model_url: null` and `source_type: "IMG2THREEJS"`, whereas `chlf_12_20` and `nis_50_32_160` reference `/models/*.glb` with `source_type: "CAD_STEP"` [`app/manifests/*.manifest.json`].
- `manufacturer`, `rated_specs`, `location`, `function`, `material`, and `notes` are not yet modeled in `_source/backend/app/models.py` and do not exist in the current manifests.
- All seeded assets, serial numbers, and geometry are **DEMO** / illustrative POC content, not real plant inventory or engineering CAD [`REQUIREMENTS.md`, `UI_CONTRACTS.md`].

---

## 15. Open questions and items I could not verify

1. **Component nesting (Owner: S4 geometry):** Confirm during S4 3D work whether `impeller` and `seal` nest under `pumpVolute`, and `shaft`, `bearings`, and `coupling` nest under `adapterBracket` in `nis_50_32_160.manifest.json`, based on the actual geometry.
2. **Other manifests detailed parts (Owner: team):** Decide after S4 (`nis_50_32_160`) whether `chlf_12_20` (and/or `fanel_mikser`) should also receive detailed internal component nodes if schedule allows.
3. **GLB binary verification (Resolved by S4):** `_source/public/models/chlf-t-12-20.glb` and `_source/public/models/nis-f-50-32-160.glb` are staged and documented in `S4-viewer-3d-contract.md` (`v0.1.1`).

---

## Appendix A: Other machine manifest component tables

Programmatically extracted from `_source/backend/app/manifests/`:

### `chlf_12_20.manifest.json` — `CHLF(T)12-20` (`CHLF-12-20`, `CAD_STEP`, `/models/chlf-t-12-20.glb`)

| `component_id` | `label` | `parent_component_id` | `explode_vector` |
|---|---|---|---|
| `mountingBase` | `Mounting Base` | `null` | `[0, -0.09, 0]` |
| `pumpCasing` | `Pump Head & Casing` | `null` | `[0.14, 0.02, 0]` |
| `portPlugs` | `Port Plugs & Fittings` | `null` | `[0.24, 0.02, 0]` |
| `electricMotor` | `Electric Motor` | `null` | `[-0.14, 0.02, 0]` |

### `fanel_mikser.manifest.json` — `Fanel Mikser` (`FM-01`, `IMG2THREEJS`, `model_url: null`)

| `component_id` | `label` | `parent_component_id` | `explode_vector` |
|---|---|---|---|
| `tubularFrame` | `Tubular Frame` | `null` | `[0, -0.35, 0]` |
| `hopperAndTray` | `Hopper & Drip Tray` | `null` | `[0, 0.45, 0]` |
| `leftPumpUnit` | `Left Pump Unit` | `null` | `[-0.45, 0, 0]` |
| `rightPumpUnit` | `Right Pump Unit` | `null` | `[0.45, 0, 0]` |
| `sanitaryPiping` | `Sanitary Piping` | `null` | `[0, 0.12, 0.35]` |
| `controlSwitchBox` | `Control Switch Box` | `null` | `[0.3, 0.25, 0.35]` |

---

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Khushi | Asset/component IDs, `asset_type_id` + `model_key` filters, and `is_demo` / `404` semantics meet K3/K6/K7 needs | | |
| Pragathi | Pagination, `is_demo` / `geometry_is_illustrative` flags, tree + flat component payloads, and `null` metadata rules meet P2/S5 needs | | |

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
- `_source/backend/app/models.py`
- `_source/backend/app/schemas.py`
- `_source/backend/app/security.py`
- `_source/backend/app/seed.py`
- `_source/backend/app/manifests_loader.py`
- `_source/backend/app/routers/assets.py`
- `_source/backend/app/routers/asset_types.py`
- `_source/backend/app/routers/plants.py`
- `_source/backend/app/routers/workspaces.py`
- `_source/backend/app/manifests/chlf_12_20.manifest.json`
- `_source/backend/app/manifests/fanel_mikser.manifest.json`
- `_source/backend/app/manifests/nis_50_32_160.manifest.json`
- `_source/src/models/manifests/chlf_12_20.manifest.json`
- `_source/src/models/manifests/fanel_mikser.manifest.json`
- `_source/src/models/manifests/nis_50_32_160.manifest.json`
- `_source/backend/tests/test_assets_and_rules.py`
- `_source/backend/tests/test_phase_a_rbac_and_schema.py`
- `_source/backend/tests/test_phase_b_admin.py`
