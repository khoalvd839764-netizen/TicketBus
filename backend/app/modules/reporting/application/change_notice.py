"""Tên tuyến theo ngày hiệu lực và thông báo thay đổi tuyến, giá (docs/04-functions/change-approval.md)."""
from __future__ import annotations

import json
import logging
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import get_app_engine

logger = logging.getLogger(__name__)

# Server tắt lâu hơn số ngày này thì thôi nhắc yêu cầu đó
REMIND_CATCHUP_DAYS = 7
RIDE_WINDOW_DAYS = 30

# Chính sách làm đổi số tiền khách trả: (kiểu giá trị, câu mô tả). Khóa ngoài danh sách không báo.
CUSTOMER_POLICIES: dict[str, tuple[str, str]] = {
    "CAP_DAY_ENABLED": ("bool", "trần giá ngày"),
    "CAP_WEEK_ENABLED": ("bool", "trần giá tuần"),
    "CAP_DAY_RIDES": ("rides", "trần giá ngày"),
    "CAP_WEEK_RIDES": ("rides", "trần giá tuần"),
    "TRANSFER_MINUTES": ("minutes", "thời gian chuyển tuyến được miễn chặng sau"),
    "STUDENT_PERCENT": ("percent", "mức giảm cho học sinh, sinh viên"),
    "CHILD_FARE": ("money", "giá vé trẻ em"),
    "ELDERLY_FARE": ("money", "giá vé người cao tuổi"),
    "INFANT_MAX_AGE": ("under_age", "tuổi trẻ nhỏ được miễn vé"),
    "CHILD_MAX_AGE": ("under_age", "tuổi được mua vé trẻ em"),
    "ELDERLY_MIN_AGE": ("from_age", "tuổi được ưu đãi người cao tuổi"),
    "MIN_TOPUP": ("money", "số tiền nạp tối thiểu"),
}
PASS_NAMES = {
    "DAY": "Vé ngày",
    "WEEK": "Vé tuần",
    "MONTH_ROUTE": "Vé tháng một tuyến",
    "MONTH_ALL": "Vé tháng toàn mạng",
}
MODE_NAMES = {"FLAT": "đồng giá", "STOP_COUNT": "theo số trạm"}


def _today_vn() -> date:
    return datetime.now(ZoneInfo(get_settings().business_timezone)).date()


def _money(v: Any) -> str:
    n = int(v)
    return "miễn phí" if n == 0 else f"{n:,}".replace(",", ".") + "đ"


def _dmy(d: date) -> str:
    return d.strftime("%d/%m/%Y")


def _upper_first(s: str) -> str:
    return s[:1].upper() + s[1:]


# ---------- Tên tuyến ----------
def route_name_on(db: Any, route_id: uuid.UUID, on: date) -> str | None:
    """Tên tuyến dùng vào ngày `on`: bản đổi tên mới nhất đã tới ngày, chưa có thì tên đang dùng."""
    return db.execute(
        text(
            """
            SELECT COALESCE(
                (SELECT v.name FROM route_versions v
                 WHERE v.route_id = r.id AND v.name IS NOT NULL AND v.valid_from <= :d
                 ORDER BY v.valid_from DESC LIMIT 1),
                r.name)
            FROM routes r WHERE r.id = :id
            """
        ),
        {"id": route_id, "d": on},
    ).scalar_one_or_none()


def apply_route_names(db: Any, today: date) -> int:
    """Đổi `routes.name` cho các bản đã tới ngày hiệu lực. Chạy lại bao nhiêu lần cũng được."""
    return db.execute(
        text(
            """
            UPDATE routes r SET name = v.name
            FROM (
                SELECT DISTINCT ON (route_id) route_id, name
                FROM route_versions
                WHERE name IS NOT NULL AND valid_from <= :d
                ORDER BY route_id, valid_from DESC
            ) v
            WHERE v.route_id = r.id AND r.name IS DISTINCT FROM v.name
            """
        ),
        {"d": today},
    ).rowcount


# ---------- Soạn nội dung ----------
def _valid(on_param: str = "d") -> str:
    return f"valid_from <= :{on_param} AND (valid_to IS NULL OR valid_to >= :{on_param})"


def _policy(db: Any, key: str, on: date) -> str | None:
    return db.execute(
        text(f"SELECT value FROM fare_policies WHERE key = :k AND {_valid()} ORDER BY valid_from DESC LIMIT 1"),
        {"k": key, "d": on},
    ).scalar_one_or_none()


def _base_fare(db: Any, fg: uuid.UUID, on: date) -> int | None:
    return db.execute(
        text(f"SELECT base_fare FROM fare_group_prices WHERE fare_group_id = :fg AND {_valid()} ORDER BY valid_from DESC LIMIT 1"),
        {"fg": fg, "d": on},
    ).scalar_one_or_none()


def _bands_text(db: Any, fg: uuid.UUID, on: date) -> str:
    rows = db.execute(
        text(f"SELECT from_stops, to_stops, fare FROM fare_stop_bands WHERE fare_group_id = :fg AND {_valid()} ORDER BY from_stops"),
        {"fg": fg, "d": on},
    ).all()
    return ", ".join(
        (f"{lo}–{hi} trạm" if hi is not None else f"từ {lo} trạm") + f" {_money(fare)}" for lo, hi, fare in rows
    )


def _group_name(db: Any, fg: uuid.UUID) -> str:
    return db.execute(text("SELECT name FROM fare_groups WHERE id = :id"), {"id": fg}).scalar_one()


def _scope_routes(db: Any, scope: dict[str, Any], on: date) -> list[uuid.UUID] | None:
    """Tuyến bị ảnh hưởng; None = mọi tuyến."""
    if scope["type"] == "all":
        return None
    if scope["type"] == "route":
        return [uuid.UUID(scope["id"])]
    extra = ""
    if scope.get("mode") == "STOP_COUNT":
        extra = "AND rv.fare_mode = 'STOP_COUNT'"
    elif scope.get("mode") == "FLAT":
        # Giá gốc không đụng tuyến tính theo số trạm đã có bảng bậc
        extra = """AND (rv.fare_mode = 'FLAT' OR NOT EXISTS (
                       SELECT 1 FROM fare_stop_bands b WHERE b.fare_group_id = rv.fare_group_id
                         AND b.valid_from <= :d AND (b.valid_to IS NULL OR b.valid_to >= :d)))"""
    rows = db.execute(
        text(
            f"""
            SELECT rv.route_id FROM route_versions rv
            WHERE rv.fare_group_id = :fg AND rv.valid_from <= :d AND (rv.valid_to IS NULL OR rv.valid_to >= :d) {extra}
            """
        ),
        {"fg": uuid.UUID(scope["id"]), "d": on},
    )
    return [r[0] for r in rows]


def _route_list(db: Any, ids: list[uuid.UUID]) -> str:
    refs = [r[0] for r in db.execute(text("SELECT ref FROM routes WHERE id = ANY(:ids) ORDER BY length(ref), ref"), {"ids": ids})]
    more = f" và {len(refs) - 5} tuyến khác" if len(refs) > 5 else ""
    return "Tuyến " + ", ".join(refs[:5]) + more


def _exit_set(db: Any, value: str | None, on: date) -> set[str]:
    """Rỗng = theo mặc định hệ thống; NONE = tắt hết."""
    raw = value or _policy(db, "EXIT_METHODS", on) or "APP,READER"
    return {x.strip().upper() for x in raw.split(",")} & {"APP", "READER"}


def _exit_text(methods: set[str]) -> str:
    parts = [label for key, label in (("APP", "trên ứng dụng"), ("READER", "tại đầu đọc cửa ra")) if key in methods]
    return " hoặc ".join(parts) or "không áp dụng"


def _notice(
    kind: str, title: str, subject: str | None, lines: list[str], eff: date, scope: dict[str, Any], now_lines: list[str] | None = None
) -> dict[str, Any] | None:
    """`lines` áp dụng từ ngày hiệu lực; `now_lines` có hiệu lực ngay khi duyệt nên không nhắc lại."""
    body = reminder = None
    if lines:
        joined = "; ".join(lines)
        body = f"{subject}: {joined} từ {_dmy(eff)}." if subject else f"Từ {_dmy(eff)}: {joined}."
        reminder = body
    if now_lines:
        extra = f"{_upper_first('; '.join(now_lines))}, có hiệu lực ngay."
        body = f"{body} {extra}" if body else f"{subject}: {extra[:1].lower()}{extra[1:]}"
    if not body:
        return None
    return {
        "kind": kind,
        "scope": scope,
        "title": title,
        "body": body,
        "reminder_title": f"Nhắc lại: {title[:1].lower()}{title[1:]}",
        "reminder_body": reminder,
    }


def _fare_notice(db: Any, tkey: str, eff: date) -> dict[str, Any] | None:
    prev = eff - timedelta(days=1)
    head, _, rest = tkey.partition(":")
    if tkey.startswith("fare_group:new:"):
        return None  # nhóm mới chưa có tuyến nên chưa đổi tiền của ai
    lines: list[str] = []
    title = "Thay đổi giá vé"
    if head in ("fare_group", "fare_stop_bands"):
        fg = uuid.UUID(rest)
        scope = {"type": "group", "id": str(fg), "mode": "FLAT" if head == "fare_group" else "STOP_COUNT"}
        if head == "fare_group":
            old, new = _base_fare(db, fg, prev), _base_fare(db, fg, eff)
            if old != new:
                lines.append(f"giá vé đổi từ {_money(old)} thành {_money(new)}" if old is not None else f"giá vé là {_money(new)}")
        else:
            old_b, new_b = _bands_text(db, fg, prev), _bands_text(db, fg, eff)
            if old_b != new_b:
                lines.append(f"giá theo số trạm đổi từ ({old_b}) thành ({new_b})" if old_b else f"giá theo số trạm là ({new_b})")
        ids = _scope_routes(db, scope, eff)
        subject = _route_list(db, ids) if ids else f"Nhóm giá {_group_name(db, fg)}"
        return _notice("FARE_CHANGE", title, subject, lines, eff, scope)
    if head == "pass_price":
        pass_kind, _, fg_part = rest.partition(":")
        fg = None if fg_part in ("", "ALL") else uuid.UUID(fg_part)
        sql = text(
            f"""
            SELECT price FROM pass_prices
            WHERE kind = :k AND fare_group_id IS NOT DISTINCT FROM CAST(:fg AS uuid) AND {_valid()}
            ORDER BY valid_from DESC LIMIT 1
            """
        )
        old, new = (db.execute(sql, {"k": pass_kind, "fg": fg, "d": d}).scalar_one_or_none() for d in (prev, eff))
        if old != new:
            lines.append(f"giá đổi từ {_money(old)} thành {_money(new)}" if old is not None else f"giá là {_money(new)}")
        subject = PASS_NAMES[pass_kind] + (f" (nhóm giá {_group_name(db, fg)})" if fg else "")
        scope = {"type": "group", "id": str(fg)} if fg else {"type": "all"}
        return _notice("FARE_CHANGE", "Thay đổi giá vé kỳ", subject, lines, eff, scope)
    if tkey == "time_bands":
        sql = text(f"SELECT start_time, end_time, discount_percent FROM time_bands WHERE {_valid()} ORDER BY start_time")

        def bands(on: date) -> str:
            return ", ".join(f"{s:%H:%M}–{e:%H:%M} giảm {p}%" for s, e, p in db.execute(sql, {"d": on}))

        old_t, new_t = bands(prev), bands(eff)
        if old_t != new_t:
            if not new_t:
                lines.append(f"không còn giảm giá theo khung giờ (trước đây {old_t})")
            elif old_t:
                lines.append(f"khung giờ giảm giá đổi từ ({old_t}) thành ({new_t})")
            else:
                lines.append(f"có khung giờ giảm giá ({new_t})")
        return _notice("FARE_CHANGE", "Thay đổi khung giờ giảm giá", None, lines, eff, {"type": "all"})
    return None


def _policy_text(style: str, label: str, old: str | None, new: str) -> str | None:
    if style == "bool":
        def on(v: str) -> bool:
            return v.strip().lower() in ("true", "1", "yes")

        if old is not None and on(old) == on(new):
            return None
        return f"{'áp dụng' if on(new) else 'ngừng áp dụng'} {label}"
    fmt = {
        "money": _money,
        "rides": lambda v: f"{int(v)} lượt",
        "minutes": lambda v: f"{int(v)} phút",
        "percent": lambda v: f"{int(v)}%",
        "under_age": lambda v: f"dưới {int(v)} tuổi",
        "from_age": lambda v: f"từ {int(v)} tuổi",
    }[style]
    if old is None:
        return f"{label} là {fmt(new)}"
    if int(old) == int(new):
        return None
    return f"{label} đổi từ {fmt(old)} thành {fmt(new)}"


def _policy_notice(db: Any, keys: list[str], eff: date) -> dict[str, Any] | None:
    lines = []
    for key in CUSTOMER_POLICIES:
        if key not in keys:
            continue
        style, label = CUSTOMER_POLICIES[key]
        line = _policy_text(style, label, _policy(db, key, eff - timedelta(days=1)), _policy(db, key, eff))
        if line:
            lines.append(line)
    return _notice("FARE_CHANGE", "Thay đổi chính sách giá vé", None, lines, eff, {"type": "all"})


def _route_notice(db: Any, route_id: uuid.UUID, before: dict[str, Any], after: dict[str, Any], eff: date) -> dict[str, Any] | None:
    prev = eff - timedelta(days=1)
    ref = db.execute(text("SELECT ref FROM routes WHERE id = :id"), {"id": route_id}).scalar_one()
    sql = text(f"SELECT fare_group_id, fare_mode, exit_methods FROM route_versions WHERE route_id = :id AND {_valid()}")
    old = db.execute(sql, {"id": route_id, "d": prev}).mappings().first()
    new = db.execute(sql, {"id": route_id, "d": eff}).mappings().one()

    def price(v: Any, on: date) -> str:
        bands = _bands_text(db, v["fare_group_id"], on) if v["fare_mode"] == "STOP_COUNT" else ""
        base = _base_fare(db, v["fare_group_id"], on)
        return f"({bands})" if bands else _money(base or 0)

    lines: list[str] = []
    scope = {"type": "route", "id": str(route_id)}
    if old is None:
        lines.append(f"mở tuyến “{route_name_on(db, route_id, eff)}”, giá vé {price(new, eff)}")
    else:
        old_name, new_name = route_name_on(db, route_id, prev), route_name_on(db, route_id, eff)
        if old_name != new_name:
            lines.append(f"tên tuyến đổi từ “{old_name}” thành “{new_name}”")
        mode_changed = old["fare_mode"] != new["fare_mode"]
        if mode_changed:
            lines.append(f"cách tính giá đổi từ {MODE_NAMES[old['fare_mode']]} thành {MODE_NAMES[new['fare_mode']]}")
        if mode_changed or old["fare_group_id"] != new["fare_group_id"]:
            old_price, new_price = price(old, prev), price(new, eff)
            if old_price != new_price:
                lines.append(f"giá vé đổi từ {old_price} thành {new_price}")
            elif old["fare_group_id"] != new["fare_group_id"]:
                lines.append(
                    f"nhóm giá vé đổi từ “{_group_name(db, old['fare_group_id'])}” thành “{_group_name(db, new['fare_group_id'])}”"
                )
        if new["fare_mode"] == "STOP_COUNT":
            new_exit = _exit_set(db, new["exit_methods"], eff)
            if mode_changed:
                lines.append(f"xác nhận xuống xe: {_exit_text(new_exit)}")
            else:
                old_exit = _exit_set(db, old["exit_methods"], prev)
                if old_exit != new_exit:
                    lines.append(f"cách xác nhận xuống xe đổi từ {_exit_text(old_exit)} thành {_exit_text(new_exit)}")

    now_lines: list[str] = []
    if "exit_methods_suspended" in after:
        was, now = (
            {x.strip().upper() for x in str(v or "").split(",")} & {"APP", "READER"}
            for v in (before.get("exit_methods_suspended"), after.get("exit_methods_suspended"))
        )
        if was - now:
            now_lines.append(f"bật lại xác nhận xuống xe {_exit_text(was - now).replace(' hoặc ', ' và ')}")
        if now - was:
            now_lines.append(f"tạm tắt xác nhận xuống xe {_exit_text(now - was).replace(' hoặc ', ' và ')}")
    return _notice("ROUTE_CHANGE", f"Thay đổi tuyến {ref}", f"Tuyến {ref}", lines, eff, scope, now_lines)


def build_notice(db: Any, row: dict[str, Any], eff: date, new_route_id: uuid.UUID | None = None) -> dict[str, Any] | None:
    """Gọi SAU khi đã ghi bản mới: giá trị cũ đọc ở ngày trước hiệu lực, mới ở ngày hiệu lực."""
    kind, tkey, after = row["kind"], row["target_key"], row["after"] or {}
    if kind == "FARE":
        return _fare_notice(db, tkey, eff)
    if kind == "POLICY":
        keys = list(after.get("policies") or {}) if tkey == "policies:batch" else [tkey.split(":", 1)[1]]
        return _policy_notice(db, keys, eff)
    if kind == "ROUTE":
        rid = new_route_id or uuid.UUID(tkey.split(":", 1)[1])
        return _route_notice(db, rid, row.get("before") or {}, after, eff)
    return None


# ---------- Gửi ----------
_INSERT = """
    INSERT INTO notifications (id, user_id, kind, title, body, data)
    SELECT gen_random_uuid(), p.uid, :kind, :title, :body,
           CAST(:data AS jsonb) || jsonb_build_object('audience', CAST(:audience AS text))
    FROM people p
    JOIN users u ON u.id = p.uid AND u.status = 'ACTIVE'
    ON CONFLICT DO NOTHING
"""


def send_notice(
    db: Any, cr_id: uuid.UUID, notice: dict[str, Any], eff: date, *, phase: str, on: date, at: datetime
) -> None:
    """Mỗi vai một câu INSERT ... SELECT. `on`: ngày lấy tuyến bị ảnh hưởng; `at`: thời điểm tính người nhận."""
    reminder = phase == "EFFECTIVE"
    body = notice["reminder_body" if reminder else "body"]
    if not body:
        return
    routes = _scope_routes(db, notice["scope"], on)
    params: dict[str, Any] = {
        "kind": notice["kind"],
        "title": notice["reminder_title" if reminder else "title"],
        "body": body,
        "data": json.dumps({"change_request_id": str(cr_id), "phase": phase, "effective_from": eff.isoformat()}),
        "since": at - timedelta(days=RIDE_WINDOW_DAYS),
        "at": at,
        "d": on,
        "prev": on - timedelta(days=1),
        "eff": eff,
        "routes": routes,
    }
    ride_join = pass_filter = staff_filter = ""
    if routes is not None:
        ride_join = "JOIN trips t ON t.id = sl.trip_id JOIN shifts sh ON sh.id = t.shift_id AND sh.route_id = ANY(:routes)"
        # Xét cả cấu hình ngay trước ngày đổi: vé theo nhóm giá cũ sắp hết dùng được cũng cần biết
        pass_filter = """AND EXISTS (
            SELECT 1 FROM route_versions rv
            WHERE rv.route_id = ANY(:routes) AND rv.valid_from <= :d AND (rv.valid_to IS NULL OR rv.valid_to >= :prev)
              AND (ps.fare_group_id IS NULL OR ps.fare_group_id = rv.fare_group_id)
              AND (ps.kind <> 'MONTH_ROUTE' OR EXISTS (
                    SELECT 1 FROM pass_routes pr WHERE pr.pass_id = ps.id AND pr.route_id = rv.route_id)))"""
        staff_filter = "AND sa.route_id = ANY(:routes)"

    db.execute(
        text(
            f"""
            WITH rides AS (
                SELECT DISTINCT sl.user_id, sl.card_id, sl.child_pass_id
                FROM scan_logs sl {ride_join}
                WHERE sl.tap = 'ON' AND sl.pos_result = 'GREEN' AND sl.scanned_at >= :since AND sl.scanned_at < :at
            ), riders AS (
                SELECT user_id AS uid FROM rides WHERE user_id IS NOT NULL
                UNION SELECT c.owner_user_id FROM rides r JOIN physical_cards c ON c.id = r.card_id
                UNION SELECT cp.guardian_user_id FROM rides r JOIN child_passes cp ON cp.id = r.child_pass_id
                UNION SELECT ps.user_id FROM passes ps
                    WHERE ps.cancelled_at IS NULL
                      AND (ps.valid_until >= :at OR (ps.activated_at IS NULL AND ps.activate_before >= :at))
                      {pass_filter}
            ), people AS (
                SELECT uid FROM riders
                UNION SELECT c.managed_by_user_id FROM riders r JOIN physical_cards c ON c.owner_user_id = r.uid
                    WHERE c.managed_by_user_id IS NOT NULL AND c.status <> 'RETURNED'
            )
            {_INSERT}
            """
        ),
        {**params, "audience": "PASSENGER"},
    )
    db.execute(
        text(
            f"""
            WITH people AS (
                SELECT DISTINCT sa.user_id AS uid
                FROM shift_assignments sa
                JOIN users s ON s.id = sa.user_id AND s.company_id = sa.company_id
                WHERE sa.work_date >= :eff AND sa.status IN ('PUBLISHED', 'OPEN', 'DONE') {staff_filter}
                  AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = sa.user_id AND ur.role IN ('CREW', 'CASHIER'))
            )
            {_INSERT}
            """
        ),
        {**params, "audience": "STAFF"},
    )


def notify_approval(db: Any, row: dict[str, Any], eff: date, new_route_id: uuid.UUID | None = None) -> None:
    """Trong cùng giao dịch duyệt: gửi ngay và lưu nội dung để nhắc vào ngày hiệu lực."""
    notice = build_notice(db, row, eff, new_route_id)
    if not notice:
        return
    db.execute(
        text("UPDATE change_requests SET notice = CAST(:n AS jsonb) WHERE id = :id"),
        {"id": row["id"], "n": json.dumps(notice, ensure_ascii=False)},
    )
    send_notice(db, row["id"], notice, eff, phase="APPROVED", on=eff, at=datetime.now(timezone.utc))


def send_due_reminders(today: date, at: datetime) -> None:
    engine = get_app_engine()
    with engine.connect() as conn:
        due = [
            r[0]
            for r in conn.execute(
                text(
                    """
                    SELECT id FROM change_requests
                    WHERE status = 'APPROVED' AND notice IS NOT NULL AND reminded_at IS NULL
                      AND effective_from BETWEEN :from AND :d
                    ORDER BY effective_from
                    """
                ),
                {"from": today - timedelta(days=REMIND_CATCHUP_DAYS), "d": today},
            )
        ]
    for cr_id in due:
        try:
            with engine.begin() as conn:
                # Giành yêu cầu: tiến trình chạy song song chờ ở đây rồi thấy đã nhắc
                row = conn.execute(
                    text(
                        """
                        UPDATE change_requests SET reminded_at = now()
                        WHERE id = :id AND reminded_at IS NULL
                        RETURNING notice, effective_from
                        """
                    ),
                    {"id": cr_id},
                ).first()
                if row:
                    send_notice(conn, cr_id, row[0], row[1], phase="EFFECTIVE", on=today, at=at)
        except Exception:
            logger.exception("Không gửi được nhắc thay đổi %s", cr_id)


def run_change_jobs(today: date | None = None) -> None:
    """Tác vụ định kỳ. `today` chỉ truyền khi kiểm thử."""
    at = datetime.now(timezone.utc)
    if today is None:
        today = _today_vn()
    else:
        tz = ZoneInfo(get_settings().business_timezone)
        at = datetime.combine(today, time(23, 59), tzinfo=tz)
    with get_app_engine().begin() as conn:
        apply_route_names(conn, today)
    send_due_reminders(today, at)
