from pathlib import Path

import pymupdf
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import MetaData, create_engine, inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_settings
from app.documents.hooks import on_document_uploaded
from app.knowledge.chunking import chunk_pages
from app.knowledge.embeddings import HASH_EMBEDDING_MODEL, embed_text
from app.knowledge.schemas import CHUNK_MAX_CHARS, EMBEDDING_DIM, ExtractedPage
from app.models import DocChunk, Document, utcnow


def _signup_admin(client: TestClient) -> int:
    res = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "K2 Admin",
            "email": "k2-admin@example.com",
            "password": "K2Password123!",
        },
    )
    assert res.status_code == 201
    return client.get("/api/v1/plants").json()["items"][0]["id"]


def _upload(client: TestClient, plant_id: int, name: str, content: bytes, mime: str):
    return client.post(
        f"/api/v1/plants/{plant_id}/documents",
        data={"title": "K2 document", "kind": "manual"},
        files={"file": (name, content, mime)},
    )


def _db(isolated_url: str) -> Session:
    if isolated_url.startswith("sqlite"):
        engine = create_engine(isolated_url, connect_args={"check_same_thread": False})
    else:
        engine = create_engine(isolated_url, pool_pre_ping=True)
    return Session(engine)


def _chunks(isolated_url: str, doc_id: int) -> list[DocChunk]:
    with _db(isolated_url) as db:
        return db.scalars(
            select(DocChunk).where(DocChunk.document_id == doc_id).order_by(DocChunk.chunk_index)
        ).all()


def _make_pdf(pages: list[str]) -> bytes:
    pdf = pymupdf.open()
    for text in pages:
        page = pdf.new_page()
        page.insert_text((72, 72), text)
    data = pdf.tobytes()
    pdf.close()
    return data


def test_txt_upload_ingests_chunks_and_metadata(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    text = b"Replace the pump bearing every 4000 operating hours.\n\nUse ISO VG 46 oil."
    upload = _upload(client, plant_id, "bearing.txt", text, "text/plain")
    assert upload.status_code == 201
    created = upload.json()
    assert created["status"] == "pending"
    assert created["error_message"] is None

    listed = client.get(f"/api/v1/plants/{plant_id}/documents").json()
    doc = next(item for item in listed if item["id"] == created["id"])
    assert doc["status"] == "ready"
    assert doc["error_message"] is None
    assert doc["scope"] == "plant"

    with _db(isolated_url) as db:
        stored = db.get(Document, created["id"])
        assert stored.status == "ready"
        assert stored.indexed_at is not None
    chunks = _chunks(isolated_url, created["id"])
    assert len(chunks) == 1
    chunk = chunks[0]
    assert chunk.chunk_index == 0
    assert chunk.page == 1
    assert chunk.section == "Overview"
    assert "ISO VG 46" in chunk.chunk_text
    assert chunk.embedding_model == HASH_EMBEDDING_MODEL
    assert chunk.embedding_dim == EMBEDDING_DIM
    assert len(chunk.embedding) == EMBEDDING_DIM
    if isolated_url.startswith("postgresql"):
        assert chunk.search_tsv is not None
        assert "iso" in str(chunk.search_tsv)
    else:
        assert chunk.search_tsv is None


def test_markdown_chunking_tables_sections_and_idempotent_reingest(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    rows = "\n".join(
        f"| Bearing-{i:02d} | Torque {i * 10} Nm | Inspect seal seat and shaft alignment at interval {i} |"
        for i in range(1, 16)
    )
    markdown = (
        "# Pump Manual\n\n"
        "## Lubrication\n\n"
        "Apply ISO VG 46 oil to the coupling before each restart.\n\n"
        "## Torque Table\n\n"
        "| Part | Torque | Notes |\n| --- | --- | --- |\n"
        f"{rows}\n\n"
        "## Safety\n\n"
        "Lock out power before removing the pump casing.\n"
    ).encode()
    upload = _upload(client, plant_id, "pump.md", markdown, "text/markdown")
    assert upload.status_code == 201
    doc_id = upload.json()["id"]

    listed = client.get(f"/api/v1/plants/{plant_id}/documents").json()
    assert next(item for item in listed if item["id"] == doc_id)["status"] == "ready"

    chunks = _chunks(isolated_url, doc_id)
    sections = {chunk.section for chunk in chunks}
    assert {"Lubrication", "Torque Table", "Safety"}.issubset(sections)
    assert "Pump Manual" in chunks[0].chunk_text
    assert [chunk.chunk_index for chunk in chunks] == list(range(len(chunks)))
    for chunk in chunks:
        assert chunk.chunk_text.strip()
        assert len(chunk.chunk_text) <= CHUNK_MAX_CHARS
    table_chunks = [chunk for chunk in chunks if "|" in chunk.chunk_text]
    assert len(table_chunks) >= 2
    for chunk in table_chunks:
        assert chunk.chunk_text.startswith("| Part | Torque | Notes |\n| --- | --- | --- |")

    before = [(chunk.chunk_index, chunk.chunk_text) for chunk in chunks]
    with _db(isolated_url) as db:
        document = db.get(Document, doc_id)
        on_document_uploaded(db, document, None)
        db.refresh(document)
        assert document.status == "ready"
    after_chunks = _chunks(isolated_url, doc_id)
    assert [(chunk.chunk_index, chunk.chunk_text) for chunk in after_chunks] == before


def test_pdf_upload_extracts_pages(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    pdf = _make_pdf(
        [
            "Chapter One\nPump volute inspection checklist.",
            "Chapter Two\nReplace impeller wear ring when clearance exceeds limit.",
        ]
    )
    upload = _upload(client, plant_id, "manual.pdf", pdf, "application/pdf")
    assert upload.status_code == 201
    doc_id = upload.json()["id"]
    listed = client.get(f"/api/v1/plants/{plant_id}/documents").json()
    assert next(item for item in listed if item["id"] == doc_id)["status"] == "ready"

    chunks = _chunks(isolated_url, doc_id)
    assert {chunk.page for chunk in chunks} == {1, 2}
    combined = "\n".join(chunk.chunk_text for chunk in chunks).lower()
    assert "volute inspection checklist" in combined
    assert "wear ring" in combined
    assert [chunk.chunk_index for chunk in chunks] == list(range(len(chunks)))


def test_unsupported_empty_and_corrupt_files_fail_safely(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde"
    )
    cases = [
        ("photo.png", png, "image/png", "Extraction supports PDF, TXT, and Markdown files."),
        ("broken.pdf", b"%PDF-1.4 not a real pdf", "application/pdf", "PDF file could not be read"),
        ("blank.txt", b"   \n\t  ", "text/plain", "No extractable text was found"),
    ]
    for name, content, mime, expected in cases:
        upload = _upload(client, plant_id, name, content, mime)
        assert upload.status_code == 201
        doc_id = upload.json()["id"]
        listed = client.get(f"/api/v1/plants/{plant_id}/documents").json()
        doc = next(item for item in listed if item["id"] == doc_id)
        assert doc["status"] == "failed"
        assert doc["error_message"] and expected in doc["error_message"]
        assert len(doc["error_message"]) <= 500
        assert _chunks(isolated_url, doc_id) == []


def test_missing_stored_file_marks_document_failed(client: TestClient, isolated_url):
    plant_id = _signup_admin(client)
    upload = _upload(client, plant_id, "missing.txt", b"Important procedure text.", "text/plain")
    doc_id = upload.json()["id"]
    with _db(isolated_url) as db:
        document = db.get(Document, doc_id)
        assert document.status == "ready"
        (get_settings().storage_path / document.file_path).unlink()
        # Re-indexing a previously ready document must transition safely to failed.
        on_document_uploaded(db, document, None)
        db.refresh(document)
        assert document.status == "failed"
        assert "could not be found" in document.error_message
    assert _chunks(isolated_url, doc_id) == []


def test_chunking_and_embeddings_are_deterministic():
    long_line = " ".join(f"token{i}" for i in range(400))
    pages = [ExtractedPage(page=1, text=f"# Section A\n\n{long_line}\n\n# Section B\n\nShort body.")]
    first = chunk_pages(pages)
    second = chunk_pages(pages)
    assert first == second
    assert all(len(chunk.chunk_text) <= CHUNK_MAX_CHARS for chunk in first)
    assert [chunk.chunk_index for chunk in first] == list(range(len(first)))
    assert {chunk.section for chunk in first} == {"Section A", "Section B"}
    vec_a = embed_text("pump bearing clearance")
    vec_b = embed_text("pump bearing clearance")
    vec_c = embed_text("completely different text")
    assert vec_a == vec_b
    assert len(vec_a) == EMBEDDING_DIM
    assert vec_a != vec_c
    assert len(embed_text("!!!")) == EMBEDDING_DIM


def test_k2_migration_preserves_documents_and_enforces_unique_chunks(isolated_url):
    root = Path(__file__).resolve().parents[1]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "alembic"))
    command.upgrade(cfg, "s6_work_order_drafts")
    engine = create_engine(isolated_url)
    try:
        old = MetaData()
        old.reflect(engine)
        now = utcnow()
        with engine.begin() as conn:
            def add(table: str, **values):
                return conn.execute(old.tables[table].insert().values(**values)).inserted_primary_key[0]

            plan_id = add("plans", name="Basic")
            org_id = add("organizations", name="Legacy Org", plan_id=plan_id)
            plant_id = add("plants", org_id=org_id, code="MAIN", name="Main")
            doc_id = add(
                "documents",
                org_id=org_id,
                plant_id=plant_id,
                title="Legacy doc",
                kind="manual",
                file_name="legacy.txt",
                file_path="legacy.txt",
                size_bytes=10,
                status="ready",
                revision="1.0",
                approval_status="approved",
                provenance="synthetic",
                uploaded_at=now,
            )
            add(
                "doc_chunks",
                document_id=doc_id,
                chunk_index=0,
                chunk_text="Legacy chunk",
                created_at=now,
            )
        command.upgrade(cfg, "head")
        inspector = inspect(engine)
        doc_columns = {column["name"] for column in inspector.get_columns("documents")}
        assert {"approved_by", "approved_at", "indexed_at"}.issubset(doc_columns)
        indexes = {index["name"]: index for index in inspector.get_indexes("doc_chunks")}
        assert indexes["uq_doc_chunks_document_id_chunk_index"]["unique"]
        current = MetaData()
        current.reflect(engine)
        with engine.begin() as conn:
            row = conn.execute(
                select(
                    current.tables["documents"].c.title,
                    current.tables["documents"].c.status,
                    current.tables["documents"].c.provenance,
                    current.tables["documents"].c.indexed_at,
                ).where(current.tables["documents"].c.id == doc_id)
            ).one()
            assert tuple(row) == ("Legacy doc", "ready", "synthetic", None)
            savepoint = conn.begin_nested()
            try:
                conn.execute(
                    current.tables["doc_chunks"].insert().values(
                        document_id=doc_id,
                        chunk_index=0,
                        chunk_text="Duplicate chunk",
                        created_at=now,
                    )
                )
            except IntegrityError:
                savepoint.rollback()
            else:
                savepoint.commit()
                raise AssertionError("duplicate chunk index should be rejected")
        command.downgrade(cfg, "s6_work_order_drafts")
        inspector = inspect(engine)
        assert "indexed_at" not in {column["name"] for column in inspector.get_columns("documents")}
        assert "uq_doc_chunks_document_id_chunk_index" not in {
            index["name"] for index in inspector.get_indexes("doc_chunks")
        }
    finally:
        engine.dispose()
