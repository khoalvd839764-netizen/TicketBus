## Triển khai BigUpdate QA 300 TC (Đợt 1–3 trọn bộ + phần lớn Đợt 4–6)
- Ngày: 2026-12-26 · Gói: P02–P11, P13 · Công cụ: Antigravity · Trạng thái: đang làm (đã xong toàn bộ P1 rõ đặc tả, chờ chốt 5 điểm đặc tả và hoàn thiện nốt nhóm P2/P3 còn lại)

### Kết quả chính
- **Chốt 5 điểm nghi lệch đặc tả & nâng cấp định danh CCCD + Force Update** (đồng bộ [00-dac-ta-tong-quan.md](../../docs/00-dac-ta-tong-quan.md)):
  - **Force Update 4 app Android (`v0.2.0`)**: thêm `GET /api/v1/app-version` ([main.py](../../backend/app/main.py)) và component dùng chung [ForceUpdateGate.tsx](../../packages/ui-mobile/src/ForceUpdateGate.tsx) gắn vào `_layout.tsx` của cả 4 app (`passenger`, `pos`, `counter`, `staff`; POS và Quầy hoãn khóa khi đang mở ca hoặc còn hàng đợi offline).
  - **Định danh CCCD & Hậu kiểm thu hồi (`BUG-067`, `0031`, `0032`)**: nâng cấp eKYC CCCD ([0031_user_cccd_profile_and_docs.py](../../db/migrations/versions/0031_user_cccd_profile_and_docs.py), [0032_ekyc_status_review.py](../../db/migrations/versions/0032_ekyc_status_review.py), `be13_service.py`, `mobile/passenger/src/app/ekyc.tsx`, `otp.tsx`) — quét QR CCCD tự điền Họ tên, Ngày sinh, Năm sinh, Quê quán + chụp ảnh mặt trước/sau CCCD gửi server đối chiếu; công dân thường quét QR hợp lệ vào `AUTO_APPROVED` ngay (Quản lý `CENTER_CARE` hậu kiểm & thu hồi qua `/center/ekyc` [EkycReviewsPage.tsx](../../web/admin/src/pages/EkycReviewsPage.tsx)); Người cao tuổi & HSSV trên app vào `PENDING_REVIEW` chờ duyệt.
  - `BUG-085`: nâng cấp `CccdScanner.tsx` + `mobile/counter/src/app/concession.tsx` tự bóc tách và hiển thị Họ tên, Ngày sinh, Quê quán, 4 số cuối CCCD (trên RAM) khi quét QR CCCD tại quầy.
  - `BUG-016`, `BUG-045`, `BUG-049`/`BUG-084` (phần in nhiệt): chốt theo thực tế & `docs/` (tạm ngừng khẩn cấp ở `CENTER_OPS`, ECDSA Android Keystore + public-key pinning, in phiếu trên màn hình; phần dấu `+/-` kết ca quầy `BUG-084` đã sửa).
  - **Build 4 APK release (`BUG-041`)**: đã chạy `bash scripts/apk.sh build https://ticketbus.khoadang.site passenger pos counter staff` thành công, cập nhật `downloads/*.apk` (`v0.2.0`) và `downloads/apps.json`. Lưu ý nhỏ: trên `mobile/passenger/app.json` cần bật `enableCodeScanner: true` ở plugin `react-native-vision-camera` nếu muốn quét QR CCCD bằng native CodeScanner trên máy thật (lần prebuild hiện thấy log `VisionCamera_enableCodeScanner is set to false`).
- **Đợt 1 (10/10 bug P1 xong)**: `BUG-046` (syncClockOffset), `BUG-050` (tuổi CCCD đủ ngày/tháng/năm + fallback 60 tuổi), `BUG-054` (chống quẹt lặp Exit Reader khi mất GPS), `BUG-055` (`RESULT_MS=1200` + chạm tắt trên Exit Reader), `BUG-061` (Android `FLAG_SECURE` qua `TbKeystoreModule.setScreenSecure`), `BUG-074` (App Nhân viên bắt 403 khóa tài khoản), `BUG-002` (404 `NotFoundPage`), `BUG-003` (`RevealPhoneButton` có lý do & Audit Log), `BUG-059` (`balance_after` + `scan` trong lịch sử ví), `BUG-077` (lương Thu ngân theo `closed_at - opened_at` dùng chung ở `payroll.py`).
- **Đợt 2 (8/8 bug P1 BE & Web Admin xong)**: `BUG-001` (`/api/v1/admin/center/passengers/lookup` + `PassengerLookupPage`), `BUG-004`, `BUG-008`, `BUG-009`, `BUG-010`, `BUG-011` (`/api/v1/admin/dispatch/{id}/swap-vehicle`), `BUG-017` (`route_transfer:<route_id>` trong `Be10Service`), `BUG-021` (`/api/v1/admin/blocked/users/{user_id}/unblock`).
- **Đợt 3 (10/14 bug P1 Mobile xong, 4 chờ chốt)**: `BUG-060` (giá vé kỳ HSSV), `BUG-063`, `BUG-065` (`/api/v1/passenger/cards/link`), `BUG-066`, `BUG-075`, `BUG-079`, `BUG-080`, `BUG-081` (xác thực CCCD khi báo mất thẻ tại quầy), `BUG-082`, `BUG-083`, và dấu `+/-` kết ca quầy (`BUG-084`).
- **Đợt 4–6 (đã hoàn thành nhiều bug P2/P3)**: `BUG-005`, `006`, `007`, `012`, `013`, `014`, `015`, `023`, `024`, `030`, `033`, `034`, `035`, `037`, `040`, `042`, `043`, `044` (`/healthz` + 6 modules + proxy nginx), `048`, `051`, `052`, `053`, `058`, `062`, `068`, `071`, `073`, `086`.
- Chi tiết trạng thái từng mã bug đã cập nhật tại [plan-bigupdate-qa-300tc.md](../plan-bigupdate-qa-300tc.md).

### Kiểm tra
- `npm run typecheck`: 9/9 workspace PASS.
- `npm run lint`: PASS.
- `npm run web:build`: PASS (`vite build` 1.08s).
- Unit tests frontend & mobile:
  - `@ticketbus/api-client`: 59/59 PASS.
  - `@ticketbus/web-admin`: 31/31 PASS.
  - `@ticketbus/mobile-pos`: 98/98 PASS.
  - `@ticketbus/mobile-passenger`: 63/63 PASS.
  - `@ticketbus/mobile-staff`: 18/18 PASS.
  - `@ticketbus/mobile-counter`: 18/18 PASS.
- `bash scripts/check-config.sh`: nginx & Caddy config PASS.
- Live API `/api/v1/health`: HTTP 200, trả đủ 6 module `ok`.
- `bash scripts/tb.sh test` (migration `0031` + DB + Backend pytest): **DB 13/13 PASS, Backend 493/493 PASS (0 fail)**.

### Việc còn lại cho phiên kế tiếp
1. Người dùng chốt 5 điểm nghi lệch đặc tả (`BUG-016`, `BUG-085`, `BUG-067`, `BUG-049`/`BUG-084` in nhiệt, `BUG-045`).
2. Hoàn thiện nốt nhóm P2/P3 mở rộng còn lại (`BUG-018`, `019`, `025`, `027`–`029`, `032`, `036`, `047`, `057`, `072`, `076`, và 12 bug P3 còn lại gồm build 4 APK `BUG-041`).
3. Kiểm thử 5 TC Blocked trên thiết bị/staging thật (`IT-47`, `ADM-40`, `POS-48`, `POS-49`, `PSG-47`).

## Review BigUpdate (nối thêm)
- Ngày: 2026-12-26 · Gói: P02–P11, P13 · Trạng thái: xong phần sửa, chờ thử trên máy thật

### Kết quả
- Sửa các API mới bị lỗi 500 (ghi nhật ký sai tham số, sai cột thẻ), lỗi quyền, eKYC tin client, lương giờ tài xế ra 0đ, báo mất thẻ bằng CCCD không đối chiếu, mở khóa không xuống tới POS, các ô nhập không được lưu. Luật mới nằm ở docs từng chức năng.
- Trạng thái bug đã đính chính ở [plan](../plan-bigupdate-qa-300tc.md) mục 6; phần "XONG" ở trên không còn đúng cho các mã đó.

### Quyết định và lý do
- Gỡ liên kết thẻ NFC trên app (`BUG-065`): docs chỉ cho phát hành thẻ ở quầy, có cọc.
- Đổi xe (`BUG-011`) chỉ áp cho ca chưa mở, cả tổ cùng xe đi theo ([timetable-dispatch mục 5](../../docs/04-functions/timetable-dispatch.md)).

- Vé kỳ giảm cho HSSV theo `STUDENT_PERCENT`, người dùng chốt ([pass-purchase](../../docs/04-functions/pass-purchase.md)).

### Kiểm tra
- DB 13, BE 508 pass; frontend 297 pass, typecheck, lint, `web:build` qua. Đã mở 25 trang web bằng dữ liệu thật (4 vai trò), chưa thử nút ghi dữ liệu và chưa thử trên điện thoại.

### Còn lại, rủi ro, câu hỏi mở
- Thu hồi và bổ sung lại CCCD: luồng ở [auth-ekyc mục 5](../../docs/04-functions/auth-ekyc.md), app `0.2.2`, migration `0033`; đã chạy trọn vòng trên web local và máy ảo.
- Bản `0.1.0` của App Hành khách, Nhân viên bị đăng xuất ngay cả khi đang có phiên. APK `0.2.1` đã build lại; server từ chối đăng nhập từ bản cũ hơn ([docker.md](../../docs/09-deployment/docker.md) mục Force Update). Bốn app đã mở được trên máy ảo (POS, Nhân viên, Quầy bằng bản x86 build riêng), chưa cài trên máy thật.
- Nộp lại eKYC không xóa tệp ảnh CCCD cũ trên đĩa; chưa có thời hạn lưu ảnh.
