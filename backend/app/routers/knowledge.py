from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Query, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.errors import ApiException
from app.knowledge.context import resolve_knowledge_context
from app.knowledge.retrieval import search_knowledge
from app.knowledge.schemas import (
    APPROVAL_STATUSES,
    DOCUMENT_KINDS,
    DOCUMENT_PROVENANCES,
    INGESTION_STATUSES,
    KnowledgeDocumentPage,
    KnowledgeSearchResponse,
)
from app.models import AssetType, Document, TypePart, User
from app.routers.assets import auth_schemes, read_errors
from app.routers.documents import (
    delete_document,
    doc_to_out,
    upload_asset_document,
    upload_document,
    upload_plant_document,
)
from app.schemas import DocumentOut
from app.scope import visible_documents
from app.security import require_any_role, require_manager, resolve_scoped_plant_id

router = APIRouter(prefix="/knowledge", tags=["knowledge"])

DEFAULT_PAGE_SIZE = 20


def _scope_condition(scope: str):
    if scope == "plant":
        return Document.plant_id.is_not(None)
    if scope == "asset":
        return (Document.plant_id.is_(None)) & (Document.asset_id.is_not(None))
    if scope == "part":
        return (
            (Document.plant_id.is_(None))
            & (Document.asset_id.is_(None))
            & (Document.type_part_id.is_not(None))
        )
    if scope == "asset_type":
        return (
            (Document.plant_id.is_(None))
            & (Document.asset_id.is_(None))
            & (Document.type_part_id.is_(None))
        )
    raise ApiException(
        422,
        "validation_error",
        "Choose a valid document scope.",
        fields={"scope": "Use plant, asset, part, or asset_type."},
    )


@router.get("/documents", response_model=KnowledgeDocumentPage, dependencies=auth_schemes, responses=read_errors)
def list_knowledge_documents(
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    scope: str | None = Query(default=None),
    status: str | None = Query(default=None),
    approval_status: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=DEFAULT_PAGE_SIZE, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
) -> KnowledgeDocumentPage:
    resolve_knowledge_context(db, current_user, plant_id=plant_id)
    stmt = select(Document).where(Document.org_id == current_user.org_id, visible_documents(current_user.org_id, plant_id))
    if scope is not None:
        stmt = stmt.where(_scope_condition(scope))
    if status is not None:
        if status not in INGESTION_STATUSES:
            raise ApiException(
                422, "validation_error", "Choose a valid ingestion status.", fields={"status": "Invalid status."}
            )
        stmt = stmt.where(Document.status == status)
    if approval_status is not None:
        if approval_status not in APPROVAL_STATUSES:
            raise ApiException(
                422,
                "validation_error",
                "Choose a valid approval status.",
                fields={"approval_status": "Invalid approval status."},
            )
        stmt = stmt.where(Document.approval_status == approval_status)
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(or_(Document.title.ilike(term), Document.file_name.ilike(term)))

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(Document.uploaded_at.desc(), Document.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return KnowledgeDocumentPage(
        items=[doc_to_out(db, doc) for doc in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("/documents", response_model=DocumentOut, status_code=201)
async def upload_knowledge_document(
    background_tasks: BackgroundTasks,
    scope: str = Form(...),
    title: str = Form(...),
    kind: str = Form(...),
    revision: str = Form(default="1.0"),
    provenance: str = Form(default="real_public"),
    plant_id: int | None = Form(default=None),
    asset_id: int | None = Form(default=None),
    asset_type_id: int | None = Form(default=None),
    type_part_id: int | None = Form(default=None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    if kind not in DOCUMENT_KINDS:
        raise ApiException(
            422,
            "validation_error",
            "Choose a valid document kind.",
            fields={"kind": "Invalid document kind."},
        )
    if provenance not in DOCUMENT_PROVENANCES:
        raise ApiException(
            422,
            "validation_error",
            "Choose a valid provenance value.",
            fields={"provenance": "Use real_public or synthetic."},
        )

    if scope == "plant":
        if plant_id is None:
            raise ApiException(422, "validation_error", "plant_id is required.", fields={"plant_id": "Choose a plant."})
        return await upload_plant_document(
            plant_id=plant_id,
            background_tasks=background_tasks,
            title=title,
            kind=kind,
            revision=revision,
            provenance=provenance,
            file=file,
            db=db,
            current_user=current_user,
        )

    if scope == "asset":
        if asset_id is None:
            raise ApiException(422, "validation_error", "asset_id is required.", fields={"asset_id": "Choose an asset."})
        return await upload_asset_document(
            asset_id=asset_id,
            background_tasks=background_tasks,
            title=title,
            kind=kind,
            revision=revision,
            provenance=provenance,
            file=file,
            db=db,
            current_user=current_user,
        )

    if scope in {"asset_type", "part"}:
        if current_user.role != "admin":
            raise ApiException(403, "forbidden", "Only admins may upload catalog documents.")
        if type_part_id is not None:
            part = db.scalar(
                select(TypePart)
                .join(AssetType, TypePart.asset_type_id == AssetType.id)
                .where(TypePart.id == type_part_id, AssetType.org_id == current_user.org_id)
            )
            if part is None:
                raise ApiException(404, "not_found", "Component not found.")
            if asset_type_id is not None and asset_type_id != part.asset_type_id:
                raise ApiException(
                    422,
                    "validation_error",
                    "Component does not belong to this asset type.",
                    fields={"type_part_id": "Component/type mismatch."},
                )
            asset_type_id = part.asset_type_id
        if asset_type_id is None:
            raise ApiException(
                422,
                "validation_error",
                "asset_type_id is required.",
                fields={"asset_type_id": "Choose an asset type."},
            )
        if scope == "part" and type_part_id is None:
            raise ApiException(
                422, "validation_error", "type_part_id is required for part scope.", fields={"type_part_id": "Choose a component."}
            )
        return await upload_document(
            type_id=asset_type_id,
            background_tasks=background_tasks,
            title=title,
            kind=kind,
            type_part_id=type_part_id if scope == "part" else None,
            revision=revision,
            provenance=provenance,
            file=file,
            db=db,
            current_user=current_user,
        )

    raise ApiException(
        422,
        "validation_error",
        "Choose a valid document scope.",
        fields={"scope": "Use plant, asset, part, or asset_type."},
    )


@router.delete("/documents/{doc_id}", status_code=204, dependencies=auth_schemes, responses=read_errors)
def delete_knowledge_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> None:
    delete_document(doc_id=doc_id, db=db, current_user=current_user)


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
    context = resolve_knowledge_context(
        db,
        current_user,
        plant_id=plant_id,
        asset_id=asset_id,
        type_part_id=type_part_id,
        component_id=component_id,
    )
    results = search_knowledge(
        db,
        org_id=current_user.org_id,
        plant_id=plant_id,
        query=q,
        limit=limit,
        asset=context.asset,
        part=context.part,
    )
    return KnowledgeSearchResponse(query=q, results=results, total=len(results))
