from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.agents.schemas import CopilotRunOut
from app.agents.store import load_run
from app.copilot.schemas import CopilotChatIn, CopilotChatOut
from app.copilot.service import chat
from app.database import get_db
from app.knowledge.context import resolve_knowledge_context
from app.models import User
from app.routers.assets import auth_schemes, read_errors
from app.security import require_any_role, resolve_scoped_plant_id

router = APIRouter(prefix="/copilot", tags=["copilot"])


@router.post("/chat", response_model=CopilotChatOut, dependencies=auth_schemes, responses=read_errors)
def chat_with_copilot(
    body: CopilotChatIn,
    plant_id: int | None = Depends(resolve_scoped_plant_id),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
) -> CopilotChatOut:
    context = resolve_knowledge_context(
        db,
        current_user,
        plant_id=plant_id,
        asset_id=body.asset_id,
        type_part_id=body.type_part_id,
        component_id=body.component_id,
    )
    return chat(
        db,
        current_user=current_user,
        context=context,
        message=body.message,
        top_k=body.top_k,
    )


@router.get("/runs/{run_id}", response_model=CopilotRunOut, dependencies=auth_schemes, responses=read_errors)
def get_copilot_run(
    run_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_role),
) -> CopilotRunOut:
    return load_run(db, current_user, run_id)
