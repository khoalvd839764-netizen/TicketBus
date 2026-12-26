from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.app_version import reject_old_app, router as app_version_router
from app.core.config import get_settings
from app.core.database import get_app_engine
from app.core.errors import register_exception_handlers
from app.core.scheduler import AdvisoryLockScheduler
from app.core.security import public_endpoint, verify_default_deny_routes
from app.modules.fare_wallet.api.router import router as fare_wallet_router
from app.modules.identity.api.be10_router import router as be10_router
from app.modules.identity.api.dev_otp_router import router as dev_otp_router
from app.modules.identity.api.router import router as identity_router
from app.modules.identity.api.support_router import router as support_router
from app.modules.identity.application.be10_service import run_company_jobs
from app.modules.pos_ops.api.counter_router import router as counter_router
from app.modules.pos_ops.api.exit_reader_router import router as exit_reader_router
from app.modules.pos_ops.api.exit_signal_router import router as exit_signal_router
from app.modules.pos_ops.api.deposit_router import router as deposit_router
from app.modules.pos_ops.api.incident_router import router as incident_router
from app.modules.pos_ops.api.pickup_router import router as pickup_router
from app.modules.pos_ops.api.router import router as pos_ops_router
from app.modules.pos_ops.application.exit_signal_service import (
    run_exit_signal_cleanup_job,
    run_vehicle_positions_cleanup_job,
)
from app.modules.pos_ops.application.pickup_service import run_pickup_cleanup_job
from app.modules.reporting.api.feedback_router import router as feedback_router
from app.modules.reporting.api.router import router as reporting_router
from app.modules.reporting.application.change_notice import run_change_jobs
from app.modules.route_crowding.api.router import router as route_router
from app.modules.route_crowding.application.journey_service import warm_journey_graph
from app.modules.scheduling.api.be09_router import router as be09_router
from app.modules.scheduling.api.router import router as scheduling_router
from app.modules.scheduling.api.staff_router import router as staff_router
from app.modules.scheduling.application.be09_service import run_absence_expiry_job


logger = logging.getLogger(__name__)


async def _keep_journey_graph_warm() -> None:
    # Bộ nhớ riêng của tiến trình này nên không dùng bộ hẹn giờ có khóa chung
    while True:
        try:
            await asyncio.to_thread(warm_journey_graph)
        except Exception:
            logger.exception("Không dựng sẵn được sơ đồ tuyến")
        await asyncio.sleep(300)


def create_app() -> FastAPI:
    settings = get_settings()
    settings.check_secrets()
    scheduler = AdvisoryLockScheduler()
    # Đổi tên tuyến tới ngày hiệu lực và nhắc thay đổi tuyến, giá
    scheduler.register("change_jobs", 300, run_change_jobs)
    scheduler.register("company_jobs", 300, run_company_jobs)
    scheduler.register("absence_expiry_jobs", 300, run_absence_expiry_job)
    scheduler.register("exit_signal_cleanup", 3600, run_exit_signal_cleanup_job)
    scheduler.register("pickup_cleanup", 3600, run_pickup_cleanup_job)
    scheduler.register("vehicle_positions_cleanup", 3600, run_vehicle_positions_cleanup_job)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        tasks = [*scheduler.start(), asyncio.create_task(_keep_journey_graph_warm())]
        try:
            yield
        finally:
            await scheduler.stop(tasks)

    app = FastAPI(title="TicketBus API", version="0.1.0", lifespan=lifespan, dependencies=[Depends(reject_old_app)])

    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)

    @app.get("/api/v1/health")
    @app.get("/healthz")
    @public_endpoint
    def health() -> dict[str, object]:
        db_status = "ok"
        try:
            with get_app_engine().connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception:
            db_status = "error"
        module_status = "ok" if db_status == "ok" else "degraded"
        return {
            "status": "ok" if db_status == "ok" else "degraded",
            "service": settings.service_name,
            "env": settings.app_env,
            "db": db_status,
            "modules": {
                "identity": module_status,
                "fare_wallet": module_status,
                "route_crowding": module_status,
                "scheduling": module_status,
                "pos_ops": module_status,
                "reporting": module_status,
            },
        }

    app.include_router(app_version_router)
    app.include_router(counter_router)
    app.include_router(dev_otp_router)
    app.include_router(identity_router)
    app.include_router(be10_router)
    app.include_router(support_router)
    app.include_router(route_router)
    app.include_router(fare_wallet_router)
    app.include_router(scheduling_router)
    app.include_router(be09_router)
    app.include_router(staff_router)
    app.include_router(pos_ops_router)
    app.include_router(exit_reader_router)
    app.include_router(exit_signal_router)
    app.include_router(pickup_router)
    app.include_router(incident_router)
    app.include_router(deposit_router)
    app.include_router(feedback_router)
    app.include_router(reporting_router)

    # Mặc định từ chối: ứng dụng không khởi động nếu có endpoint thiếu khai báo quyền
    verify_default_deny_routes(app)
    return app


app = create_app()
