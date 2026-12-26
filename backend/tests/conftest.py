"""Cấu hình chung cho test."""
from __future__ import annotations

import pytest

from app.core import app_version


@pytest.fixture(autouse=True)
def _no_local_apk(monkeypatch):
    """Máy dev có thể có APK trong downloads/: test đăng nhập không được phụ thuộc vào đó."""
    monkeypatch.setattr(app_version, "APPS_JSON_PATHS", ())
