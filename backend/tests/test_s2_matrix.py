"""Exercise real endpoints against independent plants and a second tenant."""

from contextlib import contextmanager
from datetime import timedelta
import hashlib
import secrets
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from starlette.websockets import WebSocketDisconnect

from app import telemetry_engine
from app.audit import write_audit
from app.config import get_settings
from app.database import Base, get_db
from app.models import (
    Alert,
    Asset,
    AssetType,
    Document,
    Organization,
    Plan,
    Plant,
    Rule,
    RuleCondition,
    TypePart,
    User,
    WorkOrder,
    utcnow,
)
from app.routers import telemetry
from app.security import create_access_token, create_refresh_token, hash_password
from app.ws_manager import ws_manager

ROLES = ("admin", "plant_admin", "technician", "approver")
API = "/api/v1"
DENIED = {"code": "forbidden_plant", "message": "You do not have permission to access another plant."}


@pytest.fixture()
def site(client, monkeypatch):
    monkeypatch.setattr(telemetry_engine, "_CUSTOM_REPLAY_BUFFERS", {})
    sessions = client.app.dependency_overrides[get_db]()
    db = next(sessions)
    monkeypatch.setattr(telemetry, "SessionLocal", sessionmaker(bind=db.get_bind()))
    password = secrets.token_urlsafe(24)
    hashed = hash_password(password)
    home = db.scalar(select(Plant))
    plan = db.scalar(select(Plan).where(Plan.name == "Professional"))
    db.get(Organization, home.org_id).plan_id = plan.id
    foreign = Organization(name="Second tenant", plan_id=plan.id)
    db.add(foreign)
    db.flush()
    away = Plant(name="Away", code="B", org_id=home.org_id)
    outside = Plant(name="Outside", code="MAIN", org_id=foreign.id)
    catalog = db.scalar(select(AssetType).where(AssetType.model_key == "nis_50_32_160"))
    other_type = AssetType(
        org_id=foreign.id, code=catalog.code, name="Other pump", model_key=catalog.model_key, category="Pump"
    )
    db.add_all([away, outside, other_type])
    db.flush()
    records = []
    root = get_settings().storage_path
    (root / "evidence").mkdir(exist_ok=True)
    for plant in (home, away, outside):
        oid = plant.org_id
        kind = other_type if plant is outside else catalog
        asset = Asset(org_id=oid, plant_id=plant.id, asset_type_id=kind.id, name=plant.name, tag="TAG" + str(plant.id))
        db.add(asset)
        db.flush()
        key = dict(org_id=oid, asset_id=asset.id)
        rule = Rule(**key, name=plant.name, response="emergency", match="all", is_enabled=False)
        db.add(rule)
        db.flush()
        props = dict(**key, plant_id=plant.id, title=plant.name, tier="WARNING_24H_AUTO", rule_id=rule.id)
        alert = Alert(**(props | {"tier": "INSPECTION_ALERT"}), summary=plant.name)
        filename = f"image-{plant.id}.jpg"
        (root / "evidence" / filename).write_bytes(b"proof")
        wo = WorkOrder(
            **props,
            status="PENDING_APPROVAL",
            auto_approve_at=utcnow() - timedelta(hours=1),
            evidence_urls=[f"{API}/evidence/{filename}"],
        )
        db.add_all([wo, alert])
        docs = []
        for scope in (dict(plant_id=plant.id), dict(asset_id=asset.id), dict(asset_type_id=kind.id)):
            if plant is away and "asset_type_id" in scope:
                continue
            name = f"{plant.id}-{len(docs)}.txt"
            (root / name).write_bytes(b"docs")
            doc = Document(
                org_id=oid, **scope, title=plant.name, kind="manual", file_name=name, file_path=name, size_bytes=4
            )
            db.add(doc)
            docs.append(doc)
        people = {}
        for role in ROLES if plant is home else ("technician",):
            person = User(
                org_id=oid,
                plant_id=None if role == "admin" else plant.id,
                role=role,
                email=f"{role.replace('_', '')}{plant.id}@example.com",
                full_name=role,
                password_hash=hashed,
            )
            db.add(person)
            people[role] = person
        db.flush()
        write_audit(
            db,
            org_id=oid,
            plant_id=plant.id,
            user_id=people["technician"].id,
            action="create",
            entity="asset",
            entity_id=asset.id,
            summary=plant.name,
        )
        records.append(
            SimpleNamespace(
                p=plant.id,
                a=asset.id,
                t=kind.id,
                r=rule.id,
                w=wo.id,
                h=alert.id,
                users=people,
                docs=[d.id for d in docs],
                file=filename,
            )
        )
    write_audit(
        db,
        org_id=home.org_id,
        user_id=None,
        action="update",
        entity="organization",
        entity_id=home.org_id,
        summary="Global",
    )
    db.commit()

    def login(role):
        u = records[0].users[role]
        client.headers["Authorization"] = "Bearer " + create_access_token(u.id, role)

    try:
        yield SimpleNamespace(
            db=db, root=root, login=login, home=records[0], away=records[1], foreign=records[2], password=password
        )
    finally:
        sessions.close()


def fingerprint(site):
    digest = hashlib.sha256()
    with site.db.get_bind().connect() as conn:
        for table in Base.metadata.tables.values():
            digest.update(repr(conn.execute(select(table).order_by(table.c.id)).all()).encode())
    for path in sorted(site.root.rglob("*")):
        if path.is_file():
            digest.update(str(path).encode() + path.read_bytes())
    digest.update(repr(telemetry_engine._CUSTOM_REPLAY_BUFFERS).encode())
    return digest.digest()


@contextmanager
def unchanged(site):
    before = fingerprint(site)
    yield
    assert before == fingerprint(site)


def call(client, method, path, expected=200, **kwargs):
    response = client.request(method, API + path, **kwargs)
    assert response.status_code == expected, (method, path, response.status_code)
    if expected == 403:
        assert response.json()["code"] == "forbidden"
    return response


def cross(client, method, path, **kwargs):
    response = client.request(method, API + path, **kwargs)
    assert response.status_code == 403 and response.json() == DENIED, (method, path, response.status_code)


@pytest.mark.parametrize("role", ROLES)
def test_read_matrix(client, site, role):
    site.login(role)
    h, b, f = site.home, site.away, site.foreign
    admin = role == "admin"
    manager = role in ROLES[:2]
    for path in ["/plans", "/organization", "/ai/status"]:
        call(client, "GET", path, 200 if admin else 403)
    for path in [
        "/users",
        "/plants",
        f"/plants/{h.p}",
        "/asset-models",
        "/asset-types",
        f"/asset-types/{h.t}",
        f"/asset-types/{h.t}/metrics",
        "/rules",
        f"/rules/{h.r}",
        "/audit-log",
        "/command-center",
    ]:
        call(client, "GET", path, 200 if manager else 403)
    for path in ("/dashboard", f"/plants/{h.p}/overview", f"/telemetry/assets/{h.a}", "/alerts", f"/evidence/{h.file}"):
        call(client, "GET", path)
    for workspace, paths in {
        "approver": ["queues", "history", "work-orders", "assets", f"assets/{h.a}"],
        "technician": ["workspace", "history", "work-orders", "assets", f"assets/{h.a}", f"work-orders/{h.w}"],
    }.items():
        for path in paths:
            call(client, "GET", f"/{workspace}/{path}", 200 if role == workspace else 403)
    for resource in [f"plants/{h.p}", f"assets/{h.a}", f"asset-types/{h.t}"]:
        result = call(client, "GET", f"/{resource}/documents").json()
        assert len(result) == 1 and result[0]["id"] in h.docs
        assert call(client, "GET", f"/documents/{result[0]['id']}/download").content == b"docs"
    dash = call(client, "GET", "/dashboard").json()
    size = 2 if admin else 1
    assert dash["counts"] == dict(
        plants=size, users=5 if admin else 3, assets=size, asset_types=3 if admin else 1, active_rules=0,
        documents=5 if admin else 3, open_alerts=size, pending_approvals=size, open_work_orders=0
    )
    assert {row["plant_id"] for row in dash["recent_activity"]} == ({None, h.p, b.p} if admin else {h.p})
    assert call(client, "GET", "/alerts?page_size=1").json()["total"] == size
    if manager:
        command = call(client, "GET", "/command-center").json()
        assert len(command["plants"]) == len(command["machines"]) == len(command["rules"]) == size
        assert command["total_documents"] == (5 if admin else 3)
        assert sum(command["role_counts"].values()) == (5 if admin else 3)
        assert call(client, "GET", "/audit-log?page_size=1").json()["total"] == (3 if admin else 1)
        assert call(client, "GET", "/rules?page_size=1").json()["total"] == size
        assert call(client, "GET", "/users?page_size=1").json()["total"] == (5 if admin else 2)
        assert call(client, "GET", f"/asset-types/{h.t}").json()["assets_count"] == size
    for item in (b, f):
        paths = [
            f"/plants/{item.p}/overview",
            f"/telemetry/assets/{item.a}",
            f"/evidence/{item.file}",
            f"/assets/{item.a}/documents",
            f"/plants/{item.p}/documents",
            f"/documents/{item.docs[0]}/download",
            f"/documents/{item.docs[1]}/download",
        ]
        if manager:
            paths += [f"/plants/{item.p}", f"/rules/{item.r}"]
        if not manager:
            paths += [f"/{role}/assets/{item.a}"]
        for path in paths:
            if item is b and not admin:
                cross(client, "GET", path)
            else:
                call(client, "GET", path, 404 if item is f else 200)
    call(client, "GET", f"/asset-types/{f.t}/documents", 404)
    call(client, "GET", f"/documents/{f.docs[2]}/download", 404)
    if not admin:
        for path in ["/dashboard", "/alerts", "/assets"] + (
            ["/users", "/plants", "/rules", "/audit-log", "/command-center", "/asset-types"]
            if manager
            else [f"/{role}/work-orders", f"/{role}/history", f"/{role}/assets"]
        ):
            cross(client, "GET", path + f"?plant_id={b.p}")


def upload():
    return dict(data={"title": "Maintenance", "kind": "manual"}, files={"file": ("manual.txt", b"manual")})


def replay():
    return dict(files={"file": ("sample.csv", b"vibration\n20\n")})


def rule_data(site):
    kind = site.db.get(AssetType, site.home.t)
    metric = kind.metrics[0]
    return dict(
        asset_id=site.home.a,
        name="Safety rule",
        response="emergency",
        type_part_id=kind.parts[0].id,
        conditions=[dict(metric_key=metric.key, operator="gt", value=metric.min_value)],
    )


@pytest.mark.parametrize("role", ROLES[:2])
def test_management(client, site, role):
    site.login(role)
    h, b, f = site.home, site.away, site.foreign
    new = dict(full_name="New person", role="technician", email="new@example.com", plant_id=h.p)
    user = call(client, "POST", "/users", 201, json=new).json()["user"]
    path = "/users/" + str(user["id"])
    assert call(client, "PATCH", path, json={"role": "approver"}).json()["plant_id"] == h.p
    for action in ["reset-password", "deactivate", "reactivate"]:
        call(client, "POST", path + "/" + action)
    asset = dict(name="Local asset", tag="NEW", plant_id=h.p, asset_type_id=h.t)
    created = call(client, "POST", "/assets", 201, json=asset).json()
    ap = f"/assets/{created['id']}"
    assert call(client, "PATCH", ap, json={"name": "Renamed"}).json()["name"] == "Renamed"
    for action in ["deactivate", "reactivate"]:
        call(client, "POST", ap + "/" + action)
    assert call(client, "GET", "/assets/check-tag?tag=NEW").json() == {"tag": "NEW", "available": False}
    body = rule_data(site)
    rid = call(client, "POST", "/rules", 201, json=body).json()["id"]
    rp = f"/rules/{rid}"
    call(client, "PUT", rp, json=body | {"name": "Updated"})
    for flag in (False, True):
        assert call(client, "PATCH", rp + "/enabled", json={"is_enabled": flag}).json()["is_enabled"] == flag
    copy = call(client, "POST", rp + "/duplicate", 201).json()
    assert copy["asset_id"] == h.a
    call(client, "DELETE", f"/rules/{copy['id']}", 204)
    for target in [f"plants/{h.p}", f"assets/{h.a}"] + ([f"asset-types/{h.t}"] if role == "admin" else []):
        doc = call(client, "POST", f"/{target}/documents", 201, **upload()).json()
        assert call(client, "GET", f"/documents/{doc['id']}/download").content == b"manual"
        call(client, "DELETE", f"/documents/{doc['id']}", 204)
        call(client, "GET", f"/documents/{doc['id']}/download", 404)
    with unchanged(site):
        call(client, "PATCH", path, 422, json={"plant_id": None})
        call(client, "PATCH", path, 422, json={"plant_id": f.p})
        call(client, "POST", "/assets", 400, json=asset | {"asset_type_id": f.t})
        for method, target in [("POST", "/rules"), ("PUT", rp)]:
            wrong = site.db.scalar(select(TypePart.id).where(TypePart.asset_type_id != h.t))
            call(client, method, target, 400, json=body | {"type_part_id": wrong})
            call(
                client,
                method,
                target,
                422,
                json=body | {"conditions": [dict(metric_key="unrelated", operator="gt", value=1)]},
            )
        for method, target in [
            ("GET", f"/rules/{f.r}"),
            ("DELETE", f"/rules/{f.r}"),
            ("PATCH", f"/users/{f.users['technician'].id}"),
            ("POST", f"/assets/{f.a}/deactivate"),
            ("DELETE", f"/documents/{f.docs[0]}"),
        ]:
            call(client, method, target, 404, json={})
        if role == "plant_admin":
            for elevated in ["admin", "plant_admin"]:
                call(client, "POST", "/users", 403, json=new | {"role": elevated, "email": "adminnew@example.com"})
                call(client, "PATCH", path, 403, json={"role": elevated})
                target = f"/users/{h.users[elevated].id}"
                for suffix in ["", "/deactivate", "/reactivate", "/reset-password"]:
                    call(client, "POST" if suffix else "PATCH", target + suffix, 403, json={})
            cross(client, "POST", "/users", json=new | {"plant_id": b.p, "email": "away@example.com"})
            cross(client, "PATCH", path, json={"plant_id": b.p})
            for suffix in ["", "/deactivate", "/reactivate", "/reset-password"]:
                cross(client, "POST" if suffix else "PATCH", f"/users/{b.users['technician'].id}" + suffix, json={})
            cross(client, "POST", "/assets", json=asset | {"plant_id": b.p})
            cross(client, "PATCH", ap, json={"plant_id": b.p})
            cross(client, "GET", f"/assets/check-tag?tag=NEW&exclude_id={b.a}")
            cross(client, "GET", f"/assets/check-tag?tag=NEW&plant_id={b.p}")
            cross(client, "POST", "/rules", json=body | {"asset_id": b.a})
            cross(client, "PUT", rp, json=body | {"asset_id": b.a})
            for method, suffix in [("PUT", ""), ("POST", "/duplicate"), ("PATCH", "/enabled"), ("DELETE", "")]:
                cross(client, method, f"/rules/{b.r}" + suffix, json=body | {"is_enabled": False})
            for scope in [f"plants/{b.p}", f"assets/{b.a}"]:
                cross(client, "POST", f"/{scope}/documents", **upload())
            for doc_id in b.docs:
                cross(client, "DELETE", f"/documents/{doc_id}")


@pytest.mark.parametrize("role", ROLES)
def test_denied_writes(client, site, role):
    site.login(role)
    h = site.home
    with unchanged(site):
        if role != "admin":
            for method, path in [
                ("POST", "/plans"),
                ("PATCH", "/plans/1"),
                ("POST", "/organization/plan"),
                ("POST", "/plants"),
                ("PATCH", f"/plants/{h.p}"),
                ("POST", f"/plants/{h.p}/deactivate"),
                ("POST", f"/plants/{h.p}/reactivate"),
                ("POST", "/asset-types"),
                ("PATCH", f"/asset-types/{h.t}"),
                ("POST", f"/asset-types/{h.t}/deactivate"),
                ("POST", f"/asset-types/{h.t}/reactivate"),
                ("PATCH", f"/asset-types/{h.t}/parts/1"),
                ("PUT", f"/asset-types/{h.t}/metrics"),
            ]:
                call(client, method, path, 403, json={})
            call(client, "POST", f"/asset-types/{h.t}/documents", 403, **upload())
            call(client, "DELETE", f"/documents/{h.docs[2]}", 403)
        if role in ROLES[2:]:
            for target in [f"plants/{h.p}", f"assets/{h.a}"]:
                call(client, "POST", f"/{target}/documents", 403, **upload())
            for doc in h.docs[:2]:
                call(client, "DELETE", f"/documents/{doc}", 403)
            for method, path in [
                ("POST", "/rules"),
                ("PUT", f"/rules/{h.r}"),
                ("POST", f"/rules/{h.r}/duplicate"),
                ("PATCH", f"/rules/{h.r}/enabled"),
                ("DELETE", f"/rules/{h.r}"),
                ("PATCH", "/users/1"),
                ("POST", "/users/1/reset-password"),
                ("POST", "/users/1/deactivate"),
                ("POST", "/users/1/reactivate"),
            ]:
                call(client, method, path, 403, json={})
        for workspace, actions in [
            ("technician", ["start", "submit-qa"]),
            ("approver", ["approve", "dismiss", "hold", "qa-close"]),
        ]:
            for action in actions:
                kwargs = (
                    {"data": {"repair_notes": "checked machine"}, "files": {"files": ("test.jpg", b"proof")}}
                    if action == "submit-qa"
                    else {"json": {"hold_reason": "investigate"}}
                )
                if workspace != role:
                    call(client, "POST", f"/{workspace}/work-orders/{h.w}/{action}", 403, **kwargs)
                else:
                    cross(client, "POST", f"/{workspace}/work-orders/{site.away.w}/{action}", **kwargs)
                    call(client, "POST", f"/{workspace}/work-orders/{site.foreign.w}/{action}", 404, **kwargs)


@pytest.mark.parametrize("role", ROLES)
def test_telemetry_alerts_and_bulk_isolation(client, site, role):
    site.login(role)
    h, b, f = site.home, site.away, site.foreign
    base = f"/telemetry/assets/{h.a}"
    with unchanged(site):
        if role not in ROLES[:2]:
            call(client, "POST", base + "/upload", 403, **replay())
        if role == "approver":
            for action in ["step", "inject-fault"]:
                call(client, "POST", base + "/" + action, 403, json={})
        if role != "admin":
            cross(client, "POST", "/telemetry/fast-forward?plant_id=" + str(b.p), json={"hours": 2})
            for action in ("raise-work-order", "dismiss"):
                cross(client, "POST", f"/alerts/{b.h}/{action}")
            if role != "approver":
                for action in ("step", "inject-fault"):
                    cross(client, "POST", f"/telemetry/assets/{b.a}/{action}", json={})
                call(client, "POST", base + "/inject-fault", 404, json={"rule_id": b.r, "metrics": {"vibration": 1}})
            if role == "plant_admin":
                cross(client, "POST", f"/telemetry/assets/{b.a}/upload", **replay())
        call(client, "POST", f"/alerts/{f.h}/dismiss", 404)
        call(client, "POST", f"/alerts/{f.h}/raise-work-order", 404)
    result = call(client, "POST", "/telemetry/fast-forward", json={"hours": 1}).json()
    assert set(result["auto_approved_ids"]) == ({h.w, b.w} if role == "admin" else {h.w})
    assert site.db.get(WorkOrder, f.w).status == "PENDING_APPROVAL"
    if role != "admin":
        assert site.db.get(WorkOrder, b.w).status == "PENDING_APPROVAL"
    if role in ROLES[:2]:
        assert call(client, "POST", base + "/upload", **replay()).json()["rows_loaded"] == 1
    if role != "approver":
        call(client, "POST", base + "/step")
        call(client, "POST", base + "/inject-fault", json={"metrics": {"vibration": 10}})
    call(client, "POST", f"/alerts/{h.h}/raise-work-order", 201)
    call(client, "POST", f"/alerts/{h.h}/dismiss")
    assert site.db.get(Alert, h.h).status == "DISMISSED"


def test_workspace_lifecycle_and_evidence(client, site):
    h = site.home
    site.login("approver")
    ap = f"/approver/work-orders/{h.w}"
    call(client, "POST", ap + "/hold", json={"hold_reason": "review"})
    call(client, "POST", ap + "/approve")
    site.login("technician")
    tp = f"/technician/work-orders/{h.w}"
    call(client, "POST", tp + "/start")
    from base64 import b64decode
    proof = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
    result = call(
        client,
        "POST",
        tp + "/submit-qa",
        data={"repair_notes": "Pump repaired"},
        files={"files": ("proof.png", proof)},
    ).json()
    path = result["evidence_urls"][-1]
    site.login("approver")
    assert client.get(path).content == proof
    call(client, "POST", ap + "/qa-close", json={"notes": "approved"})
    assert site.db.get(WorkOrder, h.w).status == "CLOSED"
    away = site.away.users["technician"]
    client.headers["Authorization"] = "Bearer " + create_access_token(away.id, away.role)
    assert client.get(path).json() == DENIED
    call(client, "GET", "/evidence/not-linked.jpg", 404)


def test_invalid_accounts_and_anonymous_on_all_business_routes(client, site):
    import re

    paths = client.app.openapi()["paths"]
    routes = [
        (method, re.sub(r"{[^}]+}", "1", path))
        for path, ops in paths.items()
        if path.startswith(API + "/") and not path.startswith((API + "/auth/", API + "/health"))
        for method in ops
    ]
    assert len(routes) >= 80
    user = site.home.users["technician"]
    user.plant_id = None
    site.db.commit()
    with unchanged(site):
        for method, path in routes:
            assert client.request(method, path).status_code == 401, (method, path)
        site.login("technician")
        for method, path in routes:
            result = client.request(method, path)
            assert result.status_code == 403 and result.json() == DENIED, (method, path)
    user.plant_id = site.foreign.p
    site.db.commit()
    cross(client, "GET", "/dashboard")
    user.role = "unsupported"
    site.db.commit()
    call(client, "GET", "/auth/me", 403)


def test_inconsistent_parent_links(client, site):
    h, b = site.home, site.away
    site.login("technician")
    db = site.db
    db.add(RuleCondition(rule_id=h.r, metric_key="missing", operator="gt", value=1))
    db.get(Document, h.docs[0]).asset_id = b.a
    db.get(Alert, h.h).asset_id = b.a
    db.get(WorkOrder, h.w).plant_id = b.p
    db.get(WorkOrder, b.w).plant_id = h.p
    db.commit()
    with unchanged(site):
        site.login("plant_admin")
        assert call(client, "GET", "/rules").json()["total"] == 0
        call(client, "POST", f"/rules/{h.r}/duplicate", 404)
        site.login("technician")
        assert not call(client, "GET", f"/plants/{h.p}/documents").json()
        call(client, "GET", f"/documents/{h.docs[0]}/download", 404)
        assert call(client, "GET", "/alerts").json()["total"] == 0
        call(client, "POST", f"/alerts/{h.h}/dismiss", 404)
        call(client, "GET", f"/technician/work-orders/{b.w}", 404)
        call(client, "GET", f"/evidence/{b.file}", 404)
        call(client, "POST", f"/technician/work-orders/{b.w}/start", 404)


def test_live_access_and_session_revocation(client, site):
    url = API + "/ws/live"
    key = get_settings().AUTH_COOKIE_NAME
    home = site.home
    user = home.users["technician"]
    for token in [None, create_refresh_token(user.id, user.role)]:
        if token:
            client.cookies.set(key, token)
        with pytest.raises(WebSocketDisconnect) as exc, client.websocket_connect(url):
            pytest.fail("unexpected connection")
        assert exc.value.code == 4401

    def send(plant, oid=user.org_id):
        async def emit():
            await ws_manager.broadcast("probe", {"plant": plant}, org_id=oid, plant_id=plant)

        client.portal.call(emit)

    for role in ROLES:
        actor = home.users[role]
        client.cookies.set(key, create_access_token(actor.id, role))
        with client.websocket_connect(url) as ws:
            send(home.p, site.foreign.users["technician"].org_id)
            send(None)
            send(site.away.p)
            send(home.p)
            for plant in [None, site.away.p, home.p] if role == "admin" else [home.p]:
                assert ws.receive_json() == {"type": "probe", "payload": {"plant": plant}}
    client.cookies.set(key, create_access_token(user.id, user.role))
    with client.websocket_connect(url) as ws:
        user.plant_id = None
        site.db.commit()
        send(home.p)
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        assert exc.value.code == 4403
    with pytest.raises(WebSocketDisconnect) as exc, client.websocket_connect(url):
        pytest.fail("unexpected connection")
    assert exc.value.code == 4403


def test_live_http_four_roles(client, site):
    """Use a real loopback socket and the same disposable DB dependency as the test client."""
    import os
    import socket
    import threading
    import time
    import httpx
    import uvicorn

    port = int(os.getenv("S2_SMOKE_PORT", "0"))
    assert port in (0, 8000, 8001)
    h = site.home
    with socket.socket() as sock:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        sock.bind(("127.0.0.1", port))
        port = sock.getsockname()[1]
        server = uvicorn.Server(
            uvicorn.Config(
                client.app,
                host="127.0.0.1",
                port=port,
                access_log=False,
                log_level="critical",
                lifespan="off",
                log_config=None,
            )
        )
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(150):
                if server.started or not thread.is_alive():
                    break
                time.sleep(0.1)
            assert server.started
            with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=15) as http:
                health = call(http, "GET", "/health").json()
                assert health["status"] == "ok" and health["database"] == site.db.get_bind().dialect.name
                assert "swagger-ui" in http.get("/docs").text
                assert API + "/assets" in http.get("/openapi.json").json()["paths"]
                call(http, "GET", "/assets", 401)
                for role in ROLES:
                    user = h.users[role]
                    call(http, "POST", "/auth/login", json=dict(email=user.email, password=site.password))
                    assert call(http, "POST", "/auth/refresh").json()["role"] == role
                    assert call(http, "GET", "/auth/me").json()["id"] == user.id
                    for path in [
                        "/dashboard",
                        "/assets",
                        f"/assets/{h.a}",
                        f"/assets/{h.a}/components",
                        f"/assets/{h.a}/components/pumpVolute",
                    ]:
                        call(http, "GET", path)
                    call(http, "GET", "/users", 200 if role in ROLES[:2] else 403)
                    call(http, "GET", "/plans", 200 if role == "admin" else 403)
                    if role != "admin":
                        cross(http, "GET", f"/assets/{site.away.a}")
                    if role == "plant_admin":
                        call(http, "PATCH", f"/assets/{h.a}", json={"name": "Local verification"})
                        call(
                            http,
                            "POST",
                            "/users",
                            201,
                            json=dict(
                                role="technician", plant_id=h.p, full_name="Test user", email="isolated@example.com"
                            ),
                        )
                        cross(http, "PATCH", f"/assets/{site.away.a}", json={"name": "Denied"})
                    assert http.post(API + "/auth/logout").is_success
                    call(http, "GET", "/auth/me", 401)
                print(
                    f"\nS2_HTTP_PASS port={port} database={health['database']} health=200 docs=200 openapi=200 roles=4"
                )
        finally:
            server.should_exit = True
            thread.join(15)
            assert not thread.is_alive()


def test_admin_surfaces_and_public_signup(client, site, monkeypatch):
    site.login("admin")
    plan = call(client, "POST", "/plans", 201, json={"name": "Test tier"}).json()["id"]
    call(client, "PATCH", f"/plans/{plan}", json={"name": "New tier"})
    assert call(client, "POST", "/organization/plan", json={"plan_id": plan}).json()["plan_id"] == plan
    plant = call(client, "POST", "/plants", 201, json={"name": "Local test", "code": "TEST"}).json()["id"]
    pp = f"/plants/{plant}"
    call(client, "PATCH", pp, json={"name": "Local second", "code": "TEST"})
    sample = call(client, "GET", f"/asset-types/{site.home.t}").json()
    cat = call(client, "POST", "/asset-types", 201, json=sample | {"code": "TEST"}).json()
    cp = f"/asset-types/{cat['id']}"
    call(client, "PATCH", cp, json={"name": "Test catalog"})
    call(client, "PATCH", cp + "/parts/" + str(cat["parts"][0]["id"]), json={"label": "New label"})
    call(client, "PUT", cp + "/metrics", json=sample["metrics"])
    for path in [pp, cp]:
        call(client, "POST", path + "/deactivate")
        call(client, "POST", path + "/reactivate")
    admin = site.home.users["admin"]
    with unchanged(site):
        call(client, "PATCH", f"/users/{admin.id}", 400, json={"role": "technician", "plant_id": site.home.p})
        call(client, "POST", f"/users/{admin.id}/deactivate", 400)
    client.headers.pop("Authorization")
    monkeypatch.setattr(get_settings(), "ALLOW_PUBLIC_SIGNUP", True)
    result = call(
        client,
        "POST",
        "/auth/signup",
        201,
        json={
            "role": "admin",
            "plant_id": site.away.p,
            "email": "visitor@example.com",
            "password": site.password,
            "full_name": "New visitor",
        },
    ).json()["user"]
    assert result["role"] == "technician" and result["plant_id"] == site.home.p and not result["is_active"]


def test_filtered_workspace_and_alert_links(client, site):
    h, b = site.home, site.away
    site.login("approver")
    pending = call(client, "GET", "/approver/queues").json()["pending_approval"]
    assert [item["id"] for item in pending] == [h.w]
    call(client, "POST", f"/approver/work-orders/{h.w}/dismiss")
    assert call(client, "GET", "/approver/history").json()["total"] == 1
    site.login("technician")
    assert call(client, "GET", "/technician/history").json()["total"] == 1
    with unchanged(site):
        cross(client, "GET", f"/alerts?asset_id={b.a}")
        cross(client, "GET", f"/technician/work-orders/{b.w}")
        call(client, "GET", f"/technician/work-orders/{site.foreign.w}", 404)
    site.login("admin")
    assert call(client, "GET", f"/dashboard?plant_id={b.p}").json()["counts"]["users"] == 1
    assert call(client, "GET", f"/audit-log?plant_id={b.p}").json()["total"] == 1
    result = call(client, "POST", f"/telemetry/fast-forward?plant_id={b.p}", json={"hours": 1})
    assert result.json()["auto_approved_ids"] == [b.w]
