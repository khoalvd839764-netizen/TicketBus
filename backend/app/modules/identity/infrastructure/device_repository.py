from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.versioning import next_revoke_version

from app.core.security import DataScope


class DeviceRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ---------- Challenges ----------
    def create_challenge(
        self,
        *,
        challenge_id: uuid.UUID,
        user_id: uuid.UUID | None,
        client: str,
        public_key_hash: bytes,
        nonce: str,
        expires_at: datetime,
    ) -> None:
        self.db.execute(
            text(
                """
                INSERT INTO device_challenges (id, user_id, client, public_key_hash, nonce, expires_at)
                VALUES (:id, :user_id, :client, :pk_hash, :nonce, :expires_at)
                """
            ),
            {
                "id": challenge_id,
                "user_id": user_id,
                "client": client,
                "pk_hash": public_key_hash,
                "nonce": nonce,
                "expires_at": expires_at,
            },
        )

    def consume_challenge(
        self,
        *,
        challenge_id: uuid.UUID,
        client: str,
        public_key_hash: bytes,
        user_id: uuid.UUID | None = None,
    ) -> str | None:
        """Đánh dấu nonce đã dùng nguyên tử (một lần duy nhất, đúng khóa, còn hạn)."""
        where_user = "AND user_id = :uid" if user_id is not None else "AND user_id IS NULL"
        params: dict[str, Any] = {
            "id": challenge_id,
            "client": client,
            "pk_hash": public_key_hash,
        }
        if user_id is not None:
            params["uid"] = user_id
        row = self.db.execute(
            text(
                f"""
                UPDATE device_challenges
                SET used_at = now()
                WHERE id = :id
                  AND client = :client
                  AND public_key_hash = :pk_hash
                  {where_user}
                  AND used_at IS NULL
                  AND expires_at > now()
                RETURNING nonce
                """
            ),
            params,
        ).first()
        return str(row[0]) if row else None

    # ---------- Devices ----------
    def get_by_public_key_and_kinds(self, public_key_der: bytes, kinds: list[str]) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT d.*, tc.name AS company_name,
                           u.full_name AS last_user_name,
                           ap.full_name AS approved_by_name,
                           COALESCE(
                               d.clock_offset_ms,
                               (SELECT s.clock_offset_ms FROM shifts s
                                WHERE s.device_id = d.id ORDER BY s.opened_at DESC LIMIT 1)
                           ) AS effective_clock_offset_ms
                    FROM devices d
                    LEFT JOIN transport_companies tc ON tc.id = d.company_id
                    LEFT JOIN users u ON u.id = d.enrolled_by_user_id
                    LEFT JOIN users ap ON ap.id = d.approved_by
                    WHERE d.public_key = :pk AND d.kind = ANY(:kinds)
                    ORDER BY d.status = 'REVOKED', d.enrolled_at DESC
                    LIMIT 1
                    """
                ),
                {"pk": public_key_der, "kinds": kinds},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_by_id_raw(self, device_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT d.*, tc.name AS company_name,
                           COALESCE(
                               (SELECT u2.full_name FROM sessions s2 JOIN users u2 ON u2.id = s2.user_id
                                WHERE s2.device_id = d.id ORDER BY s2.last_seen_at DESC LIMIT 1),
                               u.full_name
                           ) AS last_user_name,
                           ap.full_name AS approved_by_name,
                           GREATEST(d.last_used_at, d.status_reported_at,
                                    (SELECT max(s3.last_seen_at) FROM sessions s3 WHERE s3.device_id = d.id)
                           ) AS last_contact_at,
                           COALESCE(
                               d.clock_offset_ms,
                               (SELECT s4.clock_offset_ms FROM shifts s4
                                WHERE s4.device_id = d.id ORDER BY s4.opened_at DESC LIMIT 1)
                           ) AS effective_clock_offset_ms
                    FROM devices d
                    LEFT JOIN transport_companies tc ON tc.id = d.company_id
                    LEFT JOIN users u ON u.id = d.enrolled_by_user_id
                    LEFT JOIN users ap ON ap.id = d.approved_by
                    WHERE d.id = :id
                    """
                ),
                {"id": device_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_server_blacklist_version(self) -> int:
        return int(self.db.execute(text("SELECT COALESCE(MAX(version), 0) FROM blacklist")).scalar_one())

    def get_active_passenger_device(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT * FROM devices
                    WHERE user_id = :uid AND kind = 'PASSENGER_PHONE' AND status = 'ACTIVE'
                    LIMIT 1
                    """
                ),
                {"uid": user_id},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def suspend_device(
        self,
        *,
        device_id: uuid.UUID,
        reason: str,
        actor_id: uuid.UUID,
    ) -> dict[str, Any] | None:
        self.db.execute(text("SELECT 1 FROM devices WHERE id = :id FOR UPDATE"), {"id": device_id})
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE devices
                    SET status = 'SUSPENDED',
                        suspended_at = now(),
                        decision_note = :reason
                    WHERE id = :id AND status = 'ACTIVE'
                    RETURNING *
                    """
                ),
                {"id": device_id, "reason": reason},
            )
            .mappings()
            .first()
        )
        if row:
            self.db.execute(
                text(
                    """
                    UPDATE sessions
                    SET revoked_at = now(), revoked_by = :actor
                    WHERE device_id = :did AND revoked_at IS NULL
                    """
                ),
                {"did": device_id, "actor": actor_id},
            )
        return dict(row) if row else None

    def unsuspend_device(
        self,
        *,
        device_id: uuid.UUID,
        reason: str,
    ) -> dict[str, Any] | None:
        self.db.execute(text("SELECT 1 FROM devices WHERE id = :id FOR UPDATE"), {"id": device_id})
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE devices
                    SET status = 'ACTIVE',
                        suspended_at = NULL,
                        decision_note = :reason
                    WHERE id = :id AND status = 'SUSPENDED'
                    RETURNING *
                    """
                ),
                {"id": device_id, "reason": reason},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def revoke_device(
        self,
        *,
        device_id: uuid.UUID,
        reason: str,
        actor_id: uuid.UUID | None = None,
    ) -> dict[str, Any] | None:
        # Khóa máy trước, khóa cấp số sau (cùng thứ tự với đóng ca cưỡng bức)
        self.db.execute(text("SELECT 1 FROM devices WHERE id = :id FOR UPDATE"), {"id": device_id})
        rev_ver = next_revoke_version(self.db)
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE devices
                    SET status = 'REVOKED',
                        revoked_at = now(),
                        decision_note = :reason,
                        revoke_version = :rev_ver
                    WHERE id = :id AND status <> 'REVOKED'
                    RETURNING *
                    """
                ),
                {"id": device_id, "reason": reason, "rev_ver": rev_ver},
            )
            .mappings()
            .first()
        )
        if row:
            self.db.execute(
                text(
                    """
                    UPDATE sessions
                    SET revoked_at = now(), revoked_by = :actor
                    WHERE device_id = :did AND revoked_at IS NULL
                    """
                ),
                {"did": device_id, "actor": actor_id},
            )
        return dict(row) if row else None

    def insert_passenger_device(
        self,
        *,
        device_id: uuid.UUID,
        user_id: uuid.UUID,
        name: str,
        public_key_der: bytes,
        cert_expires_at: datetime,
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    INSERT INTO devices (
                        id, kind, name, status, user_id, public_key,
                        cert_expires_at, enrolled_at, last_used_at
                    )
                    VALUES (
                        :id, 'PASSENGER_PHONE', :name, 'ACTIVE', :uid, :pk,
                        :cert_exp, now(), now()
                    )
                    RETURNING *
                    """
                ),
                {
                    "id": device_id,
                    "name": name,
                    "uid": user_id,
                    "pk": public_key_der,
                    "cert_exp": cert_expires_at,
                },
            )
            .mappings()
            .first()
        )
        assert row is not None
        return dict(row)

    def insert_pos_device(
        self,
        *,
        device_id: uuid.UUID,
        kind: str,
        name: str | None,
        status: str,
        company_id: uuid.UUID,
        public_key_der: bytes,
        pairing_code: str,
        attached_to: str | None,
        enrolled_by_user_id: uuid.UUID,
        enrollment_expires_at: datetime | None,
        approved_by: uuid.UUID | None = None,
        approved_at: datetime | None = None,
        hmac_key_enc: bytes | None = None,
        cert_expires_at: datetime | None = None,
    ) -> dict[str, Any]:
        row = (
            self.db.execute(
                text(
                    """
                    INSERT INTO devices (
                        id, kind, name, status, company_id, public_key,
                        pairing_code, attached_to, enrolled_by_user_id,
                        enrollment_expires_at, approved_by, approved_at,
                        hmac_key_enc, cert_expires_at, enrolled_at
                    )
                    VALUES (
                        :id, :kind, :name, :status, :cid, :pk,
                        :pairing_code, :attached_to, :enrolled_by,
                        :enr_exp, :approved_by, :approved_at,
                        :hmac_enc, :cert_exp, now()
                    )
                    RETURNING *
                    """
                ),
                {
                    "id": device_id,
                    "kind": kind,
                    "name": name,
                    "status": status,
                    "cid": company_id,
                    "pk": public_key_der,
                    "pairing_code": pairing_code,
                    "attached_to": attached_to,
                    "enrolled_by": enrolled_by_user_id,
                    "enr_exp": enrollment_expires_at,
                    "approved_by": approved_by,
                    "approved_at": approved_at,
                    "hmac_enc": hmac_key_enc,
                    "cert_exp": cert_expires_at,
                },
            )
            .mappings()
            .first()
        )
        assert row is not None
        return dict(row)

    def approve_device(
        self,
        *,
        device_id: uuid.UUID,
        from_statuses: list[str],
        name: str,
        approved_by: uuid.UUID,
        hmac_key_enc: bytes,
        cert_expires_at: datetime,
        emergency_reason: str | None,
        enrollment_expires_at: datetime | None,
        allow_expired: bool = False,
    ) -> dict[str, Any] | None:
        """`enrollment_expires_at`: hạn để máy claim; None = không claim được, phải đăng nhập."""
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE devices
                    SET status = 'ACTIVE',
                        name = :name,
                        approved_by = :by,
                        approved_at = now(),
                        hmac_key_enc = :hmac_enc,
                        cert_expires_at = :cert_exp,
                        approved_in_emergency = :is_emg,
                        decision_note = :note,
                        enrollment_expires_at = :enr_exp,
                        enrollment_claimed_at = NULL
                    WHERE id = :id AND status = ANY(:from_statuses)
                      AND (:allow_expired OR status <> 'PENDING'
                           OR enrollment_expires_at IS NULL OR enrollment_expires_at > now())
                    RETURNING *
                    """
                ),
                {
                    "id": device_id,
                    "from_statuses": from_statuses,
                    "name": name,
                    "by": approved_by,
                    "hmac_enc": hmac_key_enc,
                    "cert_exp": cert_expires_at,
                    "is_emg": bool(emergency_reason),
                    "note": emergency_reason,
                    "enr_exp": enrollment_expires_at,
                    "allow_expired": allow_expired,
                },
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def renew_enrollment(self, *, device_id: uuid.UUID, user_id: uuid.UUID, expires_at: datetime) -> None:
        """Yêu cầu quá hạn: dùng lại đúng dòng cũ, không sinh trùng."""
        self.db.execute(
            text(
                """
                UPDATE devices
                SET enrolled_by_user_id = :uid, enrollment_expires_at = :exp,
                    enrollment_claimed_at = NULL, enrolled_at = now()
                WHERE id = :id AND status = 'PENDING'
                """
            ),
            {"id": device_id, "uid": user_id, "exp": expires_at},
        )

    def set_enrolling_user(self, *, device_id: uuid.UUID, user_id: uuid.UUID) -> None:
        self.db.execute(
            text("UPDATE devices SET enrolled_by_user_id = :uid WHERE id = :id AND status = 'PENDING'"),
            {"id": device_id, "uid": user_id},
        )

    def close_claim(self, device_id: uuid.UUID) -> None:
        """Đã đăng nhập bằng mật khẩu thì yêu cầu cũ không claim thêm token được."""
        self.db.execute(
            text("UPDATE devices SET enrollment_claimed_at = COALESCE(enrollment_claimed_at, now()) WHERE id = :id"),
            {"id": device_id},
        )

    def rename_device(self, device_id: uuid.UUID, name: str) -> None:
        self.db.execute(text("UPDATE devices SET name = :name WHERE id = :id"), {"id": device_id, "name": name})

    def set_device_kind(self, device_id: uuid.UUID, kind: str) -> None:
        self.db.execute(text("UPDATE devices SET kind = :k WHERE id = :id"), {"id": device_id, "k": kind})

    def set_vehicle_plate(self, device_id: uuid.UUID, plate: str) -> None:
        self.db.execute(text("UPDATE devices SET vehicle_plate = :p WHERE id = :id"), {"id": device_id, "p": plate})

    def get_vehicle_status(self, company_id: uuid.UUID, plate: str) -> str | None:
        return self.db.execute(
            text("SELECT status FROM vehicles WHERE company_id = :cid AND plate = :p"),
            {"cid": company_id, "p": plate},
        ).scalar_one_or_none()

    def list_active_vehicle_plates(self, company_id: uuid.UUID) -> list[dict[str, Any]]:
        """Xe đang hoạt động của đơn vị, kèm xe nào đã có đầu đọc (khung P1)."""
        rows = self.db.execute(
            text(
                """
                SELECT v.plate, EXISTS (
                    SELECT 1 FROM devices d
                    WHERE d.kind = 'EXIT_READER' AND d.status = 'ACTIVE' AND d.vehicle_plate = v.plate
                ) AS has_exit_reader
                FROM vehicles v
                WHERE v.company_id = :cid AND v.status = 'ACTIVE'
                ORDER BY v.plate
                """
            ),
            {"cid": company_id},
        ).mappings()
        return [{"plate": str(r["plate"]), "has_exit_reader": bool(r["has_exit_reader"])} for r in rows]

    def set_cert_expiry(self, device_id: uuid.UUID, expires_at: datetime) -> None:
        self.db.execute(
            text("UPDATE devices SET cert_expires_at = :exp WHERE id = :id"),
            {"id": device_id, "exp": expires_at},
        )

    def reject_device(
        self,
        *,
        device_id: uuid.UUID,
        rejected_by: uuid.UUID,
        reason: str,
    ) -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE devices
                    SET status = 'REJECTED',
                        approved_by = :by,
                        approved_at = now(),
                        decision_note = :reason
                    WHERE id = :id AND status = 'PENDING'
                    RETURNING *
                    """
                ),
                {"id": device_id, "by": rejected_by, "reason": reason},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def claim_enrollment_once(self, *, device_id: uuid.UUID, public_key_der: bytes) -> dict[str, Any] | None:
        """Nguyên tử: hai request claim đồng thời thì chỉ đúng MỘT request nhận được dòng này."""
        row = (
            self.db.execute(
                text(
                    """
                    UPDATE devices
                    SET enrollment_claimed_at = now(),
                        last_used_at = now()
                    WHERE id = :id
                      AND public_key = :pk
                      AND status = 'ACTIVE'
                      AND enrollment_claimed_at IS NULL
                      AND enrollment_expires_at > now()
                    RETURNING *
                    """
                ),
                {"id": device_id, "pk": public_key_der},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def save_status(
        self,
        device_id: uuid.UUID | None,
        app_version: str,
        battery_pct: int | None,
        pending_count: int,
        *,
        blacklist_version: int | None = None,
        clock_offset_ms: int | None = None,
    ) -> None:
        self.db.execute(
            text(
                """
                UPDATE devices
                SET status_reported_at = now(),
                    app_version = :v,
                    battery_pct = :b,
                    pending_count = :p,
                    blacklist_version = COALESCE(:bv, blacklist_version),
                    clock_offset_ms = COALESCE(:co, clock_offset_ms)
                WHERE id = :id
                """
            ),
            {
                "id": device_id,
                "v": app_version,
                "b": battery_pct,
                "p": pending_count,
                "bv": blacklist_version,
                "co": clock_offset_ms,
            },
        )

    def list_device_history(self, device_id: uuid.UUID, *, limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
        rows = (
            self.db.execute(
                text(
                    """
                    SELECT a.id, a.at, a.action, a.reason, a.reference,
                           a.before AS before_data, a.after AS after_data,
                           actor.full_name AS actor_name
                    FROM audit_logs a
                    LEFT JOIN users actor ON actor.id = a.actor_id
                    WHERE a.entity = 'devices'
                      AND a.entity_id = :did
                      AND a.action IN (
                          'DEVICE_PREPARE',
                          'DEVICE_ENROLL_PENDING',
                          'DEVICE_APPROVE',
                          'DEVICE_APPROVE_EMERGENCY',
                          'DEVICE_REJECT',
                          'DEVICE_SUSPEND',
                          'DEVICE_UNSUSPEND',
                          'DEVICE_REVOKE',
                          'DEVICE_ASSIGN_VEHICLE'
                      )
                    ORDER BY a.at DESC, a.id DESC
                    LIMIT :lim OFFSET :off
                    """
                ),
                {"did": device_id, "lim": limit, "off": offset},
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def touch_device_used(self, device_id: uuid.UUID) -> None:
        self.db.execute(
            text("UPDATE devices SET last_used_at = now() WHERE id = :id"),
            {"id": device_id},
        )

    def get_today_shift_for_user(self, user_id: uuid.UUID, role: str = "CREW") -> dict[str, Any] | None:
        row = (
            self.db.execute(
                text(
                    """
                    SELECT sa.id, sa.start_at, sa.counter_location, r.ref AS route_ref
                    FROM shift_assignments sa
                    LEFT JOIN routes r ON r.id = sa.route_id
                    WHERE sa.user_id = :uid
                      AND sa.role = :role
                      AND sa.work_date = CURRENT_DATE
                      AND sa.status IN ('PUBLISHED', 'OPEN')
                    ORDER BY sa.start_at ASC
                    LIMIT 1
                    """
                ),
                {"uid": user_id, "role": role},
            )
            .mappings()
            .first()
        )
        return dict(row) if row else None

    def get_company_status(self, company_id: uuid.UUID) -> tuple[str | None, str | None]:
        row = self.db.execute(
            text("SELECT name, status FROM transport_companies WHERE id = :cid"),
            {"cid": company_id},
        ).first()
        if not row:
            return None, None
        return str(row[0]), str(row[1])

    # Yêu cầu quá hạn coi như không còn: không hiện, không đếm
    _NOT_EXPIRED = (
        "NOT (d.status = 'PENDING' AND d.enrollment_expires_at IS NOT NULL AND d.enrollment_expires_at <= now())"
    )

    def list_devices(
        self,
        scope: DataScope,
        *,
        q: str | None = None,
        status: str | None = None,
        kind: str | None = None,
        company_id: uuid.UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        clauses = ["d.kind IN ('POS', 'EXIT_READER', 'COUNTER')", self._NOT_EXPIRED]
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if not scope.global_access:
            clauses.append("d.company_id = :cid")
            params["cid"] = scope.company_id
        elif company_id:
            clauses.append("d.company_id = :filter_cid")
            params["filter_cid"] = company_id
        if status:
            clauses.append("d.status = :status")
            params["status"] = status
        if kind:
            clauses.append("d.kind = :kind")
            params["kind"] = kind
        if q and q.strip():
            clauses.append(
                "(d.name ILIKE :q OR d.pairing_code ILIKE :q_code OR u.full_name ILIKE :q"
                " OR EXISTS (SELECT 1 FROM sessions sq JOIN users uq ON uq.id = sq.user_id"
                "             WHERE sq.device_id = d.id AND uq.full_name ILIKE :q))"
            )
            params["q"] = f"%{q.strip()}%"
            # Web hiện mã máy cách ở giữa (A7K 92M)
            params["q_code"] = f"%{q.replace(' ', '')}%"
        where = " AND ".join(clauses)
        rows = (
            self.db.execute(
                text(
                    f"""
                    SELECT d.*, tc.name AS company_name,
                           COALESCE(
                               (SELECT u2.full_name FROM sessions s2 JOIN users u2 ON u2.id = s2.user_id
                                WHERE s2.device_id = d.id ORDER BY s2.last_seen_at DESC LIMIT 1),
                               u.full_name
                           ) AS last_user_name,
                           ap.full_name AS approved_by_name,
                           -- GREATEST bỏ qua NULL: máy chưa liên lạc lần nào thì rỗng
                           GREATEST(d.last_used_at, d.status_reported_at,
                                    (SELECT max(s3.last_seen_at) FROM sessions s3 WHERE s3.device_id = d.id)
                           ) AS last_contact_at,
                           COALESCE(
                               d.clock_offset_ms,
                               (SELECT s4.clock_offset_ms FROM shifts s4
                                WHERE s4.device_id = d.id ORDER BY s4.opened_at DESC LIMIT 1)
                           ) AS effective_clock_offset_ms
                    FROM devices d
                    LEFT JOIN transport_companies tc ON tc.id = d.company_id
                    LEFT JOIN users u ON u.id = d.enrolled_by_user_id
                    LEFT JOIN users ap ON ap.id = d.approved_by
                    WHERE {where}
                    ORDER BY
                        CASE d.status WHEN 'PENDING' THEN 0 ELSE 1 END ASC,
                        d.enrolled_at DESC,
                        d.id ASC
                    LIMIT :limit OFFSET :offset
                    """
                ),
                params,
            )
            .mappings()
            .all()
        )
        return [dict(r) for r in rows]

    def count_devices(self, scope: DataScope) -> dict[str, int]:
        """Đếm toàn đơn vị: theo loại chỉ tính máy ACTIVE, PENDING là máy đang chờ duyệt."""
        where = "d.kind IN ('POS', 'EXIT_READER', 'COUNTER') AND " + self._NOT_EXPIRED
        params: dict[str, Any] = {}
        if not scope.global_access:
            where += " AND d.company_id = :cid"
            params["cid"] = scope.company_id
        row = self.db.execute(
            text(
                f"""
                SELECT
                    COUNT(*) FILTER (WHERE d.kind = 'POS' AND d.status = 'ACTIVE') AS "POS",
                    COUNT(*) FILTER (WHERE d.kind = 'EXIT_READER' AND d.status = 'ACTIVE') AS "EXIT_READER",
                    COUNT(*) FILTER (WHERE d.kind = 'COUNTER' AND d.status = 'ACTIVE') AS "COUNTER",
                    COUNT(*) FILTER (WHERE d.status = 'PENDING') AS "PENDING"
                FROM devices d
                WHERE {where}
                """
            ),
            params,
        ).mappings().one()
        return {k: int(v) for k, v in row.items()}
