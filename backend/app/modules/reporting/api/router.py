from __future__ import annotations

from datetime import date

from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.database import get_db, get_report_db
from app.core.security import DataScope, require_roles
from app.core.xlsx import XLSX_MEDIA_TYPE
from app.modules.reporting.api.be08_router import router as be08_router
from app.modules.reporting.application.service import ReportingService

router = APIRouter(tags=["reporting"])
router.include_router(be08_router)


@router.get("/api/v1/admin/dashboard/attention")
def get_admin_dashboard_attention(
    scope: DataScope = Depends(require_roles("ADMIN")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    return ReportingService(report_db).get_attention(scope)


@router.get("/api/v1/admin/dashboard/company-attention")
def get_company_dashboard_attention(
    scope: DataScope = Depends(require_roles("MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    return ReportingService(report_db).get_company_attention(scope)


@router.get("/api/v1/admin/dashboard/center-attention")
def get_center_dashboard_attention(
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return ReportingService(db).get_center_attention(scope)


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
    scope: DataScope = Depends(require_roles("MANAGER:CENTER_OPS", "ADMIN")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """BE07: báo cáo tỷ lệ lượt xác nhận xuống PHONE_ONLY theo tuyến."""
    return ReportingService(report_db).get_phone_only_exits_report(
        scope, from_date=from_date, to_date=to_date
    )


@router.get("/api/v1/admin/reports/schedule-adherence/export")
def export_schedule_adherence_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    route_id: str | None = Query(default=None),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> Response:
    content = ReportingService(report_db).export_schedule_adherence_xlsx(
        scope,
        from_date=from_date,
        to_date=to_date,
        route_id=route_id,
        company_id=company_id,
    )
    filename = f"ticketbus-schedule-adherence-{from_date.isoformat()}-{to_date.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/v1/admin/reports/schedule-adherence")
def get_schedule_adherence_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    route_id: str | None = Query(default=None),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """BE09: báo cáo kế hoạch so với thực tế (lọc theo shifts.company_id, không lộ số liệu khi đổi chủ tuyến)."""
    return ReportingService(report_db).get_schedule_adherence_report(
        scope,
        from_date=from_date,
        to_date=to_date,
        route_id=route_id,
        company_id=company_id,
    )


@router.get("/api/v1/admin/reports/offline-sync/export")
def export_offline_sync_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> Response:
    content = ReportingService(report_db).export_offline_sync_xlsx(
        scope,
        from_date=from_date,
        to_date=to_date,
        company_id=company_id,
    )
    filename = f"ticketbus-offline-sync-{from_date.isoformat()}-{to_date.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/v1/admin/reports/offline-sync")
def get_offline_sync_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """BE09: báo cáo mất mạng và đồng bộ POS (lọc theo shifts.company_id)."""
    return ReportingService(report_db).get_offline_sync_report(
        scope,
        from_date=from_date,
        to_date=to_date,
        company_id=company_id,
    )


@router.get("/api/v1/admin/reports/complaints/export")
def export_complaints_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_CARE")),
    report_db: Session = Depends(get_report_db),
) -> Response:
    content = ReportingService(report_db).export_complaints_xlsx(
        scope, from_date=from_date, to_date=to_date
    )
    filename = f"ticketbus-complaints-{from_date.isoformat()}-{to_date.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/v1/admin/reports/complaints")
def get_complaints_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_CARE")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """Báo cáo khiếu nại và hoàn tiền (chỉ Vé và khách hàng, Admin)."""
    return ReportingService(report_db).get_complaints_report(
        scope, from_date=from_date, to_date=to_date
    )


@router.get("/api/v1/admin/reports/service-quality/export")
def export_service_quality_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS")),
    report_db: Session = Depends(get_report_db),
) -> Response:
    content = ReportingService(report_db).export_service_quality_xlsx(
        scope, from_date=from_date, to_date=to_date, company_id=company_id
    )
    filename = f"ticketbus-service-quality-{from_date.isoformat()}-{to_date.isoformat()}.xlsx"
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/v1/admin/reports/service-quality")
def get_service_quality_report(
    from_date: date = Query(...),
    to_date: date = Query(...),
    company_id: str | None = Query(default=None),
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER_OPS")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    """Báo cáo chất lượng phục vụ theo đơn vị, tuyến (chỉ số đếm, không lộ PII hay nội dung phản ánh)."""
    return ReportingService(report_db).get_service_quality_report(
        scope, from_date=from_date, to_date=to_date, company_id=company_id
    )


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
