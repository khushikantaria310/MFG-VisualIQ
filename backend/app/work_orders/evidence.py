"""Evidence remains linked through the existing WorkOrder.evidence_urls column."""

from pathlib import Path
import re
from uuid import uuid4

from app.config import get_settings
from app.errors import ApiException
from app.work_orders.service import save

LIMIT = 10 * 1024 * 1024


def evidence_path(name):
    root = get_settings().storage_path.resolve()
    directory = root / "evidence"
    directory.mkdir(exist_ok=True)
    if (
        directory.resolve() != directory
        or not re.fullmatch(r"[A-Za-z0-9_-]+\.(?:png|jpe?g|webp|pdf)", name, re.I)
        or (directory / name).resolve() != directory / name
    ):
        raise ApiException(400, "invalid_filename", "Invalid evidence filename.")
    return directory / name


def valid_content(ext, data):
    if ext == ".png":
        return (
            data.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
            and b"IDAT" in data
            and data.endswith(b"IEND\xaeB\x60\x82")
        )
    if ext in {".jpg", ".jpeg"}:
        return data.startswith(b"\xff\xd8\xff") and b"\xff\xda" in data and data.endswith(b"\xff\xd9")
    if ext == ".webp":
        return (
            data.startswith(b"RIFF")
            and data[8:12] == b"WEBP"
            and data[12:16] in {b"VP8 ", b"VP8L", b"VP8X"}
            and len(data) > 20
            and int.from_bytes(data[4:8], "little") == len(data) - 8
        )
    return ext == ".pdf" and data.startswith(b"%PDF-") and data.rstrip().endswith(b"%%EOF")


def attach(db, wo, user, files, action, previous):
    created = []
    try:
        urls = list(wo.evidence_urls or [])
        for upload in files:
            ext = Path(upload.filename or "").suffix.lower()
            data = upload.file.read(LIMIT + 1)
            if len(data) > LIMIT:
                raise ApiException(422, "file_too_large", "Evidence exceeds 10 MiB.")
            if not valid_content(ext, data):
                raise ApiException(422, "invalid_file_type", "Expected PNG, JPEG, WebP or PDF evidence.")
            path = evidence_path(f"wo_{wo.id}_{uuid4().hex}{ext}")
            with path.open("xb") as out:
                created.append(path)
                out.write(data)
            urls.append(f"/api/v1/evidence/{path.name}")
        wo.evidence_urls = urls
        return save(
            db,
            wo,
            user,
            action,
            previous,
            evidence_count=len(created),
            notes=wo.repair_notes if action == "submit_qa" else None,
        )
    except Exception:
        db.rollback()
        for path in created:
            path.unlink(missing_ok=True)
        raise
