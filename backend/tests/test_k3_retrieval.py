from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from app.knowledge.embeddings import HASH_EMBEDDING_MODEL, embed_text
from app.knowledge.schemas import EMBEDDING_DIM
from app.models import AssetType, DocChunk, Document, TypePart
from test_s2_matrix import call, cross, site as _site

site = _site


def _signup_admin(client: TestClient) -> int:
    res = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "K3 Admin",
            "email": "k3-admin@example.com",
            "password": "K3Password123!",
        },
    )
    assert res.status_code == 201
    return client.get("/api/v1/plants").json()["items"][0]["id"]


def _upload(
    client: TestClient,
    plant_id: int,
    name: str,
    content: bytes,
    *,
    title: str = "Document",
    mime: str = "text/plain",
    provenance: str = "synthetic",
):
    return client.post(
        f"/api/v1/plants/{plant_id}/documents",
        data={"title": title, "kind": "manual", "provenance": provenance},
        files={"file": (name, content, mime)},
    )


def _db(isolated_url: str) -> Session:
    if isolated_url.startswith("sqlite"):
        engine = create_engine(isolated_url, connect_args={"check_same_thread": False})
    else:
        engine = create_engine(isolated_url, pool_pre_ping=True)
    return Session(engine)


def _add_chunk(site, doc_id: int, text: str, *, index: int = 0, page: int = 1, section: str = "Overview"):
    db = site.db
    dialect = db.get_bind().dialect.name
    chunk = DocChunk(
        document_id=doc_id,
        chunk_index=index,
        chunk_text=text,
        page=page,
        section=section,
        embedding=embed_text(text),
        embedding_model=HASH_EMBEDDING_MODEL,
        embedding_dim=EMBEDDING_DIM,
    )
    if dialect == "postgresql":
        chunk.search_tsv = func.to_tsvector("english", text)
    db.add(chunk)
    db.commit()
    return chunk.id


def _search(client: TestClient, **params) -> dict:
    response = call(client, "GET", "/knowledge/search", params=params)
    return response.json()


def test_search_returns_verbatim_citations_for_ingested_documents(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    upload = _upload(
        client,
        plant_id,
        "pump.md",
        b"# Bearing Maintenance\n\nReplace the drive-end bearing every 4000 operating hours.",
        title="Pump Manual",
    )
    assert upload.status_code == 201
    document_id = upload.json()["id"]

    other = _upload(client, plant_id, "safety.txt", b"Lock out power before opening the panel.", title="Safety SOP")
    assert other.status_code == 201
    assert _search(client, q="lockout power panel")["total"] >= 1

    body = _search(client, q="drive-end bearing replacement", limit=5)
    assert body["query"] == "drive-end bearing replacement"
    assert body["retrieval_mode"] == "hybrid_rrf"
    assert body["total"] == len(body["results"]) >= 1
    top = body["results"][0]
    assert top["document_id"] == document_id
    assert top["document_title"] == "Pump Manual"
    assert top["scope"] == "plant"
    assert top["revision"] == "1.0"
    assert top["provenance"] == "synthetic"
    assert top["approval_status"] == "approved"
    assert top["page"] == 1
    assert top["section"] == "Bearing Maintenance"
    assert top["score"] and top["score"] > 0

    with _db(isolated_url) as db:
        chunk = db.get(DocChunk, top["chunk_id"])
        assert chunk is not None and chunk.document_id == document_id
        assert top["excerpt"] == chunk.chunk_text[:500]
        assert chunk.chunk_text.startswith(top["excerpt"])
        assert chunk.chunk_index == top["chunk_index"]
        stored_ids = set(db.scalars(select(DocChunk.id)).all())
    assert all(item["chunk_id"] in stored_ids for item in body["results"])


def test_search_excludes_unapproved_and_not_ready_documents(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    edits = [
        ("approved", None),
        ("approval_status", "draft"),
        ("approval_status", "archived"),
        ("status", "failed"),
        ("status", "processing"),
    ]
    docs = {}
    for index, (field, value) in enumerate(edits):
        upload = _upload(
            client,
            plant_id,
            f"doc-{index}.txt",
            f"calibration procedure step {index} with unique marker k3filtertoken",
            title=f"Doc {index}",
        )
        assert upload.status_code == 201
        docs[index] = upload.json()["id"]
    with _db(isolated_url) as db:
        for index in range(1, len(edits)):
            field, value = edits[index]
            document = db.get(Document, docs[index])
            assert document.status == "ready"
            setattr(document, field, value)
            if field == "status" and value == "failed":
                document.error_message = "Simulated failure for filter test."
        db.commit()
        # Every document still has chunks; only the approved+ready one may be returned.
        for doc_id in docs.values():
            assert db.scalars(select(DocChunk).where(DocChunk.document_id == doc_id)).all()

    body = _search(client, q="calibration k3filtertoken", limit=20)
    returned = {item["document_id"] for item in body["results"]}
    assert returned == {docs[0]}


def test_search_scope_isolation_and_context_filters(site, client: TestClient):
    home, away, foreign = site.home, site.away, site.foreign
    for doc_id in home.docs:
        _add_chunk(site, doc_id, f"volute clearance check home doc {doc_id}")
    for doc_id in away.docs:
        _add_chunk(site, doc_id, f"volute clearance check away doc {doc_id}")
    for doc_id in foreign.docs:
        _add_chunk(site, doc_id, f"volute clearance check foreign doc {doc_id}")

    # Other org asset type/catalog doc must not leak into org home search.
    other_type = AssetType(
        org_id=site.db.get(Document, home.docs[0]).org_id,
        code="OTHER-K3",
        name="Other K3 type",
        category="Pump",
        model_key="other_k3",
    )
    site.db.add(other_type)
    site.db.flush()
    extra_doc = Document(
        org_id=site.db.get(Document, home.docs[0]).org_id,
        asset_type_id=other_type.id,
        title="Other type manual",
        kind="manual",
        file_name="other.txt",
        file_path="other.txt",
        size_bytes=10,
        provenance="synthetic",
    )
    site.db.add(extra_doc)
    site.db.flush()
    _add_chunk(site, extra_doc.id, "volute clearance check other type catalog")
    extra_doc_id = extra_doc.id

    catalog_doc = home.docs[2]

    # Unauthenticated search is rejected.
    client.headers.pop("Authorization", None)
    call(client, "GET", "/knowledge/search", params={"q": "volute"}, expected=401)

    site.login("admin")
    body = _search(client, q="volute", limit=20)
    returned = {item["document_id"] for item in body["results"]}
    # Org admin sees all documents in the org, never another tenant.
    assert returned == set(home.docs) | set(away.docs) | {extra_doc_id}
    assert not returned & set(foreign.docs)
    scopes = {item["document_id"]: item["scope"] for item in body["results"]}
    assert scopes[home.docs[0]] == "plant"
    assert scopes[home.docs[1]] == "asset"
    assert scopes[home.docs[2]] == "asset_type"

    # Plant filter for admin; catalog documents are shared across plants in the org.
    body = _search(client, q="volute", plant_id=away.p, limit=20)
    returned = {item["document_id"] for item in body["results"]}
    assert returned == set(away.docs) | {catalog_doc, extra_doc_id}
    cross(client, "GET", f"/knowledge/search?q=volute&plant_id={foreign.p}")

    # Scoped technician sees only their plant's applicable documents.
    site.login("technician")
    body = _search(client, q="volute", limit=20)
    returned = {item["document_id"] for item in body["results"]}
    assert returned == set(home.docs) | {extra_doc_id}
    cross(client, "GET", f"/knowledge/search?q=volute&plant_id={away.p}")

    # Asset context excludes catalog documents of other asset types.
    site.login("admin")
    body = _search(client, q="volute", asset_id=home.a, limit=20)
    returned = {item["document_id"] for item in body["results"]}
    assert returned == set(home.docs)
    assert extra_doc_id not in returned

    # Component context adds a part filter on top of broader asset scope.
    parts = site.db.scalars(select(TypePart).where(TypePart.asset_type_id == home.t)).all()
    part_a = next(part for part in parts if part.component_id == "impeller")
    part_b = next(part for part in parts if part.component_id != "impeller")
    org_id = site.db.get(Document, home.docs[0]).org_id
    part_docs = []
    for part, title in ((part_a, "Impeller manual"), (part_b, "Other part manual")):
        doc = Document(
            org_id=org_id,
            asset_type_id=home.t,
            type_part_id=part.id,
            title=title,
            kind="manual",
            file_name=f"{part.component_id}.txt",
            file_path=f"{part.component_id}.txt",
            size_bytes=10,
            provenance="synthetic",
        )
        site.db.add(doc)
        site.db.flush()
        _add_chunk(site, doc.id, f"volute clearance part doc {part.component_id}")
        part_docs.append(doc.id)

    body = _search(client, q="volute", asset_id=home.a, component_id=part_a.component_id, limit=20)
    returned = {item["document_id"] for item in body["results"]}
    assert part_docs[0] in returned
    assert part_docs[1] not in returned
    assert set(home.docs).issubset(returned)
    assert extra_doc_id not in returned

    body = _search(client, q="volute", type_part_id=part_a.id, limit=20)
    returned = {item["document_id"] for item in body["results"]}
    assert returned == {catalog_doc, part_docs[0]}

    body = _search(client, q="volute", type_part_id=part_a.id, component_id=part_a.component_id, limit=20)
    assert {item["document_id"] for item in body["results"]} == {catalog_doc, part_docs[0]}

    # Validation and not-found semantics.
    call(client, "GET", "/knowledge/search", params={"q": "volute", "component_id": "impeller"}, expected=422)
    call(client, "GET", "/knowledge/search", params={"q": "volute", "asset_id": home.a, "component_id": "missing"}, expected=404)
    call(client, "GET", "/knowledge/search", params={"q": "volute", "type_part_id": 999999}, expected=404)
    call(
        client,
        "GET",
        "/knowledge/search",
        params={"q": "volute", "asset_id": home.a, "component_id": "impeller", "type_part_id": part_b.id},
        expected=422,
    )
    call(client, "GET", "/knowledge/search", params={"q": "volute", "limit": 0}, expected=422)
    call(client, "GET", "/knowledge/search", expected=422)
    # Foreign asset is not visible to org home users.
    call(client, "GET", "/knowledge/search", params={"q": "volute", "asset_id": foreign.a}, expected=404)
    # Limit caps result count.
    assert len(_search(client, q="volute", limit=1)["results"]) == 1


def test_hybrid_ranking_is_deterministic_and_abstains_without_evidence(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    pump = _upload(
        client,
        plant_id,
        "pump.txt",
        b"Impeller wear ring clearance must be measured with a feeler gauge.",
        title="Pump guide",
    )
    coupling = _upload(
        client,
        plant_id,
        "coupling.txt",
        b"Coupling alignment uses a laser shaft alignment tool.",
        title="Coupling guide",
    )
    assert pump.status_code == coupling.status_code == 201

    first = _search(client, q="impeller wear ring clearance", limit=5)
    second = _search(client, q="impeller wear ring clearance", limit=5)
    assert first["results"] == second["results"]
    assert first["results"][0]["document_id"] == pump.json()["id"]
    assert all(item["score"] > 0 for item in first["results"])

    assert _search(client, q="zzzzunmatchedtoken") == {
        "query": "zzzzunmatchedtoken",
        "results": [],
        "total": 0,
        "retrieval_mode": "hybrid_rrf",
    }
    assert _search(client, q="   ")["results"] == []
