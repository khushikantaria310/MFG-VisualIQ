from datetime import datetime, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.knowledge import (
    APPROVAL_TRANSITIONS,
    CHUNK_MAX_CHARS,
    DOCUMENT_KINDS,
    DOCUMENT_PROVENANCES,
    EMBEDDING_DIM,
    INGESTION_TRANSITIONS,
    MAX_UPLOAD_BYTES,
    PROVENANCE_LABELS,
    SUPPORTED_INGESTION_EXTENSIONS,
    ChunkDraft,
    KnowledgeChunk,
    KnowledgeCitation,
    KnowledgeDocument,
    KnowledgeDocumentOut,
    resolve_document_scope,
    validate_approval_transition,
    validate_ingestion_transition,
)
from app.models import DocChunk, Document
from app.routers.documents import (
    ALLOWED_EXTENSIONS,
    ALLOWED_KINDS,
    ALLOWED_PROVENANCE,
    MAX_FILE_BYTES,
)


def _document_kwargs(**overrides):
    values = {
        "id": 1,
        "org_id": 1,
        "plant_id": 2,
        "title": "Pump maintenance SOP",
        "kind": "sop",
        "file_name": "pump_sop.md",
        "file_path": "generated-pump-sop.md",
        "size_bytes": 512,
        "status": "ready",
        "revision": "1.0",
        "approval_status": "approved",
        "provenance": "synthetic",
        "uploaded_by": 7,
        "uploaded_at": datetime(2026, 12, 29, tzinfo=timezone.utc),
    }
    values.update(overrides)
    return values


def test_k1_document_and_chunk_schemas_match_s1_models():
    assert set(KnowledgeDocument.model_fields) == {column.name for column in Document.__table__.columns}
    assert set(KnowledgeChunk.model_fields) == {column.name for column in DocChunk.__table__.columns}
    assert set(KnowledgeDocumentOut.model_fields) == {
        "id",
        "org_id",
        "asset_type_id",
        "type_part_id",
        "plant_id",
        "asset_id",
        "scope",
        "title",
        "kind",
        "file_name",
        "size_bytes",
        "status",
        "error_message",
        "revision",
        "approval_status",
        "provenance",
        "uploaded_by",
        "uploaded_at",
    }

    created = datetime(2026, 12, 29, tzinfo=timezone.utc)
    document = Document(
        id=1,
        org_id=1,
        plant_id=2,
        title="Pump maintenance SOP",
        kind="sop",
        file_name="pump_sop.md",
        file_path="generated-pump-sop.md",
        size_bytes=512,
        status="ready",
        error_message=None,
        revision="1.2",
        approval_status="approved",
        provenance="synthetic",
        uploaded_by=7,
        uploaded_at=created,
    )
    contract_doc = KnowledgeDocument.model_validate(document)
    assert contract_doc.scope == "plant"
    assert contract_doc.provenance == "synthetic"
    assert contract_doc.approval_status == "approved"

    chunk = DocChunk(
        id=5,
        document_id=1,
        chunk_index=0,
        chunk_text="Replace the drive-end bearing when vibration exceeds 4 mm/s.",
        page=2,
        section="Bearing replacement",
        embedding=[0.0] * EMBEDDING_DIM,
        embedding_model="deterministic-hash-768",
        embedding_dim=EMBEDDING_DIM,
        search_tsv=None,
        created_at=created,
    )
    contract_chunk = KnowledgeChunk.model_validate(chunk)
    assert contract_chunk.id == 5
    assert len(contract_chunk.embedding or []) == EMBEDDING_DIM
    assert contract_chunk.embedding_model == "deterministic-hash-768"


def test_k1_constants_align_with_s1_upload_contract():
    assert set(DOCUMENT_KINDS) == ALLOWED_KINDS
    assert set(DOCUMENT_PROVENANCES) == ALLOWED_PROVENANCE
    assert set(PROVENANCE_LABELS) == set(DOCUMENT_PROVENANCES)
    assert SUPPORTED_INGESTION_EXTENSIONS <= ALLOWED_EXTENSIONS
    assert SUPPORTED_INGESTION_EXTENSIONS == {".pdf", ".txt", ".md"}
    assert MAX_UPLOAD_BYTES == MAX_FILE_BYTES
    assert EMBEDDING_DIM == 768
    assert CHUNK_MAX_CHARS == 900


def test_k1_scope_precedence_matches_s1_doc_to_out():
    assert resolve_document_scope(plant_id=2, asset_id=3, type_part_id=4) == "plant"
    assert resolve_document_scope(asset_id=3, type_part_id=4) == "asset"
    assert resolve_document_scope(type_part_id=4) == "part"
    assert resolve_document_scope() == "asset_type"

    assert KnowledgeDocument.model_validate(_document_kwargs(plant_id=None, asset_id=3)).scope == "asset"
    assert (
        KnowledgeDocument.model_validate(
            _document_kwargs(plant_id=None, asset_id=None, asset_type_id=9, type_part_id=4)
        ).scope
        == "part"
    )
    assert (
        KnowledgeDocument.model_validate(
            _document_kwargs(plant_id=None, asset_id=None, type_part_id=None, asset_type_id=9)
        ).scope
        == "asset_type"
    )


def test_k1_ingestion_and_approval_transition_rules():
    allowed_ingestion = {
        ("pending", "processing"),
        ("pending", "failed"),
        ("processing", "ready"),
        ("processing", "failed"),
        ("ready", "processing"),
        ("failed", "pending"),
        ("failed", "processing"),
    }
    for current, next_states in INGESTION_TRANSITIONS.items():
        for next_state in next_states:
            assert (current, next_state) in allowed_ingestion
            validate_ingestion_transition(current, next_state)
    for current, next_states in INGESTION_TRANSITIONS.items():
        for next_state in ("pending", "processing", "ready", "failed"):
            if next_state not in next_states:
                with pytest.raises(ValueError):
                    validate_ingestion_transition(current, next_state)

    allowed_approval = {
        ("draft", "approved"),
        ("draft", "archived"),
        ("approved", "draft"),
        ("approved", "archived"),
        ("archived", "draft"),
    }
    for current, next_states in APPROVAL_TRANSITIONS.items():
        for next_state in next_states:
            assert (current, next_state) in allowed_approval
            validate_approval_transition(current, next_state)
    for current, next_states in APPROVAL_TRANSITIONS.items():
        for next_state in ("approved", "draft", "archived"):
            if next_state not in next_states:
                with pytest.raises(ValueError):
                    validate_approval_transition(current, next_state)


def test_k1_schema_validation_rejects_contract_violations():
    with pytest.raises(ValidationError):
        ChunkDraft(chunk_index=0, chunk_text="")
    with pytest.raises(ValidationError):
        ChunkDraft(chunk_index=-1, chunk_text="valid text")
    with pytest.raises(ValidationError):
        KnowledgeDocumentOut(
            id=1,
            org_id=1,
            title="Bad kind",
            kind="spreadsheet",
            file_name="bad.txt",
            size_bytes=10,
            uploaded_at=datetime(2026, 12, 29, tzinfo=timezone.utc),
        )
    with pytest.raises(ValidationError):
        KnowledgeDocument.model_validate(_document_kwargs(status="failed", error_message=None))
    with pytest.raises(ValidationError):
        KnowledgeDocument.model_validate(_document_kwargs(plant_id=None, asset_id=None, type_part_id=4))
    with pytest.raises(ValidationError):
        KnowledgeChunk(
            id=1,
            document_id=1,
            chunk_index=0,
            chunk_text="chunk",
            embedding=[0.0] * 8,
            embedding_model="deterministic-hash-768",
            embedding_dim=768,
            created_at=datetime(2026, 12, 29, tzinfo=timezone.utc),
        )
    with pytest.raises(ValidationError):
        KnowledgeCitation(
            chunk_id=1,
            document_id=1,
            chunk_index=0,
            document_title="Draft document",
            scope="plant",
            revision="1.0",
            provenance="synthetic",
            approval_status="draft",
            excerpt="Unapproved text",
        )


def test_k1_contract_document_documents_required_schemas():
    root = Path(__file__).resolve().parents[2]
    text = (root / ".planning" / "contracts" / "K1-knowledge-ingestion-contract.md").read_text(encoding="utf-8")
    required_sections = (
        "### 2.1 `documents` table",
        "### 2.2 `doc_chunks` table",
        "### 3.3 Approval state",
        "### 3.4 Provenance",
        "## 5. Ingestion design",
        "on_document_uploaded",
        "validate_ingestion_transition",
        "validate_approval_transition",
    )
    for marker in required_sections:
        assert marker in text
    assert "PENDING RESULT" not in text
