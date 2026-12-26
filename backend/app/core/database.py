from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager
from zoneinfo import ZoneInfo

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

_app_engine: Engine | None = None
_report_engine: Engine | None = None
_app_session_factory: sessionmaker[Session] | None = None
_report_session_factory: sessionmaker[Session] | None = None


def _create_engine(url: str) -> Engine:
    # Đặt múi giờ lúc mở kết nối để CURRENT_DATE đúng ngày làm việc; ZoneInfo chặn tên lạ
    tz = ZoneInfo(get_settings().business_timezone).key
    return create_engine(url, pool_pre_ping=True, future=True, connect_args={"options": f"-c timezone={tz}"})


def get_app_engine() -> Engine:
    global _app_engine, _app_session_factory
    if _app_engine is None:
        settings = get_settings()
        _app_engine = _create_engine(settings.effective_app_db_url())
        _app_session_factory = sessionmaker(bind=_app_engine, autoflush=False, expire_on_commit=False)
    return _app_engine


def get_report_engine() -> Engine:
    global _report_engine, _report_session_factory
    if _report_engine is None:
        settings = get_settings()
        _report_engine = _create_engine(settings.effective_report_db_url())
        _report_session_factory = sessionmaker(bind=_report_engine, autoflush=False, expire_on_commit=False)
    return _report_engine


def reset_engines() -> None:
    global _app_engine, _report_engine, _app_session_factory, _report_session_factory
    if _app_engine is not None:
        _app_engine.dispose()
    if _report_engine is not None:
        _report_engine.dispose()
    _app_engine = None
    _report_engine = None
    _app_session_factory = None
    _report_session_factory = None


def get_db() -> Generator[Session, None, None]:
    get_app_engine()
    assert _app_session_factory is not None
    session = _app_session_factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_report_db() -> Generator[Session, None, None]:
    get_report_engine()
    assert _report_session_factory is not None
    session = _report_session_factory()
    try:
        yield session
    finally:
        session.close()


@contextmanager
def transaction(session: Session) -> Generator[Session, None, None]:
    """Bọc một khối ghi vào cùng giao dịch database."""
    if session.in_transaction():
        with session.begin_nested():
            yield session
    else:
        with session.begin():
            yield session
