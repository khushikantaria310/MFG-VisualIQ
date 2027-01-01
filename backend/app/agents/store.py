"""Local server-side persistence for K7 Copilot runs with org/plant scope checks."""

import json
import os
from pathlib import Path
import re

from typing import Any

from sqlalchemy.orm import Session

from app.agents.schemas import CopilotRunOut
from app.config import get_settings
from app.errors import ApiException
from app.models import User

RUN_ID_RE = re.compile(r"^[0-9a-f]{32}$")


def _runs_dir() -> Path:
    directory = get_settings().storage_path / "copilot-runs"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _run_path(run_id: str) -> Path:
    return _runs_dir() / f"{run_id}.json"


def save_run(
    run: CopilotRunOut,
    *,
    org_id: int,
    plant_id: int | None,
    user_id: int,
) -> None:
    payload = {
        "org_id": org_id,
        "plant_id": plant_id,
        "user_id": user_id,
        "run": run.model_dump(mode="json"),
    }
    path = _run_path(run.run_id)
    temp_path = path.with_suffix(".tmp")
    temp_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf8")
    os.replace(temp_path, path)


def _load_payload(run_id: str) -> dict[str, Any]:
    if not RUN_ID_RE.fullmatch(run_id):
        raise ApiException(404, "not_found", "Copilot run not found.")
    path = _run_path(run_id)
    if not path.is_file():
        raise ApiException(404, "not_found", "Copilot run not found.")
    try:
        payload = json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError):
        raise ApiException(404, "not_found", "Copilot run not found.")
    if not isinstance(payload, dict) or not isinstance(payload.get("run"), dict):
        raise ApiException(404, "not_found", "Copilot run not found.")
    return payload


def load_run(_db: Session, current_user: User, run_id: str) -> CopilotRunOut:
    payload = _load_payload(run_id)
    if payload.get("org_id") != current_user.org_id:
        raise ApiException(404, "not_found", "Copilot run not found.")
    if current_user.role != "admin":
        run_plant = payload.get("plant_id")
        if current_user.plant_id is None or run_plant != current_user.plant_id:
            raise ApiException(403, "forbidden_plant", "You do not have permission to access another plant.")
    try:
        return CopilotRunOut.model_validate(payload["run"])
    except ValueError:
        raise ApiException(404, "not_found", "Copilot run not found.")
