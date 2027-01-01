from sqlalchemy import select

from app.models import Document, TypePart
from app.security import create_access_token
from test_k5_copilot import _add_chunk, _db, _signup_admin, _upload
from test_s2_matrix import call, site as _site

site = _site

STEP_KEYS = [
    "asset_context",
    "knowledge_retrieval",
    "diagnostic_assistant",
    "parts_lookup",
    "maintenance_draft",
]


def test_chat_returns_run_id_and_bounded_trace(client, isolated_url):
    plant_id = _signup_admin(client)
    upload = _upload(
        client,
        plant_id,
        "bearing.md",
        (
            b"# Bearing Maintenance\n\n"
            b"Inspect the drive-end bearing every 4000 operating hours.\n\n"
            b"Replace the bearing if clearance exceeds the manual limit."
        ),
        "Bearing guide",
    )
    assert upload.status_code == 201
    payload = {"message": "How should I inspect and replace the bearing?"}
    body = call(client, "POST", "/copilot/chat", json=payload).json()
    run_id = body["run_id"]
    assert len(run_id) == 32

    run = call(client, "GET", f"/copilot/runs/{run_id}").json()
    assert run["run_id"] == run_id
    assert run["mode"] == "local_deterministic"
    assert run["mode_label"] == "Local demo AI mode"
    assert run["provider"] == "local-deterministic"
    assert run["simulated"] is True and run["bounded"] is True
    assert run["created_at"]
    assert run["message"] == payload["message"]
    assert run["grounded"] is True and run["abstained"] is False
    assert run["answer"] == body["answer"]
    assert run["citations"] == body["citations"]
    assert run["sections"] == body["sections"]
    assert run["follow_ups"] == body["follow_ups"]
    assert run["context"] is None

    steps = run["steps"]
    assert [step["key"] for step in steps] == STEP_KEYS
    assert [step["title"] for step in steps] == [
        "Asset Context",
        "Knowledge Retrieval",
        "Diagnostic Assistant",
        "Parts Lookup",
        "Maintenance Draft",
    ]
    by_key = {step["key"]: step for step in steps}
    assert by_key["asset_context"]["status"] == "skipped"
    assert by_key["knowledge_retrieval"]["status"] == "completed"
    assert by_key["diagnostic_assistant"]["status"] == "completed"
    assert by_key["parts_lookup"]["status"] == "skipped"
    assert by_key["maintenance_draft"]["status"] == "completed"
    for step in steps:
        assert step["duration_label"].startswith("Simulated duration — ")
        assert step["simulated_duration_ms"] >= 0
        assert isinstance(step["source_refs"], list)
        assert isinstance(step["sources"], list)
        if step["status"] == "skipped":
            assert step["simulated_duration_ms"] == 0
        else:
            assert step["simulated_duration_ms"] > 0

    chunk_refs = [f"chunk:{c['chunk_id']}" for c in body["citations"]]
    assert by_key["knowledge_retrieval"]["source_refs"] == chunk_refs
    assert by_key["knowledge_retrieval"]["sources"] == body["citations"]
    assert by_key["diagnostic_assistant"]["source_refs"] == chunk_refs
    assert by_key["diagnostic_assistant"]["sources"] == body["citations"]
    assert by_key["maintenance_draft"]["source_refs"] == chunk_refs[:1]
    assert by_key["maintenance_draft"]["sources"] == body["citations"][:1]
    assert "no work order was created" in by_key["maintenance_draft"]["summary"]

    # Deterministic steps and answer for identical requests, but unique run IDs.
    second = call(client, "POST", "/copilot/chat", json=payload).json()
    assert second["run_id"] != run_id
    second_run = call(client, "GET", f"/copilot/runs/{second['run_id']}").json()
    assert second_run["steps"] == run["steps"]
    assert second_run["answer"] == run["answer"]
    assert second_run["citations"] == run["citations"]


def test_trace_with_asset_context_and_skipped_draft(site, client):
    home = site.home
    for doc_id in home.docs:
        _add_chunk(site, doc_id, f"volute clearance procedure home doc {doc_id}")
    part = site.db.scalar(select(TypePart).where(TypePart.asset_type_id == home.t))
    site.login("admin")
    body = call(
        client,
        "POST",
        "/copilot/chat",
        json={
            "message": "volute clearance procedure",
            "asset_id": home.a,
            "component_id": part.component_id,
        },
    ).json()
    assert body["grounded"] is True
    run = call(client, "GET", f"/copilot/runs/{body['run_id']}").json()
    by_key = {step["key"]: step for step in run["steps"]}

    asset_step = by_key["asset_context"]
    assert asset_step["status"] == "completed"
    assert asset_step["source_refs"] == [f"asset:{home.a}", f"type_part:{part.id}"]
    assert "Main plant" in asset_step["summary"]
    assert part.label in asset_step["summary"]

    parts_step = by_key["parts_lookup"]
    assert parts_step["status"] == "completed"
    assert parts_step["source_refs"] == [f"type_part:{part.id}"]
    assert "component(s)" in parts_step["summary"]
    assert part.label in parts_step["summary"]

    assert by_key["maintenance_draft"]["status"] == "skipped"
    assert "No maintenance intent" in by_key["maintenance_draft"]["summary"]

    assert run["context"]["asset_id"] == home.a
    assert run["context"]["component_id"] == part.component_id
    assert run["context"]["type_part_id"] == part.id
    returned_docs = {c["document_id"] for c in run["citations"]}
    assert returned_docs == set(home.docs)
    refs = by_key["knowledge_retrieval"]["source_refs"]
    assert refs == [f"chunk:{c['chunk_id']}" for c in run["citations"]]


def test_abstained_run_has_empty_citations_and_bounded_steps(client, isolated_url):
    plant_id = _signup_admin(client)
    upload = _upload(client, plant_id, "draft.txt", b"calibration k7drafttoken procedure", "Draft doc")
    assert upload.status_code == 201
    with _db(isolated_url) as db:
        document = db.get(Document, upload.json()["id"])
        document.approval_status = "draft"
        db.commit()

    body = call(client, "POST", "/copilot/chat", json={"message": "calibration k7drafttoken"}).json()
    assert body["abstained"] is True and body["grounded"] is False and body["citations"] == []
    run = call(client, "GET", f"/copilot/runs/{body['run_id']}").json()
    assert run["abstained"] is True
    assert run["citations"] == []
    assert run["sections"] == {"sourced_facts": [], "hypotheses": [], "suggested_actions": []}
    assert [step["key"] for step in run["steps"]] == STEP_KEYS
    by_key = {step["key"]: step for step in run["steps"]}
    assert by_key["knowledge_retrieval"]["status"] == "abstained"
    assert by_key["knowledge_retrieval"]["source_refs"] == []
    assert by_key["knowledge_retrieval"]["sources"] == []
    assert by_key["diagnostic_assistant"]["status"] == "abstained"
    assert by_key["diagnostic_assistant"]["sources"] == []
    assert by_key["maintenance_draft"]["status"] == "skipped"
    assert "Abstained without approved evidence" in by_key["maintenance_draft"]["summary"]


def test_run_lookup_is_scoped_and_rejects_malformed_ids(site, client):
    away, foreign = site.away, site.foreign
    client.headers.pop("Authorization", None)
    client.cookies.clear()
    call(client, "GET", "/copilot/runs/" + "0" * 32, expected=401)

    site.login("technician")
    tech_body = call(client, "POST", "/copilot/chat", json={"message": "volute clearance"}).json()
    tech_run_id = tech_body["run_id"]
    assert call(client, "GET", f"/copilot/runs/{tech_run_id}").status_code == 200

    site.login("admin")
    admin_body = call(client, "POST", "/copilot/chat", json={"message": "volute clearance"}).json()
    admin_run_id = admin_body["run_id"]
    assert call(client, "GET", f"/copilot/runs/{admin_run_id}").status_code == 200
    # Org admin can read same-org plant-scoped runs.
    assert call(client, "GET", f"/copilot/runs/{tech_run_id}").status_code == 200

    # Non-admin cannot read an org-wide run or another plant's run.
    site.login("approver")
    assert call(client, "GET", f"/copilot/runs/{tech_run_id}").status_code == 200
    response = client.get(f"/api/v1/copilot/runs/{admin_run_id}")
    assert response.status_code == 403 and response.json()["code"] == "forbidden_plant"

    site.login("technician")
    away_body = client.post(
        f"/api/v1/copilot/chat?plant_id={away.p}",
        json={"message": "volute clearance"},
    )
    assert away_body.status_code == 403 and away_body.json()["code"] == "forbidden_plant"

    # Another organization cannot read a run from this organization.
    client.headers["Authorization"] = "Bearer " + create_access_token(
        foreign.users["technician"].id, "technician"
    )
    call(client, "GET", f"/copilot/runs/{tech_run_id}", expected=404)
    call(client, "GET", f"/copilot/runs/{admin_run_id}", expected=404)

    site.login("admin")
    call(client, "GET", "/copilot/runs/not-a-run", expected=404)
    call(client, "GET", "/copilot/runs/../../etc/passwd", expected=404)
    call(client, "GET", "/copilot/runs/" + "f" * 32, expected=404)
