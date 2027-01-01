from statistics import median
from time import perf_counter

from sqlalchemy import select, text

from app.database import get_db
from app.models import Alert, AuditLog, Plant, User, WorkOrder, utcnow
from app.security import create_access_token
from app.seed import seed_demo_data
from test_s2_matrix import API, call, cross, site as _site

site = _site

ACTIONS = [
    {"id": "asset_explorer", "label": "Asset Explorer", "route": "/assets"},
    {"id": "knowledge_hub", "label": "Knowledge Hub", "route": "/knowledge"},
    {"id": "asset_studio", "label": "Asset Studio", "route": "/studio"},
]


def test_scoped_totals_privacy_and_ordering(client, site):
    assert call(client, "GET", "/dashboard", 401).json()["code"] == "unauthorized"
    site.login("admin")
    cross(client, "GET", f"/dashboard?plant_id={site.foreign.p}")
    assert call(client, "GET", "/dashboard?plant_id=bad", 422).json()["code"] == "validation_error"
    h = site.home
    now = utcnow()
    common = dict(org_id=h.users["admin"].org_id, plant_id=h.p)
    states = "DRAFT OPEN AUTO_APPROVED IN_PROGRESS ON_HOLD SUBMITTED_QA CLOSED DISMISSED".split()
    for status in states:
        site.db.add(
            WorkOrder(**common, asset_id=h.a, title=status, status=status, tier="INSPECTION_ALERT", source="manual")
        )
    for tier in ["EMERGENCY_4H", "WARNING_24H_AUTO"]:
        for status in ["OPEN", "ACKNOWLEDGED"]:
            site.db.add(Alert(**common, asset_id=h.a, title=tier, tier=tier, status=status, summary="Test"))
    entries = []
    for i in range(10):
        entry = AuditLog(
            **common,
            entity="asset",
            entity_id=h.a,
            created_at=now,
            action="update",
            user_id=site.away.users["technician"].id,
            summary="PRIVATE",
            details_json={"nested": [{"name": "PRIVATE"}]},
        )
        entries.append(entry)
        site.db.add(entry)
    site.db.commit()
    # Independent SQL for this plant, where all parent links are valid.
    expected = dict(site.db.execute(text("""
        SELECT status, count(*) FROM work_orders WHERE org_id=:org_id AND plant_id=:plant_id GROUP BY status
    """), common).all())
    for role in ("admin", "plant_admin", "technician", "approver"):
        site.login(role)
        response = call(client, "GET", f"/dashboard?plant_id={h.p}")
        body = response.json()
        assert set(body) == set("plant_id is_demo demo_notice setup counts recent_activity "
                                "recent_runs status_breakdown quick_actions".split())
        assert body["status_breakdown"]["work_orders"] == expected
        assert body["plant_id"] == h.p and body["quick_actions"] == ACTIONS and body["recent_runs"] == []
        assert body["is_demo"] and body["demo_notice"] == "Demo data — not live plant telemetry"
        counts = body["counts"]
        assert counts["open_work_orders"] == 5 and counts["pending_approvals"] == 1 and counts["open_alerts"] == 3
        assert body["status_breakdown"] == dict(
            assets={"active": 1, "inactive": 0},
            work_orders=dict.fromkeys(states + ["PENDING_APPROVAL"], 1),
            alerts={"EMERGENCY_4H": 1, "WARNING_24H_AUTO": 1, "INSPECTION_ALERT": 1},
        )
        assert "PRIVATE" not in response.text
        assert [r["id"] for r in body["recent_activity"]] == [e.id for e in entries[::-1][:8]]
        assert all(r["user_id"] is None and r["user_email"] is None for r in body["recent_activity"])
        if role != "admin":
            cross(client, "GET", f"/dashboard?plant_id={site.away.p}")


def test_empty_scope_health_and_demo_timings(client):
    sessions = client.app.dependency_overrides[get_db]()
    db = next(sessions)
    try:
        seed_demo_data(db)
        admin = db.scalar(select(User).where(User.role == "admin"))
        client.headers["Authorization"] = "Bearer " + create_access_token(admin.id, admin.role)
        empty = Plant(org_id=admin.org_id, code="EMPTY", name="Empty", is_active=False)
        db.add(empty)
        db.commit()
        body = call(client, "GET", f"/dashboard?plant_id={empty.id}").json()
        assert not any(body["counts"].values()) and not any(body["setup"].values())
        assert not any(v for group in body["status_breakdown"].values() for v in group.values())
        assert body["recent_runs"] == body["recent_activity"] == [] and body["quick_actions"] == ACTIONS
        health = call(client, "GET", "/health").json()
        assert health["status"] == "ok" and health["database"] == db.get_bind().dialect.name
        assert health["version"] and health["vector_mode"] in {"sqlite_numpy", "postgres_numpy", "pgvector"}
        assert client.get("/docs").status_code == 200
        assert API + "/dashboard" in client.get("/openapi.json").json()["paths"]
        db.delete(empty)
        db.commit()
        for _ in range(5):
            call(client, "GET", "/dashboard")
        samples = []
        for _ in range(30):
            start = perf_counter()
            result = call(client, "GET", "/dashboard")
            samples.append((perf_counter() - start) * 1000)
        demo = result.json()
        assert demo["plant_id"] is None and demo["counts"]["active_rules"] == 7 and demo["counts"]["assets"] == 3
        print(
            "Dashboard",
            health["database"],
            demo["counts"],
            "median/p95/max ms",
            *(round(n, 2) for n in [median(samples), sorted(samples)[28], max(samples)]),
        )
    finally:
        sessions.close()
