"""Typed K5 Copilot request/response contracts."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.knowledge.schemas import KnowledgeCitation


class CopilotChatIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=1000)
    asset_id: int | None = None
    type_part_id: int | None = None
    component_id: str | None = Field(default=None, max_length=128)
    top_k: int = Field(default=5, ge=1, le=10)


class CopilotSections(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sourced_facts: list[str]
    hypotheses: list[str]
    suggested_actions: list[str]


class CopilotContextOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    asset_id: int | None = None
    asset_name: str | None = None
    asset_tag: str | None = None
    plant_id: int | None = None
    type_part_id: int | None = None
    component_id: str | None = None
    component_label: str | None = None


class CopilotChatOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    mode: Literal["local_deterministic"] = "local_deterministic"
    mode_label: str = "Local demo AI mode"
    provider: str = "local-deterministic"
    grounded: bool
    abstained: bool
    answer: str
    citations: list[KnowledgeCitation]
    sections: CopilotSections
    follow_ups: list[str]
    context: CopilotContextOut | None = None
