import csv
import math
from datetime import timedelta
import io
import json
import jwt
import time
from fastapi import APIRouter, Depends, File, Query, UploadFile, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.scope import linked_record, valid_rule
from app.audit import write_audit
from app.config import get_settings
from app.database import SessionLocal, get_db
from app.errors import ApiException
from app.models import (
    Alert,
    Asset,
    TelemetryPoint,
    TypePart,
    TypeMetric,
    User,
    WorkOrder,
    utcnow,
)
from app.security import (
    scoped_asset,
    validate_account_scope,
    enforce_plant_scope,
    require_manager,
    require_any_role,
    require_roles,
    resolve_scoped_plant_id,
)
from app.telemetry_engine import (
    ensure_telemetry_stream,
    run_escalation_tick,
    set_custom_replay_rows,
    step_asset_telemetry,
)
from app.work_orders.service import reserve_write
from app.ws_manager import ws_manager

router = APIRouter(tags=["telemetry"])


DEMO = {"is_demo": True, "demo_notice": "Demo data — not live plant telemetry"}


def validate_metrics(db, asset, rows):
    keys = set(db.scalars(select(TypeMetric.key).where(TypeMetric.asset_type_id == asset.asset_type_id)))
    if any(not row or not keys.issuperset(row) or not all(math.isfinite(v) for v in row.values()) for row in rows):
        raise ApiException(422, "invalid_metric", "Expected finite values for metrics of this asset type.")


class InjectFaultRequest(BaseModel):
    rule_id: int | None = None
    metrics: dict[str, float] = Field(default_factory=dict)


class FastForwardRequest(BaseModel):
    hours: float = Field(gt=0, le=168)


@router.get("/telemetry/assets/{asset_id}")
def get_asset_telemetry(
    asset_id: int,
    limit: int = Query(default=40, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    asset = scoped_asset(db, current_user, asset_id)

    reserve_write(db)
    db.scalar(select(Asset.id).where(Asset.id == asset.id).with_for_update())
    stream = ensure_telemetry_stream(db, asset)
    db.commit()
    points = db.scalars(
        select(TelemetryPoint)
        .where(TelemetryPoint.asset_id == asset.id)
        .order_by(TelemetryPoint.ts.desc(), TelemetryPoint.id.desc())
        .limit(limit)
    ).all()
    points_asc = list(reversed(points))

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

    return {
        **DEMO,
        "asset_id": asset.id,
        "stream_id": stream.source_name,
        "cursor_index": stream.cursor_index,
        "fault_component_ids": fault_component_ids,
        "points": [
            {
                "id": p.id,
                "ts": p.ts,
                "metrics": p.metrics_json,
                "is_injected": p.is_injected,
            }
            for p in points_asc
        ],
    }


@router.post("/telemetry/assets/{asset_id}/step")
def step_telemetry_endpoint(
    asset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "plant_admin", "technician")),
):
    asset = scoped_asset(db, current_user, asset_id)

    pt, outcome = step_asset_telemetry(db, asset, actor_user_id=current_user.id)
    return {
        **DEMO,
        "point": {"id": pt.id, "ts": pt.ts, "metrics": pt.metrics_json, "is_injected": pt.is_injected},
        "alerts_created": [a.id for a in outcome["alerts"]],
        "work_orders_created": [w.id for w in outcome["work_orders"]],
    }


@router.post("/telemetry/assets/{asset_id}/inject-fault")
def inject_fault_endpoint(
    asset_id: int,
    body: InjectFaultRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "plant_admin", "technician")),
):
    asset = scoped_asset(db, current_user, asset_id)

    metrics = dict(body.metrics)
    if metrics:
        validate_metrics(db, asset, [metrics])
    if body.rule_id is not None:
        from app.models import Rule, RuleCondition

        rule = db.scalar(
            select(Rule).where(
                valid_rule(), Rule.org_id == asset.org_id, Rule.id == body.rule_id, Rule.asset_id == asset.id
            )
        )
        if rule is None:
            raise ApiException(status_code=404, code="not_found", message="Rule not found.")
        if not metrics:
            conds = db.scalars(select(RuleCondition).where(RuleCondition.rule_id == rule.id)).all()
            for c in conds:
                if c.operator in ("gt", "gte"):
                    metrics[c.metric_key] = c.value + 2.0
                elif c.operator in ("lt", "lte"):
                    metrics[c.metric_key] = max(0.0, c.value - 1.5)
                elif c.operator == "eq":
                    metrics[c.metric_key] = c.value
                elif c.operator == "between" and c.value_to is not None:
                    metrics[c.metric_key] = (c.value + c.value_to) * 0.5

    pt, outcome = step_asset_telemetry(
        db,
        asset,
        metrics_override=metrics,
        is_injected=True,
        bypass_duration=True,
        bypass_cooldown=True,
        actor_user_id=current_user.id,
    )
    return {
        **DEMO,
        "point": {"id": pt.id, "ts": pt.ts, "metrics": pt.metrics_json, "is_injected": pt.is_injected},
        "alerts_created": [{"id": a.id, "tier": a.tier, "title": a.title} for a in outcome["alerts"]],
        "work_orders_created": [
            {"id": w.id, "tier": w.tier, "status": w.status, "title": w.title} for w in outcome["work_orders"]
        ],
    }


def _metric_object(pairs):
    row = dict(pairs)
    if len(row) != len(pairs) or any(isinstance(value, bool) for value in row.values()):
        raise ValueError("Expected distinct numeric metrics")
    return row


@router.post("/telemetry/assets/{asset_id}/upload")
async def upload_telemetry_log(
    asset_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    asset = scoped_asset(db, current_user, asset_id)

    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise ApiException(422, "file_too_large", "Telemetry exceeds 10 MiB.")
    name = (file.filename or "").lower()
    rows: list[dict[str, float]] = []
    try:
        raw = data.decode("utf-8-sig")
        if not name.endswith((".csv", ".json")) or len(name) > 160:
            raise ValueError
        if name.endswith(".json"):
            parsed = json.loads(raw, object_pairs_hook=_metric_object)
            for item in parsed:
                rows.append({k: float(v) for k, v in item.items()})
        else:
            reader = csv.DictReader(io.StringIO(raw), strict=True)
            if reader.fieldnames and len(set(reader.fieldnames)) != len(reader.fieldnames):
                raise ValueError("Duplicate metric header")
            for item in reader:
                rows.append({k: float(v) for k, v in item.items() if v != ""})
    except (ValueError, TypeError, AttributeError, csv.Error, OverflowError, RecursionError):
        raise ApiException(
            status_code=422,
            code="invalid_telemetry_file",
            message="Could not parse telemetry CSV/JSON.",
        )
    if not rows:
        raise ApiException(status_code=422, code="empty_telemetry", message="Telemetry file has no rows.")

    validate_metrics(db, asset, rows)
    reserve_write(db)
    db.scalar(select(Asset.id).where(Asset.id == asset.id).with_for_update())
    stream = ensure_telemetry_stream(db, asset)
    stream.source_name = file.filename or "uploaded_log"
    stream.source_type = "json" if name.endswith(".json") else "csv"
    stream.cursor_index = 0
    db.commit()
    set_custom_replay_rows(asset.id, rows)
    return {**DEMO, "asset_id": asset.id, "rows_loaded": len(rows), "source_type": stream.source_type}


@router.post("/telemetry/fast-forward")
def fast_forward_time(
    body: FastForwardRequest,
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    delta = timedelta(hours=body.hours)
    stmt = (
        select(WorkOrder)
        .where(linked_record(WorkOrder))
        .where(
            WorkOrder.org_id == current_user.org_id,
            WorkOrder.status.in_(["PENDING_APPROVAL", "OPEN", "AUTO_APPROVED", "IN_PROGRESS"]),
        )
    )
    if plant_id is not None:
        stmt = stmt.where(WorkOrder.plant_id == plant_id)
    reserve_write(db)
    open_wos = db.scalars(stmt.where(WorkOrder.source == "telemetry").order_by(WorkOrder.id).with_for_update()).all()
    for wo in open_wos:
        if wo.auto_approve_at is not None:
            wo.auto_approve_at = wo.auto_approve_at - delta
        if wo.sla_deadline is not None:
            wo.sla_deadline = wo.sla_deadline - delta
    db.flush()

    approved = run_escalation_tick(db, now=utcnow(), eligible_ids=[wo.id for wo in open_wos])
    approved_ids = {w.id for w in approved}
    for wo in open_wos:
        if wo.id not in approved_ids and (wo.sla_deadline or wo.auto_approve_at):
            ws_manager.broadcast_sync(
                "work_order_updated",
                {"id": wo.id, "asset_id": wo.asset_id, "status": wo.status, "title": wo.title},
                org_id=wo.org_id,
                plant_id=wo.plant_id,
            )
    return {
        **DEMO,
        "fast_forwarded_hours": body.hours,
        "auto_approved_ids": [w.id for w in approved],
    }


@router.get("/alerts")
def list_alerts(
    plant_id: int | None = None,
    asset_id: int | None = None,
    tier: str | None = None,
    status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    effective_plant_id = resolve_scoped_plant_id(plant_id, current_user)
    stmt = select(Alert).where(linked_record(Alert)).where(Alert.org_id == current_user.org_id)
    if effective_plant_id is not None:
        stmt = stmt.where(Alert.plant_id == effective_plant_id)
    if asset_id is not None:
        scoped_asset(db, current_user, asset_id)
        stmt = stmt.where(Alert.asset_id == asset_id)
    if tier:
        stmt = stmt.where(Alert.tier == tier)
    if status:
        stmt = stmt.where(Alert.status == status)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(Alert.created_at.desc(), Alert.id.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()

    orders = dict(db.execute(
        select(WorkOrder.alert_id, func.min(WorkOrder.id))
        .where(WorkOrder.org_id == current_user.org_id, linked_record(WorkOrder),
               WorkOrder.alert_id.in_([a.id for a in rows]))
        .group_by(WorkOrder.alert_id)
    ).all())
    asset_ids = {a.asset_id for a in rows}
    assets_by_id = (
        {a.id: a for a in db.scalars(select(Asset).where(Asset.id.in_(asset_ids))).all()} if asset_ids else {}
    )
    part_ids = {a.type_part_id for a in rows if a.type_part_id}
    parts_by_id = (
        {p.id: p for p in db.scalars(select(TypePart).where(TypePart.id.in_(part_ids))).all()} if part_ids else {}
    )

    return {
        **DEMO,
        "items": [
            {
                "id": a.id,
                "plant_id": a.plant_id,
                "asset_id": a.asset_id,
                "asset_name": assets_by_id[a.asset_id].name if a.asset_id in assets_by_id else "",
                "asset_tag": assets_by_id[a.asset_id].tag if a.asset_id in assets_by_id else "",
                "type_part_id": a.type_part_id,
                "part_label": parts_by_id[a.type_part_id].label if a.type_part_id in parts_by_id else None,
                "component_id": parts_by_id[a.type_part_id].component_id if a.type_part_id in parts_by_id else None,
                "rule_id": a.rule_id,
                "tier": a.tier,
                "status": a.status,
                "title": a.title,
                "summary": a.summary,
                "metrics_snapshot": a.metrics_snapshot,
                "work_order_id": orders.get(a.id),
                "created_at": a.created_at,
            }
            for a in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.post("/alerts/{alert_id}/raise-work-order", status_code=201)
def raise_work_order_from_alert(
    alert_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    reserve_write(db)
    alert = db.scalar(
        select(Alert)
        .with_for_update()
        .where(linked_record(Alert))
        .where(Alert.id == alert_id, Alert.org_id == current_user.org_id)
    )
    if alert is None:
        raise ApiException(status_code=404, code="not_found", message="Alert not found.")
    enforce_plant_scope(current_user, alert.plant_id)

    existing = db.scalar(
        select(WorkOrder)
        .where(linked_record(WorkOrder))
        .where(
            WorkOrder.org_id == alert.org_id,
            WorkOrder.plant_id == alert.plant_id,
            WorkOrder.asset_id == alert.asset_id,
            WorkOrder.alert_id == alert.id,
        )
        .order_by(WorkOrder.id)
    )
    if existing is not None:
        return {**DEMO, "work_order_id": existing.id, "status": existing.status, "already_exists": True}

    if alert.status != "OPEN" or alert.tier != "INSPECTION_ALERT":
        raise ApiException(400, "invalid_transition", "Only an open inspection alert can be converted.")
    now = utcnow()
    wo = WorkOrder(
        org_id=alert.org_id,
        plant_id=alert.plant_id,
        asset_id=alert.asset_id,
        type_part_id=alert.type_part_id,
        rule_id=alert.rule_id,
        alert_id=alert.id,
        tier=alert.tier,
        status="OPEN",
        title=f"[Inspection Verified] {alert.title}",
        description=f"Manually raised from alert #{alert.id} by {current_user.full_name}.",
        sla_deadline=now + timedelta(hours=24),
        assigned_tech_id=current_user.id if current_user.role == "technician" else None,
        evidence_urls=[],
        created_at=now,
        updated_at=now,
    )
    db.add(wo)
    alert.status = "RAISED_WO"
    alert.acknowledged_by = current_user.id
    alert.acknowledged_at = now
    db.flush()

    write_audit(
        db,
        org_id=alert.org_id,
        plant_id=alert.plant_id,
        user_id=current_user.id,
        action="raise_work_order",
        entity="work_order",
        entity_id=wo.id,
        summary=f"{current_user.full_name} raised work order #{wo.id} from alert #{alert.id}.",
    )
    db.commit()
    ws_manager.broadcast_sync(
        "work_order_created",
        {"id": wo.id, "asset_id": wo.asset_id, "tier": wo.tier, "status": wo.status, "title": wo.title},
        org_id=wo.org_id,
        plant_id=wo.plant_id,
    )
    return {**DEMO, "work_order_id": wo.id, "status": wo.status, "already_exists": False}


@router.post("/alerts/{alert_id}/dismiss")
def dismiss_alert(
    alert_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    reserve_write(db)
    alert = db.scalar(
        select(Alert)
        .with_for_update()
        .where(linked_record(Alert))
        .where(Alert.id == alert_id, Alert.org_id == current_user.org_id)
    )
    if alert is None:
        raise ApiException(status_code=404, code="not_found", message="Alert not found.")
    enforce_plant_scope(current_user, alert.plant_id)
    if alert.status not in ("OPEN", "RAISED_WO"):
        raise ApiException(400, "invalid_transition", "Alert already resolved.")
    alert.status = "DISMISSED"
    alert.acknowledged_by = current_user.id
    alert.acknowledged_at = utcnow()
    write_audit(
        db,
        org_id=alert.org_id,
        plant_id=alert.plant_id,
        user_id=current_user.id,
        action="dismiss",
        entity="alert",
        entity_id=alert.id,
        summary=f"{current_user.full_name} dismissed alert #{alert.id}.",
    )
    db.commit()
    return {**DEMO, "id": alert.id, "status": alert.status}


@router.websocket("/ws/live")
async def live_updates_ws(websocket: WebSocket):
    settings = get_settings()
    token = websocket.cookies.get(settings.AUTH_COOKIE_NAME) or websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4401)
        return
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
        if payload.get("type") != "access":
            raise ValueError("Access token required")
        expires = int(payload["exp"])
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        await websocket.close(code=4401)
        return

    def current_scope():
        if time.time() >= expires:
            return None
        with SessionLocal() as db:
            user = db.get(User, user_id)
            if user is None or not user.is_active or user.must_change_password:
                return None
            try:
                validate_account_scope(db, user)
            except ApiException:
                return None
            return user.org_id, resolve_scoped_plant_id(None, user)

    scope = current_scope()
    if scope is None:
        await websocket.close(code=4403)
        return
    await ws_manager.connect(websocket, *scope, authorized=lambda: current_scope() == scope)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        ws_manager.disconnect(websocket)
