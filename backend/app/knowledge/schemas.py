"""Knowledge-domain contracts for MFG VisualIQ (K1).

This module declares the shared document, chunk, provenance, approval, and
citation contracts consumed by K2-K8. It intentionally contains no extraction,
retrieval, or provider implementation yet.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

from app.schemas import DocumentOut

DocumentKind = Literal["manual", "sop", "datasheet", "wiring", "other"]
IngestionStatus = Literal["pending", "processing", "ready", "failed"]
ApprovalStatus = Literal["approved", "draft", "archived"]
DocumentProvenance = Literal["real_public", "synthetic"]
KnowledgeScope = Literal["plant", "asset", "part", "asset_type"]

DOCUMENT_KINDS: tuple[DocumentKind, ...] = ("manual", "sop", "datasheet", "wiring", "other")
INGESTION_STATUSES: tuple[IngestionStatus, ...] = ("pending", "processing", "ready", "failed")
APPROVAL_STATUSES: tuple[ApprovalStatus, ...] = ("approved", "draft", "archived")
DOCUMENT_PROVENANCES: tuple[DocumentProvenance, ...] = ("real_public", "synthetic")
KNOWLEDGE_SCOPES: tuple[KnowledgeScope, ...] = ("plant", "asset", "part", "asset_type")

SUPPORTED_INGESTION_EXTENSIONS: frozenset[str] = frozenset({".pdf", ".txt", ".md"})
EMBEDDING_DIM = 768
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
CHUNK_MAX_CHARS = 900
MAX_ERROR_MESSAGE_CHARS = 500

PROVENANCE_LABELS: dict[DocumentProvenance, str] = {
    "real_public": "Public source document",
    "synthetic": "Synthetic demo document",
}

INGESTION_TRANSITIONS: dict[IngestionStatus, frozenset[IngestionStatus]] = {
    "pending": frozenset({"processing", "failed"}),
    "processing": frozenset({"ready", "failed"}),
    "ready": frozenset({"processing"}),
    "failed": frozenset({"pending", "processing"}),
}
APPROVAL_TRANSITIONS: dict[ApprovalStatus, frozenset[ApprovalStatus]] = {
    "draft": frozenset({"approved", "archived"}),
    "approved": frozenset({"draft", "archived"}),
    "archived": frozenset({"draft"}),
}


def resolve_document_scope(
    *,
    plant_id: int | None = None,
    asset_id: int | None = None,
    type_part_id: int | None = None,
) -> KnowledgeScope:
    """Resolve document scope with S1 precedence: plant > asset > part > asset_type."""
    if plant_id is not None:
        return "plant"
    if asset_id is not None:
        return "asset"
    if type_part_id is not None:
        return "part"
    return "asset_type"


def validate_ingestion_transition(current: IngestionStatus, new: IngestionStatus) -> None:
    """Raise ValueError when an ingestion status transition is outside the contract."""
    if new not in INGESTION_TRANSITIONS[current]:
        raise ValueError(f"Invalid ingestion transition: {current} -> {new}")


def validate_approval_transition(current: ApprovalStatus, new: ApprovalStatus) -> None:
    """Raise ValueError when an approval status transition is outside the contract."""
    if new not in APPROVAL_TRANSITIONS[current]:
        raise ValueError(f"Invalid approval transition: {current} -> {new}")


class ExtractedPage(BaseModel):
    """One page (or the single page of a plain-text document) returned by extraction."""

    model_config = ConfigDict(extra="forbid")

    page: int = Field(ge=1)
    text: str = Field(min_length=1)


class ChunkDraft(BaseModel):
    """Structure-aware chunk emitted by K2 before persistence and embedding."""

    model_config = ConfigDict(extra="forbid")

    chunk_index: int = Field(ge=0)
    chunk_text: str = Field(min_length=1)
    page: int | None = Field(default=None, ge=1)
    section: str | None = Field(default=None, max_length=255)


class KnowledgeDocument(BaseModel):
    """Persistence-level document contract matching the S1 `documents` table."""

    model_config = ConfigDict(from_attributes=True)

    id: int = Field(gt=0)
    org_id: int = Field(gt=0)
    asset_type_id: int | None = None
    type_part_id: int | None = None
    plant_id: int | None = None
    asset_id: int | None = None
    title: str = Field(min_length=1, max_length=200)
    kind: DocumentKind
    file_name: str = Field(min_length=1, max_length=255)
    file_path: str = Field(min_length=1, max_length=512)
    size_bytes: int = Field(ge=0)
    status: IngestionStatus = "ready"
    error_message: str | None = Field(default=None, max_length=MAX_ERROR_MESSAGE_CHARS)
    revision: str = Field(default="1.0", min_length=1, max_length=32)
    approval_status: ApprovalStatus = "approved"
    provenance: DocumentProvenance = "real_public"
    uploaded_by: int | None = None
    uploaded_at: datetime
    approved_by: int | None = None
    approved_at: datetime | None = None
    indexed_at: datetime | None = None

    @computed_field
    @property
    def scope(self) -> KnowledgeScope:
        return resolve_document_scope(
            plant_id=self.plant_id,
            asset_id=self.asset_id,
            type_part_id=self.type_part_id,
        )

    @model_validator(mode="after")
    def validate_document_invariants(self) -> "KnowledgeDocument":
        if self.type_part_id is not None and self.asset_type_id is None:
            raise ValueError("Part-scoped documents require an asset_type_id.")
        if self.status == "failed" and not (self.error_message or "").strip():
            raise ValueError("Failed ingestion requires a non-empty error_message.")
        return self


class KnowledgeDocumentOut(BaseModel):
    """Public document metadata shape for knowledge listing endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int = Field(gt=0)
    org_id: int = Field(gt=0)
    asset_type_id: int | None = None
    type_part_id: int | None = None
    plant_id: int | None = None
    asset_id: int | None = None
    scope: KnowledgeScope = "asset_type"
    title: str = Field(min_length=1, max_length=200)
    kind: DocumentKind
    file_name: str = Field(min_length=1, max_length=255)
    size_bytes: int = Field(ge=0)
    status: IngestionStatus = "ready"
    error_message: str | None = Field(default=None, max_length=MAX_ERROR_MESSAGE_CHARS)
    revision: str = Field(default="1.0", min_length=1, max_length=32)
    approval_status: ApprovalStatus = "approved"
    provenance: DocumentProvenance = "real_public"
    uploaded_by: int | None = None
    uploaded_at: datetime


class KnowledgeChunk(BaseModel):
    """Persistence-level chunk contract matching the S1 `doc_chunks` table."""

    model_config = ConfigDict(from_attributes=True)

    id: int = Field(gt=0)
    document_id: int = Field(gt=0)
    chunk_index: int = Field(ge=0)
    chunk_text: str = Field(min_length=1)
    page: int | None = Field(default=None, ge=1)
    section: str | None = Field(default=None, max_length=255)
    embedding: list[float] | None = None
    embedding_model: str | None = Field(default=None, max_length=120)
    embedding_dim: int | None = Field(default=None, ge=1)
    search_tsv: str | None = None
    created_at: datetime

    @model_validator(mode="after")
    def validate_embedding_metadata(self) -> "KnowledgeChunk":
        if self.embedding is not None:
            if not self.embedding_model or self.embedding_dim is None:
                raise ValueError("Stored embeddings require embedding_model and embedding_dim.")
            if len(self.embedding) != self.embedding_dim:
                raise ValueError("Embedding length must equal embedding_dim.")
        return self


class KnowledgeCitation(BaseModel):
    """Citation reference shape reserved for K3/K5; IDs must point to stored chunks."""

    model_config = ConfigDict(extra="forbid")

    chunk_id: int = Field(gt=0)
    document_id: int = Field(gt=0)
    chunk_index: int = Field(ge=0)
    document_title: str = Field(min_length=1)
    scope: KnowledgeScope
    revision: str = Field(min_length=1)
    provenance: DocumentProvenance
    approval_status: ApprovalStatus = "approved"
    page: int | None = Field(default=None, ge=1)
    section: str | None = Field(default=None, max_length=255)
    excerpt: str = Field(min_length=1, max_length=500)
    score: float | None = None

    @model_validator(mode="after")
    def validate_citation_evidence(self) -> "KnowledgeCitation":
        if self.approval_status != "approved":
            raise ValueError("Citations may only reference approved documents.")
        return self


class KnowledgeSearchResponse(BaseModel):
    """Scoped search result for `GET /api/v1/knowledge/search`."""

    model_config = ConfigDict(extra="forbid")

    query: str
    results: list[KnowledgeCitation]
    total: int = Field(ge=0)
    retrieval_mode: str = "hybrid_rrf"


class KnowledgeDocumentPage(BaseModel):
    """Scoped document listing for `GET /api/v1/knowledge/documents`."""

    model_config = ConfigDict(extra="forbid")

    items: list[DocumentOut]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1)
