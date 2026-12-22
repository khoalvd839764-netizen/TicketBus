## Kế hoạch code và chia gói
- Ngày: 2026-12-22 · Gói: P02–P11 · Trạng thái: xong phần kế hoạch, chưa có code

### Kết quả
Thêm `handoff-docs/` theo yêu cầu người dùng. **Bắt đầu từ FE00.**

### Quyết định và lý do
- Người dùng chọn làm frontend trước. Để không lệch dữ liệu với backend, FE02 viết hợp đồng API trước khi dựng màn.
- Thư mục code giữ nguyên (`mobile/`, `web/`, `db/`, `backend/`); frontend, backend, database, test chỉ là cách chia kế hoạch.

### Kiểm tra
Mã khung trong gói frontend lấy từ tên khung trên Figma (POS, Hành khách, Web Admin) ngày 2026-12-22.

### Còn lại, câu hỏi mở
- Người dùng chưa duyệt cách chia gói và phạm vi từng gói, gồm `packages/` dùng chung (FE00) và công cụ test.
- Bán vé lẻ trên POS thuộc F10 nên ngoài phạm vi code, nhưng đối soát tiền mặt (F5) cần nó: đang dùng dữ liệu mẫu (FE08, BE09).
- Quy tắc phiên theo đơn vị chưa duyệt, ảnh hưởng FE06, BE01.

## Hoàn thiện kế hoạch theo đặc tả hiện hành
- Ngày: 2026-12-22 · Gói: P01–P11, P13 · Trạng thái: kế hoạch chờ người dùng xem, chưa có code

### Kết quả
43 gói thành 58 gói, vẫn 3 mốc: `handoff-docs/README.md`; đối chiếu yêu cầu: `handoff-docs/do-phu.md`. **Bắt đầu từ FE00, TL01, DB01.** Mục "handoff-docs chưa đồng bộ hết" ở `2026-12-22-kien-truc-backend.md` đã xử lý.

### Quyết định và lý do
- Thêm việc trước đây chưa gói nào nhận: QR ký thật trên máy (FE12), đóng gói và APK (BE20), khách tự quản lý thẻ và báo mất (BE10), nghiệm thu mốc 2 (TS08), tài liệu môn học (TL01–TL06).
- Tách gói quá lớn: Web Admin thành FE07, FE09, FE14, FE15, FE16; đầu đọc cửa ra (FE13, BE19) và App Nhân viên (BE18) tách khỏi Quầy. Mã cũ giữ nguyên, nhưng phạm vi FE07, FE09, FE10, BE16 đã hẹp lại.
- BE15 làm đầu mốc 2, vì BE11–BE14 đều cần ghi thông báo.
- Bảng gói ở README từng mảng đã bỏ, chỉ còn bảng ở README gốc, để không lệch nhau.

### Kiểm tra
Tên khung đọc trực tiếp từ Figma. Script kiểm: phụ thuộc không vòng và không trỏ sang mốc sau, đủ FR, NFR, đủ 246 khung, link không hỏng.

### Còn lại, câu hỏi mở
Ở `handoff-docs/README.md` mục "Cần người dùng quyết".

## Máy nghiệp vụ mới phải được duyệt
- Ngày: 2026-12-22 · Gói: P01, P03, P08, P09, P10 · Trạng thái: docs và gói xong, Figma chưa vẽ
- Người dùng đổi quyết định: đặc tả 8.19, chi tiết ở `docs/04-functions/device-enrollment.md`.
- Chi tiết do AI đề xuất, chưa được phản hồi riêng: IT đăng nhập để chuẩn bị máy trước (tránh kẹt ca sớm khi nhận hàng loạt máy), mã 6 ký tự để đối chiếu, yêu cầu hết hiệu lực sau 24 giờ.
- Còn lại: vẽ Figma theo `.temp/chinh-figma.md` mục 5; PDF đề xuất chưa cập nhật.
- NFC (người dùng chốt cùng ngày): trong phạm vi, có viết code đọc thẻ thật, chưa có thiết bị để thử; không được ghi là đã kiểm thử. Nguồn: đặc tả 8.4, code ở FE12.

## So ba vị trí trước khi hoàn tiền xuống xe
- Ngày: 2026-12-22 · Gói: P01, P04, P05, P07, P08 · Trạng thái: docs và gói xong, Figma chưa vẽ
- Người dùng chốt: so điện thoại, trạm, xe; xe mất mạng hoặc không có GPS thì chỉ dùng GPS điện thoại, chấp nhận rủi ro. Đặc tả 8.20, chi tiết ở `docs/04-functions/exit-confirm.md`.
- AI đề xuất, chưa được phản hồi riêng: tiêu chí "điện thoại tách khỏi xe" 100 m, chờ xe rời tối đa 3 phút, gửi vị trí xe 15 giây một lần, giữ 7 ngày, không thu lại tiền khi xe có mạng trở lại. Các số là ước lượng, cần đo thực tế.
- Còn lại: vẽ Figma theo `.temp/chinh-figma.md` mục 6; ERD chưa render thử.

## Hướng dẫn đưa mã QR vào camera
- Ngày: 2026-12-22 · Gói: P01, P07, P08 · Trạng thái: docs và gói xong, Figma chưa vẽ
- Quy tắc: `docs/04-functions/scan-ticket.md` mục "Hướng dẫn đưa mã vào camera". Mốc 1 làm mức cơ bản (FE03, FE04), FE12 quyết định có làm mức đầy đủ, mốc 3 dùng lại ở đầu đọc (FE13).
- Chưa kiểm tra: thư viện quét có báo được mã chưa đọc được không. Ngưỡng 0,8 giây là ước lượng.

## Kiểm quyền nhiều lớp
- Ngày: 2026-12-22 · Gói: P01, P02, P03, P10 · Trạng thái: docs và gói xong, chưa có code
- Người dùng chấp nhận đề xuất: `docs/08-security/README.md` mục "Kiểm quyền nhiều lớp"; ba tài khoản database ở `docs/05-database/README.md`. Vẫn không dùng Row-Level Security.
- Phải làm từ DB01, vì tách tài khoản sau khi đã có migration thì tốn công hơn.

## Rà ERD, từ điển dữ liệu, SQLite trên POS
- Ngày: 2026-12-22 · Gói: P01, P02 · Trạng thái: docs xong
- Cột thêm vào ERD do AI đề xuất vì quy tắc trong docs cần mà chưa có chỗ lưu: `WalletTransactions.payment_order_id`, `pass_id`, loại `FARE_ADJUST_CHARGE`; `Devices.last_hmac`, `revoke_version`; `ScanLogs.raw_card_uid`, `qr_nonce`, `qr_issued_at`, `loss_reason`; `Blacklist.child_qr_version`; `company_id` ở `ShiftAssignments`, `StaffAbsences`; `company_id`, `target_key` ở `ChangeRequests`; các cột thời điểm tạo, duyệt.
- Cột được để trống trong từ điển là do AI suy từ nghiệp vụ, khai báo trong `docs/src/build_tu_dien.py`.
- POS: bắt đầu, kết thúc chuyến cũng là sự kiện trong chuỗi băm; server chỉ kết luận đứt chuỗi lúc kết ca (`offline-sync.md`).
- Kiểm tra: ERD vẽ được bằng Mermaid, đủ 48 bảng; SQL trong `sqlite-pos.md` chạy được trên SQLite, chặn đúng trùng mã, trùng số thứ tự, hai chuyến mở. Chưa thử trên máy Android, chưa viết migration PostgreSQL.
- Người dùng chốt thêm `FareGroupPrices`, `RouteVersions`, `PassPrices` (đặc tả mục 7). AI thêm `Routes.exit_methods_suspended` vì tắt khẩn cấp phải có hiệu lực ngay, còn `RouteVersions` tính theo ngày. Vé ngày, tuần áp cho mọi tuyến hay theo nhóm: TL01 phải trả lời.


## Khởi tạo repo GitHub private và gom gọn `handoff-docs/` (58 → 38 gói)
- Ngày: 2026-12-22 · Gói: P01–P11, P13 · Trạng thái: xong phần tổ chức kế hoạch và đẩy GitHub, chưa có code
- Repo private: `https://github.com/khoalvd839764-netizen/TicketBus` (đã giữ `config.js`, `.env` ngoài git).
- Gom 58 gói → **38 gói** (`FE00–FE12`, `BE00–BE12`, `DB01–DB03`, `TS01–TS05`, `TL01–TL04`), vẫn giữ tách riêng phần offline (`FE04`, `BE04`) và bao phủ đủ 48 bảng ERD (gồm `FareGroupPrices`, `RouteVersions`, `PassPrices`).
- Các thay đổi chính: kéo thử nghiệm Android Keystore lên `FE00`; tách hợp đồng API Mốc 1 (`FE01`) và Mốc 2–3 (`FE08`); tách hàm ghi thông báo khỏi hỗ trợ/độ đông để `BE07` và `BE09` chạy song song; dời đo chỉ mục 1 triệu dòng (`DB03`) sang Mốc 2; bổ sung đủ phụ thuộc ẩn (`FE11`→`FE05, FE08`, `BE11`→`BE10`), link `.temp/chinh-figma.md`, và `Xong khi` cho mọi gói.
- Kiểm tra: script xác nhận 38/38 file khớp bảng README, 0 vòng lặp/lệch thứ tự/link hỏng, 48/48 bảng ERD, 49/49 FR, 18/18 NFR.
- Câu hỏi còn mở trước khi code: ở `handoff-docs/README.md` mục "Cần người dùng quyết" (thẻ lạ khi offline, khách chưa eKYC dùng QR, chính sách hủy/phạm vi vé kỳ, DFD).
