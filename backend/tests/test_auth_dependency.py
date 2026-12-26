import pytest
from fastapi import HTTPException

from app.core import auth as auth_module


class FakeUserRecord:
    def __init__(self, disabled=False):
        self.disabled = disabled


def test_missing_bearer_token_rejected(monkeypatch):
    with pytest.raises(HTTPException) as exc:
        auth_module.get_verified_user(authorization=None)
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "UNAUTHENTICATED"


def test_invalid_token_rejected(monkeypatch):
    def raise_invalid(*args, **kwargs):
        raise auth_module.firebase_auth.InvalidIdTokenError("bad")

    monkeypatch.setattr(auth_module.firebase_auth, "verify_id_token", raise_invalid)

    with pytest.raises(HTTPException) as exc:
        auth_module.get_verified_user(authorization="Bearer bad-token")
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "INVALID_TOKEN"


def test_expired_token_rejected(monkeypatch):
    def raise_expired(*args, **kwargs):
        raise auth_module.firebase_auth.ExpiredIdTokenError("expired", cause=None)

    monkeypatch.setattr(auth_module.firebase_auth, "verify_id_token", raise_expired)

    with pytest.raises(HTTPException) as exc:
        auth_module.get_verified_user(authorization="Bearer expired")
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "TOKEN_EXPIRED"


def test_revoked_token_rejected(monkeypatch):
    def raise_revoked(*args, **kwargs):
        raise auth_module.firebase_auth.RevokedIdTokenError("revoked")

    monkeypatch.setattr(auth_module.firebase_auth, "verify_id_token", raise_revoked)

    with pytest.raises(HTTPException) as exc:
        auth_module.get_verified_user(authorization="Bearer revoked")
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "TOKEN_REVOKED"


def test_unverified_email_rejected(monkeypatch):
    monkeypatch.setattr(
        auth_module.firebase_auth,
        "verify_id_token",
        lambda *a, **k: {"uid": "u1", "email_verified": False},
    )

    with pytest.raises(HTTPException) as exc:
        auth_module.get_verified_user(authorization="Bearer token")
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "EMAIL_NOT_VERIFIED"


def test_disabled_user_rejected(monkeypatch):
    monkeypatch.setattr(
        auth_module.firebase_auth,
        "verify_id_token",
        lambda *a, **k: {"uid": "u1", "email_verified": True, "email": "a@b.com"},
    )
    monkeypatch.setattr(
        auth_module.firebase_auth,
        "get_user",
        lambda uid: FakeUserRecord(disabled=True),
    )

    with pytest.raises(HTTPException) as exc:
        auth_module.get_verified_user(authorization="Bearer token")
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "USER_DISABLED"


def test_verified_token_returns_uid_from_token(monkeypatch):
    captured = {}

    def verify(token, check_revoked=False):
        captured["token"] = token
        captured["check_revoked"] = check_revoked
        return {"uid": "uid-from-token", "email_verified": True, "email": "a@b.com"}

    monkeypatch.setattr(auth_module.firebase_auth, "verify_id_token", verify)
    monkeypatch.setattr(
        auth_module.firebase_auth, "get_user", lambda uid: FakeUserRecord(disabled=False)
    )

    user = auth_module.get_verified_user(authorization="Bearer good-token")
    assert user == {"uid": "uid-from-token", "email": "a@b.com"}
    assert captured["token"] == "good-token"
    assert captured["check_revoked"] is True


def test_deletion_auth_allows_disabled_user_for_idempotent_retry(monkeypatch):
    monkeypatch.setattr(
        auth_module.firebase_auth,
        "verify_id_token",
        lambda *a, **k: {"uid": "u1", "email_verified": True, "email": "a@b.com"},
    )
    monkeypatch.setattr(
        auth_module.firebase_auth,
        "get_user",
        lambda uid: FakeUserRecord(disabled=True),
    )

    user = auth_module.get_verified_user_for_account_deletion(
        authorization="Bearer token"
    )
    assert user == {"uid": "u1", "email": "a@b.com"}


def test_deletion_auth_rejects_revoked_token(monkeypatch):
    def raise_revoked(*args, **kwargs):
        raise auth_module.firebase_auth.RevokedIdTokenError("revoked")

    monkeypatch.setattr(auth_module.firebase_auth, "verify_id_token", raise_revoked)

    with pytest.raises(HTTPException) as exc:
        auth_module.get_verified_user_for_account_deletion(authorization="Bearer revoked")
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "TOKEN_REVOKED"
