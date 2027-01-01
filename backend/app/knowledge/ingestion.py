"""K2 document ingestion: extraction, chunking, embeddings and persistence."""

import logging
from datetime import datetime, timezone

from sqlalchemy import delete, func
from sqlalchemy.orm import Session

from app.audit import write_audit
from app.config import get_settings
from app.knowledge.chunking import chunk_pages
from app.knowledge.embeddings import HASH_EMBEDDING_MODEL, embed_text
from app.knowledge.extraction import ExtractionError, extract_pages
from app.knowledge.schemas import (
    MAX_ERROR_MESSAGE_CHARS,
    validate_ingestion_transition,
)
from app.models import DocChunk, Document

logger = logging.getLogger("mfg.knowledge")


class IngestionError(Exception):
    """Raised when persisted ingestion output is invalid."""


def _safe_message(message: str) -> str:
    cleaned = " ".join((message or "").split())
    return (cleaned or "Document ingestion failed.")[:MAX_ERROR_MESSAGE_CHARS]


def _mark_failed(db: Session, document_id: int, message: str) -> None:
    """Record a safe failure state using only contract-allowed transitions."""
    document = db.get(Document, document_id)
    if document is None:
        return
    current = document.status
    if current == "ready":
        validate_ingestion_transition("ready", "processing")
        document.status = "processing"
        current = "processing"
    elif current == "failed":
        validate_ingestion_transition("failed", "processing")
        document.status = "processing"
        current = "processing"
    if current == "pending" or current == "processing":
        validate_ingestion_transition(current, "failed")
        document.status = "failed"
        document.error_message = _safe_message(message)
        # A failed document must not keep stale or partial index content.
        db.execute(delete(DocChunk).where(DocChunk.document_id == document_id))
        write_audit(
            db,
            org_id=document.org_id,
            plant_id=document.plant_id,
            user_id=document.uploaded_by,
            action="ingest_failed",
            entity="document",
            entity_id=document.id,
            summary=f"Ingestion failed for document '{document.title}'.",
        )
        db.commit()


def ingest_document(db: Session, document: Document) -> Document | None:
    """Run extraction/chunking/embedding for one persisted document."""
    document_id = document.id
    current_status = document.status
    if current_status == "processing":
        # Recover an interrupted attempt through the contract's failed state.
        validate_ingestion_transition("processing", "failed")
        document.status = "failed"
        document.error_message = _safe_message("Previous ingestion attempt did not complete.")
        current_status = "failed"
    validate_ingestion_transition(current_status, "processing")
    document.status = "processing"
    document.error_message = None
    db.flush()

    try:
        settings = get_settings()
        stored_path = settings.storage_path / document.file_path
        pages = extract_pages(stored_path, document.file_name)
        drafts = chunk_pages(pages)
        if not drafts:
            raise ExtractionError("No extractable text was found in the document.")
        dialect = db.get_bind().dialect.name
        db.execute(delete(DocChunk).where(DocChunk.document_id == document_id))
        for draft in drafts:
            embedding = embed_text(draft.chunk_text)
            chunk = DocChunk(
                document_id=document_id,
                chunk_index=draft.chunk_index,
                chunk_text=draft.chunk_text,
                page=draft.page,
                section=draft.section,
                embedding=embedding,
                embedding_model=HASH_EMBEDDING_MODEL,
                embedding_dim=len(embedding),
            )
            if dialect == "postgresql":
                chunk.search_tsv = func.to_tsvector("english", draft.chunk_text)
            db.add(chunk)
        validate_ingestion_transition("processing", "ready")
        document.status = "ready"
        document.error_message = None
        document.indexed_at = datetime.now(timezone.utc)
        write_audit(
            db,
            org_id=document.org_id,
            plant_id=document.plant_id,
            user_id=document.uploaded_by,
            action="index",
            entity="document",
            entity_id=document_id,
            summary=f"Indexed document '{document.title}' ({len(drafts)} chunks).",
        )
        db.commit()
        db.refresh(document)
        return document
    except Exception as exc:
        db.rollback()
        message = str(exc) if isinstance(exc, ExtractionError) else "Document ingestion failed."
        if not isinstance(exc, ExtractionError):
            logger.exception("Unexpected ingestion failure for document %s", document_id)
        try:
            _mark_failed(db, document_id, message)
        except Exception:
            db.rollback()
            logger.exception("Could not record failed ingestion for document %s", document_id)
        return db.get(Document, document_id)


def _run_ingestion_task(bind, document_id: int) -> None:
    with Session(bind=bind, autoflush=False, expire_on_commit=False) as session:
        document = session.get(Document, document_id)
        if document is None:
            return
        try:
            ingest_document(session, document)
        except Exception:
            session.rollback()
            logger.exception("Document ingestion task failed for document %s", document_id)
