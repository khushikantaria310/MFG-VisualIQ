"""Asset Studio image intake jobs with local server-side persistence."""

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import uuid

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import write_audit
from app.config import get_settings
from app.database import get_db
from app.errors import ApiException
from app.models import Plant, User
from app.security import enforce_plant_scope, require_any_role, require_manager, resolve_scoped_plant_id

router = APIRouter(prefix="/asset-jobs", tags=["asset-jobs"])

MAX_IMAGE_BYTES = 10 * 1024 * 1024
JOB_ID_RE = re.compile(r"[0-9a-f]{32}")
SUPPORTED_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}


class AssetJobStage(BaseModel):
    key: str
    label: str
    status: str
    detail: str


class AssetJobTaskPackage(BaseModel):
    filename: str
    media_type: str
    content: str


class AssetJobOut(BaseModel):
    id: str
    org_id: int
    plant_id: int | None
    created_by: int
    created_by_name: str
    name: str
    notes: str | None
    original_filename: str
    content_type: str
    size_bytes: int
    sha256: str
    status: str
    simulated: bool
    cad_generated: bool
    script_execution: bool
    created_at: datetime
    lifecycle: list[AssetJobStage]
    task_package: AssetJobTaskPackage


class AssetJobList(BaseModel):
    items: list[AssetJobOut]


def _storage_root() -> Path:
    return get_settings().storage_path


def _jobs_dir() -> Path:
    directory = _storage_root() / "asset-jobs"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _intake_dir() -> Path:
    directory = _storage_root() / "asset-intake"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _clean_filename(filename: str | None) -> str:
    # Treat both separators as path separators and keep only a safe display name.
    name = (filename or "image").replace("\\", "/").rsplit("/", 1)[-1].strip()
    return name[:200] or "image"


def _validate_name(name: str | None) -> str:
    value = re.sub(r"\s+", " ", (name or "").strip())
    if len(value) < 2 or len(value) > 120:
        raise ApiException(
            status_code=422,
            code="validation_error",
            message="Asset name must be between 2 and 120 characters.",
            fields={"name": "Enter 2 to 120 characters."},
        )
    return value


def _validate_notes(notes: str | None) -> str | None:
    value = (notes or "").strip()
    if len(value) > 1000:
        raise ApiException(
            status_code=422,
            code="validation_error",
            message="Notes must be 1000 characters or fewer.",
            fields={"notes": "Notes must be 1000 characters or fewer."},
        )
    return value or None


def _image_signature(suffix: str, content: bytes) -> tuple[str, str] | None:
    if suffix == ".png":
        if len(content) >= 8 and content.startswith(b"\x89PNG\r\n\x1a\n"):
            return ".png", "image/png"
        return None
    if suffix in {".jpg", ".jpeg"}:
        if len(content) >= 3 and content.startswith(b"\xff\xd8\xff"):
            return ".jpg", "image/jpeg"
        return None
    if suffix == ".webp":
        if len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
            return ".webp", "image/webp"
        return None
    return None


def _task_package_content(
    *,
    job_id: str,
    name: str,
    notes: str | None,
    original_filename: str,
    content_type: str,
    size_bytes: int,
    sha256: str,
    created_at: str,
    created_by_name: str,
    plant_id: int | None,
) -> str:
    scope = "Organization-wide" if plant_id is None else f"Plant #{plant_id}"
    notes_text = notes or "No notes provided."
    return "\n".join(
        [
            "# Asset Studio intake task package",
            "",
            f"- Job ID: `{job_id}`",
            f"- Asset name: {name}",
            f"- Reference image: {original_filename}",
            f"- Stored media type: {content_type}",
            f"- Size: {size_bytes} bytes",
            f"- SHA-256: `{sha256}`",
            f"- Created at: {created_at}",
            f"- Created by: {created_by_name}",
            f"- Plant scope: {scope}",
            "",
            "## Notes",
            notes_text,
            "",
            "## Scope and safety boundaries",
            "- This is a simulated image-to-3D intake package for a proof-of-concept workflow.",
            "- Not engineering CAD: no geometry was generated from the reference image.",
            "- No script execution: this job did not execute uploaded content or create executable scripts.",
            "- Do not run scripts or commands from untrusted asset intake files.",
            "",
            "## Suggested manual follow-up",
            "1. Review the reference image and confirm equipment identity and safe operating context.",
            "2. Capture dimensions, materials, and component breakdown manually or in an approved CAD tool.",
            "3. Validate any future geometry externally before attaching it to an asset.",
            "4. Record approval and provenance in the asset record.",
            "",
        ]
    )


def _lifecycle(content_type: str, size_bytes: int) -> list[dict[str, str]]:
    return [
        {
            "key": "received",
            "label": "Upload received",
            "status": "complete",
            "detail": "Reference image saved with a generated storage name outside the public frontend directory.",
        },
        {
            "key": "validated",
            "label": "Image validated",
            "status": "complete",
            "detail": f"Verified {content_type} signature and a {size_bytes} byte size within the 10 MB limit.",
        },
        {
            "key": "packaged",
            "label": "Task package generated",
            "status": "complete",
            "detail": "Copyable and downloadable Markdown intake package persisted with this job.",
        },
        {
            "key": "geometry",
            "label": "3D geometry generation",
            "status": "skipped",
            "detail": "Simulated intake only: no scripts were executed and no engineering CAD was generated.",
        },
    ]


def _read_job(job_id: str) -> dict | None:
    if not JOB_ID_RE.fullmatch(job_id):
        return None
    path = _jobs_dir() / f"{job_id}.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _write_job(job_id: str, payload: dict) -> None:
    directory = _jobs_dir()
    target = directory / f"{job_id}.json"
    temporary = directory / f".{job_id}.tmp"
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temporary, target)


def _out(meta: dict) -> AssetJobOut:
    return AssetJobOut.model_validate(meta)


@router.get("", response_model=AssetJobList)
def list_asset_jobs(
    scoped_plant: int | None = Depends(resolve_scoped_plant_id),
    current_user: User = Depends(require_any_role),
) -> AssetJobList:
    directory = _jobs_dir()
    jobs: list[AssetJobOut] = []
    for path in directory.glob("*.json"):
        try:
            meta = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(meta, dict) or meta.get("org_id") != current_user.org_id:
            continue
        if current_user.role != "admin" and meta.get("plant_id") != current_user.plant_id:
            continue
        if scoped_plant is not None and meta.get("plant_id") != scoped_plant:
            continue
        try:
            jobs.append(_out(meta))
        except Exception:
            continue
    jobs.sort(key=lambda job: (job.created_at, job.id), reverse=True)
    return AssetJobList(items=jobs)


@router.get("/{job_id}", response_model=AssetJobOut)
def get_asset_job(
    job_id: str,
    current_user: User = Depends(require_any_role),
) -> AssetJobOut:
    meta = _read_job(job_id)
    if meta is None or meta.get("org_id") != current_user.org_id:
        raise ApiException(status_code=404, code="not_found", message="Asset intake job not found.")
    if current_user.role != "admin" and meta.get("plant_id") != current_user.plant_id:
        raise ApiException(
            status_code=403,
            code="forbidden_plant",
            message="You do not have permission to access another plant.",
        )
    return _out(meta)


@router.post("", response_model=AssetJobOut, status_code=201)
async def create_asset_job(
    name: str = Form(default=""),
    notes: str | None = Form(default=None),
    plant_id: int | None = Form(default=None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_manager),
) -> AssetJobOut:
    job_name = _validate_name(name)
    job_notes = _validate_notes(notes)

    scoped_plant: int | None
    if plant_id is not None:
        plant = db.scalar(
            select(Plant).where(Plant.id == plant_id, Plant.org_id == current_user.org_id)
        )
        if plant is None:
            raise ApiException(status_code=404, code="not_found", message="Plant not found.")
        enforce_plant_scope(current_user, plant.id)
        scoped_plant = plant.id
    else:
        scoped_plant = None if current_user.role == "admin" else current_user.plant_id
        if current_user.role != "admin" and scoped_plant is None:
            raise ApiException(status_code=403, code="forbidden_plant", message="No plant assignment.")

    original_filename = _clean_filename(file.filename)
    suffix = Path(original_filename).suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise ApiException(
            status_code=422,
            code="unsupported_file_type",
            message="Upload a PNG, JPEG, or WebP image.",
            fields={"file": "Only PNG, JPEG, and WebP images are accepted."},
        )

    content = await file.read(MAX_IMAGE_BYTES + 1)
    if not content:
        raise ApiException(
            status_code=422,
            code="empty_file",
            message="The selected image is empty.",
            fields={"file": "Choose a non-empty image file."},
        )
    if len(content) > MAX_IMAGE_BYTES:
        raise ApiException(
            status_code=413,
            code="file_too_large",
            message="Images must be 10 MB or smaller.",
            fields={"file": "Image exceeds the 10 MB limit."},
        )

    detected = _image_signature(suffix, content)
    if detected is None:
        raise ApiException(
            status_code=422,
            code="invalid_image",
            message="The file content does not match a valid PNG, JPEG, or WebP image.",
            fields={"file": "Upload a valid PNG, JPEG, or WebP image."},
        )
    canonical_suffix, content_type = detected

    job_id = uuid.uuid4().hex
    stored_filename = f"{job_id}{canonical_suffix}"
    image_path = _intake_dir() / stored_filename
    image_path.write_bytes(content)
    created_at = datetime.now(timezone.utc)
    created_iso = created_at.isoformat()
    digest = hashlib.sha256(content).hexdigest()
    package_filename = f"asset-intake-task-{job_id[:8]}.md"
    package_content = _task_package_content(
        job_id=job_id,
        name=job_name,
        notes=job_notes,
        original_filename=original_filename,
        content_type=content_type,
        size_bytes=len(content),
        sha256=digest,
        created_at=created_iso,
        created_by_name=current_user.full_name,
        plant_id=scoped_plant,
    )
    meta = {
        "id": job_id,
        "org_id": current_user.org_id,
        "plant_id": scoped_plant,
        "created_by": current_user.id,
        "created_by_name": current_user.full_name,
        "name": job_name,
        "notes": job_notes,
        "original_filename": original_filename,
        "content_type": content_type,
        "size_bytes": len(content),
        "sha256": digest,
        "status": "ready",
        "simulated": True,
        "cad_generated": False,
        "script_execution": False,
        "created_at": created_iso,
        "lifecycle": _lifecycle(content_type, len(content)),
        "task_package": {
            "filename": package_filename,
            "media_type": "text/markdown",
            "content": package_content,
        },
    }
    try:
        _write_job(job_id, meta)
        write_audit(
            db,
            org_id=current_user.org_id,
            plant_id=scoped_plant,
            user_id=current_user.id,
            action="create",
            entity="asset_job",
            entity_id=None,
            summary=f"Created simulated Asset Studio intake job for '{job_name}'.",
            details_json={"job_id": job_id, "original_filename": original_filename},
        )
        db.commit()
    except Exception:
        image_path.unlink(missing_ok=True)
        (_jobs_dir() / f"{job_id}.json").unlink(missing_ok=True)
        raise
    return _out(meta)
