from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import write_audit_log
from app.core.config import get_settings
from app.core.database import get_app_engine
from app.core.errors import ProblemException
from app.core.rbac import assert_company_access, not_found
from app.core.security import DataScope
from app.core.storage import FileStorage
from app.modules.identity.application.be13_service import _decode_document
from app.modules.identity.infrastructure.repository import revoke_trusted_browsers

_LICENSE_CATEGORY = "company_licenses"


def _today_vn() -> date:
    return datetime.now(ZoneInfo(get_settings().business_timezone)).date()


def _parse_date(val: Any, label: str) -> date:
    if isinstance(val, date):
        return val
    try:
        return date.fromisoformat(str(val)[:10])
    except Exception as exc:
        raise ProblemException(
            status=422, code="VALIDATION_ERROR", title="Ngày không hợp lệ", detail=f"{label} phải có dạng YYYY-MM-DD."
        ) from exc


class Be10Service:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ---------- Readiness & Auto-Activation ----------
    def compute_readiness(self, company_id: uuid.UUID, on_date: date | None = None) -> dict[str, Any]:
        d = on_date or _today_vn()
        contract_started = bool(
            self.db.execute(
                text(
                    "SELECT 1 FROM company_contracts WHERE company_id = :c "
                    "AND starts_on <= :d AND ends_on >= :d LIMIT 1"
                ),
                {"c": company_id, "d": d},
            ).first()
        )
        managers_logged_in = int(
            self.db.execute(
                text(
                    """
                    SELECT COUNT(DISTINCT u.id)
                    FROM users u
                    JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'MANAGER' AND ur.scope = 'COMPANY'
                    JOIN sessions s ON s.user_id = u.id
                    WHERE u.company_id = :c AND u.status = 'ACTIVE'
                    """
                ),
                {"c": company_id},
            ).scalar_one()
        )
        it_logged_in = int(
            self.db.execute(
                text(
                    """
                    SELECT COUNT(DISTINCT u.id)
                    FROM users u
                    JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'IT'
                    JOIN sessions s ON s.user_id = u.id
                    WHERE u.company_id = :c AND u.status = 'ACTIVE'
                    """
                ),
                {"c": company_id},
            ).scalar_one()
        )
        active_vehicles = int(
            self.db.execute(
                text(
                    "SELECT COUNT(*) FROM vehicles WHERE company_id = :c "
                    "AND status = 'ACTIVE' AND badge_expires_on >= :d"
                ),
                {"c": company_id, "d": d},
            ).scalar_one()
        )
        missing: list[str] = []
        if not contract_started:
            missing.append("Hợp đồng chưa tới ngày bắt đầu hoặc đã hết hạn")
        if managers_logged_in < 2:
            missing.append(f"Chưa đủ 2 Quản lý đơn vị đã đăng nhập ({managers_logged_in}/2)")
        if it_logged_in < 1:
            missing.append(f"Chưa có IT đơn vị đã đăng nhập ({it_logged_in}/1)")
        if active_vehicles < 1:
            missing.append("Chưa có xe hoạt động còn hạn phù hiệu")
        return {
            "ready": len(missing) == 0,
            "missing": missing,
            "contract_started": contract_started,
            "managers_logged_in": managers_logged_in,
            "it_logged_in": it_logged_in,
            "active_vehicles": active_vehicles,
        }

    def try_auto_activate_company(self, company_id: uuid.UUID, on_date: date | None = None) -> bool:
        """Tự chuyển PENDING -> ACTIVE khi đủ 4 điều kiện theo company-onboarding.md."""
        row = self.db.execute(
            text("SELECT id, name, status FROM transport_companies WHERE id = :id FOR UPDATE"),
            {"id": company_id},
        ).mappings().first()
        if not row or row["status"] != "PENDING":
            return False
        readiness = self.compute_readiness(company_id, on_date=on_date)
        if not readiness["ready"]:
            return False
        self.db.execute(
            text("UPDATE transport_companies SET status = 'ACTIVE', status_reason = NULL WHERE id = :id"),
            {"id": company_id},
        )
        # Cập nhật routes.company_id cho các tuyến có hợp đồng hiệu lực hôm nay
        d = on_date or _today_vn()
        self.db.execute(
            text(
                """
                UPDATE routes r
                SET company_id = :cid
                FROM contract_routes cr
                JOIN company_contracts cc ON cc.id = cr.contract_id
                WHERE cr.route_id = r.id AND cc.company_id = :cid
                  AND cr.valid_from <= :d AND cr.valid_to >= :d
                """
            ),
            {"cid": company_id, "d": d},
        )
        write_audit_log(
            self.db,
            actor_id=None,
            action="COMPANY_AUTO_ACTIVATE",
            entity="TRANSPORT_COMPANY",
            entity_id=company_id,
            before={"status": "PENDING"},
            after={"status": "ACTIVE", "readiness": readiness},
        )
        return True

    # ---------- Companies Read & Suspend ----------
    def list_companies(self, scope: DataScope) -> dict[str, Any]:
        d = _today_vn()
        rows = self.db.execute(
            text(
                """
                SELECT tc.*,
                       (SELECT COUNT(DISTINCT cr.route_id)
                        FROM contract_routes cr
                        JOIN company_contracts cc ON cc.id = cr.contract_id
                        WHERE cc.company_id = tc.id AND cr.valid_from <= :d AND cr.valid_to >= :d) AS active_routes_count,
                       (SELECT COUNT(*) FROM vehicles v WHERE v.company_id = tc.id AND v.status = 'ACTIVE') AS vehicle_count
                FROM transport_companies tc
                ORDER BY tc.name ASC
                """
            ),
            {"d": d},
        ).mappings().all()
        items = []
        for r in rows:
            if not scope.global_access and scope.company_id != r["id"]:
                continue
            items.append(
                {
                    "id": str(r["id"]),
                    "name": r["name"],
                    "business_code": r["business_code"],
                    "address": r["address"],
                    "legal_representative": r["legal_representative"],
                    "license_no": r["license_no"],
                    "license_issued_at": r["license_issued_at"].isoformat(),
                    "license_issuer": r["license_issuer"],
                    "status": r["status"],
                    "status_reason": r["status_reason"],
                    "active_routes_count": int(r["active_routes_count"]),
                    "vehicle_count": int(r["vehicle_count"]),
                    "readiness": self.compute_readiness(r["id"], d) if r["status"] == "PENDING" else None,
                }
            )
        return {"items": items}

    # ---------- License Documents (C1) ----------
    @staticmethod
    def _is_valid_license_key(key: Any) -> bool:
        if not isinstance(key, str):
            return False
        s = key.strip()
        return s.startswith(f"{_LICENSE_CATEGORY}/") and ".." not in s and "\\" not in s

    @staticmethod
    def _media_type_for_key(key: str) -> str:
        return "image/png" if key.lower().endswith(".png") else "image/jpeg"

    def _license_file_exists(self, key: Any) -> bool:
        if not self._is_valid_license_key(key):
            return False
        try:
            FileStorage().read_bytes(str(key).strip())
            return True
        except (FileNotFoundError, ValueError):
            return False

    def _verify_uploaded_license_document(self, key: Any, uploader_id: uuid.UUID | None) -> str:
        if not self._is_valid_license_key(key):
            raise ProblemException(
                status=422,
                code="LICENSE_DOCUMENT_REQUIRED",
                title="Thiếu bản chụp giấy phép",
                detail="Bắt buộc tải lên ảnh chụp giấy phép kinh doanh vận tải hợp lệ.",
            )
        clean_key = str(key).strip()
        if not self._license_file_exists(clean_key):
            raise ProblemException(
                status=422,
                code="LICENSE_DOCUMENT_INVALID",
                title="Bản chụp giấy phép không tồn tại",
                detail="Tệp bản chụp giấy phép không tồn tại trên hệ thống. Vui lòng tải lên lại.",
            )
        if uploader_id is not None:
            owned = self.db.execute(
                text(
                    """
                    SELECT 1 FROM audit_logs
                    WHERE action = 'COMPANY_DOCUMENT_UPLOAD'
                      AND entity = 'COMPANY_DOCUMENT'
                      AND actor_id = :u
                      AND after->>'document_key' = :k
                    LIMIT 1
                    """
                ),
                {"u": uploader_id, "k": clean_key},
            ).first()
            if not owned:
                raise ProblemException(
                    status=422,
                    code="LICENSE_DOCUMENT_INVALID",
                    title="Khóa tệp không hợp lệ",
                    detail="Bản chụp giấy phép trong yêu cầu phải là tệp do chính người lập đã tải lên.",
                )
        return clean_key

    def upload_company_document(self, scope: DataScope, document_base64: str) -> dict[str, Any]:
        data, ext = _decode_document(document_base64)
        doc_id = uuid.uuid4()
        key = FileStorage().save_bytes(_LICENSE_CATEGORY, f"{doc_id}{ext}", data)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COMPANY_DOCUMENT_UPLOAD",
            entity="COMPANY_DOCUMENT",
            entity_id=doc_id,
            after={"document_key": key, "size": len(data)},
        )
        self.db.commit()
        return {"document_key": key, "media_type": self._media_type_for_key(key)}

    def get_company_document(self, scope: DataScope, doc_key: str) -> tuple[bytes, str]:
        if not self._is_valid_license_key(doc_key):
            raise not_found("Bản chụp giấy phép")
        clean_key = doc_key.strip()
        known = self.db.execute(
            text(
                """
                SELECT 1 FROM audit_logs
                WHERE action = 'COMPANY_DOCUMENT_UPLOAD'
                  AND entity = 'COMPANY_DOCUMENT'
                  AND after->>'document_key' = :k
                LIMIT 1
                """
            ),
            {"k": clean_key},
        ).first()
        if not known:
            raise not_found("Bản chụp giấy phép")
        try:
            content = FileStorage().read_bytes(clean_key)
        except (FileNotFoundError, ValueError) as exc:
            raise not_found("Bản chụp giấy phép") from exc
        return content, self._media_type_for_key(clean_key)

    def get_company_license_document(self, scope: DataScope, company_id: uuid.UUID) -> tuple[bytes, str]:
        row = self.db.execute(
            text("SELECT id, license_document_url FROM transport_companies WHERE id = :id"),
            {"id": company_id},
        ).mappings().first()
        if not row:
            raise not_found("Đơn vị vận tải")
        assert_company_access(scope, company_id, "Đơn vị vận tải")
        key = row["license_document_url"]
        if not self._is_valid_license_key(key):
            raise not_found("Bản chụp giấy phép")
        try:
            content = FileStorage().read_bytes(str(key).strip())
        except (FileNotFoundError, ValueError) as exc:
            raise not_found("Bản chụp giấy phép") from exc
        return content, self._media_type_for_key(str(key).strip())

    def get_termination_blockers(self, company_id: uuid.UUID) -> dict[str, Any]:
        d = _today_vn()
        active_routes = int(
            self.db.execute(
                text(
                    "SELECT COUNT(*) FROM contract_routes cr JOIN company_contracts cc ON cc.id = cr.contract_id "
                    "WHERE cc.company_id = :c AND cr.valid_to >= :d"
                ),
                {"c": company_id, "d": d},
            ).scalar_one()
        )
        unreconciled_shifts = int(
            self.db.execute(
                text(
                    """
                    SELECT COUNT(*) FROM shifts
                    WHERE company_id = :c
                      AND (
                          status IN ('OPEN', 'CLOSED')
                          OR (status = 'DISCREPANCY' AND resolved_by IS NULL)
                      )
                    """
                ),
                {"c": company_id},
            ).scalar_one()
        )
        wait_hours = self.db.execute(
            text(
                "SELECT value FROM fare_policies WHERE key = 'OFFLINE_EXIT_MAX_HOURS' AND valid_from <= :d "
                "AND (valid_to IS NULL OR valid_to >= :d) ORDER BY valid_from DESC LIMIT 1"
            ),
            {"d": d},
        ).scalar_one_or_none()
        pending_events = int(
            self.db.execute(
                text(
                    """
                    SELECT COUNT(*) FROM scan_logs s
                    JOIN devices d ON d.id = s.device_id
                    WHERE d.company_id = :c AND s.mode = 'PENDING'
                      AND s.tap = 'OFF' AND s.matched_on_id IS NULL
                      AND s.scanned_at > now() - make_interval(hours => :h)
                    """
                ),
                {"c": company_id, "h": int(str(wait_hours or 24).strip('"'))},
            ).scalar_one()
        )
        reasons: list[str] = []
        if active_routes > 0:
            reasons.append(f"Còn {active_routes} tuyến đang có hợp đồng khai thác")
        if unreconciled_shifts > 0:
            reasons.append(f"Còn {unreconciled_shifts} ca chưa đối soát xong")
        if pending_events > 0:
            reasons.append(f"Còn {pending_events} lượt từ máy chưa đồng bộ hoặc chưa ghép xong")
        return {
            "can_terminate": len(reasons) == 0,
            "active_routes": active_routes,
            "unreconciled_shifts": unreconciled_shifts,
            "pending_events": pending_events,
            "reasons": reasons,
        }

    def get_company_detail(self, scope: DataScope, company_id: uuid.UUID) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM transport_companies WHERE id = :id"), {"id": company_id}
        ).mappings().first()
        if not row:
            raise not_found("Đơn vị vận tải")
        assert_company_access(scope, company_id, "Đơn vị vận tải")
        contracts = self.list_company_contracts(scope, company_id)["items"]
        readiness = self.compute_readiness(company_id)
        d = _today_vn()
        v_count = int(
            self.db.execute(
                text("SELECT COUNT(*) FROM vehicles WHERE company_id = :c AND status = 'ACTIVE'"),
                {"c": company_id},
            ).scalar_one()
        )
        active_routes_count = int(
            self.db.execute(
                text(
                    "SELECT COUNT(DISTINCT cr.route_id) FROM contract_routes cr "
                    "JOIN company_contracts cc ON cc.id = cr.contract_id "
                    "WHERE cc.company_id = :c AND cr.valid_from <= :d AND cr.valid_to >= :d"
                ),
                {"c": company_id, "d": d},
            ).scalar_one()
        )
        open_shifts_count = int(
            self.db.execute(
                text("SELECT COUNT(*) FROM shifts WHERE company_id = :c AND status = 'OPEN'"),
                {"c": company_id},
            ).scalar_one()
        )
        has_doc = self._license_file_exists(row["license_document_url"])
        return {
            "id": str(row["id"]),
            "name": row["name"],
            "business_code": row["business_code"],
            "address": row["address"],
            "legal_representative": row["legal_representative"],
            "license_no": row["license_no"],
            "license_issued_at": row["license_issued_at"].isoformat(),
            "license_issuer": row["license_issuer"],
            "license_document_url": row["license_document_url"] if has_doc else None,
            "has_license_document": has_doc,
            "status": row["status"],
            "status_reason": row["status_reason"],
            "vehicle_count": v_count,
            "active_routes_count": active_routes_count,
            "open_shifts_count": open_shifts_count,
            "readiness": readiness,
            "termination_blockers": self.get_termination_blockers(company_id),
            "contracts": contracts,
        }

    def list_company_contracts(self, scope: DataScope, company_id: uuid.UUID) -> dict[str, Any]:
        assert_company_access(scope, company_id, "Đơn vị vận tải")
        rows = self.db.execute(
            text("SELECT * FROM company_contracts WHERE company_id = :c ORDER BY starts_on DESC"),
            {"c": company_id},
        ).mappings().all()
        items = []
        for c in rows:
            routes = self.db.execute(
                text(
                    """
                    SELECT cr.route_id, r.ref, r.name, cr.valid_from, cr.valid_to
                    FROM contract_routes cr
                    JOIN routes r ON r.id = cr.route_id
                    WHERE cr.contract_id = :cid
                    ORDER BY r.ref ASC
                    """
                ),
                {"cid": c["id"]},
            ).mappings().all()
            items.append(
                {
                    "id": str(c["id"]),
                    "company_id": str(c["company_id"]),
                    "contract_no": c["contract_no"],
                    "award_type": c["award_type"],
                    "decision_no": c["decision_no"],
                    "starts_on": c["starts_on"].isoformat(),
                    "ends_on": c["ends_on"].isoformat(),
                    "document_url": c["document_url"],
                    "routes": [
                        {
                            "route_id": str(r["route_id"]),
                            "ref": r["ref"],
                            "name": r["name"],
                            "valid_from": r["valid_from"].isoformat(),
                            "valid_to": r["valid_to"].isoformat(),
                        }
                        for r in routes
                    ],
                }
            )
        return {"items": items}

    def suspend_company(self, scope: DataScope, company_id: uuid.UUID, reason: str) -> dict[str, Any]:
        if not reason or not reason.strip():
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu lý do", detail="Bắt buộc ghi lý do tạm ngừng đơn vị."
            )
        row = self.db.execute(
            text("SELECT id, name, status FROM transport_companies WHERE id = :id FOR UPDATE"),
            {"id": company_id},
        ).mappings().first()
        if not row:
            raise not_found("Đơn vị vận tải")
        if row["status"] not in ("PENDING", "ACTIVE"):
            raise ProblemException(
                status=409,
                code="INVALID_STATUS",
                title="Không thể tạm ngừng",
                detail=f"Đơn vị đang ở trạng thái {row['status']}.",
            )
        self.db.execute(
            text("UPDATE transport_companies SET status = 'SUSPENDED', status_reason = :r WHERE id = :id"),
            {"id": company_id, "r": reason.strip()},
        )
        # Thông báo tới toàn bộ Admin
        admins = self.db.execute(
            text("SELECT DISTINCT user_id FROM user_roles WHERE role = 'ADMIN'")
        ).all()
        for (aid,) in admins:
            self.db.execute(
                text(
                    """
                    INSERT INTO notifications (id, user_id, kind, title, body, data)
                    VALUES (:id, :u, 'COMPANY_SUSPENDED', :title, :body, CAST(:data AS jsonb))
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "u": aid,
                    "title": f"Đã tạm ngừng đơn vị {row['name']}",
                    "body": f"Lý do: {reason.strip()}",
                    "data": json.dumps({"company_id": str(company_id)}),
                },
            )
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="COMPANY_SUSPEND",
            entity="TRANSPORT_COMPANY",
            entity_id=company_id,
            before={"status": row["status"]},
            after={"status": "SUSPENDED"},
            reason=reason.strip(),
        )
        self.db.commit()
        return self.get_company_detail(scope, company_id)

    # ---------- Vehicles ----------
    def list_vehicles(
        self, scope: DataScope, *, company_id: uuid.UUID | None = None, status: str | None = None
    ) -> dict[str, Any]:
        cid = company_id if scope.global_access else scope.company_id
        clauses = ["1=1"]
        params: dict[str, Any] = {}
        if cid:
            clauses.append("v.company_id = :cid")
            params["cid"] = cid
        if status:
            clauses.append("v.status = :st")
            params["st"] = status
        rows = self.db.execute(
            text(
                f"""
                SELECT v.*,
                       EXISTS (
                           SELECT 1 FROM devices d
                           WHERE d.kind = 'EXIT_READER' AND d.status = 'ACTIVE' AND d.vehicle_plate = v.plate
                       ) AS has_exit_reader
                FROM vehicles v
                WHERE {' AND '.join(clauses)}
                ORDER BY v.plate ASC
                """
            ),
            params,
        ).mappings().all()
        d = _today_vn()
        return {
            "items": [
                {
                    "id": str(r["id"]),
                    "company_id": str(r["company_id"]),
                    "plate": r["plate"],
                    "seats": int(r["seats"]),
                    "badge_no": r["badge_no"],
                    "badge_expires_on": r["badge_expires_on"].isoformat(),
                    "badge_expired": r["badge_expires_on"] < d,
                    "status": r["status"],
                    "has_exit_reader": bool(r["has_exit_reader"]),
                }
                for r in rows
            ]
        }

    def create_vehicle(
        self, scope: DataScope, *, plate: str, seats: int, badge_no: str, badge_expires_on: date
    ) -> dict[str, Any]:
        if not scope.company_id:
            raise ProblemException(status=403, code="FORBIDDEN", title="Không có quyền", detail="Chỉ Quản lý đơn vị thêm xe.")
        clean_plate = plate.strip().upper()
        vid = uuid.uuid4()
        try:
            self.db.execute(
                text(
                    """
                    INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status)
                    VALUES (:id, :cid, :plate, :seats, :bno, :bexp, 'ACTIVE')
                    """
                ),
                {
                    "id": vid,
                    "cid": scope.company_id,
                    "plate": clean_plate,
                    "seats": seats,
                    "bno": badge_no.strip(),
                    "bexp": badge_expires_on,
                },
            )
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise ProblemException(
                status=409, code="PLATE_ALREADY_EXISTS", title="Biển số đã tồn tại", detail=f"Xe {clean_plate} đã có trong hệ thống."
            ) from exc
        activated = self.try_auto_activate_company(scope.company_id)
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="VEHICLE_CREATE",
            entity="VEHICLE",
            entity_id=vid,
            after={"plate": clean_plate, "seats": seats, "badge_no": badge_no.strip(), "company_activated": activated},
        )
        self.db.commit()
        return {
            "id": str(vid),
            "company_id": str(scope.company_id),
            "plate": clean_plate,
            "seats": seats,
            "badge_no": badge_no.strip(),
            "badge_expires_on": badge_expires_on.isoformat(),
            "badge_expired": badge_expires_on < _today_vn(),
            "status": "ACTIVE",
            "company_activated": activated,
        }

    def update_vehicle(
        self,
        scope: DataScope,
        vehicle_id: uuid.UUID,
        *,
        seats: int | None = None,
        badge_no: str | None = None,
        badge_expires_on: date | None = None,
        status: str | None = None,
        reason: str | None = None,
    ) -> dict[str, Any]:
        row = self.db.execute(
            text("SELECT * FROM vehicles WHERE id = :id FOR UPDATE"), {"id": vehicle_id}
        ).mappings().first()
        if not row:
            raise not_found("Xe")
        assert_company_access(scope, row["company_id"], "Xe")
        new_seats = seats if seats is not None else int(row["seats"])
        new_bno = badge_no.strip() if badge_no is not None else row["badge_no"]
        new_bexp = badge_expires_on if badge_expires_on is not None else row["badge_expires_on"]
        new_st = status if status is not None else row["status"]
        clean_reason = (reason or "").strip() or None
        if new_st == "INACTIVE" and row["status"] != "INACTIVE" and not clean_reason:
            raise ProblemException(
                status=422, code="REASON_REQUIRED", title="Thiếu lý do", detail="Ngừng hoạt động xe phải ghi lý do."
            )
        self.db.execute(
            text(
                "UPDATE vehicles SET seats = :s, badge_no = :bno, badge_expires_on = :bexp, status = :st WHERE id = :id"
            ),
            {"id": vehicle_id, "s": new_seats, "bno": new_bno, "bexp": new_bexp, "st": new_st},
        )
        activated = self.try_auto_activate_company(row["company_id"]) if new_st == "ACTIVE" else False
        write_audit_log(
            self.db,
            actor_id=scope.user_id,
            action="VEHICLE_UPDATE",
            entity="VEHICLE",
            entity_id=vehicle_id,
            before={"status": row["status"], "badge_no": row["badge_no"]},
            after={"status": new_st, "badge_no": new_bno, "badge_expires_on": new_bexp.isoformat()},
            reason=clean_reason,
        )
        self.db.commit()
        return {
            "id": str(vehicle_id),
            "company_id": str(row["company_id"]),
            "plate": row["plate"],
            "seats": new_seats,
            "badge_no": new_bno,
            "badge_expires_on": new_bexp.isoformat(),
            "badge_expired": new_bexp < _today_vn(),
            "status": new_st,
            "company_activated": activated,
        }

    # ---------- ChangeRequests kind = COMPANY (validate & apply) ----------
    def _check_route_overlap(self, route_ids: list[uuid.UUID], starts_on: date, ends_on: date) -> None:
        if not route_ids:
            raise ProblemException(
                status=422, code="VALIDATION_ERROR", title="Thiếu tuyến", detail="Hợp đồng phải có ít nhất một tuyến."
            )
        for rid in route_ids:
            conflict = self.db.execute(
                text(
                    """
                    SELECT r.ref, cc.contract_no, tc.name AS company_name, cr.valid_from, cr.valid_to
                    FROM contract_routes cr
                    JOIN company_contracts cc ON cc.id = cr.contract_id
                    JOIN transport_companies tc ON tc.id = cc.company_id
                    JOIN routes r ON r.id = cr.route_id
                    WHERE cr.route_id = :rid
                      AND daterange(cr.valid_from, cr.valid_to, '[]') && daterange(:s, :e, '[]')
                    LIMIT 1
                    """
                ),
                {"rid": rid, "s": starts_on, "e": ends_on},
            ).mappings().first()
            if conflict:
                raise ProblemException(
                    status=409,
                    code="CONTRACT_ROUTE_OVERLAP",
                    title="Tuyến bị chồng ngày hợp đồng",
                    detail=(
                        f"Tuyến {conflict['ref']} đang thuộc {conflict['company_name']} "
                        f"(HĐ {conflict['contract_no']}, {conflict['valid_from']:%d/%m/%Y}–{conflict['valid_to']:%d/%m/%Y})."
                    ),
                )

    def _route_transfer_plan(self, target_key: str, after: dict[str, Any]) -> dict[str, Any]:
        """Kiểm yêu cầu chuyển giao và trả dữ liệu đã chuẩn hóa (dùng chung lúc soạn và lúc duyệt)."""

        def as_uuid(value: str, label: str) -> uuid.UUID:
            try:
                return uuid.UUID(value)
            except ValueError as exc:
                raise ProblemException(
                    status=422, code="VALIDATION_ERROR", title="Mã không hợp lệ", detail=f"{label} không đúng dạng."
                ) from exc

        def invalid(title: str, detail: str) -> ProblemException:
            return ProblemException(status=422, code="VALIDATION_ERROR", title=title, detail=detail)

        rid = as_uuid(target_key.split(":", 1)[1], "Tuyến")
        to_cid = as_uuid(str(after.get("to_company_id") or ""), "to_company_id")
        handover = _parse_date(after.get("handover_date"), "handover_date")
        ends_on = _parse_date(after.get("ends_on"), "ends_on")
        today = _today_vn()
        if handover < today:
            raise invalid("Ngày bàn giao không hợp lệ", "Ngày bàn giao phải từ hôm nay trở đi.")
        if ends_on < handover:
            raise invalid("Ngày bàn giao không hợp lệ", "Ngày kết thúc hợp đồng mới phải >= ngày bàn giao.")
        route = self.db.execute(
            text("SELECT company_id FROM routes WHERE id = :r FOR UPDATE"), {"r": rid}
        ).mappings().first()
        if not route:
            raise not_found("Tuyến xe")
        comp = self.db.execute(
            text("SELECT status FROM transport_companies WHERE id = :id"), {"id": to_cid}
        ).mappings().first()
        if not comp or comp["status"] not in ("ACTIVE", "PENDING"):
            raise invalid("Đơn vị nhận không hợp lệ", "Đơn vị nhận tuyến phải tồn tại, đang hoạt động hoặc chờ hoạt động.")
        operator = self.db.execute(
            text(
                "SELECT cc.company_id FROM contract_routes cr JOIN company_contracts cc ON cc.id = cr.contract_id "
                "WHERE cr.route_id = :r AND cr.valid_from <= :d AND cr.valid_to >= :d"
            ),
            {"r": rid, "d": today},
        ).scalar_one_or_none() or route["company_id"]
        if operator == to_cid:
            raise invalid("Đơn vị nhận không hợp lệ", "Đơn vị này đang khai thác tuyến.")
        future = self.db.execute(
            text("SELECT 1 FROM contract_routes WHERE route_id = :r AND (valid_from > :today OR valid_from >= :h) LIMIT 1"),
            {"r": rid, "today": today, "h": handover},
        ).first()
        if future:
            raise ProblemException(
                status=409,
                code="ROUTE_HAS_FUTURE_CONTRACT",
                title="Tuyến đã có hợp đồng sắp hiệu lực",
                detail="Tuyến còn hợp đồng chưa tới ngày hiệu lực, không chuyển giao đè lên được.",
            )
        award_type = str(after.get("award_type") or "ORDER")
        if award_type not in ("TENDER", "ORDER"):
            raise invalid("Hình thức không hợp lệ", "award_type chỉ nhận TENDER hoặc ORDER.")
        contract_no = str(after.get("contract_no") or f"BG-{handover:%Y%m%d}-{str(rid)[:6].upper()}").strip()
        if self.db.execute(text("SELECT 1 FROM company_contracts WHERE contract_no = :n"), {"n": contract_no}).first():
            raise ProblemException(
                status=409,
                code="CONTRACT_NO_EXISTS",
                title="Trùng số hợp đồng",
                detail=f"Số hợp đồng {contract_no} đã có.",
            )
        return {
            "rid": rid, "cid": to_cid, "handover": handover, "ends_on": ends_on,
            "award_type": award_type, "contract_no": contract_no,
        }

    def validate_company_change(
        self, target_key: str, after: dict[str, Any], *, created_by: uuid.UUID | None = None
    ) -> None:
        if target_key.startswith("route_transfer:"):
            # BUG-017: Chuyển giao tuyến giữa 2 đơn vị vận tải theo ngày bàn giao
            self._route_transfer_plan(target_key, after)
            return

        if target_key.startswith("company:new:"):
            if not after.get("has_bus_type", False):
                raise ProblemException(
                    status=422,
                    code="VALIDATION_ERROR",
                    title="Giấy phép không hợp lệ",
                    detail="Giấy phép kinh doanh vận tải bắt buộc có loại hình xe buýt.",
                )
            for f in ("name", "business_code", "address", "legal_representative", "license_no", "license_issued_at", "license_issuer"):
                if not str(after.get(f) or "").strip():
                    raise ProblemException(
                        status=422, code="VALIDATION_ERROR", title="Thiếu thông tin", detail=f"Thiếu trường {f}."
                    )
            self._verify_uploaded_license_document(after.get("license_document_url"), created_by)
            bc = str(after["business_code"]).strip()
            ln = str(after["license_no"]).strip()
            dup = self.db.execute(
                text("SELECT id, name FROM transport_companies WHERE business_code = :bc OR license_no = :ln LIMIT 1"),
                {"bc": bc, "ln": ln},
            ).mappings().first()
            if dup:
                raise ProblemException(
                    status=409,
                    code="COMPANY_ALREADY_EXISTS",
                    title="Đơn vị đã tồn tại",
                    detail=f"Mã số doanh nghiệp hoặc số giấy phép đã thuộc về {dup['name']}.",
                )
            ct = after.get("contract") or {}
            cno = str(ct.get("contract_no") or "").strip()
            dno = str(ct.get("decision_no") or "").strip()
            award_type = str(ct.get("award_type") or "").strip()
            if not cno:
                raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu số hợp đồng", detail="Bắt buộc nhập số hợp đồng.")
            if not dno:
                raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu số quyết định", detail="Bắt buộc nhập số quyết định trúng thầu hoặc đặt hàng.")
            if award_type not in ("TENDER", "ORDER"):
                raise ProblemException(status=422, code="VALIDATION_ERROR", title="Hình thức hợp đồng sai", detail="Chọn đấu thầu (TENDER) hoặc đặt hàng (ORDER).")
            if self.db.execute(text("SELECT 1 FROM company_contracts WHERE contract_no = :n"), {"n": cno}).first():
                raise ProblemException(status=409, code="CONTRACT_NO_EXISTS", title="Trùng số hợp đồng", detail=f"Số hợp đồng {cno} đã có.")
            s_on = _parse_date(ct.get("starts_on"), "contract.starts_on")
            e_on = _parse_date(ct.get("ends_on"), "contract.ends_on")
            if e_on < s_on:
                raise ProblemException(status=422, code="VALIDATION_ERROR", title="Ngày hợp đồng sai", detail="ends_on phải >= starts_on.")
            rids = [uuid.UUID(str(x)) for x in (ct.get("route_ids") or [])]
            self._check_route_overlap(rids, s_on, e_on)
            return

        parts = target_key.split(":")
        if len(parts) == 3 and parts[0] == "company":
            cid = uuid.UUID(parts[1])
            action = parts[2]
            comp = self.db.execute(
                text("SELECT id, status FROM transport_companies WHERE id = :id"), {"id": cid}
            ).mappings().first()
            if not comp:
                raise not_found("Đơn vị vận tải")
            if action == "contract":
                if comp["status"] == "TERMINATED":
                    raise ProblemException(status=409, code="INVALID_STATUS", title="Đơn vị đã chấm dứt", detail="Không thể thêm hợp đồng.")
                cno = str(after.get("contract_no") or "").strip()
                dno = str(after.get("decision_no") or "").strip()
                award_type = str(after.get("award_type") or "").strip()
                if not cno:
                    raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu số hợp đồng", detail="Bắt buộc nhập số hợp đồng.")
                if not dno:
                    raise ProblemException(status=422, code="VALIDATION_ERROR", title="Thiếu số quyết định", detail="Bắt buộc nhập số quyết định.")
                if award_type not in ("TENDER", "ORDER"):
                    raise ProblemException(status=422, code="VALIDATION_ERROR", title="Hình thức hợp đồng sai", detail="Chọn đấu thầu (TENDER) hoặc đặt hàng (ORDER).")
                if self.db.execute(text("SELECT 1 FROM company_contracts WHERE contract_no = :n"), {"n": cno}).first():
                    raise ProblemException(status=409, code="CONTRACT_NO_EXISTS", title="Trùng số hợp đồng", detail=f"Số hợp đồng {cno} đã có.")
                s_on = _parse_date(after.get("starts_on"), "starts_on")
                e_on = _parse_date(after.get("ends_on"), "ends_on")
                if e_on < s_on:
                    raise ProblemException(status=422, code="VALIDATION_ERROR", title="Ngày hợp đồng sai", detail="ends_on phải >= starts_on.")
                rids = [uuid.UUID(str(x)) for x in (after.get("route_ids") or [])]
                self._check_route_overlap(rids, s_on, e_on)
            elif action == "reopen":
                if comp["status"] != "SUSPENDED":
                    raise ProblemException(status=409, code="INVALID_STATUS", title="Không thể mở lại", detail="Chỉ mở lại đơn vị đang SUSPENDED.")
            elif action == "terminate":
                if comp["status"] == "TERMINATED":
                    raise ProblemException(status=409, code="INVALID_STATUS", title="Đã chấm dứt", detail="Đơn vị đã chấm dứt.")
                blockers = self.get_termination_blockers(cid)
                if not blockers["can_terminate"]:
                    active_codes: list[str] = []
                    if blockers["active_routes"] > 0:
                        active_codes.append("COMPANY_HAS_ACTIVE_ROUTES")
                    if blockers["unreconciled_shifts"] > 0:
                        active_codes.append("COMPANY_HAS_UNRECONCILED_SHIFTS")
                    if blockers["pending_events"] > 0:
                        active_codes.append("COMPANY_HAS_PENDING_EVENTS")
                    code = active_codes[0] if len(active_codes) == 1 else "COMPANY_TERMINATE_BLOCKED"
                    raise ProblemException(
                        status=409,
                        code=code,
                        title="Chưa đủ điều kiện chấm dứt đơn vị",
                        detail="Không thể chấm dứt: " + "; ".join(blockers["reasons"]) + ".",
                    )

    def apply_company_change(
        self, target_key: str, after: dict[str, Any], *, created_by: uuid.UUID | None = None
    ) -> None:
        if target_key.startswith("route_transfer:"):
            plan = self._route_transfer_plan(target_key, after)
            self.db.execute(
                text(
                    "UPDATE contract_routes SET valid_to = :prev_day "
                    "WHERE route_id = :rid AND valid_from < :handover AND valid_to >= :handover"
                ),
                {"prev_day": plan["handover"] - timedelta(days=1), "rid": plan["rid"], "handover": plan["handover"]},
            )
            cc_id = uuid.uuid4()
            self.db.execute(
                text(
                    """
                    INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on, document_url)
                    VALUES (:id, :cid, :cno, :at, :dno, :s, :e, :doc)
                    """
                ),
                {
                    "id": cc_id,
                    "cid": plan["cid"],
                    "cno": plan["contract_no"],
                    "at": plan["award_type"],
                    "dno": str(after.get("decision_no") or "").strip() or plan["contract_no"],
                    "s": plan["handover"],
                    "e": plan["ends_on"],
                    "doc": after.get("document_url"),
                },
            )
            self.db.execute(
                text("INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) VALUES (:cc, :r, :s, :e)"),
                {"cc": cc_id, "r": plan["rid"], "s": plan["handover"], "e": plan["ends_on"]},
            )
            if plan["handover"] <= _today_vn():
                self.db.execute(
                    text("UPDATE routes SET company_id = :cid WHERE id = :r"),
                    {"cid": plan["cid"], "r": plan["rid"]},
                )
            self.db.flush()
            return

        self.validate_company_change(target_key, after, created_by=created_by)
        if target_key.startswith("company:new:"):
            cid = uuid.uuid4()
            ct = after["contract"]
            s_on = _parse_date(ct["starts_on"], "contract.starts_on")
            e_on = _parse_date(ct["ends_on"], "contract.ends_on")
            rids = [uuid.UUID(str(x)) for x in ct["route_ids"]]
            doc_key = str(after["license_document_url"]).strip()
            try:
                self.db.execute(
                    text(
                        """
                        INSERT INTO transport_companies
                            (id, name, business_code, address, legal_representative, license_no, license_issued_at, license_issuer, license_document_url, status)
                        VALUES (:id, :n, :bc, :addr, :rep, :ln, :lia, :li, :doc, 'PENDING')
                        """
                    ),
                    {
                        "id": cid,
                        "n": str(after["name"]).strip(),
                        "bc": str(after["business_code"]).strip(),
                        "addr": str(after["address"]).strip(),
                        "rep": str(after["legal_representative"]).strip(),
                        "ln": str(after["license_no"]).strip(),
                        "lia": _parse_date(after["license_issued_at"], "license_issued_at"),
                        "li": str(after["license_issuer"]).strip(),
                        "doc": doc_key,
                    },
                )
                cc_id = uuid.uuid4()
                self.db.execute(
                    text(
                        """
                        INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on, document_url)
                        VALUES (:id, :cid, :cno, :at, :dno, :s, :e, :doc)
                        """
                    ),
                    {
                        "id": cc_id,
                        "cid": cid,
                        "cno": str(ct["contract_no"]).strip(),
                        "at": str(ct["award_type"]).strip(),
                        "dno": str(ct["decision_no"]).strip(),
                        "s": s_on,
                        "e": e_on,
                        "doc": ct.get("document_url"),
                    },
                )
                for rid in rids:
                    self.db.execute(
                        text(
                            "INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) "
                            "VALUES (:cc, :r, :s, :e)"
                        ),
                        {"cc": cc_id, "r": rid, "s": s_on, "e": e_on},
                    )
                self.db.flush()
            except IntegrityError as exc:
                raise ProblemException(
                    status=409,
                    code="CONTRACT_ROUTE_OVERLAP",
                    title="Xung đột dữ liệu đơn vị hoặc tuyến hợp đồng",
                    detail="Mã số doanh nghiệp/hợp đồng bị trùng hoặc hai hợp đồng chồng ngày trên cùng tuyến.",
                ) from exc
            return

        parts = target_key.split(":")
        cid = uuid.UUID(parts[1])
        action = parts[2]
        if action == "contract":
            s_on = _parse_date(after["starts_on"], "starts_on")
            e_on = _parse_date(after["ends_on"], "ends_on")
            rids = [uuid.UUID(str(x)) for x in after["route_ids"]]
            cc_id = uuid.uuid4()
            try:
                self.db.execute(
                    text(
                        """
                        INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on, document_url)
                        VALUES (:id, :cid, :cno, :at, :dno, :s, :e, :doc)
                        """
                    ),
                    {
                        "id": cc_id,
                        "cid": cid,
                        "cno": str(after["contract_no"]).strip(),
                        "at": str(after["award_type"]).strip(),
                        "dno": str(after["decision_no"]).strip(),
                        "s": s_on,
                        "e": e_on,
                        "doc": after.get("document_url"),
                    },
                )
                for rid in rids:
                    self.db.execute(
                        text(
                            "INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to) "
                            "VALUES (:cc, :r, :s, :e)"
                        ),
                        {"cc": cc_id, "r": rid, "s": s_on, "e": e_on},
                    )
                self.db.flush()
            except IntegrityError as exc:
                raise ProblemException(
                    status=409,
                    code="CONTRACT_ROUTE_OVERLAP",
                    title="Chồng ngày hợp đồng trên cùng tuyến",
                    detail="Không thể duyệt hai hợp đồng chồng ngày trên cùng một tuyến.",
                ) from exc
        elif action == "reopen":
            self.db.execute(
                text("UPDATE transport_companies SET status = 'PENDING', status_reason = NULL WHERE id = :id"),
                {"id": cid},
            )
            self.try_auto_activate_company(cid)
        elif action == "terminate":
            affected_user_ids = list(
                self.db.execute(
                    text(
                        """
                        SELECT DISTINCT u.id FROM users u
                        JOIN user_roles ur ON ur.user_id = u.id
                        WHERE u.company_id = :c
                          AND ur.role IN ('MANAGER', 'IT', 'CREW', 'CASHIER')
                        """
                    ),
                    {"c": cid},
                ).scalars()
            )
            self.db.execute(
                text("UPDATE transport_companies SET status = 'TERMINATED', status_reason = :r WHERE id = :id"),
                {"id": cid, "r": str(after.get("reason") or "Chấm dứt hợp đồng")},
            )
            # Khóa tài khoản quản lý và IT
            self.db.execute(
                text(
                    """
                    UPDATE users u SET status = 'LOCKED'
                    WHERE u.company_id = :c
                      AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role IN ('MANAGER', 'IT'))
                    """
                ),
                {"c": cid},
            )
            # Thu hồi mọi thiết bị của đơn vị
            self.db.execute(
                text("UPDATE devices SET status = 'REVOKED', revoked_at = now() WHERE company_id = :c AND status <> 'REVOKED'"),
                {"c": cid},
            )
            # Gỡ vai trò nhân viên (giữ nguyên PASSENGER và ví cá nhân)
            self.db.execute(
                text(
                    """
                    DELETE FROM user_roles ur
                    USING users u
                    WHERE ur.user_id = u.id AND u.company_id = :c AND ur.role IN ('CREW', 'CASHIER')
                    """
                ),
                {"c": cid},
            )
            for uid in affected_user_ids:
                revoke_trusted_browsers(self.db, uid, "COMPANY_TERMINATED")


def run_company_jobs() -> None:
    """Việc định kỳ BE10: tự kích hoạt đơn vị đủ điều kiện, chuyển tuyến theo ngày hợp đồng, và nhắc hạn 90/30 ngày."""
    import json

    today = _today_vn()
    with Session(get_app_engine()) as db:
        svc = Be10Service(db)
        changed = False

        # 1. Tự kích hoạt đơn vị PENDING đủ điều kiện
        pending = db.execute(text("SELECT id FROM transport_companies WHERE status = 'PENDING'")).all()
        for (cid,) in pending:
            if svc.try_auto_activate_company(cid, on_date=today):
                changed = True

        # 2. Chuyển đơn vị khai thác của tuyến khi hợp đồng mới tới ngày hiệu lực
        res_switch = db.execute(
            text(
                """
                UPDATE routes r
                SET company_id = cc.company_id
                FROM contract_routes cr
                JOIN company_contracts cc ON cc.id = cr.contract_id
                WHERE cr.route_id = r.id
                  AND cr.valid_from <= :d AND cr.valid_to >= :d
                  AND r.company_id IS DISTINCT FROM cc.company_id
                """
            ),
            {"d": today},
        )
        if res_switch.rowcount:
            changed = True

        # Helper: gửi nhắc hạn một lần duy nhất cho từng (user, kind, target_id, milestone_days)
        def _notify_once(user_id: uuid.UUID, kind: str, target_id: str, days: int, title: str, body: str) -> None:
            nonlocal changed
            exists = db.execute(
                text(
                    """
                    SELECT 1 FROM notifications
                    WHERE user_id = :u AND kind = :k
                      AND data->>'target_id' = :tid
                      AND COALESCE((data->>'days')::int, -1) = :days
                    LIMIT 1
                    """
                ),
                {"u": user_id, "k": kind, "tid": target_id, "days": days},
            ).first()
            if exists:
                return
            db.execute(
                text(
                    """
                    INSERT INTO notifications (id, user_id, kind, title, body, data)
                    VALUES (:id, :u, :k, :title, :body, CAST(:data AS jsonb))
                    """
                ),
                {
                    "id": uuid.uuid4(),
                    "u": user_id,
                    "k": kind,
                    "title": title,
                    "body": body,
                    "data": json.dumps({"target_id": target_id, "days": days, "audience": "ADMIN"}),
                },
            )
            changed = True

        # 3. Nhắc hợp đồng còn <= 90 ngày và <= 30 ngày (mỗi mốc 1 lần)
        contracts = db.execute(
            text(
                """
                SELECT cc.id, cc.company_id, cc.contract_no, cc.ends_on, tc.name AS company_name
                FROM company_contracts cc
                JOIN transport_companies tc ON tc.id = cc.company_id
                WHERE tc.status <> 'TERMINATED'
                  AND cc.ends_on >= :d AND cc.ends_on <= :d90
                """
            ),
            {"d": today, "d90": today + timedelta(days=90)},
        ).mappings().all()
        if contracts:
            global_admins = [
                r[0]
                for r in db.execute(
                    text(
                        """
                        SELECT DISTINCT u.id FROM users u
                        JOIN user_roles ur ON ur.user_id = u.id
                        WHERE u.status = 'ACTIVE' AND (ur.role = 'ADMIN' OR (ur.role = 'MANAGER' AND ur.scope = 'CENTER_OPS'))
                        """
                    )
                ).all()
            ]
            for c in contracts:
                days_left = (c["ends_on"] - today).days
                milestone = 30 if days_left <= 30 else 90
                comp_mgrs = [
                    r[0]
                    for r in db.execute(
                        text(
                            """
                            SELECT DISTINCT u.id FROM users u
                            JOIN user_roles ur ON ur.user_id = u.id
                            WHERE u.company_id = :cid AND u.status = 'ACTIVE' AND ur.role = 'MANAGER'
                            """
                        ),
                        {"cid": c["company_id"]},
                    ).all()
                ]
                for uid in set(global_admins + comp_mgrs):
                    _notify_once(
                        uid,
                        "CONTRACT_EXPIRING",
                        str(c["id"]),
                        milestone,
                        f"Hợp đồng sắp hết hạn ({milestone} ngày)",
                        f"Hợp đồng {c['contract_no']} của {c['company_name']} hết hạn ngày {c['ends_on']:%d/%m/%Y}.",
                    )

        # 4. Nhắc phù hiệu xe còn <= 30 ngày (mỗi xe 1 lần)
        vehicles = db.execute(
            text(
                """
                SELECT v.id, v.company_id, v.plate, v.badge_expires_on
                FROM vehicles v
                JOIN transport_companies tc ON tc.id = v.company_id
                WHERE v.status = 'ACTIVE' AND tc.status <> 'TERMINATED'
                  AND v.badge_expires_on >= :d AND v.badge_expires_on <= :d30
                """
            ),
            {"d": today, "d30": today + timedelta(days=30)},
        ).mappings().all()
        for v in vehicles:
            comp_mgrs = [
                r[0]
                for r in db.execute(
                    text(
                        """
                        SELECT DISTINCT u.id FROM users u
                        JOIN user_roles ur ON ur.user_id = u.id
                        WHERE u.company_id = :cid AND u.status = 'ACTIVE' AND ur.role = 'MANAGER'
                        """
                    ),
                    {"cid": v["company_id"]},
                ).all()
            ]
            for uid in comp_mgrs:
                _notify_once(
                    uid,
                    "VEHICLE_BADGE_EXPIRING",
                    str(v["id"]),
                    30,
                    "Phù hiệu xe sắp hết hạn (30 ngày)",
                    f"Xe {v['plate']} hết hạn phù hiệu ngày {v['badge_expires_on']:%d/%m/%Y}.",
                )

        if changed:
            db.commit()
