# MFG VisualIQ — Contracts Index

**Status:** PROPOSED FOR REVIEW | **Date:** 2026-12-16 | **Branch:** `feat/shaman`

## 1. Contract inventory

| File | Task | Ver | Status | Owner | Reviewers | Batch | Sign-off |
|---|---|---|---|---|---|---|---|
| `S1-foundation-contract.md` | S1 | 0.2.2 | PROPOSED FOR REVIEW | Shaman | Pragathi, Khushi | A | |
| `S2-roles-plant-scope-contract.md` | S2 | 0.1.1 | PROPOSED FOR REVIEW | Shaman | Khushi, Pragathi | A | |
| `S3-asset-component-contract.md` | S3 | 0.2.1 | PROPOSED FOR REVIEW | Shaman | Pragathi, Khushi | A | |
| `S7-dashboard-contract.md` | S7 | 0.1.1 | PROPOSED FOR REVIEW | Shaman | Pragathi | A | |
| `S8-verification-contract.md` | S8 | 0.1.1 | PROPOSED FOR REVIEW | Shaman | Pragathi, Khushi | A | |
| `S4-viewer-3d-contract.md` | S4 | 0.1.1 | PROPOSED FOR REVIEW | Shaman | Khushi, Pragathi | B | |
| `S5-asset-explorer-contract.md` | S5 | 0.1.1 | PROPOSED FOR REVIEW | Shaman | Pragathi, Khushi | B | |
| `S6-telemetry-work-orders-contract.md` | S6 | 0.1.1 | PROPOSED FOR REVIEW | Shaman | Pragathi, Khushi | B | |
| `K1-knowledge-ingestion-contract.md` | K1 | 0.1.0 | PROPOSED FOR REVIEW | Khushi | Shaman, Pragathi | C | |

*Foundational baselines (unchanged): `API_CONTRACTS.md`, `UI_CONTRACTS.md`.*

## 2. Who depends on what (`P1`–`P8`, `K1`–`K8`)

| Task | Contracts relied on | Task | Contracts relied on |
|---|---|---|---|
| **K1** (Knowledge schema) | `S1`, `S2`, `S3` | **P1** (VisualIQ shell) | `S1`, `S2`, `S8` |
| **K2** (Doc ingestion) | `S1` (`on_document_uploaded`), `S2`, `S3` | **P2** (Overview) | `S3`, `S7` (`/dashboard`) |
| **K3** (Retrieval) | `S2` (`resolve_scoped_plant_id`), `S3` | **P3** (Asset Studio) | `S1`, `S2`, `S8` |
| **K4** (Knowledge UI) | `S1`, `S2`, `S3` | **P4** (Maintenance UI) | `S1`, `S2`, `S6` (`/work-orders`) |
| **K5** (Copilot backend) | `S1` (`/ai/status`, hooks), `S2`, `S3` | **P5** (Trace UI) | `S1`, `S6`, `S7` |
| **K6** (Copilot UI) | `S3`, `S4` (`MachineViewer`), `S5` (panel) | **P6** (Integrations/Settings) | `S1` (`/ai/status`), `S2`, `S8` |
| **K7** (Agent trace) | `S1` (hooks), `S2`, `S3`, `S6`, `S7` (`recent_runs`) | **P7** (Cross-module UX) | `S1`–`S7` |
| **K8** (RAG eval) | `S1`, `S8` | **P8** (Release & E2E) | `S8` |

## 3. Change process & reading order

- **Change process:** Additive optional fields/endpoints are allowed without breaking consumers; removing or renaming any field, route, hook signature, or `component_id` requires a contract version bump and advance notice to **Khushi** and **Pragathi**.
- **Reading order for a new reviewer:** `API_CONTRACTS.md` & `UI_CONTRACTS.md` -> Batch A (`S1 -> S2 -> S3 -> S7 -> S8`) -> Batch B (`S4 -> S5 -> S6`) -> Batch C (`K1`).

## 4. Glossary

- **`component_id`:** Immutable camelCase identifier for a machine part, unique per `asset_type`, equal to the 3D mesh/group `.name`.
- **Plant scope:** Data isolation to `current_user.plant_id` for non-admin roles (`plant_admin`, `technician`, `approver`), enforced via `resolve_scoped_plant_id` (`403 forbidden_plant` on mismatch).
- **DEMO:** Synthetic POC data, simulated telemetry/faults, or illustrative 3D geometry; never live plant telemetry or production CAD.
- **Hook:** No-op S1 extension point (`on_document_uploaded`, `auto_embed_closed_work_order`, `summarize_part_history`, `summarize_repair_compliance`) implemented by Khushi in K-tasks.
- **Knowledge scope:** Knowledge document scope precedence `plant > asset > part > asset_type`; only `ready` + `approved` documents are eligible for retrieval and citations (`K1-knowledge-ingestion-contract.md`).
