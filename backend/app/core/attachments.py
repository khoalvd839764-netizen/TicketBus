"""Ảnh đính kèm dùng chung cho yêu cầu hỗ trợ, khiếu nại và đơn xin nghỉ."""

from __future__ import annotations

import base64
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.storage import FileStorage, on_transaction_end

ENTITY_SUPPORT_TICKET = "SUPPORT_TICKET"
ENTITY_TICKET_MESSAGE = "SUPPORT_TICKET_MESSAGE"
ENTITY_COMPLAINT = "COMPLAINT"
ENTITY_STAFF_ABSENCE = "STAFF_ABSENCE"

MAX_ATTACHMENTS_PER_ENTITY = 5
# Gateway nhận tối đa 10 MB một yêu cầu; base64 làm ảnh nặng thêm khoảng 1/3
MAX_TOTAL_BYTES = 7 * 1024 * 1024

_CATEGORY_MAP = {
    ENTITY_SUPPORT_TICKET: "support_tickets",
    ENTITY_TICKET_MESSAGE: "support_ticket_messages",
    ENTITY_COMPLAINT: "complaints",
    ENTITY_STAFF_ABSENCE: "staff_absences",
}


def _attachment_error(code: str, title: str, detail: str) -> ProblemException:
    return ProblemException(status=422, code=code, title=title, detail=detail)


def _max_bytes() -> int:
    return int(get_settings().concession_document_max_bytes)


def _detect_image_type(data: bytes) -> tuple[str, str]:
    """Xác định loại ảnh bằng magic bytes, không tin phần mở rộng hay header từ client."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", ".png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    raise _attachment_error(
        "ATTACHMENT_INVALID_TYPE",
        "Định dạng ảnh không hợp lệ",
        "Chỉ nhận ảnh JPEG, PNG hoặc WebP.",
    )


def decode_attachment_image(raw_base64: str) -> tuple[bytes, str, str]:
    """Giải mã base64 và kiểm dung lượng, magic bytes. Trả (bytes, content_type, ext)."""
    raw = (raw_base64 or "").strip()
    if not raw:
        raise _attachment_error(
            "ATTACHMENT_INVALID_DATA",
            "Ảnh không hợp lệ",
            "Dữ liệu ảnh đính kèm trống.",
        )
    if raw.startswith("data:"):
        raw = raw.split(",", 1)[-1]
    try:
        data = base64.b64decode("".join(raw.split()), validate=True)
    except ValueError as exc:
        raise _attachment_error(
            "ATTACHMENT_INVALID_DATA",
            "Ảnh không hợp lệ",
            "Không đọc được dữ liệu ảnh đính kèm.",
        ) from exc
    if not data:
        raise _attachment_error(
            "ATTACHMENT_INVALID_DATA",
            "Ảnh không hợp lệ",
            "Dữ liệu ảnh đính kèm trống.",
        )
    max_b = _max_bytes()
    if len(data) > max_b:
        mb = max(1, max_b // (1024 * 1024))
        raise _attachment_error(
            "ATTACHMENT_TOO_LARGE",
            "Ảnh quá lớn",
            f"Mỗi ảnh đính kèm tối đa {mb} MB.",
        )
    content_type, ext = _detect_image_type(data)
    return data, content_type, ext


def _register_rollback_cleanup(db: Session, storage: FileStorage, keys: list[str]) -> None:
    if not keys:
        return

    def _delete_saved() -> None:
        for key in keys:
            try:
                storage.delete(key)
            except (OSError, ValueError):
                pass

    on_transaction_end(db, rollback=_delete_saved)


def save_attachments(
    db: Session,
    *,
    entity_type: str,
    entity_id: uuid.UUID,
    uploaded_by: uuid.UUID,
    images_base64: list[str] | None,
) -> list[dict[str, Any]]:
    """Kiểm số lượng, giải mã hết trước khi lưu đĩa, ghi DB và tự dọn tệp nếu rollback."""
    if not images_base64:
        return []
    if len(images_base64) > MAX_ATTACHMENTS_PER_ENTITY:
        raise _attachment_error(
            "ATTACHMENT_LIMIT_EXCEEDED",
            "Quá số lượng ảnh",
            f"Mỗi mục chỉ đính kèm tối đa {MAX_ATTACHMENTS_PER_ENTITY} ảnh.",
        )
    existing = db.execute(
        text(
            "SELECT count(*) FROM record_attachments"
            " WHERE entity_type = :et AND entity_id = :eid"
        ),
        {"et": entity_type, "eid": entity_id},
    ).scalar_one()
    if existing + len(images_base64) > MAX_ATTACHMENTS_PER_ENTITY:
        raise _attachment_error(
            "ATTACHMENT_LIMIT_EXCEEDED",
            "Quá số lượng ảnh",
            f"Mỗi mục chỉ đính kèm tối đa {MAX_ATTACHMENTS_PER_ENTITY} ảnh.",
        )

    decoded = [decode_attachment_image(raw) for raw in images_base64]
    if sum(len(data) for data, _, _ in decoded) > MAX_TOTAL_BYTES:
        raise _attachment_error(
            "ATTACHMENT_TOO_LARGE",
            "Ảnh quá lớn",
            f"Tổng dung lượng ảnh mỗi lần gửi tối đa {MAX_TOTAL_BYTES // (1024 * 1024)} MB.",
        )
    category = _CATEGORY_MAP[entity_type]
    storage = FileStorage()
    saved_keys: list[str] = []
    created: list[dict[str, Any]] = []

    try:
        for data, content_type, ext in decoded:
            att_id = uuid.uuid4()
            key = storage.save_bytes(category, f"{att_id}{ext}", data)
            saved_keys.append(key)
            row = db.execute(
                text(
                    """
                    INSERT INTO record_attachments (
                        id, entity_type, entity_id, storage_key, content_type, byte_size, uploaded_by, created_at
                    ) VALUES (
                        :id, :et, :eid, :key, :ct, :sz, :by, clock_timestamp()
                    )
                    RETURNING id, content_type, byte_size, created_at
                    """
                ),
                {
                    "id": att_id,
                    "et": entity_type,
                    "eid": entity_id,
                    "key": key,
                    "ct": content_type,
                    "sz": len(data),
                    "by": uploaded_by,
                },
            ).mappings().one()
            created.append(
                {
                    "id": str(row["id"]),
                    "content_type": row["content_type"],
                    "byte_size": int(row["byte_size"]),
                    "created_at": row["created_at"].isoformat(),
                }
            )
    except Exception:
        for key in saved_keys:
            try:
                storage.delete(key)
            except (OSError, ValueError):
                pass
        raise

    _register_rollback_cleanup(db, storage, saved_keys)
    return created


def list_attachments_map(
    db: Session, entity_type: str, entity_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[dict[str, Any]]]:
    """Lấy danh sách metadata ảnh đính kèm theo nhiều entity_id trong một truy vấn."""
    found: dict[uuid.UUID, list[dict[str, Any]]] = {eid: [] for eid in entity_ids}
    if not entity_ids:
        return found
    rows = db.execute(
        text(
            """
            SELECT id, entity_id, content_type, byte_size, created_at
            FROM record_attachments
            WHERE entity_type = :et AND entity_id = ANY(:ids)
            ORDER BY created_at, id
            """
        ),
        {"et": entity_type, "ids": entity_ids},
    ).mappings().all()
    for r in rows:
        found[r["entity_id"]].append(
            {
                "id": str(r["id"]),
                "content_type": r["content_type"],
                "byte_size": int(r["byte_size"]),
                "created_at": r["created_at"].isoformat(),
            }
        )
    return found


def read_attachment_bytes(storage_key: str) -> bytes:
    """Đọc nội dung ảnh từ FileStorage; thiếu tệp trên đĩa thì trả 404."""
    try:
        return FileStorage().read_bytes(storage_key)
    except (FileNotFoundError, ValueError) as exc:
        raise not_found("Ảnh đính kèm") from exc


def get_entity_attachment(
    db: Session,
    *,
    entity_type: str,
    entity_id: uuid.UUID,
    attachment_id: uuid.UUID,
) -> tuple[bytes, str]:
    """Lấy (bytes, content_type) của ảnh đính kèm đúng entity_type và entity_id."""
    row = db.execute(
        text(
            """
            SELECT storage_key, content_type
            FROM record_attachments
            WHERE id = :aid AND entity_type = :et AND entity_id = :eid
            """
        ),
        {"aid": attachment_id, "et": entity_type, "eid": entity_id},
    ).mappings().first()
    if not row:
        raise not_found("Ảnh đính kèm")
    return read_attachment_bytes(row["storage_key"]), str(row["content_type"])


def get_ticket_attachment(
    db: Session,
    *,
    ticket_id: uuid.UUID,
    attachment_id: uuid.UUID,
) -> tuple[bytes, str]:
    """Lấy ảnh đính kèm thuộc yêu cầu hỗ trợ hoặc bất kỳ tin nhắn nào trong yêu cầu đó."""
    row = db.execute(
        text(
            """
            SELECT ra.storage_key, ra.content_type
            FROM record_attachments ra
            WHERE ra.id = :aid
              AND (
                  (ra.entity_type = :et_ticket AND ra.entity_id = :tid)
                  OR (
                      ra.entity_type = :et_msg
                      AND EXISTS (
                          SELECT 1 FROM support_ticket_messages m
                          WHERE m.id = ra.entity_id AND m.ticket_id = :tid
                      )
                  )
              )
            """
        ),
        {
            "aid": attachment_id,
            "tid": ticket_id,
            "et_ticket": ENTITY_SUPPORT_TICKET,
            "et_msg": ENTITY_TICKET_MESSAGE,
        },
    ).mappings().first()
    if not row:
        raise not_found("Ảnh đính kèm")
    return read_attachment_bytes(row["storage_key"]), str(row["content_type"])
