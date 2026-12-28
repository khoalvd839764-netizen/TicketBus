"""Sinh dữ liệu 30 ngày ca, chuyến, lượt soát vé, sổ cái, quầy, nộp ngân hàng và lịch hôm nay + 3 ngày tới."""
from __future__ import annotations

import json
import random
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import text

from demo_30days_common import (
    COMPANY_CODE,
    VN_TZ,
    chunked,
    compute_event_hmac_bytes,
    day_type_for,
    det_id,
    device_hmac_key_b64,
    dt_vn,
    make_png_bytes,
    write_upload_file,
)
from demo_30days_fare import FareStateLoader, PassengerCapTracker, compute_boarding_fare
from demo_30days_ops import CompanyCtx, PassengerCtx, WorldCtx


@dataclass
class ScanRecord:
    id: uuid.UUID
    user_id: uuid.UUID | None
    wallet_id: uuid.UUID | None
    card_id: uuid.UUID | None
    device_id: uuid.UUID
    shift_id: uuid.UUID
    trip_id: uuid.UUID
    company_id: uuid.UUID
    route_id: uuid.UUID
    route_ref: str
    direction: str
    vehicle_plate: str
    method: str
    mode: str
    scanned_at: datetime
    fare_charged: int
    ledger_net_charged: int
    fare_rule: str
    stop_seq: int
    lat: float
    lng: float
    pos_result: str
    manual_reason: str | None
    has_exit: bool
    exit_scan_id: uuid.UUID | None = None
    exit_refund: int = 0


@dataclass
class TrafficSummary:
    scans: list[ScanRecord] = field(default_factory=list)
    crew_shifts: list[dict[str, Any]] = field(default_factory=list)
    counter_shifts: list[dict[str, Any]] = field(default_factory=list)
    incident_trips: list[dict[str, Any]] = field(default_factory=list)
    auto_closed_trips: list[dict[str, Any]] = field(default_factory=list)
    device_stats: dict[uuid.UUID, tuple[int, bytes | None]] = field(default_factory=dict)
    wallet_balances: dict[uuid.UUID, int] = field(default_factory=dict)
    wallet_debts: dict[uuid.UUID, int] = field(default_factory=dict)
    scan_count: int = 0
    exit_count: int = 0
    offline_count: int = 0
    skipped_already_seeded: bool = False


def _pick_departures(
    planned: list[dict[str, Any]],
    start_dt: datetime,
    end_dt: datetime,
    max_trips: int,
    d: date,
) -> list[tuple[dict[str, Any] | None, datetime, datetime]]:
    candidates: list[tuple[dict[str, Any] | None, datetime, datetime]] = []
    for pt in planned:
        dep_t: time = pt["departure_time"]
        arr_t: time = pt["arrival_time"]
        dep_dt = datetime.combine(d, dep_t, tzinfo=VN_TZ)
        arr_dt = datetime.combine(d, arr_t, tzinfo=VN_TZ)
        if arr_dt <= dep_dt:
            arr_dt += timedelta(days=1)
        if start_dt <= dep_dt < end_dt - timedelta(minutes=25):
            candidates.append((pt, dep_dt, arr_dt))
    if not candidates:
        cur = start_dt + timedelta(minutes=10)
        while len(candidates) < max_trips and cur + timedelta(minutes=45) <= end_dt:
            candidates.append((None, cur, cur + timedelta(minutes=45)))
            cur += timedelta(minutes=75)
        return candidates
    if len(candidates) <= max_trips:
        return candidates
    step = len(candidates) / max_trips
    return [candidates[int(i * step)] for i in range(max_trips)]


def _peak_weight(hour: int, is_weekend: bool) -> int:
    if is_weekend:
        if 8 <= hour <= 10 or 16 <= hour <= 19:
            return 10
        if 11 <= hour <= 15:
            return 7
        return 5
    if 6 <= hour <= 8 or 16 <= hour <= 18:
        return 19
    if 9 <= hour <= 15:
        return 11
    return 7


def _batch_insert(conn, sql: str, rows: list[dict[str, Any]], size: int = 800) -> None:
    if not rows:
        return
    stmt = text(sql)
    for chunk in chunked(rows, size):
        conn.execute(stmt, chunk)


def _insert_future_and_today_assignments(conn, world: WorldCtx) -> None:
    """Phân ca hôm nay + 3 ngày tới cho soatve.08, soatve.19, thungan.samco, thungan.htx và ca trống để thử điều độ."""
    today = world.today
    now = world.now
    samco = world.companies["samco"]
    htx = world.companies["htx195"]
    r01 = world.routes_by_ref["01"]["id"]
    r08 = world.routes_by_ref["08"]["id"]
    r150 = world.routes_by_ref["150"]["id"]
    r19 = world.routes_by_ref["19"]["id"]
    r53 = world.routes_by_ref["53"]["id"]

    rows: list[dict[str, Any]] = []

    def add_sa(
        key: str,
        user_id: uuid.UUID | None,
        company_id: uuid.UUID,
        route_id: uuid.UUID | None,
        plate: str | None,
        work_date: date,
        role: str,
        duty: str | None,
        pos_holder: bool,
        sh: int,
        eh: int,
        counter_loc: str | None,
        status: str,
    ) -> None:
        rows.append(
            {
                "id": det_id("future_sa", key),
                "user_id": user_id,
                "route_id": route_id,
                "company_id": company_id,
                "plate": plate,
                "work_date": work_date,
                "role": role,
                "duty": duty,
                "pos_holder": pos_holder,
                "start_at": dt_vn(work_date, sh, 0),
                "end_at": dt_vn(work_date, eh, 0),
                "counter_loc": counter_loc,
                "status": status,
            }
        )

    # Hôm nay: seed_m1 đã phân soatve.08 (51B-123.45, 05:30-13:30) và soatve.19 (51B-678.90, 05:30-13:30)
    # Phân thêm ca quầy hôm nay cho thungan.samco và thungan.htx (không trùng giờ)
    cashier_sh = 14 if now.hour >= 14 else 6
    cashier_eh = 22 if now.hour >= 14 else 14
    add_sa("today_thungan_samco", samco.base_cashier_id, samco.id, None, None, today, "CASHIER", None, False, cashier_sh, cashier_eh, samco.counter_locations[0], "PUBLISHED")
    add_sa("today_thungan_htx", htx.base_cashier_id, htx.id, None, None, today, "CASHIER", None, False, cashier_sh, cashier_eh, htx.counter_locations[0], "PUBLISHED")

    # Ca trống hôm nay (để thử điều độ)
    add_sa("today_open_samco_150", None, samco.id, r150, "51B-201.14", today, "CREW", "ATTENDANT", False, 14, 21, None, "DRAFT")
    add_sa("today_open_htx_53", None, htx.id, r53, "51B-302.24", today, "CREW", "ATTENDANT", False, 14, 21, None, "DRAFT")

    # 3 ngày tới: giữ cùng buổi (sáng hoặc chiều) để luôn nghỉ >= 12 giờ và <= 48 giờ/tuần
    csh_future, ceh_future = (14, 21) if cashier_sh == 14 else (6, 13)
    for offset in (1, 2, 3):
        d = today + timedelta(days=offset)

        # 4 tài khoản mẫu sẵn có (soatve.* giữ ca sáng sau ca 05:30-13:30 hôm nay; thungan.* giữ cùng buổi)
        add_sa(f"d{offset}_soatve08", samco.base_crew_id, samco.id, r08, "51B-123.45", d, "CREW", "ATTENDANT", True, 6, 13, None, "PUBLISHED")
        add_sa(f"d{offset}_soatve19", htx.base_crew_id, htx.id, r19, "51B-678.90", d, "CREW", "ATTENDANT", True, 6, 13, None, "PUBLISHED")
        add_sa(f"d{offset}_thungan_samco", samco.base_cashier_id, samco.id, None, None, d, "CASHIER", None, False, csh_future, ceh_future, samco.counter_locations[0], "PUBLISHED")
        add_sa(f"d{offset}_thungan_htx", htx.base_cashier_id, htx.id, None, None, d, "CASHIER", None, False, csh_future, ceh_future, htx.counter_locations[0], "PUBLISHED")

        # Vài nhân sự khác có ca trước để bảng lịch phong phú (drivers[0]/attendants[0] ca sáng, drivers[4]/attendants[4] ca chiều)
        add_sa(f"d{offset}_samco_drv0", samco.drivers[0], samco.id, r01, "51B-201.11", d, "CREW", "DRIVER", False, 6, 12, None, "PUBLISHED")
        add_sa(f"d{offset}_samco_att0", samco.attendants[0], samco.id, r01, "51B-201.11", d, "CREW", "ATTENDANT", True, 6, 12, None, "PUBLISHED")
        add_sa(f"d{offset}_samco_drv1", samco.drivers[4], samco.id, r150, "51B-201.12", d, "CREW", "DRIVER", False, 14, 20, None, "PUBLISHED")
        add_sa(f"d{offset}_samco_att1", samco.attendants[4], samco.id, r150, "51B-201.12", d, "CREW", "ATTENDANT", True, 14, 20, None, "PUBLISHED")

        add_sa(f"d{offset}_htx_drv0", htx.drivers[0], htx.id, r19, "51B-302.21", d, "CREW", "DRIVER", False, 6, 12, None, "PUBLISHED")
        add_sa(f"d{offset}_htx_att0", htx.attendants[0], htx.id, r19, "51B-302.21", d, "CREW", "ATTENDANT", True, 6, 12, None, "PUBLISHED")
        add_sa(f"d{offset}_htx_drv1", htx.drivers[4], htx.id, r53, "51B-302.22", d, "CREW", "DRIVER", False, 14, 20, None, "PUBLISHED")
        add_sa(f"d{offset}_htx_att1", htx.attendants[4], htx.id, r53, "51B-302.22", d, "CREW", "ATTENDANT", True, 14, 20, None, "PUBLISHED")

        # Ca trống để thử điều độ
        add_sa(f"d{offset}_open_samco_r01", None, samco.id, r01, "51B-201.13", d, "CREW", "ATTENDANT", False, 14, 20, None, "DRAFT")
        add_sa(f"d{offset}_open_htx_r53", None, htx.id, r53, "51B-302.23", d, "CREW", "ATTENDANT", False, 6, 12, None, "DRAFT")

    _batch_insert(
        conn,
        """
        INSERT INTO shift_assignments (
            id, user_id, route_id, company_id, vehicle_plate, work_date,
            role, duty, pos_holder, start_at, end_at, counter_location, status
        )
        VALUES (
            :id, :user_id, :route_id, :company_id, :plate, :work_date,
            :role, :duty, :pos_holder, :start_at, :end_at, :counter_loc, :status
        )
        ON CONFLICT (id) DO NOTHING
        """,
        rows,
    )


def generate_traffic(
    conn,
    world: WorldCtx,
    rng: random.Random,
    *,
    uploads_dir: str | None = None,
) -> TrafficSummary:
    summary = TrafficSummary()

    # Luôn đảm bảo ca hôm nay + 3 ngày tới
    _insert_future_and_today_assignments(conn, world)

    # Kiểm tra dấu hiệu đã nạp 30 ngày chưa (đảm bảo chạy lại không trùng)
    marker_id = det_id("traffic_marker", "v1")
    already = conn.execute(
        text("SELECT 1 FROM shifts WHERE id = :id"), {"id": marker_id}
    ).scalar()
    if already:
        summary.skipped_already_seeded = True
        return summary

    loader = FareStateLoader.from_db(conn)
    tracker = PassengerCapTracker()

    # Khởi tạo số dư ví trong bộ nhớ
    pax_by_id = {p.id: p for p in world.passengers}
    for p in world.passengers:
        summary.wallet_balances[p.wallet_id] = 0
        summary.wallet_debts[p.wallet_id] = 0

    sa_rows: list[dict[str, Any]] = []
    sat_rows: list[dict[str, Any]] = []
    shift_rows: list[dict[str, Any]] = []
    trip_rows: list[dict[str, Any]] = []
    occ_rows: list[dict[str, Any]] = []
    scan_rows: list[dict[str, Any]] = []
    sfs_rows: list[dict[str, Any]] = []
    pos_event_rows: list[dict[str, Any]] = []
    po_rows: list[dict[str, Any]] = []
    wtx_rows: list[dict[str, Any]] = []
    pass_rows: list[dict[str, Any]] = []
    pass_route_rows: list[dict[str, Any]] = []
    veh_pos_rows: list[dict[str, Any]] = []
    exit_sig_rows: list[dict[str, Any]] = []

    # Theo dõi chuỗi HMAC trên từng POS
    pos_seq: dict[uuid.UUID, int] = {}
    pos_prev_hmac: dict[uuid.UUID, bytes | None] = {}
    pos_key_b64: dict[uuid.UUID, str] = {}
    er_seq: dict[uuid.UUID, int] = {}

    def next_pos_event(
        dev_id: uuid.UUID,
        shift_id: uuid.UUID,
        trip_id: uuid.UUID | None,
        kind: str,
        payload: str,
        occurred_at: datetime,
        received_at: datetime,
        result_json: dict[str, Any] | None = None,
        status: str = "ACCEPTED",
        reject_code: str | None = None,
    ) -> tuple[int, bytes | None, bytes]:
        seq = pos_seq.get(dev_id, 0) + 1
        prev = pos_prev_hmac.get(dev_id)
        key_b64 = pos_key_b64.setdefault(dev_id, device_hmac_key_b64(dev_id))
        ev_hmac = compute_event_hmac_bytes(key_b64, prev, payload)
        pos_seq[dev_id] = seq
        pos_prev_hmac[dev_id] = ev_hmac
        ev_id = det_id("posev", dev_id, seq)
        pos_event_rows.append(
            {
                "event_id": ev_id,
                "device_id": dev_id,
                "shift_id": shift_id,
                "trip_id": trip_id,
                "seq": seq,
                "kind": kind,
                "payload": payload,
                "prev_hmac": prev,
                "hmac": ev_hmac,
                "result_json": json.dumps(result_json, ensure_ascii=False) if result_json else None,
                "status": status,
                "reject_code": reject_code,
                "occurred_at": occurred_at,
                "received_at": received_at,
            }
        )
        return seq, prev, ev_hmac

    def record_topup(p: PassengerCtx, amount: int, at: datetime, tag: str) -> None:
        gw = rng.choice(("MOMO", "VNPAY", "VIETQR"))
        po_id = det_id("po", tag, p.id, at.isoformat())
        po_code = f"TB{po_id.hex[:10].upper()}"
        po_rows.append(
            {
                "id": po_id,
                "code": po_code,
                "wallet_id": p.wallet_id,
                "gateway": gw,
                "amount": amount,
                "status": "SUCCEEDED",
                "created_at": at - timedelta(seconds=15),
                "settled_at": at,
                "idem": f"demo30:po:{tag}:{po_id.hex[:12]}",
                "gw_tx": f"GW-{po_id.hex[:12].upper()}",
                "reason": None,
            }
        )
        wtx_rows.append(
            {
                "id": det_id("wtx", "topup", po_id),
                "wallet_id": p.wallet_id,
                "type": "TOPUP",
                "amount": amount,
                "scan_log_id": None,
                "shift_id": None,
                "payment_order_id": po_id,
                "pass_id": None,
                "complaint_id": None,
                "idem": f"demo30:topup:{po_id}",
                "created_at": at,
            }
        )
        summary.wallet_balances[p.wallet_id] += amount

    def ensure_balance(p: PassengerCtx, needed: int, before_at: datetime, tag: str) -> None:
        if p.kind == "DEBT":
            return
        cur = summary.wallet_balances[p.wallet_id]
        if cur < needed:
            topup_amt = max(100000, ((needed - cur + 99999) // 100000) * 100000)
            topup_at = before_at - timedelta(minutes=rng.randint(30, 240))
            max_past = dt_vn(world.today - timedelta(days=30), 6, 0)
            if topup_at < max_past:
                topup_at = max_past
            record_topup(p, topup_amt, topup_at, tag)

    # 1. Nạp tiền đầu kỳ cho mọi hành khách (trừ DEBT để họ thực sự phát sinh nợ)
    start_day = world.today - timedelta(days=29)
    init_time = dt_vn(start_day - timedelta(days=1), 9, 0)
    for idx, p in enumerate(world.passengers):
        if p.kind == "DEBT":
            # Khách nợ có 1 khoản nhỏ ban đầu để thấy lịch sử
            record_topup(p, 10000, init_time + timedelta(minutes=idx), "init_debt")
            continue
        if p.kind == "LOCKED":
            record_topup(p, 50000, init_time + timedelta(minutes=idx), "init_locked")
            continue
        base_amt = rng.choice((100000, 150000, 200000, 300000))
        if p.pass_kind:
            base_amt = 400000
        record_topup(p, base_amt, init_time + timedelta(minutes=idx * 2), "init")

    # Vài lệnh nạp PENDING / FAILED không ghi sổ cái
    for idx, (st, reason) in enumerate([
        ("PENDING", None),
        ("PENDING", None),
        ("FAILED", "Người dùng hủy giao dịch."),
        ("FAILED", "Hết thời gian chờ thanh toán."),
    ]):
        p = world.passengers[idx * 3 + 1]
        po_id = det_id("po", "non_succ", idx)
        at = min(world.now - timedelta(hours=3 + idx * 7), dt_vn(world.today - timedelta(days=idx), 10, 0))
        po_rows.append(
            {
                "id": po_id,
                "code": f"TB{po_id.hex[:10].upper()}",
                "wallet_id": p.wallet_id,
                "gateway": ("MOMO", "VNPAY", "VIETQR")[idx % 3],
                "amount": (50000, 100000, 200000, 50000)[idx],
                "status": st,
                "created_at": at,
                "settled_at": (at + timedelta(minutes=2)) if st == "FAILED" else None,
                "idem": f"demo30:po:ns:{idx}",
                "gw_tx": None,
                "reason": reason,
            }
        )

    # 2. Mua vé kỳ cho các hành khách có pass_kind + 1 vé đã hủy & hoàn tiền
    for p in world.passengers:
        if not p.pass_kind:
            continue
        purch_at = dt_vn(start_day, 5, 10)
        act_at = dt_vn(start_day, 6, 30)
        days = 7 if p.pass_kind == "WEEK" else 30
        if p.pass_kind == "WEEK":
            purch_at = dt_vn(world.today - timedelta(days=5), 7, 0)
            act_at = dt_vn(world.today - timedelta(days=5), 7, 20)
        price = loader.pass_price(p.pass_kind, p.pass_fg_id, p.concession, purch_at.date())
        ensure_balance(p, price, purch_at, f"pass_{p.id}")
        pass_id = det_id("pass", p.id, p.pass_kind)
        p.pass_id = pass_id
        p.pass_valid_from = act_at
        p.pass_valid_until = act_at + timedelta(days=days)
        pass_rows.append(
            {
                "id": pass_id,
                "user_id": p.id,
                "kind": p.pass_kind,
                "price": price,
                "purchased_at": purch_at,
                "activated_at": act_at,
                "activate_before": purch_at + timedelta(days=30),
                "valid_until": p.pass_valid_until,
                "fare_group_id": p.pass_fg_id,
                "cancelled_at": None,
            }
        )
        for rid in p.pass_route_ids:
            pass_route_rows.append({"pass_id": pass_id, "route_id": rid})
        wtx_rows.append(
            {
                "id": det_id("wtx", "pass_buy", pass_id),
                "wallet_id": p.wallet_id,
                "type": "PASS_PURCHASE",
                "amount": -price,
                "scan_log_id": None,
                "shift_id": None,
                "payment_order_id": None,
                "pass_id": pass_id,
                "complaint_id": None,
                "idem": f"demo30:pass_buy:{pass_id}",
                "created_at": purch_at,
            }
        )
        summary.wallet_balances[p.wallet_id] -= price

    # 1 vé kỳ đã hủy chưa kích hoạt (PASS_PURCHASE + PASS_REFUND)
    cancel_p = world.passengers[12]
    cancel_pass_id = det_id("pass", "cancelled_demo")
    cancel_buy_at = dt_vn(world.today - timedelta(days=12), 9, 15)
    cancel_ref_at = dt_vn(world.today - timedelta(days=11), 11, 30)
    cancel_price = loader.pass_price("WEEK", None, cancel_p.concession, cancel_buy_at.date())
    ensure_balance(cancel_p, cancel_price, cancel_buy_at, "pass_cancel")
    pass_rows.append(
        {
            "id": cancel_pass_id,
            "user_id": cancel_p.id,
            "kind": "WEEK",
            "price": cancel_price,
            "purchased_at": cancel_buy_at,
            "activated_at": None,
            "activate_before": cancel_buy_at + timedelta(days=30),
            "valid_until": None,
            "fare_group_id": None,
            "cancelled_at": cancel_ref_at,
        }
    )
    wtx_rows.append(
        {
            "id": det_id("wtx", "pass_buy_c", cancel_pass_id),
            "wallet_id": cancel_p.wallet_id,
            "type": "PASS_PURCHASE",
            "amount": -cancel_price,
            "scan_log_id": None,
            "shift_id": None,
            "payment_order_id": None,
            "pass_id": cancel_pass_id,
            "complaint_id": None,
            "idem": f"demo30:pass_buy_c:{cancel_pass_id}",
            "created_at": cancel_buy_at,
        }
    )
    wtx_rows.append(
        {
            "id": det_id("wtx", "pass_ref_c", cancel_pass_id),
            "wallet_id": cancel_p.wallet_id,
            "type": "PASS_REFUND",
            "amount": cancel_price,
            "scan_log_id": None,
            "shift_id": None,
            "payment_order_id": None,
            "pass_id": cancel_pass_id,
            "complaint_id": None,
            "idem": f"demo30:pass_ref_c:{cancel_pass_id}",
            "created_at": cancel_ref_at,
        }
    )

    # Nhóm hành khách theo phương thức sử dụng
    active_pax = [p for p in world.passengers if p.kind != "LOCKED"]
    qr_pax = [p for p in active_pax if p.phone_device_id is not None]
    nfc_pax = [p for p in active_pax if p.card_id is not None and p.id != world.passengers[17].id]
    locked_card_pax = world.passengers[17]
    elderly_pax = [p for p in active_pax if p.kind == "ELDERLY"]
    parent_pax = [p for p in active_pax if p.kind == "PARENT" and p.id != world.passengers[53].id]
    debt_pax = [p for p in active_pax if p.kind == "DEBT"]

    # 3. Chuẩn bị danh sách ca phân bổ (tuyến -> xe)
    route_slots = [
        ("samco", "01", "51B-201.11", 0, 0),
        ("samco", "08", "51B-201.12", 1, 1),
        ("samco", "150", "51B-201.13", 2, 2),
        ("htx195", "19", "51B-302.21", 0, 0),
        ("htx195", "53", "51B-302.22", 1, 1),
    ]
    # Lưu ca quầy theo (company_key, work_date)
    counter_shift_by_day: dict[tuple[str, date], dict[str, Any]] = {}
    crew_shifts_by_company: dict[str, list[dict[str, Any]]] = {"samco": [], "htx195": []}
    counter_shifts_by_company: dict[str, list[dict[str, Any]]] = {"samco": [], "htx195": []}

    # Sinh ca quầy lịch sử (mỗi ngày 1 ca/đơn vị, dừng trước hôm nay nếu hôm nay còn sớm)
    for day_idx in range(30):
        d = start_day + timedelta(days=day_idx)
        is_today = (d == world.today)
        if is_today:
            continue  # ca quầy hôm nay đã phân trong _insert_future_and_today_assignments
        for ckey, comp in world.companies.items():
            cashier_id = comp.cashiers[day_idx % len(comp.cashiers)]
            sa_id = det_id("counter_sa", ckey, d.isoformat())
            sh_id = det_id("counter_shift", ckey, d.isoformat())
            start_at = dt_vn(d, 6, 0)
            end_at = dt_vn(d, 19, 30)
            sa_rows.append(
                {
                    "id": sa_id,
                    "user_id": cashier_id,
                    "route_id": None,
                    "company_id": comp.id,
                    "plate": None,
                    "work_date": d,
                    "role": "CASHIER",
                    "duty": None,
                    "pos_holder": False,
                    "start_at": start_at,
                    "end_at": end_at,
                    "counter_loc": comp.counter_locations[day_idx % len(comp.counter_locations)],
                    "status": "DONE",
                }
            )
            c_info = {
                "id": sh_id,
                "sa_id": sa_id,
                "company_key": ckey,
                "company_id": comp.id,
                "user_id": cashier_id,
                "device_id": comp.counter_devices[day_idx % len(comp.counter_devices)],
                "work_date": d,
                "opened_at": start_at + timedelta(minutes=2),
                "closed_at": end_at - timedelta(minutes=5),
                "opening_cash": 200000,
                "cash_collected": 200000,
                "tx_cash": 0,
                "received_crew_cash": 0,
                "slip_code": f"Q-{ckey[:3].upper()}-{d.strftime('%y%m%d')}",
                "status": "CLOSED",
                "cash_received": None,
                "received_by": None,
                "received_at": None,
                "received_note": None,
                "resolved_by": None,
                "resolved_at": None,
                "resolution": None,
                "discrepancy_reason": None,
            }
            counter_shift_by_day[(ckey, d)] = c_info
            counter_shifts_by_company[ckey].append(c_info)

    # Ghi nhận cọc thẻ NFC vào ca quầy ngày đầu tiên (và 1 thẻ trả lại ngày -5)
    for cidx, p in enumerate(world.passengers):
        if p.card_id is None:
            continue
        ckey = "samco" if cidx % 2 == 0 else "htx195"
        c_sh = counter_shift_by_day[(ckey, start_day)]
        dep_at = c_sh["opened_at"] + timedelta(minutes=10 + cidx)
        wtx_rows.append(
            {
                "id": det_id("wtx", "card_dep", p.card_id),
                "wallet_id": p.wallet_id,
                "type": "CARD_DEPOSIT",
                "amount": 20000,
                "scan_log_id": None,
                "shift_id": c_sh["id"],
                "payment_order_id": None,
                "pass_id": None,
                "complaint_id": None,
                "idem": f"demo30:card_dep:{p.card_id}",
                "created_at": dep_at,
            }
        )
        c_sh["tx_cash"] += 20000

    # Nạp tiền mặt tại quầy rải đều 29 ngày qua (mỗi ca 1-2 lượt)
    for day_idx in range(29):
        d = start_day + timedelta(days=day_idx)
        for ckey in ("samco", "htx195"):
            c_sh = counter_shift_by_day[(ckey, d)]
            for k in range(2):
                p = active_pax[(day_idx * 3 + k * 7 + (0 if ckey == "samco" else 13)) % len(active_pax)]
                if p.kind == "DEBT":
                    continue
                amt = rng.choice((50000, 100000, 150000))
                at = c_sh["opened_at"] + timedelta(hours=1 + k * 4, minutes=rng.randint(5, 40))
                wtx_rows.append(
                    {
                        "id": det_id("wtx", "cash_topup", ckey, d.isoformat(), k),
                        "wallet_id": p.wallet_id,
                        "type": "CASH_TOPUP",
                        "amount": amt,
                        "scan_log_id": None,
                        "shift_id": c_sh["id"],
                        "payment_order_id": None,
                        "pass_id": None,
                        "complaint_id": None,
                        "idem": f"demo30:cash_topup:{ckey}:{d.isoformat()}:{k}",
                        "created_at": at,
                    }
                )
                summary.wallet_balances[p.wallet_id] += amt
                c_sh["tx_cash"] += amt

    # 1 thẻ đã trả (CARD_RETURN + DEPOSIT_REFUND)
    ret_p = world.passengers[16]
    ret_card_id = det_id("card", "returned_demo")
    ret_c_sh = counter_shift_by_day[("samco", world.today - timedelta(days=5))]
    conn.execute(
        text(
            """
            INSERT INTO physical_cards (id, uid, owner_user_id, card_type, deposit_amount, status, issued_at)
            VALUES (:id, 'NFC-D30-RETURNED', :owner, 'STANDARD', 20000, 'RETURNED', :iat)
            ON CONFLICT (uid) DO NOTHING
            """
        ),
        {"id": ret_card_id, "owner": ret_p.id, "iat": dt_vn(start_day, 8, 0)},
    )
    first_c_sh = counter_shift_by_day[("samco", start_day)]
    wtx_rows.append(
        {
            "id": det_id("wtx", "ret_card_dep"),
            "wallet_id": ret_p.wallet_id,
            "type": "CARD_DEPOSIT",
            "amount": 20000,
            "scan_log_id": None,
            "shift_id": first_c_sh["id"],
            "payment_order_id": None,
            "pass_id": None,
            "complaint_id": None,
            "idem": "demo30:ret_card_dep",
            "created_at": first_c_sh["opened_at"] + timedelta(minutes=50),
        }
    )
    first_c_sh["tx_cash"] += 20000
    wtx_rows.append(
        {
            "id": det_id("wtx", "ret_card_ref"),
            "wallet_id": ret_p.wallet_id,
            "type": "DEPOSIT_REFUND",
            "amount": -20000,
            "scan_log_id": None,
            "shift_id": ret_c_sh["id"],
            "payment_order_id": None,
            "pass_id": None,
            "complaint_id": None,
            "idem": "demo30:ret_card_ref",
            "created_at": ret_c_sh["opened_at"] + timedelta(hours=3),
        }
    )
    ret_c_sh["tx_cash"] -= 20000

    # 4. Vòng lặp 30 ngày sinh ca xe, chuyến, lượt soát vé & sự kiện POS
    first_crew_shift_written = False
    incident_counter = 0
    auto_closed_counter = 0
    locked_card_used = False
    cutoff_now = world.now - timedelta(minutes=2)

    for day_idx in range(30):
        d = start_day + timedelta(days=day_idx)
        dt_str = day_type_for(d)
        is_weekend = dt_str != "WEEKDAY"
        is_today = (d == world.today)

        for slot_idx, (ckey, ref, plate, drv_base, att_base) in enumerate(route_slots):
            comp = world.companies[ckey]
            rinfo = world.routes_by_ref[ref]
            rid = rinfo["id"]
            pos_id = comp.pos_by_plate[plate]
            er_id = comp.exit_reader_by_plate.get(plate)
            rv = loader.route_version_at(rid, d)
            is_stop_count = (rv["fare_mode"] == "STOP_COUNT")

            for half in (0, 1):  # 0: sáng 05:30-12:00 (6.5h), 1: chiều 13:30-20:00 (6.5h) -> tối đa 45.5h/tuần, nghỉ >= 17.5h
                sh_start = dt_vn(d, 5, 30) if half == 0 else dt_vn(d, 13, 30)
                sh_end = dt_vn(d, 12, 0) if half == 0 else dt_vn(d, 20, 0)
                if sh_start >= cutoff_now:
                    continue

                # Chọn nhân sự không trùng ca trong ngày
                drv_id = comp.drivers[(drv_base + half * 3) % len(comp.drivers)]
                att_id = comp.attendants[(att_base + half * 3) % len(comp.attendants)]
                sh_id = marker_id if not first_crew_shift_written else det_id("crew_shift", ckey, ref, d.isoformat(), half)
                first_crew_shift_written = True

                drv_sa_id = det_id("drv_sa", ckey, ref, d.isoformat(), half)
                att_sa_id = det_id("att_sa", ckey, ref, d.isoformat(), half)
                eff_end = min(sh_end, cutoff_now) if is_today else sh_end
                sa_status = "DONE" if eff_end < cutoff_now else "OPEN"

                sa_rows.append(
                    {
                        "id": drv_sa_id, "user_id": drv_id, "route_id": rid, "company_id": comp.id,
                        "plate": plate, "work_date": d, "role": "CREW", "duty": "DRIVER",
                        "pos_holder": False, "start_at": sh_start, "end_at": sh_end,
                        "counter_loc": None, "status": sa_status,
                    }
                )
                sa_rows.append(
                    {
                        "id": att_sa_id, "user_id": att_id, "route_id": rid, "company_id": comp.id,
                        "plate": plate, "work_date": d, "role": "CREW", "duty": "ATTENDANT",
                        "pos_holder": True, "start_at": sh_start, "end_at": sh_end,
                        "counter_loc": None, "status": sa_status,
                    }
                )

                # Chọn số chuyến trong ca (ít hơn cuối tuần)
                n_trips = 2 if is_weekend else (3 if ref in ("01", "150", "19") and half == 0 else 2)
                direction0 = "OUT" if half == 0 else "BACK"
                pts = world.planned_trips_by_route.get((rid, direction0, dt_str), [])
                chosen = _pick_departures(pts, sh_start, sh_end, n_trips, d)

                cash_total = 0
                shift_info = {
                    "id": sh_id,
                    "sa_id": att_sa_id,
                    "company_key": ckey,
                    "company_id": comp.id,
                    "route_id": rid,
                    "route_ref": ref,
                    "vehicle_plate": plate,
                    "user_id": att_id,
                    "device_id": pos_id,
                    "work_date": d,
                    "opened_at": sh_start + timedelta(minutes=rng.randint(0, 4)),
                    "closed_at": None if is_today and eff_end == cutoff_now else (eff_end - timedelta(minutes=1)),
                    "opening_cash": 0,
                    "cash_collected": 0,
                    "slip_code": f"C-{ref}-{d.strftime('%y%m%d')}-{half + 1}",
                    "status": "OPEN" if (is_today and eff_end == cutoff_now) else "CLOSED",
                    "cash_received": None,
                    "received_by": None,
                    "received_at": None,
                    "received_in_shift_id": None,
                    "received_note": None,
                    "resolved_by": None,
                    "resolved_at": None,
                    "resolution": None,
                    "discrepancy_reason": None,
                    "force_closed_by": None,
                    "force_close_reason": None,
                    "force_close_reason_code": None,
                }
                if shift_info["closed_at"] is not None and shift_info["closed_at"] > cutoff_now:
                    shift_info["closed_at"] = cutoff_now

                for t_idx, (pt, dep_dt, arr_dt) in enumerate(chosen):
                    if dep_dt >= cutoff_now:
                        continue
                    direction = direction0 if t_idx % 2 == 0 else ("BACK" if direction0 == "OUT" else "OUT")
                    if pt is not None and t_idx == 0:
                        sat_rows.append({"shift_assignment_id": att_sa_id, "planned_trip_id": pt["id"]})

                    trip_id = det_id("trip", sh_id, t_idx)
                    # Khoảng 1/8 số chuyến xuất bến trễ, để báo cáo đúng lịch có số liệu giống thật
                    late = rng.random() < 0.12
                    started_at = dep_dt + timedelta(minutes=rng.randint(6, 18) if late else rng.randint(-1, 4))
                    if started_at < shift_info["opened_at"]:
                        started_at = shift_info["opened_at"]
                    if started_at >= cutoff_now:
                        continue
                    ended_at = arr_dt + timedelta(minutes=rng.randint(-3, 6))
                    if ended_at > cutoff_now:
                        ended_at = cutoff_now - timedelta(seconds=30)
                    if ended_at <= started_at:
                        ended_at = started_at + timedelta(minutes=1)

                    is_auto_closed = (not is_today and auto_closed_counter < 10 and day_idx % 3 == 1 and slot_idx == 1 and half == 1 and t_idx == 0)
                    if is_auto_closed:
                        auto_closed_counter += 1
                    is_incident = (not is_today and incident_counter < 6 and day_idx % 5 == 2 and slot_idx in (0, 3) and half == 0 and t_idx == 0)
                    if is_incident:
                        incident_counter += 1

                    trip_rows.append(
                        {
                            "id": trip_id,
                            "shift_id": sh_id,
                            "direction": direction,
                            "started_at": started_at,
                            "ended_at": ended_at,
                            "auto_closed": is_auto_closed,
                            "incident": is_incident,
                            "planned_trip_id": pt["id"] if (pt is not None and t_idx == 0) else None,
                        }
                    )
                    if is_incident:
                        summary.incident_trips.append({
                            "id": trip_id, "shift_id": sh_id, "company_id": comp.id, "company_key": ckey,
                            "route_id": rid, "vehicle_plate": plate, "user_id": att_id, "device_id": pos_id,
                            "started_at": started_at, "ended_at": ended_at,
                        })
                    if is_auto_closed:
                        summary.auto_closed_trips.append({"id": trip_id, "shift_id": sh_id})

                    # Sự kiện TRIP_START
                    next_pos_event(
                        pos_id, sh_id, trip_id, "TRIP_START",
                        f"TRIP_START|{trip_id}|{direction}|{int(started_at.timestamp())}",
                        started_at, started_at + timedelta(seconds=3),
                    )

                    stops = world.stops_by_route_dir.get((rid, direction), [])
                    if not stops:
                        stops = [{"seq": s, "lat": 10.77 + s * 0.002, "lng": 106.69 + s * 0.002} for s in range(1, 20)]

                    # Số lượt lên xe trong chuyến theo khung giờ cao điểm/thấp điểm/cuối tuần
                    base_scans = _peak_weight(started_at.hour, is_weekend)
                    n_scans = max(4, base_scans + rng.randint(-3, 4))
                    dur_sec = max(120, int((ended_at - started_at).total_seconds()))
                    boarded_cnt = 0
                    exited_cnt = 0

                    # Vị trí xe gần nhất (chỉ lưu 3 ngày gần đây để gọn bảng)
                    if day_idx >= 27:
                        for p_step in range(3):
                            st_sample = stops[min(len(stops) - 1, (p_step * len(stops)) // 3)]
                            rec_at = started_at + timedelta(seconds=int(dur_sec * (p_step + 1) / 4))
                            if rec_at <= cutoff_now:
                                veh_pos_rows.append(
                                    {
                                        "id": det_id("vpos", trip_id, p_step),
                                        "trip_id": trip_id,
                                        "device_id": pos_id,
                                        "vehicle_plate": plate,
                                        "lat": float(st_sample["lat"]),
                                        "lng": float(st_sample["lng"]),
                                        "accuracy_m": round(rng.uniform(4.0, 14.0), 1),
                                        "recorded_at": rec_at,
                                    }
                                )

                    for s_idx in range(n_scans):
                        frac = (s_idx + 0.5) / (n_scans + 0.5)
                        scanned_at = started_at + timedelta(seconds=int(dur_sec * frac))
                        if scanned_at >= ended_at or scanned_at > cutoff_now:
                            continue
                        stop_i = min(len(stops) - 1, max(0, int(frac * (len(stops) - 1))))
                        st_obj = stops[stop_i]
                        stop_seq = int(st_obj["seq"])
                        lat = float(st_obj["lat"])
                        lng = float(st_obj["lng"])

                        # Chọn chế độ offline trễ (khoảng 11%)
                        is_offline = (rng.random() < 0.11 and not is_today)
                        mode = "OFFLINE" if is_offline else "ONLINE"
                        if is_offline:
                            delay_min = rng.randint(25, 240)
                            synced_at = min(cutoff_now, scanned_at + timedelta(minutes=delay_min))
                            summary.offline_count += 1
                        else:
                            synced_at = min(cutoff_now, scanned_at + timedelta(seconds=rng.randint(1, 5)))

                        # Chọn phương thức
                        roll = rng.random()
                        manual_reason: str | None = None
                        child_pass_id: uuid.UUID | None = None
                        companion_of_id: uuid.UUID | None = None
                        cccd_h: str | None = None
                        card_id: uuid.UUID | None = None
                        raw_card_uid: str | None = None
                        p: PassengerCtx | None = None

                        if is_incident and s_idx == n_scans - 1:
                            method = "MANUAL_FREE"
                            manual_reason = "VEHICLE_TRANSFER"
                        elif not locked_card_used and day_idx == 24 and slot_idx == 0 and s_idx == 2:
                            method = "NFC"
                            p = locked_card_pax
                            card_id = p.card_id
                            raw_card_uid = p.card_uid
                            locked_card_used = True
                        elif roll < 0.42:
                            method = "QR"
                            p = rng.choice(qr_pax)
                        elif roll < 0.65:
                            method = "NFC"
                            p = rng.choice(nfc_pax)
                            card_id = p.card_id
                            raw_card_uid = p.card_uid
                        elif roll < 0.72:
                            method = "CCCD"
                            p = rng.choice(elderly_pax)
                            cccd_h = p.cccd_hash
                        elif roll < 0.87:
                            method = "CASH"
                            p = None
                        elif roll < 0.92:
                            method = "MANUAL_FREE"
                            manual_reason = rng.choice(("UNDER_AGE", "ELDERLY_VNEID", "CCCD_UNREADABLE", "OTHER"))
                            p = None
                        elif roll < 0.96:
                            method = "CHILD_QR"
                            p = rng.choice(parent_pax)
                            child_pass_id = p.child_pass_id
                        else:
                            # Đi kèm (chọn QR/NFC ở cùng lượt; tạo lượt cha trước rồi lượt con)
                            method = "QR"
                            p = rng.choice(qr_pax)

                        # Không đủ tiền: có mạng thì bị từ chối ngay; mất mạng mới phát sinh nợ và bị chặn sau khoảng 2 lượt
                        if p is not None and p.kind == "DEBT" and (
                            mode == "ONLINE" or summary.wallet_debts[p.wallet_id] >= 14000
                        ):
                            continue

                        scan_id = det_id("scan", trip_id, s_idx)

                        # Xử lý thẻ bị khóa (RED, loss CARD_LOCKED)
                        if p is not None and p.id == locked_card_pax.id and method == "NFC":
                            seq, prev_h, ev_h = next_pos_event(
                                pos_id, sh_id, trip_id, "SCAN",
                                f"SCAN|{scan_id}|NFC|{raw_card_uid}|{int(scanned_at.timestamp())}",
                                scanned_at, synced_at, {"result": "RED", "reason": "CARD_LOCKED"},
                            )
                            scan_rows.append(
                                {
                                    "id": scan_id, "device_id": pos_id, "device_seq": seq, "prev_hmac": prev_h,
                                    "event_hmac": ev_h, "trip_id": trip_id, "tap": "ON", "vehicle_plate": plate,
                                    "stop_seq": stop_seq, "stop_source": "GPS", "matched_on_id": None,
                                    "method": "NFC", "user_id": p.id, "card_id": card_id, "raw_card_uid": raw_card_uid,
                                    "companion_of_id": None, "cccd_hash": None, "manual_reason": None, "receipt_no": None,
                                    "qr_nonce": None, "qr_issued_at": None, "scanned_at": scanned_at,
                                    "lat": lat, "lng": lng, "confirm_lat": None, "confirm_lng": None,
                                    "gps_check": None, "bus_distance_m": None, "exit_methods": None,
                                    "mode": mode, "pos_result": "RED", "fare_charged": 0,
                                    "fare_rule_applied": "CARD_LOCKED", "loss_reason": "CARD_LOCKED",
                                    "synced_at": synced_at, "cap_fare": None, "concession": None,
                                    "child_pass_id": None,
                                }
                            )
                            summary.scan_count += 1
                            continue

                        has_valid_pass = False
                        if p is not None and p.pass_id and p.pass_valid_from and p.pass_valid_until:
                            if p.pass_valid_from <= scanned_at <= p.pass_valid_until:
                                if not p.pass_route_ids or rid in p.pass_route_ids:
                                    has_valid_pass = True

                        calc = compute_boarding_fare(
                            loader, tracker,
                            route_id=rid, direction=direction, occurred_at=scanned_at,
                            method=method, user_id=p.id if p else None,
                            concession=p.concession if p else "NONE",
                            birth_year=p.birth_year if p else None,
                            has_valid_pass=has_valid_pass,
                            manual_reason=manual_reason,
                        )
                        fare = calc.fare_charged
                        ledger_charged = 0

                        # Ghi ví / sổ cái nếu là lượt trừ ví
                        if p is not None and method in ("QR", "NFC", "CCCD", "CHILD_QR") and fare > 0:
                            if p.kind == "DEBT":
                                bal = summary.wallet_balances[p.wallet_id]
                                if bal >= fare:
                                    wtx_rows.append(
                                        {
                                            "id": det_id("wtx", "fare", scan_id), "wallet_id": p.wallet_id,
                                            "type": "FARE", "amount": -fare, "scan_log_id": scan_id,
                                            "shift_id": None, "payment_order_id": None, "pass_id": None,
                                            "complaint_id": None, "idem": f"demo30:fare:{scan_id}", "created_at": synced_at,
                                        }
                                    )
                                    summary.wallet_balances[p.wallet_id] -= fare
                                    ledger_charged = fare
                                else:
                                    if bal > 0:
                                        wtx_rows.append(
                                            {
                                                "id": det_id("wtx", "fare_p", scan_id), "wallet_id": p.wallet_id,
                                                "type": "FARE", "amount": -bal, "scan_log_id": scan_id,
                                                "shift_id": None, "payment_order_id": None, "pass_id": None,
                                                "complaint_id": None, "idem": f"demo30:fare_p:{scan_id}", "created_at": synced_at,
                                            }
                                        )
                                        summary.wallet_balances[p.wallet_id] = 0
                                    shortfall = fare - bal
                                    wtx_rows.append(
                                        {
                                            "id": det_id("wtx", "debt", scan_id), "wallet_id": p.wallet_id,
                                            "type": "DEBT", "amount": -shortfall, "scan_log_id": scan_id,
                                            "shift_id": sh_id, "payment_order_id": None, "pass_id": None,
                                            "complaint_id": None, "idem": f"demo30:debt:{scan_id}", "created_at": synced_at,
                                        }
                                    )
                                    summary.wallet_debts[p.wallet_id] += shortfall
                                    ledger_charged = fare
                            else:
                                ensure_balance(p, fare, scanned_at, f"ride_{scan_id.hex[:8]}")
                                wtx_rows.append(
                                    {
                                        "id": det_id("wtx", "fare", scan_id), "wallet_id": p.wallet_id,
                                        "type": "FARE", "amount": -fare, "scan_log_id": scan_id,
                                        "shift_id": None, "payment_order_id": None, "pass_id": None,
                                        "complaint_id": None, "idem": f"demo30:fare:{scan_id}", "created_at": synced_at,
                                    }
                                )
                                summary.wallet_balances[p.wallet_id] -= fare
                                ledger_charged = fare

                        if method == "CASH":
                            cash_total += fare

                        if p is not None and method in ("QR", "NFC"):
                            tracker.record(p.id, scanned_at, rid, fare, calc.cap_fare, calc.rule_applied)

                        seq, prev_h, ev_h = next_pos_event(
                            pos_id, sh_id, trip_id, "SCAN",
                            f"SCAN|{scan_id}|{method}|{fare}|{int(scanned_at.timestamp())}",
                            scanned_at, synced_at, {"result": "GREEN", "fare": fare, "rule": calc.rule_applied},
                        )
                        exit_methods_val = rv["exit_methods"] if (is_stop_count and calc.is_max_fare) else None
                        scan_rows.append(
                            {
                                "id": scan_id, "device_id": pos_id, "device_seq": seq, "prev_hmac": prev_h,
                                "event_hmac": ev_h, "trip_id": trip_id, "tap": "ON", "vehicle_plate": plate,
                                "stop_seq": stop_seq, "stop_source": "GPS" if s_idx % 5 != 0 else "MANUAL",
                                "matched_on_id": None, "method": method, "user_id": p.id if p else None,
                                "card_id": card_id, "raw_card_uid": raw_card_uid, "companion_of_id": None,
                                "cccd_hash": cccd_h, "manual_reason": manual_reason,
                                "receipt_no": f"VL-{ref}-{d.strftime('%m%d')}-{s_idx:03d}" if method == "CASH" else None,
                                "qr_nonce": det_id("nonce", scan_id).hex[:12] if method in ("QR", "CHILD_QR") else None,
                                "qr_issued_at": (scanned_at - timedelta(seconds=6)) if method in ("QR", "CHILD_QR") else None,
                                "scanned_at": scanned_at, "lat": lat, "lng": lng,
                                "confirm_lat": None, "confirm_lng": None, "gps_check": None, "bus_distance_m": None,
                                "exit_methods": exit_methods_val, "mode": mode, "pos_result": "GREEN",
                                "fare_charged": fare, "fare_rule_applied": calc.rule_applied, "loss_reason": None,
                                "synced_at": synced_at, "cap_fare": calc.cap_fare,
                                "concession": calc.concession if method in ("QR", "NFC") else None,
                                "child_pass_id": child_pass_id,
                            }
                        )
                        sfs_rows.append(
                            {
                                "scan_log_id": scan_id,
                                "fare_rule": calc.rule_applied,
                                "cap_fare": calc.cap_fare,
                                "updated_at": synced_at,
                            }
                        )
                        boarded_cnt += 1
                        summary.scan_count += 1

                        rec = ScanRecord(
                            id=scan_id, user_id=p.id if p else None, wallet_id=p.wallet_id if p else None,
                            card_id=card_id, device_id=pos_id, shift_id=sh_id, trip_id=trip_id,
                            company_id=comp.id, route_id=rid, route_ref=ref, direction=direction,
                            vehicle_plate=plate, method=method, mode=mode, scanned_at=scanned_at,
                            fare_charged=fare, ledger_net_charged=ledger_charged, fare_rule=calc.rule_applied,
                            stop_seq=stop_seq, lat=lat, lng=lng, pos_result="GREEN",
                            manual_reason=manual_reason, has_exit=False,
                        )
                        summary.scans.append(rec)

                        # Lượt đi kèm (COMPANION) cho 4% trường hợp
                        if roll >= 0.96 and p is not None and p.kind != "DEBT":
                            comp_scan_id = det_id("scan_comp", scan_id)
                            comp_fare = loader.base_fare_at(rv["fare_group_id"], d)
                            if is_stop_count:
                                comp_fare = loader.max_reachable_fare(rid, rv["fare_group_id"], d, direction, comp_fare)
                            ensure_balance(p, comp_fare, scanned_at, f"comp_{comp_scan_id.hex[:8]}")
                            wtx_rows.append(
                                {
                                    "id": det_id("wtx", "comp", comp_scan_id), "wallet_id": p.wallet_id,
                                    "type": "FARE", "amount": -comp_fare, "scan_log_id": comp_scan_id,
                                    "shift_id": None, "payment_order_id": None, "pass_id": None,
                                    "complaint_id": None, "idem": f"demo30:comp:{comp_scan_id}",
                                    "created_at": synced_at,
                                }
                            )
                            summary.wallet_balances[p.wallet_id] -= comp_fare
                            cseq, cprev_h, cev_h = next_pos_event(
                                pos_id, sh_id, trip_id, "SCAN",
                                f"SCAN|{comp_scan_id}|COMPANION|{comp_fare}|{int(scanned_at.timestamp())}",
                                scanned_at + timedelta(seconds=2), synced_at + timedelta(seconds=2),
                                {"result": "GREEN", "fare": comp_fare, "companion_of": str(scan_id)},
                            )
                            scan_rows.append(
                                {
                                    "id": comp_scan_id, "device_id": pos_id, "device_seq": cseq, "prev_hmac": cprev_h,
                                    "event_hmac": cev_h, "trip_id": trip_id, "tap": "ON", "vehicle_plate": plate,
                                    "stop_seq": stop_seq, "stop_source": "GPS", "matched_on_id": None,
                                    "method": "COMPANION", "user_id": p.id, "card_id": None, "raw_card_uid": None,
                                    "companion_of_id": scan_id, "cccd_hash": None, "manual_reason": None,
                                    "receipt_no": None, "qr_nonce": None, "qr_issued_at": None,
                                    "scanned_at": scanned_at + timedelta(seconds=2), "lat": lat, "lng": lng,
                                    "confirm_lat": None, "confirm_lng": None, "gps_check": None, "bus_distance_m": None,
                                    "exit_methods": None, "mode": mode, "pos_result": "GREEN",
                                    "fare_charged": comp_fare, "fare_rule_applied": "BASE", "loss_reason": None,
                                    "synced_at": synced_at + timedelta(seconds=2), "cap_fare": None,
                                    "concession": None, "child_pass_id": None,
                                }
                            )
                            boarded_cnt += 1
                            summary.scan_count += 1

                        # Lượt xuống và hoàn chênh trên tuyến tính theo số trạm (tuyến 150)
                        if (
                            is_stop_count
                            and calc.is_max_fare
                            and p is not None
                            and method in ("QR", "NFC")
                            and stop_i < len(stops) - 3
                            and rng.random() < 0.72
                        ):
                            exit_stop_i = min(len(stops) - 1, stop_i + rng.randint(2, min(14, len(stops) - 1 - stop_i)))
                            exit_st = stops[exit_stop_i]
                            exit_seq = int(exit_st["seq"])
                            stops_traveled = max(1, abs(exit_seq - stop_seq))
                            exit_at = min(ended_at - timedelta(seconds=10), scanned_at + timedelta(minutes=max(4, stops_traveled * 2)))
                            if exit_at > scanned_at and exit_at <= cutoff_now:
                                recalc = compute_boarding_fare(
                                    loader, PassengerCapTracker(),
                                    route_id=rid, direction=direction, occurred_at=scanned_at,
                                    method=method, user_id=p.id, concession=p.concession,
                                    birth_year=p.birth_year, stops_count=stops_traveled,
                                )
                                actual_fare = recalc.fare_charged
                                refund = max(0, fare - actual_fare)
                                exit_id = det_id("scan_exit", scan_id)
                                use_reader = (er_id is not None and method == "NFC" and rng.random() < 0.55)
                                exit_dev = er_id if use_reader else (p.phone_device_id or pos_id)
                                exit_method = method if use_reader else "APP_GPS"
                                gps_check = None if use_reader else ("THREE_WAY" if rng.random() < 0.78 else "PHONE_ONLY")
                                er_dev_seq = None
                                if use_reader:
                                    er_seq[exit_dev] = er_seq.get(exit_dev, 0) + 1
                                    er_dev_seq = er_seq[exit_dev]
                                scan_rows.append(
                                    {
                                        "id": exit_id, "device_id": exit_dev, "device_seq": er_dev_seq,
                                        "prev_hmac": None, "event_hmac": None, "trip_id": trip_id, "tap": "OFF",
                                        "vehicle_plate": plate, "stop_seq": exit_seq, "stop_source": "GPS",
                                        "matched_on_id": scan_id, "method": exit_method, "user_id": p.id,
                                        "card_id": card_id if use_reader else None, "raw_card_uid": None,
                                        "companion_of_id": None, "cccd_hash": None, "manual_reason": None,
                                        "receipt_no": None, "qr_nonce": None, "qr_issued_at": None,
                                        "scanned_at": exit_at, "lat": float(exit_st["lat"]), "lng": float(exit_st["lng"]),
                                        "confirm_lat": float(exit_st["lat"]) + 0.0001,
                                        "confirm_lng": float(exit_st["lng"]) + 0.0001,
                                        "gps_check": gps_check,
                                        "bus_distance_m": rng.randint(12, 65) if gps_check == "THREE_WAY" else None,
                                        "exit_methods": None, "mode": "ONLINE", "pos_result": "GREEN",
                                        "fare_charged": actual_fare, "fare_rule_applied": recalc.rule_applied,
                                        "loss_reason": None, "synced_at": min(cutoff_now, exit_at + timedelta(seconds=5)),
                                        "cap_fare": recalc.cap_fare, "concession": recalc.concession,
                                        "child_pass_id": None,
                                    }
                                )
                                if not use_reader and day_idx >= 26:
                                    exit_sig_rows.append(
                                        {
                                            "id": det_id("exit_sig", exit_id),
                                            "scan_on_id": scan_id,
                                            "trip_id": trip_id,
                                            "stop_seq": exit_seq,
                                            "created_at": exit_at - timedelta(seconds=20),
                                            "delivered_at": exit_at - timedelta(seconds=10),
                                        }
                                    )
                                if refund > 0:
                                    wtx_rows.append(
                                        {
                                            "id": det_id("wtx", "adj_ref", exit_id), "wallet_id": p.wallet_id,
                                            "type": "FARE_ADJUST_REFUND", "amount": refund,
                                            "scan_log_id": exit_id, "shift_id": None, "payment_order_id": None,
                                            "pass_id": None, "complaint_id": None,
                                            "idem": f"demo30:adj_ref:{exit_id}",
                                            "created_at": min(cutoff_now, exit_at + timedelta(seconds=5)),
                                        }
                                    )
                                    summary.wallet_balances[p.wallet_id] += refund
                                    tracker.adjust_refund(p.id, d, refund)
                                    rec.ledger_net_charged = max(0, rec.ledger_net_charged - refund)
                                    rec.exit_refund = refund
                                rec.has_exit = True
                                rec.exit_scan_id = exit_id
                                exited_cnt += 1
                                summary.exit_count += 1

                    # Độ đông chuyến (trip_occupancy)
                    occ_rows.append(
                        {
                            "trip_id": trip_id,
                            "boarded": boarded_cnt,
                            "exited": exited_cnt,
                            "updated_at": ended_at,
                        }
                    )

                    # Sự kiện TRIP_END
                    next_pos_event(
                        pos_id, sh_id, trip_id, "TRIP_END",
                        f"TRIP_END|{trip_id}|{boarded_cnt}|{int(ended_at.timestamp())}",
                        ended_at, min(cutoff_now, ended_at + timedelta(seconds=4)),
                    )

                shift_info["cash_collected"] = cash_total
                crew_shifts_by_company[ckey].append(shift_info)

    # 5. Đưa các ca debts của khách nợ thêm vào blacklist nếu có nợ
    for p in debt_pax:
        if summary.wallet_debts[p.wallet_id] > 0:
            conn.execute(
                text(
                    "INSERT INTO blacklist (id, target_type, target_id, reason, version, created_at) "
                    "VALUES (:id, 'USER', :tid, 'DEBT', 13, :cat) ON CONFLICT (id) DO NOTHING"
                ),
                {"id": det_id("blacklist", "debt_pax", p.id), "tid": p.id, "cat": world.now - timedelta(days=2)},
            )

    # 6. Đối soát ca xe -> bàn giao vào ca quầy -> đối soát ca quầy -> nộp ngân hàng (có phiếu hủy)
    deposit_rows: list[dict[str, Any]] = []
    deposit_shift_rows: list[dict[str, Any]] = []
    deposit_void_rows: list[dict[str, Any]] = []

    for ckey, comp in world.companies.items():
        c_shifts = crew_shifts_by_company[ckey]
        k_shifts = counter_shifts_by_company[ckey]
        disc_done = 0

        for idx, sh in enumerate(c_shifts):
            if sh["status"] == "OPEN":
                continue
            d = sh["work_date"]
            days_ago = (world.today - d).days
            if days_ago == 0:
                sh["status"] = "CLOSED"
                continue
            if days_ago == 1 and idx % 3 == 0:
                # Chừa vài ca CLOSED chờ nhận tiền
                sh["status"] = "CLOSED"
                continue

            recv_at = min(world.now - timedelta(minutes=10), sh["closed_at"] + timedelta(minutes=40))
            cash_col = sh["cash_collected"]
            use_counter = (d != world.today and (ckey, d) in counter_shift_by_day and idx % 2 == 0)
            if use_counter:
                ksh = counter_shift_by_day[(ckey, d)]
                sh["received_by"] = ksh["user_id"]
                sh["received_in_shift_id"] = ksh["id"]
                recv_at = min(world.now - timedelta(minutes=10), max(sh["closed_at"] + timedelta(minutes=15), ksh["opened_at"] + timedelta(hours=2)))
                if recv_at > ksh["closed_at"]:
                    recv_at = ksh["closed_at"] - timedelta(minutes=2)
            else:
                sh["received_by"] = comp.mgr1_id

            if disc_done < 3 and cash_col >= 14000 and days_ago >= 3:
                delta = -7000 if disc_done != 1 else 7000
                sh["cash_received"] = max(0, cash_col + delta)
                sh["status"] = "DISCREPANCY"
                sh["received_note"] = "Thiếu 1 vé lẻ khi kiểm đếm." if delta < 0 else "Dư 7.000đ trong túi tiền lẻ."
                sh["discrepancy_reason"] = sh["received_note"]
                if disc_done < 2:
                    sh["resolved_by"] = comp.mgr2_id
                    sh["resolved_at"] = min(world.now - timedelta(minutes=5), recv_at + timedelta(hours=5))
                    sh["resolution"] = "PAID_BACK" if delta < 0 else "MISCOUNT"
                disc_done += 1
            else:
                sh["cash_received"] = cash_col
                sh["status"] = "RECONCILED"
                sh["received_note"] = "Đã đếm đủ."
            sh["received_at"] = recv_at
            if use_counter:
                counter_shift_by_day[(ckey, d)]["received_crew_cash"] += sh["cash_received"]

        # Chốt tiền & đối soát ca quầy
        for idx, ksh in enumerate(k_shifts):
            ksh["cash_collected"] = max(0, ksh["opening_cash"] + ksh["tx_cash"] + ksh["received_crew_cash"])
            days_ago = (world.today - ksh["work_date"]).days
            if days_ago <= 1:
                ksh["status"] = "CLOSED"
                continue
            recv_at = min(world.now - timedelta(minutes=10), ksh["closed_at"] + timedelta(minutes=45))
            ksh["received_by"] = comp.mgr1_id
            ksh["received_at"] = recv_at
            if idx == 4:
                ksh["cash_received"] = max(0, ksh["cash_collected"] - 20000)
                ksh["status"] = "DISCREPANCY"
                ksh["received_note"] = "Lệch 20.000đ tiền cọc thẻ khi giao ca."
                ksh["discrepancy_reason"] = ksh["received_note"]
                ksh["resolved_by"] = comp.mgr2_id
                ksh["resolved_at"] = min(world.now - timedelta(minutes=5), recv_at + timedelta(hours=6))
                ksh["resolution"] = "COMPANY_BEARS"
            else:
                ksh["cash_received"] = ksh["cash_collected"]
                ksh["status"] = "RECONCILED"
                ksh["received_note"] = "Khớp sổ quầy."

        # Phiếu nộp ngân hàng (chọn các ca quầy đã đối soát & không gộp vào ca quầy khác)
        eligible = [
            ksh for ksh in k_shifts
            if ksh["cash_received"] and ksh["cash_received"] > 0
            and (ksh["status"] == "RECONCILED" or (ksh["status"] == "DISCREPANCY" and ksh["resolved_by"] is not None))
        ]
        # Tạo ảnh biên lai nhỏ
        receipt_png = make_png_bytes(80, 50, (38, 92, 148))
        batch_size = 5
        dep_idx = 0
        for b_start in range(0, min(len(eligible), 15), batch_size):
            group = eligible[b_start : b_start + batch_size]
            if not group:
                break
            expected = sum(s["cash_received"] for s in group)
            dep_on = max(s["received_at"].date() for s in group)
            dep_on = min(world.today, dep_on)
            dep_id = det_id("bank_deposit", ckey, dep_idx)
            proof_key = f"bank_deposits/{dep_id}.png"
            write_upload_file(uploads_dir, proof_key, receipt_png)
            # Phiếu thứ 2: nộp lệch nhẹ kèm ghi chú; phiếu thứ 3: bị hủy
            is_diff = (dep_idx == 1)
            is_void = (dep_idx == 2)
            actual_amt = expected - 10000 if is_diff else expected
            note = "Ngân hàng trừ phí kiểm đếm tiền lẻ." if is_diff else f"Nộp tiền mặt đợt {dep_idx + 1} - {COMPANY_CODE[comp.key]}."
            created_at = min(world.now - timedelta(minutes=5), max(s["received_at"] for s in group) + timedelta(hours=2))
            deposit_rows.append(
                {
                    "id": dep_id, "company_id": comp.id, "amount": actual_amt, "expected_amount": expected,
                    "deposited_on": dep_on, "proof_key": proof_key, "note": note,
                    "recorded_by": comp.mgr1_id, "created_at": created_at,
                }
            )
            for s in group:
                deposit_shift_rows.append(
                    {"shift_id": s["id"], "deposit_id": dep_id, "amount": s["cash_received"], "released": is_void}
                )
            if is_void:
                deposit_void_rows.append(
                    {
                        "deposit_id": dep_id,
                        "voided_by": comp.mgr2_id,
                        "reason": "Tải nhầm ảnh biên lai của đợt trước, cần lập lại phiếu mới.",
                        "created_at": min(world.now - timedelta(minutes=2), created_at + timedelta(hours=3)),
                    }
                )
            dep_idx += 1

    # Gom toàn bộ shifts để insert
    all_crew = crew_shifts_by_company["samco"] + crew_shifts_by_company["htx195"]
    all_counter = counter_shifts_by_company["samco"] + counter_shifts_by_company["htx195"]
    for sh in all_crew:
        shift_rows.append(
            {
                "id": sh["id"], "user_id": sh["user_id"], "device_id": sh["device_id"],
                "route_id": sh["route_id"], "vehicle_plate": sh["vehicle_plate"], "role": "CREW",
                "company_id": sh["company_id"], "opened_at": sh["opened_at"], "closed_at": sh["closed_at"],
                "opening_cash": sh["opening_cash"], "cash_collected": sh["cash_collected"],
                "cash_received": sh["cash_received"], "received_by": sh["received_by"],
                "shift_assignment_id": sh["sa_id"], "received_in_shift_id": None,
                "resolved_by": sh["resolved_by"], "resolution": sh["resolution"],
                "discrepancy_reason": sh["discrepancy_reason"], "status": sh["status"],
                "slip_code": sh["slip_code"], "received_at": sh["received_at"],
                "received_note": sh["received_note"], "resolved_at": sh["resolved_at"],
            }
        )
    for ksh in all_counter:
        shift_rows.append(
            {
                "id": ksh["id"], "user_id": ksh["user_id"], "device_id": ksh["device_id"],
                "route_id": None, "vehicle_plate": None, "role": "CASHIER",
                "company_id": ksh["company_id"], "opened_at": ksh["opened_at"], "closed_at": ksh["closed_at"],
                "opening_cash": ksh["opening_cash"], "cash_collected": ksh["cash_collected"],
                "cash_received": ksh["cash_received"], "received_by": ksh["received_by"],
                "shift_assignment_id": ksh["sa_id"], "received_in_shift_id": None,
                "resolved_by": ksh["resolved_by"], "resolution": ksh["resolution"],
                "discrepancy_reason": ksh["discrepancy_reason"], "status": ksh["status"],
                "slip_code": ksh["slip_code"], "received_at": ksh["received_at"],
                "received_note": ksh["received_note"], "resolved_at": ksh["resolved_at"],
            }
        )

    # Nạp theo lô đúng thứ tự phụ thuộc FK
    _batch_insert(
        conn,
        """
        INSERT INTO shift_assignments (
            id, user_id, route_id, company_id, vehicle_plate, work_date,
            role, duty, pos_holder, start_at, end_at, counter_location, status
        )
        VALUES (
            :id, :user_id, :route_id, :company_id, :plate, :work_date,
            :role, :duty, :pos_holder, :start_at, :end_at, :counter_loc, :status
        )
        ON CONFLICT (id) DO NOTHING
        """,
        sa_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO shifts (
            id, user_id, device_id, route_id, vehicle_plate, role, company_id,
            opened_at, closed_at, opening_cash, cash_collected, cash_received,
            received_by, shift_assignment_id, received_in_shift_id,
            resolved_by, resolution, discrepancy_reason, status, slip_code,
            received_at, received_note, resolved_at
        )
        VALUES (
            :id, :user_id, :device_id, :route_id, :vehicle_plate, :role, :company_id,
            :opened_at, :closed_at, :opening_cash, :cash_collected, :cash_received,
            :received_by, :shift_assignment_id, :received_in_shift_id,
            :resolved_by, :resolution, :discrepancy_reason, :status, :slip_code,
            :received_at, :received_note, :resolved_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        shift_rows,
    )
    # Cập nhật received_in_shift_id sau khi cả ca xe & ca quầy đã tồn tại
    link_rows = [
        {"id": sh["id"], "ksh_id": sh["received_in_shift_id"]}
        for sh in all_crew
        if sh.get("received_in_shift_id") is not None
    ]
    _batch_insert(
        conn,
        "UPDATE shifts SET received_in_shift_id = :ksh_id WHERE id = :id",
        link_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO shift_assignment_trips (shift_assignment_id, planned_trip_id)
        VALUES (:shift_assignment_id, :planned_trip_id)
        ON CONFLICT DO NOTHING
        """,
        sat_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO trips (id, shift_id, direction, started_at, ended_at, auto_closed, incident, planned_trip_id)
        VALUES (:id, :shift_id, :direction, :started_at, :ended_at, :auto_closed, :incident, :planned_trip_id)
        ON CONFLICT (id) DO NOTHING
        """,
        trip_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO trip_occupancy (trip_id, boarded, exited, updated_at)
        VALUES (:trip_id, :boarded, :exited, :updated_at)
        ON CONFLICT (trip_id) DO NOTHING
        """,
        occ_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO scan_logs (
            id, device_id, device_seq, prev_hmac, event_hmac, trip_id, tap, vehicle_plate,
            stop_seq, stop_source, matched_on_id, method, user_id, card_id, raw_card_uid,
            companion_of_id, cccd_hash, manual_reason, receipt_no, qr_nonce, qr_issued_at,
            scanned_at, lat, lng, confirm_lat, confirm_lng, gps_check, bus_distance_m,
            exit_methods, mode, pos_result, fare_charged, fare_rule_applied, loss_reason,
            synced_at, cap_fare, concession, child_pass_id
        )
        VALUES (
            :id, :device_id, :device_seq, :prev_hmac, :event_hmac, :trip_id, :tap, :vehicle_plate,
            :stop_seq, :stop_source, :matched_on_id, :method, :user_id, :card_id, :raw_card_uid,
            :companion_of_id, :cccd_hash, :manual_reason, :receipt_no, :qr_nonce, :qr_issued_at,
            :scanned_at, :lat, :lng, :confirm_lat, :confirm_lng, :gps_check, :bus_distance_m,
            :exit_methods, :mode, :pos_result, :fare_charged, :fare_rule_applied, :loss_reason,
            :synced_at, :cap_fare, :concession, :child_pass_id
        )
        ON CONFLICT (id) DO NOTHING
        """,
        scan_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO scan_fare_states (scan_log_id, fare_rule, cap_fare, updated_at)
        VALUES (:scan_log_id, :fare_rule, :cap_fare, :updated_at)
        ON CONFLICT (scan_log_id) DO NOTHING
        """,
        sfs_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO pos_events (
            event_id, device_id, shift_id, trip_id, seq, kind, payload,
            prev_hmac, hmac, result_json, status, reject_code, occurred_at, received_at
        )
        VALUES (
            :event_id, :device_id, :shift_id, :trip_id, :seq, :kind, :payload,
            :prev_hmac, :hmac, CAST(:result_json AS jsonb), :status, :reject_code, :occurred_at, :received_at
        )
        ON CONFLICT (event_id) DO NOTHING
        """,
        pos_event_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO payment_orders (
            id, code, wallet_id, gateway, amount, status, created_at, settled_at,
            idempotency_key, gateway_tx_id, failure_reason
        )
        VALUES (
            :id, :code, :wallet_id, :gateway, :amount, :status, :created_at, :settled_at,
            :idem, :gw_tx, :reason
        )
        ON CONFLICT (code) DO NOTHING
        """,
        po_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO passes (
            id, user_id, kind, price, purchased_at, activated_at, activate_before,
            valid_until, fare_group_id, cancelled_at
        )
        VALUES (
            :id, :user_id, :kind, :price, :purchased_at, :activated_at, :activate_before,
            :valid_until, :fare_group_id, :cancelled_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        pass_rows,
    )
    _batch_insert(
        conn,
        "INSERT INTO pass_routes (pass_id, route_id) VALUES (:pass_id, :route_id) ON CONFLICT DO NOTHING",
        pass_route_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO wallet_transactions (
            id, wallet_id, type, amount, scan_log_id, shift_id, payment_order_id,
            pass_id, complaint_id, idempotency_key, created_at
        )
        VALUES (
            :id, :wallet_id, :type, :amount, :scan_log_id, :shift_id, :payment_order_id,
            :pass_id, :complaint_id, :idem, :created_at
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        """,
        wtx_rows,
    )
    # Cập nhật debt_balance khớp sổ cái
    for wid, debt in summary.wallet_debts.items():
        if debt > 0:
            conn.execute(
                text("UPDATE wallets SET debt_balance = :d WHERE id = :wid"),
                {"d": debt, "wid": wid},
            )
    _batch_insert(
        conn,
        """
        INSERT INTO vehicle_positions (id, trip_id, device_id, vehicle_plate, lat, lng, accuracy_m, recorded_at)
        VALUES (:id, :trip_id, :device_id, :vehicle_plate, :lat, :lng, :accuracy_m, :recorded_at)
        ON CONFLICT (id) DO NOTHING
        """,
        veh_pos_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO exit_signals (id, scan_on_id, trip_id, stop_seq, created_at, delivered_at)
        VALUES (:id, :scan_on_id, :trip_id, :stop_seq, :created_at, :delivered_at)
        ON CONFLICT (id) DO NOTHING
        """,
        exit_sig_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO bank_deposits (
            id, company_id, amount, expected_amount, deposited_on, proof_key, note, recorded_by, created_at
        )
        VALUES (
            :id, :company_id, :amount, :expected_amount, :deposited_on, :proof_key, :note, :recorded_by, :created_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        deposit_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO bank_deposit_shifts (shift_id, deposit_id, amount, released)
        VALUES (:shift_id, :deposit_id, :amount, :released)
        ON CONFLICT DO NOTHING
        """,
        deposit_shift_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO bank_deposit_voids (deposit_id, voided_by, reason, created_at)
        VALUES (:deposit_id, :voided_by, :reason, :created_at)
        ON CONFLICT (deposit_id) DO NOTHING
        """,
        deposit_void_rows,
    )

    # Cập nhật last_seq / last_hmac trên từng POS
    for dev_id, seq in pos_seq.items():
        prev_h = pos_prev_hmac.get(dev_id)
        conn.execute(
            text("UPDATE devices SET last_seq = :seq, last_hmac = :hm WHERE id = :id"),
            {"seq": seq, "hm": prev_h, "id": dev_id},
        )
        summary.device_stats[dev_id] = (seq, prev_h)

    summary.crew_shifts = all_crew
    summary.counter_shifts = all_counter
    return summary
