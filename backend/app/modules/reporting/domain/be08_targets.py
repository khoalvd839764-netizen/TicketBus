"""Đọc `target_key` và kiểm nội dung `after` của yêu cầu thay đổi (change-approval), không chạm DB."""
from __future__ import annotations

import re
import uuid
from datetime import time
from typing import Any, NamedTuple

from app.core.errors import ProblemException
from app.modules.fare_wallet.domain.vietqr import BANKS

PASS_KINDS = ("DAY", "WEEK", "MONTH_ROUTE", "MONTH_ALL")
EXIT_METHODS = {"APP", "READER"}
FARE_MODES = ("FLAT", "STOP_COUNT")
MAX_INT = 2_000_000_000
POLICY_BOOL_KEYS = {"CAP_DAY_ENABLED", "CAP_WEEK_ENABLED", "CHILD_QR_ENABLED"}
POLICY_INT_KEYS = {
    "MIN_TOPUP", "STUDENT_PERCENT", "TRANSFER_MINUTES", "CAP_DAY_RIDES", "CAP_WEEK_RIDES",
    "CHILD_FARE", "ELDERLY_FARE", "INFANT_MAX_AGE", "CHILD_MAX_AGE", "ELDERLY_MIN_AGE",
    "CHILD_DAILY_LIMIT", "COMPANION_MAX_CHILDREN", "REFUND_APPROVAL_LIMIT",
    "EXIT_WAIT_SECONDS", "EXIT_RADIUS_M", "EXIT_MAX_ACCURACY_M", "EXIT_SECOND_MEASURE_S",
    "EXIT_COUNTDOWN_S", "EXIT_LEAVE_DISTANCE_M", "EXIT_POLL_INTERVAL_S",
    "EXIT_BUS_VISIT_WINDOW_MIN", "EXIT_BUS_STALE_SECONDS", "EXIT_MATCH_HOURS",
    "EXIT_SIGNAL_TTL_S",
    "OFFLINE_EXIT_MAX_HOURS", "VEHICLE_POS_RETENTION_DAYS", "POS_GPS_INTERVAL_S",
    "STOP_MISMATCH_THRESHOLD", "STUDENT_EXPIRE_REMIND_DAYS", "CHILD_EXPIRE_REMIND_DAYS",
    "MANUAL_HIGH_MIN_SCANS", "MANUAL_HIGH_PERCENT", "DEVICE_PENDING_HOURS",
    "CROWDING_LOW_PCT", "CROWDING_HIGH_PCT", "CROWDING_DEFAULT_SEATS",
}
# Tham số gợi ý tuyến, báo xe đón: số dương; vận tốc được phép có phần thập phân
POLICY_POSITIVE_INT_KEYS = {
    "JOURNEY_WALK_MAX_M", "JOURNEY_TRANSFER_WALK_M", "JOURNEY_WAIT_MIN", "JOURNEY_TRANSFER_PENALTY_MIN",
    "PICKUP_TTL_MIN", "PICKUP_SHOW_STOPS", "PICKUP_RADIUS_M", "PICKUP_MAX_PER_HOUR",
}
POLICY_SPEED_KEYS = {"JOURNEY_WALK_KMH", "JOURNEY_BUS_KMH"}
_POLICY_KEY = re.compile(r"[A-Z][A-Z0-9_]*")


class Target(NamedTuple):
    type: str
    id: uuid.UUID | None = None  # nhóm giá hoặc tuyến
    name: str | None = None  # loại vé kỳ, khóa chính sách, mã tạm của tuyến mới


def invalid(detail: str) -> ProblemException:
    return ProblemException(status=422, code="VALIDATION_ERROR", title="Dữ liệu không hợp lệ", detail=detail)


def parse_uuid(value: Any, label: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except ValueError as exc:
        raise invalid(f"{label} không phải mã hợp lệ.") from exc


def parse_int(value: Any, label: str, *, lo: int = 0, hi: int = MAX_INT) -> int:
    if isinstance(value, str) and value.strip().isascii() and value.strip().isdigit():
        value = int(value.strip())
    if isinstance(value, bool) or not isinstance(value, int) or not lo <= value <= hi:
        raise invalid(f"{label} phải là số nguyên từ {lo} đến {hi}.")
    return value


def _text(value: Any, label: str) -> str:
    if not isinstance(value, str) or not value.strip() or "\x00" in value:
        raise invalid(f"{label} không được để trống.")
    return value


def _policy_key(value: str) -> str:
    if not _POLICY_KEY.fullmatch(value):
        raise invalid(f"Khóa chính sách không hợp lệ: {value!r}")
    return value


def parse_target(kind: str, target_key: str) -> Target:
    head, _, rest = target_key.partition(":")
    if kind == "COMPANY":
        return Target("company")
    if kind == "PAYEE" and target_key == "payee:VIETQR":
        return Target("payee")
    if kind == "FARE":
        if head == "fare_group" and rest.startswith("new:") and rest[4:]:
            return Target("fare_group_new", name=rest[4:])
        if head in ("fare_group", "fare_stop_bands"):
            return Target(head, parse_uuid(rest, "Nhóm giá trong target_key"))
        if head == "pass_price":
            pass_kind, _, fg = rest.partition(":")
            if pass_kind in PASS_KINDS:
                fg_id = None if fg in ("", "ALL") else parse_uuid(fg, "Nhóm giá trong target_key")
                return Target("pass_price", fg_id, pass_kind)
        if target_key == "time_bands":
            return Target("time_bands")
    if kind == "POLICY":
        if target_key == "policies:batch":
            return Target("policies_batch")
        if head == "policy":
            return Target("policy", name=_policy_key(rest))
    if kind == "ROUTE":
        if head == "route" and rest.startswith("new:"):
            return Target("route_new", name=rest[4:])
        if head == "route":
            return Target("route", parse_uuid(rest, "Tuyến trong target_key"))
    raise invalid(f"target_key không hỗ trợ: {target_key}")


def item_keys(kind: str, target_key: str, after: dict[str, Any]) -> set[str]:
    """Các mục mà yêu cầu này sửa, ở dạng chuẩn để so giao nhau giữa các yêu cầu đang chờ."""
    if kind == "REFUND":
        return {target_key}
    try:
        t = parse_target(kind, target_key)
    except ProblemException:
        return {target_key}  # dòng cũ lưu trước khi có kiểm
    if t.type == "policies_batch":
        policies = after.get("policies")
        return {f"policy:{k}" for k in policies} if isinstance(policies, dict) else set()
    if t.type == "policy":
        return {f"policy:{t.name}"}
    if t.type == "route_new":
        return {target_key, f"route_ref:{after.get('network') or 'HCMC'}:{after.get('ref')}"}
    if t.type == "company":
        return {target_key}
    if t.type == "fare_group_new":
        return {target_key, f"fare_group_name:{str(after.get('name') or '').strip().casefold()}"}
    return {f"{t.type}:{t.name or ''}:{t.id or 'ALL'}"}


def _policy_value(key: str, value: Any) -> None:
    label = f"Giá trị của {key}"
    if value is None or isinstance(value, (dict, list)) or not str(value).strip() or "\x00" in str(value):
        raise invalid(f"{label} không được để trống.")
    if key in POLICY_INT_KEYS:
        parse_int(value, label, hi=100 if key == "STUDENT_PERCENT" else MAX_INT)
    elif key in POLICY_POSITIVE_INT_KEYS:
        parse_int(value, label, lo=1, hi=1_000_000)
    elif key in POLICY_SPEED_KEYS:
        _speed(value, label)
    elif key in POLICY_BOOL_KEYS:
        if str(value).strip().lower() not in ("true", "false", "1", "0", "yes", "no"):
            raise invalid(f"{label} phải là true hoặc false.")
    elif key == "EXIT_METHODS":
        _exit_methods(value, label, allow_none=True)


def _speed(value: Any, label: str) -> None:
    text = str(value).strip()
    if isinstance(value, bool) or not re.fullmatch(r"[0-9]+(\.[0-9]+)?", text) or not 0.1 <= float(text) <= 200:
        raise invalid(f"{label} phải là số từ 0.1 đến 200 (dùng dấu chấm thập phân).")


def _exit_methods(value: Any, label: str, *, allow_none: bool = False) -> None:
    """Rỗng = theo mặc định; `NONE` (đứng một mình) = tắt hết."""
    if value is None or (allow_none and isinstance(value, str) and value.strip().upper() == "NONE"):
        return
    if not isinstance(value, str) or any(x.strip() and x.strip().upper() not in EXIT_METHODS for x in value.split(",")):
        extra = " hoặc NONE" if allow_none else ""
        raise invalid(f"{label} chỉ nhận APP, READER, cách nhau bằng dấu phẩy{extra}.")


def _dict_list(value: Any, label: str) -> list[dict[str, Any]]:
    if not isinstance(value, list) or not all(isinstance(x, dict) for x in value):
        raise invalid(f"{label} phải là danh sách.")
    return value


def _clock(value: Any) -> time:
    if isinstance(value, str) and re.fullmatch(r"\d{2}:\d{2}(:\d{2})?", value):
        try:
            return time.fromisoformat(value)
        except ValueError:
            pass
    raise invalid("Giờ của khung giờ phải có dạng HH:MM.")


def _stop_bands(after: dict[str, Any]) -> None:
    bands = _dict_list(after.get("bands"), "bands")
    if not bands:
        raise invalid("Phải có ít nhất một bậc số trạm.")
    spans: list[tuple[int, int]] = []
    for b in bands:
        lo = parse_int(b.get("from_stops"), "from_stops", lo=1)
        hi = MAX_INT if b.get("to_stops") is None else parse_int(b["to_stops"], "to_stops", lo=lo)
        parse_int(b.get("fare"), "Giá của bậc")
        spans.append((lo, hi))
    spans.sort()
    if spans[0][0] != 1:
        raise invalid("Bậc đầu tiên phải bắt đầu từ trạm 1.")
    for prev, nxt in zip(spans, spans[1:]):
        if nxt[0] <= prev[1]:
            raise invalid("Các bậc số trạm không được chồng nhau.")
        if nxt[0] != prev[1] + 1:
            raise invalid("Các bậc số trạm phải nối tiếp nhau, không được hở khoảng.")
    if spans[-1][1] != MAX_INT:
        raise invalid("Bậc cuối cùng phải để trống 'đến trạm' (áp dụng cho mọi số trạm trở lên).")


def validate_after(t: Target, after: dict[str, Any]) -> None:
    if "subsidized" in after and not isinstance(after["subsidized"], bool):
        raise invalid("subsidized phải là true hoặc false.")
    if t.type == "fare_group":
        parse_int(after.get("base_fare"), "Giá vé (base_fare)")
    elif t.type == "fare_group_new":
        if len(_text(after.get("name"), "Tên nhóm giá").strip()) > 100:
            raise invalid("Tên nhóm giá tối đa 100 ký tự.")
        parse_int(after.get("base_fare"), "Giá vé (base_fare)")
        if after.get("bands"):
            _stop_bands(after)
    elif t.type == "fare_stop_bands":
        _stop_bands(after)
    elif t.type == "pass_price":
        parse_int(after.get("price"), "Giá vé kỳ (price)")
    elif t.type == "time_bands":
        intervals: list[tuple[time, time]] = []
        for b in _dict_list(after.get("time_bands"), "time_bands"):
            st = _clock(b.get("start_time"))
            et = _clock(b.get("end_time"))
            if et <= st:
                raise invalid("Giờ kết thúc phải sau giờ bắt đầu.")
            parse_int(b.get("discount_percent"), "Phần trăm giảm", hi=100)
            intervals.append((st, et))
        intervals.sort()
        for prev, nxt in zip(intervals, intervals[1:]):
            if nxt[0] < prev[1]:
                raise invalid("Các khung giờ giảm giá không được chồng nhau.")
    elif t.type == "policy":
        _policy_value(t.name or "", after.get("value"))
    elif t.type == "policies_batch":
        policies = after.get("policies")
        if not isinstance(policies, dict) or not policies:
            raise invalid("policies phải có ít nhất một chính sách.")
        for key, value in policies.items():
            _policy_value(_policy_key(key), value)
    elif t.type in ("route", "route_new"):
        new = t.type == "route_new"
        if new:
            _text(after.get("ref"), "Số hiệu tuyến (ref)")
            _text(after.get("name"), "Tên tuyến")
            if after.get("network") is not None:
                _text(after["network"], "Mạng tuyến (network)")
        elif after.get("name") is not None and not isinstance(after["name"], str):
            raise invalid("Tên tuyến phải là chuỗi.")
        if new or after.get("fare_group_id"):
            parse_uuid(after.get("fare_group_id"), "fare_group_id")
        if after.get("fare_mode") and after["fare_mode"] not in FARE_MODES:
            raise invalid("fare_mode phải là FLAT hoặc STOP_COUNT.")
        _exit_methods(after.get("exit_methods"), "exit_methods", allow_none=True)
        _exit_methods(after.get("exit_methods_suspended"), "exit_methods_suspended")


def payee_account(after: dict[str, Any]) -> dict[str, str]:
    """Chuẩn hóa và kiểm tài khoản nhận tiền; dùng cho cả yêu cầu thay đổi lẫn mã xem thử."""
    bank_bin = str(after.get("bank_bin") or "").strip()
    number = str(after.get("account_number") or "").strip()
    name = str(after.get("account_name") or "").strip()
    if bank_bin not in BANKS:
        raise invalid("Chọn ngân hàng trong danh sách.")
    if not (number.isascii() and number.isalnum() and 4 <= len(number) <= 19):
        raise invalid("Số tài khoản gồm 4 đến 19 chữ số hoặc chữ cái không dấu, viết liền.")
    if not name or len(name) > 100 or "\x00" in name:
        raise invalid("Tên chủ tài khoản không được để trống.")
    return {"bank_bin": bank_bin, "account_number": number, "account_name": name}
