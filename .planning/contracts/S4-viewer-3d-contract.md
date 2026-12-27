# S4 3D Viewer & Pump Model Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Khushi, Pragathi | **Date:** 2026-12-16 | **Version:** 0.1.1

---

## Changelog (v0.1 -> v0.1.1)

- Bumped version to `0.1.1` and date to `2026-12-16`.
- Inspected newly staged `_source/public/models/chlf-t-12-20.glb` (1,977,480 bytes) and `_source/public/models/nis-f-50-32-160.glb` (2,356,648 bytes); added real GLB node/mesh table and confirmed neither GLB contains internal pump parts.
- Added Option A (**recommended, `PROPOSED`** procedural internal parts) vs Option B (re-export GLB from unavailable CAD source), including draw-call (`maxDrawCalls: 95`) and `component_id` impact.
- Standardized the viewer honesty label to `"Illustrative demo geometry - not engineering CAD"` (S4 adds it to `MachineViewer`).
- Noted frontend scaffold configs exist in `_source/` only (see `S8`); removed the resolved GLB-absence open question and limitation.

---

## 1. Purpose and consumers

S4 defines the `MachineViewer` React Three Fiber component API, naming/manifest sync rules, draw-call budget, and `nis_50_32_160` pump model work [`PR-PLAN.md` S4; `REQUIREMENTS.md` ASSET-03]. Consumers: **Shaman** (S5), **Pragathi** (P1/P4 layouts), **Khushi** (K6 Copilot context).

## 2. Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| Ownership | Only Shaman modifies `src/models/` and `MachineViewer` [`PR-PLAN.md` Shared-file ownership] | Pragathi, Khushi |
| Manifest source of truth | `backend/app/manifests/*.manifest.json` is the single source of truth; viewer receives `parts` from S3 API [`S3`] | Pragathi, Khushi |
| Missing pump internals | **Option A (recommended, `PROPOSED`):** add `impeller`, `shaft`, `bearings`, `coupling`, `seal` as procedural Three.js parts inside `nis_50_32_160` (revealed on `explode` / `isolate`, labelled `ILLUSTRATIVE`) rather than Option B (GLB re-export; CAD source unavailable) | Khushi, Pragathi |
| Illustrative nesting | `impeller` & `seal` under `pumpVolute`; `shaft`, `bearings`, & `coupling` under `adapterBracket` (**ILLUSTRATIVE**, finalized in S4) | Pragathi |
| Honesty label | Render `"Illustrative demo geometry - not engineering CAD"` inside `MachineViewer` (not present yet; S4 adds it, `PROPOSED`) | Pragathi |

## 3. Viewer component API (`_source/src/components/MachineViewer.tsx`)

- **Props (`MachineViewerProps` [`MachineViewer.tsx:13-32`]):**
  - `modelKey: string`, `parts?: DbPartSpec[]`, `modelUrl?: string | null`
  - `explode?: number` (`0..1`), `hidden?: Record<string, boolean>`, `isolated?: string | null`, `selected?: string | null`
  - `highlights?: Record<string, HighlightTone>`, `faultParts?: string[]`, `visualMode?: "config" | "fault"`
  - `onVisualModeChange?: (mode: "config" | "fault") => void`, `onSelect?: (componentId: string | null) => void`, `onExplodeChange?: (value: number) => void`, `onResetView?: () => void`
  - `showControls?: boolean`, `interactive?: boolean`, `height?: number | string`, `partLabels?: Record<string, string>`
- **Supporting types:** `DbPartSpec` (`{ component_id, label, explode_vector }` [`StepMachineAssembly.tsx:28-32`]); `HighlightTone` (`"selected" | "hover" | "emergency" | "workorder" | "inspection" | "fault"` [`materials.ts:140`]).
- **Selection & highlights:** Clicking a group invokes `onSelect(selected === id ? null : id)` (`null` on canvas miss) [`MachineViewer.tsx:216`, `StepMachineAssembly.tsx:184`]. Precedence [`MachineViewer.tsx:131-143`]: `selected` > `faultParts` (pulsing `"fault"` in `"fault"` mode) > `highlights[id]` > `"hover"` > PBR material. Non-WebGL browsers show fallback text [`MachineViewer.tsx:171-183`].

## 4. Naming, model loading, GLB inspection, and honesty label

- **Naming rule:** Every `<group>` and `<mesh>` `.name` equals its `component_id` [`StepMachineAssembly.tsx:215,224`, `MachineAssembly.tsx:186`].
- **Model loading:** `fanel_mikser` (`kind: "procedural"`, no `.glb`) renders `<MachineAssembly>`; `chlf_12_20` and `nis_50_32_160` (`kind: "glb"`) render `<StepMachineAssembly>` via `useGLTF(modelUrl || machine.modelUrl!)` [`machines.ts:34,62,89`, `StepMachineAssembly.tsx:86`]. Component list comes from S3 API `parts` (fallback: `MACHINES[id].subAssemblies`). Frontend configs (`tsconfig.json`, `vite.config.ts`, etc.) currently exist in `_source/` only (see `S8`).
- **Verified GLB inspection (`_source/public/models/*.glb`, glTF v2):**

| Model & file | Size (bytes) | Nodes / Meshes | Real GLB node names -> mesh count | Internal pump parts present? |
|---|---|---|---|---|
| `chlf_12_20` (`chlf-t-12-20.glb`) | 1,977,480 | 8 nodes / 4 meshes | `mountingBase` (1), `pumpCasing` (1), `portPlugs` (1), `electricMotor` (1) | None |
| `nis_50_32_160` (`nis-f-50-32-160.glb`) | 2,356,648 | 10 nodes / 6 meshes | `baseFrame` (1), `adapterBracket` (1), `pumpVolute` (2), `electricMotor` (2) | None |

- **Honesty label (`PROPOSED`):** `MachineViewer.tsx` does not render `"Illustrative demo geometry - not engineering CAD"` yet; S4 adds it inside the viewer frame.

## 5. Performance & draw-call budget

- **Measurement hook:** `StepMachineAssembly` and `MachineAssembly` report `gl.info.render.calls` via `onDrawCallCount?: (calls: number) => void` [`StepMachineAssembly.tsx:175-178`, `MachineAssembly.tsx:144-147`].
- **Mesh counts vs budget:** `chlf_12_20` has 4 GLB meshes; `nis_50_32_160` has 6 GLB meshes; procedural `fanel_mikser` defines 19 `<mesh>` + 1 `<instancedMesh>` elements. Adding Option A procedural internals (~5–10 meshes) keeps `nis_50_32_160` well below the `maxDrawCalls: 95` budget [`_source/quality-contract.json:125`]. Exact runtime `gl.info.render.calls` (including shadows/environment) is `UNKNOWN` until measured in WebGL.

## 6. Pump model work (`nis_50_32_160` only)

- **Options:** **Option A (recommended, `PROPOSED`):** add `impeller`, `shaft`, `bearings`, `coupling`, `seal` as procedural Three.js parts positioned inside `pumpVolute` and `adapterBracket`, revealed by `explode` and `isolate`, labelled `ILLUSTRATIVE`, with camelCase `component_id`s synced to `backend/app/manifests/nis_50_32_160.manifest.json`. **Option B:** re-export `nis-f-50-32-160.glb` (requires CAD source, not staged). Final `component_id` strings are `UNKNOWN` until built in S4; do not invent them.
- **ILLUSTRATIVE nesting (finalized in S4):** `impeller`, `seal` under `pumpVolute`; `shaft`, `bearings`, `coupling` under `adapterBracket`.
- **Part addition checklist:** (1) add named group/mesh in procedural overlay / GLB matching `component_id`, (2) add `{component_id, label, parent_component_id, explode_vector}` to `backend/app/manifests/nis_50_32_160.manifest.json`, (3) run `python -m app.seed --demo` and verify `TypePart`, (4) run node-vs-manifest parity test/script.

## 7. Embedding guide

- **Pragathi (P1/P4):** Embed `<MachineViewer modelKey={...} parts={...} modelUrl={...} height={460} />` in asset/maintenance views; never fork `src/models/` or `MachineViewer`.
- **Khushi (K6):** Read `selected` (`component_id`) via `onSelect` to scope Copilot context; pass `selected` or `highlights` back in to highlight referenced parts.

## 8. Done criteria for S4

- [ ] Mesh/group names equal `component_id`s; selection, explode, isolate/hide, and highlighting work on `nis_50_32_160` [`PR-PLAN.md` S4]
- [ ] `nis_50_32_160` includes Option A procedural impeller, shaft, bearings, coupling, and seal [`REQUIREMENTS.md` ASSET-03]
- [ ] `"Illustrative demo geometry - not engineering CAD"` renders in `MachineViewer`
- [ ] Test or script compares GLB + procedural node names against `backend/app/manifests/*.manifest.json` `component_id`s
- [ ] Draw calls remain `<= 95` [`_source/quality-contract.json:125`]

## 9. Honest limitations & open questions

- **Limitations:** CAD STEP sources are not staged in `_source/`, and runtime `gl.info.render.calls` is unverified in this documentation-only pass.
- **UNKNOWN — Final pump node IDs & nesting (Owner: Shaman S4):** Finalize `component_id` names and parent nesting for Option A procedural impeller, shaft, bearings, coupling, and seal against `nis-f-50-32-160.glb`.

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Khushi | Option A procedural parts plan, `selected` / `onSelect` / `highlights` contract for K6 Copilot | | |
| Pragathi | `MachineViewerProps`, embedding guidance, and `"Illustrative demo geometry - not engineering CAD"` placement | | |

## Evidence log

- `.planning/PR-PLAN.md`, `REQUIREMENTS.md`, `contracts/UI_CONTRACTS.md`, `contracts/S3-asset-component-contract.md`
- `_source/quality-contract.json`, `_source/public/models/chlf-t-12-20.glb`, `_source/public/models/nis-f-50-32-160.glb`
- `_source/src/components/MachineViewer.tsx`, `src/models/machines.ts`, `src/models/StepMachineAssembly.tsx`, `src/models/MachineAssembly.tsx`, `src/models/materials.ts`, `src/models/dimensions.ts`
