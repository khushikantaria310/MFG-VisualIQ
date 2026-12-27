# S5 Asset Explorer Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Pragathi, Khushi | **Date:** 2026-12-16 | **Version:** 0.1.1

---

## Changelog (v0.1 -> v0.1.1)

- Bumped version to `0.1.1` and date to `2026-12-16`.
- Recommended Copilot slot (K6) as a **collapsible right-hand panel** on `/assets/:id` so the 3D viewer stays visible (`PROPOSED` for Khushi and Pragathi).
- Aligned geometry label text to `"Illustrative demo geometry - not engineering CAD"` (matching `S4` and `S7`).

---

## 1. Purpose and consumers

S5 specifies the Asset Explorer list and detail experience integrating S3 asset/component APIs and S4 3D viewer [`PR-PLAN.md` S5; `REQUIREMENTS.md` ASSET-02]. Consumers: **Pragathi** (P1 shell/routing), **Khushi** (K6 Copilot context).

## 2. Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| Frontend routes | `/assets` (list) and `/assets/:id` (detail), matching `_source/src/App.tsx:68,70` (`PROPOSED`) | Pragathi |
| Shell integration | Pragathi provides `AppShell` nav entry (`Asset Explorer`), tokens, and error/loading primitives; Shaman owns feature pages & API client [`PR-PLAN.md` S5] | Pragathi |
| Copilot slot (`PROPOSED`) | Recommend a **collapsible right-hand panel** on `/assets/:id` so `MachineViewer` stays visible, receiving `{assetId, assetName, modelKey, componentId, typePartId, partLabel}` | Khushi, Pragathi |
| Honesty labels | Render `"Illustrative demo geometry - not engineering CAD"` when `geometry_is_illustrative` is `true` and `"Demo data — not live plant telemetry"` when `is_demo` is `true` [`UI_CONTRACTS.md`, `S4`] | Pragathi |

## 3. Shell integration & page behaviour

- **Navigation & slots [`UI_CONTRACTS.md`]:** Nav entry `"Asset Explorer"` -> `/assets`. Pragathi provides shell layout/CSS tokens (`P1`); Shaman provides `AssetsPage` and `AssetDetailPage` (`S5`).
- **List (`/assets`) [`AssetsPage.tsx`]:** Search input (`q`) + filters using S3 query params (`plant_id`, `asset_type_id`, `model_key`, `status`) + paginated table (`page`, `page_size`) linking to `/assets/:id`.
- **Detail (`/assets/:id`) [`AssetDetailPage.tsx`]:**
  - Tabs: `Overview`, `Rules`, `Documents`, `Details` [`AssetDetailPage.tsx:256-269`].
  - `Overview`: synchronized split between `MachineViewer` (S4) and component list/tree (`items`/`tree` from S3), plus selected component metadata (`function`, `material`, `notes`, `component_id` chip) and asset metadata (`manufacturer`, `model`, `rated_specs`, `location`, `installed_on`), with an optional collapsible right-hand K6 Copilot panel (`PROPOSED`).
  - Clicking a component in the list/tree sets `selectedComponentId` and highlights the mesh in `MachineViewer`; clicking a mesh fires `onSelect(componentId)` and highlights the row.
  - Banners: display `"Illustrative demo geometry - not engineering CAD"` and `"Demo data — not live plant telemetry"`.

## 4. Data & viewer integration

- **S3 APIs consumed:** `GET /api/v1/assets`, `GET /api/v1/assets/{id}`, `GET /api/v1/assets/{id}/components`, `GET /api/v1/assets/{id}/components/{component_id}` [see `S3-asset-component-contract.md`].
- **S4 `MachineViewer` props used:** `modelKey`, `parts`, `modelUrl`, `explode`, `hidden`, `isolated`, `selected`, `highlights`, `faultParts`, `onSelect`, `onExplodeChange`, `onResetView`, `partLabels` [see `S4-viewer-3d-contract.md`].

## 5. States & accessibility

- **States [`UI_CONTRACTS.md`]:** Loading (skeleton), Empty (no assets or no filter match), Error (API retry button), No-permission (`401`/`403 forbidden_plant` notice per S2), Offline backend (network failure retry [`client.ts:99-105`]).
- **Accessibility:** Component rows use `role="button"`, `tabIndex={0}`, and `Enter`/`Space` selection [`AssetDetailPage.tsx:326-336`]; active selection updates `aria-live="polite"` status [`MachineViewer.tsx:317`]; focus stays predictable when clearing or switching tabs.

## 6. Boundaries & extension points

- Pragathi owns global shell/styles (`P1`). Khushi owns the Copilot UI (`K6`).
- S5 exposes a collapsible right-hand `CopilotContextSlot` (`{assetId, assetName, modelKey, componentId, typePartId, partLabel}`) without implementing AI/RAG logic [`AssetDetailPage.tsx:469-475`].

## 7. Done criteria for S5

- [ ] Search, filters (`plant_id`, `asset_type_id`, `model_key`, `status`), tabs, component list/tree, synchronized 3D selection, and metadata work with seeded data [`PR-PLAN.md` S5]
- [ ] `"Illustrative demo geometry - not engineering CAD"` and `"Demo data — not live plant telemetry"` labels render visibly
- [ ] Loading, empty, error, offline, and `403` permission states handled [`UI_CONTRACTS.md`]
- [ ] Keyboard component selection works and `typecheck`/`lint`/`build` pass

## 8. Honest limitations & open questions

- **Limitations:** Seeded `manufacturer`, `function`, `material`, and component `notes` are `null` in S3 until populated.
- **Open question — Confirm collapsible right-hand Copilot panel (Owner: Khushi, Pragathi):** Confirm the `PROPOSED` collapsible right-hand panel layout on `/assets/:id` so `MachineViewer` remains visible alongside K6.

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Pragathi | Route paths (`/assets`, `/assets/:id`), collapsible right-hand Copilot slot, honesty labels, and required UI states | | |
| Khushi | Collapsible right-hand K6 Copilot slot and `{assetId, componentId, ...}` context shape | | |

## Evidence log

- `.planning/PR-PLAN.md`, `REQUIREMENTS.md`, `contracts/UI_CONTRACTS.md`, `contracts/S3-asset-component-contract.md`, `contracts/S4-viewer-3d-contract.md`
- `_source/src/App.tsx`, `pages/AssetsPage.tsx`, `pages/AssetDetailPage.tsx`, `components/MachineViewer.tsx`, `api/client.ts`
