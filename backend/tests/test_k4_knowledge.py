from fastapi.testclient import TestClient

from test_s2_matrix import call, cross, site as _site

site = _site


def _signup_admin(client: TestClient) -> int:
    res = client.post(
        "/api/v1/auth/signup",
        json={
            "full_name": "K4 Admin",
            "email": "k4-admin@example.com",
            "password": "K4Password123!",
        },
    )
    assert res.status_code == 201
    return client.get("/api/v1/plants").json()["items"][0]["id"]


def _upload(client: TestClient, **data):
    file_content = data.pop("file_content", b"# Knowledge\n\nBearing inspection procedure.")
    file_name = data.pop("file_name", "note.md")
    mime = data.pop("file_mime", "text/markdown")
    return client.post(
        "/api/v1/knowledge/documents",
        data={"title": "Knowledge doc", "kind": "manual", "provenance": "synthetic", **data},
        files={"file": (file_name, file_content, mime)},
    )


def test_knowledge_documents_upload_list_filter_and_delete(client: TestClient):
    plant_id = _signup_admin(client)
    asset_types = call(client, "GET", "/asset-types", params={"page_size": 100}).json()["items"]
    nis_type = next(item for item in asset_types if item["model_key"] == "nis_50_32_160")
    detail = call(client, "GET", f"/asset-types/{nis_type['id']}").json()
    part = detail["parts"][0]
    asset = call(
        client,
        "POST",
        "/assets",
        json={
            "asset_type_id": nis_type["id"],
            "plant_id": plant_id,
            "name": "K4 Pump",
            "tag": "K4-PUMP-01",
        },
        expected=201,
    ).json()

    uploads = {
        "plant": dict(scope="plant", plant_id=plant_id, title="Plant SOP", file_name="plant.txt"),
        "asset": dict(scope="asset", asset_id=asset["id"], title="Asset Manual", file_name="asset.txt"),
        "asset_type": dict(
            scope="asset_type", asset_type_id=nis_type["id"], title="Type Manual", file_name="type.md"
        ),
        "part": dict(
            scope="part",
            asset_type_id=nis_type["id"],
            type_part_id=part["id"],
            title="Part Manual",
            file_name="part.md",
        ),
    }
    created = {}
    for scope, payload in uploads.items():
        response = _upload(client, **payload)
        assert response.status_code == 201, (scope, response.text)
        body = response.json()
        assert body["scope"] == scope
        assert body["status"] == "pending"
        created[scope] = body["id"]

    listed = call(client, "GET", "/knowledge/documents").json()
    assert listed["total"] == 4
    assert listed["page"] == 1 and listed["page_size"] == 20
    items = {item["id"]: item for item in listed["items"]}
    assert set(items) == set(created.values())
    assert all(item["status"] == "ready" for item in items.values())
    assert all(item["error_message"] is None for item in items.values())
    assert items[created["plant"]]["plant_id"] == plant_id
    assert items[created["asset"]]["asset_id"] == asset["id"]
    assert items[created["asset_type"]]["asset_type_id"] == nis_type["id"]
    assert items[created["part"]]["type_part_id"] == part["id"]
    assert items[created["part"]]["component_id"] == part["component_id"]
    assert items[created["part"]]["part_label"] == part["label"]
    assert all(item["provenance"] == "synthetic" for item in items.values())

    assert {item["scope"] for item in call(client, "GET", "/knowledge/documents", params={"scope": "plant"}).json()["items"]} == {"plant"}
    assert {item["id"] for item in call(client, "GET", "/knowledge/documents", params={"scope": "part"}).json()["items"]} == {created["part"]}
    assert call(client, "GET", "/knowledge/documents", params={"scope": "asset"}).json()["total"] == 1
    assert call(client, "GET", "/knowledge/documents", params={"scope": "asset_type"}).json()["total"] == 1
    assert call(client, "GET", "/knowledge/documents", params={"q": "Plant SOP"}).json()["total"] == 1
    assert call(client, "GET", "/knowledge/documents", params={"status": "ready"}).json()["total"] == 4
    assert call(client, "GET", "/knowledge/documents", params={"status": "failed"}).json()["total"] == 0
    assert call(client, "GET", "/knowledge/documents", params={"approval_status": "draft"}).json()["total"] == 0
    page = call(client, "GET", "/knowledge/documents", params={"page": 1, "page_size": 2}).json()
    assert len(page["items"]) == 2 and page["total"] == 4
    call(client, "GET", "/knowledge/documents", params={"scope": "bogus"}, expected=422)
    call(client, "GET", "/knowledge/documents", params={"status": "bogus"}, expected=422)
    call(client, "GET", "/knowledge/documents", params={"approval_status": "bogus"}, expected=422)
    call(client, "GET", "/knowledge/documents", params={"page_size": 500}, expected=422)

    call(client, "DELETE", f"/knowledge/documents/{created['plant']}", expected=204)
    after = call(client, "GET", "/knowledge/documents").json()
    assert after["total"] == 3
    assert created["plant"] not in {item["id"] for item in after["items"]}
    call(client, "DELETE", f"/knowledge/documents/{created['plant']}", expected=404)

    # Missing/invalid scope payloads are rejected with validation errors.
    call(
        client,
        "POST",
        "/knowledge/documents",
        data={"scope": "plant", "title": "Missing id", "kind": "manual", "provenance": "synthetic"},
        files={"file": ("x.txt", b"text", "text/plain")},
        expected=422,
    )
    call(
        client,
        "POST",
        "/knowledge/documents",
        data={"scope": "part", "asset_type_id": nis_type["id"], "title": "Missing part", "kind": "manual", "provenance": "synthetic"},
        files={"file": ("x.txt", b"text", "text/plain")},
        expected=422,
    )
    call(
        client,
        "POST",
        "/knowledge/documents",
        data={"scope": "bogus", "title": "Bad scope", "kind": "manual", "provenance": "synthetic"},
        files={"file": ("x.txt", b"text", "text/plain")},
        expected=422,
    )
    call(
        client,
        "POST",
        "/knowledge/documents",
        data={"scope": "plant", "plant_id": plant_id, "title": "Bad kind", "kind": "bogus", "provenance": "synthetic"},
        files={"file": ("x.txt", b"text", "text/plain")},
        expected=422,
    )


def test_knowledge_documents_rbac_and_plant_scope(site, client: TestClient):
    home, away, foreign = site.home, site.away, site.foreign
    client.headers.pop("Authorization", None)
    call(client, "GET", "/knowledge/documents", expected=401)
    call(client, "POST", "/knowledge/documents", expected=401)

    site.login("technician")
    listed = call(client, "GET", "/knowledge/documents").json()
    returned = {item["id"] for item in listed["items"]}
    assert returned == set(home.docs)
    assert not returned & (set(away.docs) | set(foreign.docs))
    cross(client, "GET", f"/knowledge/documents?plant_id={away.p}")
    cross(client, "GET", f"/knowledge/documents?plant_id={foreign.p}")
    # Non-managers cannot upload or delete documents.
    call(
        client,
        "POST",
        "/knowledge/documents",
        data={"scope": "plant", "plant_id": home.p, "title": "Denied", "kind": "manual", "provenance": "synthetic"},
        files={"file": ("x.txt", b"text", "text/plain")},
        expected=403,
    )
    call(client, "DELETE", f"/knowledge/documents/{home.docs[0]}", expected=403)

    site.login("admin")
    admin_list = call(client, "GET", "/knowledge/documents").json()
    admin_ids = {item["id"] for item in admin_list["items"]}
    assert set(home.docs) <= admin_ids and set(away.docs) <= admin_ids
    assert not admin_ids & set(foreign.docs)
    cross(client, "GET", f"/knowledge/documents?plant_id={foreign.p}")
    away_scoped = call(client, "GET", "/knowledge/documents", params={"plant_id": away.p}).json()
    assert set(away.docs) <= {item["id"] for item in away_scoped["items"]}
    assert home.docs[0] not in {item["id"] for item in away_scoped["items"]}

    # Catalog uploads are admin-only (plant_admin/technician rejected).
    site.login("plant_admin")
    call(
        client,
        "POST",
        "/knowledge/documents",
        data={
            "scope": "asset_type",
            "asset_type_id": home.t,
            "title": "Catalog doc",
            "kind": "manual",
            "provenance": "synthetic",
        },
        files={"file": ("x.txt", b"text", "text/plain")},
        expected=403,
    )
