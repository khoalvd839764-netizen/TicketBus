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
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    return ReportingService(report_db).get_dashboard(scope)


@router.get("/api/v1/admin/reports/phone-only-exits")
def get_phone_only_exits_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    _scope: DataScope = Depends(require_roles("MANAGER:CENTER", "ADMIN")),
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


@router.get("/api/v1/admin/reports/{kind}")
def get_admin_report(
    kind: str,
    date_from: str = Query(alias="from"),
    date_to: str = Query(alias="to"),
    group_by: str = Query(default="company"),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER", "MANAGER:COMPANY")),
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
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER", "MANAGER:COMPANY")),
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
