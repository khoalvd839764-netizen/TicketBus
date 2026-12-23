from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.database import get_report_db
from app.core.security import DataScope, require_roles
from app.core.xlsx import XLSX_MEDIA_TYPE
from app.modules.reporting.application.service import ReportingService

router = APIRouter(tags=["reporting"])


@router.get("/api/v1/admin/dashboard")
def get_admin_dashboard(
    scope: DataScope = Depends(require_roles("ADMIN", "MANAGER:CENTER", "MANAGER:COMPANY")),
    report_db: Session = Depends(get_report_db),
) -> dict[str, Any]:
    return ReportingService(report_db).get_dashboard(scope)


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
