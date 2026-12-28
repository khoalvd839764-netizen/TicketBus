"""Công thức tính giá vé dùng lại đúng quy tắc của backend (fare_engine.py & service.py)."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import text

from demo_30days_common import VN_TZ, week_monday


def round_down_1000(amount: int) -> int:
    if amount <= 0:
        return 0
    return (amount // 1000) * 1000


FLAT_GROUP_RULES = ("AGE_FREE", "ELDERLY_FLAT", "CHILD_FLAT", "CASH", "MANUAL_FREE", "VEHICLE_TRANSFER")


@dataclass(frozen=True)
class FarePolicy:
    elderly_min_age: int = 60
    elderly_fare: int = 0
    child_fare: int = 3000
    student_percent: int = 50
    transfer_minutes: int = 45
    cap_day_enabled: bool = True
    cap_week_enabled: bool = True
    cap_day_rides: int = 3
    cap_week_rides: int = 15


@dataclass(frozen=True)
class FareCalcOutput:
    fare_charged: int
    rule_applied: str
    cap_fare: int | None
    concession: str
    is_max_fare: bool


@dataclass
class FareStateLoader:
    policies_rows: list[dict[str, Any]]
    fg_prices: list[dict[str, Any]]
    stop_bands: list[dict[str, Any]]
    time_bands: list[dict[str, Any]]
    route_versions: list[dict[str, Any]]
    route_reach: dict[tuple[uuid.UUID, str], int]
    pass_prices: dict[tuple[str, uuid.UUID | None], int]
    _policy_cache: dict[date, FarePolicy] = field(default_factory=dict)

    @classmethod
    def from_db(cls, conn) -> FareStateLoader:
        policies_rows = [
            dict(r)
            for r in conn.execute(
                text("SELECT key, value, valid_from, valid_to FROM fare_policies")
            ).mappings()
        ]
        fg_prices = [
            dict(r)
            for r in conn.execute(
                text("SELECT fare_group_id, base_fare, valid_from, valid_to FROM fare_group_prices")
            ).mappings()
        ]
        stop_bands = [
            dict(r)
            for r in conn.execute(
                text(
                    "SELECT fare_group_id, from_stops, to_stops, fare, valid_from, valid_to "
                    "FROM fare_stop_bands ORDER BY from_stops"
                )
            ).mappings()
        ]
        time_bands = [
            dict(r)
            for r in conn.execute(
                text("SELECT start_time, end_time, discount_percent, valid_from, valid_to FROM time_bands")
            ).mappings()
        ]
        route_versions = [
            dict(r)
            for r in conn.execute(
                text(
                    "SELECT route_id, fare_group_id, fare_mode, exit_methods, valid_from, valid_to "
                    "FROM route_versions"
                )
            ).mappings()
        ]
        reach_rows = conn.execute(
            text(
                "SELECT route_id, direction, COALESCE(MAX(seq) - MIN(seq), 1) AS reach "
                "FROM route_stops GROUP BY route_id, direction"
            )
        ).all()
        route_reach = {(r[0], r[1]): max(1, int(r[2])) for r in reach_rows}
        pp_rows = conn.execute(
            text(
                "SELECT kind, fare_group_id, price FROM pass_prices "
                "WHERE valid_to IS NULL ORDER BY valid_from DESC"
            )
        ).all()
        pass_prices: dict[tuple[str, uuid.UUID | None], int] = {}
        for kind, fg_id, price in pp_rows:
            pass_prices.setdefault((kind, fg_id), int(price))
        return cls(
            policies_rows=policies_rows,
            fg_prices=fg_prices,
            stop_bands=stop_bands,
            time_bands=time_bands,
            route_versions=route_versions,
            route_reach=route_reach,
            pass_prices=pass_prices,
        )

    @staticmethod
    def _active(row: dict[str, Any], d: date) -> bool:
        return row["valid_from"] <= d and (row["valid_to"] is None or row["valid_to"] >= d)

    def policy_at(self, d: date) -> FarePolicy:
        if d in self._policy_cache:
            return self._policy_cache[d]
        kv: dict[str, str] = {}
        for r in self.policies_rows:
            if self._active(r, d):
                kv[r["key"]] = r["value"]

        def _int(k: str, default: int) -> int:
            try:
                return int(kv[k])
            except (KeyError, ValueError):
                return default

        def _bool(k: str, default: bool) -> bool:
            v = kv.get(k)
            if v is None:
                return default
            return v.strip().lower() in ("true", "1", "yes")

        cfg = FarePolicy(
            elderly_min_age=_int("ELDERLY_MIN_AGE", 60),
            elderly_fare=_int("ELDERLY_FARE", 0),
            child_fare=_int("CHILD_FARE", 3000),
            student_percent=_int("STUDENT_PERCENT", 50),
            transfer_minutes=_int("TRANSFER_MINUTES", 45),
            cap_day_enabled=_bool("CAP_DAY_ENABLED", True),
            cap_week_enabled=_bool("CAP_WEEK_ENABLED", True),
            cap_day_rides=_int("CAP_DAY_RIDES", 3),
            cap_week_rides=_int("CAP_WEEK_RIDES", 15),
        )
        self._policy_cache[d] = cfg
        return cfg

    def route_version_at(self, route_id: uuid.UUID, d: date) -> dict[str, Any]:
        for r in self.route_versions:
            if r["route_id"] == route_id and self._active(r, d):
                return r
        raise RuntimeError(f"Thiếu route_versions cho tuyến {route_id} ngày {d}")

    def base_fare_at(self, fg_id: uuid.UUID, d: date) -> int:
        matches = [r for r in self.fg_prices if r["fare_group_id"] == fg_id and self._active(r, d)]
        if not matches:
            return 7000
        matches.sort(key=lambda r: r["valid_from"], reverse=True)
        return int(matches[0]["base_fare"])

    def stop_band_fare(self, fg_id: uuid.UUID, d: date, stops_count: int, fallback: int) -> int:
        sc = max(1, stops_count)
        for r in self.stop_bands:
            if r["fare_group_id"] != fg_id or not self._active(r, d):
                continue
            lo = int(r["from_stops"])
            hi = int(r["to_stops"]) if r["to_stops"] is not None else 10**9
            if lo <= sc <= hi:
                return int(r["fare"])
        return fallback

    def max_reachable_fare(
        self, route_id: uuid.UUID, fg_id: uuid.UUID, d: date, direction: str, fallback: int
    ) -> int:
        reach = self.route_reach.get((route_id, direction), 10)
        return self.stop_band_fare(fg_id, d, reach, fallback)

    def off_peak_percent_at(self, d: date, t: time) -> int:
        best = 0
        for r in self.time_bands:
            if self._active(r, d) and r["start_time"] <= t < r["end_time"]:
                best = max(best, int(r["discount_percent"]))
        return best

    def pass_price(self, kind: str, fg_id: uuid.UUID | None, concession: str, d: date) -> int:
        base = self.pass_prices.get((kind, fg_id))
        if base is None:
            base = self.pass_prices.get((kind, None), 90000)
        pol = self.policy_at(d)
        if concession == "STUDENT" and pol.student_percent > 0:
            return round_down_1000(base * (100 - pol.student_percent) // 100)
        return base


class PassengerCapTracker:
    """Theo dõi chuyển tuyến và trần ngày/tuần khớp đúng logic service.py."""

    def __init__(self) -> None:
        self.last_eligible: dict[uuid.UUID, tuple[datetime, uuid.UUID, bool]] = {}
        self.day_spent: dict[tuple[uuid.UUID, date], int] = {}
        self.day_max: dict[tuple[uuid.UUID, date], int] = {}
        self.week_spent: dict[tuple[uuid.UUID, date], int] = {}
        self.week_max: dict[tuple[uuid.UUID, date], int] = {}

    def peek_transfer(self, user_id: uuid.UUID, occ: datetime, route_id: uuid.UUID, window_min: int) -> bool:
        prev = self.last_eligible.get(user_id)
        if prev is None:
            return False
        prev_at, prev_route, used = prev
        if used or prev_route == route_id:
            return False
        delta = (occ - prev_at).total_seconds()
        return 0 <= delta <= window_min * 60

    def day_stats(self, user_id: uuid.UUID, d: date) -> tuple[int, int]:
        return self.day_spent.get((user_id, d), 0), self.day_max.get((user_id, d), 0)

    def week_stats(self, user_id: uuid.UUID, d: date) -> tuple[int, int]:
        wm = week_monday(d)
        return self.week_spent.get((user_id, wm), 0), self.week_max.get((user_id, wm), 0)

    def record(
        self,
        user_id: uuid.UUID,
        occ: datetime,
        route_id: uuid.UUID,
        charged: int,
        cap_fare: int | None,
        rule_applied: str,
    ) -> None:
        d = occ.astimezone(VN_TZ).date()
        wm = week_monday(d)
        if rule_applied == "TRANSFER":
            prev = self.last_eligible.get(user_id)
            if prev is not None:
                self.last_eligible[user_id] = (prev[0], prev[1], True)
            return
        if cap_fare is not None:
            self.last_eligible[user_id] = (occ, route_id, False)
            self.day_spent[(user_id, d)] = self.day_spent.get((user_id, d), 0) + charged
            self.day_max[(user_id, d)] = max(self.day_max.get((user_id, d), 0), cap_fare)
            self.week_spent[(user_id, wm)] = self.week_spent.get((user_id, wm), 0) + charged
            self.week_max[(user_id, wm)] = max(self.week_max.get((user_id, wm), 0), cap_fare)

    def adjust_refund(self, user_id: uuid.UUID, board_date: date, refund_amount: int) -> None:
        if refund_amount <= 0:
            return
        wm = week_monday(board_date)
        dk = (user_id, board_date)
        wk = (user_id, wm)
        if dk in self.day_spent:
            self.day_spent[dk] = max(0, self.day_spent[dk] - refund_amount)
        if wk in self.week_spent:
            self.week_spent[wk] = max(0, self.week_spent[wk] - refund_amount)


def compute_boarding_fare(
    loader: FareStateLoader,
    tracker: PassengerCapTracker,
    *,
    route_id: uuid.UUID,
    direction: str,
    occurred_at: datetime,
    method: str,
    user_id: uuid.UUID | None,
    concession: str = "NONE",
    birth_year: int | None = None,
    has_valid_pass: bool = False,
    manual_reason: str | None = None,
    stops_count: int | None = None,
) -> FareCalcOutput:
    """Chạy đúng 6 bước của backend/app/modules/fare_wallet/domain/fare_engine.py."""
    local_dt = occurred_at.astimezone(VN_TZ)
    trip_date = local_dt.date()
    rv = loader.route_version_at(route_id, trip_date)
    fg_id = rv["fare_group_id"]
    fare_mode = rv["fare_mode"]
    pol = loader.policy_at(trip_date)
    base_fare = loader.base_fare_at(fg_id, trip_date)

    if fare_mode == "STOP_COUNT":
        if stops_count is None:
            base_fare = loader.max_reachable_fare(route_id, fg_id, trip_date, direction, base_fare)
        else:
            base_fare = loader.stop_band_fare(fg_id, trip_date, stops_count, base_fare)

    # Bước 1
    current = max(0, base_fare)
    rule = "BASE"
    stopped = False
    if method == "CASH":
        return FareCalcOutput(current, "CASH", None, "NONE", False)
    if method == "MANUAL_FREE":
        rule = "VEHICLE_TRANSFER" if manual_reason == "VEHICLE_TRANSFER" else "MANUAL_FREE"
        return FareCalcOutput(0, rule, None, "NONE", False)

    # Chỉ QR/NFC mới xét vé kỳ, chuyển tuyến, trần ngày/tuần
    off_peak_pct = loader.off_peak_percent_at(trip_date, local_dt.time())
    elig_cap: int | None = None
    is_transfer = False
    eff_concession = concession if method in ("QR", "NFC") else "NONE"

    if user_id is not None and method in ("QR", "NFC") and not has_valid_pass:
        # cap_fare = bước 1 sau ưu đãi đối tượng (không trừ thấp điểm)
        if eff_concession == "ELDERLY":
            elig_cap = max(0, pol.elderly_fare)
        elif eff_concession == "STUDENT" and pol.student_percent > 0:
            elig_cap = round_down_1000(current * (100 - pol.student_percent) // 100)
        else:
            elig_cap = current
        is_transfer = tracker.peek_transfer(user_id, occurred_at, route_id, pol.transfer_minutes)

    # Bước 2: vé kỳ
    if has_valid_pass:
        return FareCalcOutput(0, "PASS", None, eff_concession, False)

    # Bước 3: thấp điểm
    if off_peak_pct > 0:
        disc = round_down_1000(current * (100 - off_peak_pct) // 100)
        if disc < current:
            current = disc
            rule = "OFF_PEAK"

    # Bước 4: ưu đãi đối tượng
    if method == "CCCD" and birth_year is not None and (trip_date.year - birth_year) >= pol.elderly_min_age:
        current = max(0, pol.elderly_fare)
        rule = "AGE_FREE"
        stopped = True
    elif method == "CHILD_QR":
        current = max(0, pol.child_fare)
        rule = "CHILD_FLAT"
        stopped = True
    elif eff_concession == "ELDERLY":
        current = max(0, pol.elderly_fare)
        rule = "AGE_FREE" if current == 0 else "ELDERLY_FLAT"
        stopped = True
    elif eff_concession == "STUDENT" and pol.student_percent > 0:
        disc = round_down_1000(current * (100 - pol.student_percent) // 100)
        if disc < current:
            current = disc
            rule = "STUDENT"

    # Bước 5: chuyển tuyến
    if not stopped and is_transfer:
        current = 0
        rule = "TRANSFER"
        stopped = True

    # Bước 6: trần ngày / tuần
    if not stopped and user_id is not None and method in ("QR", "NFC") and elig_cap is not None:
        day_spent, day_max = tracker.day_stats(user_id, trip_date)
        week_spent, week_max = tracker.week_stats(user_id, trip_date)
        d_max = max(day_max, elig_cap)
        w_max = max(week_max, elig_cap)
        limit = current
        if pol.cap_day_enabled and d_max > 0:
            rem = max(0, pol.cap_day_rides * d_max - day_spent)
            if rem < limit:
                limit = rem
                rule = "CAP_DAY"
        if pol.cap_week_enabled and w_max > 0:
            rem = max(0, pol.cap_week_rides * w_max - week_spent)
            if rem < limit:
                limit = rem
                rule = "CAP_WEEK"
        current = limit

    cap_fare = elig_cap if (elig_cap is not None and rule not in (*FLAT_GROUP_RULES, "TRANSFER")) else None
    is_max = fare_mode == "STOP_COUNT" and current > 0 and rule not in FLAT_GROUP_RULES
    return FareCalcOutput(max(0, current), rule, cap_fare, eff_concession, is_max)
