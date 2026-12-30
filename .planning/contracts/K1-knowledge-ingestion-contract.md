# K1 Knowledge Contracts & Ingestion Design

**Status:** PROPOSED FOR REVIEW | **Owner:** Khushi (`khushikantaria310`) | **Reviewers:** Shaman, Pragathi | **Date:** 2026-12-29 | **Version:** 0.1.0 | **Branch:** `feat/khushi`

---

## Changelog (v0.1.0)

- Initial K1 knowledge contract: document/chunk persistence schema, provenance and approval states, ingestion pipeline design, scope rules, citation invariants, and test evidence.
- Declares typed Pydantic contracts in `backend/app/knowledge/schemas.py` without modifying Shaman-owned ORM models or Alembic migrations.
- Records additive K2 schema hypotheses for Shaman review (not applied in K1).

---

## Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| K1 implementation scope | Contract-only: typed schemas, transition helpers, and documentation; no runtime ingestion, retrieval, Copilot, or provider code | Shaman, Pragathi |
| Schema ownership | Keep S1 `backend/app/models/document.py` and migrations `0001`–`0005` unchanged; K1 proposes knowledge fields only [`PR-PLAN.md` Shared-file ownership] | Shaman |
| Document persistence schema | Existing `documents` columns are the baseline; additive K2 proposals (`approved_by`, `approved_at`, `indexed_at`, unique `doc_chunks(document_id, chunk_index)`) are documented below and require Shaman review/migration | Shaman |
| Ingestion statuses | `pending`, `processing`, `ready`, `failed` with explicit transition table; retrieval/citations exclude non-`ready` documents | Shaman, Pragathi |
| Approval statuses | `approved`, `draft`, `archived`; retrieval/citations require `approved`; transition rules below | Shaman, Pragathi |
| Provenance | `real_public` and `synthetic` (matches S1 `ALLOWED_PROVENANCE`); chunks/citations inherit parent document provenance; labels are explicit | Pragathi |
| Document scope | Precedence `plant > asset > part > asset_type`, matching existing `doc_to_out`; retrieval must combine scope with S2 plant enforcement | Shaman, Pragathi |
| Ingestion hook | Preserve S1 signature `on_document_uploaded(db, document, background_tasks=None)`; K1 leaves it a no-op; K2 implements scheduling/extraction | Shaman |
| Local embeddings | 768-dimensional vectors with `embedding_model` and `embedding_dim` metadata; deterministic local fallback always works without Azure or cloud keys | Shaman, Pragathi |
| Dependency additions | None in K1; K2 proposes `pymupdf4llm` and `numpy` for Pragathi's requirements consolidation | Pragathi |

---

## 1. Purpose and scope

K1 defines the contract for knowledge documents, chunks, provenance, approval state, and the ingestion design that K2–K8 implement [`PR-PLAN.md` K1; `REQUIREMENTS.md` KNOW-01, KNOW-02; `PROJECT_PLAN.md` Shared contracts].

**Acceptance for K1:** document/chunk/provenance/approval schema documented [`PR-PLAN.md` K1].

**What K1 delivers:**
- Pydantic v2 contracts and transition helpers in `backend/app/knowledge/schemas.py` and `backend/app/knowledge/__init__.py`.
- This contract document for the existing/ proposed database schema, enumeration rules, ingestion design, scope rules, and citation invariants.
- Contract tests in `backend/tests/test_k1_knowledge_contracts.py` verifying schema alignment with the S1 ORM models, validation rules, transitions, and documentation presence.
- Developer summary in `backend/app/knowledge/README.md`.

**What K1 does not deliver (later K-tasks):**
- **K2:** PDF/TXT/Markdown extraction, structure-aware chunking, embedding, persistence, hook implementation, and ingestion status updates. Existing S1 uploads remain `pending` in K1.
- **K3:** Search and retrieval providers/scoring (PostgreSQL full-text + vector/local fallback).
- **K4:** Knowledge Hub UI/API client.
- **K5–K7:** Copilot provider/grounded responses, Copilot UI, agent orchestrator/trace.
- **K8:** Golden-question RAG evaluation.
- No ORM model edits, migrations, dependency changes, route changes, feature flags, or Azure/Ollama calls are made in K1.

**Consumers:**
- **K2 (Khushi):** Implements extraction/chunking/embedding against these contracts.
- **K3 (Khushi):** Filters `ready` + `approved` chunks by approved scope and returns stored chunk references.
- **K4 (Khushi):** Renders document status, provenance, approval state, and error messages from the contract fields.
- **K5–K7 (Khushi):** Builds grounded Copilot citations, selected asset/component context, and agent traces on `KnowledgeCitation` and scoped retrieval.
- **Pragathi (P4/P6/P7):** Displays provenance/approval/status labels and knowledge surfaces from the shared contract [`UI_CONTRACTS.md`].
- **S1/S2/S3 (Shaman):** Owns the `Document`/`DocChunk` ORM tables, migrations, security dependencies, and asset/component identifiers the knowledge pipeline consumes.

---

## 2. Persistence schema (S1 baseline)

The schema below is the current, verified S1 system of record in `backend/app/models/document.py` and migrations `0001`–`0003`. K1 contract schemas mirror these fields; K1 does not modify the ORM or migrations.

### 2.1 `documents` table

| Column | SQL type | Null | Default | Contract notes |
|---|---|---|---|---|
| `id` | `Integer` PK autoincrement | No | — | Document identifier |
| `org_id` | `Integer` FK `organizations.id` | No | — | Indexed; single-organization tenancy boundary |
| `asset_type_id` | `Integer` FK `asset_types.id` on delete `CASCADE` | Yes | — | Indexed; asset-type catalog document when no narrower scope |
| `type_part_id` | `Integer` FK `type_parts.id` on delete `SET NULL` | Yes | — | Indexed; component-specific document; requires matching `asset_type_id` |
| `plant_id` | `Integer` FK `plants.id` on delete `CASCADE` | Yes | — | Indexed; plant-scoped document |
| `asset_id` | `Integer` FK `assets.id` on delete `CASCADE` | Yes | — | Indexed; machine-instance document |
| `title` | `String(200)` | No | — | Display title (1–200 chars) |
| `kind` | `String(32)` | No | — | `manual \| sop \| datasheet \| wiring \| other` [`app/schemas.py`] |
| `file_name` | `String(255)` | No | — | Original uploaded file name (sanitized basename) |
| `file_path` | `String(512)` | No | — | Generated stored name under `STORAGE_DIR`, never exposed in public API responses |
| `size_bytes` | `Integer` | No | — | Non-empty; max 25 MB enforced in S1 upload router |
| `status` | `String(24)` | No | `ready` (`server_default`) | Ingestion status: `pending \| processing \| ready \| failed`; S1 uploads are created `pending` |
| `error_message` | `Text` | Yes | — | Required when `status == failed`; cleared on successful re-index; max 500 chars in public contracts |
| `revision` | `String(32)` | No | `1.0` | Revision label shown in citations |
| `approval_status` | `String(24)` | No | `approved` (`server_default`) | Approval state: `approved \| draft \| archived` |
| `provenance` | `String(24)` | No | `real_public` (`server_default`) | Provenance: `real_public \| synthetic` |
| `uploaded_by` | `Integer` FK `users.id` on delete `SET NULL` | Yes | — | Uploader user ID |
| `uploaded_at` | `DateTime(timezone=True)` | No | `utcnow` | Upload timestamp |

Relationships: `Document.chunks` (`cascade="all, delete-orphan"`, ordered by `DocChunk.chunk_index`); optional relationships to `AssetType`, `TypePart`, `Plant`, `Asset`, and `User`.

### 2.2 `doc_chunks` table

| Column | SQL type | Null | Default | Contract notes |
|---|---|---|---|---|
| `id` | `Integer` PK autoincrement | No | — | **Stable citation chunk ID**; citations must reference persisted IDs |
| `document_id` | `Integer` FK `documents.id` on delete `CASCADE` | No | — | Indexed; parent document |
| `chunk_index` | `Integer` | No | `0` | Zero-based deterministic order per document |
| `chunk_text` | `Text` | No | — | Extracted chunk text; table headers preserved for markdown tables |
| `page` | `Integer` | Yes | — | 1-based source page from extraction (`null` when unavailable) |
| `section` | `String(255)` | Yes | — | Nearest markdown heading/section title (`null` when unavailable) |
| `embedding` | `EmbeddingVector(768)` | Yes | — | `Vector(768)` when PostgreSQL pgvector is active, otherwise JSON 768-float array [`app/models/types.py`] |
| `embedding_model` | `String(120)` | Yes | — | Embedding model identifier, e.g. `nomic-embed-text` or `deterministic-hash-768` |
| `embedding_dim` | `Integer` | Yes | — | Must equal embedding vector length (768) when embedding is present |
| `search_tsv` | `SearchTSVector()` | Yes | — | PostgreSQL `TSVECTOR` English full-text vector; `Text` on SQLite |
| `created_at` | `DateTime(timezone=True)` | No | `utcnow` | Chunk creation timestamp |

### 2.3 Proposed additive K2 fields/indexes (NOT applied in K1)

These are proposals for Shaman schema/migration review; K1 does not edit models or migrations [`PR-PLAN.md` Shared-file ownership].

| Proposed change | Type / rule | Purpose |
|---|---|---|
| `documents.approved_by` | `Integer` FK `users.id` on delete `SET NULL`, nullable | Audit who approved a document |
| `documents.approved_at` | `DateTime(timezone=True)`, nullable | Audit when approval state became `approved` |
| `documents.indexed_at` | `DateTime(timezone=True)`, nullable | Visible last successful indexing timestamp |
| `UNIQUE (document_id, chunk_index)` on `doc_chunks` | Unique constraint/index | Guarantees deterministic, duplicate-free chunks per document |

If approved, Shaman owns the Alembic revision (proposed name `0006_knowledge_contract_fields`) and model updates. K2 will not add these columns by direct edit.

### 2.4 Typed contracts

Implemented in `backend/app/knowledge/schemas.py`:

- `KnowledgeDocument` (from-attributes ORM view; includes computed `scope` and invariants).
- `KnowledgeDocumentOut` (public listing/status shape; matches S1 `DocumentOut` fields plus additive `error_message`).
- `KnowledgeChunk` (from-attributes ORM view; validates embedding metadata).
- `KnowledgeCitation` (reserved citation reference shape; only `approved` documents; persisted `chunk_id`).
- `ExtractedPage` and `ChunkDraft` (K2 extraction/chunking outputs).
- Enumerations/constants and `resolve_document_scope`, `validate_ingestion_transition`, `validate_approval_transition`.

---

## 3. Enumerations, provenance, and approval

### 3.1 Document kind

`manual | sop | datasheet | wiring | other` — unchanged from S1 `DocumentKind` and `ALLOWED_KINDS` [`app/schemas.py`, `app/routers/documents.py`].

### 3.2 Ingestion status lifecycle

Values: `pending | processing | ready | failed`.

| Current | Allowed next states | Meaning |
|---|---|---|
| `pending` | `processing`, `failed` | Stored metadata exists; extraction not started. `failed` covers pre-processing rejection (for example unsupported extraction type). |
| `processing` | `ready`, `failed` | Extraction/chunking/embedding/indexing in progress. |
| `ready` | `processing` | Chunks indexed; retrieval eligible only when also `approval_status == approved`. `processing` is used for explicit re-index. |
| `failed` | `pending`, `processing` | Ingestion failed with visible `error_message`; retry or re-upload allowed. |

Rules:
- New uploads start `pending` (existing S1 upload routers create `pending` documents).
- S1 in K1 leaves all uploads `pending` because `on_document_uploaded` is a no-op; visible status is required by K2/K4.
- `error_message` is set only for `failed`, truncated to 500 characters, and cleared on successful completion.
- Successful `ready` state requires at least one stored chunk; empty/failed extraction must end `failed` rather than fabricating chunk text.
- `validate_ingestion_transition(current, new)` enforces this table; out-of-table transitions raise `ValueError`.

### 3.3 Approval state

Values: `approved | draft | archived`.

| Status | Retrieval/citation eligible? | Meaning |
|---|---|---|
| `approved` | Yes (when `status == ready`) | Human-approved evidence; Copilot may cite chunks from this document. |
| `draft` | No | Uploaded/ingested but not approved; must be excluded from retrieval and citations. |
| `archived` | No | Retired/superseded document; retained for history, excluded from retrieval. |

Allowed transitions (`validate_approval_transition`):

| Current | Allowed next states |
|---|---|
| `draft` | `approved`, `archived` |
| `approved` | `draft`, `archived` |
| `archived` | `draft` |

Permissions (aligned with S2):
- `admin` can approve/change approval state for organization documents.
- `plant_admin` can only change plant/asset documents in the user's own plant; cannot write organization-wide `asset_type`/part catalog documents.
- `technician` and `approver` are read-only for documents.
- S1 upload defaults remain `approval_status = approved` for backward compatibility and seeded demo usability. K2/K4 may introduce explicit draft/approval workflows without changing the enum values; any mutation endpoint must enforce S2 roles/plant scope and the transition table.

### 3.4 Provenance

Values: `real_public | synthetic` (matches S1 `ALLOWED_PROVENANCE`).
- `synthetic`: generated demo documents (seeded pump manual, preventive-maintenance SOP, service bulletin, closed-WO records); must carry the explicit label **"Synthetic demo document"**.
- `real_public`: genuinely public reference documents only; label **"Public source document"**. Never relabel synthetic content as `real_public`.
- Provenance is stored on `documents` and inherited by every chunk/citation from its parent document; citations must include `provenance` and `revision`.
- S1 upload forms accept `provenance` and validate membership; the default `real_public` is preserved for backward compatibility. K4 upload UI must require an explicit choice rather than silently defaulting synthetic/test content.

---

## 4. Scope and access rules

### 4.1 Scope precedence

`resolve_document_scope(plant_id, asset_id, type_part_id)` and `KnowledgeDocument.scope` follow existing S1 `doc_to_out` precedence:

1. `plant` — `plant_id` is non-null.
2. `asset` — `plant_id` is null and `asset_id` is non-null.
3. `part` — `plant_id` and `asset_id` are null and `type_part_id` is non-null; must also have `asset_type_id`.
4. `asset_type` — all four nullable scope IDs are null (organization-wide catalog document).

Invariants:
- `org_id` is always required and is the outer isolation boundary.
- `type_part_id` must belong to the supplied `asset_type_id` (enforced by S1 upload route).
- Scope precedence is preserved in list/search/citation responses; never infer a broader scope for a narrower document.

### 4.2 Plant and role enforcement (S2)

Knowledge endpoints must reuse `resolve_scoped_plant_id` and `enforce_plant_scope` from `app.security` rather than reimplementing checks [`S2-roles-plant-scope-contract.md` Section 7]:
- Non-admin `plant_admin`, `technician`, `approver` are restricted to `current_user.plant_id`; requesting another plant or having `plant_id = null` returns `403 forbidden_plant`.
- Organization-wide `asset_type` and `part` catalog documents are readable within the same `org_id` by all roles; writes to them remain `admin`-only.
- Plant-scoped and asset-scoped documents (and chunks) must enforce the user's plant scope on read, search, citation, and download.
- Retrieval always filters by `Document.org_id == current_user.org_id`, `Document.status == "ready"`, `Document.approval_status == "approved"`, plus effective asset/asset-type/part/plant scope conditions.

---

## 5. Ingestion design (implemented in K2)

K1 documents the pipeline; K2 implements it behind the S1 hook. No extraction code is added in K1.

### 5.1 Entry points and storage

- S1 upload routes (`POST /api/v1/asset-types/{type_id}/documents`, `/plants/{plant_id}/documents`, `/assets/{asset_id}/documents`) remain unchanged and call `app.documents.hooks.on_document_uploaded(db, document, background_tasks)`.
- Upload validation/quotas remain in `app/routers/documents.py`: allowed extensions `{".pdf", ".docx", ".txt", ".md", ".png", ".jpg", ".jpeg"}`, non-empty, max 25 MB, generated UUID storage filename under `STORAGE_DIR` (outside public directory), metadata persisted with `status = "pending"`, `approval_status = "approved"`, explicit `provenance`, `revision`.
- The hook signature stays exactly `on_document_uploaded(db: Session, document: Document, background_tasks: BackgroundTasks | None = None) -> None`. K1 keeps the S1 no-op; K2 schedules background ingestion (synchronous under tests) and updates status.

### 5.2 Supported extraction inputs

| Extension | Extraction behavior (K2 design) |
|---|---|
| `.txt`, `.md` | Decode UTF-8 (`errors="replace"`), single logical page `page = 1`, preserve text. Markdown structure drives chunk sections. |
| `.pdf` | Extract page-by-page markdown with `pymupdf4llm` (`to_markdown(..., page_chunks=True)`); infer 1-based page numbers from metadata/order; skip empty pages; preserve order. |
| `.docx`, `.png`, `.jpg`, `.jpeg` | Accepted/stored by S1 upload for compatibility, but outside K2 extraction scope. Mark `status = "failed"` with an explicit `error_message` such as "Extraction supports PDF, TXT, and Markdown files." rather than fabricating text. |

Failure rules:
- Missing file on disk, unreadable/corrupt file, extraction exception, or no extractable text → `status = "failed"` with a safe `error_message` (≤500 chars); never store placeholder/fabricated content as source text.

### 5.3 Structure-aware chunking

- Target max chunk size `CHUNK_MAX_CHARS = 900` characters (K2 may tune constants behind the contract).
- Parse markdown heading lines (`#`–`####`) to update `section` (truncate to 255 chars); default section `"Overview"` when no heading precedes content.
- Markdown tables: keep the table header row and separator row at the start of any chunk that splits table body rows so table context is preserved.
- Emit `ChunkDraft` objects with deterministic zero-based `chunk_index`, non-empty `chunk_text`, optional 1-based `page`, and `section`.
- Preserve source order; chunks must be reproducible for the same file.
- Store chunk metadata needed for citations: `page`, `section`, parent `document_id`, and inherited document metadata (`title`, `kind`, `revision`, `provenance`).

### 5.4 Embeddings and search index

- Embedding dimension: 768 (`EMBEDDING_DIM`).
- Local deterministic hash embedding fallback is always available offline without Azure/Ollama; optional local Ollama embeddings may be used when configured. Every stored embedding records `embedding_model` and `embedding_dim`; arrays must match `embedding_dim`.
- Storage: `EmbeddingVector(768)` persists as pgvector `Vector(768)` when PostgreSQL vector support is active, otherwise JSON float array [`app/models/types.py`].
- Full-text index: on PostgreSQL, set `search_tsv = to_tsvector('english', chunk_text)`; on SQLite `search_tsv` remains `NULL` and K3 uses deterministic lexical fallback.
- K3 combines vector cosine and lexical/keyword ranking (RRF hybrid) behind one retrieval interface; K1/K2 do not implement search.

### 5.5 Idempotency, failure, and visibility

- Re-ingesting/re-indexing a document replaces its chunks: delete existing chunks for `document_id`, insert new ordered chunks, then mark `ready` with `error_message = None` (and `indexed_at` if approved). Do not duplicate chunks on repeated runs.
- Incomplete/failed ingestion must not leave the document eligible for retrieval: status is `failed` (or stays `processing`) and retrieval filters it out. Roll back partial chunk writes; preserve safe error details only.
- Status transitions must pass `validate_ingestion_transition`.
- API visibility: `KnowledgeDocumentOut`/`DocumentOut` expose `status`, `error_message` (additive K2 field; existing S1 response omits it), `revision`, `approval_status`, `provenance`, `scope`, and upload metadata. UI labels must distinguish loading/processing, ready, failed with fix guidance, and synthetic provenance [`UI_CONTRACTS.md`].
- Audit events (`write_audit`) for document upload/delete remain in S1; K2 may add ingestion completion/failure audit entries without changing contracts.

---

## 6. API contract touchpoints

**Existing S1 endpoints (unchanged in K1):**
- `GET/POST /api/v1/asset-types/{type_id}/documents`
- `GET/POST /api/v1/plants/{plant_id}/documents`
- `GET/POST /api/v1/assets/{asset_id}/documents`
- `GET /api/v1/documents/{doc_id}/download`
- `DELETE /api/v1/documents/{doc_id}`

**Existing S1 `DocumentOut` fields** [`app/schemas.py`]: `id`, `org_id`, `asset_type_id`, `type_part_id`, `plant_id`, `asset_id`, `scope`, `part_label`, `component_id`, `title`, `kind`, `file_name`, `size_bytes`, `status`, `revision`, `approval_status`, `provenance`, `uploaded_by`, `uploaded_by_name`, `uploaded_at`.

**Additive K2 response proposal:** include `error_message: str | null` in document list/detail responses so failed ingestion is actionable; no existing field is removed or renamed.

**Future routes from `API_CONTRACTS.md` (not implemented in K1):**
- `GET/POST/DELETE /api/v1/knowledge/documents` — K2/K4 implementation; upload/list/remove/index status.
- `GET /api/v1/knowledge/search` — K3 implementation; returns stored chunk evidence with excerpts/citation fields.
- `POST /api/v1/copilot/chat`, `GET /api/v1/copilot/runs/{run_id}` — K5/K7.
- Any approval mutation endpoint added by K2/K4 must enforce S2 roles/plant scope and `validate_approval_transition`; it is not part of K1.

---

## 7. Citation and abstention invariants (foundation for K3/K5)

- Citations must reference persisted `doc_chunks.id` values returned by retrieval; generated/fabricated citation IDs or chunk text are invalid [`API_CONTRACTS.md`; `REQUIREMENTS.md` COP-01/COP-02].
- Every citation carries `chunk_id`, `document_id`, `document_title`, `scope`, `revision`, `provenance`, `approval_status = approved`, `page`, `section`, `excerpt` (verbatim excerpt from stored `chunk_text`), and optional retrieval score (`KnowledgeCitation`).
- Only `status == ready` and `approval_status == approved` documents are eligible; `draft`/`archived`/pending/processing/failed documents are excluded.
- If no approved retrieved evidence is sufficient, Copilot must abstain with an explicit no-evidence answer and empty citations (K5); no answer may invent sources.
- Provenance/revision/page/section must be preserved from stored rows through retrieval to citation response.

---

## 8. Dependencies and configuration

- **K1:** uses only existing `pydantic` dependency; adds none.
- **Proposed K2 requirements (for Pragathi's consolidation, not added here):** `pymupdf4llm>=0.0.17` for PDF extraction and `numpy>=2.0.0` for local vectors/scoring. Optional `pgvector>=0.3.6` remains supported by the existing migration `0003` JSON/vector fallback.
- **Proposed K5+ requirements:** provider SDKs (optional Azure OpenAI/local Ollama HTTP) added only when K5 starts; local deterministic mode must remain available without keys or network.
- No new environment variables are required in K1. Any future `OLLAMA_*`/`AZURE_*` keys must stay server-side in `backend/.env` and never be exposed to the browser.

---

## 9. Verification and acceptance evidence

K1 verification commands run from `backend/` on branch `feat/khushi` (Python 3.14.10 in the existing backend virtualenv, SQLite/offline fallback):

- `TEST_USE_POSTGRES=0 python -m pytest -q` — **65 passed** (59 S1/S2/S3 baseline tests + 6 K1 contract tests)
- `python -m ruff check .` — **All checks passed!**
- Contract alignment is also asserted by `backend/tests/test_k1_knowledge_contracts.py`:
  - `KnowledgeDocument` and `KnowledgeChunk` fields exactly cover existing `documents`/`doc_chunks` ORM columns.
  - `DOCUMENT_KINDS` / `DOCUMENT_PROVENANCES` align with S1 `ALLOWED_KINDS` / `ALLOWED_PROVENANCE`.
  - Scope precedence, ingestion/approval transitions, provenance labels, citation evidence gating, and this document's required schema sections are checked.

**K1 acceptance mapping:**
- Document schema documented: Section 2.1 + `KnowledgeDocument` / `KnowledgeDocumentOut`.
- Chunk schema documented: Section 2.2 + `KnowledgeChunk` / `ChunkDraft`.
- Provenance schema documented: Section 3.4 + `DOCUMENT_PROVENANCES` / `PROVENANCE_LABELS`.
- Approval schema documented: Section 3.3 + `APPROVAL_STATUSES` / `APPROVAL_TRANSITIONS`.
- Ingestion design documented: Section 5 + hook contract.
- No Shaman-owned model/migration files edited; no runtime behavior claimed beyond existing S1 tests.

---

## 10. Honest limitations

- **Contract-only K1:** ingestion, chunking, embeddings, retrieval, Copilot, and agent trace are design/contracts only; they are not implemented or verified at runtime in K1.
- **Existing S1 upload behavior unchanged:** documents uploaded in K1 remain `pending` because `on_document_uploaded` is still the S1 no-op.
- **Additive fields/indexes in Section 2.3 are proposals**, not applied to the database until Shaman reviews and adds a migration.
- **Supported extraction types in K2 design are PDF, TXT, and Markdown only.** Legacy `.docx` and image uploads remain accepted/stored by S1 but are out of K2 extraction scope and must be reported as failed with a clear message rather than silently indexed.
- **No live AI or Azure verification:** deterministic local mode is the contract baseline; optional providers are not configured or tested in K1.
- **Single-organization tenancy and local storage** remain POC constraints [`PROJECT_PLAN.md`, `REQUIREMENTS.md` Out of scope].
- **No citations/Copilot results are claimed** until K3/K5 implementations and tests exist.

---

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Khushi (`khushikantaria310`) | Author/owner: K1 schemas, ingestion design, tests, and scope boundaries | Proposed | 2026-12-29 |
| Shaman (`shaman177`) | Document/chunk fields align with S1 ORM; additive field/index migration proposals; hook signature and S2 scope integration | | |
| Pragathi (`pragathiprabhu13`) | Status/provenance/approval labels, API response fields, and K2 dependency proposals | | |

---

## Evidence log

Files read to produce this contract:
- `.planning/PR-PLAN.md`, `.planning/PROJECT_PLAN.md`, `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md`, `.planning/STATE.md`
- `.planning/contracts/API_CONTRACTS.md`, `UI_CONTRACTS.md`, `CONTRACTS-INDEX.md`
- `.planning/contracts/S1-foundation-contract.md`, `S2-roles-plant-scope-contract.md`, `S3-asset-component-contract.md`
- `README.md`, `backend/README.md`
- `backend/app/models/document.py`, `backend/app/models/types.py`, `backend/app/models/__init__.py`
- `backend/app/documents/hooks.py`, `backend/app/routers/documents.py`
- `backend/app/schemas.py`, `backend/app/security.py`
- `backend/alembic/versions/0001_initial.py`, `0002_plant_asset_documents.py`, `0003_full_platform_schema.py`, `0004_plant_admin_and_scope.py`, `0005_asset_component_metadata.py`
- `backend/tests/conftest.py`, `backend/tests/test_s1_foundation.py`
