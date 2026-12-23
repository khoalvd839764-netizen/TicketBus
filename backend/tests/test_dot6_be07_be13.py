"""Kiểm thử Đợt 6 (BE07 & BE13): công thức trần giá, ưu đãi, thấp điểm, vé kỳ, so 3 vị trí GPS."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.modules.fare_wallet.domain.exit_geo import (
    ExitGeoConfig,
    GpsSample,
    StopPoint,
    evaluate_three_way_exit,
)
from app.modules.fare_wallet.domain.fare_engine import (
    FareContext,
    FarePolicyConfig,
    calculate_fare,
)


def test_fare_cap_day_example_from_docs():
    """Bảng ví dụ mục 'Trần giá' trong docs/04-functions/fare-calculation.md (trần ngày 3 lượt)."""
    policy = FarePolicyConfig(cap_day_enabled=True, cap_day_rides=3, cap_week_enabled=False)

    # Lượt 1-3: tuyến 6.000đ -> thu 6.000đ mỗi lượt
    spent = 0
    max_elig = 0
    for ride in (1, 2, 3):
        max_elig = max(max_elig, 6000)
        res = calculate_fare(
            FareContext(method="QR", base_fare=6000, day_spent=spent, day_max_eligible_fare=max_elig, policy=policy)
        )
        assert res.fare_charged == 6000, f"Lượt {ride}"
        spent += res.fare_charged

    # Lượt 4: tuyến 6.000đ -> trần 18.000đ, đã thu 18.000đ -> thu 0đ
    max_elig = max(max_elig, 6000)
    res4 = calculate_fare(
        FareContext(method="QR", base_fare=6000, day_spent=spent, day_max_eligible_fare=max_elig, policy=policy)
    )
    assert res4.fare_charged == 0
    assert res4.rule_applied == "CAP_DAY"
    spent += res4.fare_charged

    # Lượt 5: tuyến 15.000đ -> trần mới 45.000đ, đã thu 18.000đ -> thu 15.000đ
    max_elig = max(max_elig, 15000)
    res5 = calculate_fare(
        FareContext(method="QR", base_fare=15000, day_spent=spent, day_max_eligible_fare=max_elig, policy=policy)
    )
    assert res5.fare_charged == 15000
    spent += res5.fare_charged

    # Lượt 6: tuyến 15.000đ -> trần 45.000đ, đã thu 33.000đ -> thu 12.000đ
    max_elig = max(max_elig, 15000)
    res6 = calculate_fare(
        FareContext(method="QR", base_fare=15000, day_spent=spent, day_max_eligible_fare=max_elig, policy=policy)
    )
    assert res6.fare_charged == 12000
    assert res6.rule_applied == "CAP_DAY"


def test_off_peak_and_student_concession_stack_and_round_down():
    # 7.000đ -> giảm thấp điểm 20% = 5.600đ -> làm tròn xuống 5.000đ -> HSSV 50% = 2.500đ -> làm tròn xuống 2.000đ
    res = calculate_fare(
        FareContext(
            method="QR",
            base_fare=7000,
            off_peak_percent=20,
            concession="STUDENT",
            policy=FarePolicyConfig(student_percent=50),
        )
    )
    assert res.fare_charged == 2000
    assert res.rule_applied == "STUDENT"


def test_pass_and_transfer_and_elderly_stop_pipeline():
    assert calculate_fare(FareContext(method="QR", base_fare=15000, has_valid_pass=True)).fare_charged == 0
    assert calculate_fare(FareContext(method="QR", base_fare=15000, is_transfer_free=True)).fare_charged == 0
    assert calculate_fare(FareContext(method="QR", base_fare=15000, concession="ELDERLY")).fare_charged == 0


def test_three_way_exit_geo_cases():
    t0 = datetime(2026, 12, 23, 8, 0, 0, tzinfo=timezone.utc)
    stop_a = StopPoint(seq=5, name="Hàng Xanh", lat=10.8010, lng=106.7110)
    stop_last = StopPoint(seq=10, name="Bến xe Miền Đông", lat=10.8150, lng=106.7150)
    cfg = ExitGeoConfig(radius_m=100, max_accuracy_m=50, leave_distance_m=100, bus_visit_window_min=15, bus_stale_seconds=60)

    s1 = GpsSample(lat=10.8010, lng=106.7110, accuracy_m=10, measured_at=t0)
    s2 = GpsSample(lat=10.8011, lng=106.7110, accuracy_m=10, measured_at=t0 + timedelta(seconds=30))

    # 1. Mock location -> từ chối
    r_mock = evaluate_three_way_exit(
        sample1=s1, sample2=s2, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[], is_mocked=True, config=cfg,
    )
    assert r_mock.status == "REJECTED" and r_mock.reason_code == "MOCK_LOCATION_DETECTED"

    # 2. Sai số GPS quá lớn -> từ chối
    s_bad_acc = GpsSample(lat=10.8010, lng=106.7110, accuracy_m=80, measured_at=t0)
    r_acc = evaluate_three_way_exit(
        sample1=s_bad_acc, sample2=s2, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[], config=cfg,
    )
    assert r_acc.status == "REJECTED" and r_acc.reason_code == "GPS_ACCURACY_LOW"

    # 3. Rời trạm trước lần đo 2 -> từ chối
    s2_far = GpsSample(lat=10.8050, lng=106.7110, accuracy_m=10, measured_at=t0 + timedelta(seconds=30))
    r_left = evaluate_three_way_exit(
        sample1=s1, sample2=s2_far, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[], config=cfg,
    )
    assert r_left.status == "REJECTED" and r_left.reason_code == "LEFT_STOP_EARLY"

    # 4. Không có vị trí xe (mất mạng POS) -> PHONE_ONLY
    r_phone_only = evaluate_three_way_exit(
        sample1=s1, sample2=s2, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[], config=cfg,
    )
    assert r_phone_only.status == "REFUNDED" and r_phone_only.gps_check == "PHONE_ONLY"

    # 5. Xe còn gần -> WAITING_BUS
    bus_visit = GpsSample(lat=10.8010, lng=106.7110, accuracy_m=10, measured_at=t0 + timedelta(seconds=5))
    bus_near = GpsSample(lat=10.8011, lng=106.7111, accuracy_m=10, measured_at=t0 + timedelta(seconds=25))
    r_wait = evaluate_three_way_exit(
        sample1=s1, sample2=s2, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[bus_visit, bus_near], config=cfg,
    )
    assert r_wait.status == "WAITING_BUS" and r_wait.reason_code == "VEHICLE_NEAR"

    # 6. Xe đã ghé trạm và chạy cách >= 100m -> THREE_WAY
    bus_gone = GpsSample(lat=10.8035, lng=106.7110, accuracy_m=10, measured_at=t0 + timedelta(seconds=28))
    r_ok = evaluate_three_way_exit(
        sample1=s1, sample2=s2, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[bus_visit, bus_gone], config=cfg,
    )
    assert r_ok.status == "REFUNDED" and r_ok.gps_check == "THREE_WAY"
    assert r_ok.bus_distance_m is not None and r_ok.bus_distance_m >= 100

    # 7. Xe không ghé trạm này -> EXIT_NOT_ON_ROUTE
    bus_elsewhere = GpsSample(lat=10.8200, lng=106.7300, accuracy_m=10, measured_at=t0 + timedelta(seconds=25))
    r_not_on = evaluate_three_way_exit(
        sample1=s1, sample2=s2, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[bus_elsewhere], config=cfg,
    )
    assert r_not_on.status == "REJECTED" and r_not_on.flag_kind == "EXIT_NOT_ON_ROUTE"

    # 8. Chuyến sự cố -> PHONE_ONLY, không nghi vấn
    r_inc = evaluate_three_way_exit(
        sample1=s1, sample2=s2, stops_after_board=[stop_a, stop_last],
        last_seq_on_direction=10, bus_positions=[bus_elsewhere], incident_trip=True, config=cfg,
    )
    assert r_inc.status == "REFUNDED" and r_inc.gps_check == "PHONE_ONLY" and r_inc.flag_kind is None
