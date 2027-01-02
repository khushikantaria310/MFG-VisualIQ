"""One set of transition rules for workspace and canonical routes."""

from datetime import timedelta
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import write_audit
from app.errors import ApiException
from app.models import Asset, AssetType, Plant, TypePart, User, WorkOrder, Alert, utcnow
from app.scope import linked_record
from app.security import enforce_plant_scope, scoped_asset
from app.work_orders import hooks
from app.work_orders.schemas import OrderOut
from app.ws_manager import ws_manager


def reserve_write(db):
    # SQLite ignores FOR UPDATE. Acquire its writer reservation before reading state.
    if db.get_bind().dialect.name == "sqlite":
        db.connection().exec_driver_sql("UPDATE work_orders SET id=id WHERE 0")


def _wo_to_dict(db: Session, wo: WorkOrder) -> dict:
    asset = db.scalar(select(Asset).where(Asset.id == wo.asset_id))
    plant = db.scalar(select(Plant).where(Plant.id == wo.plant_id))
    at = db.scalar(select(AssetType).where(AssetType.id == asset.asset_type_id)) if asset else None
    part = db.scalar(select(TypePart).where(TypePart.id == wo.type_part_id)) if wo.type_part_id else None
    tech = (
        db.scalar(
            select(User).where(User.org_id == wo.org_id, User.plant_id == wo.plant_id, User.id == wo.assigned_tech_id)
        )
        if wo.assigned_tech_id
        else None
    )
    approver = (
        db.scalar(select(User).where(User.org_id == wo.org_id, User.plant_id == wo.plant_id, User.id == wo.approved_by))
        if wo.approved_by
        else None
    )
    actors = {
        u.id
        for u in db.scalars(
            select(User).where(
                User.org_id == wo.org_id, User.plant_id == wo.plant_id, User.id.in_([wo.created_by, wo.closed_by])
            )
        )
    }
    return OrderOut.model_validate(
        {
            "source": wo.source,
            "created_by": wo.created_by if wo.created_by in actors else None,
            "closed_by": wo.closed_by if wo.closed_by in actors else None,
            "comments": wo.comments,
            "missing_info": wo.missing_info,
            "safety_notes": wo.safety_notes,
            "qa_notes": wo.qa_notes,
            "rejection_reason": wo.rejection_reason,
            "id": wo.id,
            "org_id": wo.org_id,
            "plant_id": wo.plant_id,
            "plant_name": plant.name if plant else "",
            "asset_id": wo.asset_id,
            "asset_name": asset.name if asset else "",
            "asset_tag": asset.tag if asset else "",
            "model_key": at.model_key if at else "chlf_12_20",
            "asset_type_name": at.name if at else "",
            "type_part_id": wo.type_part_id,
            "part_label": part.label if part else None,
            "component_id": part.component_id if part else None,
            "rule_id": wo.rule_id,
            "alert_id": wo.alert_id,
            "tier": wo.tier,
            "status": wo.status,
            "title": wo.title,
            "description": wo.description,
            "sla_deadline": wo.sla_deadline,
            "auto_approve_at": wo.auto_approve_at,
            "assigned_tech_id": tech.id if tech else None,
            "assigned_tech_name": tech.full_name if tech else None,
            "approved_by": approver.id if approver else None,
            "approved_by_name": approver.full_name if approver else None,
            "approved_at": wo.approved_at,
            "closed_at": wo.closed_at,
            "hold_reason": wo.hold_reason,
            "evidence_urls": wo.evidence_urls or [],
            "repair_notes": wo.repair_notes,
            "ai_summary": wo.ai_summary,
            "ai_compliance_summary": wo.ai_compliance_summary,
            "created_at": wo.created_at,
            "updated_at": wo.updated_at,
        }
    ).model_dump()


def _get_wo_scoped(db: Session, current_user: User, wo_id: int, *, lock=False) -> WorkOrder:
    if lock:
        reserve_write(db)
    wo = db.scalar(
        (select(WorkOrder).with_for_update().execution_options(populate_existing=True) if lock else select(WorkOrder))
        .where(linked_record(WorkOrder))
        .where(WorkOrder.id == wo_id, WorkOrder.org_id == current_user.org_id)
    )
    if wo is None:
        raise ApiException(status_code=404, code="not_found", message="Work order not found.")
    enforce_plant_scope(current_user, wo.plant_id)
    return wo


def invalid(wo):
    raise ApiException(400, "invalid_transition", f"Action not allowed in status '{wo.status}'.")


def draft_access(wo, user):
    if wo.status != "DRAFT":
        invalid(wo)
    if user.role != "plant_admin" and (user.role != "technician" or wo.created_by != user.id):
        raise ApiException(403, "forbidden", "Only the creator or plant administrator can manage this draft.")


def set_draft(db, user, wo, body):
    fields = body.model_dump(exclude_unset=True)
    asset = scoped_asset(db, user, fields.get("asset_id", wo.asset_id))
    part = fields.get("type_part_id", wo.type_part_id)
    if part is not None and not db.scalar(
        select(TypePart.id).where(TypePart.id == part, TypePart.asset_type_id == asset.asset_type_id)
    ):
        raise ApiException(422, "invalid_part", "Part does not belong to this asset type.")
    if "evidence_urls" in fields and fields["evidence_urls"] != (wo.evidence_urls or []):
        raise ApiException(422, "invalid_evidence", "Upload evidence directly to this order.")
    if wo.evidence_urls and asset.id != wo.asset_id:
        raise ApiException(422, "invalid_evidence", "Evidence is already linked to this asset.")
    wo.org_id, wo.plant_id = asset.org_id, asset.plant_id
    for name, value in fields.items():
        setattr(wo, name, value)


def save(db, wo, user, action, previous, **details):
    wo.updated_at = utcnow()
    db.add(wo)
    db.flush()
    write_audit(
        db,
        org_id=wo.org_id,
        plant_id=wo.plant_id,
        user_id=user.id,
        action=action,
        entity="work_order",
        entity_id=wo.id,
        summary=f"Work order #{wo.id}: {action}.",
        details_json={"previous_status": previous, "new_status": wo.status, **details},
    )
    result = _wo_to_dict(db, wo)
    db.commit()
    payload = {k: result[k] for k in ("id", "asset_id", "status", "title")}
    if previous is None:
        payload["tier"] = wo.tier
    ws_manager.broadcast_sync(
        "work_order_created" if previous is None else "work_order_updated",
        payload,
        org_id=wo.org_id,
        plant_id=wo.plant_id,
    )
    return result


def needs_approval(wo):
    return (wo.source == "manual" or wo.tier == "WARNING_24H_AUTO") and wo.approved_at is None


def decide(db, user, wo_id, action, *, reason=None, notes=None, comments=None, expected_status=None):
    wo = _get_wo_scoped(db, user, wo_id, lock=True)
    previous = wo.status
    if expected_status is not None and previous != expected_status:
        raise ApiException(409, "stale_order", "This order changed since you opened it. Review its current state.")
    if previous in {"CLOSED", "DISMISSED"}:
        invalid(wo)
    now = utcnow()
    if action == "approve":
        if previous not in {"PENDING_APPROVAL", "ON_HOLD"}:
            invalid(wo)
        wo.status = "OPEN"
        wo.approved_by, wo.approved_at = user.id, now
        wo.sla_deadline = wo.sla_deadline or now + timedelta(hours=24)
        wo.hold_reason = None
    elif action == "hold":
        if previous == "ON_HOLD":
            invalid(wo)
        wo.status, wo.hold_reason = "ON_HOLD", reason
    elif action in {"dismiss", "reject"}:
        wo.status = "DISMISSED"
        wo.rejection_reason = reason
    elif action == "qa_close":
        if previous not in {"SUBMITTED_QA", "IN_PROGRESS", "OPEN", "AUTO_APPROVED"} or needs_approval(wo):
            invalid(wo)
        wo.status, wo.closed_by, wo.closed_at = "CLOSED", user.id, now
        wo.qa_notes = notes
        if not wo.ai_compliance_summary:
            wo.ai_compliance_summary = hooks.summarize_repair_compliance(db, wo)
        hooks.auto_embed_closed_work_order(db, wo)
    else:
        invalid(wo)
    if comments is not None:
        wo.comments = comments
    if wo.alert_id and wo.status in {"CLOSED", "DISMISSED"}:
        alert = db.scalar(
            select(Alert)
            .where(
                linked_record(Alert),
                Alert.id == wo.alert_id,
                Alert.org_id == wo.org_id,
                Alert.plant_id == wo.plant_id,
                Alert.asset_id == wo.asset_id,
            )
            .with_for_update()
        )
        if alert and alert.status in {"OPEN", "RAISED_WO"}:
            alert.status = "ACKNOWLEDGED" if wo.status == "CLOSED" else "DISMISSED"
            alert.acknowledged_by, alert.acknowledged_at = user.id, now
    return save(db, wo, user, action, previous, reason=reason, notes=notes, comments=comments)


def claim(wo, user, action):
    if user.role != "technician" or wo.assigned_tech_id not in (None, user.id):
        raise ApiException(403, "forbidden", "Only the assigned technician can modify this order.")
    allowed = {"OPEN", "AUTO_APPROVED", "ON_HOLD"}
    if action != "start":
        allowed.add("IN_PROGRESS")
    if wo.status not in allowed or needs_approval(wo):
        invalid(wo)
    wo.assigned_tech_id = user.id
