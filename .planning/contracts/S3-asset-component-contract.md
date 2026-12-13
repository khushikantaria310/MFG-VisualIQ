# S3 Asset & Component Contract

**Status:** DRAFT | **Owner:** Shaman | **Reviewers:** Pragathi, Khushi | **Date:** 2026-12-13 | **Version:** 0.1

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

| `component_id` | `label` | `parent_component_id` | `explode_vector` |
|---|---|---|---|
| `baseFrame` | `Mounting Base Frame` | `null` | `[0, -0.13, 0]` |
| `adapterBracket` | `Lantern Adapter Bracket` | `null` | `[0.02, 0.05, 0]` |
| `pumpVolute` | `Pump Volute Casing` | `null` | `[0.18, 0.03, 0]` |
| `electricMotor` | `Electric Motor` | `null` | `[-0.18, 0.03, 0]` |

*(See Appendix A for `chlf_12_20.manifest.json` and `fanel_mikser.manifest.json` component tables.)*

---

## 5. Gap list

`ROADMAP.md` Phase 1 deliverable requires the user to *"open the demo pump, rotate/zoom, select impeller/bearing, and see metadata"*, and `REQUIREMENTS.md` (`ASSET-03`) states: *"Centrifugal pump includes casing, impeller, shaft, bearings, coupling, motor, and seal with mesh/group names equal to component IDs."*

**Findings in current manifests:**
- `nis_50_32_160.manifest.json` contains **neither** `impeller` **nor** `bearing` (only `baseFrame`, `adapterBracket`, `pumpVolute`, `electricMotor`).
- `chlf_12_20.manifest.json` also contains **neither** `impeller` **nor** `bearing` (only `mountingBase`, `pumpCasing`, `portPlugs`, `electricMotor`).

**Missing components for `ASSET-03` / Phase 1 (owned by S4 3D work; IDs NOT invented here):**
- Impeller mesh/group node and manifest entry (missing)
- Shaft mesh/group node and manifest entry (missing)
- Bearings mesh/group node(s) and manifest entry (missing)
- Coupling mesh/group node and manifest entry (missing; `adapterBracket` is the lantern adapter bracket, not a coupling)
- Mechanical seal mesh/group node and manifest entry (missing)

Adding the 3D mesh/group nodes and updating the pump manifest is **for the 3D owner (S4, Shaman)**. Once S4 creates/names the nodes in the 3D model, those exact `component_id` strings will be added to `backend/app/manifests/` and seeded into `type_parts`.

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
  - `GET /api/v1/assets` and `GET /api/v1/assets/{id}` currently enforce `require_admin` instead of all authenticated roles with plant scope (`PROPOSED`).
  - `GET /api/v1/assets` currently uses `asset_type_id` (`int`), whereas the S3 contract uses `asset_type` (`PROPOSED`).
  - `GET /api/v1/assets/{id}/components` and `GET /api/v1/assets/{id}/components/{component_id}` do **not exist** yet (`PROPOSED`).
  - `is_demo`, `geometry_is_illustrative`, `manufacturer`, `model`, `rated_specs`, `location`, and component `function`, `material`, `notes` do **not exist** yet (`PROPOSED`).

---

## 7. Endpoints

All endpoints below are under `/api/v1`, require authentication, and are **PROPOSED** (new routes or schema/auth updates to existing routes).

### 7.1 `GET /api/v1/assets` (PROPOSED updates to existing route)

- **Purpose:** List and search assets visible to the authenticated user (scoped by `org_id` and plant scope hook).
- **Query params:**
  - `q` (`string`, optional): case-insensitive substring match on `name`, `tag`, `serial_no` [`app/routers/assets.py`]
  - `plant_id` (`int`, optional): filter by plant ID [`app/routers/assets.py`]
  - `asset_type` (`string`, optional, PROPOSED): filter by `AssetType.code` or `AssetType.model_key` (existing code uses `asset_type_id: int`)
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
| `items[].manufacturer` | `str \| null` | Yes (PROPOSED) | Equipment manufacturer |
| `items[].model` | `str \| null` | Yes (PROPOSED) | Equipment model designation |
| `items[].location` | `str \| null` | Yes (PROPOSED) | Sub-location within plant |
| `items[].notes` | `str \| null` | Yes | Free-text asset notes [`app/schemas.py`] |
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
| `rated_specs` | `dict \| null` | Yes (PROPOSED) | Key-value rated specifications (e.g., power, RPM) |
| `parts` | `list[TypePartOut]` | Yes | Flat component list [`app/schemas.py`] |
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
  "rated_specs": null,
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
      "explode_vector": [0.0, -0.13, 0.0]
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

- **Purpose:** Return both the flat list and nested parent/child tree of components for an asset, with component metadata.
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
| `*.function` | `str \| null` | Yes | Component function metadata |
| `*.material` | `str \| null` | Yes | Component material metadata |
| `*.notes` | `str \| null` | Yes | Component notes metadata |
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

- **Purpose:** Return single component details, metadata, and linked rules/documents count for Asset Explorer selection and Copilot/trace context.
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
| `function` | `str \| null` | Yes | Component function metadata |
| `material` | `str \| null` | Yes | Component material metadata |
| `notes` | `str \| null` | Yes | Component notes metadata |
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
  - `geometry_is_illustrative: true` on all seeded demo assets (supports `UI_CONTRACTS.md` label `"Illustrative demo geometry — not engineering CAD"`).
- **Asset metadata fields:**
  - `manufacturer` (PROPOSED): `UNKNOWN` (not present in `_source/backend/app/models.py`, `seed.py`, or manifests).
  - `model` (PROPOSED): manifest `name` (`"NIS(F)50-32-160 (0.55)"`, `"CHLF(T)12-20"`, `"Fanel Mikser"`) [`app/manifests/*.manifest.json`].
  - `rated_specs` (PROPOSED): `UNKNOWN` (only `"0.55 kW motor"` appears in `nis_50_32_160.manifest.json` description, and `default_metrics` lists sensor ranges; full rated specs such as head/RPM/voltage are not in code).
  - `location` (PROPOSED): `Plant.location` exists (`"Primary facility"` for `MAIN`, `"South Packaging Wing"` for `PLANT-B` [`app/seed.py`]); asset-level sub-location is `UNKNOWN` (not in `Asset` model).
  - `installed_on` (exists): `Asset.installed_on` (`date | None`, currently `None` in `seed_demo_data` [`app/models.py`, `app/seed.py`]).
- **Component metadata fields (PROPOSED):**
  - `function`: `UNKNOWN` (not in `TypePart` or manifests).
  - `material`: `UNKNOWN` (not in `TypePart` or manifests; only `"stainless-steel"` appears at machine level in `chlf_12_20` and `fanel_mikser` descriptions).
  - `notes`: `UNKNOWN` (not in `TypePart` or manifests; only `Asset.notes` exists).

---

## 9. Plant scope hook

In S3, asset and component endpoints call a **single dependency / helper hook** (wrapping `enforce_plant_scope(current_user, asset.plant_id)` from `app/security.py`, PROPOSED: `require_plant_scoped_asset` / `get_effective_plant_id`) so org isolation applies now and full 4-role (`Admin`, `Plant Admin`, `Technician`, `Approver`) plant-scope enforcement activates seamlessly in **S2** [`PR-PLAN.md` S2].

---

## 10. Seed

When `python -m app.seed --demo` runs [`app/seed.py`]:
1. **Plants (DEMO):**
   - `MAIN` ("Main plant", `"Primary facility"`)
   - `PLANT-B` ("Plant B — Bottling", `"South Packaging Wing"`)
2. **Primary demo pump (DEMO):**
   - Tag `NIS-01` ("Transfer Pump NIS-01", `nis_50_32_160`, serial `NIS-2025-055`) in `MAIN` plant, with all manifest `TypePart` components (`baseFrame`, `adapterBracket`, `pumpVolute`, `electricMotor`, plus S4 additions once added to manifest).
3. **Secondary demo assets (DEMO):**
   - Tag `PUMP-1` ("Booster Pump 1", `chlf_12_20`, serial `CHLF-2024-101`) in `MAIN` plant.
   - Tag `MACHINE2034` ("Mixer Line 2", `fanel_mikser`, serial `FM-2024-034`) in `MAIN` plant.
4. **Idempotence:** Seeding checks `(org_id, code)` for plants, `(org_id, model_key)` for asset types, `(asset_type_id, component_id)` for parts, and `(org_id, tag)` for assets, so running seed twice creates **no duplicates** [`app/seed.py`].

---

## 11. Change rules

- **Additive fields allowed:** Adding new optional fields to asset or component responses is allowed without breaking existing consumers.
- **Breaking changes restricted:** Removing or renaming any response field or any `component_id` requires a contract version bump (`0.x` -> `0.(x+1)` or `1.0`) and advance notice to **Khushi** (K3/K6/K7) and **Pragathi** (P2/S5).

---

## 12. Consumer notes

- **For Khushi (K3, K6, K7):** Use `asset.id`, `asset.asset_type_id`, and `TypePart.component_id` (not display `label`) when scoping retrieval chunks, Copilot context, and agent trace `Asset Context` payloads. Expect `404` for unknown `asset_id` or `component_id`, and preserve `is_demo` / `geometry_is_illustrative` awareness when surfacing asset summaries.
- **For Pragathi (P2, S5):** `GET /api/v1/assets` uses standard `{items, total, page, page_size}` pagination. Always display `"Illustrative demo geometry — not engineering CAD"` when `geometry_is_illustrative` is `true` and `"Demo data — not live plant telemetry"` when `is_demo` is `true` [`UI_CONTRACTS.md`]. Use `GET /api/v1/assets/{id}/components` `tree` for the hierarchy sidebar and `items` for flat lookup.
- **For S4 3D work (Shaman):** Every selectable mesh/group in the Three.js / GLB scene must have its `.name` equal to a `component_id` in `backend/app/manifests/<model_key>.manifest.json`. Resolve the missing `impeller`, `shaft`, `bearings`, `coupling`, and `seal` nodes on the demo pump before S4 acceptance, and keep `explode_vector` values synchronized with the manifest.

---

## 13. Done criteria for S3

- [ ] Stable asset/component contract approved and `/api/v1/assets*` endpoints implemented [`PR-PLAN.md` S3]
- [ ] Seeded demo pump (`NIS-01` / `nis_50_32_160`) and secondary demo assets (`PUMP-1`, `MACHINE2034`) available [`PR-PLAN.md` S3]
- [ ] Pytest covers `GET /api/v1/assets` list, search (`q`), filters (`plant_id`, `asset_type`, `status`), and pagination
- [ ] Pytest covers `GET /api/v1/assets/{id}` detail with `is_demo: true` and `geometry_is_illustrative: true`
- [ ] Pytest covers `GET /api/v1/assets/{id}/components` returning both flat `items` and nested `tree`
- [ ] Pytest covers `GET /api/v1/assets/{id}/components/{component_id}` and unknown `component_id` returning `404`
- [ ] Pytest covers unauthenticated requests returning `401` on all four endpoints
- [ ] Pytest verifies seed idempotence (running seed twice creates no duplicates)
- [ ] Pytest asserts every seeded `TypePart.component_id` equals its manifest `parts[].component_id`

---

## 14. Honest limitations

- Both pump manifests (`nis_50_32_160`, `chlf_12_20`) currently contain only 4 coarse outer assemblies and lack `impeller`, `shaft`, `bearings`, `coupling`, and `seal` parts (`ASSET-03` gap).
- `fanel_mikser` has `model_url: null` and `source_type: "IMG2THREEJS"`, whereas `chlf_12_20` and `nis_50_32_160` reference `/models/*.glb` with `source_type: "CAD_STEP"` [`app/manifests/*.manifest.json`].
- Metadata fields (`manufacturer`, `rated_specs`, `function`, `material`, component `notes`) are not yet modeled in `_source/backend/app/models.py` and do not exist in the current manifests.
- All seeded assets, serial numbers, and geometry are **DEMO** / illustrative POC content, not real plant inventory or engineering CAD [`REQUIREMENTS.md`, `UI_CONTRACTS.md`].

---

## 15. Open questions and items I could not verify

1. **UNKNOWN (Metadata values for seeded assets/components):** What exact `manufacturer`, `rated_specs`, asset `location`, and per-component `function`, `material`, and `notes` values should be seeded for `NIS-01`, `PUMP-1`, and `MACHINE2034`?
2. **UNKNOWN (Primary pump for S4 `impeller`/`bearing` work):** Should S4 add `impeller`, `shaft`, `bearings`, `coupling`, and `seal` to `nis_50_32_160.manifest.json`, `chlf_12_20.manifest.json`, or both?
3. **UNKNOWN (`asset_type` query parameter type):** Should `GET /api/v1/assets?asset_type=` match `AssetType.model_key`, `AssetType.code`, or `AssetType.id` (existing `_source` uses `asset_type_id: int`)?
4. **UNKNOWN (Component tree nesting):** Once S4 adds `impeller`/`shaft`/`bearings`/`coupling`/`seal`, will they have `parent_component_id` pointing to `pumpVolute` / `adapterBracket`, or stay flat with `parent_component_id: null`?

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
