"""Settings/About details that do not expose secrets or imply live control."""

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db, get_vector_mode
from app.models import User
from app.routers.integrations import azure_openai_configured, azure_search_configured
from app.security import require_any_role

router = APIRouter(prefix="/settings", tags=["settings"])


class ProviderStateOut(BaseModel):
    mode: str
    label: str
    detail: str
    azure_openai_configured: bool
    azure_ai_search_configured: bool


class DataLocationOut(BaseModel):
    database: str
    vector_mode: str
    storage: str
    uploads: str


class StackItemOut(BaseModel):
    name: str
    role: str


class NoMachineControlOut(BaseModel):
    supported: bool
    message: str


class AboutOut(BaseModel):
    app_name: str
    version: str
    poc_mode: bool
    environment: str
    provider_state: ProviderStateOut
    data_location: DataLocationOut
    stack: list[StackItemOut]
    limitations: list[str]
    no_machine_control: NoMachineControlOut


@router.get("/about", response_model=AboutOut)
def settings_about(
    request: Request,
    db: Session = Depends(get_db),
    _user: User = Depends(require_any_role),
) -> AboutOut:
    settings = get_settings()
    openai = azure_openai_configured()
    search = azure_search_configured()
    provider_label = "Local demo AI mode" if not openai else "Azure OpenAI configured"
    provider_detail = (
        "Azure OpenAI configuration variables are present, but live connectivity is not verified in this POC."
        if openai
        else "Azure OpenAI is not configured; deterministic local demo AI mode is used when available."
    )
    return AboutOut(
        app_name="MFG VisualIQ",
        version=request.app.version,
        poc_mode=True,
        environment="Local proof-of-concept" if not settings.DEV_MODE else "Local development proof-of-concept",
        provider_state=ProviderStateOut(
            mode="azure_configured" if openai else "local_demo_ai",
            label=provider_label,
            detail=provider_detail,
            azure_openai_configured=openai,
            azure_ai_search_configured=search,
        ),
        data_location=DataLocationOut(
            database=db.get_bind().dialect.name,
            vector_mode=get_vector_mode(),
            storage="Local backend storage directory (outside the public frontend bundle).",
            uploads="Server-generated filenames; uploaded files are not served publicly.",
        ),
        stack=[
            StackItemOut(name="FastAPI", role="Backend API and OpenAPI documentation"),
            StackItemOut(name="SQLAlchemy + Alembic", role="Persistence and schema migrations"),
            StackItemOut(name="React + Vite + TypeScript", role="VisualIQ workspace frontend"),
            StackItemOut(name="Three.js / React Three Fiber", role="Illustrative 3D asset viewer"),
            StackItemOut(
                name="Azure OpenAI" if openai else "Local demo AI mode",
                role="Optional AI provider state; see integrations for checks",
            ),
        ],
        limitations=[
            "Proof of concept only; not hardened or certified for production operations.",
            "Demo telemetry and simulated workflow timing are not live plant telemetry.",
            "Asset Studio intake is simulated and does not generate engineering CAD.",
            "ERP/BOM and CMMS integrations are mock adapters; no real external writes occur.",
            "Optional Azure configuration is reported without claiming live connectivity.",
        ],
        no_machine_control=NoMachineControlOut(
            supported=False,
            message="No machine control: this POC does not connect to live plant controls, PLCs, or equipment "
            "and cannot start, stop, or command machines.",
        ),
    )
