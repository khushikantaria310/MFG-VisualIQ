from datetime import datetime, timedelta
from unittest.mock import Mock

from app import scheduler
from app.security import create_access_token
from app.ws_manager import ws_manager
from test_s2_matrix import API, call, site as _site

site = _site


def test_ambiguous_uploads_rejected(client, site):
    site.login("plant_admin")
    url = f"/telemetry/assets/{site.home.a}/upload"
    for file in [
        ("x.csv", b"vibration,vibration\n99,1"),
        ("x.json", b'[{"vibration":99,"vibration":1}]'),
        ("x.json", b'[{"vibration":true}]'),
    ]:
        call(client, "POST", url, 422, files={"file": file})
    call(client, "POST", url, files={"file": ("ok.csv", b"vibration\n1")})


def test_warning_limits_and_thresholds(client, site):
    site.login("plant_admin")
    condition = dict(metric_key="vibration", operator="gt", value=5)
    rule = dict(asset_id=site.home.a, name="Delay", response="workorder", match="all", conditions=[condition])
    bad_part = call(client, "POST", "/rules", 400, json=rule | dict(type_part_id=999999))
    assert bad_part.json()["code"] == "invalid_part"
    for invalid in [
        dict(auto_approve_hours=0), dict(auto_approve_hours=73),
        dict(conditions=[condition | dict(value=1e9)]),
        dict(conditions=[condition | dict(operator="between", value_to=4)]),
    ]:
        call(client, "POST", "/rules", 422, json=rule | invalid)
    for delay in (None, 1, 72):
        payload = rule | dict(name=f"Delay {delay}", auto_approve_hours=delay)
        assert call(client, "POST", "/rules", 201, json=payload).json()["auto_approve_hours"] == (delay or 24)


def test_rules_and_websocket(client, site):
    site.login("plant_admin")
    h = site.home
    base = f"/telemetry/assets/{h.a}"
    for file in [
        ("bad.csv", b"unknown\n1"),
        ("x.json", b'[{"vibration":"nan"}]'),
        ("bad.log", b"bad"),
        ("bad.csv", b"\xff"),
    ]:
        call(client, "POST", base + "/upload", 422, files={"file": file})
    call(client, "POST", base + "/inject-fault", 422, json={"metrics": {"other": 1}})
    uploaded = call(
        client, "POST", base + "/upload", files={"file": ("x.json", b'[{"vibration":1,"flow_rate":70}]')}
    ).json()
    assert uploaded["is_demo"] and uploaded["rows_loaded"] == 1
    rule = dict(
        asset_id=h.a,
        name="Combined",
        response="emergency",
        sla_hours=2,
        match="all",
        conditions=[
            dict(metric_key="vibration", operator="gte", value=5),
            dict(metric_key="flow_rate", operator="between", value=90, value_to=110),
        ],
    )
    call(client, "POST", "/rules", 422, json=rule | dict(sla_hours=5))
    call(client, "POST", "/rules", 422, json=rule | dict(sla_hours=0))
    emergency = call(client, "POST", "/rules", 201, json=rule).json()
    warning = call(
        client,
        "POST",
        "/rules",
        201,
        json=rule | dict(name="Either", match="any", response="workorder", sla_hours=None, auto_approve_hours=3),
    ).json()
    call(client, "PATCH", f"/rules/{emergency['id']}/enabled", json={"is_enabled": False})
    first = call(client, "POST", base + "/inject-fault", json={"metrics": {"vibration": 6}}).json()
    assert len(first["work_orders_created"]) == 1
    order = call(client, "GET", f"/work-orders/{first['work_orders_created'][0]['id']}").json()
    assert order["rule_id"] == warning["id"] and order["status"] == "PENDING_APPROVAL"

    def elapsed(row, a, b):
        return datetime.fromisoformat(row[a]) - datetime.fromisoformat(row[b])

    assert elapsed(order, "auto_approve_at", "created_at") == timedelta(hours=3)
    ff = call(client, "POST", "/telemetry/fast-forward", json={"hours": 4}).json()
    assert order["id"] in ff["auto_approved_ids"]
    auto = call(client, "GET", f"/work-orders/{order['id']}").json()
    assert elapsed(auto, "sla_deadline", "approved_at") == timedelta(hours=24)
    call(client, "PUT", f"/rules/{emergency['id']}", json=rule)
    assert not call(client, "POST", base + "/inject-fault", json={"metrics": {"vibration": 6}}).json()["alerts_created"]
    actor = h.users["technician"]
    site.login("technician")
    cookie = create_access_token(actor.id, actor.role)
    client.cookies.set("cmms_session", cookie)
    with client.websocket_connect(API + "/ws/live") as ws:

        async def probe():
            for plant in [site.away, site.foreign]:
                await ws_manager.broadcast(
                    "work_order_updated", {}, org_id=plant.users["technician"].org_id, plant_id=plant.p
                )

        client.portal.call(probe)
        result = call(
            client, "POST", base + "/inject-fault", json={"metrics": {"vibration": 6, "flow_rate": 100}}
        ).json()
        assert result["demo_notice"] == "Demo data — not live plant telemetry"
        emergency_id = result["work_orders_created"][0]["id"]
        wo = call(client, "GET", f"/work-orders/{emergency_id}").json()
        assert elapsed(wo, "sla_deadline", "created_at") == timedelta(hours=2)
        call(client, "POST", f"/technician/work-orders/{emergency_id}/start")
        for event, keys in [
            ("telemetry_point", "asset_id asset_tag ts metrics is_injected"),
            ("alert_created", "id asset_id type_part_id tier title"),
            ("work_order_created", "id asset_id tier status title"),
            ("work_order_updated", "id asset_id status title"),
        ]:
            message = ws.receive_json()
            assert set(message) == {"type", "payload"} and message["type"] == event
            assert set(message["payload"]) == set(keys.split()) and message["payload"]["asset_id"] == h.a
    assert not ws_manager._connections
    client.cookies.clear()
    site.login("plant_admin")
    call(client, "DELETE", f"/rules/{warning['id']}", 204)


def test_scheduler_intervals(monkeypatch):
    factory = Mock()
    catch_up = Mock()
    monkeypatch.setattr(scheduler, "_scheduler", None)
    monkeypatch.setattr(scheduler, "BackgroundScheduler", factory)
    monkeypatch.setattr(scheduler, "_escalation_job", catch_up)
    scheduler.start_scheduler()
    scheduler.start_scheduler()
    catch_up.assert_called_once()
    assert [c.kwargs["seconds"] for c in factory.return_value.add_job.call_args_list] == [15, 12]
    scheduler.stop_scheduler()
    factory.return_value.shutdown.assert_called_once_with(wait=False)


def test_cooldown_and_default_sla(client, site):
    from app.models import Asset, utcnow
    from app.telemetry_engine import step_asset_telemetry

    site.login("plant_admin")
    rule = call(
        client,
        "POST",
        "/rules",
        201,
        json=dict(
            asset_id=site.home.a,
            name="Default emergency",
            response="emergency",
            conditions=[dict(metric_key="vibration", operator="gt", value=5)],
        ),
    ).json()
    assert rule["sla_hours"] == 4
    asset = site.db.get(Asset, site.home.a)
    now = utcnow()

    def step(seconds):
        return step_asset_telemetry(
            site.db, asset, ts_override=now + timedelta(seconds=seconds), metrics_override={"vibration": 10}
        )[1]["work_orders"]

    initial = step(0)[0]
    assert initial.sla_deadline - initial.created_at == timedelta(hours=4)
    site.login("approver")
    call(client, "POST", f"/approver/work-orders/{initial.id}/qa-close")
    assert step(59) == []
    assert len(step(61)) == 1
