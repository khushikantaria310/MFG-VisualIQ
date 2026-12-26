from sqlalchemy.orm import Session
from app.models import WorkOrder


def auto_embed_closed_work_order(db: Session, wo: WorkOrder) -> None:
    """No-op in S1. Khushi implements closed-WO RAG indexing in K-tasks."""
    return None


def summarize_part_history(db: Session, wo: WorkOrder) -> str | None:
    """Not configured in S1 (returns None). Khushi implements summary in K-tasks."""
    return None


def summarize_repair_compliance(db: Session, wo: WorkOrder) -> str | None:
    """Not configured in S1 (returns None). Khushi implements compliance summary in K-tasks."""
    return None
