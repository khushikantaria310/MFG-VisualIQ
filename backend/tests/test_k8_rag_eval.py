import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from app.database import get_db, get_settings
from app.knowledge.evaluation import GOLDEN_CASES, GOLDEN_DOCUMENTS, prepare_corpus, run_evaluation


def _assert_report(report: dict):
    assert report["passed"] is True
    metrics = report["metrics"]
    assert metrics["total_cases"] == len(GOLDEN_CASES)
    assert metrics["citation_correctness"] == 1.0
    assert metrics["expected_source_hit_rate"] == 1.0
    assert metrics["abstention_rate"] == 1.0
    assert metrics["agent_trace_pass_rate"] == 1.0
    assert metrics["work_orders_created_during_eval"] == 0
    assert all(case["passed"] for case in report["cases"])
    assert all(not case["failure_reasons"] for case in report["cases"])
    answered = [case for case in report["cases"] if not case["expect_abstain"]]
    abstained = [case for case in report["cases"] if case["expect_abstain"]]
    assert answered and abstained
    for case in answered:
        assert case["grounded"] is True and case["abstained"] is False
        assert case["citation_chunk_ids"]
        assert case["cited_expected_document"] is True
    for case in abstained:
        assert case["grounded"] is False and case["abstained"] is True
        assert case["citation_chunk_ids"] == []


def test_golden_eval_script_passes_and_writes_report():
    backend = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory() as tmp:
        report_path = Path(tmp) / "rag-report.json"
        env = {
            key: value
            for key, value in os.environ.items()
            if not key.startswith(("PG", "PYTEST_", "TEST_USE_POSTGRES"))
        }
        result = subprocess.run(
            [sys.executable, "-m", "scripts.eval_rag", "--report", str(report_path)],
            cwd=backend,
            env=env,
            capture_output=True,
            text=True,
            timeout=240,
        )
        assert result.returncode == 0, result.stdout + result.stderr
        assert "PASS K8 golden RAG evaluation" in result.stdout
        report = json.loads(report_path.read_text(encoding="utf8"))
        _assert_report(report)


def test_golden_eval_passes_in_active_database(client):
    sessions = client.app.dependency_overrides[get_db]()
    db = next(sessions)
    try:
        workspace = prepare_corpus(db, get_settings().storage_path)
        report = run_evaluation(db, workspace)
    finally:
        sessions.close()
    _assert_report(report)
    assert report["mode"] == "local_deterministic"
    assert report["mode_label"] == "Local demo AI mode"


def test_golden_dataset_covers_required_dimensions():
    assert len(GOLDEN_CASES) >= 8
    assert len({case.name for case in GOLDEN_CASES}) == len(GOLDEN_CASES)
    assert len({case.question for case in GOLDEN_CASES if case.expect_abstain}) >= 2
    assert any(case.expect_abstain for case in GOLDEN_CASES)
    assert any(not case.expect_abstain for case in GOLDEN_CASES)
    assert {case.user_role for case in GOLDEN_CASES} == {"admin", "technician"}
    assert any(case.asset_tag and case.component_id for case in GOLDEN_CASES)
    assert any(case.expect_maintenance_draft for case in GOLDEN_CASES)
    titles = {doc["title"] for doc in GOLDEN_DOCUMENTS}
    expected = {case.expected_document for case in GOLDEN_CASES if case.expected_document}
    assert expected <= titles
    assert {doc["scope"] for doc in GOLDEN_DOCUMENTS} == {"plant", "asset", "asset_type", "part"}
    assert any(doc["approval_status"] == "draft" for doc in GOLDEN_DOCUMENTS)
    assert {doc["provenance"] for doc in GOLDEN_DOCUMENTS} == {"synthetic"}
