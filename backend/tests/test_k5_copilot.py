from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from app.knowledge.embeddings import HASH_EMBEDDING_MODEL, embed_text
from app.knowledge.schemas import EMBEDDING_DIM
from app.models import DocChunk, Document, TypePart
from test_s2_matrix import call, cross, site as _site

site = _site


def _signup_admin(client: TestClient) -> int:
    res = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "K5 Admin",
            "email": "k5-admin@example.com",
            "password": "K5Password123!",
        },
    )
    assert res.status_code == 201
    return client.get("/api/v1/plants").json()["items"][0]["id"]


def _upload(client: TestClient, plant_id: int, name: str, content: bytes, title: str):
    return client.post(
        f"/api/v1/plants/{plant_id}/documents",
        data={"title": title, "kind": "manual", "provenance": "synthetic"},
        files={"file": (name, content, "text/markdown" if name.endswith(".md") else "text/plain")},
    )


def _db(isolated_url: str) -> Session:
    if isolated_url.startswith("sqlite"):
        engine = create_engine(isolated_url, connect_args={"check_same_thread": False})
    else:
        engine = create_engine(isolated_url, pool_pre_ping=True)
    return Session(engine)


def _add_chunk(site, doc_id: int, text: str):
    db = site.db
    chunk = DocChunk(
        document_id=doc_id,
        chunk_index=0,
        chunk_text=text,
        page=1,
        section="Overview",
        embedding=embed_text(text),
        embedding_model=HASH_EMBEDDING_MODEL,
        embedding_dim=EMBEDDING_DIM,
    )
    if db.get_bind().dialect.name == "postgresql":
        chunk.search_tsv = func.to_tsvector("english", text)
    db.add(chunk)
    db.commit()
    return chunk.id


def test_copilot_returns_grounded_answer_with_real_citations(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    upload = _upload(
        client,
        plant_id,
        "bearing.md",
        (
            b"# Bearing Maintenance\n\n"
            b"Inspect the drive-end bearing every 4000 operating hours.\n\n"
            b"A worn bearing may cause vibration above 4 mm/s.\n\n"
            b"Replace the bearing if clearance exceeds the manual limit."
        ),
        "Bearing guide",
    )
    assert upload.status_code == 201
    doc_id = upload.json()["id"]

    payload = {"message": "How should I inspect the bearing and what may cause vibration?"}
    response = call(client, "POST", "/copilot/chat", json=payload)
    body = response.json()
    assert body["mode"] == "local_deterministic"
    assert body["mode_label"] == "Local demo AI mode"
    assert body["provider"] == "local-deterministic"
    assert body["grounded"] is True and body["abstained"] is False
    assert body["citations"]
    assert "[1]" in body["answer"]
    assert body["follow_ups"]
    assert set(body["sections"]) == {"sourced_facts", "hypotheses", "suggested_actions"}
    assert body["sections"]["sourced_facts"]
    assert body["sections"]["suggested_actions"]
    assert any("may cause" in item or "unverified" in item for item in body["sections"]["hypotheses"])

    top = body["citations"][0]
    assert top["document_id"] == doc_id
    assert top["approval_status"] == "approved"
    assert top["scope"] == "plant"
    assert top["provenance"] == "synthetic"
    with _db(isolated_url) as db:
        chunk = db.get(DocChunk, top["chunk_id"])
        assert chunk is not None and chunk.document_id == doc_id
        assert top["excerpt"] == chunk.chunk_text[:500]

    # The same local deterministic request returns identical output (new run id per request).
    repeat = call(client, "POST", "/copilot/chat", json=payload).json()
    assert repeat["run_id"] != body["run_id"]
    assert {k: v for k, v in repeat.items() if k != "run_id"} == {
        k: v for k, v in body.items() if k != "run_id"
    }


def test_copilot_abstains_without_approved_evidence(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    upload = _upload(client, plant_id, "draft.txt", b"calibration k5drafttoken procedure", "Draft doc")
    assert upload.status_code == 201
    doc_id = upload.json()["id"]
    with _db(isolated_url) as db:
        document = db.get(Document, doc_id)
        document.approval_status = "draft"
        db.commit()

    draft = call(client, "POST", "/copilot/chat", json={"message": "calibration k5drafttoken"}).json()
    assert draft["grounded"] is False and draft["abstained"] is True
    assert draft["citations"] == []
    assert draft["sections"] == {"sourced_facts": [], "hypotheses": [], "suggested_actions": []}
    assert "approved evidence" in draft["answer"].lower()

    unmatched = call(client, "POST", "/copilot/chat", json={"message": "zzzzunmatchedk5token"}).json()
    assert unmatched["abstained"] is True and unmatched["citations"] == []


def test_copilot_validation_and_request_guards(client: TestClient):
    _signup_admin(client)
    call(client, "POST", "/copilot/chat", json={"message": ""}, expected=422)
    call(client, "POST", "/copilot/chat", json={"message": "x" * 1001}, expected=422)
    call(client, "POST", "/copilot/chat", json={"message": "hello", "unknown": True}, expected=422)
    call(client, "POST", "/copilot/chat", json={"message": "hello", "top_k": 0}, expected=422)
    call(client, "POST", "/copilot/chat", json={"message": "hello", "component_id": "impeller"}, expected=422)
    client.headers.pop("Authorization", None)
    client.cookies.clear()
    call(client, "POST", "/copilot/chat", json={"message": "hello"}, expected=401)


def test_copilot_context_and_plant_org_isolation(site, client: TestClient):
    home, away, foreign = site.home, site.away, site.foreign
    for doc_id in home.docs:
        _add_chunk(site, doc_id, f"volute clearance procedure home doc {doc_id}")
    for doc_id in away.docs:
        _add_chunk(site, doc_id, f"volute clearance procedure away doc {doc_id}")
    for doc_id in foreign.docs:
        _add_chunk(site, doc_id, f"volute clearance procedure foreign doc {doc_id}")

    site.login("admin")
    body = call(client, "POST", "/copilot/chat", json={"message": "volute clearance procedure"}).json()
    returned = {item["document_id"] for item in body["citations"]}
    assert returned == set(home.docs) | set(away.docs)
    assert not returned & set(foreign.docs)
    assert body["context"] is None

    part = site.db.scalar(select(TypePart).where(TypePart.asset_type_id == home.t))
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
    returned = {item["document_id"] for item in body["citations"]}
    assert returned == set(home.docs)
    assert body["context"] == {
        "asset_id": home.a,
        "asset_name": "Main plant",
        "asset_tag": "TAG" + str(home.p),
        "plant_id": home.p,
        "type_part_id": part.id,
        "component_id": part.component_id,
        "component_label": part.label,
    }

    body = call(
        client,
        "POST",
        "/copilot/chat",
        json={"message": "volute clearance procedure", "type_part_id": part.id},
    ).json()
    returned = {item["document_id"] for item in body["citations"]}
    assert home.docs[2] in returned  # catalog docs for the part's asset type remain in scope
    assert not returned & set(away.docs)

    call(
        client,
        "POST",
        "/copilot/chat",
        json={"message": "volute clearance procedure", "asset_id": foreign.a},
        expected=404,
    )
    call(
        client,
        "POST",
        "/copilot/chat",
        json={"message": "volute clearance procedure", "asset_id": home.a, "component_id": "missingComponent"},
        expected=404,
    )
    cross(client, "POST", f"/copilot/chat?plant_id={foreign.p}", json={"message": "volute clearance procedure"})
    away_body = call(
        client,
        "POST",
        f"/copilot/chat?plant_id={away.p}",
        json={"message": "volute clearance procedure"},
    ).json()
    assert {item["document_id"] for item in away_body["citations"]} == set(away.docs) | {home.docs[2]}

    site.login("technician")
    body = call(client, "POST", "/copilot/chat", json={"message": "volute clearance procedure"}).json()
    returned = {item["document_id"] for item in body["citations"]}
    assert returned == set(home.docs)
    assert not returned & set(away.docs)
    cross(client, "POST", f"/copilot/chat?plant_id={away.p}", json={"message": "volute clearance procedure"})
