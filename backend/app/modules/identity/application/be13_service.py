"""BE13: eKYC giả lập, hồ sơ HSSV (ảnh tải qua API có kiểm quyền), mã QR trẻ em, thông báo."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.crypto import get_cccd_hash_key_b64, sign_child_qr
from app.core.errors import ProblemException
from app.core.rbac import not_found
from app.core.security import DataScope
from app.core.storage import on_transaction_end
from app.core.versioning import next_blacklist_version



def _upload_root() -> Path:
    return Path(get_settings().uploads_dir) / "concessions"


def _today() -> date:
    """Ngày theo múi giờ nghiệp vụ, không phải UTC."""
    return datetime.now(ZoneInfo(get_settings().business_timezone)).date()


def _invalid(title: str, detail: str) -> ProblemException:
    return ProblemException(status=422, code="VALIDATION_ERROR", title=title, detail=detail)


def _policy_int(db: Session, key: str, default: int) -> int:
    val = db.execute(
        text(
            """
            SELECT value FROM fare_policies
            WHERE key = :key
              AND valid_from <= CURRENT_DATE
              AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
            ORDER BY valid_from DESC
            LIMIT 1
            """
        ),
        {"key": key},
    ).scalar()
    try:
        return int(val) if val is not None else default
    except (ValueError, TypeError):
        return default


def _hash_cccd(cccd_number: str) -> str:
    """Cùng cách băm với POS (mobile/pos/src/lib/hmac.ts cccdHash)."""
    key = base64.b64decode(get_cccd_hash_key_b64())
    return hmac.new(key, cccd_number.encode("utf-8"), hashlib.sha256).hexdigest()


def _student_expiry_date(school_year: str) -> date:
    """Ưu đãi HSSV có hạn tới 30/9 cuối năm học (vd 2026-2027 -> 2027-09-30)."""
    return date(int(school_year[-4:]), 9, 30)


def _check_school_year(school_year: str) -> None:
    """Chỉ nhận hai năm liền nhau, là năm học hiện tại hoặc kế tiếp (năm học tính từ 1/10)."""
    today = _today()
    current = today.year if today.month >= 10 else today.year - 1
    match = re.fullmatch(r"([0-9]{4})-([0-9]{4})", school_year)
    if not match or int(match[2]) != int(match[1]) + 1 or int(match[1]) not in (current, current + 1):
        raise _invalid(
            "Năm học không hợp lệ",
            f"Chỉ nhận {current}-{current + 1} hoặc {current + 1}-{current + 2}.",
        )


def _decode_document(document_base64: str) -> tuple[bytes, str]:
    """Trả (nội dung ảnh, đuôi tệp) theo chữ ký file, không tin tên tệp."""
    raw = document_base64.strip()
    if raw.startswith("data:"):
        raw = raw.split(",", 1)[-1]
    try:
        data = base64.b64decode("".join(raw.split()), validate=True)
    except ValueError:
        raise _invalid("Ảnh không hợp lệ", "Không đọc được dữ liệu ảnh giấy tờ.")
    if len(data) > get_settings().concession_document_max_bytes:
        raise _invalid("Ảnh quá lớn", "Ảnh giấy tờ vượt dung lượng cho phép.")
    if data.startswith(b"\xff\xd8\xff"):
        return data, ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return data, ".png"
    raise _invalid("Ảnh không hợp lệ", "Chỉ nhận ảnh JPEG hoặc PNG.")


def _unlink_upload(root: Path, key: str | None) -> None:
    name = str(key or "")
    if not name or "/" in name or "\\" in name or ".." in name:
        return
    base = root.resolve()
    path = (base / name).resolve()
    if path.parent == base:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass


def _read_upload(key: str | None) -> tuple[bytes, str]:
    """Đọc ảnh đã lưu theo tên tệp trong database."""
    name = str(key or "")
    # Ngăn path traversal
    if not name or "/" in name or ".." in name:
        raise not_found("Ảnh giấy tờ")
    path = _upload_root() / name
    if not path.exists():
        raise not_found("Ảnh giấy tờ")
    media = "image/png" if name.lower().endswith(".png") else "image/jpeg"
    return path.read_bytes(), media


class Be13Service:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ---------- eKYC CCCD (server không tin client: chỉ thẻ quét QR có ảnh mới được duyệt nhanh) ----------
    def verify_ekyc(
        self,
        scope: DataScope,
        *,
        cccd_number: str,
        birth_year: int,
        birth_date: date | None = None,
        full_name: str | None = None,
        hometown: str | None = None,
        qr_verified: bool = False,
        cccd_front_base64: str | None = None,
        cccd_back_base64: str | None = None,
        selfie_base64: str | None = None,
    ) -> dict[str, Any]:
        if not re.fullmatch(r"[0-9]{12}", cccd_number):
            raise _invalid("Số CCCD không hợp lệ", "Số CCCD phải gồm đúng 12 chữ số.")
        today = _today()
        if birth_date is not None and birth_date > today:
            raise _invalid("Ngày sinh không hợp lệ", "Ngày sinh không được ở tương lai.")
        eff_birth_year = birth_date.year if birth_date is not None else birth_year
        if eff_birth_year < 1900 or eff_birth_year > today.year:
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Năm sinh không hợp lệ", detail="Năm sinh nằm ngoài khoảng cho phép.")

        user = self.db.execute(
            text(
                "SELECT concession, full_name, ekyc_status, ekyc_revoked_reason,"
                " cccd_front_image_url, cccd_back_image_url, cccd_selfie_image_url"
                " FROM users WHERE id = :uid FOR UPDATE"
            ),
            {"uid": scope.user_id},
        ).mappings().one()
        cccd_hash = _hash_cccd(cccd_number)
        conflict = self.db.execute(
            text("SELECT id FROM users WHERE cccd_hash = :h AND id <> :uid"),
            {"h": cccd_hash, "uid": scope.user_id},
        ).scalar_one_or_none()
        if conflict is not None:
            raise ProblemException(
                status=409,
                code="CCCD_ALREADY_BOUND",
                title="CCCD đã gắn tài khoản khác",
                detail="Số CCCD này đã được liên kết với một tài khoản khác. Vui lòng gửi yêu cầu tới Trung tâm.",
            )

        # Giải mã hết ảnh trước khi ghi tệp nào
        images = {
            slot: _decode_document(raw)
            for slot, raw in (("front", cccd_front_base64), ("back", cccd_back_base64), ("selfie", selfie_base64))
            if raw and raw.strip()
        }
        elderly_min = _policy_int(self.db, "ELDERLY_MIN_AGE", 60)
        if birth_date is not None:
            age = today.year - birth_date.year - ((today.month, today.day) < (birth_date.month, birth_date.day))
        else:
            age = today.year - eff_birth_year
        is_elderly = age >= elderly_min
        if is_elderly and "front" not in images:
            raise ProblemException(
                status=422,
                code="CCCD_IMAGE_REQUIRED",
                title="Thiếu ảnh CCCD",
                detail="Người cao tuổi cần gửi ảnh mặt trước CCCD để Trung tâm đối chiếu.",
            )
        # Từng bị thu hồi (lý do còn giữ tới khi có người duyệt lại) thì không bao giờ tự duyệt
        was_revoked = user["ekyc_status"] == "REVOKED" or user["ekyc_revoked_reason"] is not None
        auto = not is_elderly and not was_revoked and qr_verified and "front" in images
        ekyc_status = "AUTO_APPROVED" if auto else "PENDING_REVIEW"
        concession = str(user["concession"] or "NONE")  # chỉ người duyệt mới gắn ELDERLY

        clean_name = full_name.strip() if full_name and full_name.strip() else None
        clean_hometown = hometown.strip() if hometown and hometown.strip() else None

        root = _upload_root()
        keys: dict[str, str] = {}
        for slot, (data, ext) in images.items():
            keys[slot] = f"ekyc-{scope.user_id}-{slot}-{uuid.uuid4().hex[:8]}{ext}"
            root.mkdir(parents=True, exist_ok=True)
            (root / keys[slot]).write_bytes(data)

        try:
            with self.db.begin_nested():
                self.db.execute(
                    text(
                        """
                        UPDATE users
                        SET cccd_hash = :h,
                            birth_year = :by,
                            birth_date = :bd,
                            hometown = :ht,
                            cccd_front_image_url = :fi,
                            cccd_back_image_url = :bi,
                            cccd_selfie_image_url = :si,
                            ekyc_verified = :ev,
                            ekyc_status = :es,
                            ekyc_submitted_at = clock_timestamp(),
                            full_name = COALESCE(:fn, full_name)
                        WHERE id = :uid
                        """
                    ),
                    {
                        "h": cccd_hash,
                        "by": eff_birth_year,
                        "bd": birth_date,
                        "ht": clean_hometown,
                        "fi": keys.get("front"),
                        "bi": keys.get("back"),
                        "si": keys.get("selfie"),
                        "ev": auto,
                        "es": ekyc_status,
                        "fn": clean_name,
                        "uid": scope.user_id,
                    },
                )
        except IntegrityError as exc:
            for key in keys.values():
                _unlink_upload(root, key)
            raise ProblemException(
                status=409,
                code="CCCD_ALREADY_BOUND",
                title="CCCD đã gắn tài khoản khác",
                detail="Số CCCD này đã được liên kết với một tài khoản khác.",
            ) from exc

        new_key_set = set(keys.values())
        old_keys = [
            user[col]
            for col in ("cccd_front_image_url", "cccd_back_image_url", "cccd_selfie_image_url")
            if user[col] and user[col] not in new_key_set
        ]

        def _delete_files(names: list[str]) -> None:
            for name in names:
                _unlink_upload(root, name)

        on_transaction_end(
            self.db,
            commit=lambda: _delete_files(old_keys),
            rollback=lambda: _delete_files(list(new_key_set)),
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="SUBMIT_EKYC",
            entity="users",
            entity_id=scope.user_id,
            before={"ekyc_status": user["ekyc_status"]},
            after={"ekyc_status": ekyc_status},
        )
        label = (
            "Người cao tuổi"
            if concession == "ELDERLY"
            else ("Học sinh, sinh viên" if concession == "STUDENT" else None)
        )
        return {
            "ekyc_verified": auto,
            "ekyc_status": ekyc_status,
            "full_name": clean_name or user["full_name"],
            "birth_year": eff_birth_year,
            "birth_date": birth_date.isoformat() if birth_date else None,
            "hometown": clean_hometown,
            "has_cccd_evidence": "front" in keys or "back" in keys,
            "concession": concession,
            "concession_label": label,
        }

    def get_ekyc_image(self, scope: DataScope, user_id: uuid.UUID, side: str) -> tuple[bytes, str]:
        column = {"front": "cccd_front_image_url", "back": "cccd_back_image_url"}[side]
        key = self.db.execute(text(f"SELECT {column} FROM users WHERE id = :id"), {"id": user_id}).scalar_one_or_none()
        data = _read_upload(key)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="EKYC_IMAGE_VIEW",
            entity="users",
            entity_id=user_id,
            after={"side": side},
        )
        return data

    def get_application_cccd_document(self, scope: DataScope, app_id: uuid.UUID) -> tuple[bytes, str]:
        key = self.db.execute(
            text("SELECT cccd_document_url FROM card_applications WHERE id = :id"), {"id": app_id}
        ).scalar_one_or_none()
        data = _read_upload(key)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="CCCD_DOCUMENT_VIEW",
            entity="card_applications",
            entity_id=app_id,
        )
        return data

    def _notify_ekyc(self, user_id: uuid.UUID, status: str, title: str, body: str) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :uid, 'EKYC_REVIEW', :title, :body, CAST(:data AS jsonb))
                """
            ),
            {"id": uuid.uuid4(), "uid": user_id, "title": title, "body": body, "data": json.dumps({"status": status})},
        )

    def list_admin_ekyc_profiles(self, *, status: str | None = None) -> dict[str, Any]:
        from app.core.security import mask_phone

        # Chỉ khách: tài khoản nhân viên, quản trị cũng có cờ ekyc_verified
        clauses = [
            "ekyc_status <> 'NONE'",
            "EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = users.id AND ur.role = 'PASSENGER')",
        ]
        params: dict[str, Any] = {}
        if status == "RESUBMITTED":
            # Bị thu hồi hoặc yêu cầu bổ sung, khách đã gửi lại: lý do còn giữ tới khi duyệt
            clauses.append("ekyc_status = 'PENDING_REVIEW' AND ekyc_revoked_reason IS NOT NULL")
        elif status:
            clauses.append("ekyc_status = :st")
            params["st"] = status
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT id, full_name, phone, birth_year, birth_date, hometown,
                           ekyc_verified, ekyc_status, ekyc_revoked_reason,
                           cccd_front_image_url, cccd_back_image_url,
                           concession, ekyc_reviewed_at, ekyc_submitted_at,
                           count(*) OVER () AS total
                    FROM users
                    WHERE {' AND '.join(clauses)}
                    ORDER BY CASE ekyc_status WHEN 'PENDING_REVIEW' THEN 0 WHEN 'AUTO_APPROVED' THEN 1 ELSE 2 END,
                             CASE WHEN ekyc_status = 'PENDING_REVIEW' THEN ekyc_submitted_at END ASC NULLS LAST,
                             COALESCE(ekyc_reviewed_at, ekyc_submitted_at) DESC NULLS LAST, created_at DESC
                    LIMIT 100
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return {
            # Danh sách chỉ trả 100 hồ sơ; giao diện dùng total để báo còn thiếu
            "total": int(rows[0]["total"]) if rows else 0,
            "items": [
                {
                    "user_id": str(r["id"]),
                    "full_name": r["full_name"],
                    "phone_masked": mask_phone(r["phone"]),
                    "birth_year": r["birth_year"],
                    "birth_date": r["birth_date"].isoformat() if r["birth_date"] else None,
                    "hometown": r["hometown"],
                    "ekyc_verified": bool(r["ekyc_verified"]),
                    "ekyc_status": r["ekyc_status"],
                    "ekyc_revoked_reason": r["ekyc_revoked_reason"],
                    "has_front_image": bool(r["cccd_front_image_url"]),
                    "has_back_image": bool(r["cccd_back_image_url"]),
                    "concession": r["concession"],
                    "resubmitted": r["ekyc_status"] == "PENDING_REVIEW" and r["ekyc_revoked_reason"] is not None,
                    "submitted_at": r["ekyc_submitted_at"].isoformat() if r["ekyc_submitted_at"] else None,
                    "reviewed_at": r["ekyc_reviewed_at"].isoformat() if r["ekyc_reviewed_at"] else None,
                }
                for r in rows
            ]
        }

    def approve_ekyc(
        self, scope: DataScope, user_id: uuid.UUID, *, submitted_at: datetime | None = None
    ) -> dict[str, Any]:
        u = self.db.execute(
            text("SELECT id, birth_year, birth_date, concession, ekyc_status, ekyc_submitted_at FROM users WHERE id = :id FOR UPDATE"),
            {"id": user_id},
        ).mappings().first()
        if not u or u["ekyc_status"] == "NONE":
            raise ProblemException(status=404, code="NOT_FOUND", title="Không tìm thấy hồ sơ định danh", detail="Người dùng chưa nộp hồ sơ CCCD.")
        if u["ekyc_status"] != "PENDING_REVIEW":
            raise ProblemException(status=409, code="EKYC_NOT_PENDING", title="Hồ sơ không chờ duyệt", detail="Chỉ duyệt được hồ sơ đang chờ duyệt.")
        if submitted_at is not None and u["ekyc_submitted_at"] != submitted_at:
            raise ProblemException(status=409, code="EKYC_CHANGED", title="Hồ sơ vừa thay đổi", detail="Khách vừa gửi lại hồ sơ. Hãy xem ảnh mới rồi duyệt.")
        today = _today()
        elderly_min = _policy_int(self.db, "ELDERLY_MIN_AGE", 60)
        if u["birth_date"] is not None:
            bd = u["birth_date"]
            age = today.year - bd.year - ((today.month, today.day) < (bd.month, bd.day))
        elif u["birth_year"] is not None:
            age = today.year - int(u["birth_year"])
        else:
            age = 0
        new_conc = "ELDERLY" if age >= elderly_min else str(u["concession"] or "NONE")
        self.db.execute(
            text(
                """
                UPDATE users
                SET ekyc_verified = TRUE,
                    ekyc_status = 'APPROVED',
                    ekyc_revoked_reason = NULL,
                    ekyc_reviewed_by = :actor,
                    ekyc_reviewed_at = now(),
                    concession = :conc,
                    concession_since = CASE WHEN :el THEN now() ELSE concession_since END,
                    concession_until = CASE WHEN :el THEN NULL ELSE concession_until END
                WHERE id = :id
                """
            ),
            {"actor": scope.user_id, "conc": new_conc, "el": new_conc == "ELDERLY" and u["concession"] != "ELDERLY", "id": user_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="APPROVE_EKYC",
            entity="users",
            entity_id=user_id,
            before={"ekyc_status": u["ekyc_status"], "concession": u["concession"]},
            after={"ekyc_status": "APPROVED", "concession": new_conc},
        )
        self._notify_ekyc(
            user_id,
            "APPROVED",
            "Hồ sơ định danh đã được duyệt",
            "Ưu đãi người cao tuổi đã được gắn vào tài khoản." if new_conc == "ELDERLY" else "Thông tin CCCD của bạn đã được xác nhận.",
        )
        self.db.commit()
        return {"user_id": str(user_id), "ekyc_status": "APPROVED", "concession": new_conc}

    def revoke_ekyc(self, scope: DataScope, user_id: uuid.UUID, reason: str) -> dict[str, Any]:
        clean = (reason or "").strip()
        if len(clean) < 5:
            raise ProblemException(status=422, code="REASON_REQUIRED", title="Thiếu lý do thu hồi", detail="Vui lòng nhập lý do thu hồi (tối thiểu 5 ký tự).")
        u = self.db.execute(
            text("SELECT id, concession, ekyc_status FROM users WHERE id = :id FOR UPDATE"),
            {"id": user_id},
        ).mappings().first()
        if not u or u["ekyc_status"] == "NONE":
            raise ProblemException(status=404, code="NOT_FOUND", title="Không tìm thấy hồ sơ định danh", detail="Người dùng chưa có hồ sơ CCCD.")
        if u["ekyc_status"] == "REVOKED":
            raise ProblemException(status=409, code="EKYC_ALREADY_REVOKED", title="Đã thu hồi", detail="Hồ sơ này đã bị thu hồi trước đó.")
        new_conc = "NONE" if u["concession"] == "ELDERLY" else u["concession"]
        self.db.execute(
            text(
                """
                UPDATE users
                SET ekyc_verified = FALSE,
                    ekyc_status = 'REVOKED',
                    ekyc_revoked_reason = :reason,
                    ekyc_reviewed_by = :actor,
                    ekyc_reviewed_at = now(),
                    concession = :conc,
                    concession_since = CASE WHEN concession = 'ELDERLY' THEN NULL ELSE concession_since END
                WHERE id = :id
                """
            ),
            {"reason": clean, "actor": scope.user_id, "conc": new_conc, "id": user_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="REVOKE_EKYC",
            entity="users",
            entity_id=user_id,
            reason=clean,
            before={"ekyc_status": u["ekyc_status"], "concession": u["concession"]},
            after={"ekyc_status": "REVOKED", "concession": new_conc},
        )
        self._notify_ekyc(
            user_id,
            "REVOKED",
            "Hồ sơ danh tính cần bổ sung" if u["ekyc_status"] == "PENDING_REVIEW" else "Xác minh danh tính bị thu hồi",
            f"Lý do: {clean}. Vào Tài khoản, mục Xác minh danh tính để gửi lại.",
        )
        self.db.commit()
        return {"user_id": str(user_id), "ekyc_status": "REVOKED", "concession": new_conc}

    # ---------- Hồ sơ HSSV ----------
    def _serialize_app(self, r: dict[str, Any], *, include_pii: bool = False) -> dict[str, Any]:
        out: dict[str, Any] = {
            "id": str(r["id"]),
            "user_id": str(r["user_id"]),
            "kind": r["kind"],
            "school": r["school"],
            "school_year": r["school_year"],
            "status": r["status"],
            "reject_reason": r.get("reject_reason"),
            "created_at": r["created_at"].isoformat(),
            "reviewed_at": r["reviewed_at"].isoformat() if r.get("reviewed_at") else None,
            "has_document": bool(r.get("document_url")),
            "has_cccd_document": bool(r.get("cccd_document_url")),
            "received_by": str(r["received_by"]) if r.get("received_by") else None,
            "reviewed_by": str(r["reviewed_by"]) if r.get("reviewed_by") else None,
        }
        if include_pii:
            from app.core.security import mask_phone

            out["full_name"] = r.get("full_name")
            out["phone_masked"] = mask_phone(r.get("phone"))
        return out

    def list_passenger_applications(self, scope: DataScope) -> dict[str, Any]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, user_id, kind, school, school_year, document_url, cccd_document_url,
                           received_by, reviewed_by, status, reject_reason, created_at, reviewed_at
                    FROM card_applications
                    WHERE user_id = :uid
                    ORDER BY created_at DESC
                    """
                ),
                {"uid": scope.user_id},
            )
            .mappings()
            .all()
        )
        return {"items": [self._serialize_app(dict(r)) for r in rows], "next_cursor": None}

    def submit_application(
        self,
        scope: DataScope,
        *,
        school: str,
        school_year: str,
        document_base64: str,
        cccd_document_base64: str | None = None,
    ) -> dict[str, Any]:
        clean_school = school.strip()
        clean_year = school_year.strip()
        if not clean_school or not clean_year or not document_base64.strip():
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Thiếu thông tin",
                detail="Vui lòng nhập trường, năm học và ảnh giấy tờ.",
            )
        _check_school_year(clean_year)
        pending = self.db.execute(
            text("SELECT 1 FROM card_applications WHERE user_id = :uid AND status = 'SUBMITTED' LIMIT 1"),
            {"uid": scope.user_id},
        ).scalar()
        if pending:
            raise ProblemException(
                status=400,
                code="APPLICATION_PENDING",
                title="Đang có hồ sơ chờ duyệt",
                detail="Bạn đã có hồ sơ HSSV đang chờ duyệt.",
            )

        doc_bytes, ext = _decode_document(document_base64)
        cccd_doc = (
            _decode_document(cccd_document_base64) if cccd_document_base64 and cccd_document_base64.strip() else None
        )
        app_id = uuid.uuid4()
        doc_key = f"{app_id}{ext}"
        root = _upload_root()
        root.mkdir(parents=True, exist_ok=True)
        (root / doc_key).write_bytes(doc_bytes)

        cccd_doc_key: str | None = None
        if cccd_doc:
            cccd_bytes, cccd_ext = cccd_doc
            cccd_doc_key = f"{app_id}-cccd{cccd_ext}"
            (root / cccd_doc_key).write_bytes(cccd_bytes)

        row = (
            self.db.execute(
                text(
                    """
                    INSERT INTO card_applications (
                        id, user_id, kind, school, school_year, document_url, cccd_document_url, status
                    )
                    VALUES (:id, :uid, 'STUDENT', :school, :sy, :doc_url, :cccd_doc_url, 'SUBMITTED')
                    RETURNING id, user_id, kind, school, school_year, document_url, cccd_document_url,
                              received_by, reviewed_by, status, reject_reason, created_at, reviewed_at
                    """
                ),
                {
                    "id": app_id,
                    "uid": scope.user_id,
                    "school": clean_school,
                    "cccd_doc_url": cccd_doc_key,
                    "sy": clean_year,
                    "doc_url": doc_key,
                },
            )
            .mappings()
            .one()
        )
        return self._serialize_app(dict(row))

    def get_application_document(self, scope: DataScope, app_id: uuid.UUID, *, is_admin: bool = False) -> tuple[bytes, str]:
        row = (
            self.db.execute(
                text("SELECT user_id, document_url FROM card_applications WHERE id = :id"),
                {"id": app_id},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Hồ sơ HSSV")
        if not is_admin and row["user_id"] != scope.user_id:
            raise not_found("Hồ sơ HSSV")
        return _read_upload(row["document_url"])

    def list_admin_applications(
        self, *, status: str | None = None, limit: int = 20, include_pii: bool = False
    ) -> dict[str, Any]:
        params: dict[str, Any] = {"lim": min(max(1, limit), 100)}
        where = ""
        if status:
            where = "WHERE ca.status = :status"
            params["status"] = status.strip().upper()
        user_cols = ", u.full_name, u.phone" if include_pii else ""
        user_join = "JOIN users u ON u.id = ca.user_id" if include_pii else ""
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT ca.id, ca.user_id, ca.kind, ca.school, ca.school_year,
                           ca.document_url, ca.cccd_document_url, ca.received_by,
                           ca.reviewed_by, ca.status, ca.reject_reason,
                           ca.created_at, ca.reviewed_at{user_cols}
                    FROM card_applications ca
                    {user_join}
                    {where}
                    ORDER BY ca.created_at DESC
                    LIMIT :lim
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return {"items": [self._serialize_app(dict(r), include_pii=include_pii) for r in rows], "next_cursor": None}

    def get_admin_application(self, app_id: uuid.UUID, *, include_pii: bool = False) -> dict[str, Any]:
        user_cols = ", u.full_name, u.phone" if include_pii else ""
        user_join = "JOIN users u ON u.id = ca.user_id" if include_pii else ""
        row = (
            self.db.execute(
                text(
                    f"""
                    SELECT ca.id, ca.user_id, ca.kind, ca.school, ca.school_year,
                           ca.document_url, ca.cccd_document_url, ca.received_by,
                           ca.reviewed_by, ca.status, ca.reject_reason,
                           ca.created_at, ca.reviewed_at{user_cols}
                    FROM card_applications ca
                    {user_join}
                    WHERE ca.id = :id
                    """
                ),
                {"id": app_id},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Hồ sơ HSSV")
        return self._serialize_app(dict(row), include_pii=include_pii)

    def review_application(
        self,
        scope: DataScope,
        app_id: uuid.UUID,
        *,
        decision: str,
        reject_reason: str | None = None,
    ) -> dict[str, Any]:
        dec = decision.strip().upper()
        if dec not in ("APPROVED", "REJECTED"):
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Quyết định không hợp lệ", detail="Chỉ chấp nhận APPROVED hoặc REJECTED.")
        clean_reason = (reject_reason or "").strip()
        if dec == "REJECTED" and not clean_reason:
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu lý do từ chối", detail="Bắt buộc nhập lý do khi từ chối hồ sơ HSSV.")

        app_row = (
            self.db.execute(
                text("SELECT * FROM card_applications WHERE id = :id FOR UPDATE"),
                {"id": app_id},
            )
            .mappings()
            .first()
        )
        if not app_row:
            raise not_found("Hồ sơ HSSV")
        # Không tự duyệt: cả hồ sơ mình tiếp nhận lẫn hồ sơ của chính mình
        if scope.user_id in (app_row["user_id"], app_row.get("received_by")):
            raise ProblemException(
                status=403,
                code="SELF_REVIEW_FORBIDDEN",
                title="Không được tự duyệt",
                detail="Người duyệt phải khác người tiếp nhận và chủ hồ sơ.",
            )
        if app_row["status"] != "SUBMITTED":
            raise ProblemException(status=400, code="ALREADY_REVIEWED", title="Đã xử lý", detail="Hồ sơ này đã được duyệt hoặc từ chối.")

        updated = (
            self.db.execute(
                text(
                    """
                    UPDATE card_applications
                    SET status = :status,
                        reject_reason = :reason,
                        reviewed_by = :by,
                        reviewed_at = now()
                    WHERE id = :id
                    RETURNING id, user_id, kind, school, school_year, document_url, cccd_document_url,
                              received_by, reviewed_by, status, reject_reason, created_at, reviewed_at
                    """
                ),
                {
                    "id": app_id,
                    "status": dec,
                    "reason": clean_reason if dec == "REJECTED" else None,
                    "by": scope.user_id,
                },
            )
            .mappings()
            .one()
        )
        if dec == "APPROVED":
            expiry = _student_expiry_date(str(app_row["school_year"]))
            # Đang là người cao tuổi thì giữ nguyên, không hạ ưu đãi
            self.db.execute(
                text(
                    """
                    UPDATE users
                    SET concession = 'STUDENT', concession_until = :until, concession_since = now()
                    WHERE id = :uid AND concession IS DISTINCT FROM 'ELDERLY'
                    """
                ),
                {"until": expiry, "uid": app_row["user_id"]},
            )
            title = "Hồ sơ HSSV đã được duyệt"
            body = f"Ưu đãi học sinh, sinh viên có hiệu lực đến {expiry.strftime('%d/%m/%Y')}."
        else:
            title = "Hồ sơ HSSV bị từ chối"
            body = f"Lý do: {clean_reason}"
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :uid, 'CONCESSION_REVIEW', :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "uid": app_row["user_id"],
                "title": title,
                "body": body,
                "data": json.dumps({"application_id": str(app_id), "status": dec}, ensure_ascii=False),
            },
        )
        user_info = (
            self.db.execute(
                text("SELECT full_name, phone FROM users WHERE id = :uid"),
                {"uid": app_row["user_id"]},
            )
            .mappings()
            .first()
        )
        merged = dict(updated)
        if user_info:
            merged["full_name"] = user_info["full_name"]
            merged["phone"] = user_info["phone"]
        return self._serialize_app(merged, include_pii=True)

    # ---------- Mã QR trẻ em đi một mình ----------
    def _serialize_child(self, r: dict[str, Any], daily_limit: int, remind_days: int) -> dict[str, Any]:
        vu: date = r["valid_until"]
        today = _today()
        status = r["status"]
        if vu <= today and status == "ACTIVE":
            status = "EXPIRED"
        days_left = (vu - today).days
        return {
            "id": str(r["id"]),
            "display_name": r["display_name"],
            "birth_date": r["birth_date"].isoformat(),
            "qr_version": int(r["qr_version"]),
            "status": status,
            "valid_until": vu.isoformat(),
            "qr_payload": sign_child_qr(r["id"], int(r["qr_version"]), vu.isoformat()),
            "daily_limit": daily_limit,
            "remind_renew": 0 <= days_left <= remind_days,
            "today_count": int(r.get("today_count") or 0),
            "last_scan_at": r["last_scan_at"].isoformat() if r.get("last_scan_at") else None,
        }

    def list_child_passes(self, scope: DataScope) -> dict[str, Any]:
        daily_limit = _policy_int(self.db, "CHILD_DAILY_LIMIT", 4)
        remind_days = _policy_int(self.db, "CHILD_EXPIRE_REMIND_DAYS", 30)
        today_vn = _today()
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT cp.id, cp.guardian_user_id, cp.display_name, cp.birth_date, cp.qr_version, cp.status, cp.valid_until,
                           COALESCE(st.today_count, 0)::integer AS today_count,
                           st.last_scan_at
                    FROM child_passes cp
                    LEFT JOIN LATERAL (
                        SELECT COUNT(*) FILTER (WHERE (sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = :today_vn) AS today_count,
                               MAX(sl.scanned_at) AS last_scan_at
                        FROM scan_logs sl
                        WHERE sl.child_pass_id = cp.id
                          AND sl.tap = 'ON'
                          AND sl.pos_result = 'GREEN'
                    ) st ON TRUE
                    WHERE cp.guardian_user_id = :uid
                    ORDER BY cp.valid_until DESC
                    """
                ),
                {"uid": scope.user_id, "today_vn": today_vn},
            )
            .mappings()
            .all()
        )
        return {"items": [self._serialize_child(dict(r), daily_limit, remind_days) for r in rows], "next_cursor": None}

    def create_child_pass(self, scope: DataScope, *, display_name: str, birth_date: date) -> dict[str, Any]:
        clean_name = display_name.strip()
        if not clean_name:
            raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu tên gọi", detail="Vui lòng nhập tên gọi của trẻ.")
        bd = birth_date

        infant_max = _policy_int(self.db, "INFANT_MAX_AGE", 6)
        child_max = _policy_int(self.db, "CHILD_MAX_AGE", 16)
        today = _today()
        age = today.year - bd.year - ((today.month, today.day) < (bd.month, bd.day))
        if age < infant_max or age >= child_max:
            raise ProblemException(
                status=422,
                code="CHILD_AGE_INVALID",
                title="Độ tuổi không phù hợp",
                detail=f"Mã QR trẻ em chỉ áp dụng cho trẻ từ {infant_max} đến dưới {child_max} tuổi.",
            )
        try:
            valid_until = date(bd.year + child_max, bd.month, bd.day)
        except ValueError:
            valid_until = date(bd.year + child_max, bd.month, 28)

        row = (
            self.db.execute(
                text(
                    """
                    INSERT INTO child_passes (id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until)
                    VALUES (:id, :uid, :name, :bd, 1, 'ACTIVE', :vu)
                    RETURNING id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until
                    """
                ),
                {"id": uuid.uuid4(), "uid": scope.user_id, "name": clean_name, "bd": bd, "vu": valid_until},
            )
            .mappings()
            .one()
        )
        return self._serialize_child(
            dict(row),
            _policy_int(self.db, "CHILD_DAILY_LIMIT", 4),
            _policy_int(self.db, "CHILD_EXPIRE_REMIND_DAYS", 30),
        )

    def lock_child_pass(self, scope: DataScope, child_pass_id: uuid.UUID) -> dict[str, Any]:
        row = (
            self.db.execute(
                text("SELECT * FROM child_passes WHERE id = :id AND guardian_user_id = :uid FOR UPDATE"),
                {"id": child_pass_id, "uid": scope.user_id},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Mã trẻ em")
        updated = (
            self.db.execute(
                text(
                    """
                    UPDATE child_passes SET status = 'LOCKED' WHERE id = :id
                    RETURNING id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until
                    """
                ),
                {"id": child_pass_id},
            )
            .mappings()
            .one()
        )
        self.db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, child_qr_version, reason, version)
                VALUES (:id, 'CHILD_PASS', :tid, :ver_qr, 'LOCKED_BY_OWNER', :ver)
                """
            ),
            {
                "id": uuid.uuid4(),
                "tid": child_pass_id,
                "ver_qr": int(row["qr_version"]),
                "ver": next_blacklist_version(self.db),
            },
        )
        return self._serialize_child(
            dict(updated),
            _policy_int(self.db, "CHILD_DAILY_LIMIT", 4),
            _policy_int(self.db, "CHILD_EXPIRE_REMIND_DAYS", 30),
        )

    def rotate_child_pass(self, scope: DataScope, child_pass_id: uuid.UUID) -> dict[str, Any]:
        row = (
            self.db.execute(
                text("SELECT * FROM child_passes WHERE id = :id AND guardian_user_id = :uid FOR UPDATE"),
                {"id": child_pass_id, "uid": scope.user_id},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Mã trẻ em")
        if row["valid_until"] <= _today():
            raise ProblemException(status=400, code="CHILD_PASS_EXPIRED", title="Mã đã hết hạn", detail="Trẻ đã đủ tuổi tạo tài khoản riêng.")
        old_ver = int(row["qr_version"])
        self.db.execute(
            text(
                """
                INSERT INTO blacklist (id, target_type, target_id, child_qr_version, reason, version)
                VALUES (:id, 'CHILD_PASS', :tid, :ver_qr, 'REPLACED', :ver)
                """
            ),
            {
                "id": uuid.uuid4(),
                "tid": child_pass_id,
                "ver_qr": old_ver,
                "ver": next_blacklist_version(self.db),
            },
        )
        updated = (
            self.db.execute(
                text(
                    """
                    UPDATE child_passes SET qr_version = qr_version + 1, status = 'ACTIVE' WHERE id = :id
                    RETURNING id, guardian_user_id, display_name, birth_date, qr_version, status, valid_until
                    """
                ),
                {"id": child_pass_id},
            )
            .mappings()
            .one()
        )
        return self._serialize_child(
            dict(updated),
            _policy_int(self.db, "CHILD_DAILY_LIMIT", 4),
            _policy_int(self.db, "CHILD_EXPIRE_REMIND_DAYS", 30),
        )

    # ---------- Nhắc hết hạn (chưa có scheduler: kiểm khi khách mở Trang chủ, thông báo) ----------
    def send_expiry_reminders(self, user_id: uuid.UUID) -> None:
        today = _today()
        student_days = _policy_int(self.db, "STUDENT_EXPIRE_REMIND_DAYS", 14)
        child_days = _policy_int(self.db, "CHILD_EXPIRE_REMIND_DAYS", 30)
        until = self.db.execute(
            text(
                """
                SELECT concession_until FROM users
                WHERE id = :uid AND concession = 'STUDENT' AND concession_until BETWEEN :today AND :limit
                """
            ),
            {"uid": user_id, "today": today, "limit": today + timedelta(days=student_days)},
        ).scalar_one_or_none()
        if until is not None:
            self.remind_once(
                user_id, "STUDENT_EXPIRE", user_id, until,
                "Ưu đãi HSSV sắp hết hạn",
                f"Ưu đãi hết hạn ngày {until.strftime('%d/%m/%Y')}. Nộp lại hồ sơ cho năm học mới.",
            )
        children = self.db.execute(
            text(
                """
                SELECT id, display_name, valid_until FROM child_passes
                WHERE guardian_user_id = :uid AND status = 'ACTIVE' AND valid_until BETWEEN :today AND :limit
                """
            ),
            {"uid": user_id, "today": today, "limit": today + timedelta(days=child_days)},
        ).all()
        for child_id, name, valid_until in children:
            self.remind_once(
                user_id, "CHILD_EXPIRE", child_id, valid_until,
                f"Mã trẻ em của {name} sắp hết hạn",
                f"Mã hết hạn ngày {valid_until.strftime('%d/%m/%Y')}. Trẻ đủ tuổi có thể tạo tài khoản riêng.",
            )

    def remind_once(
        self, user_id: uuid.UUID, kind: str, target_id: uuid.UUID, expiry: date, title: str, body: str
    ) -> bool:
        """Mỗi (khách, loại, đối tượng, ngày hết hạn) chỉ nhắc một lần."""
        inserted = self.db.execute(
            text(
                """
                INSERT INTO expiry_reminders (user_id, kind, target_id, expiry_date)
                VALUES (:uid, :kind, :tid, :exp)
                ON CONFLICT DO NOTHING
                RETURNING 1
                """
            ),
            {"uid": user_id, "kind": kind, "tid": target_id, "exp": expiry},
        ).scalar()
        if not inserted:
            return False
        self.db.execute(
            text(
                """
                INSERT INTO notifications (id, user_id, kind, title, body, data)
                VALUES (:id, :uid, :kind, :title, :body, CAST(:data AS jsonb))
                """
            ),
            {
                "id": uuid.uuid4(),
                "uid": user_id,
                "kind": kind,
                "title": title,
                "body": body,
                "data": json.dumps({"target_id": str(target_id), "expiry_date": expiry.isoformat()}),
            },
        )
        return True

    # ---------- Thông báo trong app (khách và nhân viên tách nhau theo data.audience) ----------
    def list_notifications(self, scope: DataScope, *, staff: bool = False) -> dict[str, Any]:
        if not staff:
            self.send_expiry_reminders(scope.user_id)
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT id, kind, title, body, data, created_at, read_at
                    FROM notifications
                    WHERE user_id = :uid AND (COALESCE(data->>'audience', '') = 'STAFF') = :staff
                    ORDER BY created_at DESC
                    LIMIT 50
                    """
                ),
                {"uid": scope.user_id, "staff": staff},
            )
            .mappings()
            .all()
        )
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "kind": r["kind"],
                    "title": r["title"],
                    "body": r["body"],
                    "data": r["data"],
                    "created_at": r["created_at"].isoformat(),
                    "read_at": r["read_at"].isoformat() if r.get("read_at") else None,
                }
                for r in rows
            ],
            "next_cursor": None,
        }

    def mark_notification_read(
        self, scope: DataScope, notification_id: uuid.UUID, *, staff: bool = False
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE notifications
                    SET read_at = COALESCE(read_at, now())
                    WHERE id = :id AND user_id = :uid AND (COALESCE(data->>'audience', '') = 'STAFF') = :staff
                    RETURNING id, kind, title, body, data, created_at, read_at
                    """
                ),
                {"id": notification_id, "uid": scope.user_id, "staff": staff},
            )
            .mappings()
            .first()
        )
        if not row:
            raise not_found("Thông báo")
        return {
            "id": str(row["id"]),
            "kind": row["kind"],
            "title": row["title"],
            "body": row["body"],
            "data": row["data"],
            "created_at": row["created_at"].isoformat(),
            "read_at": row["read_at"].isoformat() if row.get("read_at") else None,
        }
