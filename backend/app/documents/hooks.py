from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.knowledge.ingestion import _run_ingestion_task, ingest_document
from app.models import Document


def on_document_uploaded(
    db: Session, document: Document, background_tasks: BackgroundTasks | None = None
) -> None:
    """Schedule K2 ingestion; runs synchronously when no task queue is supplied."""
    if background_tasks is not None:
        bind = db.get_bind()
        document_id = document.id
        background_tasks.add_task(_run_ingestion_task, bind, document_id)
        return
    ingest_document(db, document)
