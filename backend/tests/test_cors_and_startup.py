from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import parse_allowed_origins
from app.main import app as main_app
from app.main import lifespan


def test_parse_allowed_origins_production_requires_explicit_list():
    with pytest.raises(RuntimeError, match="ALLOWED_ORIGINS must be set"):
        parse_allowed_origins(None, app_env="production")
    with pytest.raises(RuntimeError, match="ALLOWED_ORIGINS must be set"):
        parse_allowed_origins(" ,  , ", app_env="production")


def test_parse_allowed_origins_production_rejects_wildcard_and_dedupes():
    with pytest.raises(RuntimeError, match=r"cannot include '\*' in production"):
        parse_allowed_origins("https://app.example.com,*", app_env="production")

    assert parse_allowed_origins(
        " https://app.example.com, https://app.example.com ,https://admin.example.com ",
        app_env="production",
    ) == ["https://app.example.com", "https://admin.example.com"]


def test_parse_allowed_origins_development_defaults_and_explicit_values():
    defaults = parse_allowed_origins(None, app_env="development")
    assert "http://localhost:8081" in defaults
    assert "http://127.0.0.1:3000" in defaults

    assert parse_allowed_origins("http://localhost:19006, http://localhost:19006", app_env="development") == [
        "http://localhost:19006"
    ]


def test_cors_uses_explicit_configured_origins(monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://quoteflow.pages.dev")
    monkeypatch.setenv("APP_ENV", "development")

    # Re-import to evaluate module-level middleware config with env.
    import importlib
    import app.core.config as config_mod
    import app.main as main_mod

    importlib.reload(config_mod)
    reloaded = importlib.reload(main_mod)
    monkeypatch.setattr(reloaded, "connect_mongodb", lambda: None)
    monkeypatch.setattr(reloaded, "close_mongodb", lambda: None)
    monkeypatch.setattr(reloaded, "initialize_firebase", lambda: None)

    with TestClient(reloaded.app) as client:
        res = client.get("/api/health", headers={"Origin": "https://quoteflow.pages.dev"})
        assert res.headers.get("access-control-allow-origin") == "https://quoteflow.pages.dev"

        blocked = client.get("/api/health", headers={"Origin": "https://evil.example.com"})
        assert blocked.headers.get("access-control-allow-origin") is None

    # Restore module defaults for other tests.
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    monkeypatch.setenv("APP_ENV", "development")
    importlib.reload(config_mod)
    importlib.reload(main_mod)


def test_lifespan_development_soft_fails_startup(monkeypatch):
    calls = {"close": 0}

    def boom_connect():
        raise RuntimeError("db down")

    def boom_firebase():
        raise RuntimeError("firebase down")

    monkeypatch.setattr("app.main.connect_mongodb", boom_connect)
    monkeypatch.setattr("app.main.initialize_firebase", boom_firebase)
    monkeypatch.setattr("app.main.close_mongodb", lambda: calls.__setitem__("close", calls["close"] + 1))
    monkeypatch.setattr("app.main.APP_ENV", "development")

    with TestClient(main_app) as client:
        res = client.get("/api/health")
        assert res.status_code == 503
        assert res.json()["services"] == {"mongodb": False, "firebase": False}
    assert calls["close"] == 0


def test_lifespan_production_fails_when_mongodb_init_fails(monkeypatch):
    calls = {"close": 0}

    def boom_connect():
        raise RuntimeError("db down")

    monkeypatch.setattr("app.main.connect_mongodb", boom_connect)
    monkeypatch.setattr("app.main.initialize_firebase", lambda: None)
    monkeypatch.setattr("app.main.close_mongodb", lambda: calls.__setitem__("close", calls["close"] + 1))
    monkeypatch.setattr("app.main.APP_ENV", "production")

    app = FastAPI(lifespan=lifespan)
    with pytest.raises(RuntimeError, match="db down"):
        with TestClient(app):
            pass
    assert calls["close"] == 0


def test_lifespan_production_fails_when_firebase_init_fails_and_cleans_up_mongo(monkeypatch):
    calls = {"close": 0}

    monkeypatch.setattr("app.main.connect_mongodb", lambda: None)
    monkeypatch.setattr("app.main.initialize_firebase", lambda: (_ for _ in ()).throw(RuntimeError("firebase down")))
    monkeypatch.setattr("app.main.close_mongodb", lambda: calls.__setitem__("close", calls["close"] + 1))
    monkeypatch.setattr("app.main.APP_ENV", "production")

    app = FastAPI(lifespan=lifespan)
    with pytest.raises(RuntimeError, match="firebase down"):
        with TestClient(app):
            pass
    assert calls["close"] == 1
