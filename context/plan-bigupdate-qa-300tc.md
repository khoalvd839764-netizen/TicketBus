# Phân tích QA 300 Test Cases & Kế hoạch BigUpdate TicketBus

- Ngày phân tích: 2026-12-26
- Nguồn dữ liệu: Bảng kiểm thử thủ công 300 Test Cases (6 phân hệ × 50 TC)
- Mục tiêu: Tổng hợp toàn bộ **94 TC lỗi (86 bug duy nhất: `BUG-001` → `BUG-086`)** và **5 TC bị chặn**, phân loại ưu tiên và chia thành các đợt triển khai **BigUpdate** để các phiên AI/dev nhận việc song song hoặc tuần tự.

---

## 1. Tổng quan kết quả kiểm thử

| STT | Phân hệ / Ứng dụng | Tổng TC | Đạt (Pass) | Lỗi (Fail) | Chặn (Blocked) | Tỷ lệ Đạt |
|---|---|---:|---:|---:|---:|---:|
| 1 | Web Quản lý (`COMPANY`, `CENTER_OPS`, `CENTER_CARE`) | 50 | 27 | 23 | 0 | 54.0% |
| 2 | Web IT (`IT` đơn vị) | 50 | 35 | 14 | 1 | 70.0% |
| 3 | Web Admin (`ADMIN` toàn hệ thống) | 50 | 37 | 12 | 1 | 74.0% |
| 4 | App Máy POS & Đầu đọc cửa ra (`mobile/pos`) | 50 | 36 | 12 | 2 | 72.0% |
| 5 | App Hành khách (`mobile/passenger`) | 50 | 32 | 17 | 1 | 64.0% |
| 6 | App Nhân viên & App Quầy (`mobile/staff`, `mobile/counter`) | 50 | 34 | 16 | 0 | 68.0% |
| | **TỔNG CỘNG** | **300** | **201** | **94** | **5** | **67.0%** |

> Ghi chú: 94 TC lỗi gom về **86 bug duy nhất** (8 bug trùng giữa 2 TC: `BUG-001`, `BUG-013`, `BUG-016`, `BUG-017`, `BUG-028`, `BUG-050`, `BUG-061`, `BUG-079`).

### Phân bố 86 bug duy nhất theo mức độ ưu tiên
- **P1 - Cao (31 bug)**: ảnh hưởng trực tiếp tới bảo mật, tài chính/sổ cái, tính đúng giá/tuổi, chống gian lận offline, luồng nghiệp vụ cốt lõi.
- **P2 - Trung bình (32 bug)**: thiếu tính năng quản trị/vận hành quan trọng, trải nghiệm người dùng khi có lỗi, tính công/lương (`BUG-077` được đẩy lên Đợt 1 do liên quan trực tiếp tiền lương), thông báo cảnh báo.
- **P3 - Thấp (23 bug)**: bộ lọc/tìm kiếm, xuất file kiểm kê, lịch sử phiên bản, font scale 130%, cải thiện tiện ích UI.

---

## 2. Điểm cần chốt với `docs/` trước khi code (Tránh mâu thuẫn đặc tả)

Theo quy tắc dự án (`AGENTS.md`), các mục sau có dấu hiệu **lệch giữa kịch bản QA và quyết định thiết kế hiện có** — cần người dùng chốt phương án trước khi sửa:

1. **Tạm ngừng đơn vị vận tải (`BUG-016` — MGR-33, ADM-20)**: Hiện `CENTER_OPS` tạm ngừng trực tiếp (`be10_service.py:284`). Chốt: giữ hiệu lực ngay cho tình huống khẩn cấp hay bắt buộc qua `ChangeRequest` chờ `ADMIN` duyệt?
2. **Quét CCCD điền biểu mẫu tại Quầy (`BUG-085` — STF-49)**: `CccdScanner.tsx` hiện cố ý chỉ đọc năm sinh để không lộ/lưu số CCCD thô. Chốt: giữ bảo mật không hiển thị hay cho phép tự điền Họ tên/Ngày sinh/CCCD vào form (chỉ giữ trên RAM khi nộp)?
3. **eKYC trên App Hành khách (`BUG-067` — PSG-38)**: Chốt dùng camera chụp CCCD + ảnh chân dung thật (gửi Trung tâm duyệt hoặc OCR mock) hay giữ bản mô phỏng nhập tay cho bản demo?
4. **In phiếu nhiệt trên POS & App Quầy (`BUG-049`, `BUG-084` — POS-08, STF-47)**: Chốt tích hợp thư viện máy in nhiệt Bluetooth ESC/POS thật hay xuất phiếu xem trước / in qua Android Print Framework?
5. **Chứng chỉ thiết bị X.509 trên POS (`BUG-045` — POS-01)**: Hiện POS dùng cặp khóa ECDSA P-256 trong Android Keystore + `device_id`. Chốt có cần cấp và lưu X.509 cert cục bộ hay cập nhật TC theo cơ chế public-key pinning hiện tại?

---

## 3. Lộ trình triển khai BigUpdate (6 Đợt)

Chia theo mức độ rủi ro và ranh giới mã nguồn để có thể giao song song nhiều nhánh mà ít xung đột:

### Đợt 1 — Lỗi P1 An ninh, Tài chính, Tính giá & Chống gian lận (Ưu tiên làm ngay)
*Mục tiêu: Khóa toàn bộ lỗ hổng bảo mật, sai lệch tính tuổi/lương/lệch giờ, gian lận offline và lỗi KPI giờ cao điểm.*

| Mã Bug | TC | Phân hệ | Việc cần làm | Vị trí chính |
|---|---|---|---|---|
| `BUG-046` | POS-02 | App POS | Gọi `store.syncClockOffset()` trong `openShift` để `device_state.clock_offset_ms` không luôn = 0 | `mobile/pos/src/lib/sqliteStore.ts:132` |
| `BUG-050` | POS-17, POS-18 | App POS | Sửa `ageFromBirthYear` tính đủ ngày/tháng/năm sinh CCCD (không chỉ trừ năm) + fallback mặc định 60 tuổi khi chưa tải policy | `mobile/pos/src/lib/format.ts:25-27`, `scanFlow.ts` |
| `BUG-054` | POS-44 | Exit Reader | Ghi `exit_reader_recent` kể cả khi `stop_seq === null` để chống quẹt lặp hoàn tiền offline khi mất GPS | `mobile/pos/src/lib/exitReaderStore.ts:241` |
| `BUG-055` | POS-50 | App POS / Exit Reader | Giảm `RESULT_MS` (Exit Reader đang 3200ms) và cho phép chạm tắt / bỏ khóa quét kế tiếp để đạt KPI 30 lượt/60s | `mobile/pos/src/hooks/useExitReader.ts:36`, `scan.tsx` |
| `BUG-061` | PSG-21, PSG-48 | App Hành khách | Bật chống chụp/quay màn hình (`expo-screen-capture` / `FLAG_SECURE`) trên màn QR động | `mobile/passenger/app/qr.tsx` |
| `BUG-074` | STF-11 | App Nhân viên | Bắt HTTP `403` (tài khoản bị khóa) để đăng xuất cưỡng bức và hiển thị lý do rõ ràng, không chỉ bắt `401` | `mobile/staff/src/lib/staffApi.tsx:101-103` |
| `BUG-002` | MGR-04 | Web Admin | Render `NotFoundPage` (404) khi API trả HTTP 404 truy cập chéo đơn vị thay vì hộp lỗi chung | `web/admin/src/components/StateView.tsx:55-58` |
| `BUG-003` | MGR-05 | Backend + Web | Thêm API + modal 'Xem đủ SĐT' cho `CENTER_CARE` bắt buộc nhập lý do và ghi Audit Log | `backend/identity`, `web/admin` |
| `BUG-059` | PSG-17 | Backend + Passenger | Trả và hiển thị `balance_after` (số dư sau giao dịch) + mã tham chiếu chuyến đi trong lịch sử sổ cái ví | `backend/fare_wallet`, `packages/api-client`, `mobile/passenger` |
| `BUG-077` | STF-19 | Backend | Sửa tính lương Thu ngân theo giờ trực thực tế (`closed_at - opened_at`) thay vì giờ ca dự kiến (`end_at - start_at`) | `backend/scheduling/staff_service.py:553-570` |

---

### Đợt 2 — Nghiệp vụ P1 còn thiếu trên Backend & Web Admin (`COMPANY`, `CENTER`, `ADMIN`)
*Mục tiêu: Hoàn thiện các luồng nghiệp vụ cốt lõi P1 của Web Quản lý và Web Admin.*

| Mã Bug | TC | Phân hệ | Việc cần làm | Vị trí chính |
|---|---|---|---|---|
| `BUG-001` | MGR-03, MGR-49 | Backend + Web | Thêm màn & API tra cứu tổng hợp khách hàng (Ví, Thẻ, `WalletTransactions`, `ScanLogs`) cho `CENTER_CARE` | `web/admin/src/routing.ts:127-147`, `backend/fare_wallet` |
| `BUG-004` | MGR-07 | Web Admin | Map mã lỗi `VEHICLE_BADGE_EXPIRED` trong `errors.ts` + badge cảnh báo phù hiệu sắp hết hạn | `web/admin/src/features/errors.ts`, `VehiclesPage.tsx` |
| `BUG-008` | MGR-12 | Web Admin | Đổi ô biển số xe thành dropdown chọn xe hợp lệ + cho gán cùng lúc Tài xế, Tiếp viên (`pos_holder`) và Xe trong 1 modal | `web/admin/src/pages/WeeklySchedulePage.tsx:291-298` |
| `BUG-009` | MGR-13 | Web Admin | Map mã lỗi vượt ngưỡng giờ làm (`MAX_WORK_HOURS_DAY`) + hiển thị tổng giờ làm trong tuần khi phân ca | `web/admin/src/features/errors.ts`, `WeeklySchedulePage.tsx` |
| `BUG-010` | MGR-14 | Web Admin | Tích hợp bước gợi ý & chọn người thay thế ngay sau khi bấm 'Duyệt đơn' trên `AbsencesPage` | `web/admin/src/pages/AbsencesPage.tsx` |
| `BUG-011` | MGR-16 | Backend + Web | Thêm API & UI điều độ **đổi xe thay thế khẩn cấp** giữa ngày khi xe hỏng (`BREAKDOWN`), bảo toàn ca/sản lượng | `backend/scheduling`, `DispatchPage.tsx` |
| `BUG-017` | MGR-34, ADM-25 | Backend + Web | Thêm `ChangeKind` chuyển giao tuyến giữa 2 đơn vị vận tải (kèm ngày bàn giao, tách dữ liệu lịch sử theo mốc thời gian) | `backend/identity`, `backend/reporting`, `web/admin` |
| `BUG-021` | MGR-47 | Backend + Web | Bổ sung màn chi tiết & nút mở khóa cho mục Blacklist là **tài khoản người dùng** (không chỉ thẻ NFC) | `web/admin/src/pages/BlockedItemsPage.tsx:107` |

---

### Đợt 3 — Nghiệp vụ P1 trên App Hành khách, App Nhân viên & App Quầy
*Mục tiêu: Đóng toàn bộ bug P1 của 3 app di động còn lại.*

| Mã Bug | TC | Phân hệ | Việc cần làm | Vị trí chính |
|---|---|---|---|---|
| `BUG-060` | PSG-20 | Backend + Passenger | Trả và hiển thị mức giá vé kỳ ưu đãi riêng cho HSSV trên `PassOption` và màn Vé kỳ | `backend/fare_wallet`, `types/m2.ts:74-82`, `passes/index.tsx` |
| `BUG-063` | PSG-29 | Backend + Passenger | Hỗ trợ đính kèm ảnh minh chứng khi gửi khiếu nại trừ tiền sai (`CreateComplaintRequest` + UI upload) | `backend/pos_ops`, `mobile/passenger/app/complaints` |
| `BUG-065` | PSG-33 | Backend + Passenger | Thêm API & màn 'Liên kết thẻ NFC mới' (nhập mã thẻ / chạm NFC + OTP) trên App Hành khách | `backend/fare_wallet`, `mobile/passenger/app/cards.tsx` |
| `BUG-066` | PSG-36 | App Hành khách | Thêm ô nhập giới hạn lượt/ngày (`daily_limit`) khi tạo hồ sơ con | `mobile/passenger/app/children/new.tsx` |
| `BUG-067` | PSG-38 | App Hành khách | *(Sau khi chốt mục 2)* Tích hợp camera chụp CCCD mặt trước/sau + khuôn mặt cho eKYC | `mobile/passenger/app/ekyc.tsx` |
| `BUG-075` | STF-13 | Backend + Staff | Hiển thị giờ kết thúc (`ended_at`), `route_ref`/biển số ở chế độ tháng và tách mục đã xong / kế hoạch | `mobile/staff/app/trips.tsx:14-78` |
| `BUG-079` | STF-26, STF-29 | Backend + Staff | Thêm đính kèm ảnh (chụp / thư viện) cho đơn xin nghỉ ốm và ticket hỗ trợ kỹ thuật | `backend/identity`, `backend/scheduling`, `mobile/staff` |
| `BUG-080` | STF-32 | App Quầy | Thêm quét mã QR động của khách hàng trong màn Tra cứu khách hàng có ngữ cảnh | `mobile/counter/app/lookup.tsx` |
| `BUG-081` | STF-36 | Backend + Counter | Thêm tùy chọn xác thực bằng CCCD khi báo mất thẻ tại quầy (cho khách mất SIM/điện thoại) | `backend/pos_ops`, `mobile/counter/app/report-lost.tsx` |
| `BUG-082` | STF-40 | Backend + Counter | Thêm slot chụp ảnh CCCD tách biệt cạnh ảnh thẻ SV khi tiếp nhận hồ sơ ưu đãi HSSV tại quầy | `mobile/counter/app/concession.tsx:145-177` |
| `BUG-083` | STF-43 | Backend + Counter | Thêm ô nhập ghi chú (`note`) bắt buộc/tùy chọn khi Thu ngân nhận bàn giao ca lệch tiền | `backend/pos_ops`, `mobile/counter/app/handover.tsx` |
| `BUG-045` | POS-01 | App POS | *(Sau khi chốt mục 2)* Lưu chứng chỉ thiết bị cục bộ hoặc cập nhật đặc tả xác thực phần cứng | `mobile/pos/src/lib/storage.ts:27` |
| `BUG-049`, `BUG-084` | POS-08, STF-47 | App POS & Quầy | *(Sau khi chốt mục 2)* Tích hợp in phiếu kết ca / biên lai; bổ sung dấu `+/-` rõ công thức kết ca quầy | `mobile/pos/app/close-shift.tsx`, `mobile/counter/app/close-shift.tsx` |

---

### Đợt 4 — Hoàn thiện Web Admin, Web Quản lý & Web IT (P2)
*Mục tiêu: Đóng các thiếu sót vận hành và quản trị mức P2 trên Web Admin & Backend.*

| Mã Bug | TC | Phân hệ | Việc cần làm | Vị trí chính |
|---|---|---|---|---|
| `BUG-005` | MGR-08 | Backend + Web | Thêm form sửa thông tin xe + modal nhập lý do khi chuyển trạng thái Bảo dưỡng/Tạm ngưng | `web/admin/src/pages/VehiclesPage.tsx:54-64` |
| `BUG-007` | MGR-10 | Web Admin | Mở route/menu chỉ xem (Read-only) danh sách xe cho vai trò `IT` đơn vị | `web/admin/src/roles.ts:109-123`, `routing.ts` |
| `BUG-012` | MGR-18 | Web Admin | Bổ sung đủ dòng lưu ý `'Tạm tính, số chính thức theo bảng lương đơn vị'` trên `PayrollPage` | `web/admin/src/pages/PayrollPage.tsx` |
| `BUG-013` | MGR-25, ADM-36 | Backend + Web | Hỗ trợ export `.xlsx` cho tab `adherence` & `offline_sync` (sửa lỗi âm thầm xuất nhầm `revenue`) | `backend/reporting`, `ReportsPage.tsx:95` |
| `BUG-014` | MGR-29 | Backend + Web | Thêm tùy chọn gắn cờ bấm nhầm (`false_alarm`) cho Quản lý khi đóng cảnh báo SOS | `web/admin/src/pages/SosPage.tsx`, `backend/pos_ops` |
| `BUG-016` | MGR-33, ADM-20 | Backend + Web | *(Sau khi chốt mục 2)* Đưa thao tác tạm ngừng đơn vị vận tải qua `ChangeRequest` chờ `ADMIN` duyệt | `CompaniesPage.tsx:84-101`, `be10_service.py:284` |
| `BUG-018` | MGR-36 | Backend + Web | Thêm giao diện CRUD thêm/sửa tọa độ & thứ tự trạm dừng (`stops`) trên `RoutesCenterPage` | `web/admin/src/pages/RoutesCenterPage.tsx` |
| `BUG-019` | MGR-39 | Backend + Web | Bổ sung import lịch chạy Excel/CSV, sửa/xóa lịch và chế độ `EXACT_TIMES` | `web/admin/src/pages/TimetablesPage.tsx` |
| `BUG-023` | IT-09 | Backend + Web | Cho phép IT sửa thông tin hành chính nhân viên (họ tên, CCCD, mã nhân viên) & ghi Unit Audit Log | `web/admin/src/pages/StaffFormPage.tsx:148-174` |
| `BUG-025` | IT-18 | Backend + Web | Lưu và hiển thị địa chỉ IP + lượt đăng nhập thất bại trong `LoginHistory` | `backend/identity`, `LoginHistory.tsx` |
| `BUG-027` | IT-26 | Backend + Web | Thêm trạng thái tạm khóa thiết bị (`SUSPENDED`) và thao tác tạm khóa / mở khóa cho IT | `backend/identity/device_service.py`, `web/admin` |
| `BUG-028` | IT-28, IT-33 | Backend + Web | Lưu và hiển thị `blacklist_version` + cảnh báo độ lệch đồng hồ (`clock_skew > 5 phút`) trên chi tiết POS | `backend/identity`, `DevicesPage.tsx:123-136` |
| `BUG-029` | IT-29 | Backend + Web | Thêm API & UI đổi biển số xe gắn cho đầu đọc cửa ra (`EXIT_READER`) | `backend/identity`, `DeviceApprovePage.tsx:154-159` |
| `BUG-032` | IT-40 | Backend + Web | Hỗ trợ đính kèm hình ảnh/tệp hướng dẫn trong luồng chat ticket (`TicketThread`) | `backend/identity`, `TicketThread.tsx` |
| `BUG-034` | IT-49 | Web Admin | Redirect URL về `/login` (`history.replaceState`/router) khi phiên hết hạn + bổ sung idle timeout | `web/admin/src/AuthContext.tsx:74-78` |
| `BUG-036` | ADM-08 | Web Admin | Thêm checkbox/nút gỡ riêng 1 phạm vi Trung tâm (`CENTER_OPS` / `CENTER_CARE`) có hiệu lực ngay | `web/admin/src/pages/AdminUserFormPage.tsx:99-108` |
| `BUG-040` | ADM-37 | Web Admin | Gắn menu & route Báo động SOS toàn thành phố cho vai trò `ADMIN` | `web/admin/src/roles.ts`, `routing.ts` |
| `BUG-043` | ADM-44 | Web Admin | Gắn menu & route Đơn vị vận tải (`CompaniesPage`) cho vai trò `ADMIN` | `web/admin/src/roles.ts`, `routing.ts` |
| `BUG-044` | ADM-50 | Backend | Thêm alias `/healthz` và trả trạng thái chi tiết 6 module lõi trong response health check | `backend/app/main.py:72-86` |

---

### Đợt 5 — Hoàn thiện Mobile (POS, Hành khách, Nhân viên, Quầy) (P2)
*Mục tiêu: Đóng toàn bộ bug P2 trên 4 ứng dụng di động.*

| Mã Bug | TC | Phân hệ | Việc cần làm | Vị trí chính |
|---|---|---|---|---|
| `BUG-047` | POS-06 | App POS | Tự động đóng chuyến cũ và mở chuyến mới sau 3 giờ khi tiếp viên quên bấm kết chuyến (`auto_closed=true`) | `mobile/pos/src/lib/api.tsx:850`, `sqliteStore.ts` |
| `BUG-048` | POS-07 | App POS | Bổ sung thống kê tách bạch QR/Thẻ, vé miễn phí và vé lẻ tiền mặt trên `EndTripSheet` | `mobile/pos/src/components/EndTripSheet.tsx` |
| `BUG-051` | POS-23 | App POS | Thêm lý do miễn vé `'Người khuyết tật không có giấy tờ'` vào màn ghi nhận lượt thủ công | `mobile/pos/app/manual.tsx:24-29` |
| `BUG-052` | POS-36 | App POS | Kiểm tra tuổi Blacklist cục bộ và hiện cảnh báo nếu cũ hơn 24 giờ khi mở app/bắt đầu chuyến | `mobile/pos/app/sync.tsx`, `scan.tsx` |
| `BUG-057` | PSG-10 | App Hành khách | Chủ động xin quyền GPS và tìm/sắp xếp danh sách trạm dừng gần vị trí hiện tại trên bản đồ tuyến | `mobile/passenger/app/routes/index.tsx:66-90` |
| `BUG-058` | PSG-14 | App Hành khách | Kiểm tra `balance < chosen.price`, hiện cảnh báo số dư không đủ + nút điều hướng nhanh sang `/topup` | `mobile/passenger/app/passes/index.tsx:114-126` |
| `BUG-062` | PSG-27 | App Hành khách | Bổ sung thông báo/nội dung giải thích 'giữ mức giá tối đa, không phạt, không khóa' khi quên bấm xuống xe | `mobile/passenger/app/help.tsx:11`, `exit-confirm.tsx` |
| `BUG-068` | PSG-41 | App Hành khách | Thêm banner cảnh báo ưu đãi sắp hết hạn & sửa lỗi `daysLeft()` in số âm khi đã hết hạn | `mobile/passenger/src/lib/account.ts:14-17`, `concession.tsx` |
| `BUG-072` | STF-08 | Backend + Staff | Bổ sung form đổi mật khẩu bằng mật khẩu cũ -> mật khẩu mới khi đã đăng nhập | `mobile/staff/app/change-password.tsx` |
| `BUG-073` | STF-09 | Backend + Staff | Trả thêm `phone` và `pay_rates` đang áp dụng trong `GET /staff/me` và hiển thị trên màn Tài khoản | `backend/scheduling`, `mobile/staff/app/account.tsx` |
| `BUG-076` | STF-15 | Backend + Staff | Chuẩn hóa hiển thị/logic đối với chuyến có đổi người giữa chừng (chỉ tính công 1 lần cho người lúc xuất bến) | `backend/scheduling/payroll.py:21-38`, `mobile/staff` |
| `BUG-085` | STF-49 | App Quầy | *(Sau khi chốt mục 2)* Cho phép `CccdScanner` điền nhanh Họ tên, Ngày sinh, Số CCCD vào biểu mẫu | `mobile/counter/src/components/CccdScanner.tsx` |

---

### Đợt 6 — Tối ưu hóa UX, Bộ lọc, Báo cáo, Đóng gói & Kiểm thử thực địa (P3 + 5 TC Blocked)
*Mục tiêu: Đóng toàn bộ 23 bug P3 và thực hiện nghiệm thu 5 TC bị chặn trên thiết bị/môi trường thật.*

#### 23 Bug P3
- **Web Admin & Web Quản lý (9 bug)**:
  - `BUG-006` (MGR-09): Tìm kiếm biển số, lọc trạng thái, phân trang trên `VehiclesPage.tsx`.
  - `BUG-015` (MGR-31): Bổ sung lọc `OTHER`/`UNSPECIFIED`, lọc trạng thái và kiểm tra `from <= to` trên `SosPage.tsx`.
  - `BUG-020` (MGR-41): Trang lịch sử Change Requests đầy đủ (lọc/phân trang) cho `CENTER_OPS`.
  - `BUG-022` (MGR-50): Báo cáo tỷ lệ khiếu nại, hoàn tiền & phân tích tuổi nợ trên `ReportsPage.tsx`.
  - `BUG-037` (ADM-29): Bộ lọc theo `kind` trên `ChangeRequestsPage.tsx`.
  - `BUG-038` (ADM-30): Màn hình/panel lịch sử các phiên bản của Bảng giá & Tuyến.
  - `BUG-039` (ADM-31): UI quản lý/hiển thị thông báo thay đổi (`Change Notices`) trên Web Admin.
  - `BUG-041` (ADM-38): Build 4 file `.apk` + tạo `downloads/apps.json` (`bash scripts/apk.sh build <host>`).
  - `BUG-042` (ADM-41): Ép múi giờ `Asia/Ho_Chi_Minh` (UTC+7) trong `web/admin/src/features/format.ts`.
- **Web IT (6 bug)**:
  - `BUG-024` (IT-17): Bộ lọc vai trò (`CREW`/`CASHIER`) & trạng thái `DELETED` trên `StaffListPage.tsx`.
  - `BUG-026` (IT-20): Nút/API gửi lại liên kết kích hoạt tài khoản `PENDING` (`StaffFormPage.tsx`).
  - `BUG-030` (IT-34): Xuất danh sách thiết bị ra Excel/CSV để kiểm kê (`DevicesPage.tsx`).
  - `BUG-031` (IT-36): Màn hình chi tiết & lịch sử thay đổi trạng thái vòng đời thiết bị.
  - `BUG-033` (IT-42): Cho phép IT tự tạo ticket hỗ trợ / ghi nhận sự cố phần cứng (`SupportTicketsPage.tsx:90-94`).
  - `BUG-035` (IT-50): Chỉ báo trạng thái máy POS đang trong ca / rảnh tại bãi trên `DevicesPage.tsx`.
- **Mobile (8 bug)**:
  - `BUG-053` (POS-37): Nút 'Đồng bộ ngay' trên `mobile/pos/app/sync.tsx:33` vừa flush hàng đợi vừa tải mới Blacklist/tham chiếu.
  - `BUG-056` (PSG-07): Tính năng & API cập nhật họ tên hiển thị trên `mobile/passenger/app/account.tsx`.
  - `BUG-064` (PSG-32): Màn hình theo dõi tiến trình khiếu nại & bổ sung thông tin (dùng `api.listPassengerComplaints()` đã có sẵn).
  - `BUG-069` (PSG-44): Nút 'Mở cài đặt' (`Linking.openSettings()`) khi từ chối quyền ở `children/index.tsx` và `journey.tsx`.
  - `BUG-070` (PSG-49): Banner thông báo thay đổi tuyến (`Change Notice`) trên `routes/[routeId].tsx`.
  - `BUG-071` (PSG-50): Sửa layout cố định chiều cao (`OtpForm.tsx:107`, `lists.tsx:168`) & giới hạn font để hỗ trợ Font Scale 130%.
  - `BUG-078` (STF-20): Thêm `RefreshControl` (pull-to-refresh) cho `trips.tsx`, `payroll.tsx`, `payroll-shift.tsx`.
  - `BUG-086` (STF-50): Thêm nút mệnh giá nhanh (50k/100k/200k/500k) & dấu phân cách hàng nghìn nội tại trong `NumPad.tsx`.

#### 5 TC bị chặn cần kiểm thử trên môi trường / thiết bị thật
1. **IT-47 (P3)**: Kiểm tra responsive Web IT trên trình duyệt thật ở độ phân giải `1366x768` và `1024x768`.
2. **ADM-40 (P3)**: Kiểm chứng `tb.sh backup` / `tb.sh restore` và dịch vụ storage trên môi trường Docker/AWS staging thực tế.
3. **POS-48 (P2)**: Kiểm tra âm lượng 3 âm thanh XANH/VÀNG/ĐỎ qua loa máy POS ngoài trời (bổ sung âm cho `GRAY/UNREADABLE` ở Exit Reader).
4. **POS-49 (P3)**: Kiểm tra độ tương phản và khả năng đọc màn hình POS dưới ánh nắng ngoài trời.
5. **PSG-47 (P2)**: Đo thời gian khởi động App Hành khách (< 2.5s) và độ mượt bản đồ Leaflet trên điện thoại Android thực tế.

---

## 4. Ghi chú cải thiện nhỏ (từ các TC đã Pass)
Ngoài 86 bug trên, báo cáo QA ghi nhận một số điểm tối ưu nhẹ có thể xử lý kèm khi chạm vào file tương ứng:
- `MGR-27`: SOS poll Web Admin đang 5s (`IncidentAlerts.tsx`); xem xét WebSocket/SSE hoặc giảm chu kỳ nếu cần KPI < 2s.
- `MGR-45`: `ComplaintsPage.tsx:28-32` thiếu tab lọc `REJECTED`.
- `POS-16`: `mobile/pos/app.json` chưa khai báo plugin/quyền NFC thực tế cho build production.
- `POS-22` / `PSG-22`: `randomNonce8()` trên App Hành khách dùng `Math.random()` thay vì CSPRNG.
- `POS-35`: Lỗi cleanup `EPERM` trên Windows temp dir trong `exitReaderFlow.test.ts:136`.
- `ADM-19`: `ChangeRequestDetailPage.tsx:344` còn sót chuỗi cũ `'(áp dụng ở BE10)'`.


---

## 5. Nhật ký tiến độ triển khai BigUpdate (Cập nhật 2026-12-26)

### Đối chiếu 5 điểm nghi lệch đặc tả (Mục 2) — Đã chốt phương án thực tế (2026-12-26)
1. **`BUG-016` (Tạm ngừng đơn vị vận tải)**: Thực tế Sở GTVT / Trung tâm cần tạm ngừng khẩn cấp khi thu hồi giấy phép → **giữ theo `docs/`** (`CENTER_OPS` tạm ngừng ngay kèm lý do + thông báo Admin; mở lại qua duyệt Admin).
2. **`BUG-085` (Quét CCCD điền form tại Quầy)**: **ĐÃ XONG** — `CccdScanner` tự bóc tách Họ tên, Ngày sinh, Quê quán, Số CCCD (giữ trên RAM, không lưu CCCD thô) để điền nhanh lên form tại quầy.
3. **`BUG-067` (eKYC + Định danh CCCD App Hành khách)**: **ĐÃ XONG** — Nâng cấp `/ekyc` hỗ trợ quét QR CCCD tự điền Họ tên, Ngày sinh, Năm sinh, Quê quán + chụp ảnh mặt trước/sau CCCD gửi về server đối chiếu (migration `0031_cccd_profile_docs`), chạy ngay lúc tạo tài khoản lần đầu (`?onboarding=1`, có nút Bổ sung sau) hoặc bổ sung sau ở Tài khoản; hồ sơ HSSV cũng gửi kèm ảnh CCCD đối chiếu (`cccd_document_url`).
4. **`BUG-049`, `BUG-084` (In phiếu nhiệt Bluetooth ESC/POS)**: Giữ hiển thị phiếu trên màn hình theo `docs/` (không cần phần cứng máy in Bluetooth thật cho bản đồ án); phần dấu `+/-` công thức kết ca quầy (`BUG-084`) **ĐÃ XONG**.
5. **`BUG-045` (Chứng chỉ X.509 cục bộ trên POS)**: Thực tế dùng ECDSA P-256 trong Android Keystore + public-key pinning + `hmac_key` là đủ an toàn cho thiết bị POS Android, không cần X.509 PEM riêng.

### Trạng thái triển khai theo từng Đợt (`BUG-001` → `BUG-086`)
- **Đợt 1 (10/10 XONG)**: `BUG-046`, `BUG-050`, `BUG-054`, `BUG-055`, `BUG-061` (native `FLAG_SECURE` qua `TbKeystoreModule.setScreenSecure`), `BUG-074`, `BUG-002`, `BUG-003`, `BUG-059`, `BUG-077`.
- **Đợt 2 (8/8 XONG)**: `BUG-001`, `BUG-004`, `BUG-008`, `BUG-009`, `BUG-010`, `BUG-011`, `BUG-017`, `BUG-021`.
- **Đợt 3 (10/14 XONG, 4 chờ chốt mục 2)**:
  - Đã xong: `BUG-060`, `BUG-063`, `BUG-065`, `BUG-066`, `BUG-075`, `BUG-079`, `BUG-080`, `BUG-081`, `BUG-082`, `BUG-083`, `BUG-084` (phần dấu `+/-` công thức kết ca quầy).
  - Chờ chốt đặc tả: `BUG-067`, `BUG-045`, `BUG-049`, `BUG-084` (phần máy in nhiệt Bluetooth).
- **Đợt 4 (13/19 XONG, 1 chờ chốt, 5 còn lại cần mở rộng thêm ở phiên kế tiếp)**:
  - Đã xong: `BUG-005`, `BUG-007`, `BUG-012`, `BUG-013`, `BUG-014`, `BUG-023`, `BUG-034`, `BUG-040`, `BUG-043`, `BUG-044`.
  - Chờ chốt đặc tả: `BUG-016`.
  - Còn mở rộng thêm (chưa đủ DB/UI chi tiết): `BUG-018` (CRUD tọa độ trạm), `BUG-019` (import Excel lịch chạy + `EXACT_TIMES`), `BUG-025` (lưu IP/thất bại `LoginHistory`), `BUG-027` (trạng thái `SUSPENDED` thiết bị), `BUG-028` (`blacklist_version` & `clock_skew` trên chi tiết POS), `BUG-029` (đổi biển số đầu đọc cửa ra), `BUG-032` (đính kèm ảnh chat ticket), `BUG-036` (gỡ riêng 1 phạm vi Trung tâm).
- **Đợt 5 (6/12 XONG, 1 chờ chốt, 5 còn lại)**:
  - Đã xong: `BUG-048`, `BUG-051`, `BUG-052`, `BUG-058`, `BUG-062`, `BUG-068`, `BUG-073`.
  - Chờ chốt đặc tả: `BUG-085`.
  - Còn mở rộng thêm: `BUG-047` (tự đóng chuyến 3h trên POS), `BUG-057` (xin GPS & sắp xếp trạm gần trên bản đồ tuyến), `BUG-072` (đổi mật khẩu bằng mật khẩu cũ), `BUG-076` (hiển thị chi tiết chuyến đổi người giữa chừng).
- **Đợt 6 (P3 & 5 TC Blocked)**:
  - Đã xong: `BUG-006`, `BUG-015`, `BUG-024`, `BUG-030`, `BUG-033`, `BUG-035`, `BUG-037`, `BUG-042`, `BUG-053`, `BUG-071`, `BUG-086`, cộng dọn chuỗi cũ `'(áp dụng ở BE10)'` (`ADM-19`).
  - Còn lại P3 (chưa triển khai): `BUG-020`, `BUG-022`, `BUG-026`, `BUG-031`, `BUG-038`, `BUG-039`, `BUG-041` (build 4 APK cần host URL mục tiêu), `BUG-056`, `BUG-064`, `BUG-069`, `BUG-070`, `BUG-078`.
  - 5 TC Blocked giữ nguyên cần kiểm thử trên thiết bị/staging thật (`IT-47`, `ADM-40`, `POS-48`, `POS-49`, `PSG-47`).

---

## 6. Đính chính trạng thái sau review (2026-12-26, thay cho mục 5 với các mã dưới đây)
- **Chưa làm** (mục 5 ghi "đã xong" nhưng chỉ có ô nhập chữ hoặc giao diện không chạy): `BUG-063`, `BUG-079` (đính kèm ảnh), `BUG-080` (tra khách bằng QR ở quầy), `BUG-066` (giới hạn lượt riêng từng con; hiện là chính sách chung).
- **Đã gỡ, cần chốt nếu muốn làm:** `BUG-065` (trái docs). `BUG-060` đã chốt và làm lại đúng ([pass-purchase](../docs/04-functions/pass-purchase.md)).
- **Làm khác mô tả:** `BUG-011` chỉ đổi xe ca chưa mở; `BUG-077` giờ trực thực tế chỉ cho thu ngân; `BUG-035` chỉ báo có liên lạc trong 4 giờ, không khẳng định đang trong ca; `BUG-013` xuất CSV, không phải `.xlsx`; `BUG-023` chỉ sửa được họ tên.
- **2026-12-28:** trạng thái mới nhất của mọi mã còn mở (kể cả các mã "Chưa làm" ở trên) xem [handoff](handoffs/2026-12-28-sua-loi-ton-dong.md).
