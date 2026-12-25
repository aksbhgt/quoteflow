from __future__ import annotations

import importlib


def test_initialize_firebase_uses_absolute_service_account_path(monkeypatch):
    import app.core.config as config_mod
    import app.core.firebase as firebase_mod

    monkeypatch.setattr(config_mod, "FIREBASE_PROJECT_ID", "proj-123")
    monkeypatch.setattr(config_mod, "FIREBASE_SERVICE_ACCOUNT_PATH", "/etc/secrets/firebase-service-account.json")
    # Ensure module under test sees updated config values.
    firebase_mod = importlib.reload(firebase_mod)
    firebase_mod.firebase_app = None

    captured = {}

    class FakeCred:
        pass

    def fake_certificate(path):
        captured["path"] = path
        return FakeCred()

    def fake_initialize_app(cred, options):
        captured["cred"] = cred
        captured["options"] = options
        return {"app": True}

    monkeypatch.setattr(firebase_mod.credentials, "Certificate", fake_certificate)
    monkeypatch.setattr(firebase_mod.firebase_admin, "initialize_app", fake_initialize_app)
    monkeypatch.setattr(firebase_mod.firebase_admin, "get_app", lambda: (_ for _ in ()).throw(ValueError("no app")))

    app = firebase_mod.initialize_firebase()

    assert app == {"app": True}
    assert captured["path"] == "/etc/secrets/firebase-service-account.json"
    assert captured["options"] == {"projectId": "proj-123"}


def test_initialize_firebase_reuses_existing_app(monkeypatch):
    import app.core.config as config_mod
    import app.core.firebase as firebase_mod

    monkeypatch.setattr(config_mod, "FIREBASE_PROJECT_ID", "proj-123")
    monkeypatch.setattr(config_mod, "FIREBASE_SERVICE_ACCOUNT_PATH", "/etc/secrets/firebase-service-account.json")
    firebase_mod = importlib.reload(firebase_mod)

    sentinel = object()
    firebase_mod.firebase_app = sentinel
    assert firebase_mod.initialize_firebase() is sentinel
