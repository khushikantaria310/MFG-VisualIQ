from pathlib import Path
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import write_audit
from app.config import get_settings
from app.database import get_db
from app.errors import ApiException
from app.models import AssetType, Document, Plant, TypePart, User
from app.quotas import check_document_quota
from app.documents.hooks import on_document_uploaded
from app.schemas import DocumentOut
from app.security import enforce_plant_scope, require_admin, require_any_role, require_manager, scoped_asset
from app.scope import visible_documents

router = APIRouter(tags=["documents"])

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md", ".png", ".jpg", ".jpeg"}
ALLOWED_KINDS = {"manual", "sop", "datasheet", "wiring", "other"}
ALLOWED_PROVENANCE = {"real_public", "synthetic"}
MAX_FILE_BYTES = 25 * 1024 * 1024


def doc_to_out(db: Session, doc: Document) -> DocumentOut:
    part = (
        db.scalar(select(TypePart).where(TypePart.id == doc.type_part_id))
        if doc.type_part_id
        else None
    )
    uploader = (
        db.scalar(select(User).where(User.org_id == doc.org_id, User.id == doc.uploaded_by))
        if doc.uploaded_by
        else None
    )
    if doc.plant_id is not None:
        scope = "plant"
    elif doc.asset_id is not None:
        scope = "asset"
    elif doc.type_part_id is not None:
        scope = "part"
    else:
        scope = "asset_type"

    return DocumentOut(
        id=doc.id,
        org_id=doc.org_id,
        asset_type_id=doc.asset_type_id,
        type_part_id=doc.type_part_id,
        plant_id=doc.plant_id,
        asset_id=doc.asset_id,
        scope=scope,
        part_label=part.label if part else None,
        component_id=part.component_id if part else None,
        title=doc.title,
        kind=doc.kind,
        file_name=doc.file_name,
        size_bytes=doc.size_bytes,
        status=doc.status,
        error_message=doc.error_message,
        revision=doc.revision,
        approval_status=doc.approval_status,
        provenance=doc.provenance,
        uploaded_by=doc.uploaded_by if uploader else None,
        uploaded_by_name=uploader.full_name if uploader else None,
        uploaded_at=doc.uploaded_at,
    )


async def _validate_and_store_file(
    *,
    db: Session,
    org_id: int,
    kind: str,
    file: UploadFile,
) -> tuple[str, str, int]:
    if kind not in ALLOWED_KINDS:
        raise ApiException(
            status_code=422,
            code="invalid_kind",
            message="Choose a valid document kind (manual, sop, datasheet, wiring, or other).",
            fields={"kind": "Invalid document kind."},
        )

    original_name = Path(file.filename or "document").name
    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ApiException(
            status_code=422,
            code="unsupported_file_type",
            message="Only PDF, DOCX, TXT, MD, PNG, and JPG files are accepted.",
            fields={"file": "Unsupported file type. Upload PDF, DOCX, TXT, MD, PNG, or JPG."},
        )

    content = await file.read()
    size_bytes = len(content)
    if size_bytes == 0:
        raise ApiException(
            status_code=422,
            code="empty_file",
            message="The selected file is empty.",
            fields={"file": "Choose a non-empty file."},
        )
    if size_bytes > MAX_FILE_BYTES:
        raise ApiException(
            status_code=413,
            code="file_too_large",
            message="Files must be 25 MB or smaller.",
            fields={"file": "File exceeds the 25 MB limit."},
        )

    check_document_quota(db, org_id, size_bytes)

    settings = get_settings()
    stored_name = f"{uuid.uuid4().hex}{ext}"
    stored_path = settings.storage_path / stored_name
    stored_path.write_bytes(content)
    return original_name, stored_name, size_bytes


@router.get("/asset-types/{type_id}/documents", response_model=list[DocumentOut])
def list_documents(
    type_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
) -> list[DocumentOut]:
    at = db.scalar(
        select(AssetType).where(
            AssetType.id == type_id, AssetType.org_id == current_user.org_id
        )
    )
    if at is None:
        raise ApiException(status_code=404, code="not_found", message="Asset type not found.")

    docs = db.scalars(
        select(Document)
        .where(visible_documents(current_user.org_id), Document.asset_type_id == at.id)
        .order_by(Document.uploaded_at.desc())
    ).all()
    return [doc_to_out(db, d) for d in docs]


@router.post("/asset-types/{type_id}/documents", response_model=DocumentOut, status_code=201)
async def upload_document(
    type_id: int,
    background_tasks: BackgroundTasks,
    title: str = Form(...),
    kind: str = Form(...),
    type_part_id: int | None = Form(default=None),
    revision: str = Form(default="1.0"),
    provenance: str = Form(default="real_public"),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
) -> DocumentOut:
    at = db.scalar(
        select(AssetType).where(
            AssetType.id == type_id, AssetType.org_id == current_user.org_id
        )
    )
    if at is None:
        raise ApiException(status_code=404, code="not_found", message="Asset type not found.")

    part: TypePart | None = None
    if type_part_id is not None:
        part = db.scalar(
            select(TypePart).where(
                TypePart.id == type_part_id, TypePart.asset_type_id == at.id
            )
        )
        if part is None:
            raise ApiException(
                status_code=404,
                code="part_not_found",
                message="Selected part does not belong to this asset type.",
            )

    original_name, stored_name, size_bytes = await _validate_and_store_file(
        db=db, org_id=current_user.org_id, kind=kind, file=file
    )

    doc = Document(
        org_id=current_user.org_id,
        asset_type_id=at.id,
        type_part_id=part.id if part else None,
        title=title.strip() or original_name,
        kind=kind,
        file_name=original_name,
        file_path=stored_name,
        size_bytes=size_bytes,
        status="pending",
        revision=revision.strip() or "1.0",
        approval_status="approved",
        provenance=provenance if provenance in ALLOWED_PROVENANCE else "real_public",
        uploaded_by=current_user.id,
    )
    db.add(doc)
    db.flush()
    target_desc = f"part '{part.label}'" if part else f"whole machine ({at.name})"
    write_audit(
        db,
        org_id=current_user.org_id,
        user_id=current_user.id,
        action="create",
        entity="document",
        entity_id=doc.id,
        summary=f"Uploaded document '{doc.title}' to {target_desc}.",
    )
    db.commit()
    db.refresh(doc)
    on_document_uploaded(db, doc, background_tasks)
    return doc_to_out(db, doc)


@router.get("/plants/{plant_id}/documents", response_model=list[DocumentOut])
def list_plant_documents(
    plant_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
) -> list[DocumentOut]:
    plant = db.scalar(
        select(Plant).where(Plant.id == plant_id, Plant.org_id == current_user.org_id)
    )
    if plant is None:
        raise ApiException(status_code=404, code="not_found", message="Plant not found.")
    enforce_plant_scope(current_user, plant.id)
    docs = db.scalars(
        select(Document)
        .where(visible_documents(current_user.org_id), Document.plant_id == plant.id)
        .order_by(Document.uploaded_at.desc())
    ).all()
    return [doc_to_out(db, d) for d in docs]


@router.post("/plants/{plant_id}/documents", response_model=DocumentOut, status_code=201)
async def upload_plant_document(
    plant_id: int,
    background_tasks: BackgroundTasks,
    title: str = Form(...),
    kind: str = Form(...),
    revision: str = Form(default="1.0"),
    provenance: str = Form(default="real_public"),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> DocumentOut:
    plant = db.scalar(
        select(Plant).where(Plant.id == plant_id, Plant.org_id == current_user.org_id)
    )
    if plant is None:
        raise ApiException(status_code=404, code="not_found", message="Plant not found.")
    enforce_plant_scope(current_user, plant.id)

    original_name, stored_name, size_bytes = await _validate_and_store_file(
        db=db, org_id=current_user.org_id, kind=kind, file=file
    )

    doc = Document(
        org_id=current_user.org_id,
        plant_id=plant.id,
        title=title.strip() or original_name,
        kind=kind,
        file_name=original_name,
        file_path=stored_name,
        size_bytes=size_bytes,
        status="pending",
        revision=revision.strip() or "1.0",
        approval_status="approved",
        provenance=provenance if provenance in ALLOWED_PROVENANCE else "real_public",
        uploaded_by=current_user.id,
    )
    db.add(doc)
    db.flush()
    write_audit(
        db,
        org_id=current_user.org_id,
        plant_id=plant.id,
        user_id=current_user.id,
        action="create",
        entity="document",
        entity_id=doc.id,
        summary=f"Uploaded document '{doc.title}' to plant {plant.name}.",
    )
    db.commit()
    db.refresh(doc)
    on_document_uploaded(db, doc, background_tasks)
    return doc_to_out(db, doc)


@router.get("/assets/{asset_id}/documents", response_model=list[DocumentOut])
def list_asset_documents(
    asset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
) -> list[DocumentOut]:
    asset = scoped_asset(db, current_user, asset_id)
    docs = db.scalars(
        select(Document)
        .where(visible_documents(current_user.org_id), Document.asset_id == asset.id)
        .order_by(Document.uploaded_at.desc())
    ).all()
    return [doc_to_out(db, d) for d in docs]


@router.post("/assets/{asset_id}/documents", response_model=DocumentOut, status_code=201)
async def upload_asset_document(
    asset_id: int,
    background_tasks: BackgroundTasks,
    title: str = Form(...),
    kind: str = Form(...),
    revision: str = Form(default="1.0"),
    provenance: str = Form(default="real_public"),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> DocumentOut:
    asset = scoped_asset(db, current_user, asset_id)

    original_name, stored_name, size_bytes = await _validate_and_store_file(
        db=db, org_id=current_user.org_id, kind=kind, file=file
    )

    doc = Document(
        org_id=current_user.org_id,
        asset_id=asset.id,
        title=title.strip() or original_name,
        kind=kind,
        file_name=original_name,
        file_path=stored_name,
        size_bytes=size_bytes,
        status="pending",
        revision=revision.strip() or "1.0",
        approval_status="approved",
        provenance=provenance if provenance in ALLOWED_PROVENANCE else "real_public",
        uploaded_by=current_user.id,
    )
    db.add(doc)
    db.flush()
    write_audit(
        db,
        org_id=current_user.org_id,
        plant_id=asset.plant_id,
        user_id=current_user.id,
        action="create",
        entity="document",
        entity_id=doc.id,
        summary=f"Uploaded document '{doc.title}' to asset {asset.name} ({asset.tag}).",
    )
    db.commit()
    db.refresh(doc)
    on_document_uploaded(db, doc, background_tasks)
    return doc_to_out(db, doc)


def _authorize_document(db: Session, user: User, doc: Document, *, delete: bool = False):
    if doc.asset_type_id is not None and delete and user.role != "admin":
        raise ApiException(403, "forbidden", "Only admins may modify catalog documents.")
    plant_id = scoped_asset(db, user, doc.asset_id).plant_id if doc.asset_id is not None else doc.plant_id
    enforce_plant_scope(user, plant_id)
    return plant_id


@router.get("/documents/{doc_id}/download")
def download_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
):
    doc = db.scalar(
        select(Document).where(visible_documents(current_user.org_id), Document.id == doc_id)
    )
    if doc is None:
        raise ApiException(status_code=404, code="not_found", message="Document not found.")
    _authorize_document(db, current_user, doc)
    settings = get_settings()
    full_path = settings.storage_path / doc.file_path
    if not full_path.exists():
        raise ApiException(
            status_code=404,
            code="file_missing",
            message="The stored file could not be found on disk.",
        )

    return FileResponse(path=str(full_path), filename=doc.file_name)


@router.delete("/documents/{doc_id}", status_code=204)
def delete_document(
    doc_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> None:
    doc = db.scalar(
        select(Document).where(visible_documents(current_user.org_id), Document.id == doc_id)
    )
    if doc is None:
        raise ApiException(status_code=404, code="not_found", message="Document not found.")

    plant_id = _authorize_document(db, current_user, doc, delete=True)
    settings = get_settings()
    full_path = settings.storage_path / doc.file_path
    title = doc.title

    write_audit(
        db,
        org_id=current_user.org_id,
        user_id=current_user.id,
        plant_id=plant_id,
        action="delete",
        entity="document",
        entity_id=doc.id,
        summary=f"Deleted document '{title}'.",
    )
    db.delete(doc)
    db.commit()
    if full_path.exists():
        full_path.unlink(missing_ok=True)
