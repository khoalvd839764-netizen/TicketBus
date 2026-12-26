"""Kiểm phiên bản bắt buộc (Force Update) cho 4 app Android, đọc từ downloads/apps.json."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request

from app.core.errors import ProblemException
from app.core.security import public_endpoint

router = APIRouter(tags=["app-version"])

# Container gắn thư mục downloads vào /app/downloads; chạy ngoài Docker thì đọc downloads/ ở thư mục hiện tại
APPS_JSON_PATHS = (Path("/app/downloads/apps.json"), Path("downloads/apps.json"))

_DEFAULT_NOTES = "Bản cập nhật bảo mật, tính giá và xác thực CCCD mới. Vui lòng cập nhật để tiếp tục sử dụng."


def _env(*names: str) -> str | None:
    """Biến đầu tiên có giá trị; chuỗi rỗng coi như không đặt."""
    return next((v for n in names if (v := os.environ.get(n, "").strip())), None)


def _published(app_name: str) -> tuple[str, str] | None:
    """(phiên bản, tên tệp) của APK tải được thật; không có thì None."""
    for path in APPS_JSON_PATHS:
        try:
            for item in json.loads(path.read_text(encoding="utf-8")):
                if item.get("id") != app_name:
                    continue
                version, file = str(item.get("version") or ""), str(item.get("file") or "")
                if version and file and Path(file).name == file and (path.parent / file).is_file():
                    return version, file
        except (OSError, ValueError, TypeError, AttributeError):
            continue
    return None


def _requirement(app_name: str) -> tuple[str, str, bool, str]:
    """(bản mới nhất, bản tối thiểu, có bắt buộc không, tệp APK)."""
    published = _published(app_name)
    # Chưa có gì để tải thì không khóa người dùng
    if not published:
        return "0.0.0", "0.0.0", False, f"ticketbus-{app_name}.apk"
    latest, apk_file = published
    min_version = _env(f"APP_MIN_VERSION_{app_name.upper()}", "APP_MIN_VERSION") or latest
    force = (_env("APP_FORCE_UPDATE") or "true").lower() in {"1", "true", "yes"}
    return latest, min_version, force, apk_file


# POS và Quầy bản cũ chỉ bị chặn đăng nhập: vẫn làm mới phiên để kết ca, gửi nốt lượt đang chờ.
# App Hành khách, Nhân viên chặn cả làm mới phiên; dữ liệu trong máy còn nguyên sau khi cập nhật.
_GATED = re.compile(
    r"^/api/v1/(?:(passenger)/auth/(?:otp/(?:request|verify)|login|refresh)"
    r"|(staff)/auth/(?:login|refresh)|(pos|counter)/auth/login)/?$"
)

# Bản 0.1.0 không có màn bắt cập nhật và chỉ tự đăng xuất khi gặp 401. Chừa gửi xác nhận xuống xe để khách không mất tiền hoàn.
_KICKED = re.compile(r"^/api/v1/(passenger|staff)/(?!public/|exit-confirm|auth/(?!refresh))")


def _parts(version: str) -> tuple[int, ...]:
    nums = [int(n) for n in re.findall(r"\d{1,6}", version)[:3]]
    return tuple(nums + [0] * (3 - len(nums)))


def reject_old_app(request: Request) -> None:
    """Từ chối bản app đã ngưng hỗ trợ. Bản 0.1.0 không gửi X-App-Version nên coi như 0.0.0."""
    sent = request.headers.get("x-app-version", "")
    kicked = None if sent else _KICKED.match(request.url.path)
    match = kicked or _GATED.match(request.url.path)
    if not match:
        return
    app_name = next(g for g in match.groups() if g)
    _latest, min_version, force, apk_file = _requirement(app_name)
    if force and _parts(sent) < _parts(min_version):
        raise ProblemException(
            status=401 if kicked else 426,
            code="APP_UPDATE_REQUIRED",
            title="Cần cập nhật ứng dụng",
            detail=f"Phiên bản này đã ngừng hỗ trợ. Tải bản {min_version} trở lên tại "
            f"{request.headers.get('host', '')}/downloads/{apk_file} rồi cài đè lên.",
        )


@router.get("/api/v1/app-version")
@public_endpoint
def app_version(app_name: Literal["passenger", "pos", "counter", "staff"] = "passenger") -> dict[str, object]:
    latest, min_version, force, apk_file = _requirement(app_name)
    return {
        "app": app_name,
        "latest_version": latest,
        "min_supported_version": min_version,
        "force_update": force,
        "download_url": f"/downloads/{apk_file}",
        "release_notes": _env("APP_RELEASE_NOTES") or _DEFAULT_NOTES,
    }
