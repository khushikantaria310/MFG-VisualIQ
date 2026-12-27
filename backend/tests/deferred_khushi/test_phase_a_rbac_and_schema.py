from app.ai_status import check_ollama_startup, get_ai_status_summary
from app.config import get_settings


def test_ollama_startup_check_falls_back_to_mock(monkeypatch):
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:59999")
    get_settings.cache_clear()
    status = check_ollama_startup()
    assert status.ollama_reachable is False
    assert status.fallback_mode == "mock"
    summary = get_ai_status_summary()
    assert summary["ollama_reachable"] is False
    assert summary["fallback_mode"] == "mock"
    get_settings.cache_clear()
