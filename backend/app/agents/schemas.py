"""Typed K7 agent step and run trace contracts."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.copilot.schemas import CopilotContextOut, CopilotSections
from app.knowledge.schemas import KnowledgeCitation

StepStatus = Literal["completed", "abstained", "skipped", "failed"]
StepKey = Literal[
    "asset_context",
    "knowledge_retrieval",
    "diagnostic_assistant",
    "parts_lookup",
    "maintenance_draft",
]


class AgentStepOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: StepKey
    title: str
    status: StepStatus
    simulated_duration_ms: int = Field(ge=0)
    duration_label: str
    summary: str
    source_refs: list[str]
    sources: list[KnowledgeCitation]


class CopilotRunOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    mode: Literal["local_deterministic"] = "local_deterministic"
    mode_label: str = "Local demo AI mode"
    provider: str = "local-deterministic"
    simulated: bool = True
    bounded: bool = True
    created_at: datetime
    message: str
    grounded: bool
    abstained: bool
    answer: str
    citations: list[KnowledgeCitation]
    sections: CopilotSections
    follow_ups: list[str]
    context: CopilotContextOut | None = None
    steps: list[AgentStepOut]
