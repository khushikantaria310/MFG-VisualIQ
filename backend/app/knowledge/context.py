"""Shared scoped asset/component context resolution for knowledge and Copilot."""

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.errors import ApiException
from app.models import Asset, AssetType, Plant, TypePart, User
from app.security import scoped_asset


@dataclass
class KnowledgeContext:
    plant_id: int | None = None
    asset: Asset | None = None
    part: TypePart | None = None


def resolve_knowledge_context(
    db: Session,
    current_user: User,
    *,
    plant_id: int | None = None,
    asset_id: int | None = None,
    type_part_id: int | None = None,
    component_id: str | None = None,
) -> KnowledgeContext:
    """Validate and resolve optional asset/component context within the caller's scope."""
    if (
        plant_id is not None
        and current_user.role == "admin"
        and not db.scalar(select(Plant.id).where(Plant.org_id == current_user.org_id, Plant.id == plant_id))
    ):
        raise ApiException(403, "forbidden_plant", "You do not have permission to access another plant.")

    asset = scoped_asset(db, current_user, asset_id) if asset_id is not None else None
    if asset is not None and plant_id is not None and asset.plant_id != plant_id:
        raise ApiException(404, "not_found", "Asset not found.")

    if component_id is not None and asset is None and type_part_id is None:
        raise ApiException(
            422,
            "validation_error",
            "component_id requires asset_id.",
            fields={"component_id": "Provide asset_id when searching by component_id."},
        )

    part: TypePart | None = None
    if type_part_id is not None:
        part = db.scalar(
            select(TypePart)
            .join(AssetType, TypePart.asset_type_id == AssetType.id)
            .where(TypePart.id == type_part_id, AssetType.org_id == current_user.org_id)
        )
        if part is None:
            raise ApiException(404, "not_found", "Component not found.")
        if asset is not None and part.asset_type_id != asset.asset_type_id:
            raise ApiException(
                422,
                "validation_error",
                "Component does not belong to this asset type.",
                fields={"type_part_id": "Select a component of the asset's type."},
            )
        if component_id is not None and part.component_id != component_id:
            raise ApiException(
                422,
                "validation_error",
                "Component identifiers do not match.",
                fields={"component_id": "component_id and type_part_id disagree."},
            )
    elif component_id is not None and asset is not None:
        part = db.scalar(
            select(TypePart).where(
                TypePart.asset_type_id == asset.asset_type_id,
                TypePart.component_id == component_id,
            )
        )
        if part is None:
            raise ApiException(404, "not_found", "Component not found for this asset type.")

    return KnowledgeContext(plant_id=plant_id, asset=asset, part=part)
