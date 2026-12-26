# Handoff: Sửa kết quả review đợt 8, 9, 10 — Phần 1 (Backend)

- **Nhánh**: `be00-nghiem-thu`
- **Phạm vi**: Bước 0 + Backend A1–A11 + B12–B20 + C (tài liệu & kiểm thử tự động). **Chưa làm Phần 2** (giao diện `mobile/counter`, `exit-reader.tsx`, `mobile/staff` vẫn là màn mẫu, chờ chỉ đạo làm tiếp).
- **Trạng thái hiện tại**: `FE11`, `FE12`, `BE11`, `TS05` đã đưa về `đang làm` ở `handoff-docs/README.md`, `context/PACKAGES.md`, `context/handoffs/2026-12-22-timeline-cong-viec.md`.

## Commit theo nhóm
- `280cb3f`: Bước 0 — sửa trạng thái `FE11`, `FE12`, `BE11`, `TS05` về `đang làm`, ghi rõ màn mẫu dùng dữ liệu gõ sẵn.
- `ffcaa74`: Nhóm 1 (A1, A6–A11, B12, B19) — bỏ tiền cọc khỏi số dư ví chung, OTP lưu số lần sai/rate limit/purpose, `reissue` bắt buộc OTP + thẻ `LOCKED` + 1 lần, CCCD HMAC `cccd_hash_key` + `ELDERLY_MIN_AGE`, `issue_card` dùng chung đường nạp tiền/`MIN_TOPUP`/trừ nợ/lấy cọc từ cấu hình, sửa 500 HSSV và khiếu nại hộ, chặn thu ngân tự tạo ca khi chưa phân ca.
- `38e9a25`: Nhóm 2 (A2–A5, A8) — migration `0017_exit_reader_challenge`, xác thực ECDSA P-256 trên nonce cho máy quầy & đầu đọc, bỏ `user_id` client ở `exit-reader/tap` & kiểm chuỗi băm `hmac_key_enc` ở `/sync`, kiểm `READER` + `STOP_COUNT` lúc lên xe, ghép lượt xuống đang chờ trong cùng transaction ở POS online/sync và chặn hoàn lần 2 sau 10 phút, gắn xe đầu đọc phải thuộc đơn vị và `ACTIVE`.
- `52a346b`: Nhóm 3 (B13–B18, B20) — dùng chung hàm `count_trips_for_assignment` (`[start_at, end_at)`, tài xế không giữ POS vẫn tính), đơn nghỉ hết hạn `EXPIRED` khi duyệt + job định kỳ + thông báo người thay/quản lý, bỏ tự sinh biển số `XE-01`, xếp chuyến không chồng giờ xen kẽ chiều và báo chuyến chưa xếp, job định kỳ BE10 nhắc 90/30 ngày & chuyển `routes.company_id`, `terminate` tính ca `DISCREPANCY` có `resolved_by` là đã đối soát và chặn khi còn lượt `PENDING`, sửa 2 test cũ `test_be00_identity` và `test_dot8_change_notices`.
- Commit cuối (Nhóm 4): chuyển `payroll.py` sang `application/` (đạt `test_architecture`), bổ sung đăng ký xe vào 3 helper test cũ (`test_be03_fixes`, `test_be04_offline_sync`, `test_ts01_be02_be03`) cho khớp B15, cập nhật `docs/06-api/moc-2-3.md`, `packages/api-client/src/types/dot9.ts`, và handoff này.

## Test cũ đã sửa và lý do (không nới server)
- `backend/tests/test_be00_identity.py`, `backend/tests/test_dot8_change_notices.py` (B20): đăng nhập máy quầy qua challenge + chữ ký ECDSA P-256 (`counter_signed_login`).
- `backend/tests/test_dot8_be09.py`, `backend/tests/test_dot8_be10.py`, `backend/tests/test_be03_fixes.py`, `backend/tests/test_be04_offline_sync.py`, `backend/tests/test_ts01_be02_be03.py` (B15): chèn xe `ACTIVE` vào bảng `vehicles` trong dữ liệu test trước khi phân ca vì server nay bắt buộc xe phải tồn tại trong danh sách.

## Kết quả test
- DB: `COMPOSE_PROJECT_NAME=ticketbus_rev_all bash scripts/tb.sh test` → **8 passed, 0 failed**.
- Backend: `COMPOSE_PROJECT_NAME=ticketbus_rev_all bash scripts/tb.sh test` → **352 passed, 0 failed, 1 warning**.
- Frontend: `npm test --workspaces --if-present && npm run typecheck && npm run lint && npm run web:build` → **exit 0** (api-client 58 pass, web-admin 29 pass, staff 3 pass, các workspace còn lại pass, typecheck 9 workspace pass, lint pass, build pass).
- Migration `0017_exit_reader_challenge`: đã kiểm upgrade → downgrade → upgrade trên `db_test`.

## Bảng endpoint đợt 8–10 → test kiểm tra

| Endpoint | Test |
| --- | --- |
| `POST /api/v1/counter/devices/challenge` | `test_dot9_be11_counter.py`, `test_review_part1_counter.py`, `test_be00_identity.py`, `test_dot8_change_notices.py` |
| `POST /api/v1/counter/auth/login` | `test_counter_three_conditions_and_self_action_forbidden`, `test_be00_identity.py`, `test_dot8_change_notices.py` |
| `GET /api/v1/counter/shifts/current` | `test_counter_three_conditions_and_self_action_forbidden`, `test_exit_reader_unique_per_vehicle_and_token_isolation` |
| `POST /api/v1/counter/shifts/open` | `test_b19_cashier_without_assignment_cannot_open_shift`, `test_counter_three_conditions_and_self_action_forbidden` |
| `POST /api/v1/counter/shifts/{id}/close` | `test_counter_blind_handover_and_force_close_discrepancy` |
| `GET /api/v1/counter/shifts/pending-handover` | `test_counter_blind_handover_and_force_close_discrepancy` |
| `POST /api/v1/counter/shifts/{id}/receive-cash` | `test_counter_blind_handover_and_force_close_discrepancy` |
| `POST /api/v1/counter/customers/otp/request` | `test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint` |
| `POST /api/v1/counter/customers/otp/verify` | `test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint` |
| `POST /api/v1/counter/customers/lookup` | `test_counter_issue_topup_debt_lookup_replace_and_return_card` |
| `POST /api/v1/counter/wallet/topup-suggestions` | `test_counter_issue_topup_debt_lookup_replace_and_return_card` |
| `POST /api/v1/counter/wallet/cash-topup` | `test_a1_a10_deposit_not_spendable_balance_and_shared_topup_debt_repay`, `test_counter_issue_topup_debt_lookup_replace_and_return_card` |
| `POST /api/v1/counter/cards/issue` | `test_a1_a10_deposit_not_spendable_balance_and_shared_topup_debt_repay`, `test_counter_issue_topup_debt_lookup_replace_and_return_card` |
| `POST /api/v1/counter/cards/{id}/report-lost` | `test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint` |
| `POST /api/v1/counter/cards/{id}/reissue` | `test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint` |
| `POST /api/v1/counter/cards/{id}/replace` | `test_counter_issue_topup_debt_lookup_replace_and_return_card` |
| `POST /api/v1/counter/cards/{id}/return` | `test_counter_issue_topup_debt_lookup_replace_and_return_card` |
| `POST /api/v1/counter/concession-applications` | `test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint` |
| `POST /api/v1/counter/elderly/verify-cccd` | `test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint` |
| `POST /api/v1/counter/complaints` | `test_a6_a7_a9_b12_reissue_otp_persist_cccd_hmac_concession_and_complaint` |
| `PUT /api/v1/admin/devices/{device_id}/assign-vehicle` | `test_exit_reader_unique_per_vehicle_and_token_isolation` |
| `POST /api/v1/pos/exit-reader/challenge` | `test_exit_reader_unique_per_vehicle_and_token_isolation` |
| `POST /api/v1/pos/exit-reader/auth` | `test_exit_reader_unique_per_vehicle_and_token_isolation` |
| `GET /api/v1/pos/exit-reader/schedule` | `test_exit_reader_unique_per_vehicle_and_token_isolation` |
| `POST /api/v1/pos/exit-reader/tap` | `test_exit_reader_never_red_idempotent_and_offline_pending`, `test_a3_a4_a5_hmac_sync_reader_disabled_and_double_tap_after_10m` |
| `POST /api/v1/pos/exit-reader/sync` | `test_a3_a4_a5_hmac_sync_reader_disabled_and_double_tap_after_10m` |
| `POST /api/v1/pos/exit-reader/positions` | `test_ts05_cross_app_milestone3_end_to_end` |
| BE09 (timetables, generate-shifts, assign, absences, payroll) | `test_dot8_be09.py`, `test_review_part1_ops.py` (`test_b13_*`, `test_b14_*`, `test_b15_b16_*`), `test_ts04_moc2.py` |
| BE10 (companies, contracts, vehicles, jobs, terminate) | `test_dot8_be10.py`, `test_review_part1_ops.py` (`test_b17_b18_*`), `test_ts04_moc2.py` |
| BE12 (`/api/v1/staff/*`) | `test_dot10_be12.py`, `test_ts05_moc3.py`, `test_review_part1_ops.py` (`test_b13_*`, `test_b14_*`) |

## Việc còn lại (chờ yêu cầu làm tiếp)
- **PHẦN 2 (giao diện)**: làm lại `mobile/counter` (23 khung), đầu đọc trong `mobile/pos` (11 khung), `mobile/staff` (42 khung) dùng API thật + `packages/ui-mobile`, và bù ảnh so sánh 37 khung FE10.
- Ghi chú: `test_dot9_be11_exit_reader.py` đã kiểm tra A3/A4/A5 qua API; việc kiểm đồng thời trên API thật của `reconcile_pending_exit_taps` khi POS sync online/offline cùng lúc có thể bổ sung thêm trong vòng review Phần 2 nếu cần.

## Vòng 2 (lỗi 1–13 của review)
Đã sửa; ca kiểm ở `backend/tests/test_review_part2.py`; migration `0018`. Kết quả: DB 8/8, backend 372/372, test/typecheck/lint/build frontend đạt, `0018` nâng → hạ → nâng và gỡ ghép trùng đã thử.

Test cũ đã sửa:
- `test_be03_fixes.py::test_pos_no_leak`: so giá trị từng trường thay vì tìm chuỗi con (trùng micro giây của giờ).
- `test_dot9_be11_exit_reader.py`: lượt lên dựng tay thêm `exit_methods` (rỗng nay là không bật); HMAC theo công thức mới; HMAC sai nay là `200` kèm sự kiện `REJECTED` thay vì `409` cả gói.

Tự chọn, cần người dùng xác nhận:
- Chấm dứt đơn vị: "còn trong thời hạn ghép" hiểu là quẹt trong `OFFLINE_EXIT_MAX_HOURS` (24h). Việc ghép bù vẫn chưa có hạn này.
- Đầu đọc ghép lượt lên trong `EXIT_MATCH_HOURS` (3h, theo `fare-calculation.md`) thay cho 4h viết cứng.

Còn thiếu:
- Đầu đọc chưa có bước "sau 24 giờ vẫn thiếu số thứ tự thì đứt chuỗi" (`offline-sync.md`); sự kiện bị từ chối ở `/sync` không lưu lại (gửi lại thì tính lại).
- Chưa có ca kiểm chạy song song giữa `tap` và lượt lên POS (dựa vào khóa ví ở cả hai phía).
- Phần 2 (giao diện) phải ký theo công thức ở `types/dot9.ts`, lưu `hmac_key` + `event_chain` từ `/exit-reader/auth`.

### Kiểm lại vòng 2
- `test_review_part2_race.py`: lượt xuống ở đầu đọc và lượt lên POS qua API thật, ngược thứ tự và cùng lúc, đều hoàn đúng một lần.
- `test_be04_fixes.py::next_shift` đỏ khi chạy sau 23 giờ vì ca kế tiếp rơi sang ngày mai; nay lấy ca trước đó khi gần nửa đêm.
