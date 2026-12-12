# Requirements: MFG VisualIQ

**Defined:** 2026-12-13  
**Core Value:** Give manufacturing users a visual, knowledge-aware workspace for understanding equipment and preparing safe, reviewable operational workflows from grounded demo evidence.

## v1 Requirements

### Platform foundation
- [ ] **PLAT-01**: Native local setup with PostgreSQL primary, SQLite/NumPy test fallback, explicit `.env` loading, seed/reset commands, and no Docker requirement.
- [ ] **PLAT-02**: Four demo roles — Admin, Plant Admin, Technician, Approver — with backend-enforced role and plant access on every business endpoint.
- [ ] **PLAT-03**: Stable typed API contracts, FastAPI OpenAPI docs, migrations, safe errors, restricted CORS, upload validation, generated storage names, and no script execution.

### Visual asset workspace
- [ ] **ASSET-01**: Overview shows seeded demo metrics, activity, maintenance breakdown, and recent Copilot/agent runs.
- [ ] **ASSET-02**: Asset Explorer supports search/filter, pump detail, component tree, synchronized 3D selection, metadata, tabs, and explicit illustrative geometry labelling.
- [ ] **ASSET-03**: Centrifugal pump includes casing, impeller, shaft, bearings, coupling, motor, and seal with mesh/group names equal to component IDs.
- [ ] **STUDIO-01**: Asset Studio validates image uploads, persists intake jobs, shows lifecycle status, and provides a copyable/downloadable task package without pretending to create real CAD.

### Knowledge and AI
- [ ] **KNOW-01**: Knowledge Hub supports PDF, TXT, Markdown upload, extraction, structure-aware chunks, source metadata, approval state, local search, excerpts, and index deletion.
- [ ] **KNOW-02**: Seed synthetic pump manual, preventive-maintenance SOP, and service bulletin with provenance labels.
- [ ] **COP-01**: Copilot retrieves approved local chunks before answering, returns genuine citations/previews, selected asset/component context, follow-ups, and deterministic local fallback.
- [ ] **COP-02**: Copilot abstains when evidence is insufficient and distinguishes sourced facts, hypotheses, and suggested actions.
- [ ] **AGENT-01**: Bounded trace shows Asset Context, Knowledge Retrieval, Diagnostic Assistant, Parts Lookup, and optional Maintenance Draft steps with status, duration label, summaries, and sources.

### Maintenance and integrations
- [ ] **MAINT-01**: Maintenance Center supports local demo work-order drafts, editing, evidence references, safety notes, missing information, submit-for-approval, approve/reject comments, and history.
- [ ] **INT-01**: Integrations shows ERP/BOM, CMMS, Azure OpenAI, Azure AI Search, and local storage with honest mock/configured status and working mock/real checks.
- [ ] **SET-01**: Settings/About shows POC mode, provider state, data location, version, stack, limitations, and no-machine-control disclaimer.

### Quality
- [ ] **QUAL-01**: Unit/API tests cover services, state transitions, uploads/path traversal, citation correctness, no-evidence abstention, and work orders.
- [ ] **QUAL-02**: Frontend typecheck, lint, build, Vitest, one Playwright happy path, and golden-question RAG evaluation run successfully.
- [ ] **QUAL-03**: README and `docs/POC_LIMITATIONS_AND_PRODUCTION_BACKLOG.md` contain exact local commands, Windows/macOS/Linux notes, reset instructions, and production backlog.

## Out of scope
- Production OIDC/RBAC, multi-tenant isolation, compliance certification, HA, Kubernetes, Terraform, Kafka, PLC/machine control, real CMMS writes, unrestricted autonomous agents, and real image-to-CAD generation.

## Traceability
| Requirement group | Owner | Planned phase |
|---|---|---|
| PLAT, ASSET | Shaman | Foundation and asset migration |
| KNOW, COP, AGENT | Pragathi | Knowledge and AI |
| ASSET overview shell, STUDIO, MAINT UI, INT, SET, QUAL integration | Khushi | Product shell and integration |

*Status remains unchecked until implementation and verification are complete.*
