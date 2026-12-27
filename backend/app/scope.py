"""Relationship checks shared by scoped queries, including nested responses."""

from sqlalchemy import and_, or_, select

from app.models import Alert, Asset, AssetType, Document, Plant, Rule, RuleCondition, TypeMetric, TypePart, WorkOrder
from app.security import org_assets


def valid_rule():
    metric = (
        select(TypeMetric.id)
        .join(Asset, Asset.asset_type_id == TypeMetric.asset_type_id)
        .where(Asset.id == Rule.asset_id, TypeMetric.key == RuleCondition.metric_key)
        .correlate(Rule, RuleCondition)
        .exists()
    )
    return ~Rule.conditions.any(~metric) & Rule.asset.has(
        and_(
            Asset.org_id == Rule.org_id,
            or_(
                Rule.type_part_id.is_(None),
                Asset.asset_type_id
                == select(TypePart.asset_type_id)
                .where(TypePart.id == Rule.type_part_id)
                .correlate(Rule)
                .scalar_subquery(),
            ),
        )
    )


def linked_record(model):
    """An alert or work order must agree with its parent asset and any linked rule or part."""
    asset_link = model.asset.has(
        and_(
            Asset.org_id == model.org_id,
            Asset.plant_id == model.plant_id,
            Asset.plant.has(Plant.org_id == Asset.org_id),
            Asset.asset_type.has(AssetType.org_id == Asset.org_id),
            or_(
                model.type_part_id.is_(None),
                Asset.asset_type_id
                == select(TypePart.asset_type_id)
                .where(TypePart.id == model.type_part_id)
                .correlate(model)
                .scalar_subquery(),
            ),
        )
    )
    rule_link = or_(
        model.rule_id.is_(None), model.rule.has(and_(Rule.asset_id == model.asset_id, Rule.org_id == model.org_id))
    )
    if model is WorkOrder:
        alert_link = or_(
            WorkOrder.alert_id.is_(None),
            select(Alert.id)
            .where(
                Alert.id == WorkOrder.alert_id,
                Alert.org_id == WorkOrder.org_id,
                Alert.plant_id == WorkOrder.plant_id,
                Alert.asset_id == WorkOrder.asset_id,
            )
            .correlate(WorkOrder)
            .exists(),
        )
        return and_(asset_link, rule_link, alert_link)
    return and_(asset_link, rule_link)


def visible_documents(org_id: int, plant_id: int | None = None):
    """Require exactly one valid document owner. Catalog documents are shared across plants."""
    assets = org_assets(org_id).with_only_columns(Asset.id)
    plants = select(Plant.id).where(Plant.org_id == org_id)
    if plant_id is not None:
        assets = assets.where(Asset.plant_id == plant_id)
        plants = plants.where(Plant.id == plant_id)
    catalog = and_(
        Document.plant_id.is_(None),
        Document.asset_id.is_(None),
        Document.asset_type_id.in_(select(AssetType.id).where(AssetType.org_id == org_id)),
        or_(
            Document.type_part_id.is_(None),
            select(TypePart.id)
            .where(TypePart.id == Document.type_part_id, TypePart.asset_type_id == Document.asset_type_id)
            .correlate(Document)
            .exists(),
        ),
    )
    local = and_(
        Document.asset_type_id.is_(None),
        Document.type_part_id.is_(None),
        or_(
            and_(Document.plant_id.in_(plants), Document.asset_id.is_(None)),
            and_(Document.asset_id.in_(assets), Document.plant_id.is_(None)),
        ),
    )
    return and_(Document.org_id == org_id, or_(catalog, local))
