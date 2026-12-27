from __future__ import annotations

import calendar
import uuid
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import ProblemException


def parse_month_range(month: str) -> tuple[date, date]:
    """Chuẩn hóa chuỗi YYYY-MM (hoặc YYYY-MM-01) sang (ngày đầu tháng, ngày cuối tháng)."""
    try:
        parts = month.strip().split("-")
        if len(parts) not in (2, 3):
            raise ValueError("bad format")
        y, m = int(parts[0]), int(parts[1])
        if len(parts) == 3 and int(parts[2]) != 1:
            raise ValueError("not first day")
        last = calendar.monthrange(y, m)[1]
        return date(y, m, 1), date(y, m, last)
    except Exception as exc:
        raise ProblemException(
            status=422,
            code="VALIDATION_ERROR",
            title="Tháng không hợp lệ",
            detail="month phải có dạng YYYY-MM.",
        ) from exc


def count_trips_for_assignment(
    db: Session,
    *,
    role: str,
    vehicle_plate: str | None,
    start_at: datetime,
    end_at: datetime,
) -> int:
    """Đếm số chuyến tính công cho một ca phân công (dùng chung Web Admin và App Nhân viên).

    Quy tắc theo staff-app.md:
    - Chỉ tính cho vai trò CREW (tài xế và tiếp viên đều được tính dù không giữ POS).
    - Khớp theo xe (shifts.vehicle_plate) trong nửa khoảng [start_at, end_at) để
      chuyến bắt đầu đúng giờ đổi ca không bị tính hai lần.
    """
    if role != "CREW" or not vehicle_plate:
        return 0
    cnt: Any = db.execute(
        text(
            """
            SELECT COUNT(DISTINCT t.id)
            FROM trips t
            JOIN shifts sh ON sh.id = t.shift_id
            WHERE sh.vehicle_plate = :plate
              AND t.started_at >= :start_at
              AND t.started_at < :end_at
            """
        ),
        {"plate": vehicle_plate, "start_at": start_at, "end_at": end_at},
    ).scalar_one()
    return int(cnt)


def paid_shift_hours(
    duty: str,
    unit: str,
    start_at: datetime,
    end_at: datetime,
    worked_seconds: Any,
) -> float:
    """Số giờ tính lương (dùng chung Web Admin và App Nhân viên).

    Thu ngân lương giờ: tổng giờ các ca quầy đã đóng (ca chưa đóng chưa tính).
    Nhiệm vụ khác (tài xế không mở ca POS): giờ của ca được phân.
    """
    if duty == "CASHIER" and unit == "HOUR":
        return round(max(0.0, float(worked_seconds or 0)) / 3600.0, 2)
    return round((end_at - start_at).total_seconds() / 3600.0, 2)


def has_earned(trips: int, start_at: datetime) -> bool:
    """Ca chưa bắt đầu thì chưa có công: không cộng giờ của lịch tương lai (dùng chung hai bên)."""
    return trips > 0 or start_at <= datetime.now(timezone.utc)


def _serialize_adjustment(r: Any) -> dict[str, Any]:
    return {
        "id": str(r["id"]),
        "company_id": str(r["company_id"]),
        "user_id": str(r["user_id"]),
        "user_name": r["user_name"],
        "month": r["month"].strftime("%Y-%m"),
        "kind": r["kind"],
        "amount": int(r["amount"]),
        "reason": r["reason"],
        "corrects_id": str(r["corrects_id"]) if r["corrects_id"] else None,
        "status": r["status"],
        "created_by": str(r["created_by"]),
        "created_by_name": r["created_by_name"],
        "created_at": r["created_at"].isoformat(),
        "reviewed_by": str(r["reviewed_by"]) if r["reviewed_by"] else None,
        "reviewed_by_name": r["reviewed_by_name"],
        "reviewed_at": r["reviewed_at"].isoformat() if r["reviewed_at"] else None,
        "review_note": r["review_note"],
        "voided_by": str(r["voided_by"]) if r["voided_by"] else None,
        "voided_by_name": r["voided_by_name"],
        "voided_at": r["voided_at"].isoformat() if r["voided_at"] else None,
        "void_reason": r["void_reason"],
    }


def compute_monthly_payroll(
    db: Session,
    *,
    month: str,
    company_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    """Hàm tính lương tạm tính dùng chung cho Web Admin (`payroll_preview`) và App Nhân viên (`get_payroll`).

    - Tách riêng từng chức danh khi một người làm nhiều chức danh trong tháng.
    - Thưởng theo mốc (`pay_bonus_rules`):
      - `TRIPS`: cộng `amount` cho mọi chuyến trong tháng của chức danh đó.
      - `DAYS`: cộng một lần `amount` theo số ngày công có ca được tính lương ở chức danh đó.
      - Mỗi loại mốc chỉ lấy mốc cao nhất đã đạt; trả kèm mốc kế tiếp nếu còn mốc cao hơn.
    - Khoản riêng (`pay_adjustments`): chỉ cộng khoản `APPROVED`.
    """
    first_day, last_day = parse_month_range(month)
    norm_month = first_day.strftime("%Y-%m")

    clauses = [
        "sa.work_date BETWEEN :d1 AND :d2",
        "sa.user_id IS NOT NULL",
        "sa.status NOT IN ('CANCELLED', 'NEEDS_REPLACEMENT')",
    ]
    params: dict[str, Any] = {"d1": first_day, "d2": last_day}
    if company_id is not None:
        clauses.append("sa.company_id = :cid")
        params["cid"] = company_id
    if user_id is not None:
        clauses.append("sa.user_id = :uid")
        params["uid"] = user_id

    rows = (
        db.execute(
            text(
                f"""
                SELECT sa.id AS sa_id, sa.user_id, COALESCE(u.full_name, u.username, '') AS full_name,
                       sa.company_id, sa.work_date, sa.role, sa.duty,
                       sa.vehicle_plate, sa.counter_location, sa.start_at, sa.end_at, sa.status,
                       r.ref AS route_ref,
                       COALESCE(sa.duty, CASE WHEN sa.role = 'CASHIER' THEN 'CASHIER' ELSE 'ATTENDANT' END) AS eff_duty,
                       sh.opened_at, sh.closed_at, sh.worked_seconds,
                       pr.unit, pr.rate AS rate
                FROM shift_assignments sa
                JOIN users u ON u.id = sa.user_id
                LEFT JOIN routes r ON r.id = sa.route_id
                LEFT JOIN LATERAL (
                    SELECT MIN(opened_at) AS opened_at, MAX(closed_at) AS closed_at,
                           SUM(EXTRACT(EPOCH FROM (closed_at - opened_at))) FILTER (WHERE closed_at IS NOT NULL) AS worked_seconds
                    FROM shifts
                    WHERE shift_assignment_id = sa.id
                ) sh ON TRUE
                LEFT JOIN LATERAL (
                    SELECT unit, rate FROM pay_rates
                    WHERE company_id = sa.company_id
                      AND duty = COALESCE(sa.duty, CASE WHEN sa.role = 'CASHIER' THEN 'CASHIER' ELSE 'ATTENDANT' END)
                      AND valid_from <= sa.work_date AND (valid_to IS NULL OR valid_to >= sa.work_date)
                    ORDER BY valid_from DESC, created_at DESC LIMIT 1
                ) pr ON TRUE
                WHERE {' AND '.join(clauses)}
                  AND NOT EXISTS (
                      SELECT 1 FROM staff_absences ab
                      WHERE ab.user_id = sa.user_id AND ab.status = 'APPROVED'
                        AND ab.from_date <= sa.work_date AND ab.to_date >= sa.work_date
                  )
                ORDER BY u.full_name ASC, sa.work_date ASC, sa.start_at ASC
                """
            ),
            params,
        )
        .mappings()
        .all()
    )

    # Tải toàn bộ mốc thưởng hiệu lực trong tháng
    bonus_clauses = ["valid_from <= :d1", "(valid_to IS NULL OR valid_to >= :d1)"]
    bonus_params: dict[str, Any] = {"d1": first_day}
    if company_id is not None:
        bonus_clauses.append("company_id = :cid")
        bonus_params["cid"] = company_id
    bonus_rows = (
        db.execute(
            text(
                f"""
                SELECT DISTINCT ON (company_id, duty, metric, threshold)
                       id, company_id, duty, metric, threshold, amount, valid_from, valid_to
                FROM pay_bonus_rules
                WHERE {' AND '.join(bonus_clauses)}
                -- Cùng mốc: bản đặt sau thắng, để sửa được số nhập nhầm trong tháng
                ORDER BY company_id, duty, metric, threshold, valid_from DESC, created_at DESC
                """
            ),
            bonus_params,
        )
        .mappings()
        .all()
    )
    rules_by_key: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
    for br in bonus_rows:
        rules_by_key.setdefault((str(br["company_id"]), br["duty"], br["metric"]), []).append(dict(br))

    # Tải các khoản riêng trong tháng
    adj_clauses = ["pa.month = :d1"]
    adj_params: dict[str, Any] = {"d1": first_day}
    if company_id is not None:
        adj_clauses.append("pa.company_id = :cid")
        adj_params["cid"] = company_id
    if user_id is not None:
        adj_clauses.append("pa.user_id = :uid")
        adj_params["uid"] = user_id
    adj_rows = (
        db.execute(
            text(
                f"""
                SELECT pa.*,
                       COALESCE(u.full_name, u.username, '') AS user_name,
                       COALESCE(uc.full_name, uc.username, '') AS created_by_name,
                       COALESCE(ur.full_name, ur.username) AS reviewed_by_name,
                       COALESCE(uv.full_name, uv.username) AS voided_by_name
                FROM pay_adjustments pa
                JOIN users u ON u.id = pa.user_id
                JOIN users uc ON uc.id = pa.created_by
                LEFT JOIN users ur ON ur.id = pa.reviewed_by
                LEFT JOIN users uv ON uv.id = pa.voided_by
                WHERE {' AND '.join(adj_clauses)}
                ORDER BY pa.created_at DESC
                """
            ),
            adj_params,
        )
        .mappings()
        .all()
    )
    all_adjustments = [_serialize_adjustment(r) for r in adj_rows]
    approved_by_user: dict[str, list[dict[str, Any]]] = {}
    all_adj_by_user: dict[str, list[dict[str, Any]]] = {}
    user_meta: dict[str, dict[str, str]] = {}
    for a in all_adjustments:
        uid = a["user_id"]
        all_adj_by_user.setdefault(uid, []).append(a)
        if a["status"] == "APPROVED":
            approved_by_user.setdefault(uid, []).append(a)
            user_meta.setdefault(uid, {"full_name": a["user_name"], "company_id": a["company_id"]})

    # Gom ca theo người -> chức danh
    # Khóa gồm cả đơn vị: người chuyển đơn vị giữa tháng thì mốc thưởng tính riêng từng nơi
    per_user_duties: dict[str, dict[tuple[str, str], dict[str, Any]]] = {}
    shift_lines_by_user: dict[str, list[dict[str, Any]]] = {}
    missing_duties: set[str] = set()

    for r in rows:
        trips_c = count_trips_for_assignment(
            db,
            role=r["role"],
            vehicle_plate=r["vehicle_plate"],
            start_at=r["start_at"],
            end_at=r["end_at"],
        )
        if not has_earned(trips_c, r["start_at"]):
            continue
        uid = str(r["user_id"])
        cid_s = str(r["company_id"])
        duty_key = str(r["eff_duty"])
        user_meta[uid] = {"full_name": r["full_name"], "company_id": cid_s}

        missing_rate = r["rate"] is None
        if missing_rate:
            missing_duties.add(duty_key)
        rate = int(r["rate"] or 0)
        unit = r["unit"] or ("HOUR" if duty_key == "CASHIER" else "TRIP")
        hrs = paid_shift_hours(duty_key, unit, r["start_at"], r["end_at"], r["worked_seconds"])
        pay = trips_c * rate if unit == "TRIP" else int(round(hrs * rate))

        d_bucket = per_user_duties.setdefault(uid, {}).setdefault(
            (cid_s, duty_key),
            {
                "duty": duty_key,
                "shifts_count": 0,
                "trips_count": 0,
                "hours": 0.0,
                "work_dates": set(),
                "base_pay": 0,
                "missing_rate": False,
            },
        )
        d_bucket["shifts_count"] += 1
        d_bucket["trips_count"] += trips_c
        d_bucket["hours"] = round(d_bucket["hours"] + hrs, 2)
        d_bucket["work_dates"].add(r["work_date"])
        d_bucket["base_pay"] += pay
        if missing_rate:
            d_bucket["missing_rate"] = True

        shift_lines_by_user.setdefault(uid, []).append(
            {
                "assignment_id": str(r["sa_id"]),
                "company_id": r["company_id"],
                "work_date": r["work_date"],
                "role": r["role"],
                "duty": duty_key,
                "unit": unit,
                "rate": rate,
                "missing_rate": missing_rate,
                "trips_count": trips_c,
                "hours": hrs,
                "amount": pay,
                "vehicle_plate": r["vehicle_plate"],
                "route_ref": r["route_ref"],
                "counter_location": r["counter_location"],
                "start_at": r["start_at"],
                "end_at": r["end_at"],
                "opened_at": r["opened_at"],
                "closed_at": r["closed_at"],
            }
        )

    # Tổng hợp theo từng nhân viên
    all_user_ids = sorted(
        set(per_user_duties.keys()) | set(approved_by_user.keys()),
        key=lambda u: user_meta[u]["full_name"].lower(),
    )
    users_summary: list[dict[str, Any]] = []
    for uid in all_user_ids:
        meta = user_meta[uid]
        duty_map = per_user_duties.get(uid, {})
        by_duty: list[dict[str, Any]] = []
        user_bonuses: list[dict[str, Any]] = []
        user_next_milestones: list[dict[str, Any]] = []
        base_pay_total = 0
        bonus_pay_total = 0
        shifts_total = 0
        trips_total = 0
        hours_total = 0.0
        work_dates_all: set[date] = set()
        any_missing_rate = False

        for cid_s, duty_key in sorted(duty_map.keys()):
            b = duty_map[(cid_s, duty_key)]
            work_days = len(b["work_dates"])
            work_dates_all |= b["work_dates"]
            duty_bonuses: list[dict[str, Any]] = []
            duty_next: list[dict[str, Any]] = []
            duty_bonus_pay = 0

            for metric, current_val in (("TRIPS", b["trips_count"]), ("DAYS", work_days)):
                rules = rules_by_key.get((cid_s, duty_key, metric), [])
                if not rules:
                    continue
                achieved = [rl for rl in rules if int(rl["threshold"]) <= current_val]
                if achieved:
                    best = max(achieved, key=lambda rl: (int(rl["threshold"]), int(rl["amount"])))
                    unit_amt = int(best["amount"])
                    b_total = unit_amt * current_val if metric == "TRIPS" else unit_amt
                    duty_bonus_pay += b_total
                    item_b = {
                        "rule_id": str(best["id"]),
                        "duty": duty_key,
                        "metric": metric,
                        "threshold": int(best["threshold"]),
                        "unit_amount": unit_amt,
                        "achieved_value": current_val,
                        "amount": b_total,
                    }
                    duty_bonuses.append(item_b)
                    user_bonuses.append(item_b)
                higher = [rl for rl in rules if int(rl["threshold"]) > current_val]
                if higher:
                    nxt = min(higher, key=lambda rl: int(rl["threshold"]))
                    item_n = {
                        "rule_id": str(nxt["id"]),
                        "duty": duty_key,
                        "metric": metric,
                        "threshold": int(nxt["threshold"]),
                        "amount": int(nxt["amount"]),
                        "current": current_val,
                        "remaining": int(nxt["threshold"]) - current_val,
                    }
                    duty_next.append(item_n)
                    user_next_milestones.append(item_n)

            base_pay_total += b["base_pay"]
            bonus_pay_total += duty_bonus_pay
            shifts_total += b["shifts_count"]
            trips_total += b["trips_count"]
            hours_total = round(hours_total + b["hours"], 2)
            if b["missing_rate"]:
                any_missing_rate = True
            by_duty.append(
                {
                    "duty": duty_key,
                    "shifts_count": b["shifts_count"],
                    "trips_count": b["trips_count"],
                    "hours": b["hours"],
                    "work_days": work_days,
                    "base_pay": b["base_pay"],
                    "bonus_pay": duty_bonus_pay,
                    "missing_rate": b["missing_rate"],
                    "bonuses": duty_bonuses,
                    "next_milestones": duty_next,
                }
            )

        approved_adjs = approved_by_user.get(uid, [])
        adjustment_pay = sum(a["amount"] for a in approved_adjs)
        estimated_pay = base_pay_total + bonus_pay_total + adjustment_pay
        primary_duty = (
            max(by_duty, key=lambda x: x["shifts_count"])["duty"]
            if by_duty
            else "ATTENDANT"
        )
        users_summary.append(
            {
                "user_id": uid,
                "full_name": meta["full_name"],
                "duty": primary_duty,
                "duties": [d["duty"] for d in by_duty],
                "shifts_count": shifts_total,
                "trips_count": trips_total,
                "hours": hours_total,
                "work_days": len(work_dates_all),
                "base_pay": base_pay_total,
                "bonus_pay": bonus_pay_total,
                "adjustment_pay": adjustment_pay,
                "estimated_pay": estimated_pay,
                "missing_rate": any_missing_rate,
                "by_duty": by_duty,
                "bonuses": user_bonuses,
                "next_milestones": user_next_milestones,
                "approved_adjustments": approved_adjs,
                "adjustments": all_adj_by_user.get(uid, []),
            }
        )

    pending_adjustments = [a for a in all_adjustments if a["status"] == "PENDING"]
    return {
        "month": norm_month,
        "total_estimated_pay": sum(x["estimated_pay"] for x in users_summary),
        "pending_adjustments_count": len(pending_adjustments),
        "missing_rate_duties": sorted(missing_duties),
        "items": users_summary,
        "pending_adjustments": pending_adjustments,
        "shift_lines_by_user": shift_lines_by_user,
    }
