from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
Status = Literal[
    "DRAFT",
    "PENDING_APPROVAL",
    "OPEN",
    "AUTO_APPROVED",
    "IN_PROGRESS",
    "ON_HOLD",
    "SUBMITTED_QA",
    "CLOSED",
    "DISMISSED",
]
Tier = Literal["EMERGENCY_4H", "WARNING_24H_AUTO", "INSPECTION_ALERT"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Comment(Input):
    comments: Note | None = None


class DraftPatch(Comment):
    asset_id: int | None = Field(None, gt=0)
    type_part_id: int | None = Field(None, gt=0)
    title: Title | None = None
    description: Note | None = None
    safety_notes: Note | None = None
    missing_info: list[Note] | None = Field(None, max_length=50)
    evidence_urls: list[str] | None = None

    @field_validator("title", "asset_id", "evidence_urls")
    @classmethod
    def reject_null(cls, value):
        if value is None:
            raise ValueError("Field cannot be null.")
        return value


class DraftCreate(DraftPatch):
    asset_id: int = Field(gt=0)
    title: Title


class Reject(Comment):
    reason: Note


class Repair(Input):
    repair_notes: str = Field(min_length=5, max_length=10000)


class OrderOut(BaseModel):
    id: int
    org_id: int
    plant_id: int
    plant_name: str
    asset_id: int
    asset_name: str
    asset_tag: str
    model_key: str
    asset_type_name: str
    type_part_id: int | None
    part_label: str | None
    component_id: str | None
    rule_id: int | None
    alert_id: int | None
    tier: Tier
    status: Status
    source: Literal["manual", "telemetry"]
    created_by: int | None
    title: str
    description: str | None
    sla_deadline: datetime | None
    auto_approve_at: datetime | None
    assigned_tech_id: int | None
    assigned_tech_name: str | None
    approved_by: int | None
    approved_by_name: str | None
    approved_at: datetime | None
    closed_at: datetime | None
    closed_by: int | None
    hold_reason: str | None
    evidence_urls: list[str]
    repair_notes: str | None
    safety_notes: str | None
    missing_info: list[str] | None
    comments: str | None
    rejection_reason: str | None
    qa_notes: str | None
    ai_summary: str | None
    ai_compliance_summary: str | None
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at", "approved_at", "closed_at", "sla_deadline", "auto_approve_at")
    @classmethod
    def utc(cls, value):
        if value is None:
            return None
        return value.astimezone(timezone.utc) if value.tzinfo else value.replace(tzinfo=timezone.utc)


class OrderPage(BaseModel):
    items: list[OrderOut]
    total: int
    page: int
    page_size: int


class HistoryEntry(BaseModel):
    id: int
    user_id: int | None
    action: str
    created_at: datetime
    summary: str
    details_json: dict | None
