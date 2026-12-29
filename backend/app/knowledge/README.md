# Knowledge package (K1 contracts)

This package holds the K1 knowledge contracts and ingestion design for MFG VisualIQ.
K1 is **contract-only**: it adds typed Pydantic contracts, transition helpers, and
documentation. Ingestion, retrieval, Copilot, and agent behavior arrive in later K-tasks.

- `schemas.py` — Pydantic v2 contracts for `KnowledgeDocument`, `KnowledgeChunk`,
  `KnowledgeDocumentOut`, `KnowledgeCitation`, `ExtractedPage`, `ChunkDraft`,
  provenance labels, and ingestion/approval transition rules.
- `.planning/contracts/K1-knowledge-ingestion-contract.md` — authoritative schema,
  provenance/approval, scope, lifecycle, ingestion pipeline, and retrieval invariants.
- `backend/app/documents/hooks.py` — S1 no-op `on_document_uploaded` hook that K2 will
  implement without changing the S1 upload route contract.

## System of record

The existing S1 SQLAlchemy models in `backend/app/models/document.py` and migrations
`0001`–`0003` remain the database system of record. K1 does not edit Shaman-owned models
or migrations. Additive K2 field/index proposals are recorded in the contract for review.

## Key invariants

- Retrieval and citations use only documents with `status == "ready"` and
  `approval_status == "approved"` within the caller's organization and plant scope.
- Document scope precedence matches S1 `doc_to_out`: `plant > asset > part > asset_type`.
- Provenance is `real_public` or `synthetic`; synthetic demo documents must stay labelled.
- Chunk citations reference persisted `doc_chunks.id` values returned by retrieval; generated
  citation IDs are invalid.
