"""K7 explicit bounded orchestrator: fixed allowlisted steps, trace and run persistence."""

from datetime import datetime, timezone
import re
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.schemas import AgentStepOut, CopilotRunOut, StepStatus
from app.agents.store import save_run
from app.copilot.providers import get_provider
from app.copilot.schemas import CopilotContextOut, CopilotSections
from app.knowledge.context import KnowledgeContext
from app.knowledge.retrieval import search_knowledge
from app.models import TypePart, User

MAINTENANCE_INTENT_RE = re.compile(
    r"\b(work order|maintenance|repair|replace|inspect|service|fix|fault|leak|vibration|"
    r"bearing|seal|coupling|alignment|torque|clean|grease|lubricate)\b",
    re.IGNORECASE,
)

# Deterministic simulated timings for the bounded demo steps (never measured wall time).
STEP_DURATIONS_MS: dict[str, int] = {
    "asset_context": 35,
    "knowledge_retrieval": 120,
    "diagnostic_assistant": 160,
    "parts_lookup": 55,
    "maintenance_draft": 90,
}


def _duration_label(ms: int) -> str:
    return f"Simulated duration — {ms} ms (demo)"


def _step(
    *,
    key: str,
    title: str,
    status: StepStatus,
    summary: str,
    source_refs: list[str] | None = None,
    sources: list | None = None,
) -> AgentStepOut:
    duration_ms = STEP_DURATIONS_MS[key] if status != "skipped" else 0
    return AgentStepOut(
        key=key,
        title=title,
        status=status,
        simulated_duration_ms=duration_ms,
        duration_label=_duration_label(duration_ms),
        summary=summary,
        source_refs=source_refs or [],
        sources=sources or [],
    )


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


def _asset_context_step(context: KnowledgeContext) -> AgentStepOut:
    if context.asset is None and context.part is None:
        return _step(
            key="asset_context",
            title="Asset Context",
            status="skipped",
            summary="No asset or component context supplied; context step skipped.",
        )
    refs: list[str] = []
    parts: list[str] = []
    if context.asset is not None:
        refs.append(f"asset:{context.asset.id}")
        parts.append(f"asset {context.asset.name} ({context.asset.tag})")
    if context.part is not None:
        refs.append(f"type_part:{context.part.id}")
        parts.append(f"component {context.part.label} ({context.part.component_id})")
    return _step(
        key="asset_context",
        title="Asset Context",
        status="completed",
        summary="Resolved selected " + " and ".join(parts) + ".",
        source_refs=refs,
    )


def _parts_lookup_step(db: Session, context: KnowledgeContext) -> AgentStepOut:
    if context.asset is None and context.part is None:
        return _step(
            key="parts_lookup",
            title="Parts Lookup",
            status="skipped",
            summary="No asset or component context supplied; parts lookup skipped.",
        )
    asset_type_id = (
        context.asset.asset_type_id if context.asset is not None else context.part.asset_type_id
    )
    count = int(
        db.scalar(select(func.count(TypePart.id)).where(TypePart.asset_type_id == asset_type_id)) or 0
    )
    refs = (
        [f"type_part:{context.part.id}"]
        if context.part is not None
        else [f"asset_type:{asset_type_id}"]
    )
    if context.part is not None:
        summary = (
            f"Found {count} component(s) for this asset type; selected component "
            f"{context.part.label} ({context.part.component_id})."
        )
    else:
        summary = f"Found {count} component(s) for this asset type."
    return _step(
        key="parts_lookup",
        title="Parts Lookup",
        status="completed",
        summary=summary,
        source_refs=refs,
    )


def _maintenance_draft_step(
    message: str,
    *,
    grounded: bool,
    citations: list,
) -> AgentStepOut:
    if not grounded:
        return _step(
            key="maintenance_draft",
            title="Maintenance Draft",
            status="skipped",
            summary="Abstained without approved evidence; no maintenance draft suggested.",
        )
    if not MAINTENANCE_INTENT_RE.search(message):
        return _step(
            key="maintenance_draft",
            title="Maintenance Draft",
            status="skipped",
            summary="No maintenance intent detected; draft step skipped.",
        )
    preview = " ".join(message.split())[:160]
    top = citations[:1]
    return _step(
        key="maintenance_draft",
        title="Maintenance Draft",
        status="completed",
        summary=(
            f"Draft suggestion for human review: prepare a maintenance request for "
            f"'{preview}' (no work order was created)."
        ),
        source_refs=[f"chunk:{citation.chunk_id}" for citation in top],
        sources=top,
    )


def run_agent(
    db: Session,
    *,
    current_user: User,
    context: KnowledgeContext,
    message: str,
    top_k: int = 5,
) -> CopilotRunOut:
    """Run the bounded demo workflow and persist a scoped trace record."""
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
    chunk_refs = [f"chunk:{citation.chunk_id}" for citation in citations]

    retrieval_status: StepStatus = "completed" if citations else "abstained"
    retrieval_summary = (
        f"Retrieved {len(citations)} approved excerpt(s) within scope."
        if citations
        else "No approved excerpt matched within scope."
    )
    diagnostic_status: StepStatus = "completed" if generated.grounded else "abstained"
    diagnostic_summary = (
        f"Generated grounded answer with {len(citations)} citation(s)."
        if generated.grounded
        else "No approved evidence matched; abstained with no citations."
    )

    steps = [
        _asset_context_step(context),
        _step(
            key="knowledge_retrieval",
            title="Knowledge Retrieval",
            status=retrieval_status,
            summary=retrieval_summary,
            source_refs=chunk_refs,
            sources=citations,
        ),
        _step(
            key="diagnostic_assistant",
            title="Diagnostic Assistant",
            status=diagnostic_status,
            summary=diagnostic_summary,
            source_refs=chunk_refs if generated.grounded else [],
            sources=citations if generated.grounded else [],
        ),
        _parts_lookup_step(db, context),
        _maintenance_draft_step(message, grounded=generated.grounded, citations=citations),
    ]

    run = CopilotRunOut(
        run_id=uuid4().hex,
        mode=provider.mode,
        mode_label="Local demo AI mode",
        provider=provider.name,
        simulated=True,
        bounded=True,
        created_at=datetime.now(timezone.utc),
        message=message,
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
        steps=steps,
    )
    save_run(
        run,
        org_id=current_user.org_id,
        plant_id=context.plant_id,
        user_id=current_user.id,
    )
    return run
