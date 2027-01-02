"""KT extension using the four-role, two-organization S2 fixture."""
from app.models import WorkOrder
from test_s2_matrix import API, call, rule_data, site as _site
from test_s6_workflows import race

site = _site


def test_catalog_graph_and_metadata(client, site):
    site.login("admin")
    url = f"/asset-types/{site.home.t}"
    pump = call(client, "GET", url).json()
    parts = {p["component_id"]: p for p in pump["parts"]}
    base = url + "/parts/" + str(parts["baseFrame"]["id"])
    for key in ["baseFrame", "unknown", "coupling", "hopperAndTray"]:
        call(client, "PATCH", base, 422, json={"parent_component_id": key})
    for bad in [pump["parts"][:-1], [dict(p, parent_component_id="electricMotor") for p in pump["parts"]]]:
        call(client, "POST", "/asset-types", 422, json=pump | dict(parts=bad, code="NEW"))
    duplicate = pump["parts"] + pump["parts"][:1]
    call(client, "POST", "/asset-types", 400, json=pump | dict(parts=duplicate, code="NEW"))
    call(client, "PATCH", url + "/parts/" + str(parts["seal"]["id"]), 422, json={"parent_component_id": None})
    other = call(client, "POST", "/asset-types", 201, json=pump | dict(code="NEW")).json()
    call(client, "PATCH", url + "/parts/" + str(other["parts"][0]["id"]), 404, json={"label": "No"})
    payload = dict(function="Support", material="Steel", notes="Inspect", parent_component_id="pumpVolute")
    call(client, "PATCH", base, json=payload)
    row = call(client, "GET", f"/assets/{site.home.a}/components/baseFrame").json()
    assert all(row[key] == value for key, value in payload.items())
    assert row["id"] == parts["baseFrame"]["id"]
    site.login("plant_admin")
    call(client, "PATCH", base, 403, json=payload)


def test_operational_relationships(client, site):
    site.login("admin")
    h = site.home
    body = rule_data(site)
    call(client, "POST", "/rules", 201, json=body)
    url = f"/asset-types/{h.t}/metrics"
    metrics = call(client, "GET", url).json()
    call(client, "PUT", url, 409, json=[])
    call(client, "PUT", url, 409, json=[m | {"unit": "other"} for m in metrics])
    call(client, "PUT", url, 422, json=[metrics[0] | {"label": " "}])
    assert call(client, "GET", url).json() == metrics
    call(client, "PATCH", f"/assets/{h.a}", 409, json={"plant_id": site.away.p})
    call(client, "PUT", f"/rules/{h.r}", 409, json=body | {"asset_id": site.away.a})
    assert call(client, "GET", f"/work-orders/{h.w}").json()["plant_id"] == h.p


def test_registration_race(client, site):
    site.login("plant_admin")
    body = dict(name="Pump", tag=" register ", plant_id=site.home.p, asset_type_id=site.home.t)
    results = race(lambda _: client.post(API + "/assets", json=body))
    assert sorted(r.status_code for r in results) == [201, 409]
    assert next(r for r in results if r.status_code == 409).json()["code"] == "duplicate_tag"
    assert call(client, "GET", "/assets?q=REGISTER").json()["total"] == 1
    call(client, "POST", "/assets", 422, json=body | {"tag": "  "})


def test_decision_race_and_alert_link(client, site):
    site.login("approver")
    h = site.home
    path = f"/work-orders/{h.w}"
    results = race(lambda i: client.post(API + path + ("/approve" if i else "/reject"),
                   headers={"Expected-Status": "PENDING_APPROVAL"}, json={} if i else {"reason": "Duplicate"}))
    assert sorted(r.status_code for r in results) == [200, 409]
    assert next(r for r in results if r.status_code == 409).json()["code"] == "stale_order"
    for action, payload in [("hold", {"hold_reason": "Parts"}), ("qa-close", {})]:
        call(client, "POST", "/approver" + path + "/" + action, 409,
             headers={"Expected-Status": "SUBMITTED_QA"}, json=payload)
    work = call(client, "POST", f"/alerts/{h.h}/raise-work-order", 201).json()
    rows = call(client, "GET", "/alerts").json()["items"]
    assert rows[0]["work_order_id"] == work["work_order_id"]
    assert len(rows) == 1


def test_queue_scope_and_pagination(client, site):
    site.login("technician")
    h = site.home
    tech = h.users["technician"]
    for state, assignee in [("OPEN", tech.id), ("OPEN", None), ("IN_PROGRESS", tech.id),
                            ("SUBMITTED_QA", tech.id), ("CLOSED", tech.id), ("DISMISSED", None)]:
        site.db.add(WorkOrder(org_id=tech.org_id, asset_id=h.a, plant_id=h.p, title=state,
                              assigned_tech_id=assignee, tier="EMERGENCY_4H", status=state))
    site.db.commit()
    workspace = call(client, "GET", "/technician/workspace").json()
    for queue in ["assigned", "available"]:
        ids = workspace[queue + "_ids"]
        pages = [call(client, "GET", f"/work-orders?queue={queue}&page_size=1&page={i+1}").json()
                 for i in range(len(ids))]
        assert all(p["total"] == len(ids) for p in pages)
        assert sorted(p["items"][0]["id"] for p in pages) == sorted(ids)
    assert call(client, "GET", "/work-orders?queue=assigned&status=IN_PROGRESS").json()["total"] == 1
    site.login("approver")
    call(client, "GET", "/work-orders?queue=available", 403)
    assert call(client, "GET", "/work-orders?queue=history&page_size=1").json()["total"] == 2
    assert call(client, "GET", "/work-orders?queue=history&status=CLOSED").json()["total"] == 1
