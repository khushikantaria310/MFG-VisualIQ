"""K5/K7 grounded Copilot service backed by the bounded agent orchestrator."""

from sqlalchemy.orm import Session

from app.agents.orchestrator import run_agent
from app.copilot.schemas import CopilotChatOut
from app.knowledge.context import KnowledgeContext
from app.models import User


def chat(
    db: Session,
    *,
    current_user: User,
    context: KnowledgeContext,
    message: str,
    top_k: int = 5,
) -> CopilotChatOut:
    run = run_agent(
        db,
        current_user=current_user,
        context=context,
        message=message,
        top_k=top_k,
    )
    return CopilotChatOut(
        run_id=run.run_id,
        mode=run.mode,
        mode_label=run.mode_label,
        provider=run.provider,
        grounded=run.grounded,
        abstained=run.abstained,
        answer=run.answer,
        citations=run.citations,
        sections=run.sections,
        follow_ups=run.follow_ups,
        context=run.context,
    )
