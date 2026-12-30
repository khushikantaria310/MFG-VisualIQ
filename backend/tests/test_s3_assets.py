import json

import pytest
from sqlalchemy import select

from app.components import build_component_tree
from app.database import get_db
from app.manifests_loader import load_all_manifests
from app.models import Asset, AssetType, Document, Organization, Plant, Rule, TypePart, User, utcnow
from app.schemas import ComponentOut
from app.security import create_access_token
from app.seed import seed_demo_data

BASE = "/api/v1/assets"
ROLES = ["admin", "plant_admin", "technician", "approver"]
DENIED = {"code": "forbidden_plant", "message": "You do not have permission to access another plant."}


@pytest.fixture()
def db(client):
    yield from client.app.dependency_overrides[get_db]()


def login(client, user):
    client.headers["Authorization"] = "Bearer " + create_access_token(user.id, user.role)


def paths(asset):
    detail = f"{BASE}/{asset.id}"
    return [detail, detail + "/components", detail + "/components/pumpVolute"]


@pytest.fixture()
def inventory(db):
    main = db.scalar(select(Plant).where(Plant.code == "MAIN"))
    org = db.get(Organization, main.org_id)
    other = Organization(name="Other org", plan_id=org.plan_id)
    db.add(other)
    db.flush()
    second = Plant(org_id=org.id, name="Other", code="PLANT-B")
    foreign = Plant(org_id=other.id, name="Foreign", code="MAIN")
    at = db.scalar(select(AssetType).where(AssetType.model_key == "nis_50_32_160"))
    foreign_type = AssetType(org_id=other.id, name=at.name, code=at.code, category=at.category, model_key=at.model_key)
    db.add_all([second, foreign, foreign_type])
    db.flush()
    db.add(TypePart(asset_type_id=foreign_type.id, component_id="pumpVolute", label="Foreign"))
    now = utcnow()
    assets = [
        Asset(
            name="Transfer Unit",
            tag=tag,
            serial_no=serial,
            asset_type_id=t.id,
            org_id=p.org_id,
            plant_id=p.id,
            created_at=now,
            status=status,
        )
        for tag, serial, t, p, status in [
            ("NIS-01", "NIS-2025-055", at, main, "active"),
            ("PUMP-1", "CHLF-2024-101", at, second, "inactive"),
            ("NIS-01", "NIS-2025-055", foreign_type, foreign, "active"),
        ]
    ]
    db.add_all(assets)
    db.commit()
    return assets


def account(db, asset, role, assigned=True):
    user = User(
        org_id=asset.org_id,
        plant_id=asset.plant_id if assigned and role != "admin" else None,
        full_name="Scoped User",
        email="scoped@example.com",
        role=role,
        password_hash="disabled",
    )
    db.add(user)
    db.commit()
    return user


@pytest.mark.parametrize("role", ROLES)
def test_authorization_matrix(client, db, inventory, role):
    own, second, foreign = inventory
    login(client, account(db, own, role))
    result = client.get(BASE).json()
    expected = [own.id, second.id] if role == "admin" else [own.id]
    assert [row["id"] for row in result["items"]] == expected
    assert result["total"] == len(expected)
    for path in paths(own):
        assert client.get(path).status_code == 200
    for path in paths(foreign):
        response = client.get(path)
        assert response.status_code == 404
        assert response.json() == {"code": "not_found", "message": "Asset not found."}
    for path in [f"{BASE}?plant_id={second.plant_id}", *paths(second)]:
        response = client.get(path)
        if role == "admin":
            assert response.status_code == 200
        else:
            assert response.status_code == 403 and response.json() == DENIED
    if role != "admin":
        for path in ("/organization", "/plans", "/ai/status"):
            assert client.get("/api/v1" + path).status_code == 403
        for path in ("/users", "/assets/check-tag?tag=X"):
            assert client.get("/api/v1" + path).status_code == (200 if role == "plant_admin" else 403)
    if role == "plant_admin":
        for method, path in [("PATCH", paths(second)[0]), ("POST", paths(second)[0] + "/deactivate"),
                             ("POST", paths(second)[0] + "/reactivate")]:
            assert client.request(method, path, json={}).json() == DENIED
    if role in ("approver", "technician"):
        for method, path in [
            ("POST", BASE),
            ("PATCH", paths(own)[0]),
            ("POST", paths(own)[0] + "/deactivate"),
            ("POST", paths(own)[0] + "/reactivate"),
            ("POST", "/api/v1/users"),
        ]:
            assert client.request(method, path, json={}).status_code == 403


@pytest.mark.parametrize("role", [None, "", "unknown", "plant_admin", "technician", "approver"])
def test_missing_auth_invalid_role_or_null_assignment(client, db, inventory, role):
    own = inventory[0]
    if role is not None:
        login(client, account(db, own, role, False))
    for path in [BASE, *paths(own)]:
        response = client.get(path)
        if role is None:
            assert response.status_code == 401
            assert response.json() == {"code": "unauthorized", "message": "Sign in to continue."}
        else:
            assert response.status_code == 403
            if role in ROLES:
                assert response.json() == DENIED
            else:
                assert response.json()["code"] == "forbidden"


def test_search_filter_and_pages(client, db, inventory):
    first, second, _ = inventory
    login(client, account(db, first, "admin"))
    for params, expected in [
        ({"q": "trANSfer"}, [first, second]),
        ({"q": "nis-01"}, [first]),
        ({"q": "2024-10"}, [second]),
        ({"status": "inactive"}, [second]),
        ({"plant_id": first.plant_id}, [first]),
        ({"asset_type_id": first.asset_type_id}, [first, second]),
        ({"asset_type_id": -1}, []),
        ({"model_key": "fanel_mikser"}, []),
        ({"q": "%"}, []),
        ({"q": "no match"}, []),
        (
            {
                "model_key": "nis_50_32_160",
                "asset_type_id": first.asset_type_id,
                "q": "055",
                "plant_id": first.plant_id,
                "status": "active",
            },
            [first],
        ),
        ({"plant_id": second.plant_id, "status": "active"}, []),
    ]:
        body = client.get(BASE, params=params).json()
        assert (body["page"], body["page_size"], body["total"]) == (1, 20, len(expected))
        assert [row["id"] for row in body["items"]] == [a.id for a in expected]
    for sort in ("created_at", "name"):
        for page, expected_ids in enumerate(([first.id], [second.id], []), 1):
            body = client.get(BASE, params={"page": page, "page_size": 1, "sort": sort}).json()
            assert body["total"] == 2 and body["page_size"] == 1 and body["page"] == page
            assert [row["id"] for row in body["items"]] == expected_ids
    for query in ["page=0", "page_size=101", "page_size=0", "status=bad"]:
        response = client.get(BASE + "?" + query)
        assert response.status_code == 422 and response.json()["code"] == "validation_error"
    for suffix in ("", "/components", "/components/pumpVolute"):
        response = client.get(BASE + "/-1" + suffix)
        assert response.status_code == 404 and response.json() == {"code": "not_found", "message": "Asset not found."}


def test_manifest_demo_details_and_shared_motor(client, db):
    seed_demo_data(db)
    seed_demo_data(db)
    users = {u.role: u for u in db.scalars(select(User))}
    assert set(users) == set(ROLES)
    manager = users["plant_admin"]
    assert manager.email == "plantadmin@plantguard.io" and manager.plant.code == "MAIN"
    login(client, manager)
    manifests = {m["model_key"]: m for m in load_all_manifests()}
    rows = client.get(BASE).json()["items"]
    assert len(rows) == 3
    motors = []
    total = 0
    for row in rows:
        manifest = manifests[row["model_key"]]
        assert row["is_demo"] and row["geometry_is_illustrative"]
        assert row["model_url"] == manifest["model_url"] and row["model"] == manifest["name"]
        assert row["manufacturer"] is None and row["location"] == "Primary facility"
        assert row["plant_code"] == "MAIN"
        assert (
            row["serial_no"]
            == {"NIS-01": "NIS-2025-055", "PUMP-1": "CHLF-2024-101", "MACHINE2034": "FM-2024-034"}[row["tag"]]
        )
        url = f"{BASE}/{row['id']}"
        detail = client.get(url).json()
        assert all(detail[k] == v for k, v in row.items())
        assert detail["rated_specs"] == ({"motor_power_kw": 0.55} if row["tag"] == "NIS-01" else None)
        assert len(detail["rules"]) == row["rules_count"]
        assert len(detail["metrics"]) == len(manifest["default_metrics"])
        result = client.get(url + "/components").json()
        assert result["asset_id"] == row["id"] and result["model_key"] == row["model_key"]
        assert result["is_demo"] and result["geometry_is_illustrative"]
        def expected_tree(parent=None):
            return [
                dict(item, children=expected_tree(item["component_id"]))
                for item in result["items"] if item["parent_component_id"] == parent
            ]

        assert result["tree"] == expected_tree()
        ids = [p["id"] for p in result["items"]]
        assert ids == sorted(ids)
        for item, part, source in zip(result["items"], detail["parts"], manifest["parts"], strict=True):
            total += 1
            assert part == dict(item, asset_type_id=row["asset_type_id"])
            for field in ("label", "component_id", "parent_component_id", "explode_vector"):
                assert item[field] == source[field]
            assert item["function"] is item["material"] is item["notes"] is None
            if item["component_id"] == "electricMotor":
                motor = client.get(url + "/components/electricMotor").json()
                assert motor["id"] == item["id"] and motor["asset_tag"] == row["tag"]
                motors.append(motor["id"])
        missing = client.get(url + "/components/unknownComponent")
        assert missing.status_code == 404 and missing.json() == {"code": "not_found", "message": "Component not found."}
    assert total == sum(len(m["parts"]) for m in manifests.values()) == 19 and len(set(motors)) == 2


def test_nested_scope_and_linked_data(client, db, inventory):
    own, second, foreign = inventory
    login(client, account(db, own, "technician"))
    parts = {p.component_id: p for p in own.asset_type.parts}
    part = parts["pumpVolute"]
    part.function = "Edited function"
    part.material = "Edited material"
    part.notes = "Edited notes"
    part.parent_component_id = "adapterBracket"
    parts["adapterBracket"].parent_component_id = "baseFrame"
    foreign_part = foreign.asset_type.parts[0]

    def doc(name, org_id=own.org_id, **scope):
        db.add(
            Document(
                org_id=org_id,
                title=name,
                kind="manual",
                file_name="doc.txt",
                file_path="doc.txt",
                size_bytes=2,
                **scope,
            )
        )

    doc("plant", plant_id=own.plant_id)
    doc("machine", asset_id=own.id)
    doc("catalog", asset_type_id=own.asset_type_id)
    doc("linked", asset_type_id=own.asset_type_id, type_part_id=part.id)
    doc("unrelated part", asset_type_id=own.asset_type_id, type_part_id=parts["electricMotor"].id)
    doc("other plant", plant_id=second.plant_id)
    doc("other machine", asset_id=second.id)
    doc("foreign org", foreign.org_id, asset_type_id=own.asset_type_id, type_part_id=part.id)
    doc("bad part", asset_type_id=own.asset_type_id, type_part_id=foreign_part.id)
    doc("mixed", asset_type_id=own.asset_type_id, type_part_id=part.id, plant_id=second.plant_id)
    for name, org, asset, p in [
        ("linked", own.org_id, own, part),
        ("foreign", foreign.org_id, own, part),
        ("other", own.org_id, second, part),
        ("wrong type", own.org_id, own, foreign_part),
        ("motor", own.org_id, own, parts["electricMotor"]),
    ]:
        db.add(Rule(org_id=org, asset_id=asset.id, type_part_id=p.id, name=name, response="inspection", match="all"))
    db.commit()
    detail, tree, item = [client.get(path).json() for path in paths(own)]
    assert {d["title"] for d in detail["documents"]} == {"catalog", "linked", "unrelated part"}
    assert [d["title"] for d in detail["machine_documents"]] == ["machine"]
    assert [d["title"] for d in detail["plant_documents"]] == ["plant"]
    assert {r["name"] for r in detail["rules"]} == {"linked", "motor"}
    assert detail["rules_count"] == client.get(BASE).json()["items"][0]["rules_count"] == 2
    assert [d["title"] for d in item["documents"]] == ["linked"]
    assert [r["name"] for r in item["rules"]] == ["linked"]
    assert (item["function"], item["material"], item["notes"]) == ("Edited function", "Edited material", "Edited notes")
    leaf = tree["tree"][0]["children"][0]["children"][0]
    assert leaf["component_id"] == "pumpVolute" and [p["component_id"] for p in leaf["children"]] == ["impeller", "seal"]
    parts["baseFrame"].parent_component_id = part.component_id
    db.commit()
    response = client.get(paths(own)[1])
    assert response.status_code == 500 and response.json()["code"] == "internal_error"


@pytest.mark.parametrize("parent", ["pumpVolute", "baseFrame", None])
def test_invalid_hierarchy(parent):
    item = ComponentOut(
        id=1,
        component_id="pumpVolute",
        parent_component_id=parent,
        label="Part",
        explode_vector=[0, 0, 0],
        function=None,
        material=None,
        notes=None,
    )
    with pytest.raises(ValueError):
        build_component_tree([item] if parent else [item, item])


def test_demo_seed_skips_unrelated_asset_and_custom_model(db, inventory):
    first, second, _ = inventory
    # Same tag but a different model from the canonical booster pump.
    assert second.tag == "PUMP-1" and second.asset_type.model_key != "chlf_12_20"
    custom = AssetType(
        org_id=first.org_id, name="Custom type", code="CUSTOM", category="Pump", model_key=first.asset_type.model_key
    )
    db.add(custom)
    db.commit()
    seed_demo_data(db)
    assert not second.is_demo and not second.rules and not custom.parts
    assert first.is_demo and first.rated_specs == {"motor_power_kw": 0.55}
    first.rated_specs = {"motor_power_kw": 1}
    db.commit()
    seed_demo_data(db)
    assert first.rated_specs == {"motor_power_kw": 1}


def test_published_asset_openapi():
    from scripts.export_assets import TARGET, asset_spec

    assert json.loads(TARGET.read_text(encoding="utf-8")) == asset_spec()


@pytest.mark.parametrize("role", ROLES)
def test_nis_internal_access(client, db, inventory, role):
    own, _, foreign = inventory
    login(client, account(db, own, role))
    for child in ["impeller", "seal", "shaft", "bearings", "coupling"]:
        suffix = f"/components/{child}"
        response = client.get(f"{BASE}/{own.id}{suffix}")
        assert response.status_code == 200
        assert response.json()["parent_component_id"] == (
            "pumpVolute" if child in ("impeller", "seal") else "adapterBracket"
        )
        assert client.get(f"{BASE}/{foreign.id}{suffix}").status_code == 404


def test_populated_nis_upgrade(db, inventory):
    from app.seed import seed_database

    asset, _, _ = inventory
    model = asset.asset_type
    model.manifest_json = {**model.manifest_json, "parts": model.manifest_json["parts"][:4]}
    for part in model.parts:
        if part.parent_component_id:
            db.delete(part)
    volute = next(p for p in model.parts if p.component_id == "pumpVolute")
    volute.label = "Workshop label"
    doc = Document(org_id=asset.org_id, asset_type_id=model.id, type_part_id=volute.id,
                   title="Existing", kind="manual", file_name="doc.txt", file_path="doc.txt", size_bytes=2)
    rule = Rule(org_id=asset.org_id, asset_id=asset.id, type_part_id=volute.id,
                name="Existing", response="inspection", match="all")
    from app.models import DocChunk

    chunk = DocChunk(document=doc, chunk_text="Original knowledge")
    db.add_all([doc, rule, chunk])
    db.commit()

    def identities():
        return {p.component_id: p.id for p in db.scalars(select(TypePart).where(TypePart.asset_type_id == model.id))}

    old = identities()
    seed_database(db)
    first = identities()
    seed_database(db)
    db.expire_all()
    assert len(old) == 4 and old.items() <= first.items()
    assert len(first) == 9 and first == identities()
    assert len(model.parts) == len(model.manifest_json["parts"]) == 9
    assert chunk.document_id == doc.id and chunk.chunk_text == "Original knowledge"
    assert volute.label == "Workshop label" and doc.type_part_id == rule.type_part_id == old["pumpVolute"]
