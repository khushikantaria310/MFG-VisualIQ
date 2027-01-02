from datetime import timezone
from pathlib import Path
from fastapi import APIRouter, Header, Depends, File, Form, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.scope import linked_record, visible_documents, valid_rule
from app.database import get_db
from app.errors import ApiException
from app.models import (
    Alert,
    Asset,
    AssetType,
    Document,
    Plant,
    Rule,
    TelemetryPoint,
    TypePart,
    User,
    WorkOrder,
)
from app.work_orders.hooks import (
    summarize_part_history,
    summarize_repair_compliance,
)
from app.routers.assets import _asset_to_detail, auth_schemes, item_errors
from app.routers.documents import doc_to_out
from app.security import (
    enforce_plant_scope,
    scoped_asset,
    org_assets,
    resolve_scoped_plant_id,
    require_admin,
    require_any_role,
    require_approver,
    require_technician,
)
from app.work_orders.service import _get_wo_scoped, _wo_to_dict, claim, decide, save, needs_approval
from app.work_orders.evidence import attach, evidence_path
from app.work_orders.schemas import Repair, OrderOut, Status


router = APIRouter(tags=["workspaces"])


class HoldWorkOrderRequest(BaseModel):
    model_config = {"str_strip_whitespace": True}
    hold_reason: str = Field(min_length=3, max_length=1000)


class QaCloseRequest(BaseModel):
    notes: str | None = Field(default=None, max_length=1000)


def _asset_workings_payload(db: Session, asset: Asset) -> dict:
    detail = _asset_to_detail(db, asset)
    points = db.scalars(
        select(TelemetryPoint)
        .where(TelemetryPoint.asset_id == asset.id)
        .order_by(TelemetryPoint.ts.desc(), TelemetryPoint.id.desc())
        .limit(30)
    ).all()
    open_alerts = db.scalars(
        select(Alert).where(linked_record(Alert)).where(Alert.asset_id == asset.id, Alert.status == "OPEN")
    ).all()
    open_wos = db.scalars(
        select(WorkOrder)
        .where(linked_record(WorkOrder))
        .where(
            WorkOrder.asset_id == asset.id,
            WorkOrder.status.notin_(["CLOSED", "DISMISSED"]),
            WorkOrder.source == "telemetry",
        )
    ).all()
    part_ids = {a.type_part_id for a in open_alerts if a.type_part_id} | {
        w.type_part_id for w in open_wos if w.type_part_id
    }
    fault_component_ids = (
        [p.component_id for p in db.scalars(select(TypePart).where(TypePart.id.in_(part_ids))).all()]
        if part_ids
        else []
    )
    closed_history = db.scalars(
        select(WorkOrder)
        .where(linked_record(WorkOrder))
        .where(WorkOrder.asset_id == asset.id, WorkOrder.status == "CLOSED")
        .order_by(WorkOrder.closed_at.desc(), WorkOrder.id.desc())
        .limit(10)
    ).all()
    return {
        "asset": detail.model_dump(),
        "fault_component_ids": fault_component_ids,
        "telemetry_points": [
            {
                "id": pt.id,
                "ts": pt.ts,
                "metrics": pt.metrics_json,
                "is_injected": pt.is_injected,
            }
            for pt in reversed(points)
        ],
        "repair_history": [_wo_to_dict(db, h) for h in closed_history],
    }


@router.get("/ai/status")
def ai_provider_status(_admin: User = Depends(require_admin)):
    return {
        "providers": [
            {"name": "gemini", "configured": False},
            {"name": "groq", "configured": False},
            {"name": "cerebras", "configured": False},
            {"name": "openrouter", "configured": False},
            {"name": "xai", "configured": False},
            {"name": "mistral", "configured": False},
            {
                "name": "ollama",
                "configured": False,
                "reachable": False,
                "chat_model": None,
                "embed_model": None,
                "installed_models": [],
            },
        ],
        "provider_order": [],
        "ollama_reachable": False,
        "ollama_message": "Not configured in S1 foundation stub.",
        "fallback_mode": "not_configured",
    }


@router.get("/evidence/{filename}")
def download_evidence_file(
    filename: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    safe_name = Path(filename).name
    if safe_name != filename or ".." in filename:
        raise ApiException(status_code=400, code="invalid_filename", message="Invalid evidence filename.")
    expected_url = f"/api/v1/evidence/{safe_name}"
    owners = db.execute(
        select(WorkOrder.plant_id, WorkOrder.evidence_urls).where(
            linked_record(WorkOrder), WorkOrder.org_id == current_user.org_id
        )
    )
    plants = {plant_id for plant_id, urls in owners if expected_url in (urls or [])}
    if len(plants) != 1:
        raise ApiException(status_code=404, code="not_found", message="Evidence file not found.")
    enforce_plant_scope(current_user, plants.pop())
    file_path = evidence_path(safe_name)
    if not file_path.is_file():
        raise ApiException(status_code=404, code="not_found", message="Evidence file missing from disk.")
    return FileResponse(path=str(file_path), filename=safe_name)


# ---------------------------------------------------------------------------
# Approver Endpoints
# ---------------------------------------------------------------------------

@router.get("/approver/queues")
def approver_queues(
    plant_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    stmt = select(WorkOrder).where(linked_record(WorkOrder)).where(WorkOrder.org_id == current_user.org_id)
    if eff_plant is not None:
        stmt = stmt.where(WorkOrder.plant_id == eff_plant)

    all_wos = db.scalars(stmt.order_by(WorkOrder.created_at.desc(), WorkOrder.id.desc())).all()

    pending_cards = []
    qa_cards = []
    open_count = 0
    closed_count = 0

    for w in all_wos:
        if w.status == "PENDING_APPROVAL":
            pts = db.scalars(
                select(TelemetryPoint)
                .where(TelemetryPoint.asset_id == w.asset_id)
                .order_by(TelemetryPoint.ts.desc(), TelemetryPoint.id.desc())
                .limit(20)
            ).all()
            payload = _wo_to_dict(db, w)
            payload["ai_breakdown_summary"] = w.ai_summary or summarize_part_history(db, w)
            payload["telemetry_points"] = [
                {"id": p.id, "ts": p.ts, "metrics": p.metrics_json, "is_injected": p.is_injected}
                for p in reversed(pts)
            ]
            pending_cards.append(payload)
        elif w.status == "SUBMITTED_QA":
            payload = _wo_to_dict(db, w)
            if not payload["ai_compliance_summary"]:
                payload["ai_compliance_summary"] = summarize_repair_compliance(db, w)
            qa_cards.append(payload)
        elif w.status in ("OPEN", "AUTO_APPROVED", "IN_PROGRESS", "ON_HOLD"):
            open_count += 1
        elif w.status == "CLOSED":
            closed_count += 1

    return {
        "pending_approval": pending_cards,
        "qa_queue": qa_cards,
        "counts": {
            "pending_approval": len(pending_cards),
            "qa_queue": len(qa_cards),
            "active_repairs": open_count,
            "closed_total": closed_count,
        },
    }


@router.get("/approver/work-orders")
def approver_work_orders(
    plant_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    stmt = select(WorkOrder).where(linked_record(WorkOrder)).where(WorkOrder.org_id == current_user.org_id)
    if eff_plant is not None:
        stmt = stmt.where(WorkOrder.plant_id == eff_plant)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(WorkOrder.created_at.desc(), WorkOrder.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [_wo_to_dict(db, w) for w in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.post("/approver/work-orders/{wo_id}/approve")
def approver_approve_work_order(
    wo_id: int,
    expected_status: Status | None = Header(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    return decide(db, current_user, wo_id, "approve", expected_status=expected_status)


@router.post("/approver/work-orders/{wo_id}/dismiss")
def approver_dismiss_work_order(
    wo_id: int,
    expected_status: Status | None = Header(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    return decide(db, current_user, wo_id, "dismiss", expected_status=expected_status)


@router.post("/approver/work-orders/{wo_id}/qa-close")
def approver_qa_close_work_order(
    wo_id: int,
    expected_status: Status | None = Header(None),
    body: QaCloseRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    return decide(db, current_user, wo_id, "qa_close", expected_status=expected_status, notes=body.notes if body else None)


@router.post("/approver/work-orders/{wo_id}/hold")
def approver_hold_work_order(
    wo_id: int,
    body: HoldWorkOrderRequest,
    expected_status: Status | None = Header(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    return decide(db, current_user, wo_id, "hold", expected_status=expected_status, reason=body.hold_reason)


@router.get("/approver/history")
def approver_history(
    plant_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    stmt = select(WorkOrder).where(linked_record(WorkOrder)).where(WorkOrder.org_id == current_user.org_id)
    if eff_plant is not None:
        stmt = stmt.where(WorkOrder.plant_id == eff_plant)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(WorkOrder.updated_at.desc(), WorkOrder.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [_wo_to_dict(db, w) for w in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/approver/assets")
def approver_assets(
    plant_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    stmt = org_assets(current_user.org_id)
    if eff_plant is not None:
        stmt = stmt.where(Asset.plant_id == eff_plant)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(Asset.name.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    items = []
    for a in rows:
        at = db.scalar(select(AssetType).where(AssetType.id == a.asset_type_id))
        pl = db.scalar(select(Plant).where(Plant.id == a.plant_id))
        items.append(
            {
                "id": a.id,
                "name": a.name,
                "tag": a.tag,
                "status": a.status,
                "plant_id": a.plant_id,
                "plant_name": pl.name if pl else "",
                "asset_type_id": a.asset_type_id,
                "asset_type_name": at.name if at else "",
                "model_key": at.model_key if at else "chlf_12_20",
            }
        )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/approver/assets/{asset_id}")
def approver_asset_detail(
    asset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_approver),
):
    asset = scoped_asset(db, current_user, asset_id)
    return _asset_workings_payload(db, asset)


# ---------------------------------------------------------------------------
# Technician Endpoints
# ---------------------------------------------------------------------------

def _wo_sort_key(wo: WorkOrder) -> tuple:
    tier_rank = 0 if wo.tier == "EMERGENCY_4H" else (1 if wo.tier == "WARNING_24H_AUTO" else 2)
    deadline = wo.sla_deadline or wo.created_at
    if deadline.tzinfo is None:
        deadline = deadline.replace(tzinfo=timezone.utc)
    return (tier_rank, deadline.timestamp(), -wo.id)


@router.get("/technician/workspace")
def technician_workspace(
    plant_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    wo_stmt = select(WorkOrder).where(linked_record(WorkOrder)).where(
        WorkOrder.org_id == current_user.org_id,
        WorkOrder.status.in_(["OPEN", "AUTO_APPROVED", "IN_PROGRESS", "ON_HOLD", "SUBMITTED_QA"]),
    )
    alert_stmt = select(Alert).where(linked_record(Alert)).where(
        Alert.org_id == current_user.org_id,
        Alert.tier == "INSPECTION_ALERT",
        Alert.status == "OPEN",
    )
    if eff_plant is not None:
        wo_stmt = wo_stmt.where(WorkOrder.plant_id == eff_plant)
        alert_stmt = alert_stmt.where(Alert.plant_id == eff_plant)

    active_wos = sorted(db.scalars(wo_stmt).all(), key=_wo_sort_key)
    alerts = db.scalars(alert_stmt.order_by(Alert.created_at.desc(), Alert.id.desc())).all()

    alert_items = []
    for a in alerts:
        asset = db.scalar(select(Asset).where(Asset.id == a.asset_id))
        part = db.scalar(select(TypePart).where(TypePart.id == a.type_part_id)) if a.type_part_id else None
        alert_items.append(
            {
                "id": a.id,
                "plant_id": a.plant_id,
                "asset_id": a.asset_id,
                "asset_name": asset.name if asset else "",
                "asset_tag": asset.tag if asset else "",
                "type_part_id": a.type_part_id,
                "part_label": part.label if part else None,
                "component_id": part.component_id if part else None,
                "tier": a.tier,
                "status": a.status,
                "title": a.title,
                "summary": a.summary,
                "metrics_snapshot": a.metrics_snapshot or {},
                "created_at": a.created_at,
            }
        )

    return {
        "work_orders": [_wo_to_dict(db, w) for w in active_wos],
        "assigned_ids": [w.id for w in active_wos if w.assigned_tech_id == current_user.id],
        "available_ids": [
            w.id
            for w in active_wos
            if w.assigned_tech_id is None and w.status != "SUBMITTED_QA" and not needs_approval(w)
        ],
        "inspection_alerts": alert_items,
        "counts": {
            "emergency": sum(1 for w in active_wos if w.tier == "EMERGENCY_4H"),
            "active_wos": len(active_wos),
            "inspection_alerts": len(alert_items),
        },
    }


@router.get("/technician/work-orders")
def technician_work_orders(
    plant_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    stmt = select(WorkOrder).where(linked_record(WorkOrder)).where(WorkOrder.org_id == current_user.org_id)
    if eff_plant is not None:
        stmt = stmt.where(WorkOrder.plant_id == eff_plant)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(WorkOrder.created_at.desc(), WorkOrder.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [_wo_to_dict(db, w) for w in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/technician/work-orders/{wo_id}")
def technician_work_order_detail(
    wo_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    wo = _get_wo_scoped(db, current_user, wo_id)
    asset = db.scalar(select(Asset).where(Asset.id == wo.asset_id))
    if asset is None:
        raise ApiException(status_code=404, code="not_found", message="Asset not found.")
    payload = _wo_to_dict(db, wo)
    workings = _asset_workings_payload(db, asset)
    # 4-scope inherited docs (plant + asset type + part + machine)
    docs = db.scalars(
        select(Document)
        .where(
            visible_documents(wo.org_id, wo.plant_id),
            (
                (Document.asset_id == asset.id)
                | (Document.plant_id == asset.plant_id)
                | (Document.asset_type_id == asset.asset_type_id)
            ),
        )
        .order_by(Document.uploaded_at.desc())
    ).all()
    return {
        "work_order": payload,
        "asset": workings["asset"],
        "fault_component_ids": workings["fault_component_ids"],
        "telemetry_points": workings["telemetry_points"],
        "repair_history": workings["repair_history"],
        "inherited_documents": [doc_to_out(db, d).model_dump() for d in docs],
        "part_history_summary": summarize_part_history(db, wo),
    }


@router.post("/technician/work-orders/{wo_id}/start")
def technician_start_work_order(
    wo_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    wo = _get_wo_scoped(db, current_user, wo_id, lock=True)
    previous = wo.status
    claim(wo, current_user, "start")
    wo.status = "IN_PROGRESS"
    return save(db, wo, current_user, "start", previous)


@router.patch(
    "/technician/work-orders/{id}/repair",
    response_model=OrderOut,
    dependencies=auth_schemes,
    responses={**item_errors, 400: item_errors[422]},
)
def save_repair(id: int, body: Repair, db: Session = Depends(get_db), current_user: User = Depends(require_technician)):
    wo = _get_wo_scoped(db, current_user, id, lock=True)
    claim(wo, current_user, "repair")
    wo.repair_notes = body.repair_notes
    return save(db, wo, current_user, "repair", wo.status, notes=wo.repair_notes)


@router.post("/technician/work-orders/{wo_id}/submit-qa")
def technician_submit_qa(
    wo_id: int,
    repair_notes: str = Form(...),
    files: list[UploadFile] = File(default=[]),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    wo = _get_wo_scoped(db, current_user, wo_id, lock=True)
    previous = wo.status
    claim(wo, current_user, "submit_qa")
    notes_clean = repair_notes.strip()
    if len(notes_clean) < 5:
        raise ApiException(
            status_code=422,
            code="validation_error",
            message="Repair notes must be at least 5 characters.",
            fields={"repair_notes": "Provide detailed repair actions taken."},
        )

    wo.status = "SUBMITTED_QA"
    wo.repair_notes = notes_clean
    wo.hold_reason = None
    wo.ai_compliance_summary = summarize_repair_compliance(db, wo) or wo.ai_compliance_summary
    return attach(db, wo, current_user, files, "submit_qa", previous)


@router.get("/technician/history")
def technician_history(
    plant_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    stmt = select(WorkOrder).where(linked_record(WorkOrder)).where(WorkOrder.org_id == current_user.org_id)
    if eff_plant is not None:
        stmt = stmt.where(WorkOrder.plant_id == eff_plant)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(WorkOrder.updated_at.desc(), WorkOrder.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [_wo_to_dict(db, w) for w in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/technician/assets")
def technician_assets(
    plant_id: int | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    eff_plant = resolve_scoped_plant_id(plant_id, current_user)
    stmt = org_assets(current_user.org_id)
    if eff_plant is not None:
        stmt = stmt.where(Asset.plant_id == eff_plant)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(Asset.name.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    items = []
    for a in rows:
        at = db.scalar(select(AssetType).where(AssetType.id == a.asset_type_id))
        pl = db.scalar(select(Plant).where(Plant.id == a.plant_id))
        rules_count = int(
            db.scalar(select(func.count(Rule.id)).where(valid_rule(), Rule.org_id == a.org_id, Rule.asset_id == a.id))
            or 0
        )
        items.append(
            {
                "id": a.id,
                "name": a.name,
                "tag": a.tag,
                "status": a.status,
                "plant_id": a.plant_id,
                "plant_name": pl.name if pl else "",
                "asset_type_id": a.asset_type_id,
                "asset_type_name": at.name if at else "",
                "model_key": at.model_key if at else "chlf_12_20",
                "rules_count": rules_count,
            }
        )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/technician/assets/{asset_id}")
def technician_asset_detail(
    asset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_technician),
):
    asset = scoped_asset(db, current_user, asset_id)
    return _asset_workings_payload(db, asset)


@router.get("/plants/{plant_id}/overview")
def plant_scoped_overview(
    plant_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    plant = db.scalar(
        select(Plant).where(Plant.id == plant_id, Plant.org_id == current_user.org_id)
    )
    if plant is None:
        raise ApiException(status_code=404, code="not_found", message="Plant not found.")
    enforce_plant_scope(current_user, plant.id)

    asset_count = int(
        db.scalar(select(func.count(Asset.id)).where(Asset.org_id == plant.org_id, Asset.plant_id == plant.id)) or 0
    )
    open_alerts = int(
        db.scalar(
            select(func.count(Alert.id)).where(
                linked_record(Alert), Alert.org_id == plant.org_id, Alert.plant_id == plant.id, Alert.status == "OPEN"
            )
        )
        or 0
    )
    return {
        "plant_id": plant.id,
        "name": plant.name,
        "code": plant.code,
        "asset_count": asset_count,
        "open_alerts": open_alerts,
    }
