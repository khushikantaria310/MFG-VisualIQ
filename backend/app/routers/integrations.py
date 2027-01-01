"""Honest POC integration status and safe configuration/mock/local checks."""

from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.config import get_settings
from app.errors import ApiException
from app.models import User
from app.security import require_any_role

router = APIRouter(prefix="/integrations", tags=["integrations"])


class IntegrationOut(BaseModel):
    id: str
    name: str
    category: str
    status: str
    mode: str
    mock: bool
    configured: bool
    available: bool
    summary: str
    detail: str
    check_label: str


class IntegrationsOut(BaseModel):
    items: list[IntegrationOut]
    generated_at: datetime


class IntegrationCheckOut(BaseModel):
    id: str
    name: str
    status: str
    ok: bool
    simulated: bool
    check_mode: str
    message: str
    checked_at: datetime


def _configured(values: list[str | None]) -> bool:
    return all(isinstance(value, str) and value.strip() for value in values)


def azure_openai_configured() -> bool:
    settings = get_settings()
    return _configured(
        [
            settings.AZURE_OPENAI_ENDPOINT,
            settings.AZURE_OPENAI_API_KEY,
            settings.AZURE_OPENAI_API_VERSION,
            settings.AZURE_OPENAI_DEPLOYMENT,
        ]
    )


def azure_search_configured() -> bool:
    settings = get_settings()
    return _configured(
        [settings.AZURE_AI_SEARCH_ENDPOINT, settings.AZURE_AI_SEARCH_API_KEY]
    )


def integration_items() -> list[IntegrationOut]:
    openai = azure_openai_configured()
    search = azure_search_configured()
    return [
        IntegrationOut(
            id="erp_bom",
            name="ERP / BOM",
            category="erp",
            status="mock_connected",
            mode="mock",
            mock=True,
            configured=False,
            available=True,
            summary="Local mock adapter for ERP and BOM context.",
            detail="Mock connected — no external ERP/BOM system is contacted and no writes are sent.",
            check_label="Test mock adapter",
        ),
        IntegrationOut(
            id="cmms",
            name="CMMS",
            category="cmms",
            status="mock_connected",
            mode="mock",
            mock=True,
            configured=False,
            available=True,
            summary="Local mock adapter for maintenance-system context.",
            detail="Mock connected — no external CMMS is contacted and no maintenance writes are sent.",
            check_label="Test mock adapter",
        ),
        IntegrationOut(
            id="azure_openai",
            name="Azure OpenAI",
            category="ai",
            status="configured" if openai else "not_configured",
            mode="azure" if openai else "local_demo_ai",
            mock=False,
            configured=openai,
            available=openai,
            summary="Optional provider for future Copilot responses.",
            detail=(
                "Azure OpenAI configuration variables are present. Live connectivity is not verified automatically."
                if openai
                else "Not configured. Local demo AI mode is active; set AZURE_OPENAI_ENDPOINT, "
                "AZURE_OPENAI_API_KEY, AZURE_OPENAI_API_VERSION, and AZURE_OPENAI_DEPLOYMENT to configure."
            ),
            check_label="Check configuration",
        ),
        IntegrationOut(
            id="azure_ai_search",
            name="Azure AI Search",
            category="search",
            status="configured" if search else "not_configured",
            mode="azure" if search else "local_search",
            mock=False,
            configured=search,
            available=search,
            summary="Optional hosted search backend for future retrieval.",
            detail=(
                "Azure AI Search configuration variables are present. Live connectivity is not verified automatically."
                if search
                else "Not configured. Local scoped retrieval remains active; set AZURE_AI_SEARCH_ENDPOINT and "
                "AZURE_AI_SEARCH_API_KEY to configure."
            ),
            check_label="Check configuration",
        ),
        IntegrationOut(
            id="local_storage",
            name="Local storage",
            category="storage",
            status="configured",
            mode="local",
            mock=False,
            configured=True,
            available=True,
            summary="Server-side local storage for uploads and intake files.",
            detail="Local storage is outside the public frontend directory and uses generated storage names.",
            check_label="Test local storage",
        ),
    ]


@router.get("", response_model=IntegrationsOut)
def list_integrations(_user: User = Depends(require_any_role)) -> IntegrationsOut:
    return IntegrationsOut(items=integration_items(), generated_at=datetime.now(timezone.utc))


@router.post("/{integration_id}/test", response_model=IntegrationCheckOut)
def test_integration(
    integration_id: str,
    _user: User = Depends(require_any_role),
) -> IntegrationCheckOut:
    items = {item.id: item for item in integration_items()}
    item = items.get(integration_id)
    if item is None:
        raise ApiException(status_code=404, code="not_found", message="Integration not found.")

    checked_at = datetime.now(timezone.utc)
    if item.mock:
        return IntegrationCheckOut(
            id=item.id,
            name=item.name,
            status=item.status,
            ok=True,
            simulated=True,
            check_mode="mock",
            message=f"Mock check passed for {item.name}. No external system was contacted.",
            checked_at=checked_at,
        )

    if item.id == "local_storage":
        root = get_settings().storage_path
        probe = root / f".visualiq-storage-check-{uuid.uuid4().hex}.tmp"
        ok = False
        try:
            probe.write_text("visualiq-local-storage-check", encoding="utf-8")
            ok = probe.read_text(encoding="utf-8") == "visualiq-local-storage-check"
        except OSError:
            ok = False
        finally:
            probe.unlink(missing_ok=True)
        return IntegrationCheckOut(
            id=item.id,
            name=item.name,
            status="configured" if ok else "not_configured",
            ok=ok,
            simulated=False,
            check_mode="local",
            message=(
                "Local storage write/read probe succeeded; probe file removed."
                if ok
                else "Local storage probe failed. Check STORAGE_DIR permissions."
            ),
            checked_at=checked_at,
        )

    required = (
        "AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, AZURE_OPENAI_API_VERSION, and AZURE_OPENAI_DEPLOYMENT"
        if item.id == "azure_openai"
        else "AZURE_AI_SEARCH_ENDPOINT and AZURE_AI_SEARCH_API_KEY"
    )
    return IntegrationCheckOut(
        id=item.id,
        name=item.name,
        status=item.status,
        ok=item.configured,
        simulated=False,
        check_mode="configuration",
        message=(
            f"Configuration variables for {item.name} are present. No live Azure request was made in local POC mode."
            if item.configured
            else f"Not configured. Set {required} before checking {item.name}."
        ),
        checked_at=checked_at,
    )
