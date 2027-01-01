from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.errors import ApiException
from app.knowledge.retrieval import search_knowledge
from app.knowledge.schemas import KnowledgeSearchResponse
from app.models import AssetType, Plant, TypePart, User
from app.routers.assets import auth_schemes, read_errors
from app.security import require_any_role, resolve_scoped_plant_id, scoped_asset

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("/search", response_model=KnowledgeSearchResponse, dependencies=auth_schemes, responses=read_errors)
def search_knowledge_route(
    q: str = Query(min_length=1, max_length=500),
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    asset_id: int | None = Query(default=None),
    type_part_id: int | None = Query(default=None),
    component_id: str | None = Query(default=None, max_length=128),
    limit: int = Query(default=5, ge=1, le=20),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
) -> KnowledgeSearchResponse:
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

    results = search_knowledge(
        db,
        org_id=current_user.org_id,
        plant_id=plant_id,
        query=q,
        limit=limit,
        asset=asset,
        part=part,
    )
    return KnowledgeSearchResponse(query=q, results=results, total=len(results))
