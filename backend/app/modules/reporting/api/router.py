from __future__ import annotations

from datetime import date

from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.database import get_report_db
from app.core.security import DataScope, require_roles
from app.core.xlsx import XLSX_MEDIA_TYPE
from app.modules.reporting.api.be08_router import router as be08_router
from app.modules.reporting.application.service import ReportingService

router = APIRouter(tags=["reporting"])
router.include_router(be08_router)


@router.get("/api/v1/admin/dashboard")
def get_admin_dashboard(
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    return ReportingService(report_db).get_dashboard(scope)


@router.get("/api/v1/admin/reports/phone-only-exits")
def get_phone_only_exits_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "ADMIN")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """BE07: báo cáo tỷ lệ lượt xác nhận xuống PHONE_ONLY theo tuyến."""
    from sqlalchemy import text as sql_text
    rows = report_db.execute(
        sql_text(
            """
            SELECT r.id AS route_id, r.ref, r.name,
                   COUNT(off_sl.id) AS total_app_exits,
                   COUNT(off_sl.id) FILTER (WHERE off_sl.gps_check = 'PHONE_ONLY') AS phone_only_exits
            FROM scan_logs off_sl
            JOIN scan_logs on_sl ON on_sl.id = off_sl.matched_on_id
            JOIN trips t ON t.id = on_sl.trip_id
            JOIN shifts sh ON sh.id = t.shift_id
            JOIN routes r ON r.id = sh.route_id
            WHERE off_sl.tap = 'OFF'
              AND off_sl.method = 'APP_GPS'
              AND (off_sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN :d1 AND :d2
            GROUP BY r.id, r.ref, r.name
            ORDER BY r.ref ASC
            """
        ),
        {"d1": from_date, "d2": to_date},
    ).mappings().all()
    total = sum(int(r["total_app_exits"]) for r in rows)
    phone_only = sum(int(r["phone_only_exits"]) for r in rows)
    by_route = [
        {
            "route_id": str(r["route_id"]),
            "ref": r["ref"],
            "name": r["name"],
            "total_app_exits": int(r["total_app_exits"]),
            "phone_only_exits": int(r["phone_only_exits"]),
            "phone_only_pct": round(int(r["phone_only_exits"]) * 100.0 / int(r["total_app_exits"]), 1)
            if int(r["total_app_exits"]) > 0
            else 0.0,
        }
        for r in rows
    ]
    return {
        "from_date": from_date.isoformat(),
        "to_date": to_date.isoformat(),
        "total_app_exits": total,
        "phone_only_exits": phone_only,
        "phone_only_pct": round(phone_only * 100.0 / total, 1) if total > 0 else 0.0,
        "by_route": by_route,
    }


@router.get("/api/v1/admin/reports/schedule-adherence")
def get_schedule_adherence_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    route_id: str | None = Query(default=None),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """BE09: báo cáo kế hoạch so với thực tế (lọc theo shifts.company_id, không lộ số liệu khi đổi chủ tuyến)."""
    import uuid as _uuid
    from sqlalchemy import text as sql_text

    cid = _uuid.UUID(company_id) if (scope.global_access and company_id) else (None if scope.global_access else scope.company_id)
    rid = _uuid.UUID(route_id) if route_id else None
    match_min = int(
        report_db.execute(sql_text("SELECT value FROM ops_settings WHERE key = 'TRIP_MATCH_MINUTES'")).scalar_one_or_none()
        or "30"
    )
    clauses = ["sa.work_date BETWEEN :d1 AND :d2", "sa.status <> 'CANCELLED'"]
    params: dict[str, Any] = {"d1": from_date, "d2": to_date}
    if cid:
        clauses.append("sa.company_id = :cid")
        params["cid"] = cid
    if rid:
        clauses.append("sa.route_id = :rid")
        params["rid"] = rid

    planned_rows = report_db.execute(
        sql_text(
            f"""
            SELECT sa.id AS sa_id, sa.work_date, sa.route_id, r.ref AS route_ref, r.name AS route_name,
                   pt.id AS pt_id, pt.departure_time, tt.direction
            FROM shift_assignments sa
            JOIN shift_assignment_trips sat ON sat.shift_assignment_id = sa.id
            JOIN planned_trips pt ON pt.id = sat.planned_trip_id
            JOIN timetables tt ON tt.id = pt.timetable_id
            JOIN routes r ON r.id = sa.route_id
            WHERE {' AND '.join(clauses)}
            ORDER BY sa.work_date ASC, pt.departure_time ASC
            """
        ),
        params,
    ).mappings().all()

    trip_clauses = ["(tr.started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN :d1 AND :d2"]
    if cid:
        trip_clauses.append("sh.company_id = :cid")
    if rid:
        trip_clauses.append("sh.route_id = :rid")
    actual_rows = report_db.execute(
        sql_text(
            f"""
            SELECT tr.id, tr.shift_id, tr.planned_trip_id, tr.direction, tr.started_at,
                   sh.shift_assignment_id, sh.route_id, r.ref AS route_ref, r.name AS route_name,
                   (tr.started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS trip_date,
                   (tr.started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time AS trip_time
            FROM trips tr
            JOIN shifts sh ON sh.id = tr.shift_id
            JOIN routes r ON r.id = sh.route_id
            WHERE {' AND '.join(trip_clauses)}
            ORDER BY tr.started_at ASC
            """
        ),
        params,
    ).mappings().all()

    used_actual: set[str] = set()
    on_time = late = missed = unscheduled = 0
    by_route: dict[str, dict[str, Any]] = {}

    def _rb(r_id: str, r_ref: str, r_name: str) -> dict[str, Any]:
        return by_route.setdefault(
            r_id,
            {"route_id": r_id, "ref": r_ref, "name": r_name, "planned": 0, "on_time": 0, "late": 0, "missed": 0, "unscheduled": 0},
        )

    for p in planned_rows:
        rb = _rb(str(p["route_id"]), p["route_ref"], p["route_name"])
        rb["planned"] += 1
        p_min = p["departure_time"].hour * 60 + p["departure_time"].minute
        best = None
        best_diff = 10**9
        for a in actual_rows:
            aid = str(a["id"])
            if aid in used_actual:
                continue
            if a["planned_trip_id"] == p["pt_id"]:
                best = a
                a_min = a["trip_time"].hour * 60 + a["trip_time"].minute
                best_diff = a_min - p_min
                break
            if (
                a["trip_date"] == p["work_date"]
                and a["route_id"] == p["route_id"]
                and a["direction"] == p["direction"]
            ):
                a_min = a["trip_time"].hour * 60 + a["trip_time"].minute
                diff = abs(a_min - p_min)
                if diff <= match_min and diff < abs(best_diff):
                    best = a
                    best_diff = a_min - p_min
        if best is None:
            missed += 1
            rb["missed"] += 1
        else:
            used_actual.add(str(best["id"]))
            if best_diff <= 5:
                on_time += 1
                rb["on_time"] += 1
            else:
                late += 1
                rb["late"] += 1

    for a in actual_rows:
        if str(a["id"]) not in used_actual:
            unscheduled += 1
            rb = _rb(str(a["route_id"]), a["route_ref"], a["route_name"])
            rb["unscheduled"] += 1

    total_planned = len(planned_rows)
    adherence_pct = round((on_time + late) * 100.0 / total_planned, 1) if total_planned > 0 else 100.0
    return {
        "from_date": from_date.isoformat(),
        "to_date": to_date.isoformat(),
        "total_planned": total_planned,
        "on_time": on_time,
        "late": late,
        "missed": missed,
        "unscheduled": unscheduled,
        "adherence_pct": adherence_pct,
        "by_route": list(by_route.values()),
    }


@router.get("/api/v1/admin/reports/offline-sync")
def get_offline_sync_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """BE09: báo cáo mất mạng và đồng bộ POS (lọc theo shifts.company_id)."""
    import uuid as _uuid
    from sqlalchemy import text as sql_text

    cid = _uuid.UUID(company_id) if (scope.global_access and company_id) else (None if scope.global_access else scope.company_id)
    clauses = ["(sl.scanned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN :d1 AND :d2"]
    params: dict[str, Any] = {"d1": from_date, "d2": to_date}
    if cid:
        clauses.append("sh.company_id = :cid")
        params["cid"] = cid

    rows = report_db.execute(
        sql_text(
            f"""
            SELECT d.id AS device_id, d.name AS device_name,
                   COUNT(sl.id) AS total_scans,
                   COUNT(sl.id) FILTER (WHERE sl.mode = 'OFFLINE') AS offline_scans,
                   AVG(EXTRACT(EPOCH FROM (sl.synced_at - sl.scanned_at)))
                       FILTER (WHERE sl.mode = 'OFFLINE' AND sl.synced_at IS NOT NULL) AS avg_delay_s
            FROM scan_logs sl
            JOIN trips t ON t.id = sl.trip_id
            JOIN shifts sh ON sh.id = t.shift_id
            JOIN devices d ON d.id = sl.device_id
            WHERE {' AND '.join(clauses)}
            GROUP BY d.id, d.name
            ORDER BY offline_scans DESC, total_scans DESC
            """
        ),
        params,
    ).mappings().all()
    total = sum(int(r["total_scans"]) for r in rows)
    offline = sum(int(r["offline_scans"]) for r in rows)
    return {
        "from_date": from_date.isoformat(),
        "to_date": to_date.isoformat(),
        "total_scans": total,
        "offline_scans": offline,
        "offline_pct": round(offline * 100.0 / total, 1) if total > 0 else 0.0,
        "by_device": [
            {
                "device_id": str(r["device_id"]),
                "device_name": r["device_name"],
                "total_scans": int(r["total_scans"]),
                "offline_scans": int(r["offline_scans"]),
                "avg_delay_s": round(float(r["avg_delay_s"]), 1) if r["avg_delay_s"] is not None else 0.0,
            }
            for r in rows
        ],
    }


@router.get("/api/v1/admin/reports/{kind}")
def get_admin_report(
    kind: str,
    date_from: str = Query(alias="from"),
    date_to: str = Query(alias="to"),
    group_by: str = Query(default="company"),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    return ReportingService(report_db).get_report(
        scope, kind=kind, date_from=date_from, date_to=date_to, group_by=group_by
    )


@router.get("/api/v1/admin/reports/{kind}/export")
def export_admin_report(
    kind: str,
    date_from: str = Query(alias="from"),
    date_to: str = Query(alias="to"),
    group_by: str = Query(default="company"),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> Response:
    content = ReportingService(report_db).export_report_xlsx(
        scope, kind=kind, date_from=date_from, date_to=date_to, group_by=group_by
    )
    filename = f"ticketbus-{kind}-{date_from}-{date_to}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
