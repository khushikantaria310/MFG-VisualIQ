from app.config import get_settings
from test_s2_matrix import API, call, site as _site

site = _site

EXPECTED_IDS = {"erp_bom", "cmms", "azure_openai", "azure_ai_search", "local_storage"}


def test_unauthenticated_endpoints_are_rejected(client, site):
    assert client.get(API + "/integrations").status_code == 401
    assert client.post(API + "/integrations/erp_bom/test").status_code == 401
    assert client.get(API + "/settings/about").status_code == 401


def test_honest_default_integration_and_about_contracts(client, site):
    site.login("technician")
    response = call(client, "GET", "/integrations")
    payload = response.json()
    items = {item["id"]: item for item in payload["items"]}
    assert set(items) == EXPECTED_IDS
    assert payload["generated_at"]
    for integration_id in ("erp_bom", "cmms"):
        assert items[integration_id]["status"] == "mock_connected"
        assert items[integration_id]["mode"] == "mock"
        assert items[integration_id]["mock"] is True
        assert items[integration_id]["configured"] is False
        assert items[integration_id]["available"] is True
    assert items["azure_openai"]["status"] == "not_configured"
    assert items["azure_openai"]["mode"] == "local_demo_ai"
    assert items["azure_openai"]["configured"] is False
    assert items["azure_ai_search"]["status"] == "not_configured"
    assert items["azure_ai_search"]["configured"] is False
    assert items["local_storage"]["status"] == "configured"
    assert items["local_storage"]["mode"] == "local"
    assert items["local_storage"]["configured"] is True
    assert items["local_storage"]["available"] is True

    mock_check = call(client, "POST", "/integrations/erp_bom/test").json()
    assert mock_check["ok"] is True
    assert mock_check["simulated"] is True
    assert mock_check["check_mode"] == "mock"
    assert mock_check["status"] == "mock_connected"
    assert "No external system was contacted" in mock_check["message"]
    cmms_check = call(client, "POST", "/integrations/cmms/test").json()
    assert cmms_check["ok"] is True and cmms_check["check_mode"] == "mock"

    storage_check = call(client, "POST", "/integrations/local_storage/test").json()
    assert storage_check["ok"] is True
    assert storage_check["simulated"] is False
    assert storage_check["check_mode"] == "local"
    assert "probe succeeded" in storage_check["message"]
    assert list(site.root.glob(".visualiq-storage-check-*")) == []

    openai_check = call(client, "POST", "/integrations/azure_openai/test").json()
    assert openai_check["ok"] is False
    assert openai_check["simulated"] is False
    assert openai_check["check_mode"] == "configuration"
    assert openai_check["status"] == "not_configured"
    assert "Not configured" in openai_check["message"]
    search_check = call(client, "POST", "/integrations/azure_ai_search/test").json()
    assert search_check["ok"] is False and search_check["check_mode"] == "configuration"

    call(client, "POST", "/integrations/unknown/test", 404)

    about = call(client, "GET", "/settings/about").json()
    assert about["app_name"] == "MFG VisualIQ"
    assert about["version"] == "1.0.0"
    assert about["poc_mode"] is True
    assert about["environment"]
    assert about["provider_state"]["mode"] == "local_demo_ai"
    assert about["provider_state"]["label"] == "Local demo AI mode"
    assert about["provider_state"]["azure_openai_configured"] is False
    assert about["provider_state"]["azure_ai_search_configured"] is False
    assert about["data_location"]["database"] == (
        "sqlite" if site.db.get_bind().dialect.name == "sqlite" else "postgresql"
    )
    assert about["data_location"]["vector_mode"]
    assert "outside the public frontend" in about["data_location"]["storage"]
    assert about["data_location"]["uploads"]
    stack_names = {item["name"] for item in about["stack"]}
    assert {"FastAPI", "SQLAlchemy + Alembic", "React + Vite + TypeScript"} <= stack_names
    assert len(about["limitations"]) >= 4
    assert about["no_machine_control"]["supported"] is False
    assert "No machine control" in about["no_machine_control"]["message"]
    assert "cannot start, stop, or command machines" in about["no_machine_control"]["message"]

    for role in ("admin", "plant_admin", "approver"):
        site.login(role)
        call(client, "GET", "/integrations")
        call(client, "POST", "/integrations/erp_bom/test")
        call(client, "GET", "/settings/about")


def test_configured_azure_env_is_reported_without_secret_or_live_claim(client, site, monkeypatch):
    monkeypatch.setenv("AZURE_OPENAI_ENDPOINT", "https://example.openai.azure.com/")
    monkeypatch.setenv("AZURE_OPENAI_API_KEY", "secret-openai-key")
    monkeypatch.setenv("AZURE_OPENAI_API_VERSION", "2025-01-01-preview")
    monkeypatch.setenv("AZURE_OPENAI_DEPLOYMENT", "visualiq-demo")
    monkeypatch.setenv("AZURE_AI_SEARCH_ENDPOINT", "https://example.search.windows.net")
    monkeypatch.setenv("AZURE_AI_SEARCH_API_KEY", "secret-search-key")
    get_settings.cache_clear()
    try:
        site.login("admin")
        response = call(client, "GET", "/integrations")
        raw = response.text
        assert "secret-openai-key" not in raw
        assert "secret-search-key" not in raw
        assert "https://example.openai.azure.com" not in raw
        items = {item["id"]: item for item in response.json()["items"]}
        assert items["azure_openai"]["status"] == "configured"
        assert items["azure_openai"]["mode"] == "azure"
        assert items["azure_openai"]["configured"] is True
        assert items["azure_openai"]["available"] is True
        assert items["azure_ai_search"]["status"] == "configured"
        assert items["azure_ai_search"]["mode"] == "azure"
        assert "not verified automatically" in items["azure_openai"]["detail"]

        openai_check = call(client, "POST", "/integrations/azure_openai/test").json()
        assert openai_check["ok"] is True
        assert openai_check["simulated"] is False
        assert openai_check["check_mode"] == "configuration"
        assert "No live Azure request was made" in openai_check["message"]
        search_check = call(client, "POST", "/integrations/azure_ai_search/test").json()
        assert search_check["ok"] is True and search_check["check_mode"] == "configuration"

        about = call(client, "GET", "/settings/about").json()
        assert about["provider_state"]["mode"] == "azure_configured"
        assert about["provider_state"]["label"] == "Azure OpenAI configured"
        assert about["provider_state"]["azure_openai_configured"] is True
        assert about["provider_state"]["azure_ai_search_configured"] is True
        assert "secret-openai-key" not in str(about)
        assert "secret-search-key" not in str(about)
    finally:
        get_settings.cache_clear()
