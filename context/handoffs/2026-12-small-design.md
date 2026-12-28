## Chốt Web Quầy dùng đầu đọc NFC ngoại vi
- Ngày: 2026-12-16 · Gói: P01, P09 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Quầy chuyển từ chế độ trong app tablet sang Web Quầy + NFC Bridge; đặc tả và docs đã cập nhật (xem `docs/00-dac-ta-tong-quan.md` mục 3, 4, 6, 8.4, 8.6, 9).

### Quyết định và lý do
- Đổi tên thư mục dự kiến `mobile/staff` → `mobile/pos` vì app không còn chế độ Quầy (chưa có code nên không ảnh hưởng gì).
- Thiết kế NFC Bridge: `docs/00-architecture/README.md`; bảo mật bridge: `docs/08-security/README.md`.

### Kiểm tra
- Chỉ là tài liệu; đã grep, không còn chỗ nào ghi quầy là app, trừ script PDF.

### Còn lại, rủi ro, câu hỏi mở
- `docs/src/build_de_xuat_pdf.py` và PDF đề xuất vẫn theo bản cũ; chờ người dùng quyết có sửa không.
- Chưa chốt: công nghệ bridge (đề xuất Python + pyscard, ACR122U); bán vé lẻ tại quầy (đề xuất vé giấy QR do server ký, dùng 1 lần).

## Luật ghi tài liệu có chọn lọc
- Ngày: 2026-12-16 · Gói: (chung) · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Thêm mục "Ghi tài liệu có chọn lọc" vào `AGENTS.md`; rút gọn `context/handoffs/_TEMPLATE.md` và README handoff. Đã sửa giống vậy trong skill `setupduan` (ngoài repo) để các dự án sau có sẵn.

### File đã đổi
- `AGENTS.md`, `context/handoffs/` (README, _TEMPLATE, file này).

## Chốt Online-First, Offline Fallback và vé offline
- Ngày: 2026-12-16 · Gói: P01 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Quyết định ghi ở `docs/00-architecture/online-offline.md` (file mới); đặc tả sửa F2, mục 6, 7 (`OfflineVouchers`), thêm 8.7.

### Quyết định và lý do
- Người dùng chốt "online là chính, offline là dự phòng" và chốt theo các đề xuất trong buổi thảo luận; lý do từng phương án không chọn nằm trong file trên.

### Kiểm tra
- Chỉ là tài liệu; grep không còn "Offline-First" ngoài script PDF.

### Còn lại, rủi ro, câu hỏi mở
- Các TODO tham số ở cuối `online-offline.md`.
- `docs/src/build_de_xuat_pdf.py` vẫn ghi "POS Offline-First" (cùng vấn đề PDF đã nêu ở trên).
- Vẫn chưa chốt: công nghệ NFC Bridge, bán vé lẻ tại quầy.

## Grill: chốt các quyết định còn mở cho PTTKHT
- Ngày: 2026-12-16 · Gói: P01 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Đã ghi vào đặc tả (mục 2 F7, 3, 4, 5, 7, 8.8, 8.9) và `docs/03-rbac` (ma trận 5 vai trò), `01-overview` (phương pháp), `04-functions`, `00-architecture`, `08-security`.

### Quyết định và lý do
- Vé lẻ: hiệu lực 3 giờ, không quá cuối ngày. Người dùng chọn cả "hạn trong ngày" và "hạn ngắn"; ghép thành điều kiện chặt hơn trong hai.
- Code demo chỉ F1–F5. Hệ quả chưa ghi: Web Admin vẫn cần phần đối soát ca cho F5; vé lẻ, Web Quầy chỉ đặc tả.

### Còn lại, rủi ro, câu hỏi mở
- Hạn nộp chưa biết; mức DFD để sau.
- Script/PDF đề xuất chưa cập nhật (đã nêu ở trên).
- Bước tiếp: vẽ Use Case tổng quát + đặc tả Use Case.

## Metro: bàn rồi bỏ khỏi phạm vi
- Ngày: 2026-12-16 · Gói: P01 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Chỉ làm xe buýt; Metro là hướng mở rộng, ghi ở `docs/01-overview/README.md` (Phạm vi).

### Còn lại, rủi ro, câu hỏi mở
- Đã tìm hiểu app tương tự (MultiGo, BusMap, Timbus, SimplyGo, TfL, Moovit, Octopus) và đưa 8 gợi ý cho App Hành khách (lịch sử có trạng thái, luật đang nợ thì không đi được, đổi máy, cảnh báo số dư thấp, xem trước giá, theo dõi nạp tiền, đánh giá chuyến, cache tuyến/trạm, tuần trần từ thứ Hai đến Chủ nhật). **Chưa đưa vào đặc tả**, chờ người dùng chốt sau khi xem prototype Canvas.

## Sửa chỗ lệch giữa docs và handoff
- Ngày: 2026-12-16 · Gói: P01 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Đặc tả mục 5 và `docs/04-functions` thống nhất: "6 bước" là bước 1–6 tính giá, bước 7 là trừ tiền.
- Viết lại `README.md` gốc (có dấu, trỏ tới đặc tả, `context/`).

### Còn lại, rủi ro, câu hỏi mở
- Đính chính các mục cũ ở trên ghi "chưa chốt": công nghệ NFC Bridge đã chốt (`docs/00-architecture/README.md`), vé lẻ tại quầy đã chốt (đặc tả mục 8.8). Không còn mở.

## Chốt hạn chờ 700 ms và Circuit Breaker N = 3 trên POS
- Ngày: 2026-12-20 · Gói: P01, P08 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Ghi ở `docs/00-architecture/online-offline.md` (Chuyển chế độ trên POS); đặc tả F1 và `docs/02-requirements` chỉ tóm tắt/link.

### Quyết định và lý do
- Bỏ "quá 2 giây thì chuyển offline" khỏi đường khách chờ: với timeout 2 giây thì không N nào giữ được < 1 giây/khách. Thay bằng hạn chờ hiển thị 700 ms, request chạy ngầm tới 2 giây. Người dùng đồng ý ghi.

### Còn lại, rủi ro, câu hỏi mở
- PDF đề xuất chưa build lại (máy thiếu `reportlab`); script đã sửa đoạn 4.1.
- Các số 700 ms / 300 ms là ước lượng, cần đo trên POS thật.
- Còn mở: N lượt offline trên chip NFC.

## Vé lẻ giấy chuyển sang bán trên POS
- Ngày: 2026-12-20 · Gói: P01, P08, P09 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Quyết định và lý do ghi ở đặc tả mục 8.8; `online-offline.md`, RBAC, `04-functions`, `07-ui-ux`, script PDF chỉ cập nhật theo.

### Quyết định và lý do
- Người dùng chọn: vé lẻ chỉ bán trên xe, quầy chỉ bán thẻ NFC và nạp tiền, để bỏ rủi ro QR giấy bị photo.
- Gộp vào nút "thu tiền mặt 1 lượt" đã có trên POS; bỏ `Tickets SINGLE_PAPER`, `PAPER_QR`, `BANK_QR`; thêm `ScanLogs.receipt_no`.

### Còn lại, rủi ro, câu hỏi mở
- Chưa chốt: vé lẻ trên POS có code trong demo (P08) không, hay vẫn chỉ đặc tả (đặc tả 8.9 chưa đổi).
- PDF chưa build lại (thiếu `reportlab`).

## Quầy đổi từ Web Quầy + NFC Bridge sang App Quầy Android riêng
- Ngày: 2026-12-20 · Gói: P01, P09 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Quyết định và lý do ở đặc tả mục 8.6; các mục khác của đặc tả, `docs/0x-*`, README (cây thư mục), skill `ticketbus-context`, script PDF cập nhật theo.
- Thư mục: `web/counter` → `mobile/counter`; xóa `nfc-bridge/` (chỉ có `.gitkeep`).

### Quyết định và lý do
- Người dùng chọn app riêng (không gộp vào POS thành App Nhân viên hai chế độ), sau khi được đưa cả hai phương án.
- Script PDF trước đây ghi "App Nhân viên 2 chế độ" (lệch với docs cũ); nay sửa theo App Quầy riêng.

### Còn lại, rủi ro, câu hỏi mở
- `web/shared` còn giữ dù chỉ còn 1 web; chưa quyết có cần `mobile/shared` cho phần NFC/Keystore dùng chung giữa POS và App Quầy.
- Chưa chốt máy in thẻ ưu đãi (thẻ PVC có ảnh) cho App Quầy.
- PDF chưa build lại (thiếu `reportlab`).

## Grill 9 đợt: thẻ NFC, ca/chuyến, ưu đãi, kỹ thuật; viết 4 chức năng cốt lõi
- Ngày: 2026-12-20 · Gói: P01, P04, P05, P08 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Quyết định đã ghi ở đặc tả mục 3, 4, 5, 7, 8.10–8.12; `online-offline.md` (Thẻ NFC); `02-requirements`, `03-rbac`, `05-database`, `06-api`, `08-security`, `tham-khao.md`.
- Đặc tả chức năng: `docs/04-functions/{scan-ticket,offline-sync,fare-calculation,dynamic-qr}.md`.

### Quyết định và lý do
- Bỏ "N lượt offline trên chip": ghi lại ảnh chụp chip MIFARE làm bộ đếm quay về 0. Thay bằng con dấu online server ký ECDSA, hạn 72 giờ. Người dùng cần giải thích 2 lần mới chốt; khi viết báo cáo nên có ví dụ dòng thời gian như ở `online-offline.md`.
- Tiền mặt vé lẻ nộp thủ quỹ đơn vị vận tải (ngoài hệ thống), Operator nhập số thực nhận; không thêm vai trò thủ quỹ.
- Các con số người dùng chọn "tùy setup" (cọc thẻ, giá vé kỳ) ghi là cấu hình; cọc mặc định 20.000đ do AI đặt.
- Tự đặt trong file chức năng, chưa hỏi: QR đổi 30 giây, chấp nhận lệch 90 giây; mã hóa CBOR + Base45; lượt offline về muộn thì tính lại các lượt sau; máy POS hỏng trước đồng bộ thì chấp nhận mất lượt.

### Còn lại, rủi ro, câu hỏi mở
- "Không cho kết ca khi còn hàng đợi": bến mất sóng thì tiếp viên kẹt; đã ghi "bến nên có Wi-Fi", chưa có phương án dự phòng.
- Chưa viết: chức năng vòng đời thẻ ở quầy, cấp/nhả vé offline, hồ sơ ưu đãi, khiếu nại, đối soát ca; ERD; danh sách endpoint; wireframe.
- Vẫn chưa chốt: vé lẻ trên POS có code trong demo không.

## Viết 5 chức năng còn lại và ERD
- Ngày: 2026-12-20 · Gói: P01, P04, P05, P09, P10 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- `docs/04-functions/{card-lifecycle,offline-voucher,concession-application,complaint,shift-reconciliation}.md`; ERD Mermaid ở `docs/diagrams/erd/erd.md`.

### Quyết định và lý do
- AI tự đặt, chưa hỏi người dùng: OTP (mock) khi phát hành/báo mất thẻ; thẻ mới thu cọc mới; lượt offline của thẻ mất sau thời điểm khóa ghi thất thu, không tính khách; giá trị vé offline = giá cao nhất các tuyến 30 ngày qua; ca quầy có tiền mặt đầu ca; nhắc HSSV 14 ngày trước 30/9.
- ERD thêm `Devices`, `UserRoles`, `ShiftAssignments`, `AuditLogs`, `PassRoutes`; không vẽ `Tickets`.

### Còn lại, rủi ro, câu hỏi mở
- ERD chưa kiểm render Mermaid (auto mode chặn mở file trong browser pane).
- Câu hỏi mở: bỏ hay giữ bảng `Tickets` (`docs/05-database/README.md`).
- Chưa viết: file chức năng đăng ký/eKYC, mua vé kỳ, bản đồ; danh sách endpoint; wireframe; Use Case.

## Đổi sang "Ghi nhận khi offline": bỏ vé offline giữ tiền, số dư chip, con dấu 72 giờ
- Ngày: 2026-12-20 · Gói: P01, P04, P05, P07, P08 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Quyết định ở đặc tả 8.7 và `docs/00-architecture/online-offline.md` (Ghi nhận khi offline, Thẻ NFC, Phương án không chọn); các file khác chỉ sửa theo.
- Xóa `docs/04-functions/offline-voucher.md`; ERD bỏ `OfflineVouchers` và cột chip.
- **Đính chính các mục handoff cũ hôm nay:** con dấu 72 giờ, N lượt offline, vé offline K = 2 đều không còn dùng.

### Quyết định và lý do
- Người dùng nêu: TP.HCM ít mất sóng, thẻ/QR gắn danh tính nên chỉ cần ghi lại rồi gửi lên. Giữ chữ ký QR, blacklist cục bộ, anti-passback, UUIDv7 idempotent, chuỗi băm.
- Thẻ NFC là mã định danh. Demo: nút giả lập + thẻ NFC bất kỳ; triển khai: DESFire EV3. AI đề xuất, người dùng hỏi "thẻ bạn đề xuất là gì" rồi để AI chọn.
- AI tự đặt: vé lẻ lấy giá gốc nhóm giá của tuyến (không thấp điểm); mã thẻ lạ khi offline vẫn ghi nhận, server ghi thất thu; QR dùng trên hai xe thì tính cả hai cho chủ tài khoản.

### Còn lại, rủi ro, câu hỏi mở
- Phần "chống thất thu offline" của F2 mỏng hơn; khi viết báo cáo nên trình bày các phương án bị bỏ như phân tích đánh đổi.
- Lý do giữ App Quầy giờ chủ yếu là gắn quyền với thiết bị (không còn ghi chip).
- Vẫn mở: bỏ hay giữ bảng `Tickets`; vé lẻ có code trong demo không.
- Bổ sung cùng ngày: phạm vi kiểm thử NFC chỉ với thẻ ghi được phổ thông, chưa test DESFire EV3 (đặc tả 8.4, `02-requirements`), theo đề xuất của người dùng.
- Bổ sung: máy demo Xiaomi Pad 7 không có NFC; App Quầy demo bằng giả lập (`02-requirements`).
- Bổ sung: đọc thẻ NFC thật chuyển thành ý tưởng test sau (`01-overview` Phạm vi); demo dùng giả lập.
- Bổ sung: sửa dòng Điểm nhấn ở `01-overview` theo mô hình Ghi nhận khi offline.

## 2026-12-27: Logo động trên Web Admin (P12, P10)
- Đã gắn vào màn đăng nhập và menu; quy tắc ở [ui-ux](../../docs/07-ui-ux/README.md) mục Logo. Chưa commit.
- [logo-web.html](../../demo/logo-web.html) là bản thử đầu, không có đèn nháy và nhịp trống; bản đúng nằm trong Web Admin.
- `trong-dong-logo.webp` là trống gốc cắt tròn, cân màu theo logo. Tâm (256, 228), bán kính 149 trên khung 512; đổi logo thì phải so khớp lại.
- Đã thử: Chromium, bản giả lập, khổ máy tính và điện thoại; web 44 test pass. Chưa thử Safari, Firefox.

## 2026-12-29: Icon bốn app và favicon Web Admin (P12, P07–P10, P13)
- Đã gắn hướng 3 người dùng chọn; quy tắc và cách xuất lại ở [ui-ux](../../docs/07-ui-ux/README.md) mục Logo. Chưa commit.
- Đã xem trên máy ảo Android (khung tròn), cả bốn app phân biệt được; favicon tải được trên web chạy bằng Vite; typecheck, lint đạt, web 49 test pass. Chưa xem trên máy tính bảng Xiaomi và kiểu icon đơn sắc của Android 13+.
- APK release trong `mobile/*/android` đã build lại với icon mới, vẫn trỏ `http://127.0.0.1:8080`, chỉ arm64 và x86_64. APK ở `downloads/` vẫn là bản cũ, icon mới chỉ có khi build lại bằng `scripts/apk.sh`.
- Tên dưới icon rút còn Hành khách, Soát vé, Quầy vé, Nhân viên (người dùng chọn), vì tên cũ bị cắt còn "TicketBus Hà…".

## 2026-12-29: Web Admin một theme, một điểm nhấn (P12, P10) · xong
- Quy tắc ở [ui-ux](../../docs/07-ui-ux/README.md) mục "Màu Web Admin", số đo ở [tuong-phan-wcag](../../docs/07-ui-ux/tuong-phan-wcag.md). Chưa commit. Bảng màu theo vai trò trong các `context/plan-*.md` cũ không còn dùng.
- Lý do bỏ màu riêng từng vai trò: người dùng thấy nhiều màu. Bộ cũ còn làm menu IT và menu Vé và khách hàng gần như trùng nhau với người mù màu đỏ.
- Đã thử trên bản giả lập, đủ năm vai trò, mỗi mục menu một trang: chữ trên nền một màu đều đạt AA. Chưa đo tab con, hộp thoại; chữ trên nền chuyển sắc chỉ xem bằng mắt. Web 49 test, typecheck, lint, build đạt.
- `tests/static.test.mjs` cho phép thêm tiền tố `--web-` khi khai màu riêng trong `index.css`.
