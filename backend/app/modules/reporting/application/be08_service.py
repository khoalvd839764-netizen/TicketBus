from __future__ import annotations

import base64
import json
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import Session

from app.core.attachments import (
    ENTITY_COMPLAINT,
    get_entity_attachment,
    list_attachments_map,
    save_attachments,
)
from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.errors import ProblemException
from app.core.rbac import forbid_self_approval, not_found
from app.core.security import DataScope
from app.modules.fare_wallet.domain.vietqr import BANKS, build_vietqr
from app.modules.reporting.application.change_notice import notify_approval, route_name_on
from app.modules.reporting.domain.be08_targets import Target, invalid, item_keys, parse_target, parse_uuid, validate_after, payee_account

SENSITIVE_KEYS = {
    "password",
    "password_hash",
    "token",
    "access_token",
    "refresh_token",
    "secret",
    "hmac_key",
    "hmac_key_enc",
    "cccd_hash_key",
    "cccd_number",
    "otp",
    "code_hash",
    "private_key",
    "signature",
}

WEEK_CAP_POLICY_KEYS = {"CAP_WEEK_RIDES", "CAP_WEEK_ENABLED"}


def _mask_phone(phone: str | None) -> str:
    if not phone:
        return ""
    if len(phone) <= 4:
        return "****"
    return f"{phone[:3]}****{phone[-3:]}"


def _redact(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {
            k: ("***" if k.lower() in SENSITIVE_KEYS else _redact(v))
            for k, v in obj.items()
        }
    if isinstance(obj, list):
        return [_redact(x) for x in obj]
    return obj


def _json_canonical(val: Any) -> str:
    return json.dumps(val, sort_keys=True, default=str, ensure_ascii=False)


def _today_vn() -> date:
    tz = ZoneInfo(get_settings().business_timezone)
    return datetime.now(tz).date()


def _parse_iso_date(v: date | str | None) -> date | None:
    if v is None:
        return None
    if isinstance(v, date):
        return v
    return date.fromisoformat(str(v)[:10])


def _encode_cursor(at: datetime, row_id: uuid.UUID) -> str:
    """Cursor ghép (thời gian, id): nhiều dòng trùng giờ vẫn không bị mất ở ranh giới trang."""
    return base64.urlsafe_b64encode(f"{at.isoformat()}|{row_id}".encode("ascii")).decode("ascii")


def _decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        at, row_id = base64.urlsafe_b64decode(cursor.encode("ascii")).decode("ascii").split("|")
        return datetime.fromisoformat(at), uuid.UUID(row_id)
    except ValueError as exc:
        raise invalid("cursor không đúng định dạng.") from exc


class Be08Service:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ---------- Helpers ----------
    def _get_policy_int(self, key: str, default: int, on_date: date | None = None) -> int:
        d = on_date or _today_vn()
        val = self.db.execute(
            text(
                """
                SELECT value FROM fare_policies
                WHERE key = :k AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                ORDER BY valid_from DESC LIMIT 1
                """
            ),
            {"k": key, "d": d},
        ).scalar_one_or_none()
        try:
            return int(val) if val is not None else default
        except (TypeError, ValueError):
            return default

    def _notify(
        self,
        user_id: uuid.UUID,
        kind: str,
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
    ) -> None:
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
                "data": json.dumps(data or {}, ensure_ascii=False, default=str),
            },
        )

    def _lock_wallet(self, user_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT id, user_id, debt_balance FROM wallets WHERE user_id = :uid FOR UPDATE"),
            {"uid": user_id},
        ).mappings().first()
        if not row:
            wid = uuid.uuid4()
            self.db.execute(
                text(
                    "INSERT INTO wallets (id, user_id, debt_balance) VALUES (:id, :uid, 0) ON CONFLICT (user_id) DO NOTHING"
                ),
                {"id": wid, "uid": user_id},
            )
            row = self.db.execute(
                text("SELECT id, user_id, debt_balance FROM wallets WHERE user_id = :uid FOR UPDATE"),
                {"uid": user_id},
            ).mappings().one()
        return dict(row)

    def _get_complaint_scans_with_fares(self, complaint_id: uuid.UUID) -> list[dict[str, Any]]:
        rows = self.db.execute(
            text(
                """
                SELECT sl.id AS scan_log_id,
                       sl.user_id AS scan_user_id,
                       sl.scanned_at,
                       sl.method,
                       sl.tap,
                       sl.stop_seq,
                       sl.manual_reason,
                       sl.concession AS scan_concession,
                       sl.fare_charged AS original_fare,
                       sl.fare_rule_applied AS original_rule,
                       sl.gps_check,
                       sl.bus_distance_m,
                       t.direction,
                       sh.route_id,
                       r.ref AS route_ref,
                       r.name AS route_name,
                       u.birth_year AS user_birth_year,
                       st_on.name AS stop_name,
                       off_sl.stop_seq AS exit_stop_seq,
                       off_sl.scanned_at AS exit_scanned_at,
                       st_off.name AS exit_stop_name,
                       v.fare,
                       v.fare_rule,
                       v.complaint_refunded,
                       GREATEST(0, COALESCE(v.fare, 0) - COALESCE(v.complaint_refunded, 0))::integer AS refundable
                FROM complaint_scans cs
                JOIN scan_logs sl ON sl.id = cs.scan_log_id
                LEFT JOIN v_ride_fares v ON v.scan_log_id = sl.id
                LEFT JOIN trips t ON t.id = sl.trip_id
                LEFT JOIN shifts sh ON sh.id = t.shift_id
                LEFT JOIN routes r ON r.id = sh.route_id
                LEFT JOIN users u ON u.id = sl.user_id
                LEFT JOIN LATERAL (
                    SELECT s.name
                    FROM route_stops rs
                    JOIN stops s ON s.id = rs.stop_id
                    WHERE rs.route_id = sh.route_id
                      AND rs.direction = COALESCE(t.direction, 'OUT')
                      AND rs.seq = sl.stop_seq
                      AND rs.valid_from <= (sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                      AND (rs.valid_to IS NULL OR rs.valid_to >= (sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                    ORDER BY rs.valid_from DESC
                    LIMIT 1
                ) st_on ON TRUE
                LEFT JOIN LATERAL (
                    SELECT o.stop_seq, o.scanned_at
                    FROM scan_logs o
                    WHERE o.matched_on_id = sl.id AND o.tap = 'OFF'
                    ORDER BY o.scanned_at DESC
                    LIMIT 1
                ) off_sl ON TRUE
                LEFT JOIN LATERAL (
                    SELECT s.name
                    FROM route_stops rs
                    JOIN stops s ON s.id = rs.stop_id
                    WHERE rs.route_id = sh.route_id
                      AND rs.direction = COALESCE(t.direction, 'OUT')
                      AND rs.seq = off_sl.stop_seq
                      AND rs.valid_from <= (sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                      AND (rs.valid_to IS NULL OR rs.valid_to >= (sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                    ORDER BY rs.valid_from DESC
                    LIMIT 1
                ) st_off ON TRUE
                WHERE cs.complaint_id = :cid
                ORDER BY sl.scanned_at ASC, sl.id ASC
                """
            ),
            {"cid": complaint_id},
        ).mappings().all()
        return [dict(r) for r in rows]

    def _recalculate_scan_readonly(self, scan: dict[str, Any]) -> dict[str, Any]:
        """B3: Tính lại giá tại thời điểm lượt đi chỉ đọc (activate_pass=False), không ghi sổ; không tính được thì nói rõ."""
        from app.modules.fare_wallet.application.service import FareWalletService

        charged = int(scan["fare"] or 0)
        route_id = scan.get("route_id")
        scanned_at = scan.get("scanned_at")
        if route_id is None or scanned_at is None:
            return {
                "recalc_status": "UNAVAILABLE",
                "recalculated_fare": None,
                "recalculated_rule": None,
                "recalc_diff": None,
                "recalc_note": "Thiếu thông tin tuyến hoặc thời điểm lượt đi nên không tính lại tự động được.",
            }
        fw = FareWalletService(self.db)
        tz = ZoneInfo(get_settings().business_timezone)
        occ_aware = scanned_at if scanned_at.tzinfo else scanned_at.replace(tzinfo=timezone.utc)
        trip_date = occ_aware.astimezone(tz).date()
        route_info = fw.repo.get_route_fare_at(route_id, trip_date)
        if not route_info or route_info.get("base_fare") is None:
            return {
                "recalc_status": "UNAVAILABLE",
                "recalculated_fare": None,
                "recalculated_rule": None,
                "recalc_diff": None,
                "recalc_note": "Chưa có bảng giá hiệu lực của tuyến tại ngày đi nên không tính lại tự động được.",
            }
        fare_mode = str(route_info.get("fare_mode") or "FLAT")
        stops_count: int | None = None
        if fare_mode == "STOP_COUNT":
            on_seq = scan.get("stop_seq")
            off_seq = scan.get("exit_stop_seq")
            if on_seq is None or off_seq is None:
                return {
                    "recalc_status": "UNAVAILABLE",
                    "recalculated_fare": None,
                    "recalculated_rule": None,
                    "recalc_diff": None,
                    "recalc_note": "Tuyến tính theo số trạm nhưng lượt này chưa đủ trạm lên/trạm xuống nên không tính lại tự động được.",
                }
            stops_count = max(1, abs(int(off_seq) - int(on_seq)))
        try:
            res, _ = fw.calculate_trip_fare(
                route_id=route_id,
                occurred_at=occ_aware,
                method=str(scan["method"]),
                manual_reason=scan.get("manual_reason"),
                birth_year=scan.get("user_birth_year"),
                user_id=scan.get("scan_user_id"),
                stops_count=stops_count,
                direction=str(scan.get("direction") or "OUT"),
                activate_pass=False,
                use_pass=True,
                concession_at_boarding=scan.get("scan_concession"),
                exclude_scan_id=scan["scan_log_id"],
                use_full_rules=True,
            )
        except ProblemException as exc:
            return {
                "recalc_status": "UNAVAILABLE",
                "recalculated_fare": None,
                "recalculated_rule": None,
                "recalc_diff": None,
                "recalc_note": exc.detail or "Không tính lại được giá cho lượt này.",
            }
        recalc_fare = int(res.fare_charged)
        return {
            "recalc_status": "OK",
            "recalculated_fare": recalc_fare,
            "recalculated_rule": res.rule_applied,
            "recalc_diff": charged - recalc_fare,
            "recalc_note": None,
        }

    def _post_complaint_refund_in_tx(
        self,
        *,
        complaint_id: uuid.UUID,
        user_id: uuid.UUID,
        refund_amount: int,
        scans: list[dict[str, Any]],
        actor_id: uuid.UUID,
        reference: str | None = None,
    ) -> dict[str, Any]:
        """Khóa ví trước khi gọi hoặc khóa ngay tại đây; trừ nợ trước, idempotent theo từng lượt."""
        wallet = self._lock_wallet(user_id)
        remaining_to_allocate = refund_amount
        allocated: list[dict[str, Any]] = []
        for s in scans:
            if remaining_to_allocate <= 0:
                break
            can = int(s["refundable"] or 0)
            if can <= 0:
                continue
            part = min(can, remaining_to_allocate)
            idem_key = f"complaint:{complaint_id}:scan:{s['scan_log_id']}"
            inserted = self.db.execute(
                text(
                    """
                    INSERT INTO wallet_transactions
                        (id, wallet_id, type, amount, scan_log_id, complaint_id, idempotency_key)
                    VALUES (:id, :wid, 'COMPLAINT_REFUND', :amt, :sid, :cid, :ikey)
                    ON CONFLICT (idempotency_key) DO NOTHING
                    RETURNING id
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "wid": wallet["id"],
                    "amt": part,
                    "sid": s["scan_log_id"],
                    "cid": complaint_id,
                    "ikey": idem_key,
                },
            ).scalar_one_or_none()
            if inserted is not None:
                allocated.append({"scan_log_id": str(s["scan_log_id"]), "amount": part})
                remaining_to_allocate -= part
            else:
                # Đã ghi bút toán này rồi (idempotent)
                remaining_to_allocate -= part

        # Trừ vào nợ trước nếu tài khoản đang nợ
        debt_before = int(wallet["debt_balance"] or 0)
        repay = min(debt_before, sum(a["amount"] for a in allocated))
        if repay > 0:
            self.db.execute(
                text(
                    """
                    INSERT INTO wallet_transactions
                        (id, wallet_id, type, amount, complaint_id, idempotency_key)
                    VALUES (:id, :wid, 'DEBT_REPAY', :amt, :cid, :ikey)
                    ON CONFLICT (idempotency_key) DO NOTHING
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "wid": wallet["id"],
                    "amt": -repay,
                    "cid": complaint_id,
                    "ikey": f"complaint:{complaint_id}:debt_repay",
                },
            )
            self.db.execute(
                text("UPDATE wallets SET debt_balance = GREATEST(0, debt_balance - :r) WHERE id = :wid"),
                {"r": repay, "wid": wallet["id"]},
            )

        write_audit_log(
            self.db,
            actor_id=actor_id,
            action="COMPLAINT_REFUND",
            entity="COMPLAINT",
            entity_id=complaint_id,
            after={"refund_amount": refund_amount, "debt_repaid": repay, "allocations": allocated},
            reference=reference,
        )
        return {"allocated": allocated, "debt_repaid": repay}

    # ---------- Snapshot current state ("before") ----------
    def _snapshot_target(self, kind: str, target_key: str, on_date: date | None = None) -> dict[str, Any]:
        d = on_date or _today_vn()
        if kind == "FARE":
            if target_key.startswith("fare_group:new:"):
                return {}
            if target_key.startswith("fare_group:"):
                fg_id = uuid.UUID(target_key.split(":", 1)[1])
                row = self.db.execute(
                    text(
                        """
                        SELECT fg.id, fg.name, p.base_fare, p.valid_from, p.valid_to
                        FROM fare_groups fg
                        LEFT JOIN LATERAL (
                            SELECT base_fare, valid_from, valid_to
                            FROM fare_group_prices
                            WHERE fare_group_id = fg.id
                              AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                            ORDER BY valid_from DESC LIMIT 1
                        ) p ON TRUE
                        WHERE fg.id = :id
                        """
                    ),
                    {"id": fg_id, "d": d},
                ).mappings().first()
                if not row:
                    raise not_found("Nhóm giá")
                return {
                    "fare_group_id": str(row["id"]),
                    "name": row["name"],
                    "base_fare": int(row["base_fare"]) if row["base_fare"] is not None else None,
                    "valid_from": row["valid_from"].isoformat() if row["valid_from"] else None,
                }
            if target_key.startswith("fare_stop_bands:"):
                fg_id = uuid.UUID(target_key.split(":", 1)[1])
                rows = self.db.execute(
                    text(
                        """
                        SELECT from_stops, to_stops, fare
                        FROM fare_stop_bands
                        WHERE fare_group_id = :id
                          AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                        ORDER BY from_stops ASC
                        """
                    ),
                    {"id": fg_id, "d": d},
                ).mappings().all()
                return {
                    "fare_group_id": str(fg_id),
                    "bands": [
                        {"from_stops": r["from_stops"], "to_stops": r["to_stops"], "fare": r["fare"]}
                        for r in rows
                    ],
                }
            if target_key.startswith("pass_price:"):
                parts = target_key.split(":")
                pass_kind = parts[1]
                fg_part = parts[2] if len(parts) > 2 else "ALL"
                fg_id = None if fg_part == "ALL" else uuid.UUID(fg_part)
                row = self.db.execute(
                    text(
                        """
                        SELECT id, kind, fare_group_id, price, valid_from
                        FROM pass_prices
                        WHERE kind = :k
                          AND ((:fg IS NULL AND fare_group_id IS NULL) OR fare_group_id = :fg)
                          AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                        ORDER BY valid_from DESC LIMIT 1
                        """
                    ),
                    {"k": pass_kind, "fg": fg_id, "d": d},
                ).mappings().first()
                return {
                    "kind": pass_kind,
                    "fare_group_id": str(fg_id) if fg_id else None,
                    "price": int(row["price"]) if row else None,
                }
            if target_key == "time_bands":
                rows = self.db.execute(
                    text(
                        """
                        SELECT start_time::text AS start_time, end_time::text AS end_time, discount_percent
                        FROM time_bands
                        WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                        ORDER BY start_time ASC
                        """
                    ),
                    {"d": d},
                ).mappings().all()
                return {
                    "time_bands": [
                        {
                            "start_time": r["start_time"][:5],
                            "end_time": r["end_time"][:5],
                            "discount_percent": int(r["discount_percent"]),
                        }
                        for r in rows
                    ]
                }
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Mục giá không hợp lệ", detail=f"target_key không hỗ trợ: {target_key}"
            )

        if kind == "POLICY":
            if target_key == "policies:batch":
                rows = self.db.execute(
                    text(
                        """
                        SELECT DISTINCT ON (key) key, value
                        FROM fare_policies
                        WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                        ORDER BY key ASC, valid_from DESC
                        """
                    ),
                    {"d": d},
                ).mappings().all()
                return {"policies": {r["key"]: r["value"] for r in rows}}
            if target_key.startswith("policy:"):
                pkey = target_key.split(":", 1)[1]
                val = self.db.execute(
                    text(
                        """
                        SELECT value FROM fare_policies
                        WHERE key = :k AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                        ORDER BY valid_from DESC LIMIT 1
                        """
                    ),
                    {"k": pkey, "d": d},
                ).scalar_one_or_none()
                return {"key": pkey, "value": val}
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Mục chính sách không hợp lệ", detail=f"target_key không hỗ trợ: {target_key}"
            )

        if kind == "ROUTE":
            if target_key.startswith("route:new:"):
                return {"exists": False}
            if target_key.startswith("route:"):
                rid = uuid.UUID(target_key.split(":", 1)[1])
                row = self.db.execute(
                    text(
                        """
                        SELECT r.id, r.network, r.ref, r.name, r.exit_methods_suspended,
                               rv.fare_group_id, rv.fare_mode, rv.exit_methods, rv.valid_from
                        FROM routes r
                        LEFT JOIN LATERAL (
                            SELECT fare_group_id, fare_mode, exit_methods, valid_from
                            FROM route_versions
                            WHERE route_id = r.id
                              AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                            ORDER BY valid_from DESC LIMIT 1
                        ) rv ON TRUE
                        WHERE r.id = :id
                        """
                    ),
                    {"id": rid, "d": d},
                ).mappings().first()
                if not row:
                    raise not_found("Tuyến xe")
                return {
                    "route_id": str(row["id"]),
                    "ref": row["ref"],
                    # Theo ngày, không phụ thuộc bộ hẹn giờ đã đổi routes.name hay chưa
                    "name": route_name_on(self.db, rid, d),
                    "fare_group_id": str(row["fare_group_id"]) if row["fare_group_id"] else None,
                    "fare_mode": row["fare_mode"],
                    "exit_methods": row["exit_methods"],
                    "exit_methods_suspended": row["exit_methods_suspended"],
                }
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Mục tuyến không hợp lệ", detail=f"target_key không hỗ trợ: {target_key}"
            )

        if kind == "COMPANY":
            return {"target_key": target_key}

        if kind == "PAYEE":
            row = self.db.execute(
                text("SELECT bank_bin, account_number, account_name FROM payee_accounts ORDER BY seq DESC LIMIT 1")
            ).mappings().first()
            return dict(row) if row else {}

        return {}

    def _validate_change_request(
        self,
        *,
        kind: str,
        target_key: str,
        after: dict[str, Any],
        decision_no: str | None,
        effective_from: date | None,
        created_by: uuid.UUID | None = None,
    ) -> None:
        today = _today_vn()
        if kind == "REFUND":
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Không tạo thủ công",
                detail="Yêu cầu hoàn tiền vượt ngưỡng chỉ được sinh từ luồng xử lý khiếu nại.",
            )
        target = parse_target(kind, target_key)
        if kind == "PAYEE":
            if effective_from is not None:
                raise invalid("Tài khoản nhận tiền áp dụng ngay khi duyệt, không chọn ngày hiệu lực.")
            payee_account(after)
            return
        if kind in ("FARE", "POLICY", "ROUTE"):
            if effective_from is None or effective_from <= today:
                raise ProblemException(
                    status=422,
                    code="EFFECTIVE_DATE_INVALID",
                    title="Ngày hiệu lực không hợp lệ",
                    detail="Ngày hiệu lực phải nằm trong tương lai (sau hôm nay).",
                )
        if kind == "FARE":
            subsidized = after.get("subsidized", True)
            if subsidized and not (decision_no and decision_no.strip()):
                raise ProblemException(
                    status=422,
                    code="DECISION_NO_REQUIRED",
                    title="Thiếu số quyết định",
                    detail="Thay đổi giá của tuyến trợ giá bắt buộc có số quyết định của thành phố.",
                )
        if kind == "POLICY":
            keys_touched: set[str] = set()
            if target_key.startswith("policy:"):
                keys_touched.add(target_key.split(":", 1)[1])
            elif target_key == "policies:batch" and isinstance(after.get("policies"), dict):
                keys_touched.update(str(k) for k in after["policies"].keys())
            if keys_touched & WEEK_CAP_POLICY_KEYS:
                if effective_from is None or effective_from.weekday() != 0:
                    raise ProblemException(
                        status=422,
                        code="WEEK_CAP_MONDAY_ONLY",
                        title="Trần tuần chỉ áp dụng từ thứ Hai",
                        detail="Thay đổi trần giá tuần bắt buộc chọn ngày hiệu lực là thứ Hai.",
                    )
        if kind != "COMPANY":
            validate_after(target, after)
            self._check_references(target, after)
            if target.type in ("route", "route_new") and after.get("fare_group_id"):
                self._check_group_priced(parse_uuid(after["fare_group_id"], "fare_group_id"), effective_from)
        else:
            from app.modules.identity.application.be10_service import Be10Service
            Be10Service(self.db).validate_company_change(target_key, after, created_by=created_by)

    def _check_group_priced(self, fg_id: uuid.UUID, on: date) -> None:
        """Tuyến gán vào nhóm chưa có giá ở ngày hiệu lực thì không tính được tiền."""
        if not self.db.execute(
            text(
                "SELECT 1 FROM fare_group_prices WHERE fare_group_id = :id"
                " AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)"
            ),
            {"id": fg_id, "d": on},
        ).first():
            raise invalid(f"Nhóm giá được chọn chưa có giá vào ngày {on:%d/%m/%Y}.")

    def _check_references(self, t: Target, after: dict[str, Any]) -> None:
        """Mọi mã được nhắc tới phải có thật, để lúc Admin duyệt không còn nổ lỗi."""

        def exists(sql: str, **params: Any) -> bool:
            return self.db.execute(text(sql), params).first() is not None

        fg_sql = "SELECT 1 FROM fare_groups WHERE id = :id"
        if t.type in ("fare_group", "fare_stop_bands", "pass_price") and t.id and not exists(fg_sql, id=t.id):
            raise not_found("Nhóm giá")
        if t.type == "fare_group_new" and exists(
            "SELECT 1 FROM fare_groups WHERE lower(name) = lower(:n)", n=after["name"].strip()
        ):
            raise invalid(f"Đã có nhóm giá tên “{after['name'].strip()}”.")
        if t.type == "route" and not exists("SELECT 1 FROM routes WHERE id = :id", id=t.id):
            raise not_found("Tuyến xe")
        if t.type in ("route", "route_new"):
            if after.get("fare_group_id"):
                if not exists(fg_sql, id=parse_uuid(after["fare_group_id"], "fare_group_id")):
                    raise invalid("Nhóm giá được chọn không tồn tại.")
            elif not exists(
                """
                SELECT 1 FROM route_versions
                WHERE route_id = :id AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                """,
                id=t.id,
                d=_today_vn(),
            ):
                raise invalid("Tuyến chưa có cấu hình đang chạy, phải chọn nhóm giá.")
        if t.type == "route_new" and exists(
            "SELECT 1 FROM routes WHERE network = :n AND ref = :r", n=after.get("network") or "HCMC", r=after["ref"]
        ):
            raise invalid(f"Số hiệu tuyến {after['ref']} đã tồn tại.")

    # ---------- Chống đụng nhau giữa các thay đổi ----------
    def _lock_change_queue(self) -> None:
        """Xếp hàng việc gửi và duyệt tới hết giao dịch, để kiểm trùng không bị hai request lách."""
        self.db.execute(text("SELECT pg_advisory_xact_lock(hashtext('be08:change_requests'))"))

    def _check_pending_overlap(self, cr_id: uuid.UUID, kind: str, target_key: str, after: dict[str, Any]) -> None:
        keys = item_keys(kind, target_key, after)
        rows = self.db.execute(
            text("SELECT kind, target_key, after FROM change_requests WHERE status = 'PENDING' AND id <> :id"),
            {"id": cr_id},
        ).mappings().all()
        for r in rows:
            shared = keys & item_keys(r["kind"], r["target_key"], r["after"] or {})
            if shared:
                raise ProblemException(
                    status=409,
                    code="PENDING_CHANGE_EXISTS",
                    title="Đang có yêu cầu chờ duyệt",
                    detail=f"Mục {target_key} đang có một yêu cầu thay đổi khác chờ duyệt ({r['target_key']}).",
                )

    def _scheduled_from(self, t: Target, after: dict[str, Any], eff: date) -> date | None:
        """Ngày sớm nhất của bản đã lên lịch mà bản mới (mở tới vô hạn từ `eff`) sẽ đè lên."""

        def first(table: str, where: str = "TRUE", **params: Any) -> date | None:
            # table, where là hằng trong mã, không nhận từ người dùng
            return self.db.execute(
                text(f"SELECT MIN(valid_from) FROM {table} WHERE valid_from >= :eff AND {where}"),
                {"eff": eff, **params},
            ).scalar_one()

        if t.type == "fare_group":
            return first("fare_group_prices", "fare_group_id = :id", id=t.id)
        if t.type == "fare_stop_bands":
            return first("fare_stop_bands", "fare_group_id = :id", id=t.id)
        if t.type == "pass_price":
            return first("pass_prices", "kind = :k AND fare_group_id IS NOT DISTINCT FROM :id", k=t.name, id=t.id)
        if t.type == "time_bands":
            found = first("time_bands")
            if found:
                return found
            # Lịch bỏ hết khung giờ không để lại dòng mới, chỉ có valid_to của dòng cũ
            end = self.db.execute(
                text("SELECT MIN(valid_to) FROM time_bands WHERE valid_to >= :eff"), {"eff": eff}
            ).scalar_one()
            return end + timedelta(days=1) if end else None
        if t.type in ("policy", "policies_batch"):
            keys = [t.name] if t.type == "policy" else list(after["policies"])
            dates = [d for d in (first("fare_policies", "key = :k", k=k) for k in keys) if d]
            return min(dates, default=None)
        if t.type == "route":
            return first("route_versions", "route_id = :id", id=t.id)
        return None

    def _check_schedule(self, kind: str, target_key: str, after: dict[str, Any], eff: date | None) -> None:
        if kind not in ("FARE", "POLICY", "ROUTE"):
            return
        assert eff is not None
        scheduled = self._scheduled_from(parse_target(kind, target_key), after, eff)
        if scheduled:
            raise ProblemException(
                status=409,
                code="SCHEDULED_CHANGE_EXISTS",
                title="Đã có thay đổi được lên lịch",
                detail=(
                    f"Mục {target_key} đã có thay đổi được lên lịch từ ngày {scheduled:%d/%m/%Y}. "
                    "Chọn ngày hiệu lực sau ngày đó."
                ),
            )

    # ---------- Affected routes helper (for AA3/AA9 comparison) ----------
    def _affected_routes(self, kind: str, target_key: str) -> list[dict[str, str]]:
        d = _today_vn()
        if target_key.startswith("fare_group:new:"):
            return []
        if kind == "FARE" and (target_key.startswith("fare_group:") or target_key.startswith("fare_stop_bands:")):
            fg_id = target_key.split(":", 1)[1]
            rows = self.db.execute(
                text(
                    """
                    SELECT DISTINCT r.id, r.ref, r.name
                    FROM routes r
                    JOIN route_versions rv ON rv.route_id = r.id
                    WHERE rv.fare_group_id = :fg
                      AND rv.valid_from <= :d AND (rv.valid_to IS NULL OR rv.valid_to >= :d)
                    ORDER BY r.ref ASC
                    """
                ),
                {"fg": uuid.UUID(fg_id), "d": d},
            ).mappings().all()
            return [{"id": str(r["id"]), "ref": r["ref"], "name": r["name"]} for r in rows]
        if kind == "ROUTE" and target_key.startswith("route:") and not target_key.startswith("route:new:"):
            rid = uuid.UUID(target_key.split(":", 1)[1])
            row = self.db.execute(
                text("SELECT id, ref, name FROM routes WHERE id = :id"), {"id": rid}
            ).mappings().first()
            return [{"id": str(row["id"]), "ref": row["ref"], "name": row["name"]}] if row else []
        if kind == "POLICY" or target_key == "time_bands" or target_key.startswith("pass_price:MONTH_ALL"):
            rows = self.db.execute(
                text("SELECT id, ref, name FROM routes ORDER BY ref ASC")
            ).mappings().all()
            return [{"id": str(r["id"]), "ref": r["ref"], "name": r["name"]} for r in rows]
        return []

    @staticmethod
    def _safe_uuid(value: Any) -> uuid.UUID | None:
        if not value:
            return None
        try:
            return uuid.UUID(str(value))
        except (ValueError, TypeError):
            return None

    def _lookup_company_ref(self, company_id: uuid.UUID | None) -> dict[str, str] | None:
        if not company_id:
            return None
        row = self.db.execute(
            text("SELECT id, name FROM transport_companies WHERE id = :id"),
            {"id": company_id},
        ).mappings().first()
        return {"id": str(row["id"]), "name": str(row["name"])} if row else None

    def _lookup_route_refs(self, route_ids: list[Any]) -> list[dict[str, str]]:
        parsed: list[uuid.UUID] = []
        for raw in route_ids:
            u = self._safe_uuid(raw)
            if u is not None:
                parsed.append(u)
        if not parsed:
            return []
        rows = self.db.execute(
            text(
                """
                SELECT id, ref, name
                FROM routes
                WHERE id = ANY(:ids)
                ORDER BY ref ASC
                """
            ),
            {"ids": parsed},
        ).mappings().all()
        return [{"id": str(r["id"]), "ref": str(r["ref"]), "name": str(r["name"])} for r in rows]

    def _company_change_display(self, row: dict[str, Any]) -> dict[str, Any] | None:
        """Tên tuyến, tên đơn vị đi kèm yêu cầu COMPANY (không đổi before/after đã lưu)."""
        if row.get("kind") != "COMPANY":
            return None
        tkey = str(row.get("target_key") or "")
        after = row.get("after") or {}
        if not isinstance(after, dict):
            after = {}

        if tkey.startswith("route_transfer:"):
            rid = self._safe_uuid(tkey.split(":", 1)[1])
            route_ref = None
            from_company = None
            to_cid = self._safe_uuid(after.get("to_company_id"))
            to_company = self._lookup_company_ref(to_cid)
            handover_raw = after.get("handover_date")
            handover_date: date | None = None
            if handover_raw:
                try:
                    handover_date = _parse_iso_date(handover_raw)
                except ValueError:
                    handover_date = None

            if rid is not None:
                route_row = self.db.execute(
                    text("SELECT id, ref, name, company_id FROM routes WHERE id = :id"),
                    {"id": rid},
                ).mappings().first()
                if route_row:
                    route_ref = {
                        "id": str(route_row["id"]),
                        "ref": str(route_row["ref"]),
                        "name": str(route_row["name"]),
                    }
                    from_cid: uuid.UUID | None = None
                    # Nếu đã chuyển giao và tới ngày bàn giao thì tra hợp đồng liền trước đó
                    if handover_date is not None:
                        prev_day = handover_date - timedelta(days=1)
                        prev_row = self.db.execute(
                            text(
                                """
                                SELECT cc.company_id
                                FROM contract_routes cr
                                JOIN company_contracts cc ON cc.id = cr.contract_id
                                WHERE cr.route_id = :rid
                                  AND cr.valid_from <= :d AND cr.valid_to >= :d
                                  AND (CAST(:to_cid AS uuid) IS NULL OR cc.company_id <> :to_cid)
                                ORDER BY cr.valid_to DESC
                                LIMIT 1
                                """
                            ),
                            {"rid": rid, "d": prev_day, "to_cid": to_cid},
                        ).scalar_one_or_none()
                        from_cid = prev_row
                    if from_cid is None and row.get("status") != "APPROVED":
                        today = _today_vn()
                        curr_row = self.db.execute(
                            text(
                                """
                                SELECT cc.company_id
                                FROM contract_routes cr
                                JOIN company_contracts cc ON cc.id = cr.contract_id
                                WHERE cr.route_id = :rid
                                  AND cr.valid_from <= :d AND cr.valid_to >= :d
                                LIMIT 1
                                """
                            ),
                            {"rid": rid, "d": today},
                        ).scalar_one_or_none()
                        from_cid = curr_row or route_row["company_id"]
                    if from_cid is None and handover_date is not None:
                        prior_row = self.db.execute(
                            text(
                                """
                                SELECT cc.company_id
                                FROM contract_routes cr
                                JOIN company_contracts cc ON cc.id = cr.contract_id
                                WHERE cr.route_id = :rid
                                  AND cr.valid_to < :h
                                  AND (CAST(:to_cid AS uuid) IS NULL OR cc.company_id <> :to_cid)
                                ORDER BY cr.valid_to DESC
                                LIMIT 1
                                """
                            ),
                            {"rid": rid, "h": handover_date, "to_cid": to_cid},
                        ).scalar_one_or_none()
                        from_cid = prior_row
                    if from_cid is None and route_row["company_id"] != to_cid:
                        from_cid = route_row["company_id"]
                    from_company = self._lookup_company_ref(from_cid)

            return {
                "action": "ROUTE_TRANSFER",
                "route": route_ref,
                "from_company": from_company,
                "to_company": to_company,
            }

        if tkey.startswith("company:new:"):
            ct = after.get("contract") if isinstance(after.get("contract"), dict) else {}
            rids = ct.get("route_ids") if isinstance(ct.get("route_ids"), list) else []
            return {
                "action": "NEW_COMPANY",
                "company": {"id": None, "name": str(after.get("name")).strip()} if after.get("name") else None,
                "routes": self._lookup_route_refs(rids),
            }

        parts = tkey.split(":")
        if len(parts) == 3 and parts[0] == "company":
            cid = self._safe_uuid(parts[1])
            action = parts[2]
            comp = self._lookup_company_ref(cid)
            if action == "contract":
                rids = after.get("route_ids") if isinstance(after.get("route_ids"), list) else []
                return {
                    "action": "ADD_CONTRACT",
                    "company": comp,
                    "routes": self._lookup_route_refs(rids),
                }
            if action == "reopen":
                return {"action": "REOPEN", "company": comp, "routes": []}
            if action == "terminate":
                return {"action": "TERMINATE", "company": comp, "routes": []}

        return None

    def _serialize_cr(self, row: dict[str, Any], include_affected: bool = False) -> dict[str, Any]:
        out = {
            "id": str(row["id"]),
            "kind": row["kind"],
            "complaint_id": str(row["complaint_id"]) if row.get("complaint_id") else None,
            "company_id": str(row["company_id"]) if row.get("company_id") else None,
            "target_key": row["target_key"],
            "before": row.get("before"),
            "after": row.get("after"),
            "reason": row["reason"],
            "decision_no": row.get("decision_no"),
            "effective_from": row["effective_from"].isoformat() if row.get("effective_from") else None,
            "created_by": str(row["created_by"]),
            "created_by_name": row.get("created_by_name"),
            "reviewed_by": str(row["reviewed_by"]) if row.get("reviewed_by") else None,
            "reviewed_by_name": row.get("reviewed_by_name"),
            "status": row["status"],
            "reject_reason": row.get("reject_reason"),
            "created_at": row["created_at"].isoformat() if row.get("created_at") else None,
            "reviewed_at": row["reviewed_at"].isoformat() if row.get("reviewed_at") else None,
        }
        if row.get("kind") == "COMPANY":
            out["company_change"] = self._company_change_display(row)
        if include_affected:
            out["affected_routes"] = self._affected_routes(row["kind"], row["target_key"])
        return out

    # ---------- Meta endpoint for Center Manager editors ----------
    def get_meta(self) -> dict[str, Any]:
        d = _today_vn()
        fare_groups = self.db.execute(
            text(
                """
                SELECT fg.id, fg.name, p.base_fare, p.valid_from, p.valid_to
                FROM fare_groups fg
                LEFT JOIN LATERAL (
                    SELECT base_fare, valid_from, valid_to
                    FROM fare_group_prices
                    WHERE fare_group_id = fg.id AND (valid_to IS NULL OR valid_to >= :d)
                    -- Bản đang chạy; nhóm mới tạo chưa tới ngày thì lấy bản sắp áp dụng
                    ORDER BY valid_from ASC LIMIT 1
                ) p ON TRUE
                -- Nhóm nhiều tuyến đang dùng đứng đầu, là nhóm Web Admin chọn sẵn
                ORDER BY (SELECT count(DISTINCT rv.route_id) FROM route_versions rv
                          WHERE rv.fare_group_id = fg.id AND (rv.valid_to IS NULL OR rv.valid_to >= :d)) DESC, fg.name ASC
                """
            ),
            {"d": d},
        ).mappings().all()
        fg_out = []
        for fg in fare_groups:
            bands = self.db.execute(
                text(
                    """
                    SELECT from_stops, to_stops, fare
                    FROM fare_stop_bands
                    WHERE fare_group_id = :id
                      AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                    ORDER BY from_stops ASC
                    """
                ),
                {"id": fg["id"], "d": d},
            ).mappings().all()
            fg_out.append(
                {
                    "id": str(fg["id"]),
                    "name": fg["name"],
                    "base_fare": int(fg["base_fare"]) if fg["base_fare"] is not None else 0,
                    "valid_from": fg["valid_from"].isoformat() if fg["valid_from"] else None,
                    "stop_bands": [dict(b) for b in bands],
                }
            )

        policies = self.db.execute(
            text(
                """
                SELECT DISTINCT ON (key) key, value, valid_from
                FROM fare_policies
                WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                ORDER BY key ASC, valid_from DESC
                """
            ),
            {"d": d},
        ).mappings().all()

        pass_prices = self.db.execute(
            text(
                """
                SELECT pp.id, pp.kind, pp.fare_group_id, fg.name AS fare_group_name, pp.price, pp.valid_from
                FROM pass_prices pp
                LEFT JOIN fare_groups fg ON fg.id = pp.fare_group_id
                WHERE pp.valid_from <= :d AND (pp.valid_to IS NULL OR pp.valid_to >= :d)
                ORDER BY pp.kind ASC, fg.name ASC NULLS FIRST
                """
            ),
            {"d": d},
        ).mappings().all()

        routes = self.db.execute(
            text(
                """
                SELECT r.id, r.ref, r.name, r.exit_methods_suspended,
                       rv.fare_group_id, fg.name AS fare_group_name, rv.fare_mode, rv.exit_methods, rv.valid_from
                FROM routes r
                LEFT JOIN LATERAL (
                    SELECT fare_group_id, fare_mode, exit_methods, valid_from
                    FROM route_versions
                    WHERE route_id = r.id
                      AND valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                    ORDER BY valid_from DESC LIMIT 1
                ) rv ON TRUE
                LEFT JOIN fare_groups fg ON fg.id = rv.fare_group_id
                ORDER BY r.ref ASC
                """
            ),
            {"d": d},
        ).mappings().all()

        time_bands = self.db.execute(
            text(
                """
                SELECT start_time::text AS start_time, end_time::text AS end_time, discount_percent
                FROM time_bands
                WHERE valid_from <= :d AND (valid_to IS NULL OR valid_to >= :d)
                ORDER BY start_time ASC
                """
            ),
            {"d": d},
        ).mappings().all()

        pending_rows = self.db.execute(
            text(
                """
                SELECT cr.*, uc.full_name AS created_by_name, ur.full_name AS reviewed_by_name
                FROM change_requests cr
                LEFT JOIN users uc ON uc.id = cr.created_by
                LEFT JOIN users ur ON ur.id = cr.reviewed_by
                WHERE cr.status = 'PENDING'
                ORDER BY cr.effective_from ASC NULLS LAST, cr.created_at ASC
                """
            )
        ).mappings().all()

        return {
            "today": d.isoformat(),
            "fare_groups": fg_out,
            "policies": [
                {"key": p["key"], "value": p["value"], "valid_from": p["valid_from"].isoformat()}
                for p in policies
            ],
            "pass_prices": [
                {
                    "id": str(pp["id"]),
                    "kind": pp["kind"],
                    "fare_group_id": str(pp["fare_group_id"]) if pp["fare_group_id"] else None,
                    "fare_group_name": pp["fare_group_name"],
                    "price": int(pp["price"]),
                    "valid_from": pp["valid_from"].isoformat(),
                }
                for pp in pass_prices
            ],
            "time_bands": [
                {
                    "start_time": tb["start_time"][:5],
                    "end_time": tb["end_time"][:5],
                    "discount_percent": int(tb["discount_percent"]),
                }
                for tb in time_bands
            ],
            "routes": [
                {
                    "id": str(r["id"]),
                    "ref": r["ref"],
                    "name": r["name"],
                    "subsidized": True,
                    "fare_group_id": str(r["fare_group_id"]) if r["fare_group_id"] else None,
                    "fare_group_name": r["fare_group_name"],
                    "fare_mode": r["fare_mode"],
                    "exit_methods": r["exit_methods"],
                    "exit_methods_suspended": r["exit_methods_suspended"],
                    "valid_from": r["valid_from"].isoformat() if r["valid_from"] else None,
                }
                for r in routes
            ],
            "pending": [self._serialize_cr(dict(pr)) for pr in pending_rows],
        }

    # ---------- Change Requests CRUD & workflow ----------
    @staticmethod
    def _visible_kinds(scope: DataScope) -> list[str] | None:
        """Loại yêu cầu người này được xem; None là tất cả. Hoàn tiền thuộc Vé và khách hàng."""
        if scope.has_role("ADMIN"):
            return None
        kinds: list[str] = []
        if scope.has_role("MANAGER", "CENTER_OPS"):
            kinds += ["FARE", "POLICY", "ROUTE", "COMPANY", "PAYEE"]
        if scope.has_role("MANAGER", "CENTER_CARE"):
            kinds.append("REFUND")
        return kinds

    def assert_change_visible(self, scope: DataScope, cr_id: uuid.UUID) -> None:
        kinds = self._visible_kinds(scope)
        kind = self.db.execute(text("SELECT kind FROM change_requests WHERE id = :id"), {"id": cr_id}).scalar_one_or_none()
        if kind is None or (kinds is not None and kind not in kinds):
            raise not_found("Yêu cầu thay đổi")

    def list_change_requests(
        self,
        scope: DataScope,
        *,
        status: str | None = None,
        kind: str | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        clauses = ["1=1"]
        params: dict[str, Any] = {"lim": min(max(limit, 1), 100) + 1}
        visible = self._visible_kinds(scope)
        if visible is not None:
            clauses.append("cr.kind = ANY(:visible)")
            params["visible"] = visible
        if status:
            clauses.append("cr.status = :status")
            params["status"] = status
        if kind:
            clauses.append("cr.kind = :kind")
            params["kind"] = kind
        if cursor:
            clauses.append("(cr.created_at, cr.id) < (:c_at, :c_id)")
            params["c_at"], params["c_id"] = _decode_cursor(cursor)
        rows = self.db.execute(
            text(
                f"""
                SELECT cr.*, u1.full_name AS created_by_name, u2.full_name AS reviewed_by_name
                FROM change_requests cr
                JOIN users u1 ON u1.id = cr.created_by
                LEFT JOIN users u2 ON u2.id = cr.reviewed_by
                WHERE {' AND '.join(clauses)}
                ORDER BY cr.created_at DESC, cr.id DESC
                LIMIT :lim
                """
            ),
            params,
        ).mappings().all()
        has_more = len(rows) > min(max(limit, 1), 100)
        items = rows[: min(max(limit, 1), 100)]
        next_cursor = _encode_cursor(items[-1]["created_at"], items[-1]["id"]) if has_more and items else None
        return {
            "items": [self._serialize_cr(dict(r)) for r in items],
            "next_cursor": next_cursor,
        }

    def get_change_request(self, cr_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text(
                """
                SELECT cr.*, u1.full_name AS created_by_name, u2.full_name AS reviewed_by_name
                FROM change_requests cr
                JOIN users u1 ON u1.id = cr.created_by
                LEFT JOIN users u2 ON u2.id = cr.reviewed_by
                WHERE cr.id = :id
                """
            ),
            {"id": cr_id},
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu thay đổi")
        return self._serialize_cr(dict(row), include_affected=True)

    # ---------- Tài khoản nhận tiền ----------
    def get_payee_account(self) -> dict[str, Any]:
        current = self._snapshot_target("PAYEE", "payee:VIETQR")
        pending = self.db.execute(
            text("SELECT id FROM change_requests WHERE kind = 'PAYEE' AND status = 'PENDING' LIMIT 1")
        ).first()
        return {
            "current": {**current, "bank_name": BANKS.get(current["bank_bin"], "")} if current else None,
            "pending_request_id": str(pending[0]) if pending else None,
            "banks": [{"bin": k, "name": v} for k, v in BANKS.items()],
        }

    def preview_payee_qr(self, body: dict[str, Any]) -> dict[str, str]:
        """Mã 10.000đ để quét bằng app ngân hàng, kiểm tên chủ tài khoản trước khi gửi duyệt."""
        acc = payee_account(body)
        return {
            "qr_payload": build_vietqr(
                bank_bin=acc["bank_bin"], account_number=acc["account_number"], amount=10_000, content="TBXEMTHU"
            )
        }

    def create_change_request(
        self,
        scope: DataScope,
        *,
        kind: str,
        target_key: str,
        company_id: uuid.UUID | None,
        after: dict[str, Any],
        reason: str,
        decision_no: str | None,
        effective_from: date | None,
        submit: bool,
    ) -> dict[str, Any]:
        self._validate_change_request(
            kind=kind,
            target_key=target_key,
            after=after,
            decision_no=decision_no,
            effective_from=effective_from,
            created_by=scope.user_id,
        )
        if company_id and not self.db.execute(
            text("SELECT 1 FROM transport_companies WHERE id = :id"), {"id": company_id}
        ).first():
            raise invalid("Đơn vị vận tải không tồn tại.")
        before = self._snapshot_target(kind, target_key)
        status = "PENDING" if submit else "DRAFT"
        cr_id = uuid.uuid4()
        if submit:
            self._lock_change_queue()
            self._check_pending_overlap(cr_id, kind, target_key, after)
            self._check_schedule(kind, target_key, after, effective_from)
        try:
            self.db.execute(
                text(
                    """
                    INSERT INTO change_requests
                        (id, kind, company_id, target_key, before, after, reason, decision_no, effective_from, created_by, status)
                    VALUES (:id, :kind, :cid, :tkey, CAST(:before AS jsonb), CAST(:after AS jsonb),
                            :reason, :dno, :eff, :uid, :status)
                    """
                ),
                {
                    "id": cr_id,
                    "kind": kind,
                    "cid": company_id,
                    "tkey": target_key,
                    "before": json.dumps(before, default=str, ensure_ascii=False),
                    "after": json.dumps(after, default=str, ensure_ascii=False),
                    "reason": reason.strip(),
                    "dno": decision_no.strip() if decision_no else None,
                    "eff": effective_from,
                    "uid": scope.user_id,
                    "status": status,
                },
            )
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise ProblemException(
                status=409,
                code="PENDING_CHANGE_EXISTS",
                title="Đang có yêu cầu chờ duyệt",
                detail=f"Mục {target_key} đang có một yêu cầu thay đổi khác chờ duyệt.",
            ) from exc

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="CHANGE_REQUEST_SUBMIT" if submit else "CHANGE_REQUEST_DRAFT",
            entity="CHANGE_REQUEST",
            entity_id=cr_id,
            before=before,
            after=after,
            reason=reason.strip(),
            reference=decision_no.strip() if decision_no else None,
        )
        self.db.commit()
        return self.get_change_request(cr_id)

    def update_change_request(
        self,
        scope: DataScope,
        cr_id: uuid.UUID,
        *,
        after: dict[str, Any] | None,
        reason: str | None,
        decision_no: str | None,
        effective_from: date | None,
    ) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM change_requests WHERE id = :id FOR UPDATE"), {"id": cr_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu thay đổi")
        if row["created_by"] != scope.user_id:
            raise ProblemException(status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ người soạn mới được sửa bản nháp.")
        if row["status"] != "DRAFT":
            raise ProblemException(status=409, code="INVALID_STATUS", title="Không thể sửa", detail="Chỉ sửa được yêu cầu đang ở trạng thái nháp.")
        new_after = after if after is not None else (row["after"] or {})
        new_reason = reason.strip() if reason is not None else row["reason"]
        new_dno = decision_no.strip() if decision_no is not None else row["decision_no"]
        new_eff = effective_from if effective_from is not None else row["effective_from"]
        self._validate_change_request(
            kind=row["kind"],
            target_key=row["target_key"],
            after=new_after,
            decision_no=new_dno,
            effective_from=new_eff,
            created_by=row["created_by"],
        )
        self.db.execute(
            text(
                """
                UPDATE change_requests
                SET after = CAST(:after AS jsonb), reason = :reason, decision_no = :dno, effective_from = :eff
                WHERE id = :id
                """
            ),
            {
                "id": cr_id,
                "after": json.dumps(new_after, default=str, ensure_ascii=False),
                "reason": new_reason,
                "dno": new_dno,
                "eff": new_eff,
            },
        )
        self.db.commit()
        return self.get_change_request(cr_id)

    def submit_change_request(self, scope: DataScope, cr_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM change_requests WHERE id = :id FOR UPDATE"), {"id": cr_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu thay đổi")
        if row["created_by"] != scope.user_id:
            raise ProblemException(status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ người soạn mới được gửi yêu cầu.")
        if row["status"] != "DRAFT":
            raise ProblemException(status=409, code="INVALID_STATUS", title="Không thể gửi", detail="Chỉ gửi được yêu cầu đang ở trạng thái nháp.")
        self._validate_change_request(
            kind=row["kind"],
            target_key=row["target_key"],
            after=row["after"] or {},
            decision_no=row["decision_no"],
            effective_from=row["effective_from"],
            created_by=row["created_by"],
        )
        self._lock_change_queue()
        self._check_pending_overlap(cr_id, row["kind"], row["target_key"], row["after"] or {})
        self._check_schedule(row["kind"], row["target_key"], row["after"] or {}, row["effective_from"])
        try:
            self.db.execute(
                text("UPDATE change_requests SET status = 'PENDING' WHERE id = :id"),
                {"id": cr_id},
            )
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise ProblemException(
                status=409,
                code="PENDING_CHANGE_EXISTS",
                title="Đang có yêu cầu chờ duyệt",
                detail=f"Mục {row['target_key']} đang có một yêu cầu thay đổi khác chờ duyệt.",
            ) from exc

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="CHANGE_REQUEST_SUBMIT",
            entity="CHANGE_REQUEST",
            entity_id=cr_id,
            after=row["after"],
            reason=row["reason"],
            reference=row["decision_no"],
        )
        self.db.commit()
        return self.get_change_request(cr_id)

    def cancel_change_request(self, scope: DataScope, cr_id: uuid.UUID) -> dict[str, Any]:
        self.assert_change_visible(scope, cr_id)
        row = self.db.execute(
            text("SELECT * FROM change_requests WHERE id = :id FOR UPDATE"), {"id": cr_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu thay đổi")
        if row["created_by"] != scope.user_id:
            raise ProblemException(status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ người soạn mới được rút lại yêu cầu.")
        if row["status"] not in ("DRAFT", "PENDING"):
            raise ProblemException(status=409, code="INVALID_STATUS", title="Không thể rút lại", detail="Chỉ rút lại được yêu cầu nháp hoặc đang chờ duyệt.")
        self.db.execute(
            text("UPDATE change_requests SET status = 'CANCELLED' WHERE id = :id"),
            {"id": cr_id},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="CHANGE_REQUEST_CANCEL",
            entity="CHANGE_REQUEST",
            entity_id=cr_id,
            reason=row["reason"],
        )
        self.db.commit()
        return self.get_change_request(cr_id)

    def _apply_change_in_tx(self, row: dict[str, Any], approver_id: uuid.UUID) -> uuid.UUID | None:
        """Trả mã tuyến vừa tạo nếu là tuyến mới."""
        kind = row["kind"]
        tkey = row["target_key"]
        after = row["after"] or {}
        eff: date | None = row["effective_from"]

        if kind == "COMPANY":
            from app.modules.identity.application.be10_service import Be10Service
            Be10Service(self.db).apply_company_change(tkey, after, created_by=row.get("created_by"))
            return None

        if kind == "PAYEE":
            self.db.execute(
                text(
                    "INSERT INTO payee_accounts (bank_bin, account_number, account_name, change_request_id) "
                    "VALUES (:bank_bin, :account_number, :account_name, :cr)"
                ),
                {**payee_account(after), "cr": row["id"]},
            )
            return None

        if kind == "REFUND":
            cid = row["complaint_id"]
            if not cid:
                raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu khiếu nại", detail="Yêu cầu hoàn tiền không gắn khiếu nại.")
            comp = self.db.execute(
                text("SELECT * FROM complaints WHERE id = :id FOR UPDATE"), {"id": cid}
            ).mappings().first()
            if not comp:
                raise not_found("Khiếu nại")
            if comp["status"] != "WAITING_ADMIN":
                raise ProblemException(status=409, code="INVALID_STATUS", title="Trạng thái không hợp lệ", detail="Khiếu nại không còn chờ Admin duyệt.")
            refund_amt = int(after.get("refund_amount") or comp["refund_amount"] or 0)
            # Khóa ví TRƯỚC khi đọc số còn thu, để tính lại cước không chen vào giữa (thứ tự: khiếu nại -> ví)
            self._lock_wallet(comp["user_id"])
            scans = self._get_complaint_scans_with_fares(cid)
            total_refundable = sum(int(s["refundable"] or 0) for s in scans)
            if refund_amt > total_refundable:
                raise ProblemException(
                    status=422,
                    code="REFUND_EXCEEDS_REMAINING",
                    title="Vượt số tiền còn thu",
                    detail=f"Số tiền hoàn ({refund_amt}) vượt số còn được hoàn ({total_refundable}).",
                )
            self._post_complaint_refund_in_tx(
                complaint_id=cid,
                user_id=comp["user_id"],
                refund_amount=refund_amt,
                scans=scans,
                actor_id=approver_id,
                reference=str(row["id"]),
            )
            self.db.execute(
                text(
                    """
                    UPDATE complaints
                    SET status = 'ACCEPTED', refund_amount = :amt, closed_at = now()
                    WHERE id = :id
                    """
                ),
                {"id": cid, "amt": refund_amt},
            )
            self._notify(
                comp["user_id"],
                "COMPLAINT_ACCEPTED",
                f"Khiếu nại #{comp['number']} đã được duyệt hoàn tiền",
                f"Đã hoàn {refund_amt:,}đ vào ví của bạn (trừ vào nợ trước nếu có).",
                {"complaint_id": str(cid), "refund_amount": refund_amt},
            )
            return

        assert eff is not None
        prev_day = eff - timedelta(days=1)

        if kind == "FARE":
            if tkey.startswith("fare_group:new:"):
                fg_id = uuid.uuid4()
                self.db.execute(
                    text("INSERT INTO fare_groups (id, name) VALUES (:id, :name)"),
                    {"id": fg_id, "name": after["name"].strip()},
                )
                self.db.execute(
                    text(
                        "INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to)"
                        " VALUES (:id, :fg, :fare, :eff, NULL)"
                    ),
                    {"id": uuid.uuid4(), "fg": fg_id, "fare": int(after["base_fare"]), "eff": eff},
                )
                for b in after.get("bands") or []:
                    self.db.execute(
                        text(
                            "INSERT INTO fare_stop_bands (id, fare_group_id, from_stops, to_stops, fare, valid_from, valid_to)"
                            " VALUES (:id, :fg, :lo, :hi, :fare, :eff, NULL)"
                        ),
                        {
                            "id": uuid.uuid4(),
                            "fg": fg_id,
                            "lo": int(b["from_stops"]),
                            "hi": None if b.get("to_stops") is None else int(b["to_stops"]),
                            "fare": int(b["fare"]),
                            "eff": eff,
                        },
                    )
                return
            if tkey.startswith("fare_group:"):
                fg_id = uuid.UUID(tkey.split(":", 1)[1])
                new_fare = int(after["base_fare"])
                if new_fare < 0:
                    raise ProblemException(status=422, code="VALIDATION_ERROR", title="Giá không hợp lệ", detail="Giá không được âm.")
                self.db.execute(
                    text(
                        """
                        UPDATE fare_group_prices
                        SET valid_to = :prev
                        WHERE fare_group_id = :fg AND valid_from < :eff AND (valid_to IS NULL OR valid_to >= :eff)
                        """
                    ),
                    {"fg": fg_id, "eff": eff, "prev": prev_day},
                )
                self.db.execute(
                    text(
                        """
                        INSERT INTO fare_group_prices (id, fare_group_id, base_fare, valid_from, valid_to)
                        VALUES (:id, :fg, :fare, :eff, NULL)
                        """
                    ),
                    {"id": uuid.uuid4(), "fg": fg_id, "fare": new_fare, "eff": eff},
                )
                return

            if tkey.startswith("fare_stop_bands:"):
                fg_id = uuid.UUID(tkey.split(":", 1)[1])
                bands = after.get("bands") or []
                if not bands:
                    raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu bậc giá", detail="Phải có ít nhất một bậc số trạm.")
                self.db.execute(
                    text(
                        """
                        UPDATE fare_stop_bands
                        SET valid_to = :prev
                        WHERE fare_group_id = :fg AND valid_from < :eff AND (valid_to IS NULL OR valid_to >= :eff)
                        """
                    ),
                    {"fg": fg_id, "eff": eff, "prev": prev_day},
                )
                for b in bands:
                    self.db.execute(
                        text(
                            """
                            INSERT INTO fare_stop_bands (id, fare_group_id, from_stops, to_stops, fare, valid_from, valid_to)
                            VALUES (:id, :fg, :fs, :ts, :fare, :eff, NULL)
                            """
                        ),
                        {
                            "id": uuid.uuid4(),
                            "fg": fg_id,
                            "fs": int(b["from_stops"]),
                            "ts": int(b["to_stops"]) if b.get("to_stops") is not None else None,
                            "fare": int(b["fare"]),
                            "eff": eff,
                        },
                    )
                return

            if tkey.startswith("pass_price:"):
                parts = tkey.split(":")
                pass_kind = parts[1]
                fg_part = parts[2] if len(parts) > 2 else "ALL"
                fg_id = None if fg_part == "ALL" else uuid.UUID(fg_part)
                new_price = int(after["price"])
                if new_price < 0:
                    raise ProblemException(status=422, code="VALIDATION_ERROR", title="Giá không hợp lệ", detail="Giá vé kỳ không được âm.")
                self.db.execute(
                    text(
                        """
                        UPDATE pass_prices
                        SET valid_to = :prev
                        WHERE kind = :k
                          AND ((:fg IS NULL AND fare_group_id IS NULL) OR fare_group_id = :fg)
                          AND valid_from < :eff AND (valid_to IS NULL OR valid_to >= :eff)
                        """
                    ),
                    {"k": pass_kind, "fg": fg_id, "eff": eff, "prev": prev_day},
                )
                self.db.execute(
                    text(
                        """
                        INSERT INTO pass_prices (id, kind, fare_group_id, price, valid_from, valid_to)
                        VALUES (:id, :k, :fg, :price, :eff, NULL)
                        """
                    ),
                    {"id": uuid.uuid4(), "k": pass_kind, "fg": fg_id, "price": new_price, "eff": eff},
                )
                return

            if tkey == "time_bands":
                bands = after.get("time_bands") or []
                self.db.execute(
                    text(
                        """
                        UPDATE time_bands
                        SET valid_to = :prev
                        WHERE valid_from < :eff AND (valid_to IS NULL OR valid_to >= :eff)
                        """
                    ),
                    {"eff": eff, "prev": prev_day},
                )
                for b in bands:
                    self.db.execute(
                        text(
                            """
                            INSERT INTO time_bands (id, start_time, end_time, discount_percent, valid_from, valid_to)
                            VALUES (:id, CAST(:st AS time), CAST(:et AS time), :pct, :eff, NULL)
                            """
                        ),
                        {
                            "id": uuid.uuid4(),
                            "st": b["start_time"],
                            "et": b["end_time"],
                            "pct": int(b["discount_percent"]),
                            "eff": eff,
                        },
                    )
                return

        if kind == "POLICY":
            pairs: dict[str, str] = {}
            if tkey == "policies:batch":
                pairs = {str(k): str(v) for k, v in (after.get("policies") or {}).items()}
            elif tkey.startswith("policy:"):
                pairs = {tkey.split(":", 1)[1]: str(after["value"])}
            for pk, pv in pairs.items():
                self.db.execute(
                    text(
                        """
                        UPDATE fare_policies
                        SET valid_to = :prev
                        WHERE key = :k AND valid_from < :eff AND (valid_to IS NULL OR valid_to >= :eff)
                        """
                    ),
                    {"k": pk, "eff": eff, "prev": prev_day},
                )
                self.db.execute(
                    text(
                        """
                        INSERT INTO fare_policies (id, key, value, valid_from, valid_to)
                        VALUES (:id, :k, :v, :eff, NULL)
                        """
                    ),
                    {"id": uuid.uuid4(), "k": pk, "v": pv, "eff": eff},
                )
            return

        if kind == "ROUTE":
            if tkey.startswith("route:new:"):
                rid = uuid.uuid4()
                self.db.execute(
                    text(
                        """
                        INSERT INTO routes (id, network, ref, name)
                        VALUES (:id, :net, :ref, :name)
                        """
                    ),
                    {
                        "id": rid,
                        "net": after.get("network") or "HCMC",
                        "ref": after["ref"],
                        "name": after["name"],
                    },
                )
                self.db.execute(
                    text(
                        """
                        INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, exit_methods, valid_from, valid_to)
                        VALUES (:id, :rid, :fg, :mode, :em, :eff, NULL)
                        """
                    ),
                    {
                        "id": uuid.uuid4(),
                        "rid": rid,
                        "fg": uuid.UUID(after["fare_group_id"]),
                        "mode": after.get("fare_mode") or "FLAT",
                        "em": after.get("exit_methods"),
                        "eff": eff,
                    },
                )
                return rid

            rid = uuid.UUID(tkey.split(":", 1)[1])
            before = row.get("before") or {}
            fg_id = uuid.UUID(after.get("fare_group_id") or before["fare_group_id"])
            fare_mode = after.get("fare_mode") or before.get("fare_mode") or "FLAT"
            exit_methods = after.get("exit_methods") if "exit_methods" in after else before.get("exit_methods")
            self.db.execute(
                text(
                    """
                    UPDATE route_versions
                    SET valid_to = :prev
                    WHERE route_id = :rid AND valid_from < :eff AND (valid_to IS NULL OR valid_to >= :eff)
                    """
                ),
                {"rid": rid, "eff": eff, "prev": prev_day},
            )
            # Tên mới chờ tới ngày hiệu lực (bộ hẹn giờ đổi routes.name); NULL = không đổi tên
            new_name = str(after.get("name") or "").strip() or None
            if new_name == route_name_on(self.db, rid, prev_day):
                new_name = None
            self.db.execute(
                text(
                    """
                    INSERT INTO route_versions (id, route_id, fare_group_id, fare_mode, exit_methods, name, valid_from, valid_to)
                    VALUES (:id, :rid, :fg, :mode, :em, :name, :eff, NULL)
                    """
                ),
                {
                    "name": new_name,
                    "id": uuid.uuid4(),
                    "rid": rid,
                    "fg": fg_id,
                    "mode": fare_mode,
                    "em": exit_methods,
                    "eff": eff,
                },
            )
            if "exit_methods_suspended" in after:
                self.db.execute(
                    text("UPDATE routes SET exit_methods_suspended = :susp WHERE id = :rid"),
                    {"rid": rid, "susp": after["exit_methods_suspended"] or None},
                )

    def approve_change_request(self, scope: DataScope, cr_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM change_requests WHERE id = :id FOR UPDATE"), {"id": cr_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu thay đổi")
        row_dict = dict(row)
        forbid_self_approval(row_dict["created_by"], scope.user_id)
        if row_dict["status"] != "PENDING":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Yêu cầu đã được xử lý",
                detail=f"Trạng thái hiện tại là {row_dict['status']}, không thể duyệt.",
            )
        today = _today_vn()
        if row_dict["kind"] == "PAYEE":
            self._lock_change_queue()
            if _json_canonical(self._snapshot_target("PAYEE", row_dict["target_key"])) != _json_canonical(row_dict.get("before") or {}):
                raise ProblemException(
                    status=409,
                    code="SOURCE_CHANGED",
                    title="Dữ liệu gốc đã thay đổi",
                    detail="Tài khoản nhận tiền đã đổi từ lúc soạn. Vui lòng soạn lại.",
                )
        if row_dict["kind"] not in ("REFUND", "COMPANY", "PAYEE"):
            eff = _parse_iso_date(row_dict.get("effective_from"))
            if eff is None or eff <= today:
                raise ProblemException(
                    status=409,
                    code="EFFECTIVE_DATE_EXPIRED",
                    title="Quá ngày hiệu lực",
                    detail="Đã quá ngày hiệu lực mà chưa duyệt. Người soạn cần chọn ngày mới và gửi lại.",
                )
            # Kiểm tra dữ liệu gốc có đổi kể từ lúc soạn không
            if row_dict["kind"] != "COMPANY":
                self._lock_change_queue()
                self._validate_change_request(
                    kind=row_dict["kind"],
                    target_key=row_dict["target_key"],
                    after=row_dict.get("after") or {},
                    decision_no=row_dict.get("decision_no"),
                    effective_from=eff,
                )
                current_before = self._snapshot_target(row_dict["kind"], row_dict["target_key"])
                if _json_canonical(current_before) != _json_canonical(row_dict.get("before") or {}):
                    raise ProblemException(
                        status=409,
                        code="SOURCE_CHANGED",
                        title="Dữ liệu gốc đã thay đổi",
                        detail="Dữ liệu gốc đã đổi từ lúc soạn. Vui lòng soạn lại trên bản mới nhất.",
                    )
                self._check_schedule(row_dict["kind"], row_dict["target_key"], row_dict.get("after") or {}, eff)

        try:
            new_route_id = self._apply_change_in_tx(row_dict, scope.user_id)
            if row_dict["kind"] in ("FARE", "POLICY", "ROUTE"):
                notify_approval(self.db, row_dict, _parse_iso_date(row_dict["effective_from"]), new_route_id)
            self.db.execute(
                text(
                    """
                    UPDATE change_requests
                    SET status = 'APPROVED', reviewed_by = :uid, reviewed_at = now()
                    WHERE id = :id
                    """
                ),
                {"id": cr_id, "uid": scope.user_id},
            )
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="CHANGE_REQUEST_APPROVE",
                entity="CHANGE_REQUEST",
                entity_id=cr_id,
                before=row_dict.get("before"),
                after=row_dict.get("after"),
                reason=row_dict.get("reason"),
                reference=row_dict.get("decision_no"),
            )
            self.db.commit()
        except DBAPIError as exc:  # gồm cả trigger chống chồng khoảng ngày (không phải IntegrityError)
            self.db.rollback()
            raise ProblemException(
                status=409,
                code="CONCURRENT_MODIFICATION",
                title="Xung đột dữ liệu",
                detail="Không thể áp dụng thay đổi do dữ liệu đã bị sửa đồng thời.",
            ) from exc
        return self.get_change_request(cr_id)

    def reject_change_request(self, scope: DataScope, cr_id: uuid.UUID, reject_reason: str) -> dict[str, Any]:
        clean = reject_reason.strip()
        if not clean:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu lý do từ chối", detail="Bắt buộc nhập lý do từ chối."
            )
        row = self.db.execute(
            text("SELECT * FROM change_requests WHERE id = :id FOR UPDATE"), {"id": cr_id}
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu thay đổi")
        row_dict = dict(row)
        forbid_self_approval(row_dict["created_by"], scope.user_id)
        if row_dict["status"] != "PENDING":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Yêu cầu đã được xử lý",
                detail=f"Trạng thái hiện tại là {row_dict['status']}, không thể từ chối.",
            )
        self.db.execute(
            text(
                """
                UPDATE change_requests
                SET status = 'REJECTED', reviewed_by = :uid, reject_reason = :rr, reviewed_at = now()
                WHERE id = :id
                """
            ),
            {"id": cr_id, "uid": scope.user_id, "rr": clean},
        )
        if row_dict["kind"] == "REFUND" and row_dict.get("complaint_id"):
            cid = row_dict["complaint_id"]
            comp = self.db.execute(
                text("SELECT id, number, user_id FROM complaints WHERE id = :id FOR UPDATE"),
                {"id": cid},
            ).mappings().first()
            if comp:
                # B2: Admin từ chối khoản hoàn -> trả khiếu nại về OPEN, refund_amount = NULL;
                # giữ complaint_scans.is_open = TRUE (qua trigger), KHÔNG ghi lý do của Admin vào reply, KHÔNG báo khách.
                self.db.execute(
                    text(
                        """
                        UPDATE complaints
                        SET status = 'OPEN', refund_amount = NULL, closed_at = NULL
                        WHERE id = :id
                        """
                    ),
                    {"id": cid},
                )

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="CHANGE_REQUEST_REJECT",
            entity="CHANGE_REQUEST",
            entity_id=cr_id,
            reason=clean,
            reference=row_dict.get("decision_no"),
        )
        self.db.commit()
        return self.get_change_request(cr_id)

    # ---------- Emergency exit-method suspend ----------
    def suspend_exit_methods(
        self,
        scope: DataScope,
        route_id: uuid.UUID,
        suspended: list[str],
        reason: str,
    ) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT id, ref, name, exit_methods_suspended FROM routes WHERE id = :id FOR UPDATE"),
            {"id": route_id},
        ).mappings().first()
        if not row:
            raise not_found("Tuyến xe")
        old_set = {x.strip().upper() for x in (row["exit_methods_suspended"] or "").split(",") if x.strip()}
        new_set = {x.strip().upper() for x in suspended if x.strip().upper() in ("APP", "READER")}
        if not old_set.issubset(new_set):
            raise ProblemException(
                status=422,
                code="REENABLE_REQUIRES_APPROVAL",
                title="Bật lại phải qua duyệt",
                detail="Không thể tự bật lại cách xác nhận xuống đang bị tắt khẩn cấp. Hãy tạo yêu cầu thay đổi ROUTE để Admin duyệt.",
            )
        new_str = ",".join(m for m in ("APP", "READER") if m in new_set) or None
        self.db.execute(
            text("UPDATE routes SET exit_methods_suspended = :s WHERE id = :id"),
            {"id": route_id, "s": new_str},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="EXIT_METHOD_SUSPEND",
            entity="ROUTE",
            entity_id=route_id,
            before={"exit_methods_suspended": row["exit_methods_suspended"]},
            after={"exit_methods_suspended": new_str},
            reason=reason.strip(),
        )
        self.db.commit()
        return {
            "route_id": str(route_id),
            "ref": row["ref"],
            "name": row["name"],
            "exit_methods_suspended": new_str,
        }

    # ---------- Audit Logs ----------
    def list_audit_logs(
        self,
        *,
        entity: str | None = None,
        actor_id: uuid.UUID | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        clauses = ["1=1"]
        lim = min(max(limit, 1), 100)
        params: dict[str, Any] = {"lim": lim + 1}
        if entity:
            entities = [e.strip().upper() for e in entity.split(",") if e.strip()]
            clauses.append("UPPER(a.entity) = ANY(:entities)")
            params["entities"] = entities
        if actor_id:
            clauses.append("a.actor_id = :actor_id")
            params["actor_id"] = actor_id
        if date_from:
            clauses.append("(a.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= :d1")
            params["d1"] = date_from
        if date_to:
            clauses.append("(a.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= :d2")
            params["d2"] = date_to
        if cursor:
            clauses.append("(a.at, a.id) < (:c_at, :c_id)")
            params["c_at"], params["c_id"] = _decode_cursor(cursor)
        rows = self.db.execute(
            text(
                f"""
                SELECT a.id, a.actor_id, u.full_name AS actor_name, a.action, a.entity, a.entity_id,
                       a.before, a.after, a.reason, a.reference, a.at
                FROM audit_logs a
                LEFT JOIN users u ON u.id = a.actor_id
                WHERE {' AND '.join(clauses)}
                ORDER BY a.at DESC, a.id DESC
                LIMIT :lim
                """
            ),
            params,
        ).mappings().all()
        has_more = len(rows) > lim
        page = rows[:lim]
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "actor_id": str(r["actor_id"]) if r["actor_id"] else None,
                    "actor_name": r["actor_name"],
                    "action": r["action"],
                    "entity": r["entity"],
                    "entity_id": str(r["entity_id"]) if r["entity_id"] else None,
                    "before": _redact(r["before"]),
                    "after": _redact(r["after"]),
                    "reason": r["reason"],
                    "reference": r["reference"],
                    "at": r["at"].isoformat(),
                }
                for r in page
            ],
            "next_cursor": _encode_cursor(page[-1]["at"], page[-1]["id"]) if has_more and page else None,
        }

    # ---------- Passenger Complaints ----------
    def list_passenger_complaints(self, scope: DataScope) -> dict[str, Any]:
        rows = self.db.execute(
            text(
                """
                SELECT c.*
                FROM complaints c
                WHERE c.user_id = :uid
                ORDER BY c.created_at DESC
                """
            ),
            {"uid": scope.user_id},
        ).mappings().all()
        att_map = list_attachments_map(self.db, ENTITY_COMPLAINT, [r["id"] for r in rows])
        items = []
        for r in rows:
            scan_ids = [
                str(sid)
                for sid in self.db.execute(
                    text("SELECT scan_log_id FROM complaint_scans WHERE complaint_id = :cid"),
                    {"cid": r["id"]},
                ).scalars().all()
            ]
            items.append(
                {
                    "id": str(r["id"]),
                    "number": int(r["number"]),
                    "reason": r["reason"],
                    "description": r["description"],
                    "status": r["status"],
                    # Admin trả lại thì khiếu nại mở lại: lời soạn cho lần gửi trước chưa phải câu trả lời
                    "reply": None if r["status"] == "OPEN" else r["reply"],
                    "refund_amount": int(r["refund_amount"]) if r["refund_amount"] is not None else None,
                    "scan_ids": scan_ids,
                    "attachments": att_map[r["id"]],
                    "created_at": r["created_at"].isoformat(),
                    "closed_at": r["closed_at"].isoformat() if r["closed_at"] else None,
                }
            )
        return {"items": items}

    def create_passenger_complaint(
        self,
        scope: DataScope,
        *,
        scan_ids: list[uuid.UUID],
        reason: str,
        description: str | None,
        images_base64: list[str] | None = None,
    ) -> dict[str, Any]:
        uniq_ids = list(dict.fromkeys(scan_ids))
        now = datetime.now(timezone.utc)
        cutoff = now - timedelta(days=30)
        rows = self.db.execute(
            text(
                """
                SELECT id, user_id, scanned_at, tap
                FROM scan_logs
                WHERE id = ANY(:ids)
                """
            ),
            {"ids": uniq_ids},
        ).mappings().all()
        if len(rows) != len(uniq_ids):
            raise not_found("Lượt đi")
        for r in rows:
            if r["user_id"] != scope.user_id:
                raise not_found("Lượt đi")
            if r["scanned_at"] < cutoff:
                raise ProblemException(
                    status=422,
                    code="COMPLAINT_TOO_OLD",
                    title="Quá hạn khiếu nại",
                    detail="Chỉ được khiếu nại các lượt đi trong vòng 30 ngày gần nhất.",
                )

        cid = uuid.uuid4()
        due_at = now + timedelta(days=3)
        try:
            self.db.execute(
                text(
                    """
                    INSERT INTO complaints (id, user_id, channel, reason, description, status, due_at)
                    VALUES (:id, :uid, 'APP', :reason, :desc, 'OPEN', :due)
                    """
                ),
                {
                    "id": cid,
                    "uid": scope.user_id,
                    "reason": reason,
                    "desc": description.strip() if description else None,
                    "due": due_at,
                },
            )
            for sid in uniq_ids:
                self.db.execute(
                    text(
                        """
                        INSERT INTO complaint_scans (complaint_id, scan_log_id)
                        VALUES (:cid, :sid)
                        """
                    ),
                    {"cid": cid, "sid": sid},
                )
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise ProblemException(
                status=409,
                code="COMPLAINT_ALREADY_OPEN",
                title="Lượt đang được khiếu nại",
                detail="Một hoặc nhiều lượt bạn chọn đã có khiếu nại đang mở.",
            ) from exc

        attachments = save_attachments(
            self.db,
            entity_type=ENTITY_COMPLAINT,
            entity_id=cid,
            uploaded_by=scope.user_id,
            images_base64=images_base64,
        )
        num = self.db.execute(
            text("SELECT number FROM complaints WHERE id = :id"), {"id": cid}
        ).scalar_one()
        self.db.commit()
        return {
            "id": str(cid),
            "number": int(num),
            "reason": reason,
            "description": description.strip() if description else None,
            "status": "OPEN",
            "scan_ids": [str(sid) for sid in uniq_ids],
            "attachments": attachments,
            "due_at": due_at.isoformat(),
            "created_at": now.isoformat(),
        }

    def get_passenger_complaint_attachment(
        self, scope: DataScope, complaint_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> tuple[bytes, str]:
        owner = self.db.execute(
            text("SELECT user_id FROM complaints WHERE id = :id"),
            {"id": complaint_id},
        ).scalar_one_or_none()
        if owner is None or owner != scope.user_id:
            raise not_found("Khiếu nại")
        return get_entity_attachment(
            self.db,
            entity_type=ENTITY_COMPLAINT,
            entity_id=complaint_id,
            attachment_id=attachment_id,
        )

    def get_admin_complaint_attachment(
        self, complaint_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> tuple[bytes, str]:
        exists = self.db.execute(
            text("SELECT 1 FROM complaints WHERE id = :id"),
            {"id": complaint_id},
        ).scalar_one_or_none()
        if not exists:
            raise not_found("Khiếu nại")
        return get_entity_attachment(
            self.db,
            entity_type=ENTITY_COMPLAINT,
            entity_id=complaint_id,
            attachment_id=attachment_id,
        )

    # ---------- Admin Complaints ----------
    def list_admin_complaints(
        self,
        *,
        status: str | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        clauses = ["1=1"]
        lim = min(max(limit, 1), 100)
        params: dict[str, Any] = {"lim": lim + 1}
        by_due = status in (None, "OPEN", "WAITING_ADMIN")
        if status:
            clauses.append("c.status = :status")
            params["status"] = status
        if cursor:
            c_at, c_id = _decode_cursor(cursor)
            params["c_at"], params["c_id"] = c_at, c_id
            if by_due:
                clauses.append("(COALESCE(c.due_at, c.created_at + interval '3650 days'), c.id) > (:c_at, :c_id)")
            else:
                clauses.append("(c.created_at, c.id) < (:c_at, :c_id)")
        order_sql = (
            "COALESCE(c.due_at, c.created_at + interval '3650 days') ASC, c.id ASC"
            if by_due
            else "c.created_at DESC, c.id DESC"
        )
        rows = self.db.execute(
            text(
                f"""
                SELECT c.*, u.full_name AS user_name, u.phone AS user_phone,
                       COALESCE(c.due_at, c.created_at + interval '3650 days') AS sort_due_at,
                       (SELECT COUNT(*) FROM complaint_scans cs WHERE cs.complaint_id = c.id) AS scan_count,
                       lcr.status AS latest_cr_status,
                       lcr.reject_reason AS latest_cr_reject_reason
                FROM complaints c
                JOIN users u ON u.id = c.user_id
                LEFT JOIN LATERAL (
                    SELECT cr.status, cr.reject_reason
                    FROM change_requests cr
                    WHERE cr.complaint_id = c.id AND cr.kind = 'REFUND'
                    ORDER BY cr.created_at DESC
                    LIMIT 1
                ) lcr ON TRUE
                WHERE {' AND '.join(clauses)}
                ORDER BY {order_sql}
                LIMIT :lim
                """
            ),
            params,
        ).mappings().all()
        has_more = len(rows) > lim
        page = rows[:lim]
        next_cursor = None
        if has_more and page:
            last_row = page[-1]
            next_cursor = _encode_cursor(last_row["sort_due_at"] if by_due else last_row["created_at"], last_row["id"])
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "number": int(r["number"]),
                    "user_id": str(r["user_id"]),
                    "user_name": r["user_name"],
                    "user_phone_masked": _mask_phone(r["user_phone"]),
                    "channel": r["channel"],
                    "reason": r["reason"],
                    "description": r["description"],
                    "status": r["status"],
                    "reply": r["reply"],
                    "refund_amount": int(r["refund_amount"]) if r["refund_amount"] is not None else None,
                    "scan_count": int(r["scan_count"]),
                    "due_at": r["due_at"].isoformat() if r["due_at"] else None,
                    "created_at": r["created_at"].isoformat(),
                    "closed_at": r["closed_at"].isoformat() if r["closed_at"] else None,
                    "admin_returned": bool(r["status"] == "OPEN" and r["latest_cr_status"] == "REJECTED"),
                    "admin_reject_reason": (
                        r["latest_cr_reject_reason"]
                        if r["status"] == "OPEN" and r["latest_cr_status"] == "REJECTED"
                        else None
                    ),
                }
                for r in page
            ],
            "next_cursor": next_cursor,
        }

    def get_admin_complaint(self, complaint_id: uuid.UUID) -> dict[str, Any]:
        c = self.db.execute(
            text(
                """
                SELECT c.*, u.full_name AS user_name, u.phone AS user_phone,
                       h.full_name AS handled_by_name
                FROM complaints c
                JOIN users u ON u.id = c.user_id
                LEFT JOIN users h ON h.id = c.handled_by
                WHERE c.id = :id
                """
            ),
            {"id": complaint_id},
        ).mappings().first()
        if not c:
            raise not_found("Khiếu nại")
        scans = self._get_complaint_scans_with_fares(complaint_id)
        total_refundable = sum(int(s["refundable"] or 0) for s in scans)

        # Các lượt cùng ngày của khách
        same_day_scans: list[dict[str, Any]] = []
        if scans:
            tz = ZoneInfo(get_settings().business_timezone)
            dates = sorted({s["scanned_at"].astimezone(tz).date() for s in scans if s.get("scanned_at")})
            rows = self.db.execute(
                text(
                    """
                    SELECT sl.id AS scan_log_id, sl.scanned_at, sl.tap, sl.method,
                           r.ref AS route_ref, v.fare, v.fare_rule, v.complaint_refunded
                    FROM scan_logs sl
                    LEFT JOIN v_ride_fares v ON v.scan_log_id = sl.id
                    LEFT JOIN trips t ON t.id = sl.trip_id
                    LEFT JOIN shifts sh ON sh.id = t.shift_id
                    LEFT JOIN routes r ON r.id = sh.route_id
                    WHERE sl.user_id = :uid
                      AND (sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ANY(:dates)
                    ORDER BY sl.scanned_at ASC
                    """
                ),
                {"uid": c["user_id"], "dates": dates},
            ).mappings().all()
            same_day_scans = [
                {
                    "scan_log_id": str(r["scan_log_id"]),
                    "scanned_at": r["scanned_at"].isoformat(),
                    "tap": r["tap"],
                    "method": r["method"],
                    "route_ref": r["route_ref"],
                    "fare": int(r["fare"] or 0),
                    "fare_rule": r["fare_rule"],
                    "complaint_refunded": int(r["complaint_refunded"] or 0),
                }
                for r in rows
            ]

        # Sự kiện POS liên quan
        scan_id_list = [s["scan_log_id"] for s in scans]
        pos_events = []
        if scan_id_list:
            ev_rows = self.db.execute(
                text(
                    """
                    SELECT event_id, kind AS event_type, seq, device_id, occurred_at, status, reject_code
                    FROM pos_events
                    WHERE event_id = ANY(:ids)
                       OR payload LIKE ANY(:patterns)
                    ORDER BY occurred_at ASC
                    LIMIT 20
                    """
                ),
                {"ids": scan_id_list, "patterns": [f"%{sid}%" for sid in scan_id_list]},
            ).mappings().all()
            pos_events = [
                {
                    "event_id": str(e["event_id"]),
                    "event_type": e["event_type"],
                    "seq": e["seq"],
                    "device_id": str(e["device_id"]),
                    "occurred_at": e["occurred_at"].isoformat() if e["occurred_at"] else None,
                    "status": e["status"],
                    "reject_code": e["reject_code"],
                }
                for e in ev_rows
            ]

        # Tổng hoàn trong 30 ngày gần nhất + pending
        refund_30d = int(
            self.db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(wt.amount), 0)
                    FROM wallet_transactions wt
                    JOIN wallets w ON w.id = wt.wallet_id
                    WHERE w.user_id = :uid
                      AND wt.type = 'COMPLAINT_REFUND'
                      AND wt.created_at >= now() - interval '30 days'
                    """
                ),
                {"uid": c["user_id"]},
            ).scalar_one()
        )
        limit_amt = self._get_policy_int("REFUND_APPROVAL_LIMIT", 100000)

        cr = self.db.execute(
            text(
                """
                SELECT cr.id, cr.status, cr.reject_reason, cr.reviewed_at, cr.after,
                       u.full_name AS reviewed_by_name
                FROM change_requests cr
                LEFT JOIN users u ON u.id = cr.reviewed_by
                WHERE cr.complaint_id = :cid AND cr.kind = 'REFUND'
                ORDER BY cr.created_at DESC
                LIMIT 1
                """
            ),
            {"cid": complaint_id},
        ).mappings().first()
        admin_returned = bool(c["status"] == "OPEN" and cr and cr["status"] == "REJECTED")

        referrals = self.db.execute(
            text(
                """
                SELECT op.id, op.route_id, r.ref AS route_ref, r.name AS route_name,
                       op.kind, op.note, op.status, op.created_at,
                       op.answer, op.answered_at, u.full_name AS answered_by_name
                FROM ops_referrals op
                JOIN routes r ON r.id = op.route_id
                LEFT JOIN users u ON u.id = op.answered_by
                WHERE op.complaint_id = :cid
                ORDER BY op.created_at DESC
                """
            ),
            {"cid": complaint_id},
        ).mappings().all()

        enriched_scans = []
        for s in scans:
            rc = self._recalculate_scan_readonly(s)
            enriched_scans.append(
                {
                    "scan_log_id": str(s["scan_log_id"]),
                    "scanned_at": s["scanned_at"].isoformat() if s.get("scanned_at") else None,
                    "method": s["method"],
                    "route_id": str(s["route_id"]) if s.get("route_id") else None,
                    "route_ref": s["route_ref"],
                    "route_name": s["route_name"],
                    "direction": s["direction"],
                    "stop_seq": int(s["stop_seq"]) if s.get("stop_seq") is not None else None,
                    "stop_name": s.get("stop_name"),
                    "exit_stop_seq": int(s["exit_stop_seq"]) if s.get("exit_stop_seq") is not None else None,
                    "exit_stop_name": s.get("exit_stop_name"),
                    "exit_scanned_at": s["exit_scanned_at"].isoformat() if s.get("exit_scanned_at") else None,
                    "original_fare": int(s["original_fare"] or 0),
                    "original_rule": s["original_rule"],
                    "fare": int(s["fare"] or 0),
                    "fare_rule": s["fare_rule"],
                    "complaint_refunded": int(s["complaint_refunded"] or 0),
                    "refundable": int(s["refundable"] or 0),
                    "gps_check": s["gps_check"],
                    "bus_distance_m": s["bus_distance_m"],
                    **rc,
                }
            )

        return {
            "id": str(c["id"]),
            "number": int(c["number"]),
            "user_id": str(c["user_id"]),
            "user_name": c["user_name"],
            "user_phone_masked": _mask_phone(c["user_phone"]),
            "channel": c["channel"],
            "reason": c["reason"],
            "description": c["description"],
            "status": c["status"],
            "reply": c["reply"],
            "refund_amount": int(c["refund_amount"]) if c["refund_amount"] is not None else None,
            "handled_by": str(c["handled_by"]) if c["handled_by"] else None,
            "handled_by_name": c["handled_by_name"],
            "due_at": c["due_at"].isoformat() if c["due_at"] else None,
            "created_at": c["created_at"].isoformat(),
            "closed_at": c["closed_at"].isoformat() if c["closed_at"] else None,
            "scans": enriched_scans,
            "attachments": list_attachments_map(self.db, ENTITY_COMPLAINT, [complaint_id])[complaint_id],
            "total_refundable": total_refundable,
            "same_day_scans": same_day_scans,
            "pos_events": pos_events,
            "refunded_30d": refund_30d,
            "refund_approval_limit": limit_amt,
            "admin_returned": admin_returned,
            "admin_reject_reason": cr["reject_reason"] if admin_returned else None,
            "referrals": [
                {
                    "id": str(rf["id"]),
                    "route_id": str(rf["route_id"]),
                    "route_ref": rf["route_ref"],
                    "route_name": rf["route_name"],
                    "kind": rf["kind"],
                    "note": rf["note"],
                    "status": rf["status"],
                    "created_at": rf["created_at"].isoformat(),
                    "answer": rf["answer"],
                    "answered_by_name": rf["answered_by_name"],
                    "answered_at": rf["answered_at"].isoformat() if rf["answered_at"] else None,
                }
                for rf in referrals
            ],
            "change_request": (
                {
                    "id": str(cr["id"]),
                    "status": cr["status"],
                    "reject_reason": cr["reject_reason"],
                    "reviewed_at": cr["reviewed_at"].isoformat() if cr["reviewed_at"] else None,
                    "reviewed_by_name": cr["reviewed_by_name"],
                    "refund_amount": (
                        int(cr["after"].get("refund_amount"))
                        if isinstance(cr["after"], dict) and cr["after"].get("refund_amount") is not None
                        else None
                    ),
                }
                if cr
                else None
            ),
        }

    def resolve_complaint(
        self,
        scope: DataScope,
        complaint_id: uuid.UUID,
        *,
        decision: str,
        refund_amount: int | None,
        reply: str | None,
    ) -> dict[str, Any]:
        c = self.db.execute(
            text("SELECT * FROM complaints WHERE id = :id FOR UPDATE"), {"id": complaint_id}
        ).mappings().first()
        if not c:
            raise not_found("Khiếu nại")
        if c["user_id"] == scope.user_id:
            raise ProblemException(
                status=403,
                code="SELF_ACTION_FORBIDDEN",
                title="Không được tự xử lý",
                detail="Không được tự xử lý khiếu nại của chính mình.",
            )
        if c["status"] != "OPEN":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Khiếu nại đã được xử lý",
                detail=f"Trạng thái hiện tại là {c['status']}.",
            )

        if decision == "REJECTED":
            clean_reply = (reply or "").strip()
            if not clean_reply:
                raise ProblemException(
                    status=422, code="VALIDATION_ERROR", title="Thiếu lý do từ chối", detail="Bắt buộc ghi lý do từ chối khiếu nại."
                )
            self.db.execute(
                text(
                    """
                    UPDATE complaints
                    SET status = 'REJECTED', reply = :reply, handled_by = :uid, closed_at = now()
                    WHERE id = :id
                    """
                ),
                {"id": complaint_id, "reply": clean_reply, "uid": scope.user_id},
            )
            self._notify(
                c["user_id"],
                "COMPLAINT_REJECTED",
                f"Khiếu nại #{c['number']} bị từ chối",
                clean_reply,
                {"complaint_id": str(complaint_id)},
            )
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="COMPLAINT_REJECT",
                entity="COMPLAINT",
                entity_id=complaint_id,
                reason=clean_reply,
            )
            self.db.commit()
            return self.get_admin_complaint(complaint_id)

        # decision == 'ACCEPTED'
        amt = int(refund_amount or 0)
        if amt <= 0:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Số tiền hoàn không hợp lệ", detail="Số tiền hoàn phải lớn hơn 0."
            )

        # KHÓA VÍ KHÁCH TRƯỚC khi kiểm tổng hoàn 30 ngày & ngưỡng (chống lách ngưỡng đồng thời)
        self._lock_wallet(c["user_id"])

        scans = self._get_complaint_scans_with_fares(complaint_id)
        total_refundable = sum(int(s["refundable"] or 0) for s in scans)
        if amt > total_refundable:
            raise ProblemException(
                status=422,
                code="REFUND_EXCEEDS_REMAINING",
                title="Vượt số tiền còn thu",
                detail=f"Số tiền hoàn ({amt:,}đ) vượt số còn được hoàn ({total_refundable:,}đ).",
            )

        refund_30d = int(
            self.db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(wt.amount), 0)
                    FROM wallet_transactions wt
                    JOIN wallets w ON w.id = wt.wallet_id
                    WHERE w.user_id = :uid
                      AND wt.type = 'COMPLAINT_REFUND'
                      AND wt.created_at >= now() - interval '30 days'
                    """
                ),
                {"uid": c["user_id"]},
            ).scalar_one()
        )
        pending_30d = int(
            self.db.execute(
                text(
                    """
                    SELECT COALESCE(SUM((cr.after->>'refund_amount')::integer), 0)
                    FROM change_requests cr
                    JOIN complaints cp ON cp.id = cr.complaint_id
                    WHERE cp.user_id = :uid
                      AND cr.kind = 'REFUND'
                      AND cr.status = 'PENDING'
                    """
                ),
                {"uid": c["user_id"]},
            ).scalar_one()
        )
        limit_amt = self._get_policy_int("REFUND_APPROVAL_LIMIT", 100000)

        clean_reply = (reply or "").strip() or None
        if refund_30d + pending_30d + amt > limit_amt:
            # Vượt ngưỡng -> WAITING_ADMIN, CHƯA ghi sổ cái!
            cr_id = uuid.uuid4()
            self.db.execute(
                text(
                    """
                    INSERT INTO change_requests
                        (id, kind, complaint_id, target_key, before, after, reason, created_by, status)
                    VALUES (:id, 'REFUND', :cid, :tkey,
                            CAST(:before AS jsonb), CAST(:after AS jsonb),
                            :reason, :uid, 'PENDING')
                    """
                ),
                {
                    "id": cr_id,
                    "cid": complaint_id,
                    "tkey": f"complaint:{complaint_id}",
                    "before": json.dumps(
                        {"refunded_30d": refund_30d, "pending_30d": pending_30d, "limit": limit_amt},
                        ensure_ascii=False,
                    ),
                    "after": json.dumps(
                        {"complaint_id": str(complaint_id), "complaint_number": int(c["number"]), "refund_amount": amt},
                        ensure_ascii=False,
                    ),
                    "reason": clean_reply or f"Hoàn tiền khiếu nại #{c['number']} vượt ngưỡng 30 ngày",
                    "uid": scope.user_id,
                },
            )
            self.db.execute(
                text(
                    """
                    UPDATE complaints
                    SET status = 'WAITING_ADMIN', refund_amount = :amt, reply = :reply, handled_by = :uid
                    WHERE id = :id
                    """
                ),
                {"id": complaint_id, "amt": amt, "reply": clean_reply, "uid": scope.user_id},
            )
            self._notify(
                c["user_id"],
                "COMPLAINT_WAITING_ADMIN",
                f"Khiếu nại #{c['number']} đang chờ Admin duyệt hoàn tiền",
                f"Khoản hoàn {amt:,}đ vượt ngưỡng duyệt tự động nên đang chờ Admin xác nhận.",
                {"complaint_id": str(complaint_id), "refund_amount": amt},
            )
            write_audit_log(
                self.db,
                actor_id=scope.user_id,
                action="COMPLAINT_ESCALATE_ADMIN",
                entity="COMPLAINT",
                entity_id=complaint_id,
                after={"refund_amount": amt, "refunded_30d": refund_30d, "pending_30d": pending_30d, "limit": limit_amt},
                reason=clean_reply,
                reference=str(cr_id),
            )
            self.db.commit()
            return self.get_admin_complaint(complaint_id)

        # Dưới ngưỡng -> hoàn ngay
        self._post_complaint_refund_in_tx(
            complaint_id=complaint_id,
            user_id=c["user_id"],
            refund_amount=amt,
            scans=scans,
            actor_id=scope.user_id,
        )
        self.db.execute(
            text(
                """
                UPDATE complaints
                SET status = 'ACCEPTED', refund_amount = :amt, reply = :reply, handled_by = :uid, closed_at = now()
                WHERE id = :id
                """
            ),
            {"id": complaint_id, "amt": amt, "reply": clean_reply, "uid": scope.user_id},
        )
        self._notify(
            c["user_id"],
            "COMPLAINT_ACCEPTED",
            f"Khiếu nại #{c['number']} đã được hoàn tiền",
            f"Đã hoàn {amt:,}đ vào ví của bạn (trừ vào nợ trước nếu có).",
            {"complaint_id": str(complaint_id), "refund_amount": amt},
        )
        self.db.commit()
        return self.get_admin_complaint(complaint_id)

    # ---------- B5: Ops Referrals (Chuyển Khai thác) ----------
    @staticmethod
    def _serialize_ops_referral(r: Any) -> dict[str, Any]:
        """KHÔNG bao giờ trả mã khách, tên khách, số điện thoại, lượt đi hay số tiền cho Khai thác."""
        return {
            "id": str(r["id"]),
            "complaint_number": int(r["complaint_number"]),
            "route_id": str(r["route_id"]),
            "route_ref": r["route_ref"],
            "route_name": r["route_name"],
            "kind": r["kind"],
            "note": r["note"],
            "status": r["status"],
            "created_at": r["created_at"].isoformat(),
            "answer": r["answer"],
            "answered_by_name": r.get("answered_by_name"),
            "answered_at": r["answered_at"].isoformat() if r.get("answered_at") else None,
        }

    def create_ops_referral(
        self,
        scope: DataScope,
        complaint_id: uuid.UUID,
        *,
        route_id: uuid.UUID,
        kind: str,
        note: str,
    ) -> dict[str, Any]:
        import re as _re

        clean_note = (note or "").strip()
        if not clean_note:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu ghi chú", detail="Bắt buộc nhập ghi chú gửi Khai thác."
            )
        if _re.search(r"\d{9,}", clean_note) or _re.search(r"\d(?:[ .\-]?\d){8,}", clean_note):
            raise ProblemException(
                status=422,
                code="PERSONAL_DATA_NOT_ALLOWED",
                title="Không được ghi dữ liệu cá nhân",
                detail="Ghi chú chuyển Khai thác không được chứa số điện thoại, CCCD hoặc dãy từ 9 chữ số trở lên.",
            )
        comp = self.db.execute(
            text("SELECT id, number, status FROM complaints WHERE id = :id FOR UPDATE"),
            {"id": complaint_id},
        ).mappings().first()
        if not comp:
            raise not_found("Khiếu nại")
        if comp["status"] != "OPEN":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Không thể chuyển Khai thác",
                detail="Chỉ chuyển Khai thác cho khiếu nại đang mở (OPEN).",
            )
        route = self.db.execute(
            text("SELECT id, ref, name FROM routes WHERE id = :id"),
            {"id": route_id},
        ).mappings().first()
        if not route:
            raise not_found("Tuyến xe")
        scan_routes = {
            r[0]
            for r in self.db.execute(
                text(
                    """
                    SELECT DISTINCT sh.route_id
                    FROM complaint_scans cs
                    JOIN scan_logs sl ON sl.id = cs.scan_log_id
                    JOIN trips t ON t.id = sl.trip_id
                    JOIN shifts sh ON sh.id = t.shift_id
                    WHERE cs.complaint_id = :cid AND sh.route_id IS NOT NULL
                    """
                ),
                {"cid": complaint_id},
            ).all()
        }
        if scan_routes and route_id not in scan_routes:
            raise ProblemException(
                status=422,
                code="VALIDATION_ERROR",
                title="Tuyến không thuộc khiếu nại",
                detail="Tuyến chuyển Khai thác phải thuộc các lượt trong khiếu nại này.",
            )

        ref_id = uuid.uuid4()
        try:
            self.db.execute(
                text(
                    """
                    INSERT INTO ops_referrals (id, complaint_id, route_id, kind, note, status, created_by)
                    VALUES (:id, :cid, :rid, :kind, :note, 'OPEN', :uid)
                    """
                ),
                {
                    "id": ref_id,
                    "cid": complaint_id,
                    "rid": route_id,
                    "kind": kind,
                    "note": clean_note,
                    "uid": scope.user_id,
                },
            )
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise ProblemException(
                status=409,
                code="REFERRAL_EXISTS",
                title="Đã có yêu cầu chuyển Khai thác",
                detail="Khiếu nại này đang có một yêu cầu chuyển Khai thác chờ trả lời.",
            ) from exc

        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="OPS_REFERRAL_CREATE",
            entity="OPS_REFERRAL",
            entity_id=ref_id,
            after={"complaint_number": int(comp["number"]), "route_id": str(route_id), "kind": kind},
            reference=str(complaint_id),
        )
        self.db.commit()
        row = self.db.execute(
            text(
                """
                SELECT op.*, c.number AS complaint_number, r.ref AS route_ref, r.name AS route_name,
                       u.full_name AS answered_by_name
                FROM ops_referrals op
                JOIN complaints c ON c.id = op.complaint_id
                JOIN routes r ON r.id = op.route_id
                LEFT JOIN users u ON u.id = op.answered_by
                WHERE op.id = :id
                """
            ),
            {"id": ref_id},
        ).mappings().one()
        return self._serialize_ops_referral(dict(row))

    def list_ops_referrals(
        self, *, status: str | None = None, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        clauses = ["1=1"]
        lim = min(max(limit, 1), 100)
        params: dict[str, Any] = {"lim": lim + 1}
        if status:
            clauses.append("op.status = :st")
            params["st"] = status
        if cursor:
            clauses.append("(op.created_at, op.id) < (:c_at, :c_id)")
            params["c_at"], params["c_id"] = _decode_cursor(cursor)
        rows = self.db.execute(
            text(
                f"""
                SELECT op.*, c.number AS complaint_number, r.ref AS route_ref, r.name AS route_name,
                       u.full_name AS answered_by_name
                FROM ops_referrals op
                JOIN complaints c ON c.id = op.complaint_id
                JOIN routes r ON r.id = op.route_id
                LEFT JOIN users u ON u.id = op.answered_by
                WHERE {' AND '.join(clauses)}
                ORDER BY op.created_at DESC, op.id DESC
                LIMIT :lim
                """
            ),
            params,
        ).mappings().all()
        has_more = len(rows) > lim
        page = rows[:lim]
        return {
            "items": [self._serialize_ops_referral(dict(r)) for r in page],
            "next_cursor": _encode_cursor(page[-1]["created_at"], page[-1]["id"]) if has_more and page else None,
        }

    def answer_ops_referral(
        self, scope: DataScope, referral_id: uuid.UUID, *, answer: str
    ) -> dict[str, Any]:
        clean = (answer or "").strip()
        if not clean:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu câu trả lời", detail="Bắt buộc nhập nội dung trả lời."
            )
        row = self.db.execute(
            text(
                """
                SELECT op.*, c.number AS complaint_number, r.ref AS route_ref, r.name AS route_name
                FROM ops_referrals op
                JOIN complaints c ON c.id = op.complaint_id
                JOIN routes r ON r.id = op.route_id
                WHERE op.id = :id
                FOR UPDATE OF op
                """
            ),
            {"id": referral_id},
        ).mappings().first()
        if not row:
            raise not_found("Yêu cầu chuyển Khai thác")
        if row["status"] != "OPEN":
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Đã trả lời",
                detail="Yêu cầu chuyển Khai thác này chỉ được trả lời một lần.",
            )
        self.db.execute(
            text(
                """
                UPDATE ops_referrals
                SET status = 'ANSWERED', answer = :ans, answered_by = :uid, answered_at = now()
                WHERE id = :id
                """
            ),
            {"id": referral_id, "ans": clean, "uid": scope.user_id},
        )
        self._notify(
            row["created_by"],
            "OPS_REFERRAL_ANSWERED",
            f"Khai thác đã trả lời khiếu nại #{row['complaint_number']}",
            clean,
            {"referral_id": str(referral_id), "complaint_id": str(row["complaint_id"]), "audience": "CENTER_CARE"},
        )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="OPS_REFERRAL_ANSWER",
            entity="OPS_REFERRAL",
            entity_id=referral_id,
            after={"status": "ANSWERED", "complaint_number": int(row["complaint_number"])},
            reference=str(referral_id),
        )
        self.db.commit()
        updated = self.db.execute(
            text(
                """
                SELECT op.*, c.number AS complaint_number, r.ref AS route_ref, r.name AS route_name,
                       u.full_name AS answered_by_name
                FROM ops_referrals op
                JOIN complaints c ON c.id = op.complaint_id
                JOIN routes r ON r.id = op.route_id
                LEFT JOIN users u ON u.id = op.answered_by
                WHERE op.id = :id
                """
            ),
            {"id": referral_id},
        ).mappings().one()
        return self._serialize_ops_referral(dict(updated))

    # ---------- Lịch sử phiên bản bảng giá & tuyến (BUG-038) ----------
    def list_fare_group_versions(self, fare_group_id: uuid.UUID) -> dict[str, Any]:
        fg = self.db.execute(
            text("SELECT id, name FROM fare_groups WHERE id = :id"),
            {"id": fare_group_id},
        ).mappings().first()
        if not fg:
            raise not_found("Nhóm giá")
        today = _today_vn()
        prices = self.db.execute(
            text(
                """
                SELECT id, base_fare, valid_from, valid_to
                FROM fare_group_prices
                WHERE fare_group_id = :id
                ORDER BY valid_from DESC, id DESC
                """
            ),
            {"id": fare_group_id},
        ).mappings().all()
        bands = self.db.execute(
            text(
                """
                SELECT id, from_stops, to_stops, fare, valid_from, valid_to
                FROM fare_stop_bands
                WHERE fare_group_id = :id
                ORDER BY valid_from DESC, from_stops ASC
                """
            ),
            {"id": fare_group_id},
        ).mappings().all()

        def _state(vf: date, vt: date | None) -> str:
            if vf > today:
                return "UPCOMING"
            if vt is not None and vt < today:
                return "EXPIRED"
            return "ACTIVE"

        items: list[dict[str, Any]] = []
        for p in prices:
            vf = p["valid_from"]
            vt = p["valid_to"]
            matched_bands = [
                {
                    "from_stops": int(b["from_stops"]),
                    "to_stops": int(b["to_stops"]) if b["to_stops"] is not None else None,
                    "fare": int(b["fare"]),
                }
                for b in bands
                if b["valid_from"] <= vf and (b["valid_to"] is None or b["valid_to"] >= vf)
            ]
            items.append(
                {
                    "id": str(p["id"]),
                    "base_fare": int(p["base_fare"]),
                    "valid_from": vf.isoformat(),
                    "valid_to": vt.isoformat() if vt else None,
                    "status": _state(vf, vt),
                    "stop_bands": matched_bands,
                }
            )
        return {"fare_group_id": str(fg["id"]), "name": fg["name"], "items": items}

    def list_route_versions(self, route_id: uuid.UUID) -> dict[str, Any]:
        route = self.db.execute(
            text("SELECT id, ref, name FROM routes WHERE id = :id"),
            {"id": route_id},
        ).mappings().first()
        if not route:
            raise not_found("Tuyến xe")
        today = _today_vn()
        rows = self.db.execute(
            text(
                """
                SELECT rv.id, rv.name, rv.fare_group_id, fg.name AS fare_group_name,
                       rv.fare_mode, rv.exit_methods, rv.valid_from, rv.valid_to
                FROM route_versions rv
                LEFT JOIN fare_groups fg ON fg.id = rv.fare_group_id
                WHERE rv.route_id = :id
                ORDER BY rv.valid_from DESC, rv.id DESC
                """
            ),
            {"id": route_id},
        ).mappings().all()

        def _state(vf: date, vt: date | None) -> str:
            if vf > today:
                return "UPCOMING"
            if vt is not None and vt < today:
                return "EXPIRED"
            return "ACTIVE"

        return {
            "route_id": str(route["id"]),
            "ref": route["ref"],
            "name": route["name"],
            "items": [
                {
                    "id": str(r["id"]),
                    "name": r["name"] or route["name"],
                    "fare_group_id": str(r["fare_group_id"]) if r["fare_group_id"] else None,
                    "fare_group_name": r["fare_group_name"],
                    "fare_mode": r["fare_mode"],
                    "exit_methods": r["exit_methods"],
                    "valid_from": r["valid_from"].isoformat(),
                    "valid_to": r["valid_to"].isoformat() if r["valid_to"] else None,
                    "status": _state(r["valid_from"], r["valid_to"]),
                }
                for r in rows
            ],
        }

    # ---------- Danh sách thông báo thay đổi đã gửi (BUG-039) ----------
    def list_change_notices(
        self,
        *,
        kind: str | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        lim = min(max(limit, 1), 100)
        clauses = ["cr.status = 'APPROVED'", "(cr.notice IS NOT NULL OR cr.reminded_at IS NOT NULL OR cr.kind IN ('FARE', 'POLICY', 'ROUTE', 'COMPANY'))"]
        params: dict[str, Any] = {"lim": lim + 1}
        if kind:
            clauses.append("cr.kind = :kind")
            params["kind"] = kind
        if cursor:
            clauses.append("(COALESCE(cr.reviewed_at, cr.created_at), cr.id) < (:c_at, :c_id)")
            params["c_at"], params["c_id"] = _decode_cursor(cursor)
        rows = self.db.execute(
            text(
                f"""
                SELECT cr.id, cr.kind, cr.target_key, cr.reason, cr.decision_no,
                       cr.effective_from, cr.status, cr.notice, cr.reminded_at,
                       cr.reviewed_at, cr.created_at,
                       u.full_name AS reviewed_by_name,
                       COALESCE(n.cnt, 0) AS notification_count,
                       n.last_sent_at
                FROM change_requests cr
                LEFT JOIN users u ON u.id = cr.reviewed_by
                LEFT JOIN LATERAL (
                    SELECT COUNT(*) AS cnt, MAX(created_at) AS last_sent_at
                    FROM notifications
                    WHERE data->>'change_request_id' = cr.id::text
                ) n ON TRUE
                WHERE {' AND '.join(clauses)}
                ORDER BY COALESCE(cr.reviewed_at, cr.created_at) DESC, cr.id DESC
                LIMIT :lim
                """
            ),
            params,
        ).mappings().all()
        has_more = len(rows) > lim
        items = rows[:lim]
        next_cursor = (
            _encode_cursor(items[-1]["reviewed_at"] or items[-1]["created_at"], items[-1]["id"])
            if has_more and items
            else None
        )
        return {
            "items": [
                {
                    "change_request_id": str(r["id"]),
                    "kind": r["kind"],
                    "target_key": r["target_key"],
                    "reason": r["reason"],
                    "decision_no": r["decision_no"],
                    "effective_from": r["effective_from"].isoformat() if r["effective_from"] else None,
                    "status": r["status"],
                    "notice": r["notice"],
                    "reminded_at": r["reminded_at"].isoformat() if r["reminded_at"] else None,
                    "reviewed_at": r["reviewed_at"].isoformat() if r["reviewed_at"] else None,
                    "reviewed_by_name": r["reviewed_by_name"],
                    "notification_count": int(r["notification_count"]),
                    "last_sent_at": r["last_sent_at"].isoformat() if r["last_sent_at"] else None,
                }
                for r in items
            ],
            "next_cursor": next_cursor,
        }
