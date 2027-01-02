from typing import Literal

from fastapi import APIRouter, Header, Depends, Query, UploadFile, File
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from app.database import get_db
from app.errors import ApiException
from app.routers.assets import auth_schemes, item_errors
from app.models import User, WorkOrder, AuditLog
from app.scope import linked_record
from app.security import require_any_role, require_roles, require_approver, resolve_scoped_plant_id
from app.work_orders.schemas import DraftCreate, DraftPatch, Comment, Reject, OrderOut, OrderPage, HistoryEntry, Status
from app.work_orders.service import _get_wo_scoped, _wo_to_dict, claim, decide, draft_access, set_draft, save
from app.work_orders.evidence import attach

router = APIRouter(
    prefix="/work-orders",
    tags=["work orders"],
    dependencies=auth_schemes,
    responses={**item_errors, 400: item_errors[422]},
)
author = require_roles("plant_admin", "technician")


@router.get("", response_model=OrderPage)
def orders(
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    status: Status | None = None,
    queue: Literal["assigned", "available", "history"] | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    user: User = Depends(require_any_role),
):
    stmt = select(WorkOrder).where(WorkOrder.org_id == user.org_id, linked_record(WorkOrder))
    if plant_id is not None:
        stmt = stmt.where(WorkOrder.plant_id == plant_id)
    # Apply queue membership before pagination. Match /technician/workspace including approval guards.
    if queue in {"assigned", "available"}:
        if user.role != "technician":
            raise ApiException(403, "forbidden", "Technician queue only.")
        stmt = stmt.where(WorkOrder.status.in_(["OPEN", "AUTO_APPROVED", "IN_PROGRESS", "ON_HOLD", "SUBMITTED_QA"]))
        if queue == "assigned":
            stmt = stmt.where(WorkOrder.assigned_tech_id == user.id)
        else:
            stmt = stmt.where(
                WorkOrder.assigned_tech_id.is_(None), WorkOrder.status != "SUBMITTED_QA",
                WorkOrder.approved_at.is_not(None) |
                ((WorkOrder.source != "manual") & (WorkOrder.tier != "WARNING_24H_AUTO"))
            )
    elif queue == "history":
        stmt = stmt.where(WorkOrder.status.in_(["CLOSED", "DISMISSED"]))
    if status:
        stmt = stmt.where(WorkOrder.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(
        stmt.order_by(WorkOrder.created_at.desc(), WorkOrder.id.desc()).offset((page - 1) * page_size).limit(page_size)
    )
    return dict(items=[_wo_to_dict(db, w) for w in rows], total=total, page=page, page_size=page_size)


@router.get("/{id}", response_model=OrderOut)
def detail(id: int, db: Session = Depends(get_db), user: User = Depends(require_any_role)):
    return _wo_to_dict(db, _get_wo_scoped(db, user, id))


@router.get("/{id}/history", response_model=list[HistoryEntry])
def history(id: int, db: Session = Depends(get_db), user: User = Depends(require_any_role)):
    wo = _get_wo_scoped(db, user, id)
    entries = db.scalars(
        select(AuditLog)
        .where(
            AuditLog.org_id == wo.org_id,
            AuditLog.plant_id == wo.plant_id,
            AuditLog.entity == "work_order",
            AuditLog.entity_id == id,
        )
        .order_by(AuditLog.created_at, AuditLog.id)
    ).all()
    actors = set(
        db.scalars(
            select(User.id).where(
                User.org_id == wo.org_id,
                User.plant_id == wo.plant_id,
                User.id.in_([entry.user_id for entry in entries]),
            )
        )
    )
    return [
        dict(
            id=e.id,
            user_id=e.user_id if e.user_id in actors else None,
            action=e.action,
            created_at=OrderOut.utc(e.created_at),
            summary=f"Work order #{id}: {e.action}.",
            details_json={
                k: v
                for k, v in (e.details_json or {}).items()
                if k
                in {
                    "previous_status",
                    "new_status",
                    "reason",
                    "notes",
                    "comments",
                    "evidence_count",
                    "tier",
                    "sla_hours",
                    "auto_approve_hours",
                }
                and isinstance(v, (int, str))
            },
        )
        for e in entries
    ]


@router.post("", response_model=OrderOut, status_code=201)
def create(body: DraftCreate, db: Session = Depends(get_db), user: User = Depends(author)):
    wo = WorkOrder(source="manual", tier="INSPECTION_ALERT", status="DRAFT", created_by=user.id, evidence_urls=[])
    set_draft(db, user, wo, body)
    return save(db, wo, user, "create", None, comments=wo.comments)


@router.patch("/{id}", response_model=OrderOut)
def edit(id: int, body: DraftPatch, db: Session = Depends(get_db), user: User = Depends(author)):
    wo = _get_wo_scoped(db, user, id, lock=True)
    draft_access(wo, user)
    set_draft(db, user, wo, body)
    return save(db, wo, user, "edit", wo.status, comments=body.comments)


@router.post("/{id}/submit", response_model=OrderOut)
def submit(id: int, db: Session = Depends(get_db), user: User = Depends(author)):
    wo = _get_wo_scoped(db, user, id, lock=True)
    draft_access(wo, user)
    wo.status = "PENDING_APPROVAL"
    return save(db, wo, user, "submit", "DRAFT")


@router.post("/{id}/approve", response_model=OrderOut, responses={409: item_errors[422]})
def approve(
    id: int, expected_status: Status | None = Header(None), body: Comment | None = None, db: Session = Depends(get_db), user: User = Depends(require_approver)
):
    return decide(db, user, id, "approve", comments=body.comments if body else None, expected_status=expected_status)


@router.post("/{id}/reject", response_model=OrderOut, responses={409: item_errors[422]})
def reject(id: int, body: Reject, expected_status: Status | None = Header(None), db: Session = Depends(get_db), user: User = Depends(require_approver)):
    return decide(db, user, id, "reject", reason=body.reason, comments=body.comments, expected_status=expected_status)


@router.post("/{id}/evidence", response_model=OrderOut)
def evidence(id: int, files: list[UploadFile] = File(...), db: Session = Depends(get_db), user: User = Depends(author)):
    wo = _get_wo_scoped(db, user, id, lock=True)
    if wo.status == "DRAFT":
        draft_access(wo, user)
    else:
        claim(wo, user, "evidence")
    return attach(db, wo, user, files, "evidence", wo.status)
