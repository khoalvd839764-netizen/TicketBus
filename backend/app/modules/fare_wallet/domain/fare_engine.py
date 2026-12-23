from __future__ import annotations

from dataclasses import dataclass, field


def round_down_1000(amount: int) -> int:
    """Làm tròn xuống bội số 1.000đ, không âm (đặc tả mục 5)."""
    if amount <= 0:
        return 0
    return (amount // 1000) * 1000


@dataclass(frozen=True)
class FarePolicyConfig:
    """Tham số tính giá đọc từ bảng fare_policies tại thời điểm lượt đi."""

    elderly_min_age: int = 60
    elderly_fare: int = 0
    infant_max_age: int = 6
    child_max_age: int = 16
    child_fare: int = 3000
    student_percent: int = 50
    transfer_minutes: int = 45
    cap_day_enabled: bool = True
    cap_week_enabled: bool = True
    cap_day_rides: int = 3
    cap_week_rides: int = 15


@dataclass(frozen=True)
class FareContext:
    """Đầu vào cho chuỗi bước tính giá (mở rộng được ở BE07 mà không sửa bước cũ)."""

    method: str  # QR, NFC, CCCD, CASH, MANUAL_FREE, COMPANION, CHILD_QR
    base_fare: int
    fare_mode: str = "FLAT"  # FLAT | STOP_COUNT
    manual_reason: str | None = None
    birth_year: int | None = None
    trip_year: int | None = None
    policy: FarePolicyConfig = field(default_factory=FarePolicyConfig)
    # Các trường dành sẵn cho BE07 (mốc 2):
    has_valid_pass: bool = False
    off_peak_percent: int = 0
    concession: str = "NONE"  # NONE | ELDERLY | STUDENT
    is_transfer_free: bool = False
    day_spent: int = 0
    day_max_eligible_fare: int = 0
    week_spent: int = 0
    week_max_eligible_fare: int = 0


@dataclass
class FareStepState:
    current_fare: int
    rule_applied: str = "BASE"
    stopped: bool = False
    lines: list[tuple[str, int]] = field(default_factory=list)


@dataclass(frozen=True)
class FareResult:
    fare_charged: int
    rule_applied: str
    is_max_fare: bool
    lines: tuple[tuple[str, int], ...]
    # Giá xét trần: bước 1 sau ưu đãi đối tượng; None = lượt không tính vào trần
    cap_fare: int | None = None
    # Ưu đãi tài khoản đã dùng để tính; lưu ở lượt lên để tính lại khi xuống
    concession: str = "NONE"


# Nhóm đồng giá, miễn phí, vé lẻ: không chuyển tuyến, không trần, không xác nhận xuống
FLAT_GROUP_RULES = ("AGE_FREE", "ELDERLY_FLAT", "CHILD_FLAT", "CASH", "MANUAL_FREE", "VEHICLE_TRANSFER")


def step_1_base_fare(ctx: FareContext, state: FareStepState) -> None:
    """Bước 1: giá gốc theo nhóm giá tại thời điểm lượt đi. Vé lẻ CASH dừng ngay."""
    state.current_fare = max(0, int(ctx.base_fare))
    state.rule_applied = "BASE"
    label = "Giá gốc tối đa" if ctx.fare_mode == "STOP_COUNT" else "Giá vé lượt"
    state.lines.append((label, state.current_fare))

    if ctx.method == "CASH":
        state.rule_applied = "CASH"
        state.stopped = True
        return

    if ctx.method == "MANUAL_FREE":
        state.current_fare = 0
        state.rule_applied = "VEHICLE_TRANSFER" if ctx.manual_reason == "VEHICLE_TRANSFER" else "MANUAL_FREE"
        lbl = "Chuyển xe do sự cố" if state.rule_applied == "VEHICLE_TRANSFER" else "Miễn vé thủ công"
        state.lines.append((lbl, 0))
        state.stopped = True


def step_2_pass(ctx: FareContext, state: FareStepState) -> None:
    """Bước 2: vé ngày/tuần/tháng (BE07 sẽ truyền has_valid_pass)."""
    if state.stopped:
        return
    if ctx.has_valid_pass:
        state.current_fare = 0
        state.rule_applied = "PASS"
        state.lines.append(("Vé kỳ còn hạn", 0))
        state.stopped = True


def step_3_off_peak(ctx: FareContext, state: FareStepState) -> None:
    """Bước 3: khung giờ thấp điểm (BE07 sẽ truyền off_peak_percent)."""
    if state.stopped:
        return
    if ctx.off_peak_percent > 0:
        discounted = round_down_1000(state.current_fare * (100 - ctx.off_peak_percent) // 100)
        diff = state.current_fare - discounted
        if diff > 0:
            state.current_fare = discounted
            state.rule_applied = "OFF_PEAK"
            state.lines.append((f"Giảm giờ thấp điểm (-{ctx.off_peak_percent}%)", -diff))


def step_4_concession(ctx: FareContext, state: FareStepState) -> None:
    """Bước 4: ưu đãi đối tượng (CCCD cao tuổi, CHILD_QR, tài khoản ELDERLY/STUDENT)."""
    if state.stopped:
        return
    if ctx.method == "CCCD":
        if ctx.birth_year is not None and ctx.trip_year is not None:
            age = ctx.trip_year - ctx.birth_year
            if age >= ctx.policy.elderly_min_age:
                old = state.current_fare
                state.current_fare = max(0, int(ctx.policy.elderly_fare))
                state.rule_applied = "AGE_FREE"
                state.lines.append((f"Người cao tuổi ({age} tuổi)", state.current_fare - old))
                state.stopped = True
                return
    if ctx.method == "CHILD_QR":
        state.current_fare = max(0, int(ctx.policy.child_fare))
        state.rule_applied = "CHILD_FLAT"
        state.lines.append(("Đồng giá trẻ em", state.current_fare))
        state.stopped = True
        return
    if ctx.concession == "ELDERLY":
        old = state.current_fare
        state.current_fare = max(0, int(ctx.policy.elderly_fare))
        state.rule_applied = "AGE_FREE" if state.current_fare == 0 else "ELDERLY_FLAT"
        state.lines.append(("Ưu đãi người cao tuổi", state.current_fare - old))
        state.stopped = True
        return
    if ctx.concession == "STUDENT" and ctx.policy.student_percent > 0:
        discounted = round_down_1000(state.current_fare * (100 - ctx.policy.student_percent) // 100)
        diff = state.current_fare - discounted
        if diff > 0:
            state.current_fare = discounted
            state.rule_applied = "STUDENT"
            state.lines.append((f"Ưu đãi HSSV (-{ctx.policy.student_percent}%)", -diff))


def step_5_transfer(ctx: FareContext, state: FareStepState) -> None:
    """Bước 5: chuyển tuyến trong cửa sổ (BE07 mở rộng)."""
    if state.stopped:
        return
    if ctx.is_transfer_free:
        old = state.current_fare
        state.current_fare = 0
        state.rule_applied = "TRANSFER"
        state.lines.append(("Miễn chuyển tuyến", -old))
        state.stopped = True


def step_6_fare_cap(ctx: FareContext, state: FareStepState) -> None:
    """Bước 6: trần giá ngày/tuần (BE07 mở rộng)."""
    if state.stopped:
        return
    # Mốc 1 chưa kích hoạt trần ngày/tuần khi day_max_eligible_fare == 0
    if ctx.day_max_eligible_fare <= 0 and ctx.week_max_eligible_fare <= 0:
        return
    limit = state.current_fare
    if ctx.policy.cap_day_enabled and ctx.day_max_eligible_fare > 0:
        cap_day = ctx.policy.cap_day_rides * ctx.day_max_eligible_fare
        rem = max(0, cap_day - ctx.day_spent)
        if rem < limit:
            limit = rem
            state.rule_applied = "CAP_DAY"
    if ctx.policy.cap_week_enabled and ctx.week_max_eligible_fare > 0:
        cap_week = ctx.policy.cap_week_rides * ctx.week_max_eligible_fare
        rem = max(0, cap_week - ctx.week_spent)
        if rem < limit:
            limit = rem
            state.rule_applied = "CAP_WEEK"
    if limit < state.current_fare:
        state.lines.append(("Áp dụng trần giá", limit - state.current_fare))
        state.current_fare = limit


DEFAULT_FARE_PIPELINE = (
    step_1_base_fare,
    step_2_pass,
    step_3_off_peak,
    step_4_concession,
    step_5_transfer,
    step_6_fare_cap,
)


def calculate_fare(ctx: FareContext, pipeline=DEFAULT_FARE_PIPELINE) -> FareResult:
    """Chạy chuỗi bước tính giá. Cùng đầu vào (online hay offline) luôn ra cùng kết quả."""
    state = FareStepState(current_fare=max(0, int(ctx.base_fare)))
    for step in pipeline:
        step(ctx, state)
        if state.stopped:
            break
    is_max_fare = (
        ctx.fare_mode == "STOP_COUNT"
        and state.current_fare > 0
        and state.rule_applied not in FLAT_GROUP_RULES
    )
    return FareResult(
        fare_charged=max(0, int(state.current_fare)),
        rule_applied=state.rule_applied,
        is_max_fare=is_max_fare,
        lines=tuple(state.lines),
    )
