from datetime import date, datetime, time, timezone
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Asset,
    AssetType,
    AuditLog,
    Document,
    Plant,
    Rule,
    TypePart,
    User,
)
from app.routers.plants import _plant_to_out
from app.routers.rules import _rule_to_out
from app.schemas import AuditLogOut
from app.security import require_manager, require_any_role, resolve_scoped_plant_id, org_assets
from app.scope import visible_documents, valid_rule, linked_record
from app.models import WorkOrder, Alert
from app.routers.assets import auth_schemes, read_errors
from pydantic import BaseModel
from app.errors import ApiException


class Setup(BaseModel):
    has_team: bool
    has_asset_types_ready: bool
    has_assets: bool
    has_rules: bool
    all_done: bool


class Counts(BaseModel):
    users: int
    plants: int
    asset_types: int
    assets: int
    active_rules: int
    open_alerts: int
    open_work_orders: int
    pending_approvals: int
    documents: int


class AssetCounts(BaseModel):
    active: int = 0
    inactive: int = 0


class OrderCounts(BaseModel):
    DRAFT: int = 0
    PENDING_APPROVAL: int = 0
    OPEN: int = 0
    AUTO_APPROVED: int = 0
    IN_PROGRESS: int = 0
    ON_HOLD: int = 0
    SUBMITTED_QA: int = 0
    CLOSED: int = 0
    DISMISSED: int = 0


class AlertCounts(BaseModel):
    EMERGENCY_4H: int = 0
    WARNING_24H_AUTO: int = 0
    INSPECTION_ALERT: int = 0


class Breakdown(BaseModel):
    assets: AssetCounts
    work_orders: OrderCounts
    alerts: AlertCounts


class QuickAction(BaseModel):
    id: str
    label: str
    route: str


class Dashboard(BaseModel):
    is_demo: bool
    demo_notice: str
    plant_id: int | None
    setup: Setup
    counts: Counts
    status_breakdown: Breakdown
    recent_activity: list[AuditLogOut]
    recent_runs: list[dict]
    quick_actions: list[QuickAction]


def _group(db, column, *criteria):
    return dict(db.execute(select(column, func.count()).where(*criteria).group_by(column)).all())


def _activity(db, org_id, plant_id, entries):
    # Free-text summaries and nested JSON can contain unrelated actors and resources.
    rows = _audit_rows(db, org_id, plant_id, entries)
    for row in rows:
        row.summary = f"{row.entity.replace('_', ' ').capitalize()} — {row.action.replace('_', ' ')}"
        row.details_json = None
    return rows


router = APIRouter(tags=["dashboard"])


def _scope(column, plant_id):
    return True if plant_id is None else column == plant_id


def _audit_rows(db, org_id, plant_id, rows):
    ids = {entry.user_id for entry in rows if entry.user_id is not None}
    users = {}
    if ids:
        stmt = select(User).where(User.org_id == org_id, _scope(User.plant_id, plant_id), User.id.in_(ids))
        users = {user.id: user for user in db.scalars(stmt)}
    return [_audit_to_out(entry, users) for entry in rows]


def _audit_to_out(entry: AuditLog, users_by_id: dict[int, User]) -> AuditLogOut:
    u = users_by_id.get(entry.user_id) if entry.user_id else None
    return AuditLogOut(
        id=entry.id,
        org_id=entry.org_id,
        plant_id=entry.plant_id,
        user_id=entry.user_id if u else None,
        user_name=u.full_name if u else "System",
        user_email=u.email if u else None,
        action=entry.action,
        entity=entry.entity,
        entity_id=entry.entity_id,
        summary=entry.summary,
        details_json=entry.details_json,
        created_at=entry.created_at,
    )


@router.get("/dashboard", response_model=Dashboard, dependencies=auth_schemes, responses=read_errors)
def get_dashboard(
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    org_id = current_user.org_id
    if (
        plant_id is not None
        and current_user.role == "admin"
        and not db.scalar(select(Plant.id).where(Plant.org_id == org_id, Plant.id == plant_id))
    ):
        raise ApiException(403, "forbidden_plant", "You do not have permission to access another plant.")
    assets = org_assets(org_id).where(_scope(Asset.plant_id, plant_id))
    rules = (Rule.org_id == org_id, Rule.asset_id.in_(assets.with_only_columns(Asset.id)), valid_rule())
    users_count = int(
        db.scalar(
            select(func.count(User.id)).where(
                User.org_id == org_id, _scope(User.plant_id, plant_id), User.is_active.is_(True)
            )
        )
        or 0
    )
    plants_count = int(
        db.scalar(
            select(func.count(Plant.id)).where(
                Plant.org_id == org_id, _scope(Plant.id, plant_id), Plant.is_active.is_(True)
            )
        )
        or 0
    )
    types_count = int(
        db.scalar(
            select(func.count(AssetType.id)).where(
                AssetType.org_id == org_id,
                True if plant_id is None else AssetType.id.in_(assets.with_only_columns(Asset.asset_type_id)),
                AssetType.is_active.is_(True),
            )
        )
        or 0
    )
    docs_count = int(db.scalar(select(func.count(Document.id)).where(visible_documents(org_id, plant_id))) or 0)
    asset_counts = AssetCounts(**_group(db, Asset.status, Asset.id.in_(assets.with_only_columns(Asset.id))))
    assets_count = asset_counts.active
    orders = OrderCounts(
        **_group(
            db,
            WorkOrder.status,
            WorkOrder.org_id == org_id,
            _scope(WorkOrder.plant_id, plant_id),
            linked_record(WorkOrder),
        )
    )
    alerts = AlertCounts(
        **_group(
            db,
            Alert.tier,
            Alert.org_id == org_id,
            Alert.status == "OPEN",
            _scope(Alert.plant_id, plant_id),
            linked_record(Alert),
        )
    )
    rule_counts = _group(db, Rule.is_enabled, *rules)
    active_rules_count = rule_counts.get(True, 0)
    total_rules_count = sum(rule_counts.values())

    has_team = users_count >= 2
    has_asset_types_ready = types_count >= 1 and docs_count >= 1
    has_assets = assets_count >= 1
    has_rules = total_rules_count >= 1

    recent_entries = db.scalars(
        select(AuditLog)
        .where(AuditLog.org_id == org_id, _scope(AuditLog.plant_id, plant_id))
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(8)
    ).all()

    return {
        "is_demo": True,
        "demo_notice": "Demo data — not live plant telemetry",
        "plant_id": plant_id,
        "recent_runs": [],
        "quick_actions": [
            {"id": "asset_explorer", "label": "Asset Explorer", "route": "/assets"},
            {"id": "knowledge_hub", "label": "Knowledge Hub", "route": "/knowledge"},
            {"id": "asset_studio", "label": "Asset Studio", "route": "/studio"},
        ],
        "status_breakdown": {"assets": asset_counts, "work_orders": orders, "alerts": alerts},
        "setup": {
            "has_team": has_team,
            "has_asset_types_ready": has_asset_types_ready,
            "has_assets": has_assets,
            "has_rules": has_rules,
            "all_done": has_team and has_asset_types_ready and has_assets and has_rules,
        },
        "counts": {
            "users": users_count,
            "plants": plants_count,
            "asset_types": types_count,
            "assets": assets_count,
            "active_rules": active_rules_count,
            "documents": docs_count,
            "open_alerts": sum(alerts.model_dump().values()),
            "open_work_orders": orders.OPEN
            + orders.AUTO_APPROVED
            + orders.IN_PROGRESS
            + orders.ON_HOLD
            + orders.SUBMITTED_QA,
            "pending_approvals": orders.PENDING_APPROVAL,
        },
        "recent_activity": _activity(db, current_user.org_id, plant_id, recent_entries),
    }


@router.get("/audit-log")
def list_audit_log(
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    user_id: int | None = None,
    entity: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    stmt = select(AuditLog).where(AuditLog.org_id == current_user.org_id, _scope(AuditLog.plant_id, plant_id))
    if user_id is not None:
        stmt = stmt.where(AuditLog.user_id == user_id)
    if entity:
        stmt = stmt.where(AuditLog.entity == entity)
    if date_from is not None:
        start_dt = datetime.combine(date_from, time.min, tzinfo=timezone.utc)
        stmt = stmt.where(AuditLog.created_at >= start_dt)
    if date_to is not None:
        end_dt = datetime.combine(date_to, time.max, tzinfo=timezone.utc)
        stmt = stmt.where(AuditLog.created_at <= end_dt)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "items": _audit_rows(db, current_user.org_id, plant_id, rows),
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/command-center")
def get_command_center(
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    response: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    org_id = current_user.org_id

    # Organization admins retain visibility of org-wide administrators when filtering machines.
    user_scope = _scope(User.plant_id, plant_id)
    if current_user.role == "admin" and plant_id is not None:
        user_scope = user_scope | (User.role == "admin")
    active_users = db.scalars(
        select(User).where(User.org_id == org_id, user_scope, User.is_active.is_(True))
    ).all()
    role_counts = {"admin": 0, "plant_admin": 0, "approver": 0, "technician": 0}
    for u in active_users:
        if u.role in role_counts:
            role_counts[u.role] += 1

    plants = db.scalars(
        select(Plant).where(Plant.org_id == org_id, _scope(Plant.id, plant_id)).order_by(Plant.name.asc())
    ).all()
    plants_out = [_plant_to_out(db, p) for p in plants]
    plants_by_id = {p.id: p for p in plants}

    asset_stmt = org_assets(org_id).order_by(Asset.name.asc())
    if plant_id is not None:
        asset_stmt = asset_stmt.where(Asset.plant_id == plant_id)
    assets = db.scalars(asset_stmt).all()

    asset_types = {
        at.id: at
        for at in db.scalars(
            select(AssetType).where(AssetType.org_id == org_id)
        ).all()
    }
    parts_count_by_type: dict[int, int] = {}
    type_docs_count_by_type: dict[int, int] = {}
    for at_id in asset_types:
        parts_count_by_type[at_id] = int(
            db.scalar(select(func.count(TypePart.id)).where(TypePart.asset_type_id == at_id))
            or 0
        )
        type_docs_count_by_type[at_id] = int(
            db.scalar(
                select(func.count(Document.id)).where(
                    visible_documents(org_id, plant_id), Document.asset_type_id == at_id
                )
            )
            or 0
        )

    asset_ids = [a.id for a in assets]
    all_rules = (
        db.scalars(
            select(Rule)
            .where(valid_rule(), Rule.org_id == org_id, Rule.asset_id.in_(asset_ids))
            .order_by(Rule.updated_at.desc())
        ).all()
        if asset_ids
        else []
    )
    rules_by_asset: dict[int, list[Rule]] = {aid: [] for aid in asset_ids}
    for r in all_rules:
        rules_by_asset.setdefault(r.asset_id, []).append(r)

    machine_docs_by_asset: dict[int, int] = {}
    if asset_ids:
        for aid in asset_ids:
            machine_docs_by_asset[aid] = int(
                db.scalar(
                    select(func.count(Document.id)).where(visible_documents(org_id, plant_id), Document.asset_id == aid)
                )
                or 0
            )

    machines_out = []
    for a in assets:
        at = asset_types.get(a.asset_type_id)
        pl = plants_by_id.get(a.plant_id)
        r_list = rules_by_asset.get(a.id, [])
        em_rules = [r for r in r_list if r.response == "emergency"]
        wo_rules = [r for r in r_list if r.response == "workorder"]
        in_rules = [r for r in r_list if r.response == "inspection"]
        if response == "emergency" and not em_rules:
            continue
        if response == "workorder" and not wo_rules:
            continue
        if response == "inspection" and not in_rules:
            continue

        min_sla = min((r.sla_hours or 4 for r in em_rules), default=None)
        min_auto = min((r.auto_approve_hours or 24 for r in wo_rules), default=None)
        docs_count = type_docs_count_by_type.get(a.asset_type_id, 0) + machine_docs_by_asset.get(a.id, 0)

        machines_out.append(
            {
                "id": a.id,
                "name": a.name,
                "tag": a.tag,
                "status": a.status,
                "plant_id": a.plant_id,
                "plant_name": pl.name if pl else "",
                "plant_code": pl.code if pl else "",
                "asset_type_id": a.asset_type_id,
                "asset_type_name": at.name if at else "",
                "model_key": at.model_key if at else "fanel_mikser",
                "parts_count": parts_count_by_type.get(a.asset_type_id, 0),
                "docs_count": docs_count,
                "emergency_count": len(em_rules),
                "min_sla_hours": min_sla,
                "workorder_count": len(wo_rules),
                "min_auto_approve_hours": min_auto,
                "inspection_count": len(in_rules),
            }
        )

    filtered_rules = [
        r for r in all_rules if not response or r.response == response
    ]
    rules_out = []
    for r in filtered_rules:
        ro = _rule_to_out(db, r).model_dump()
        asset_obj = next((a for a in assets if a.id == r.asset_id), None)
        ro["plant_id"] = asset_obj.plant_id if asset_obj else None
        ro["plant_name"] = plants_by_id[asset_obj.plant_id].name if asset_obj and asset_obj.plant_id in plants_by_id else ""
        rules_out.append(ro)

    total_docs_in_scope = int(
        db.scalar(select(func.count(Document.id)).where(visible_documents(org_id, plant_id))) or 0
    )

    recent_entries = db.scalars(
        select(AuditLog)
        .where(AuditLog.org_id == org_id, _scope(AuditLog.plant_id, plant_id))
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(15)
    ).all()

    return {
        "role_counts": role_counts,
        "plants": plants_out,
        "machines": machines_out,
        "rules": rules_out,
        "total_documents": total_docs_in_scope,
        "recent_activity": _audit_rows(db, current_user.org_id, plant_id, recent_entries),
    }
