import pytest
from app.errors import ApiException
from app.models import User
from app.security import resolve_scoped_plant_id


@pytest.mark.parametrize("role", ["technician", "approver", "plant_admin"])
def test_scoped_plant(role):
    user = User(role=role, plant_id=5)
    assert resolve_scoped_plant_id(None, user) == 5
    assert resolve_scoped_plant_id(5, user) == 5
    with pytest.raises(ApiException) as exc:
        resolve_scoped_plant_id(6, user)
    assert (exc.value.status_code, exc.value.code) == (403, "forbidden_plant")
    user.plant_id = None
    with pytest.raises(ApiException) as exc:
        resolve_scoped_plant_id(None, user)
    assert (exc.value.status_code, exc.value.code) == (403, "forbidden_plant")


def test_effective_user_assignment(client):
    import secrets

    first = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "Org Admin", "email": "main@example.com", "password": secrets.token_urlsafe(20)},
    )
    assert first.status_code == 201 and first.json()["user"]["plant_id"] is None
    main = client.get("/api/v1/plants").json()["items"][0]["id"]
    body = {"full_name": "Plant Admin", "email": "manager@example.com", "role": "plant_admin"}
    for bad in ({}, {"plant_id": None}, {"plant_id": -1}):
        result = client.post("/api/v1/users", json=body | bad)
        assert result.status_code == 422 and result.json()["code"] == "validation_error"
    created = client.post("/api/v1/users", json=body | {"plant_id": main})
    assert created.status_code == 201
    path = f"/api/v1/users/{created.json()['user']['id']}"
    for bad in ({"plant_id": None}, {"role": "technician", "plant_id": None}, {"plant_id": -1}):
        result = client.patch(path, json=bad)
        assert result.status_code == 422 and result.json()["code"] == "validation_error"
    assert client.patch(path, json={"role": "approver"}).json()["plant_id"] == main
    assert client.patch(path, json={"role": "admin", "plant_id": None}).status_code == 200
    assert client.patch(path, json={"role": "plant_admin"}).status_code == 422
    assert client.patch(path, json={"role": "plant_admin", "plant_id": main}).status_code == 200
    client.post("/api/v1/auth/logout")
    assert (
        client.post(
            "/api/v1/auth/login", json={"email": body["email"], "password": created.json()["temporary_password"]}
        ).status_code
        == 200
    )
    assert client.post("/api/v1/auth/refresh").json()["role"] == "plant_admin"
    assert client.get("/api/v1/auth/me").json()["plant_id"] == main
    assert client.get("/api/v1/assets").status_code == 403  # temporary password
