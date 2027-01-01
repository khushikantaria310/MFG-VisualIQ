"""K8 golden-question RAG evaluation corpus, cases, and checks."""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.orchestrator import run_agent
from app.knowledge.context import KnowledgeContext
from app.knowledge.ingestion import ingest_document
from app.models import Asset, DocChunk, Document, Organization, Plant, TypePart, User, WorkOrder
from app.scope import visible_documents
from app.seed import seed_demo_data

EXPECTED_STEP_KEYS = [
    "asset_context",
    "knowledge_retrieval",
    "diagnostic_assistant",
    "parts_lookup",
    "maintenance_draft",
]

GOLDEN_DOCUMENTS: tuple[dict[str, Any], ...] = (
    {
        "key": "bearing_sop",
        "title": "Pump bearing maintenance SOP",
        "kind": "sop",
        "scope": "plant",
        "plant_code": "MAIN",
        "provenance": "synthetic",
        "approval_status": "approved",
        "file_name": "bearing-sop.md",
        "content": (
            "# Bearing Inspection\n\n"
            "Inspect the drive-end bearing every 4000 operating hours using a vibration meter.\n\n"
            "A worn bearing may cause vibration above 4 mm/s.\n\n"
            "Replace the bearing if clearance exceeds the manual limit.\n"
        ),
    },
    {
        "key": "nis_manual",
        "title": "NIS pump service manual",
        "kind": "manual",
        "scope": "asset_type",
        "model_key": "nis_50_32_160",
        "provenance": "synthetic",
        "approval_status": "approved",
        "file_name": "nis-manual.md",
        "content": (
            "# Impeller Clearance\n\n"
            "The NIS pump impeller wear ring clearance must be measured with a feeler gauge.\n\n"
            "# Seal Handling\n\n"
            "Inspect the mechanical seal for leakage after every outage.\n"
        ),
    },
    {
        "key": "impeller_guide",
        "title": "Impeller handling guide",
        "kind": "manual",
        "scope": "part",
        "model_key": "nis_50_32_160",
        "component_id": "impeller",
        "provenance": "synthetic",
        "approval_status": "approved",
        "file_name": "impeller-guide.md",
        "content": (
            "# Impeller Installation\n\n"
            "Inspect the impeller for erosion before installation.\n\n"
            "Tighten the impeller nut to 45 Nm using the approved torque wrench.\n"
        ),
    },
    {
        "key": "nis01_notes",
        "title": "NIS-01 outage notes",
        "kind": "other",
        "scope": "asset",
        "asset_tag": "NIS-01",
        "provenance": "synthetic",
        "approval_status": "approved",
        "file_name": "nis01-outage.md",
        "content": (
            "# Coupling Alignment\n\n"
            "Coupling alignment for NIS-01 was recorded at 0.04 mm after the last outage.\n\n"
            "Verify the coupling alignment with a laser alignment tool.\n"
        ),
    },
    {
        "key": "draft_note",
        "title": "Draft calibration note",
        "kind": "other",
        "scope": "plant",
        "plant_code": "MAIN",
        "provenance": "synthetic",
        "approval_status": "draft",
        "file_name": "draft-note.md",
        "content": (
            "# Draft Calibration\n\n"
            "Draft-only calibration token k8draftcalibration must not be retrieved.\n"
        ),
    },
    {
        "key": "plant_b_note",
        "title": "Plant B shift notes",
        "kind": "other",
        "scope": "plant",
        "plant_code": "PLANT-B",
        "provenance": "synthetic",
        "approval_status": "approved",
        "file_name": "plant-b.md",
        "content": (
            "# Away Plant Procedure\n\n"
            "Away-only procedure token k8awayplanttoken applies only to Plant B bottling.\n"
        ),
    },
)


@dataclass(frozen=True)
class GoldenCase:
    name: str
    question: str
    user_role: str = "admin"
    asset_tag: str | None = None
    component_id: str | None = None
    expect_abstain: bool = False
    expected_document: str | None = None
    expect_maintenance_draft: bool = False


GOLDEN_CASES: tuple[GoldenCase, ...] = (
    GoldenCase(
        name="plant_sop_bearing_interval",
        question="How often should I inspect the drive-end bearing?",
        expected_document="Pump bearing maintenance SOP",
        expect_maintenance_draft=True,
    ),
    GoldenCase(
        name="asset_type_impeller_clearance",
        question="What is the NIS pump impeller wear ring clearance?",
        asset_tag="NIS-01",
        expected_document="NIS pump service manual",
    ),
    GoldenCase(
        name="part_impeller_torque",
        question="What torque should be used to tighten the impeller nut?",
        asset_tag="NIS-01",
        component_id="impeller",
        expected_document="Impeller handling guide",
    ),
    GoldenCase(
        name="asset_coupling_alignment",
        question="What coupling alignment was recorded for NIS-01?",
        asset_tag="NIS-01",
        expected_document="NIS-01 outage notes",
    ),
    GoldenCase(
        name="draft_document_excluded",
        question="What is the draft-only calibration token k8draftcalibration?",
        expect_abstain=True,
    ),
    GoldenCase(
        name="unmatched_question_abstains",
        question="zzzzunmatchedquestion k8nothing",
        expect_abstain=True,
    ),
    GoldenCase(
        name="org_admin_sees_other_plant",
        question="Where does the away-only procedure token k8awayplanttoken apply?",
        expected_document="Plant B shift notes",
    ),
    GoldenCase(
        name="technician_plant_scope_abstains",
        question="Where does the away-only procedure token k8awayplanttoken apply?",
        user_role="technician",
        expect_abstain=True,
    ),
)


@dataclass
class EvalWorkspace:
    org_id: int
    main_plant_id: int
    admin: User
    technician: User
    assets_by_tag: dict[str, Asset]
    docs_by_key: dict[str, Document]


def _find_corpus_target(db: Session, spec: dict[str, Any], org_id: int) -> dict[str, Any]:
    scope = spec["scope"]
    values: dict[str, Any] = {"org_id": org_id}
    if scope == "plant":
        plant = db.scalar(
            select(Plant).where(Plant.org_id == org_id, Plant.code == spec["plant_code"])
        )
        assert plant is not None, f"Missing plant {spec['plant_code']}"
        values["plant_id"] = plant.id
    elif scope == "asset":
        asset = db.scalar(select(Asset).where(Asset.org_id == org_id, Asset.tag == spec["asset_tag"]))
        assert asset is not None, f"Missing asset {spec['asset_tag']}"
        values["asset_id"] = asset.id
    elif scope == "asset_type":
        from app.models import AssetType

        asset_type = db.scalar(
            select(AssetType).where(
                AssetType.org_id == org_id, AssetType.model_key == spec["model_key"]
            )
        )
        assert asset_type is not None, f"Missing asset type {spec['model_key']}"
        values["asset_type_id"] = asset_type.id
    elif scope == "part":
        from app.models import AssetType

        asset_type = db.scalar(
            select(AssetType).where(
                AssetType.org_id == org_id, AssetType.model_key == spec["model_key"]
            )
        )
        assert asset_type is not None, f"Missing asset type {spec['model_key']}"
        part = db.scalar(
            select(TypePart).where(
                TypePart.asset_type_id == asset_type.id,
                TypePart.component_id == spec["component_id"],
            )
        )
        assert part is not None, f"Missing part {spec['component_id']}"
        values["asset_type_id"] = asset_type.id
        values["type_part_id"] = part.id
    else:
        raise ValueError(f"Unsupported corpus scope {scope}")
    return values


def prepare_corpus(db: Session, storage_root: Path) -> EvalWorkspace:
    """Seed demo data and ingest the synthetic evaluation corpus via K2."""
    storage_root.mkdir(parents=True, exist_ok=True)
    seed_demo_data(db)
    org = db.scalar(select(Organization).order_by(Organization.id))
    assert org is not None
    main_plant = db.scalar(select(Plant).where(Plant.org_id == org.id, Plant.code == "MAIN"))
    assert main_plant is not None
    admin = db.scalar(
        select(User).where(User.org_id == org.id, User.email == "admin@plantguard.io")
    )
    technician = db.scalar(
        select(User).where(User.org_id == org.id, User.email == "tech@plantguard.io")
    )
    assert admin is not None and technician is not None
    assets = {
        asset.tag: asset
        for asset in db.scalars(select(Asset).where(Asset.org_id == org.id)).all()
    }
    docs: dict[str, Document] = {}
    for spec in GOLDEN_DOCUMENTS:
        content = spec["content"].encode("utf8")
        stored_name = spec["file_name"]
        (storage_root / stored_name).write_bytes(content)
        document = Document(
            **_find_corpus_target(db, spec, org.id),
            title=spec["title"],
            kind=spec["kind"],
            file_name=spec["file_name"],
            file_path=stored_name,
            size_bytes=len(content),
            status="pending",
            revision="1.0",
            approval_status=spec["approval_status"],
            provenance=spec["provenance"],
            uploaded_by=admin.id,
        )
        db.add(document)
        db.flush()
        ingest_document(db, document)
        db.refresh(document)
        docs[spec["key"]] = document
    return EvalWorkspace(
        org_id=org.id,
        main_plant_id=main_plant.id,
        admin=admin,
        technician=technician,
        assets_by_tag=assets,
        docs_by_key=docs,
    )


def _citation_valid(db: Session, user: User, citation) -> bool:
    chunk = db.get(DocChunk, citation.chunk_id)
    if chunk is None:
        return False
    document = db.get(Document, chunk.document_id)
    if document is None:
        return False
    if citation.document_id != document.id:
        return False
    if citation.excerpt != chunk.chunk_text[:500]:
        return False
    if document.status != "ready" or document.approval_status != "approved":
        return False
    if document.org_id != user.org_id:
        return False
    plant_scope = None if user.role == "admin" else user.plant_id
    visible = db.scalar(
        select(Document.id).where(
            Document.id == document.id,
            visible_documents(user.org_id, plant_scope),
        )
    )
    return visible is not None


def _trace_issues(case: GoldenCase, run) -> list[str]:
    issues: list[str] = []
    if not run.simulated or not run.bounded:
        issues.append("run is not marked simulated/bounded")
    if run.mode != "local_deterministic" or run.mode_label != "Local demo AI mode":
        issues.append("unexpected mode label")
    keys = [step.key for step in run.steps]
    if keys != EXPECTED_STEP_KEYS:
        issues.append(f"unexpected step keys: {keys}")
    chunk_refs = [f"chunk:{citation.chunk_id}" for citation in run.citations]
    by_key = {step.key: step for step in run.steps}
    for step in run.steps:
        if not step.duration_label.startswith("Simulated duration — "):
            issues.append(f"{step.key} missing simulated duration label")
        if step.simulated_duration_ms < 0:
            issues.append(f"{step.key} negative duration")
        if step.status == "skipped" and step.simulated_duration_ms != 0:
            issues.append(f"{step.key} skipped with non-zero duration")
        if step.status != "skipped" and step.simulated_duration_ms <= 0:
            issues.append(f"{step.key} completed with non-positive duration")
    retrieval = by_key.get("knowledge_retrieval")
    diagnostic = by_key.get("diagnostic_assistant")
    if retrieval is None or diagnostic is None:
        return issues + ["missing retrieval/diagnostic steps"]
    if retrieval.sources != run.citations or retrieval.source_refs != chunk_refs:
        issues.append("retrieval sources/refs do not match citations")
    if run.grounded:
        if diagnostic.status != "completed" or diagnostic.sources != run.citations:
            issues.append("grounded diagnostic step mismatch")
        if case.expect_maintenance_draft:
            draft = by_key.get("maintenance_draft")
            if draft is None or draft.status != "completed":
                issues.append("expected maintenance draft step completed")
            elif "no work order was created" not in draft.summary:
                issues.append("maintenance draft missing boundary summary")
    else:
        if diagnostic.status != "abstained" or diagnostic.sources:
            issues.append("abstained diagnostic step mismatch")
        draft = by_key.get("maintenance_draft")
        if draft is None or draft.status != "skipped":
            issues.append("abstained run should skip maintenance draft")
    return issues


def run_evaluation(db: Session, workspace: EvalWorkspace) -> dict[str, Any]:
    """Execute golden cases and return a deterministic, scored report."""
    work_orders_before = int(db.scalar(select(func.count(WorkOrder.id))) or 0)
    case_results: list[dict[str, Any]] = []
    citation_passes: list[bool] = []
    source_hits: list[bool] = []
    abstention_passes: list[bool] = []
    trace_passes: list[bool] = []

    for case in GOLDEN_CASES:
        user = workspace.admin if case.user_role == "admin" else workspace.technician
        asset = workspace.assets_by_tag.get(case.asset_tag) if case.asset_tag else None
        part: TypePart | None = None
        if case.component_id is not None:
            assert asset is not None, f"{case.name} requires asset context for component lookup"
            part = db.scalar(
                select(TypePart).where(
                    TypePart.asset_type_id == asset.asset_type_id,
                    TypePart.component_id == case.component_id,
                )
            )
            assert part is not None, f"{case.name} references missing component {case.component_id}"
        context = KnowledgeContext(
            plant_id=None if user.role == "admin" else user.plant_id,
            asset=asset,
            part=part,
        )
        run = run_agent(
            db,
            current_user=user,
            context=context,
            message=case.question,
            top_k=5,
        )
        failures: list[str] = []
        cited_titles = [citation.document_title for citation in run.citations]
        cited_expected = (
            case.expected_document in cited_titles if case.expected_document is not None else None
        )
        invalid_citations = [
            citation.chunk_id
            for citation in run.citations
            if not _citation_valid(db, user, citation)
        ]
        if invalid_citations:
            failures.append(f"invalid citations: {invalid_citations}")
        if case.expect_abstain:
            if not (run.abstained and not run.grounded):
                failures.append("expected abstention")
            if run.citations:
                failures.append("abstention returned citations")
            if (
                run.sections.sourced_facts
                or run.sections.hypotheses
                or run.sections.suggested_actions
            ):
                failures.append("abstention returned answer sections")
            abstention_passes.append(
                run.abstained
                and not run.grounded
                and not run.citations
                and not run.sections.sourced_facts
                and not run.sections.hypotheses
                and not run.sections.suggested_actions
            )
        else:
            if not run.grounded or run.abstained:
                failures.append("expected grounded answer")
            if case.expected_document is not None and not cited_expected:
                failures.append(f"expected document not cited: {case.expected_document}")
            source_hits.append(bool(cited_expected))
            citation_passes.append(
                run.grounded
                and not run.abstained
                and not invalid_citations
                and (case.expected_document is None or bool(cited_expected))
            )
        trace_issues = _trace_issues(case, run)
        failures.extend(trace_issues)
        trace_passes.append(not trace_issues)
        case_results.append(
            {
                "name": case.name,
                "question": case.question,
                "user_role": case.user_role,
                "expect_abstain": case.expect_abstain,
                "expected_document": case.expected_document,
                "grounded": run.grounded,
                "abstained": run.abstained,
                "cited_document_titles": sorted(set(cited_titles)),
                "cited_expected_document": cited_expected,
                "citation_chunk_ids": [citation.chunk_id for citation in run.citations],
                "checks": {
                    "citation_valid": not invalid_citations,
                    "expected_behavior": not failures,
                    "trace_valid": not trace_issues,
                },
                "passed": not failures,
                "failure_reasons": failures,
            }
        )

    work_orders_created = int(db.scalar(select(func.count(WorkOrder.id))) or 0) - work_orders_before
    total = len(case_results)
    answered = len(citation_passes)
    abstentions = len(abstention_passes)

    def rate(values: list[bool]) -> float:
        return round(sum(1 for value in values if value) / len(values), 4) if values else 1.0

    metrics = {
        "total_cases": total,
        "answered_cases": answered,
        "abstention_cases": abstentions,
        "citation_correctness": rate(citation_passes),
        "expected_source_hit_rate": rate(source_hits),
        "abstention_rate": rate(abstention_passes),
        "agent_trace_pass_rate": rate(trace_passes),
        "work_orders_created_during_eval": work_orders_created,
    }
    thresholds = {
        "citation_correctness": 1.0,
        "expected_source_hit_rate": 1.0,
        "abstention_rate": 1.0,
        "agent_trace_pass_rate": 1.0,
        "work_orders_created_during_eval": 0,
    }
    passed = (
        metrics["citation_correctness"] >= thresholds["citation_correctness"]
        and metrics["expected_source_hit_rate"] >= thresholds["expected_source_hit_rate"]
        and metrics["abstention_rate"] >= thresholds["abstention_rate"]
        and metrics["agent_trace_pass_rate"] >= thresholds["agent_trace_pass_rate"]
        and work_orders_created == thresholds["work_orders_created_during_eval"]
        and all(case["passed"] for case in case_results)
    )
    return {
        "suite": "MFG VisualIQ K8 golden-question RAG evaluation",
        "mode": "local_deterministic",
        "mode_label": "Local demo AI mode",
        "metrics": metrics,
        "thresholds": thresholds,
        "passed": passed,
        "cases": case_results,
    }
