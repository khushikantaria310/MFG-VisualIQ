from base64 import b64decode
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from threading import Barrier

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Alert, AuditLog, User, WorkOrder, utcnow
from app.security import create_access_token
from app.telemetry_engine import run_escalation_tick
from test_s2_matrix import API, call, site as _site, cross, unchanged

site = _site

PNG = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
FILE = ("proof.png", PNG, "image/png")


def draft(client, site):
    site.login("technician")
    wo = call(
        client,
        "POST",
        "/work-orders",
        201,
        json=dict(
            asset_id=site.home.a,
            title="Check coupling",
            safety_notes="Isolate",
            missing_info=["Part number"],
            comments="Initial",
        ),
    ).json()
    assert wo["source"] == "manual" and wo["status"] == "DRAFT" and wo["created_by"] == site.home.users["technician"].id
    assert all(wo[k] is None for k in ("alert_id", "rule_id", "auto_approve_at", "sla_deadline", "approved_at"))
    return "/work-orders/" + str(wo["id"])


def test_manual_lifecycle(client, site):
    path = draft(client, site)
    assert call(client, "GET", path).json()["missing_info"] == ["Part number"]
    assert call(client, "GET", "/work-orders?status=DRAFT").json()["total"] == 1
    for invalid in (
        {"title": " "},
        {"status": "OPEN"},
        {"tier": "EMERGENCY_4H"},
        {"source": "telemetry"},
        {"asset_id": None},
        {"type_part_id": 99999},
        {"evidence_urls": ["https://example.org/img.png"]},
    ):
        call(client, "PATCH", path, 422, json=invalid)
    site.login("plant_admin")
    call(client, "PATCH", path, json={"description": "Inspect", "comments": "Changed"})
    submitted = call(client, "POST", path + "/submit").json()
    assert submitted["status"] == "PENDING_APPROVAL" and submitted["auto_approve_at"] is None
    call(client, "PATCH", path, 400, json={"title": "x"})
    call(client, "POST", path + "/submit", 400)
    call(client, "POST", path + "/approve", 403)
    call(client, "POST", "/telemetry/fast-forward", json={"hours": 168})
    assert call(client, "GET", path).json()["status"] == "PENDING_APPROVAL"
    site.login("approver")
    assert submitted["id"] in [w["id"] for w in call(client, "GET", "/approver/queues").json()["pending_approval"]]
    wo = call(client, "POST", path + "/approve", json={"comments": "Approved"}).json()
    assert datetime.fromisoformat(wo["sla_deadline"]) - datetime.fromisoformat(wo["approved_at"]) == timedelta(hours=24)
    call(client, "POST", path + "/approve", 400)
    site.login("technician")
    assert wo["id"] in call(client, "GET", "/technician/workspace").json()["available_ids"]
    call(client, "POST", "/technician" + path + "/start")
    assert wo["id"] in call(client, "GET", "/technician/workspace").json()["assigned_ids"]
    call(client, "PATCH", "/technician" + path + "/repair", json={"repair_notes": "Adjusted shaft"})
    assert call(client, "GET", path).json()["repair_notes"] == "Adjusted shaft"
    call(client, "POST", "/technician" + path + "/submit-qa", data={"repair_notes": "Replaced seal"})
    site.login("approver")
    closed = call(client, "POST", "/approver" + path + "/qa-close", json={"notes": "Checked"}).json()
    assert closed["closed_by"] == site.home.users["approver"].id and closed["closed_at"]
    assert closed["qa_notes"] == "Checked" and closed["ai_compliance_summary"] is None
    history = call(client, "GET", path + "/history").json()
    assert [e["action"] for e in history] == [
        "create",
        "edit",
        "submit",
        "approve",
        "start",
        "repair",
        "submit_qa",
        "qa_close",
    ]
    assert [e["details_json"]["comments"] for e in history if "comments" in e["details_json"]] == [
        "Initial",
        "Changed",
        "Approved",
    ]
    assert all(e["user_id"] for e in history)
    call(client, "POST", path + "/reject", 400, json={"reason": "Closed"})
    call(client, "POST", "/approver" + path + "/qa-close", 400)


@pytest.mark.parametrize("submit", [True, False])
def test_hold_never_bypasses_approval(client, site, submit):
    path = draft(client, site)
    if submit:
        call(client, "POST", path + "/submit")
    site.login("approver")
    hold = "/approver" + path + "/hold"
    call(client, "POST", hold, 422, json={"hold_reason": "   "})
    held = call(client, "POST", hold, json={"hold_reason": "Check parts"}).json()
    assert held["status"] == "ON_HOLD" and held["sla_deadline"] is None
    call(client, "POST", hold, 400, json={"hold_reason": "Again"})
    call(client, "POST", "/approver" + path + "/qa-close", 400)
    site.login("technician")
    with unchanged(site):
        call(client, "POST", "/technician" + path + "/start", 400)
        call(client, "PATCH", "/technician" + path + "/repair", 400, json={"repair_notes": "Bypass"})
        call(client, "POST", path + "/evidence", 400, files={"files": FILE})
        call(client, "POST", "/technician" + path + "/submit-qa", 400, data={"repair_notes": "Bypass"})
    site.login("approver")
    call(client, "POST", path + "/reject", 422, json={"reason": "   "})
    dismissed = call(client, "POST", path + "/reject", json={"reason": "Unnecessary"}).json()
    assert dismissed["rejection_reason"] == "Unnecessary" and dismissed["status"] == "DISMISSED"
    assert dismissed["approved_at"] is None
    call(client, "POST", path + "/approve", 400)


def test_draft_access_and_evidence(client, site):
    path = draft(client, site)
    with unchanged(site):
        cross(client, "POST", "/work-orders", json={"asset_id": site.away.a, "title": "Denied"})
        call(client, "POST", "/work-orders", 404, json={"asset_id": site.foreign.a, "title": "Denied"})
        cross(client, "GET", f"/work-orders/{site.away.w}")
        call(client, "GET", f"/work-orders/{site.foreign.w}/history", 404)
        for bad in (
            ("bad.png", b"fake"),
            ("bad.txt", PNG),
            ("large.png", b"x" * (10 * 1024 * 1024 + 1)),
            ("empty.jpg", b""),
        ):
            call(client, "POST", path + "/evidence", 422, files=[("files", FILE), ("files", bad)])
        call(client, "PATCH", path, 422, json={"evidence_urls": ["../file"]})
    url = call(client, "POST", path + "/evidence", files={"files": FILE}).json()["evidence_urls"][0]
    assert client.get(url).content == PNG
    call(client, "PATCH", draft(client, site), 422, json={"evidence_urls": [url]})
    site.login("plant_admin")
    other = call(client, "POST", "/work-orders", 201, json={"asset_id": site.home.a, "title": "Other"}).json()
    site.login("technician")
    call(client, "POST", f"/work-orders/{other['id']}/submit", 403)
    call(client, "PATCH", f"/work-orders/{other['id']}", 403, json={"title": "Hijack"})
    for role in ("admin", "approver"):
        site.login(role)
        call(client, "POST", "/work-orders", 403, json={"asset_id": site.home.a, "title": "Denied"})
    for plant, expected in [(site.away, 403), (site.foreign, 404)]:
        actor = plant.users["technician"]
        client.headers["Authorization"] = "Bearer " + create_access_token(actor.id, actor.role)
        assert client.get(url).status_code == expected
        assert client.post(API + path + "/evidence", files={"files": FILE}).status_code == expected


def race(fn):
    barrier = Barrier(2)

    def run(i):
        barrier.wait(10)
        return fn(i)

    with ThreadPoolExecutor(2) as pool:
        return list(pool.map(run, range(2)))


def test_concurrent_claim_and_takeover(client, site):
    path = draft(client, site)
    call(client, "POST", path + "/submit")
    site.login("approver")
    call(client, "POST", path + "/approve")
    actor = site.home.users["technician"]
    other = User(
        org_id=actor.org_id,
        plant_id=actor.plant_id,
        role=actor.role,
        full_name="Second",
        email="second@example.org",
        password_hash="disabled",
    )
    site.db.add(other)
    site.db.commit()
    headers = [{"Authorization": "Bearer " + create_access_token(u.id, u.role)} for u in (actor, other)]
    results = race(lambda i: client.post(API + "/technician" + path + "/start", headers=headers[i]).status_code)
    assert sorted(results) == [200, 403]
    client.headers.update(headers[results.index(403)])
    with unchanged(site):
        call(client, "POST", "/technician" + path + "/submit-qa", 403, data={"repair_notes": "Hijack"})
        call(client, "PATCH", "/technician" + path + "/repair", 403, json={"repair_notes": "Hijack"})
        call(client, "POST", path + "/evidence", 403, files={"files": FILE})


def test_concurrent_tick_and_manual_exclusion(client, site):
    path = draft(client, site)
    wo = call(client, "POST", path + "/submit").json()
    manual = site.db.get(WorkOrder, wo["id"])
    manual.auto_approve_at = utcnow() - timedelta(hours=1)
    site.db.commit()
    engine = site.db.get_bind()

    def tick(_):
        with Session(engine, expire_on_commit=False) as db:
            return [w.id for w in run_escalation_tick(db)]

    ids = sum(race(tick), [])
    assert sorted(ids) == sorted([site.home.w, site.away.w, site.foreign.w])
    site.db.refresh(manual)
    assert manual.status == "PENDING_APPROVAL" and manual.sla_deadline is None
    assert len(site.db.scalars(select(AuditLog).where(AuditLog.action == "auto_approve")).all()) == 3


def test_concurrent_conversion_and_retry_after_close(client, site):
    site.login("approver")
    url = f"/alerts/{site.home.h}/raise-work-order"
    responses = race(lambda _: call(client, "POST", url, 201).json())
    assert sorted(r["already_exists"] for r in responses) == [False, True]
    first = responses[0]["work_order_id"]
    order = call(client, "GET", f"/work-orders/{first}").json()
    assert datetime.fromisoformat(order["sla_deadline"]) - datetime.fromisoformat(order["created_at"]) == timedelta(
        hours=24
    )
    call(client, "POST", f"/approver/work-orders/{first}/qa-close")
    retry = call(client, "POST", url, 201).json()
    assert retry["work_order_id"] == first and retry["already_exists"] and retry["status"] == "CLOSED"
    assert site.db.get(Alert, site.home.h).status == "ACKNOWLEDGED"


def test_operational_transition_matrix(client, site):
    h = site.home
    props = dict(org_id=h.users["admin"].org_id, plant_id=h.p, asset_id=h.a, tier="WARNING_24H_AUTO", title="Matrix")
    active = {"OPEN", "IN_PROGRESS", "AUTO_APPROVED", "SUBMITTED_QA"}
    nonterminal = active | {"PENDING_APPROVAL", "ON_HOLD", "DRAFT"}
    for action, states, target, params in [
        ("hold", nonterminal - {"ON_HOLD"}, "ON_HOLD", {"json": {"hold_reason": "Check again"}}),
        ("dismiss", nonterminal, "DISMISSED", {}),
        ("approve", {"PENDING_APPROVAL", "ON_HOLD"}, "OPEN", {}),
        ("qa-close", active, "CLOSED", {}),
        ("start", {"OPEN", "AUTO_APPROVED", "ON_HOLD"}, "IN_PROGRESS", {}),
        (
            "submit-qa",
            {"OPEN", "AUTO_APPROVED", "IN_PROGRESS", "ON_HOLD"},
            "SUBMITTED_QA",
            {"data": {"repair_notes": "Checked parts"}},
        ),
    ]:
        role = "technician" if action in {"start", "submit-qa"} else "approver"
        site.login(role)
        for state in sorted(states | {"CLOSED", "DISMISSED"}):
            wo = WorkOrder(**props, status=state, approved_at=utcnow() if state in active | {"ON_HOLD"} else None)
            site.db.add(wo)
            site.db.commit()
            result = call(
                client, "POST", f"/{role}/work-orders/{wo.id}/{action}", 200 if state in states else 400, **params
            ).json()
            if state in states:
                assert result["status"] == target
            else:
                assert result["code"] == "invalid_transition"


def test_canonical_missing_assignment_and_draft_reject(client, site):
    path = draft(client, site)
    site.login("approver")
    call(client, "POST", path + "/approve", 400)
    assert call(client, "POST", path + "/reject", json={"reason": "Duplicate"}).json()["status"] == "DISMISSED"
    site.login("technician")
    site.home.users["technician"].plant_id = None
    site.db.commit()
    for url in ("/work-orders", path, path + "/history", "/dashboard"):
        cross(client, "GET", url)
    cross(client, "POST", "/work-orders", json={"asset_id": site.home.a, "title": "Invalid"})
