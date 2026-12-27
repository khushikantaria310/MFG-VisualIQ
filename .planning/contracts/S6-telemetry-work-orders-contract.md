# S6 Telemetry & Work-Orders Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Pragathi, Khushi | **Date:** 2026-12-16 | **Version:** 0.1.1

---

## Changelog (v0.1 -> v0.1.1)

- Bumped version to `0.1.1` and date to `2026-12-16`.
- Added table of all 4 WebSocket events actually emitted in `_source/backend/app/` (`telemetry_point`, `alert_created`, `work_order_created`, `work_order_updated`) with file:line citations and payload keys; noted old `useLiveEvents.ts` is not transplanted.
- Locked `POST /api/v1/work-orders/{id}/reject` -> `DISMISSED` (requires `reason`); kept `hold` (`ON_HOLD`) separate; removed settled open question.
- Explicitly marked `DRAFT` support (`POST`/`PATCH /api/v1/work-orders`, `DRAFT -> submit`) as **NEW scope beyond preservation**, proposed minimal `MAINT-01` fields (`safety_notes`, `missing_info`, `comments`, `rejection_reason`), and restricted `PATCH` to `DRAFT` status only (payload owner: Pragathi).
- Copied full verbatim hook signatures from `S1-foundation-contract.md`.

---

## 1. Purpose and consumers

S6 preserves existing simulated telemetry, 3-tier escalation, and work-order workflows while adding thin `/api/v1/work-orders` aliases and `DRAFT` support for `API_CONTRACTS.md` [`PR-PLAN.md` S6; `API_CONTRACTS.md`]. Consumers: **Pragathi** (P4 Maintenance Center), **Khushi** (K-task hooks, K7).

## 2. Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| Ownership | `backend/app/work_orders/` belongs to Shaman; Pragathi consumes API with no duplicate persistence [`PR-PLAN.md`] | Pragathi |
| Route preservation | Keep `/approver/*` and `/technician/*` routes unchanged [`app/routers/workspaces.py`] | Pragathi |
| Draft scope (**NEW beyond preservation**) | `POST /api/v1/work-orders`, `PATCH /api/v1/work-orders/{id}` (`DRAFT` only), and `/submit` (`DRAFT -> PENDING_APPROVAL`) are **NEW scope** added in S6 for `MAINT-01` (`PROPOSED`, payload owner: Pragathi) | Pragathi |
| `reject` vs `hold` | `POST /api/v1/work-orders/{id}/reject` maps to `DISMISSED` and requires a `reason` (`PROPOSED`); `hold` stays `ON_HOLD` [`workspaces.py:429`] | Pragathi |
| WebSocket envelope | Canonical shape is backend `{"type": <event>, "payload": {...}}` [`app/ws_manager.py:37`]; old `useLiveEvents.ts` (`event`/`data`) is not transplanted | Pragathi |
| Demo control labelling | `inject-fault`, `step`, and `fast-forward` are DEMO-only and labelled `"Demo data — not live plant telemetry"` [`UI_CONTRACTS.md`] | Pragathi |
| Work-order hooks | `backend/app/work_orders/hooks.py` defines the 3 S1 hook signatures; Khushi implements in K-tasks | Khushi |

## 3. Existing routes & `/api/v1/work-orders` aliases (`PROPOSED` in S6)

**Preserved routes [`app/routers/workspaces.py`]:** `GET /approver/queues`, `GET /approver/work-orders`, `POST /approver/work-orders/{id}/approve|dismiss|qa-close|hold`, `GET /approver/history`, `GET /technician/workspace`, `GET /technician/work-orders`, `GET /technician/work-orders/{id}`, `POST /technician/work-orders/{id}/start|submit-qa`, `GET /technician/history`, `GET /evidence/{filename}`.

| `API_CONTRACTS.md` alias (`PROPOSED`) | Target / behaviour | Notes |
|---|---|---|
| `GET /api/v1/work-orders` | Role- & plant-scoped list (`resolve_scoped_plant_id`) | Allows `admin`, `plant_admin`, `approver`, `technician` (`PROPOSED`); standard `{items, total, page, page_size}` pagination & `{code, message, fields?}` errors |
| `POST /api/v1/work-orders` | Create `DRAFT` work order (**NEW scope**, `PROPOSED`) | Minimal `MAINT-01` payload: `asset_id`, `type_part_id?`, `title`, `description?`, `evidence_urls?`, `safety_notes?`, `missing_info?`, `comments?` |
| `PATCH /api/v1/work-orders/{id}` | Edit `DRAFT` work order (**NEW scope**, `PROPOSED`) | Allowed **only while `status == "DRAFT"`** (`400 invalid_transition` otherwise) |
| `POST /api/v1/work-orders/{id}/submit` | Submit `DRAFT` -> `PENDING_APPROVAL` (`PROPOSED`) | Enters Approver queue |
| `POST /api/v1/work-orders/{id}/approve` | `POST /api/v1/approver/work-orders/{id}/approve` | `approver` role & plant scope |
| `POST /api/v1/work-orders/{id}/reject` | Maps to `DISMISSED` with required `{"reason": str}` (`PROPOSED`) | Distinct from `hold` (`ON_HOLD`) |

## 4. Work-order state machine (**DEMO / simulated**)

- **Tiers & timings [`app/telemetry_engine.py:29-33, 302-370`]:** `EMERGENCY_4H` -> `OPEN` (`4h` SLA); `WARNING_24H_AUTO` -> `PENDING_APPROVAL` (auto-approves after `24h` to `AUTO_APPROVED` + `24h` SLA); `INSPECTION_ALERT` -> Alert only (`OPEN` + `24h` SLA when manually raised).
- **Allowed transitions [`workspaces.py`, `telemetry_engine.py`, `PROPOSED` `DRAFT`]:**
  - `DRAFT` (`PROPOSED`) -> `PENDING_APPROVAL` (`submit`, creator/`technician`/`plant_admin`) or `DISMISSED`
  - `PENDING_APPROVAL` -> `AUTO_APPROVED` (Scheduler / fast-forward); `PENDING_APPROVAL | ON_HOLD` -> `OPEN` (`approve`, Approver)
  - `OPEN | AUTO_APPROVED | ON_HOLD` -> `IN_PROGRESS` (`start`, Technician)
  - `OPEN | AUTO_APPROVED | IN_PROGRESS | ON_HOLD` -> `SUBMITTED_QA` (`submit-qa`, Technician)
  - `SUBMITTED_QA | IN_PROGRESS | OPEN | AUTO_APPROVED` -> `CLOSED` (`qa-close`, Approver)
  - Any non-terminal -> `ON_HOLD` (`hold`, Approver) or `DISMISSED` (`dismiss`/`reject`, Approver)

## 5. Work-order JSON shape (`_wo_to_dict` [`workspaces.py:64-105`])

- **Enums:** `tier`: `"EMERGENCY_4H" | "WARNING_24H_AUTO" | "INSPECTION_ALERT"`; `status`: `"DRAFT" (PROPOSED) | "PENDING_APPROVAL" | "AUTO_APPROVED" | "OPEN" | "IN_PROGRESS" | "SUBMITTED_QA" | "ON_HOLD" | "CLOSED" | "DISMISSED"`.
- **Nullable fields:** `type_part_id`, `part_label`, `component_id`, `rule_id`, `alert_id`, `description`, `sla_deadline`, `auto_approve_at`, `assigned_tech_id`, `assigned_tech_name`, `approved_by`, `approved_by_name`, `approved_at`, `closed_at`, `hold_reason`, `repair_notes`, `ai_summary`, `ai_compliance_summary` (`ai_*` are `null` while hooks are stubs), plus `PROPOSED` `MAINT-01` fields `safety_notes`, `missing_info`, `comments`, `rejection_reason`.

```json
{
  "id": 1, "org_id": 1, "plant_id": 1, "plant_name": "Main plant",
  "asset_id": 3, "asset_name": "Transfer Pump NIS-01", "asset_tag": "NIS-01",
  "model_key": "nis_50_32_160", "asset_type_name": "NIS(F)50-32-160 (0.55)",
  "type_part_id": 12, "part_label": "Lantern Adapter Bracket", "component_id": "adapterBracket",
  "rule_id": 5, "alert_id": 1, "tier": "WARNING_24H_AUTO", "status": "PENDING_APPROVAL",
  "title": "[Approval Needed] Lantern Bracket Vibration (Work Order) — Transfer Pump NIS-01",
  "description": "Tier 2 warning breach on Lantern Adapter Bracket. Auto-approves after 24h if un-actioned.",
  "sla_deadline": null, "auto_approve_at": "2026-12-14T12:00:00Z",
  "assigned_tech_id": 3, "assigned_tech_name": "Rohan Technician",
  "approved_by": null, "approved_by_name": null, "approved_at": null, "closed_at": null,
  "hold_reason": null, "evidence_urls": [], "repair_notes": null,
  "safety_notes": null, "missing_info": null, "comments": null, "rejection_reason": null,
  "ai_summary": null, "ai_compliance_summary": null,
  "created_at": "2026-12-13T12:00:00Z", "updated_at": "2026-12-13T12:00:00Z"
}
```

## 6. Telemetry endpoints, WebSocket events & scheduler

- **Telemetry & alerts [`app/routers/telemetry.py`]:** `GET /telemetry/assets/{asset_id}`, `POST /telemetry/assets/{asset_id}/step`, `POST /telemetry/assets/{asset_id}/inject-fault`, `POST /telemetry/assets/{asset_id}/upload`, `POST /telemetry/fast-forward`, `GET /alerts`, `POST /alerts/{alert_id}/raise-work-order`, `POST /alerts/{alert_id}/dismiss`, `WS /api/v1/ws/live`.
- **All emitted WebSocket events (`{"type": <event>, "payload": {...}}` [`ws_manager.py:37`]):**

| Event `type` | Emitting file:line | `payload` keys |
|---|---|---|
| `telemetry_point` | `telemetry_engine.py:415` | `asset_id`, `asset_tag`, `ts`, `metrics`, `is_injected` |
| `alert_created` | `telemetry_engine.py:428` | `id`, `asset_id`, `type_part_id`, `tier`, `title` |
| `work_order_created` | `telemetry_engine.py:441`, `routers/telemetry.py:387` | `id`, `asset_id`, `tier`, `status`, `title` |
| `work_order_updated` | `telemetry_engine.py:495`, `routers/workspaces.py:321,366,420,459,710,784` | `id`, `asset_id`, `status`, `title` |

- **Scheduler [`app/scheduler.py:38-51`]:** `APScheduler` runs `_escalation_job` on startup + every `15s` and `_telemetry_replay_job` every `12s`; disabled in tests via `PYTEST_CURRENT_TEST` [`app/main.py:58,65`].

## 7. Work-order hooks (`backend/app/work_orders/hooks.py`, owner: Khushi)

- `auto_embed_closed_work_order(db: Session, wo: WorkOrder) -> None`
- `summarize_part_history(db: Session, wo: WorkOrder) -> str | None`
- `summarize_repair_compliance(db: Session, wo: WorkOrder) -> str | None`

## 8. Done criteria for S6

- [ ] Existing telemetry, escalation, and work-order tests (`test_phase_c_*`, `test_phase_d_*`) pass [`PR-PLAN.md` S6]
- [ ] Thin `/api/v1/work-orders` aliases (`GET`, `POST`, `PATCH`, `submit`, `approve`, `reject`) pass with S2 role/plant scope
- [ ] New frontend consumes canonical `{"type", "payload"}` WebSocket messages
- [ ] `inject-fault` and `fast-forward` are labelled DEMO-only in UI [`UI_CONTRACTS.md`]

## 9. Honest limitations & open questions

- **Limitations:** Telemetry replay, fault injection, and fast-forward are simulated POC features; `_CUSTOM_REPLAY_BUFFERS` and `ws_manager` are single-process in-memory only. Old `_source/src/hooks/useLiveEvents.ts` never matched `ws_manager.py` and is not transplanted.
- **UNKNOWN — `POST`/`PATCH /api/v1/work-orders` & `comments` schema (Owner: Pragathi):** Confirm exact field types (`comments` string vs structured list, `missing_info` string vs list, `safety_notes`) for P4 Maintenance Center (`MAINT-01`).

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Pragathi | `/api/v1/work-orders` draft scope & payload, `reject` (`DISMISSED` + reason), WS `{"type", "payload"}`, DEMO labels | | |
| Khushi | Exact hook signatures in `backend/app/work_orders/hooks.py` and null AI summary fields in S6 | | |

## Evidence log

- `.planning/PR-PLAN.md`, `REQUIREMENTS.md`, `contracts/API_CONTRACTS.md`, `contracts/UI_CONTRACTS.md`, `contracts/S1-foundation-contract.md`
- `_source/backend/app/routers/workspaces.py`, `routers/telemetry.py`, `telemetry_engine.py`, `scheduler.py`, `ws_manager.py`, `models.py`, `rag_hook.py`
- `_source/src/hooks/useLiveEvents.ts`, `components/FaultInjectorBar.tsx`
