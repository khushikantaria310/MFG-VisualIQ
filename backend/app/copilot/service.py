"""K5 grounded Copilot service: retrieve approved evidence, then answer or abstain."""

from sqlalchemy.orm import Session

from app.copilot.providers import get_provider
from app.copilot.schemas import CopilotChatOut, CopilotContextOut, CopilotSections
from app.knowledge.context import KnowledgeContext
from app.knowledge.retrieval import search_knowledge
from app.models import User


def _context_out(context: KnowledgeContext) -> CopilotContextOut | None:
    if context.asset is None and context.part is None:
        return None
    return CopilotContextOut(
        asset_id=context.asset.id if context.asset else None,
        asset_name=context.asset.name if context.asset else None,
        asset_tag=context.asset.tag if context.asset else None,
        plant_id=context.asset.plant_id if context.asset else context.plant_id,
        type_part_id=context.part.id if context.part else None,
        component_id=context.part.component_id if context.part else None,
        component_label=context.part.label if context.part else None,
    )


def chat(
    db: Session,
    *,
    current_user: User,
    context: KnowledgeContext,
    message: str,
    top_k: int = 5,
) -> CopilotChatOut:
    citations = search_knowledge(
        db,
        org_id=current_user.org_id,
        plant_id=context.plant_id,
        query=message,
        limit=top_k,
        asset=context.asset,
        part=context.part,
    )
    provider = get_provider()
    generated = provider.generate(message, citations)
    return CopilotChatOut(
        mode=provider.mode,
        mode_label="Local demo AI mode",
        provider=provider.name,
        grounded=generated.grounded,
        abstained=generated.abstained,
        answer=generated.answer,
        citations=citations,
        sections=CopilotSections(
            sourced_facts=generated.facts,
            hypotheses=generated.hypotheses,
            suggested_actions=generated.actions,
        ),
        follow_ups=generated.follow_ups,
        context=_context_out(context),
    )
