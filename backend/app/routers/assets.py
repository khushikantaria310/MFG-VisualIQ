from fastapi import APIRouter, Depends, Query
from fastapi.security import APIKeyCookie, HTTPBearer
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, contains_eager, selectinload

from app.audit import write_audit
from app.components import build_component_tree
from app.config import get_settings
from app.database import get_db
from app.errors import ApiException
from app.models import (
    Alert,
    WorkOrder,
    TelemetryStream,
    Asset,
    AssetType,
    Document,
    Plant,
    Rule,
    TypeMetric,
    TypePart,
    User,
)
from app.quotas import check_asset_quota
from app.routers.asset_types import _doc_to_out
from app.routers.rules import serialize_rule
from app.schemas import (
    AssetCreate,
    AssetDetailOut,
    AssetError,
    AssetOut,
    AssetPage,
    AssetStatus,
    AssetUpdate,
    ComponentDetailOut,
    ComponentListOut,
    ComponentOut,
    TypeMetricOut,
    TypePartOut,
)
from app.security import require_manager, require_any_role, resolve_scoped_plant_id, enforce_plant_scope, scoped_asset

router = APIRouter(prefix="/assets", tags=["assets"])



# Advertise both transports. get_current_user remains the verifier for either.
auth_schemes = [
    Depends(APIKeyCookie(name=get_settings().AUTH_COOKIE_NAME, auto_error=False)),
    Depends(HTTPBearer(auto_error=False)),
]
read_errors = {code: {"model": AssetError} for code in (401, 403, 422, 500)}
item_errors = {**read_errors, 404: {"model": AssetError}}


def _assets(org_id: int):
    return (
        select(Asset)
        .join(Asset.asset_type)
        .join(Asset.plant)
        .where(Asset.org_id == org_id, AssetType.org_id == org_id, Plant.org_id == org_id)
        .options(contains_eager(Asset.asset_type), contains_eager(Asset.plant))
    )


def _scoped_asset(
    asset_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_any_role)
) -> Asset:
    return scoped_asset(db, current_user, asset_id)


def _rule_filter():
    return and_(
        Rule.org_id == Asset.org_id,
        Rule.asset_id == Asset.id,
        or_(
            Rule.type_part_id.is_(None),
            select(TypePart.id)
            .where(TypePart.id == Rule.type_part_id, TypePart.asset_type_id == Asset.asset_type_id)
            .correlate(Asset, Rule)
            .exists(),
        ),
    )


def _asset_to_out(db: Session, asset: Asset, rules_count: int | None = None) -> AssetOut:
    at, plant = asset.asset_type, asset.plant
    if at.org_id != asset.org_id or plant.org_id != asset.org_id:
        raise ApiException(status_code=404, code="not_found", message="Asset not found.")
    if rules_count is None:
        rules_count = db.scalar(select(func.count(Rule.id)).join(Asset, _rule_filter()).where(Asset.id == asset.id))
    return AssetOut(
        id=asset.id,
        org_id=asset.org_id,
        asset_type_id=asset.asset_type_id,
        asset_type_name=at.name,
        asset_type_code=at.code,
        model_key=at.model_key,
        model_url=at.model_url,
        model=(at.manifest_json or {}).get("name"),
        location=plant.location,
        manufacturer=None,
        is_demo=asset.is_demo,
        geometry_is_illustrative=at.geometry_is_illustrative,
        plant_id=asset.plant_id,
        plant_name=plant.name,
        plant_code=plant.code,
        name=asset.name,
        tag=asset.tag,
        serial_no=asset.serial_no,
        installed_on=asset.installed_on,
        status=asset.status,
        notes=asset.notes,
        created_at=asset.created_at,
        rules_count=rules_count,
    )


def _parts(db: Session, asset: Asset):
    return db.scalars(select(TypePart).where(TypePart.asset_type_id == asset.asset_type_id).order_by(TypePart.id)).all()


def _linked(db: Session, asset: Asset, parts, metrics, component: TypePart | None = None):
    parts_by_id = {p.id: p for p in parts}
    metrics_by_key = {m.key: m for m in metrics}
    rules = (
        select(Rule)
        .join(Asset, _rule_filter())
        .where(Asset.id == asset.id)
        .options(selectinload(Rule.conditions))
        .order_by(Rule.updated_at.desc(), Rule.id)
    )
    catalog = and_(
        Document.asset_type_id == asset.asset_type_id,
        Document.asset_id.is_(None),
        Document.plant_id.is_(None),
        or_(Document.type_part_id.is_(None), Document.type_part_id.in_(parts_by_id)),
    )
    machine = and_(
        Document.asset_id == asset.id,
        Document.asset_type_id.is_(None),
        Document.plant_id.is_(None),
        Document.type_part_id.is_(None),
    )
    plant = and_(
        Document.plant_id == asset.plant_id,
        Document.asset_type_id.is_(None),
        Document.asset_id.is_(None),
        Document.type_part_id.is_(None),
    )
    docs = select(Document).where(Document.org_id == asset.org_id).order_by(Document.uploaded_at.desc(), Document.id)
    if component is not None:
        rules = rules.where(Rule.type_part_id == component.id)
        docs = docs.where(catalog, Document.type_part_id == component.id)
    else:
        docs = docs.where(or_(catalog, machine, plant))
    documents = db.scalars(docs).all()
    uploader_ids = {doc.uploaded_by for doc in documents if doc.uploaded_by is not None}
    users = (
        {u.id: u for u in db.scalars(select(User).where(User.org_id == asset.org_id, User.id.in_(uploader_ids)))}
        if uploader_ids
        else {}
    )
    groups = {"documents": [], "plant_documents": [], "machine_documents": []}
    for doc in documents:
        out = _doc_to_out(doc, parts_by_id, users)
        if doc.uploaded_by not in users:
            out.uploaded_by = None
        if doc.plant_id is not None:
            out.scope = "plant"
            groups["plant_documents"].append(out)
        elif doc.asset_id is not None:
            out.scope = "asset"
            groups["machine_documents"].append(out)
        else:
            groups["documents"].append(out)
    linked_rules = [
        serialize_rule(r, asset, parts_by_id.get(r.type_part_id), metrics_by_key) for r in db.scalars(rules)
    ]
    return linked_rules, groups


def _asset_to_detail(db: Session, asset: Asset) -> AssetDetailOut:
    parts = _parts(db, asset)
    metrics = db.scalars(
        select(TypeMetric).where(TypeMetric.asset_type_id == asset.asset_type_id).order_by(TypeMetric.id)
    ).all()
    rules, groups = _linked(db, asset, parts, metrics)
    return AssetDetailOut(
        **_asset_to_out(db, asset, len(rules)).model_dump(),
        rated_specs=asset.rated_specs,
        parts=[TypePartOut.model_validate(p) for p in parts],
        metrics=[TypeMetricOut.model_validate(m) for m in metrics],
        rules=rules,
        **groups,
    )


@router.get("/check-tag", dependencies=[Depends(resolve_scoped_plant_id)])
def check_asset_tag(
    tag: str = Query(min_length=1),
    exclude_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    normalized = tag.strip().upper()
    stmt = select(Asset).where(Asset.org_id == current_user.org_id, Asset.tag == normalized)
    if exclude_id is not None:
        scoped_asset(db, current_user, exclude_id)
        stmt = stmt.where(Asset.id != exclude_id)
    # Tags are organization-unique. Never load or return the conflicting asset.
    taken = db.scalar(select(stmt.exists()))
    return {"available": not taken, "tag": normalized}


@router.get("", response_model=AssetPage, dependencies=auth_schemes, responses=read_errors)
def list_assets(
    q: str | None = None,
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    model_key: str | None = None,
    asset_type_id: int | None = None,
    status: AssetStatus | None = None,
    sort: str = "created_at",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    stmt = _assets(current_user.org_id)
    if model_key is not None:
        stmt = stmt.where(AssetType.model_key == model_key)
    if q and q.strip():
        term = q.strip()
        stmt = stmt.where(
            or_(
                Asset.name.icontains(term, autoescape=True),
                Asset.tag.icontains(term, autoescape=True),
                Asset.serial_no.icontains(term, autoescape=True),
            )
        )
    if plant_id is not None:
        stmt = stmt.where(Asset.plant_id == plant_id)
    if asset_type_id is not None:
        stmt = stmt.where(Asset.asset_type_id == asset_type_id)
    if status in ("active", "inactive"):
        stmt = stmt.where(Asset.status == status)

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    order_col = Asset.name.asc() if sort == "name" else Asset.created_at.desc()
    count = select(func.count(Rule.id)).where(_rule_filter()).correlate(Asset).scalar_subquery()
    rows = db.execute(
        stmt.add_columns(count).order_by(order_col, Asset.id).offset((page - 1) * page_size).limit(page_size)
    )
    return {
        "items": [_asset_to_out(db, a, n) for a, n in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def _flush_tag(db: Session, asset: Asset) -> None:
    # The database is authoritative when two registrations pass check-tag together.
    org_id, tag = asset.org_id, asset.tag
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        if db.scalar(select(Asset.id).where(Asset.org_id == org_id, Asset.tag == tag)):
            raise ApiException(409, "duplicate_tag", "Asset tag already in use.",
                               fields={"tag": "Asset tag must be unique."}) from exc
        raise


@router.post("", response_model=AssetDetailOut, status_code=201)
def create_asset(
    body: AssetCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> AssetDetailOut:
    enforce_plant_scope(current_user, body.plant_id)
    check_asset_quota(db, current_user.org_id)

    at = db.scalar(select(AssetType).where(AssetType.id == body.asset_type_id, AssetType.org_id == current_user.org_id))
    if at is None or not at.is_active:
        raise ApiException(
            status_code=400,
            code="invalid_asset_type",
            message="Choose an active asset type.",
            fields={"asset_type_id": "Select an active asset type."},
        )

    plant = db.scalar(select(Plant).where(Plant.id == body.plant_id, Plant.org_id == current_user.org_id))
    if plant is None or not plant.is_active:
        raise ApiException(
            status_code=400,
            code="invalid_plant",
            message="Choose an active plant.",
            fields={"plant_id": "Select an active plant."},
        )

    tag = body.tag.strip().upper()
    if db.scalar(select(Asset).where(Asset.org_id == current_user.org_id, Asset.tag == tag)) is not None:
        raise ApiException(
            status_code=409,
            code="duplicate_tag",
            message="An asset with this tag already exists.",
            fields={"tag": "Asset tag must be unique."},
        )

    asset = Asset(
        org_id=current_user.org_id,
        asset_type_id=at.id,
        plant_id=plant.id,
        name=body.name.strip(),
        tag=tag,
        serial_no=body.serial_no.strip() if body.serial_no else None,
        installed_on=body.installed_on,
        status="active",
        notes=body.notes.strip() if body.notes else None,
    )
    db.add(asset)
    _flush_tag(db, asset)
    write_audit(
        db,
        org_id=current_user.org_id,
        user_id=current_user.id,
        plant_id=asset.plant_id,
        action="create",
        entity="asset",
        entity_id=asset.id,
        summary=f"Created asset {asset.name} ({asset.tag}) in {plant.name}.",
    )
    db.commit()
    db.refresh(asset)
    return _asset_to_detail(db, asset)


@router.get("/{asset_id}", response_model=AssetDetailOut, dependencies=auth_schemes, responses=item_errors)
def get_asset(asset: Asset = Depends(_scoped_asset), db: Session = Depends(get_db)) -> AssetDetailOut:
    return _asset_to_detail(db, asset)


@router.get("/{asset_id}/components", response_model=ComponentListOut, dependencies=auth_schemes, responses=item_errors)
def list_components(asset: Asset = Depends(_scoped_asset), db: Session = Depends(get_db)):
    items = [ComponentOut.model_validate(part) for part in _parts(db, asset)]
    try:
        tree = build_component_tree(items)
    except ValueError as exc:
        raise ApiException(status_code=500, code="internal_error", message="An unexpected error occurred.") from exc
    return ComponentListOut(
        asset_id=asset.id,
        model_key=asset.asset_type.model_key,
        is_demo=asset.is_demo,
        geometry_is_illustrative=asset.asset_type.geometry_is_illustrative,
        items=items,
        tree=tree,
    )


@router.get(
    "/{asset_id}/components/{component_id}",
    response_model=ComponentDetailOut,
    dependencies=auth_schemes,
    responses=item_errors,
)
def get_component(component_id: str, asset: Asset = Depends(_scoped_asset), db: Session = Depends(get_db)):
    part = db.scalar(
        select(TypePart).where(TypePart.asset_type_id == asset.asset_type_id, TypePart.component_id == component_id)
    )
    if part is None:
        raise ApiException(status_code=404, code="not_found", message="Component not found.")
    rules, groups = _linked(db, asset, [part], asset.asset_type.metrics, part)
    return ComponentDetailOut(
        **ComponentOut.model_validate(part).model_dump(),
        asset_id=asset.id,
        asset_name=asset.name,
        asset_tag=asset.tag,
        model_key=asset.asset_type.model_key,
        is_demo=asset.is_demo,
        geometry_is_illustrative=asset.asset_type.geometry_is_illustrative,
        rules=rules,
        documents=groups["documents"],
    )


@router.patch("/{asset_id}", response_model=AssetDetailOut)
def update_asset(
    asset_id: int,
    body: AssetUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> AssetDetailOut:
    asset = scoped_asset(db, current_user, asset_id)

    if body.plant_id is not None:
        enforce_plant_scope(current_user, body.plant_id)
        plant = db.scalar(select(Plant).where(Plant.id == body.plant_id, Plant.org_id == current_user.org_id))
        if plant is None or not plant.is_active:
            raise ApiException(
                status_code=400,
                code="invalid_plant",
                message="Choose an active plant.",
                fields={"plant_id": "Select an active plant."},
            )
        if asset.plant_id != plant.id and any(
            db.scalar(select(model.id).where(model.asset_id == asset.id).limit(1))
            for model in (Rule, Document, Alert, WorkOrder, TelemetryStream)
        ):
            raise ApiException(409, "in_use", "This asset has plant-specific records and cannot be transferred.")
        asset.plant_id = plant.id

    if body.tag is not None:
        tag = body.tag.strip().upper()
        dup = db.scalar(
            select(Asset).where(
                Asset.org_id == current_user.org_id,
                Asset.tag == tag,
                Asset.id != asset_id,
            )
        )
        if dup is not None:
            raise ApiException(
                status_code=409,
                code="duplicate_tag",
                message="Another asset already uses this tag.",
                fields={"tag": "Asset tag must be unique."},
            )
        asset.tag = tag

    if body.name is not None:
        asset.name = body.name.strip()
    if body.serial_no is not None:
        asset.serial_no = body.serial_no.strip() or None
    if "installed_on" in body.model_fields_set:
        asset.installed_on = body.installed_on
    if body.notes is not None:
        asset.notes = body.notes.strip() or None
    _flush_tag(db, asset)

    write_audit(
        db,
        org_id=current_user.org_id,
        user_id=current_user.id,
        plant_id=asset.plant_id,
        action="update",
        entity="asset",
        entity_id=asset.id,
        summary=f"Updated asset {asset.name} ({asset.tag}).",
    )
    db.commit()
    db.refresh(asset)
    return _asset_to_detail(db, asset)


@router.post("/{asset_id}/deactivate", response_model=AssetDetailOut)
def deactivate_asset(
    asset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> AssetDetailOut:
    asset = scoped_asset(db, current_user, asset_id)

    asset.status = "inactive"
    write_audit(
        db,
        org_id=current_user.org_id,
        user_id=current_user.id,
        plant_id=asset.plant_id,
        action="deactivate",
        entity="asset",
        entity_id=asset.id,
        summary=f"Deactivated asset {asset.name} ({asset.tag}).",
    )
    db.commit()
    db.refresh(asset)
    return _asset_to_detail(db, asset)


@router.post("/{asset_id}/reactivate", response_model=AssetDetailOut)
def reactivate_asset(
    asset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> AssetDetailOut:
    asset = scoped_asset(db, current_user, asset_id)

    if asset.status != "active":
        if not asset.plant.is_active or not asset.asset_type.is_active:
            raise ApiException(409, "inactive_parent", "Reactivate the plant and machine type first.")
        check_asset_quota(db, current_user.org_id)

    asset.status = "active"
    write_audit(
        db,
        org_id=current_user.org_id,
        user_id=current_user.id,
        plant_id=asset.plant_id,
        action="reactivate",
        entity="asset",
        entity_id=asset.id,
        summary=f"Reactivated asset {asset.name} ({asset.tag}).",
    )
    db.commit()
    db.refresh(asset)
    return _asset_to_detail(db, asset)
