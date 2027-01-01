import base64
import hashlib
import json
from pathlib import Path

from sqlalchemy import select

from app.models import AuditLog
from app.routers.asset_jobs import MAX_IMAGE_BYTES
from app.security import create_access_token
from test_s2_matrix import API, call, site as _site

site = _site

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII="
)
JPG = b"\xff\xd8\xff\xe0" + b"0" * 20
WEBP = b"RIFF" + b"\x00\x00\x00\x00" + b"WEBP" + b"0" * 20


def upload(client, expected=201, *, name="Pump reference", filename="reference.png", content=PNG,
           content_type="image/png", notes=None, plant_id=None):
    data = {"name": name}
    if notes is not None:
        data["notes"] = notes
    if plant_id is not None:
        data["plant_id"] = str(plant_id)
    return call(
        client,
        "POST",
        "/asset-jobs",
        expected,
        data=data,
        files={"file": (filename, content, content_type)},
    )


def test_valid_intake_persists_job_files_audit_and_scope(client, site):
    unauth = upload(client, expected=401)
    assert unauth.status_code == 401
    call(client, "GET", "/asset-jobs", 401)
    call(client, "GET", "/asset-jobs/" + "a" * 32, 401)

    site.login("plant_admin")
    response = upload(
        client,
        name="  Pump   reference  ",
        filename="../reference.png",
        notes="  Front view  ",
    )
    job = response.json()
    assert job["name"] == "Pump reference"
    assert job["notes"] == "Front view"
    assert job["original_filename"] == "reference.png"
    assert job["content_type"] == "image/png"
    assert job["size_bytes"] == len(PNG)
    assert job["sha256"] == hashlib.sha256(PNG).hexdigest()
    assert job["plant_id"] == site.home.p
    assert job["created_by"] == site.home.users["plant_admin"].id
    assert job["status"] == "ready"
    assert job["simulated"] is True
    assert job["cad_generated"] is False
    assert job["script_execution"] is False
    assert [stage["key"] for stage in job["lifecycle"]] == ["received", "validated", "packaged", "geometry"]
    assert [stage["status"] for stage in job["lifecycle"]] == ["complete", "complete", "complete", "skipped"]
    assert "no scripts" in job["lifecycle"][-1]["detail"].lower()

    package = job["task_package"]
    assert package["filename"] == f"asset-intake-task-{job['id'][:8]}.md"
    assert package["media_type"] == "text/markdown"
    assert "Pump reference" in package["content"]
    assert "Not engineering CAD" in package["content"]
    assert "No script execution" in package["content"]
    assert "Do not run scripts" in package["content"]
    assert "Front view" in package["content"]

    intake_files = list((site.root / "asset-intake").iterdir())
    assert [path.name for path in intake_files] == [f"{job['id']}.png"]
    assert intake_files[0].read_bytes() == PNG
    metadata_path = site.root / "asset-jobs" / f"{job['id']}.json"
    assert metadata_path.exists()
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    assert metadata["script_execution"] is False
    assert metadata["task_package"]["content"] == package["content"]

    site.db.expire_all()
    audits = site.db.scalars(
        select(AuditLog).where(AuditLog.org_id == site.home.p and AuditLog.entity == "asset_job")
    ).all()
    assert any((audit.details_json or {}).get("job_id") == job["id"] for audit in audits)

    assert call(client, "GET", f"/asset-jobs/{job['id']}").json()["id"] == job["id"]
    listed = call(client, "GET", "/asset-jobs").json()["items"]
    assert [item["id"] for item in listed] == [job["id"]]

    site.login("technician")
    assert call(client, "GET", f"/asset-jobs/{job['id']}").status_code == 200
    assert len(call(client, "GET", "/asset-jobs").json()["items"]) == 1
    forbidden = upload(client, expected=403)
    assert forbidden.json()["code"] == "forbidden"

    away_token = create_access_token(site.away.users["technician"].id, "technician")
    away_headers = {"Authorization": "Bearer " + away_token}
    denied = client.get(API + f"/asset-jobs/{job['id']}", headers=away_headers)
    assert denied.status_code == 403 and denied.json()["code"] == "forbidden_plant"
    assert client.get(API + "/asset-jobs", headers=away_headers).json()["items"] == []
    denied_query = client.get(API + f"/asset-jobs?plant_id={site.home.p}", headers=away_headers)
    assert denied_query.status_code == 403 and denied_query.json()["code"] == "forbidden_plant"

    foreign_token = create_access_token(site.foreign.users["technician"].id, "technician")
    foreign_headers = {"Authorization": "Bearer " + foreign_token}
    assert client.get(API + f"/asset-jobs/{job['id']}", headers=foreign_headers).status_code == 404
    assert client.get(API + "/asset-jobs", headers=foreign_headers).json()["items"] == []

    site.login("admin")
    org_job = upload(client, name="Org intake", filename="reference.webp", content=WEBP,
                     content_type="image/webp").json()
    assert org_job["plant_id"] is None
    all_jobs = call(client, "GET", "/asset-jobs").json()["items"]
    assert {item["id"] for item in all_jobs} == {job["id"], org_job["id"]}
    filtered = call(client, "GET", f"/asset-jobs?plant_id={site.home.p}").json()["items"]
    assert [item["id"] for item in filtered] == [job["id"]]
    assert call(client, "GET", f"/asset-jobs?plant_id={site.away.p}").json()["items"] == []
    assert call(client, "GET", f"/asset-jobs/{org_job['id']}").status_code == 200

    site.login("plant_admin")
    org_denied = client.get(API + f"/asset-jobs/{org_job['id']}")
    assert org_denied.status_code == 403 and org_denied.json()["code"] == "forbidden_plant"


def test_intake_validation_image_signatures_limits_and_plant_scope(client, site):
    site.login("plant_admin")
    missing = upload(client, expected=422, name=" ")
    assert missing.json()["code"] == "validation_error"
    assert "name" in missing.json()["fields"]
    long_notes = upload(client, expected=422, notes="x" * 1001)
    assert long_notes.json()["code"] == "validation_error"
    unsupported = upload(client, expected=422, filename="animation.gif", content=b"GIF89a")
    assert unsupported.json()["code"] == "unsupported_file_type"
    fake = upload(client, expected=422, filename="fake.png", content=b"not a png")
    assert fake.json()["code"] == "invalid_image"
    wrong_suffix = upload(client, expected=422, filename="photo.jpg", content=PNG)
    assert wrong_suffix.json()["code"] == "invalid_image"
    empty = upload(client, expected=422, filename="empty.png", content=b"")
    assert empty.json()["code"] == "empty_file"
    too_large = upload(client, expected=413, filename="large.png", content=PNG + b"0" * MAX_IMAGE_BYTES)
    assert too_large.json()["code"] == "file_too_large"

    jpeg_job = upload(client, filename="photo.JPEG", content=JPG, content_type="image/jpeg").json()
    assert jpeg_job["content_type"] == "image/jpeg"
    webp_job = upload(client, filename="reference.webp", content=WEBP, content_type="image/webp").json()
    assert webp_job["content_type"] == "image/webp"
    assert (site.root / "asset-intake" / f"{jpeg_job['id']}.jpg").read_bytes() == JPG
    assert (site.root / "asset-intake" / f"{webp_job['id']}.webp").read_bytes() == WEBP

    call(client, "GET", "/asset-jobs/not-a-valid-id", 404)
    call(client, "GET", "/asset-jobs/" + "f" * 32, 404)

    cross_plant = client.post(
        API + "/asset-jobs",
        data={"name": "Away plant upload", "plant_id": str(site.away.p)},
        files={"file": ("reference.png", PNG, "image/png")},
    )
    assert cross_plant.status_code == 403
    assert cross_plant.json()["code"] == "forbidden_plant"

    site.login("admin")
    foreign_plant = upload(client, expected=404, plant_id=site.foreign.p)
    assert foreign_plant.json()["code"] == "not_found"


def test_script_payloads_are_rejected_or_stored_inert_without_execution(client, site):
    site.login("plant_admin")
    marker = site.root.parent / "script-ran.txt"
    script = f"open(r'{marker}', 'w').write('executed')".encode()
    rejected = upload(client, expected=422, filename="intake.py", content=script,
                      content_type="text/x-python")
    assert rejected.json()["code"] == "unsupported_file_type"
    assert not marker.exists()

    inert_payload = PNG + b"\nprint('never execute')\n"
    job = upload(client, filename="reference.png", content=inert_payload).json()
    stored = site.root / "asset-intake" / f"{job['id']}.png"
    assert stored.read_bytes() == inert_payload
    assert job["script_execution"] is False
    assert job["cad_generated"] is False
    assert not marker.exists()
    assert not any(path.suffix in {".py", ".sh", ".bat", ".ps1"} for path in site.root.rglob("*"))
    assert Path(site.root / "asset-jobs" / f"{job['id']}.json").is_file()
