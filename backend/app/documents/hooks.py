from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models import Document


def on_document_uploaded(
    db: Session, document: Document, background_tasks: BackgroundTasks | None = None
) -> None:
    """Keep the upload pending until ingestion is implemented in K2."""
    return None
