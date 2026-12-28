"""Sinh khiếu nại (kèm ảnh), phản ánh, đánh giá, lượt nghi vấn, SOS, hỗ trợ, đơn nghỉ, yêu cầu thay đổi, thông báo, nhật ký."""
from __future__ import annotations

import json
import random
import uuid
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import text

from demo_30days_common import (
    chunked,
    det_id,
    dt_vn,
    make_png_bytes,
    write_upload_file,
)
from demo_30days_ops import WorldCtx
from demo_30days_traffic import TrafficSummary


def _batch_insert(conn, sql: str, rows: list[dict[str, Any]], size: int = 500) -> None:
    if not rows:
        return
    stmt = text(sql)
    for chunk in chunked(rows, size):
        conn.execute(stmt, chunk)


def generate_support_data(
    conn,
    world: WorldCtx,
    traffic: TrafficSummary,
    rng: random.Random,
    *,
    uploads_dir: str | None = None,
) -> dict[str, int]:
    counts: dict[str, int] = {}
    if traffic.skipped_already_seeded:
        return counts

    now = world.now
    today = world.today
    samco = world.companies["samco"]
    htx = world.companies["htx195"]

    # Lọc các lượt lên có user_id và đã bị trừ tiền thực (để hoàn khiếu nại không vượt số đã trừ)
    charged_scans = [
        s for s in traffic.scans
        if s.user_id is not None and s.wallet_id is not None and s.ledger_net_charged > 0 and s.method in ("QR", "NFC")
    ]
    exit_scans = [s for s in charged_scans if s.has_exit]
    all_user_scans = [s for s in traffic.scans if s.user_id is not None and s.pos_result == "GREEN"]

    # 1. Khiếu nại đủ trạng thái (12 khiếu nại) + ảnh + hoàn tiền <= ledger_net_charged
    base_comp_num = conn.execute(text("SELECT COALESCE(MAX(number), 0) FROM complaints")).scalar_one()
    comp_specs = [
        ("OPEN", "APP", "WRONG_FARE", "Bị trừ giá cao hơn bảng giá niêm yết trên tuyến.", None, 0, True, 1),
        ("OPEN", "COUNTER", "NO_EXIT_REFUND", "Đã bấm xác nhận xuống xe nhưng chưa thấy tiền hoàn chênh.", None, 0, True, 2),
        ("OPEN", "APP", "DOUBLE_CHARGE", "Quẹt thẻ NFC một lần nhưng app báo hai lượt.", None, 0, False, 3),
        ("WAITING_ADMIN", "APP", "WRONG_FARE", "Lượt đi trong khung giờ thấp điểm nhưng vẫn bị tính nguyên giá.", "Đã kiểm tra lịch trình, chuyển Quản trị viên duyệt hoàn.", 0, True, 4),
        ("WAITING_ADMIN", "APP", "NOT_MY_TRIP", "Không đi chuyến này lúc sáng sớm, nghi nhầm tài khoản.", "Chờ đối chiếu nhật ký thiết bị trước khi duyệt.", 0, False, 5),
        ("ACCEPTED", "APP", "WRONG_FARE", "Bị thu nhầm giá vé tối đa dù xuống sau 4 trạm.", "Đã xác minh dữ liệu trạm xuống và hoàn phần chênh lệch.", 3000, True, 8),
        ("ACCEPTED", "APP", "DOUBLE_CHARGE", "Trừ trùng lượt khi mạng chập chờn trên xe.", "Đã hoàn đủ tiền lượt bị trừ trùng vào ví.", -1, False, 10),  # -1 = toàn bộ ledger_net_charged
        ("ACCEPTED", "COUNTER", "NO_EXIT_REFUND", "Đầu đọc cửa sau không nhận thẻ lúc xuống.", "Đã kiểm tra dữ liệu hành trình và hoàn 3.000đ.", 3000, False, 12),
        ("ACCEPTED", "APP", "OTHER", "Nhờ kiểm tra lại lượt quét vé kỳ chưa được miễn phí.", "Đã cập nhật trạng thái đối soát, không phát sinh trừ tiền thêm.", 0, False, 15),
        ("REJECTED", "APP", "NOT_MY_TRIP", "Khiếu nại chuyến đi sáng thứ hai.", "Hệ thống ghi nhận xác thực đúng khóa thiết bị chính chủ tại thời điểm quét.", 0, False, 14),
        ("REJECTED", "COUNTER", "WRONG_FARE", "Cho rằng vé lượt bị thu cao.", "Giá vé đúng theo quy định áp dụng tại ngày đi (ngoài khung thấp điểm).", 0, False, 16),
        ("OPEN", "APP", "OTHER", "Hỏi về lịch sử hoàn tiền trên tuyến 150.", None, 0, False, 1),
    ]

    used_scan_ids: set[uuid.UUID] = set()
    complaint_rows: list[dict[str, Any]] = []
    comp_scan_rows: list[dict[str, Any]] = []
    comp_wtx_rows: list[dict[str, Any]] = []
    attachment_rows: list[dict[str, Any]] = []
    referral_rows: list[dict[str, Any]] = []

    pool_for_comp = exit_scans + charged_scans
    for idx, (st, ch, reason, desc, reply, req_refund, with_img, days_ago) in enumerate(comp_specs):
        # Chọn scan chưa dùng cho khiếu nại này
        sc = None
        for cand in pool_for_comp[idx * 3 :]:
            if cand.id not in used_scan_ids:
                sc = cand
                used_scan_ids.add(cand.id)
                break
        if sc is None:
            continue
        cid = det_id("complaint", idx + 1)
        created_at = min(now - timedelta(hours=2), max(sc.scanned_at + timedelta(hours=1), now - timedelta(days=days_ago)))
        if created_at >= now:
            created_at = now - timedelta(minutes=30)
        closed_at = (min(now - timedelta(minutes=10), created_at + timedelta(hours=12))) if st in ("ACCEPTED", "REJECTED") else None
        due_at = created_at + timedelta(days=3)
        handled_by = world.center_care_id if st != "OPEN" else None

        actual_refund = None
        if st == "ACCEPTED" and req_refund != 0:
            max_ref = sc.ledger_net_charged
            actual_refund = max_ref if req_refund == -1 else min(req_refund, max_ref)
            if actual_refund > 0 and sc.wallet_id is not None:
                comp_wtx_rows.append(
                    {
                        "id": det_id("wtx", "comp_ref", cid),
                        "wallet_id": sc.wallet_id,
                        "type": "COMPLAINT_REFUND",
                        "amount": actual_refund,
                        "scan_log_id": sc.id,
                        "complaint_id": cid,
                        "idem": f"demo30:comp_ref:{cid}",
                        "created_at": closed_at or now - timedelta(minutes=5),
                    }
                )
        elif st == "ACCEPTED":
            actual_refund = 0

        complaint_rows.append(
            {
                "id": cid,
                "number": base_comp_num + idx + 1,
                "user_id": sc.user_id,
                "channel": ch,
                "reason": reason,
                "description": desc,
                "status": st,
                "reply": reply,
                "due_at": due_at,
                "refund_amount": actual_refund,
                "handled_by": handled_by,
                "created_at": created_at,
                "closed_at": closed_at,
            }
        )
        comp_scan_rows.append(
            {
                "complaint_id": cid,
                "scan_log_id": sc.id,
                "is_open": st in ("OPEN", "WAITING_ADMIN"),
            }
        )
        if with_img:
            att_id = det_id("att", "complaint", cid)
            png = make_png_bytes(96, 64, (62, 118, 96) if idx % 2 == 0 else (120, 96, 60))
            key = f"complaints/{att_id}.png"
            write_upload_file(uploads_dir, key, png)
            attachment_rows.append(
                {
                    "id": att_id,
                    "entity_type": "COMPLAINT",
                    "entity_id": cid,
                    "storage_key": key,
                    "content_type": "image/png",
                    "byte_size": len(png),
                    "uploaded_by": sc.user_id,
                    "created_at": created_at + timedelta(minutes=1),
                }
            )

        # Chuyển Khai thác xác minh cho 4 khiếu nại
        if idx in (0, 1, 3, 5):
            answered = idx in (3, 5)
            ref_created = min(now - timedelta(minutes=20), created_at + timedelta(minutes=45))
            ref_ans_at = min(now - timedelta(minutes=5), ref_created + timedelta(hours=3)) if answered else None
            referral_rows.append(
                {
                    "id": det_id("ops_ref", cid),
                    "complaint_id": cid,
                    "route_id": sc.route_id,
                    "kind": ("FARE", "STOP", "FARE", "SCHEDULE")[idx % 4],
                    "note": "Nhờ bộ phận Khai thác kiểm tra lại dữ liệu trạm và giờ chạy chuyến này.",
                    "status": "ANSWERED" if answered else "OPEN",
                    "created_by": world.center_care_id,
                    "created_at": ref_created,
                    "answer": "Đã kiểm tra GPS hành trình: xe đi đúng lộ trình, trạm xuống lệch 1 trạm do GPS trễ." if answered else None,
                    "answered_by": world.center_ops_id if answered else None,
                    "answered_at": ref_ans_at,
                }
            )

    _batch_insert(
        conn,
        """
        INSERT INTO complaints (
            id, number, user_id, channel, reason, description, status, reply,
            due_at, refund_amount, handled_by, created_at, closed_at
        )
        VALUES (
            :id, :number, :user_id, :channel, :reason, :description, :status, :reply,
            :due_at, :refund_amount, :handled_by, :created_at, :closed_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        complaint_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO complaint_scans (complaint_id, scan_log_id, is_open)
        VALUES (:complaint_id, :scan_log_id, :is_open)
        ON CONFLICT DO NOTHING
        """,
        comp_scan_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO wallet_transactions (
            id, wallet_id, type, amount, scan_log_id, complaint_id, idempotency_key, created_at
        )
        VALUES (:id, :wallet_id, :type, :amount, :scan_log_id, :complaint_id, :idem, :created_at)
        ON CONFLICT (idempotency_key) DO NOTHING
        """,
        comp_wtx_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO ops_referrals (
            id, complaint_id, route_id, kind, note, status, created_by, created_at,
            answer, answered_by, answered_at
        )
        VALUES (
            :id, :complaint_id, :route_id, :kind, :note, :status, :created_by, :created_at,
            :answer, :answered_by, :answered_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        referral_rows,
    )
    counts["complaints"] = len(complaint_rows)
    counts["ops_referrals"] = len(referral_rows)

    # 2. Phản ánh dịch vụ (10 dòng: OPEN & ANSWERED)
    base_fb_num = conn.execute(text("SELECT COALESCE(MAX(number), 0) FROM service_feedback")).scalar_one()
    fb_specs = [
        ("ATTITUDE", "OPEN", "Tài xế phanh gấp khi khách đang bước lên xe.", None, 1),
        ("SKIPPED_STOP", "OPEN", "Xe không dừng đón ở trạm Nguyễn Thị Minh Khai dù đã vẫy tay.", None, 2),
        ("LOST_ITEM", "OPEN", "Để quên ô màu xanh ở hàng ghế cuối xe chiều qua.", None, 1),
        ("OTHER", "OPEN", "Điều hòa trên xe hoạt động yếu vào giờ trưa.", None, 3),
        ("ATTITUDE", "ANSWERED", "Tiếp viên hướng dẫn người lớn tuổi rất nhiệt tình.", "Cảm ơn phản hồi của bạn, đơn vị đã ghi nhận khen thưởng nhân viên.", 6),
        ("SKIPPED_STOP", "ANSWERED", "Chuyến sáng không đón ở trạm trường học.", "Đã nhắc nhở tổ lái tuân thủ đầy đủ các điểm dừng theo lộ trình.", 9),
        ("LOST_ITEM", "ANSWERED", "Để quên ví nhỏ màu đen trên tuyến 19.", "Đội điều hành đã tìm thấy ví và liên hệ trả lại cho khách tại quầy.", 12),
        ("OTHER", "ANSWERED", "Loa thông báo trạm kế tiếp bị rè.", "Đơn vị đã kiểm tra và thay loa mới cho xe.", 15),
        ("ATTITUDE", "ANSWERED", "Nhân viên soát vé nói chuyện hơi lớn tiếng khi đông khách.", "Đơn vị đã tiếp thu, nhắc nhở nhân viên điều chỉnh giao tiếp.", 18),
        ("LOST_ITEM", "ANSWERED", "Bỏ quên thẻ sinh viên trên tuyến 150.", "Đã tiếp nhận và lưu giữ thẻ tại quầy Bến xe Bến Thành.", 20),
    ]
    fb_rows: list[dict[str, Any]] = []
    for idx, (kind, st, desc, reply, days_ago) in enumerate(fb_specs):
        p = world.passengers[idx % 40]
        ckey = "samco" if idx % 2 == 0 else "htx195"
        comp = world.companies[ckey]
        rref = comp.route_refs[idx % len(comp.route_refs)]
        rid = world.routes_by_ref[rref]["id"]
        plate = comp.active_plates[idx % len(comp.active_plates)]
        occ_at = min(now - timedelta(hours=3), now - timedelta(days=days_ago, hours=2))
        cat = min(now - timedelta(hours=2), occ_at + timedelta(minutes=30))
        rat = min(now - timedelta(minutes=10), cat + timedelta(hours=5)) if st == "ANSWERED" else None
        fb_rows.append(
            {
                "id": det_id("feedback", idx + 1),
                "number": base_fb_num + idx + 1,
                "user_id": p.id,
                "company_id": comp.id,
                "route_id": rid,
                "kind": kind,
                "vehicle_plate": plate,
                "occurred_at": occ_at,
                "description": desc,
                "status": st,
                "reply": reply,
                "replied_by": comp.mgr1_id if st == "ANSWERED" else None,
                "replied_at": rat,
                "created_at": cat,
            }
        )
    _batch_insert(
        conn,
        """
        INSERT INTO service_feedback (
            id, number, user_id, company_id, route_id, kind, vehicle_plate,
            occurred_at, description, status, reply, replied_by, replied_at, created_at
        )
        VALUES (
            :id, :number, :user_id, :company_id, :route_id, :kind, :vehicle_plate,
            :occurred_at, :description, :status, :reply, :replied_by, :replied_at, :created_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        fb_rows,
    )
    counts["service_feedback"] = len(fb_rows)

    # 3. Đánh giá chuyến (120 dòng)
    rating_rows: list[dict[str, Any]] = []
    step_r = max(1, len(all_user_scans) // 120)
    for sc in all_user_scans[::step_r][:120]:
        stars = rng.choices([5, 4, 3, 2, 1], weights=[35, 35, 18, 8, 4], k=1)[0]
        crowd = rng.choices(["LOW", "MEDIUM", "HIGH"], weights=[30, 45, 25], k=1)[0]
        cat = min(now - timedelta(minutes=5), sc.scanned_at + timedelta(minutes=25))
        rating_rows.append(
            {
                "scan_log_id": sc.id,
                "crowd": crowd,
                "stars": stars,
                "created_at": cat,
            }
        )
    _batch_insert(
        conn,
        """
        INSERT INTO trip_ratings (scan_log_id, crowd, stars, created_at)
        VALUES (:scan_log_id, :crowd, :stars, :created_at)
        ON CONFLICT (scan_log_id) DO NOTHING
        """,
        rating_rows,
    )
    counts["trip_ratings"] = len(rating_rows)

    # 4. Lượt nghi vấn (review_flags: 10 dòng đa dạng loại và trạng thái)
    flag_specs = [
        ("CARD_TWO_BUSES", "CARD", "OPEN", None, "Phát hiện cùng thẻ quẹt trên hai xe cách nhau 6 phút."),
        ("QR_TWO_BUSES", "USER", "OPEN", None, "Cùng tài khoản có hai lượt quét ở hai tuyến cách nhau 4 phút."),
        ("MANUAL_HIGH", "SHIFT", "OPEN", None, "Tỷ lệ miễn vé thủ công vượt ngưỡng 30% trong ca."),
        ("CHAIN_GAP", "DEVICE", "CONFIRMED", "Đã kiểm tra bộ nhớ máy, thiếu chuỗi seq 18–19 sau sự cố mất điện.", "Xác nhận gián đoạn chuỗi sự kiện."),
        ("STOP_MISMATCH", "USER", "OPEN", None, "Khách xác nhận xuống khác trạm so với GPS xe 3 lần."),
        ("MOCK_LOCATION", "USER", "CONFIRMED", "Nhắc nhở hành khách tắt ứng dụng giả lập vị trí.", "Tín hiệu vị trí giả lập."),
        ("APP_REFUND_HIGH", "USER", "DISMISSED", "Khách di chuyển chặng ngắn thường xuyên trên tuyến 150.", "Không có dấu hiệu bất thường."),
        ("CHILD_OVER_LIMIT", "CHILD_PASS", "DISMISSED", "Học sinh đi học tăng cường cuối tuần, hợp lệ.", "Đã liên hệ phụ huynh xác nhận."),
        ("CCCD_TWO_BUSES", "USER", "OPEN", None, "Một mã CCCD quét trên hai xe khác tuyến gần nhau."),
        ("MANUAL_HIGH", "DEVICE", "DISMISSED", "Ca có nhiều khách chuyển xe do sự cố kỹ thuật.", "Hợp lệ do sự cố."),
    ]
    flag_rows: list[dict[str, Any]] = []
    for idx, (kind, ttype, st, concl, note) in enumerate(flag_specs):
        sc = all_user_scans[(idx * 17) % len(all_user_scans)]
        if ttype == "CARD":
            tid = sc.card_id or world.passengers[0].card_id
        elif ttype == "SHIFT":
            tid = sc.shift_id
        elif ttype == "DEVICE":
            tid = sc.device_id
        elif ttype == "CHILD_PASS":
            tid = world.passengers[48].child_pass_id
        else:
            tid = sc.user_id
        cat = min(now - timedelta(hours=1), sc.scanned_at + timedelta(hours=1))
        rat = min(now - timedelta(minutes=10), cat + timedelta(hours=6)) if st != "OPEN" else None
        seen_by = samco.mgr1_id if (sc.company_id == samco.id and idx in (0, 2, 3)) else (htx.mgr1_id if sc.company_id == htx.id and idx in (1, 4) else None)
        flag_rows.append(
            {
                "id": det_id("review_flag", idx + 1),
                "kind": kind,
                "target_type": ttype,
                "target_id": tid,
                "scan_log_id": sc.id,
                "evidence": json.dumps({"note": note, "route_ref": sc.route_ref, "plate": sc.vehicle_plate}, ensure_ascii=False),
                "status": st,
                "conclusion": concl,
                "reviewed_by": world.center_care_id if st != "OPEN" else None,
                "created_at": cat,
                "reviewed_at": rat,
                "company_seen_by": seen_by,
                "company_seen_at": (cat + timedelta(hours=2)) if seen_by else None,
            }
        )
    _batch_insert(
        conn,
        """
        INSERT INTO review_flags (
            id, kind, target_type, target_id, scan_log_id, evidence, status,
            conclusion, reviewed_by, created_at, reviewed_at, company_seen_by, company_seen_at
        )
        VALUES (
            :id, :kind, :target_type, :target_id, :scan_log_id, CAST(:evidence AS jsonb), :status,
            :conclusion, :reviewed_by, :created_at, :reviewed_at, :company_seen_by, :company_seen_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        flag_rows,
    )
    counts["review_flags"] = len(flag_rows)

    # 5. Sự cố SOS (gắn incident_trips, có cả bấm nhầm)
    inc_specs = [
        ("BREAKDOWN", "RESOLVED", False, "Xe chết máy tại ngã tư, đã điều xe trung chuyển đón khách."),
        ("MEDICAL", "RESOLVED", False, "Hành khách chóng mặt, đã gọi cấp cứu và hỗ trợ tại trạm."),
        ("UNSPECIFIED", "RESOLVED", True, "Nhân viên vô tình chạm nút SOS khi thao tác cất máy."),
        ("ACCIDENT", "ACKNOWLEDGED", False, "Va chạm nhẹ với xe máy, không ai bị thương, đang xử lý."),
        ("OTHER", "NEW", False, "Có hành khách gây mất trật tự trên xe."),
        ("BREAKDOWN", "RESOLVED", True, "Bấm nhầm kiểm tra tín hiệu sau khi bảo dưỡng máy."),
    ]
    inc_rows: list[dict[str, Any]] = []
    for idx, itrip in enumerate(traffic.incident_trips[: len(inc_specs)]):
        kind, st, false_alarm, note = inc_specs[idx]
        comp = world.companies[itrip["company_key"]]
        pressed = min(now - timedelta(hours=1), itrip["started_at"] + timedelta(minutes=18))
        acked = min(now - timedelta(minutes=15), pressed + timedelta(minutes=2)) if st in ("ACKNOWLEDGED", "RESOLVED") else None
        resolved = min(now - timedelta(minutes=5), pressed + timedelta(minutes=35)) if st == "RESOLVED" else None
        inc_rows.append(
            {
                "id": det_id("incident", idx + 1),
                "company_id": itrip["company_id"],
                "shift_id": itrip["shift_id"],
                "trip_id": itrip["id"],
                "user_id": itrip["user_id"],
                "device_id": itrip["device_id"],
                "route_id": itrip["route_id"],
                "vehicle_plate": itrip["vehicle_plate"],
                "kind": kind,
                "lat": 10.775 + idx * 0.008,
                "lng": 106.692 + idx * 0.006,
                "pressed_at": pressed,
                "received_at": pressed + timedelta(seconds=4),
                "status": st,
                "false_alarm": false_alarm,
                "acked_by": comp.mgr1_id if acked else None,
                "acked_at": acked,
                "resolved_by": comp.mgr1_id if resolved else None,
                "resolved_at": resolved,
                "resolution_note": note if resolved else None,
            }
        )
    # Thêm 1 SOS mới tinh hôm qua nếu ít incident_trips
    if len(inc_rows) < 6 and traffic.crew_shifts:
        sh = traffic.crew_shifts[-1]
        comp = world.companies[sh["company_key"]]
        pressed = min(now - timedelta(minutes=45), sh["opened_at"] + timedelta(minutes=30))
        inc_rows.append(
            {
                "id": det_id("incident", "extra_new"),
                "company_id": sh["company_id"],
                "shift_id": sh["id"],
                "trip_id": None,
                "user_id": sh["user_id"],
                "device_id": sh["device_id"],
                "route_id": sh["route_id"],
                "vehicle_plate": sh["vehicle_plate"],
                "kind": "OTHER",
                "lat": 10.772,
                "lng": 106.698,
                "pressed_at": pressed,
                "received_at": pressed + timedelta(seconds=3),
                "status": "NEW",
                "false_alarm": False,
                "acked_by": None,
                "acked_at": None,
                "resolved_by": None,
                "resolved_at": None,
                "resolution_note": None,
            }
        )
    _batch_insert(
        conn,
        """
        INSERT INTO incidents (
            id, company_id, shift_id, trip_id, user_id, device_id, route_id, vehicle_plate,
            kind, lat, lng, pressed_at, received_at, status, false_alarm,
            acked_by, acked_at, resolved_by, resolved_at, resolution_note
        )
        VALUES (
            :id, :company_id, :shift_id, :trip_id, :user_id, :device_id, :route_id, :vehicle_plate,
            :kind, :lat, :lng, :pressed_at, :received_at, :status, :false_alarm,
            :acked_by, :acked_at, :resolved_by, :resolved_at, :resolution_note
        )
        ON CONFLICT (id) DO NOTHING
        """,
        inc_rows,
    )
    counts["incidents"] = len(inc_rows)

    # 6. Yêu cầu hỗ trợ có trao đổi qua lại (+ ảnh đính kèm)
    t_specs = [
        ("samco", "DEVICE", "IN_PROGRESS", True, "Máy POS đọc thẻ NFC chậm hơn bình thường ở cửa trước.", None, [
            (False, "Tình trạng này xảy ra từ ca sáng hôm nay, đặc biệt khi trời mưa ẩm."),
            (True, "Đã nhận thông tin, bạn thử khởi động lại đầu đọc và kiểm tra bản cập nhật ứng dụng nhé."),
            (False, "Mình đã khởi động lại, tốc độ cải thiện một chút nhưng vẫn còn chậm."),
        ], True),
        ("samco", "NETWORK", "OPEN", False, "Khu vực gần cầu Sài Gòn thường mất sóng 4G, đồng bộ chậm.", None, [
            (False, "Đang phải chờ về bến mới đẩy được hết lượt offline."),
        ], False),
        ("htx195", "ACCOUNT", "WAITING_MANAGER", False, "Nhờ đổi số điện thoại đăng nhập cho nhân viên mới.", None, [
            (False, "Số cũ đã ngưng sử dụng tuần trước."),
            (True, "IT đã xác nhận yêu cầu, đang chờ Quản lý đơn vị phê duyệt."),
        ], False),
        ("htx195", "DEVICE", "RESOLVED", True, "Màn hình máy POS bị đơ sau khi đóng chuyến.", "Đã xóa bộ nhớ đệm ứng dụng và đồng bộ lại chứng chỉ thiết bị.", [
            (False, "Máy đứng ở màn hình kết chuyến khoảng 2 phút."),
            (True, "Đã kiểm tra từ xa và hướng dẫn đặt lại ứng dụng, máy hoạt động bình thường."),
        ], True),
        ("samco", "OTHER", "RESOLVED", False, "Không thấy ca chiều mai hiển thị trên ứng dụng nhân viên.", "Đã cập nhật lại phân ca và gửi thông báo cho nhân viên.", [
            (True, "Đã đồng bộ lịch phân ca, bạn tải lại màn hình Lịch ca nhé."),
        ], False),
        ("htx195", "NETWORK", "IN_PROGRESS", False, "Máy quầy bị ngắt kết nối khi in phiếu bàn giao.", None, [
            (False, "Cáp mạng tại quầy hơi lỏng."),
            (True, "Đã cử kỹ thuật xuống kiểm tra cổng mạng trong hôm nay."),
        ], False),
    ]
    ticket_rows: list[dict[str, Any]] = []
    msg_rows: list[dict[str, Any]] = []
    for idx, (ckey, kind, st, during_shift, desc, res, msgs, with_img) in enumerate(t_specs):
        comp = world.companies[ckey]
        tid = det_id("ticket", idx + 1)
        user_id = comp.attendants[idx % len(comp.attendants)]
        dev_id = list(comp.pos_by_plate.values())[idx % len(comp.pos_by_plate)] if kind in ("DEVICE", "NETWORK") else None
        cat = now - timedelta(days=idx + 1, hours=2)
        rat = (cat + timedelta(hours=10)) if st == "RESOLVED" else None
        if rat and rat > now:
            rat = now - timedelta(minutes=5)
        rf_id = flag_rows[3]["id"] if idx == 0 else None
        ticket_rows.append(
            {
                "id": tid, "user_id": user_id, "company_id": comp.id, "device_id": dev_id,
                "kind": kind, "description": desc, "during_shift": during_shift,
                "status": st, "handled_by": comp.it_id if st != "OPEN" else None,
                "resolution": res, "created_at": cat, "resolved_at": rat, "review_flag_id": rf_id,
            }
        )
        for m_idx, (from_it, body) in enumerate(msgs):
            m_at = min(now - timedelta(minutes=2), cat + timedelta(minutes=30 * (m_idx + 1)))
            msg_rows.append(
                {
                    "id": det_id("tmsg", tid, m_idx),
                    "ticket_id": tid,
                    "author_id": comp.it_id if from_it else user_id,
                    "from_it": from_it,
                    "body": body,
                    "created_at": m_at,
                }
            )
        if with_img:
            att_id = det_id("att", "ticket", tid)
            png = make_png_bytes(80, 56, (100, 108, 125))
            key = f"support_tickets/{att_id}.png"
            write_upload_file(uploads_dir, key, png)
            attachment_rows.append(
                {
                    "id": att_id, "entity_type": "SUPPORT_TICKET", "entity_id": tid,
                    "storage_key": key, "content_type": "image/png", "byte_size": len(png),
                    "uploaded_by": user_id, "created_at": cat + timedelta(minutes=2),
                }
            )

    _batch_insert(
        conn,
        """
        INSERT INTO support_tickets (
            id, user_id, company_id, device_id, kind, description, during_shift,
            status, handled_by, resolution, created_at, resolved_at, review_flag_id
        )
        VALUES (
            :id, :user_id, :company_id, :device_id, :kind, :description, :during_shift,
            :status, :handled_by, :resolution, :created_at, :resolved_at, :review_flag_id
        )
        ON CONFLICT (id) DO NOTHING
        """,
        ticket_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO support_ticket_messages (id, ticket_id, author_id, from_it, body, created_at)
        VALUES (:id, :ticket_id, :author_id, :from_it, :body, :created_at)
        ON CONFLICT (id) DO NOTHING
        """,
        msg_rows,
    )
    _batch_insert(
        conn,
        """
        INSERT INTO record_attachments (
            id, entity_type, entity_id, storage_key, content_type, byte_size, uploaded_by, created_at
        )
        VALUES (:id, :entity_type, :entity_id, :storage_key, :content_type, :byte_size, :uploaded_by, :created_at)
        ON CONFLICT (id) DO NOTHING
        """,
        attachment_rows,
    )
    counts["support_tickets"] = len(ticket_rows)
    counts["support_ticket_messages"] = len(msg_rows)
    counts["record_attachments"] = len(attachment_rows)

    # 7. Đơn xin nghỉ đủ 5 trạng thái
    abs_specs = [
        ("samco", 2, today + timedelta(days=5), today + timedelta(days=6), "ANNUAL", False, "PENDING", None, "Về quê có việc gia đình."),
        ("samco", 3, today + timedelta(days=2), today + timedelta(days=2), "SICK", True, "PENDING", None, "Đi khám sức khỏe định kỳ."),
        ("htx195", 2, today + timedelta(days=4), today + timedelta(days=5), "PERSONAL", False, "APPROVED", None, "Xin nghỉ phép năm."),
        ("samco", 4, today + timedelta(days=7), today + timedelta(days=7), "ANNUAL", False, "REJECTED", "Ngày này đang thiếu người trực ca sáng, vui lòng đổi sang tuần sau.", "Xin nghỉ cuối tuần."),
        ("htx195", 3, today + timedelta(days=8), today + timedelta(days=8), "PERSONAL", False, "CANCELLED", None, "Đã đổi kế hoạch, xin rút đơn."),
        ("htx195", 4, today - timedelta(days=5), today - timedelta(days=5), "SICK", False, "EXPIRED", None, "Quá hạn duyệt trước ngày nghỉ."),
    ]
    abs_rows: list[dict[str, Any]] = []
    for idx, (ckey, d_idx, fd, td, kind, urgent, st, rej, reason) in enumerate(abs_specs):
        comp = world.companies[ckey]
        uid = comp.drivers[d_idx]
        cat = min(now - timedelta(hours=2), now - timedelta(days=max(1, 6 - idx)))
        rat = (min(now - timedelta(minutes=10), cat + timedelta(hours=4))) if st in ("APPROVED", "REJECTED") else None
        abs_rows.append(
            {
                "id": det_id("absence", idx + 1),
                "user_id": uid, "company_id": comp.id,
                "from_date": fd, "to_date": td, "kind": kind,
                "reason": reason, "urgent": urgent, "status": st,
                "reviewed_by": comp.mgr1_id if st in ("APPROVED", "REJECTED") else None,
                "reject_reason": rej, "created_at": cat, "reviewed_at": rat,
            }
        )
    _batch_insert(
        conn,
        """
        INSERT INTO staff_absences (
            id, user_id, company_id, from_date, to_date, kind, reason, urgent,
            status, reviewed_by, reject_reason, created_at, reviewed_at
        )
        VALUES (
            :id, :user_id, :company_id, :from_date, :to_date, :kind, :reason, :urgent,
            :status, :reviewed_by, :reject_reason, :created_at, :reviewed_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        abs_rows,
    )
    counts["staff_absences"] = len(abs_rows)

    # 8. Yêu cầu thay đổi chờ Admin duyệt và đã duyệt/từ chối/nháp/hủy
    cr_rows: list[dict[str, Any]] = [
        {
            "id": det_id("cr", "pending_policy_transfer"),
            "kind": "POLICY", "complaint_id": None, "company_id": None,
            "target_key": "policy:TRANSFER_MINUTES",
            "before": json.dumps({"value": "45"}),
            "after": json.dumps({"value": "60"}),
            "reason": "Đề xuất kéo dài thời gian chuyển tuyến miễn phí lên 60 phút do kẹt xe giờ cao điểm.",
            "decision_no": "DX-2026-112", "effective_from": today + timedelta(days=7),
            "created_by": world.center_ops_id, "reviewed_by": None,
            "status": "PENDING", "reject_reason": None,
            "created_at": now - timedelta(days=1, hours=4), "reviewed_at": None,
        },
        {
            "id": det_id("cr", "pending_pass_week"),
            "kind": "FARE", "complaint_id": None, "company_id": None,
            "target_key": "pass_price:WEEK:ALL",
            "before": json.dumps({"price": 90000}),
            "after": json.dumps({"price": 85000}),
            "reason": "Khuyến khích hành khách chuyển sang dùng vé tuần.",
            "decision_no": "QD-2026-205", "effective_from": today + timedelta(days=10),
            "created_by": world.center_care_id, "reviewed_by": None,
            "status": "PENDING", "reject_reason": None,
            "created_at": now - timedelta(hours=18), "reviewed_at": None,
        },
        {
            "id": det_id("cr", "approved_policy_remind"),
            "kind": "POLICY", "complaint_id": None, "company_id": None,
            "target_key": "policy:STUDENT_EXPIRE_REMIND_DAYS",
            "before": json.dumps({"value": "14"}),
            "after": json.dumps({"value": "14"}),
            "reason": "Rà soát và chốt mốc nhắc gia hạn ưu đãi HSSV trước 14 ngày.",
            "decision_no": "QD-2026-101", "effective_from": today - timedelta(days=10),
            "created_by": world.center_ops_id, "reviewed_by": world.admin1_id,
            "status": "APPROVED", "reject_reason": None,
            "created_at": now - timedelta(days=15), "reviewed_at": now - timedelta(days=14),
        },
        {
            "id": det_id("cr", "rejected_policy_cap"),
            "kind": "POLICY", "complaint_id": None, "company_id": None,
            "target_key": "policy:CAP_DAY_RIDES",
            "before": json.dumps({"value": "3"}),
            "after": json.dumps({"value": "5"}),
            "reason": "Đề nghị tăng ngưỡng trần ngày lên 5 lượt.",
            "decision_no": None, "effective_from": None,
            "created_by": world.center_care_id, "reviewed_by": world.admin2_id,
            "status": "REJECTED", "reject_reason": "Giữ nguyên trần 3 lượt/ngày theo chính sách hiện hành.",
            "created_at": now - timedelta(days=11), "reviewed_at": now - timedelta(days=10),
        },
        {
            "id": det_id("cr", "draft_route_note"),
            "kind": "ROUTE", "complaint_id": None, "company_id": samco.id,
            "target_key": f"route:{world.routes_by_ref['08']['id']}",
            "before": json.dumps({"name": world.routes_by_ref["08"]["name"]}),
            "after": json.dumps({"name": world.routes_by_ref["08"]["name"], "fare_mode": "FLAT"}),
            "reason": "Bản nháp cập nhật thông tin tuyến 08.",
            "decision_no": None, "effective_from": None,
            "created_by": world.center_ops_id, "reviewed_by": None,
            "status": "DRAFT", "reject_reason": None,
            "created_at": now - timedelta(hours=5), "reviewed_at": None,
        },
    ]
    _batch_insert(
        conn,
        """
        INSERT INTO change_requests (
            id, kind, complaint_id, company_id, target_key, before, after,
            reason, decision_no, effective_from, created_by, reviewed_by,
            status, reject_reason, created_at, reviewed_at
        )
        VALUES (
            :id, :kind, :complaint_id, :company_id, :target_key,
            CAST(:before AS jsonb), CAST(:after AS jsonb),
            :reason, :decision_no, :effective_from, :created_by, :reviewed_by,
            :status, :reject_reason, :created_at, :reviewed_at
        )
        ON CONFLICT (id) DO NOTHING
        """,
        cr_rows,
    )
    counts["change_requests"] = len(cr_rows)

    # 9. Thông báo cho quản trị, quản lý, IT, nhân viên, khách hàng
    notif_specs = [
        (world.admin1_id, "CHANGE_PENDING", "Có yêu cầu thay đổi chờ duyệt", "Chính sách thời gian chuyển tuyến đang chờ bạn xem xét.", False, 18),
        (world.admin2_id, "CHANGE_PENDING", "Có yêu cầu giá vé kỳ chờ duyệt", "Đề xuất điều chỉnh giá vé tuần đang chờ duyệt.", False, 12),
        (world.center_care_id, "COMPLAINT_NEW", "Khiếu nại mới cần xử lý", "Có 4 khiếu nại đang mở trong hàng đợi.", False, 5),
        (world.center_ops_id, "REFERRAL_NEW", "Yêu cầu xác minh mới", "Vé và khách hàng chuyển 2 hồ sơ cần Khai thác xác minh.", False, 4),
        (samco.mgr1_id, "BADGE_EXPIRING", "Xe sắp hết hạn phù hiệu", "Xe 51B-201.15 sắp hết hạn phù hiệu trong 12 ngày tới.", False, 20),
        (htx.mgr1_id, "BADGE_EXPIRING", "Xe sắp hết hạn phù hiệu", "Xe 51B-302.25 sắp hết hạn phù hiệu trong 18 ngày tới.", False, 20),
        (samco.it_id, "TICKET_NEW", "Yêu cầu hỗ trợ thiết bị mới", "Tiếp viên báo máy POS đọc NFC chậm ở cửa trước.", True, 26),
        (htx.it_id, "DEVICE_PENDING", "Máy POS mới chờ kích hoạt", "Có 1 máy POS đang chờ duyệt tại đơn vị.", False, 6),
        (samco.base_crew_id, "SHIFT_PUBLISHED", "Lịch phân ca 3 ngày tới", "Đã công bố ca trực cho 3 ngày sắp tới trên tuyến 08.", False, 3),
        (htx.base_crew_id, "SHIFT_PUBLISHED", "Lịch phân ca 3 ngày tới", "Đã công bố ca trực cho 3 ngày sắp tới trên tuyến 19.", False, 3),
        (world.passengers[38].id, "STUDENT_EXPIRE", "Ưu đãi HSSV sắp hết hạn", "Hồ sơ HSSV của bạn sẽ hết hạn trong 9 ngày tới.", False, 10),
        (world.passengers[0].id, "PASS_ACTIVE", "Vé tháng đã kích hoạt", "Vé tháng toàn tuyến đang có hiệu lực sử dụng.", True, 48),
    ]
    notif_rows = [
        {
            "id": det_id("notif", idx + 1),
            "user_id": uid, "kind": kind, "title": title, "body": body,
            "data": json.dumps({"source": "demo30"}),
            "created_at": now - timedelta(hours=h_ago),
            "read_at": (now - timedelta(hours=max(0, h_ago - 1))) if is_read else None,
        }
        for idx, (uid, kind, title, body, is_read, h_ago) in enumerate(notif_specs)
    ]
    _batch_insert(
        conn,
        """
        INSERT INTO notifications (id, user_id, kind, title, body, data, created_at, read_at)
        VALUES (:id, :user_id, :kind, :title, :body, CAST(:data AS jsonb), :created_at, :read_at)
        ON CONFLICT (id) DO NOTHING
        """,
        notif_rows,
    )
    counts["notifications"] = len(notif_rows)

    # 10. Nhật ký hệ thống (audit_logs)
    audit_specs = [
        (world.admin1_id, "APPROVE_CHANGE", "change_requests", cr_rows[2]["id"], "Duyệt chính sách nhắc gia hạn HSSV."),
        (world.admin2_id, "REJECT_CHANGE", "change_requests", cr_rows[3]["id"], "Giữ nguyên trần lượt ngày."),
        (samco.mgr1_id, "SUSPEND_DEVICE", "devices", det_id("device", "pos_suspended", "samco"), "Tạm khóa máy trên xe bảo dưỡng."),
        (htx.mgr1_id, "REVOKE_DEVICE", "devices", det_id("device", "pos_revoked", "htx195"), "Thu hồi máy hỏng màn hình."),
        (samco.mgr2_id, "RESOLVE_SHIFT", "shifts", traffic.crew_shifts[0]["id"], "Xử lý chênh lệch tiền mặt sau kiểm đếm."),
        (world.center_care_id, "APPROVE_STUDENT", "card_applications", det_id("card_app", 28, "APPROVED", 20), "Duyệt hồ sơ HSSV hợp lệ."),
    ]
    audit_rows = [
        {
            "id": det_id("audit", idx + 1),
            "actor_id": actor, "action": action, "entity": entity, "entity_id": eid,
            "reason": reason, "at": now - timedelta(days=idx + 1, hours=3),
        }
        for idx, (actor, action, entity, eid, reason) in enumerate(audit_specs)
    ]
    _batch_insert(
        conn,
        """
        INSERT INTO audit_logs (id, actor_id, action, entity, entity_id, reason, at)
        VALUES (:id, :actor_id, :action, :entity, :entity_id, :reason, :at)
        ON CONFLICT (id) DO NOTHING
        """,
        audit_rows,
    )
    counts["audit_logs"] = len(audit_rows)

    # 11. Lịch sử đăng nhập thất bại (login_attempts) & phiên đăng nhập mẫu
    la_specs = [
        (samco.base_crew_id, "pos", "WRONG_PASSWORD", "192.168.1.41", "POS-51B-123.45", 2),
        (samco.base_crew_id, "pos", "NO_SHIFT_TODAY", "192.168.1.41", "POS-51B-123.45", 48),
        (htx.base_crew_id, "pos", "WRONG_PASSWORD", "192.168.1.52", "POS-51B-678.90", 6),
        (samco.base_cashier_id, "counter", "WRONG_PASSWORD", "10.0.1.12", "QUAY-SGB-01", 10),
        (htx.base_cashier_id, "counter", "WRONG_OTP", "10.0.2.15", "QUAY-FUTA-01", 18),
        (world.admin1_id, "admin", "WRONG_PASSWORD", "10.0.0.5", "Chrome/Linux", 24),
        (samco.drivers[0], "staff", "WRONG_PASSWORD", "192.168.1.88", "Android App", 15),
        (samco.attendants[2], "pos", "DEVICE_SUSPENDED", "192.168.1.60", "POS-SGB-TAM-KHOA", 36),
        (htx.attendants[1], "pos", "IT_REQUIRED", "192.168.1.65", "POS-FUTA-CHO-DUYET", 8),
        (world.center_ops_id, "admin", "WRONG_OTP", "10.0.0.18", "Firefox/Linux", 72),
    ]
    la_rows = [
        {
            "id": det_id("login_att", idx + 1),
            "user_id": uid, "client": client, "reason": reason,
            "ip_address": ip, "device_label": label,
            "created_at": now - timedelta(hours=h_ago),
        }
        for idx, (uid, client, reason, ip, label, h_ago) in enumerate(la_specs)
    ]
    _batch_insert(
        conn,
        """
        INSERT INTO login_attempts (id, user_id, client, reason, ip_address, device_label, created_at)
        VALUES (:id, :user_id, :client, :reason, CAST(:ip_address AS inet), :device_label, :created_at)
        ON CONFLICT (id) DO NOTHING
        """,
        la_rows,
    )
    counts["login_attempts"] = len(la_rows)

    sess_rows = [
        {
            "id": det_id("session", "admin1"), "user_id": world.admin1_id, "device_id": None,
            "client": "admin", "device_label": "Chrome/Linux", "ip_address": "10.0.0.5",
            "created_at": now - timedelta(hours=2), "last_seen_at": now - timedelta(minutes=12),
            "expires_at": now + timedelta(hours=6),
        },
        {
            "id": det_id("session", "samco_crew"), "user_id": samco.base_crew_id,
            "device_id": samco.pos_by_plate.get("51B-123.45"), "client": "pos",
            "device_label": "POS-51B-123.45", "ip_address": "192.168.1.41",
            "created_at": now - timedelta(hours=3), "last_seen_at": now - timedelta(minutes=8),
            "expires_at": now + timedelta(hours=9),
        },
    ]
    _batch_insert(
        conn,
        """
        INSERT INTO sessions (id, user_id, device_id, client, device_label, ip_address, created_at, last_seen_at, expires_at)
        VALUES (:id, :user_id, :device_id, :client, :device_label, CAST(:ip_address AS inet), :created_at, :last_seen_at, :expires_at)
        ON CONFLICT (id) DO NOTHING
        """,
        sess_rows,
    )

    return counts
