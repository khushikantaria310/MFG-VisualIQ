# Knowledge package (K1 contracts + K2 ingestion)

This package holds the K1 knowledge contracts and the K2 local ingestion pipeline.

- `schemas.py` — Pydantic v2 contracts for `KnowledgeDocument`, `KnowledgeChunk`,
  `KnowledgeDocumentOut`, `KnowledgeCitation`, `ExtractedPage`, `ChunkDraft`,
  provenance labels, and ingestion/approval transition rules.
- `extraction.py` — K2 PDF (`pymupdf4llm`), TXT, and Markdown extraction with safe errors.
- `chunking.py` — K2 structure-aware chunking (`CHUNK_MAX_CHARS = 900`), heading sections,
  table header preservation, deterministic ordering.
- `embeddings.py` — K2 deterministic offline 768-dim hash embeddings (`deterministic-hash-768`).
- `ingestion.py` — K2 pipeline behind `on_document_uploaded`: status transitions, chunk
  replacement, `indexed_at`, safe failures, PostgreSQL `search_tsv`.
- `retrieval.py` — K3 scoped hybrid retrieval over ready+approved chunks: vector cosine
  plus PostgreSQL tsquery/rank (SQLite lexical fallback), fused with RRF into
  `KnowledgeCitation` results from persisted chunk IDs.
- `context.py` — shared scoped asset/component context resolution for K3 search and K5 Copilot.
- `app/routers/knowledge.py` — K3 `GET /api/v1/knowledge/search`; K4
  `GET/POST/DELETE /api/v1/knowledge/documents` (scoped list/upload/remove).
- `app/copilot/` — K5 grounded Copilot provider boundary (`providers.py`), service
  (`service.py`) and `POST /api/v1/copilot/chat` (`app/routers/copilot.py`): local
  deterministic mode answers only from retrieved approved citations or abstains.
- `.planning/contracts/K1-knowledge-ingestion-contract.md` — authoritative schema,
  provenance/approval, scope, lifecycle, ingestion pipeline, and retrieval invariants.
- `backend/app/documents/hooks.py` — S1/K2 `on_document_uploaded` hook scheduling ingestion.

Retrieval, Copilot, and agent behavior arrive in later K-tasks (K3–K8).

## System of record

The SQLAlchemy models in `backend/app/models/document.py` and migrations `0001`–`0006`
are the database system of record. `0006_knowledge_contract_fields` applies the K1 §2.3
additive fields (`documents.approved_by`, `approved_at`, `indexed_at`) and the unique
`(document_id, chunk_index)` index on `doc_chunks` after `s6_work_order_drafts`.

## Key invariants

- Retrieval and citations use only documents with `status == "ready"` and
  `approval_status == "approved"` within the caller's organization and plant scope.
- Document scope precedence matches S1 `doc_to_out`: `plant > asset > part > asset_type`.
- Provenance is `real_public` or `synthetic`; synthetic demo documents must stay labelled.
- Chunk citations reference persisted `doc_chunks.id` values returned by retrieval; generated
  citation IDs are invalid.
- Failed ingestion stores no chunks and reports a safe `error_message` (≤500 chars).
