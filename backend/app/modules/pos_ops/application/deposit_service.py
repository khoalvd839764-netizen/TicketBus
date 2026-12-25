"""Nộp tiền ca vào ngân hàng (docs/04-functions/shift-reconciliation.md)."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.errors import ProblemException
from app.core.rbac import forbid_self_approval, not_found
from app.core.security import DataScope
from app.core.storage import FileStorage
from app.modules.identity.application.be13_service import _decode_document
from app.modules.pos_ops.domain.deposit_models import CreateBankDepositBody

_CATEGORY = "bank_deposits"

# Tiền đang ở tay Quản lý đơn vị: đã đối soát xong và không gộp vào ca quầy nào khác (tránh đếm hai lần)
_ELIGIBLE = """
    s.company_id = :cid AND s.cash_received > 0 AND s.received_in_shift_id IS NULL
    AND (s.status = 'RECONCILED' OR (s.status = 'DISCREPANCY' AND s.resolved_by IS NOT NULL))
    AND NOT EXISTS (SELECT 1 FROM bank_deposit_shifts b WHERE b.shift_id = s.id AND NOT b.released)
"""

_SHIFT_COLUMNS = """
    s.id, s.role, s.slip_code, s.opened_at, s.received_at, s.cash_received, u.full_name AS staff_name
"""


def _error(status: int, code: str, title: str, detail: str) -> ProblemException:
    return ProblemException(status=status, code=code, title=title, detail=detail)


def _shift_view(row: Any) -> dict[str, Any]:
    return {
        "shift_id": str(row["id"]),
        "role": row["role"],
        "slip_code": row["slip_code"],
        "staff_name": row["staff_name"],
        "opened_at": row["opened_at"].isoformat(),
        "amount": int(row["cash_received"]),
    }


class BankDepositService:
    def __init__(self, db: Session) -> None:
        self.db = db

    @staticmethod
    def _company(scope: DataScope) -> uuid.UUID:
        if scope.company_id is None:
            raise _error(403, "FORBIDDEN", "Không đủ quyền", "Chỉ Quản lý đơn vị ghi nhận nộp ngân hàng.")
        return scope.company_id

    def eligible_shifts(self, scope: DataScope) -> dict[str, Any]:
        rows = self.db.execute(
            text(
                f"SELECT {_SHIFT_COLUMNS} FROM shifts s JOIN users u ON u.id = s.user_id"
                f" WHERE {_ELIGIBLE} ORDER BY s.received_at, s.id LIMIT 200"
            ),
            {"cid": self._company(scope)},
        ).mappings().all()
        return {"items": [_shift_view(r) for r in rows]}

    def create(self, scope: DataScope, body: CreateBankDepositBody) -> dict[str, Any]:
        cid = self._company(scope)
        shift_ids = list(dict.fromkeys(body.shift_ids))
        # Khóa theo đơn vị để hai lần ghi song song không cùng lấy một ca
        self.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"bank_deposit:{cid}"})
        owned = self.db.execute(
            text("SELECT count(*) FROM shifts WHERE id = ANY(:ids) AND company_id = :cid"),
            {"ids": shift_ids, "cid": cid},
        ).scalar_one()
        if owned != len(shift_ids):
            raise not_found("Ca làm việc")
        rows = self.db.execute(
            text(
                f"SELECT {_SHIFT_COLUMNS} FROM shifts s JOIN users u ON u.id = s.user_id"
                f" WHERE s.id = ANY(:ids) AND {_ELIGIBLE} FOR UPDATE OF s"
            ),
            {"ids": shift_ids, "cid": cid},
        ).mappings().all()
        if len(rows) != len(shift_ids):
            raise _error(
                409,
                "SHIFT_NOT_DEPOSITABLE",
                "Có ca không nộp được",
                "Ca đã nộp, chưa đối soát xong, hoặc tiền đã gộp vào ca quầy khác.",
            )
        today, received = self.db.execute(
            text("SELECT CURRENT_DATE, max(received_at)::date FROM shifts WHERE id = ANY(:ids)"), {"ids": shift_ids}
        ).one()
        if body.deposited_on > today or (received is not None and body.deposited_on < received):
            raise _error(
                422,
                "VALIDATION_ERROR",
                "Ngày nộp không hợp lệ",
                "Ngày nộp không được sau hôm nay hay trước ngày nhận tiền của ca.",
            )
        expected = sum(int(r["cash_received"]) for r in rows)
        note = (body.note or "").strip() or None
        if body.amount != expected and note is None:
            raise _error(
                422, "REASON_REQUIRED", "Số tiền lệch", "Số nộp khác tổng tiền các ca thì phải ghi rõ lý do."
            )
        data, ext = _decode_document(body.proof_base64)
        deposit_id = uuid.uuid4()
        key = FileStorage().save_bytes(_CATEGORY, f"{deposit_id}{ext}", data)
        self.db.execute(
            text(
                "INSERT INTO bank_deposits (id, company_id, amount, expected_amount, deposited_on, proof_key, note,"
                " recorded_by) VALUES (:id, :c, :a, :e, :d, :k, :n, :by)"
            ),
            {
                "id": deposit_id,
                "c": cid,
                "a": body.amount,
                "e": expected,
                "d": body.deposited_on,
                "k": key,
                "n": note,
                "by": scope.user_id,
            },
        )
        try:
            for r in rows:
                self.db.execute(
                    text("INSERT INTO bank_deposit_shifts (shift_id, deposit_id, amount) VALUES (:s, :d, :a)"),
                    {"s": r["id"], "d": deposit_id, "a": int(r["cash_received"])},
                )
        except IntegrityError as exc:
            raise _error(409, "SHIFT_NOT_DEPOSITABLE", "Có ca không nộp được", "Ca vừa được ghi nộp.") from exc
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="BANK_DEPOSIT_RECORD",
            entity="bank_deposits",
            entity_id=deposit_id,
            after={"amount": body.amount, "expected_amount": expected, "shifts": len(rows)},
            reason=note,
        )
        return self._list(cid, "d.id = :id", {"id": deposit_id}, limit=1, offset=0)[0]

    def _list(
        self, cid: uuid.UUID, where: str, params: dict[str, Any], *, limit: int, offset: int
    ) -> list[dict[str, Any]]:
        rows = self.db.execute(
            text(
                "SELECT d.*, u.full_name AS recorded_by_name, v.reason AS void_reason, v.created_at AS voided_at,"
                " vu.full_name AS voided_by_name FROM bank_deposits d JOIN users u ON u.id = d.recorded_by"
                " LEFT JOIN bank_deposit_voids v ON v.deposit_id = d.id LEFT JOIN users vu ON vu.id = v.voided_by"
                f" WHERE d.company_id = :cid AND {where} ORDER BY d.created_at DESC, d.id LIMIT :lim OFFSET :off"
            ),
            {**params, "cid": cid, "lim": limit, "off": offset},
        ).mappings().all()
        shifts: dict[uuid.UUID, list[dict[str, Any]]] = {r["id"]: [] for r in rows}
        for s in self.db.execute(
            text(
                f"SELECT b.deposit_id, {_SHIFT_COLUMNS} FROM bank_deposit_shifts b"
                " JOIN shifts s ON s.id = b.shift_id JOIN users u ON u.id = s.user_id"
                " WHERE b.deposit_id = ANY(:ids) ORDER BY s.opened_at, s.id"
            ),
            {"ids": list(shifts)},
        ).mappings():
            shifts[s["deposit_id"]].append(_shift_view(s))
        return [
            {
                "id": str(r["id"]),
                "amount": int(r["amount"]),
                "expected_amount": int(r["expected_amount"]),
                "deposited_on": r["deposited_on"].isoformat(),
                "note": r["note"],
                "recorded_by": str(r["recorded_by"]),
                "recorded_by_name": r["recorded_by_name"],
                "voided": {
                    "at": r["voided_at"].isoformat(),
                    "by_name": r["voided_by_name"],
                    "reason": r["void_reason"],
                }
                if r["voided_at"]
                else None,
                "created_at": r["created_at"].isoformat(),
                "shifts": shifts[r["id"]],
            }
            for r in rows
        ]

    def list_deposits(self, scope: DataScope, *, offset: int, limit: int) -> dict[str, Any]:
        items = self._list(self._company(scope), "TRUE", {}, limit=limit + 1, offset=offset)
        return {"items": items[:limit], "next_cursor": str(offset + limit) if len(items) > limit else None}

    def void(self, scope: DataScope, deposit_id: uuid.UUID, reason: str) -> dict[str, Any]:
        """Hủy phiếu ghi nhầm. Người hủy phải khác người ghi."""
        cid = self._company(scope)
        self.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"bank_deposit:{cid}"})
        recorded_by = self.db.execute(
            text("SELECT recorded_by FROM bank_deposits WHERE id = :id AND company_id = :cid"),
            {"id": deposit_id, "cid": cid},
        ).scalar_one_or_none()
        if recorded_by is None:
            raise not_found("Phiếu nộp")
        forbid_self_approval(recorded_by, scope.user_id)
        clean = reason.strip()
        if not clean:
            raise _error(422, "REASON_REQUIRED", "Thiếu lý do", "Hủy phiếu phải ghi rõ lý do.")
        if self.db.execute(
            text("SELECT 1 FROM bank_deposit_voids WHERE deposit_id = :id"), {"id": deposit_id}
        ).first():
            raise _error(409, "ALREADY_VOIDED", "Phiếu đã hủy", "Phiếu này đã được hủy trước đó.")
        self.db.execute(
            text("INSERT INTO bank_deposit_voids (deposit_id, voided_by, reason) VALUES (:id, :by, :r)"),
            {"id": deposit_id, "by": scope.user_id, "r": clean},
        )
        self.db.execute(
            text("UPDATE bank_deposit_shifts SET released = TRUE WHERE deposit_id = :id"), {"id": deposit_id}
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="BANK_DEPOSIT_VOID",
            entity="bank_deposits",
            entity_id=deposit_id,
            reason=clean,
        )
        return self._list(cid, "d.id = :id", {"id": deposit_id}, limit=1, offset=0)[0]

    def proof(self, scope: DataScope, deposit_id: uuid.UUID) -> tuple[bytes, str]:
        key = self.db.execute(
            text("SELECT proof_key FROM bank_deposits WHERE id = :id AND company_id = :cid"),
            {"id": deposit_id, "cid": self._company(scope)},
        ).scalar_one_or_none()
        if key is None:
            raise not_found("Chứng từ")
        try:
            data = FileStorage().read_bytes(key)
        except FileNotFoundError as exc:
            raise not_found("Ảnh chứng từ") from exc
        return data, "image/png" if key.endswith(".png") else "image/jpeg"
