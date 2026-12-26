## Phân tích QA 300 Test Cases & Kế hoạch BigUpdate
- Ngày: 2026-12-26 · Gói: P01–P13 (toàn hệ thống) · Công cụ: Antigravity · Trạng thái: xong (kế hoạch, chưa code)

### Kết quả
- Đã phân tích toàn bộ bảng kiểm thử thủ công 300 TC (6 phân hệ × 50 TC): **201 Pass (67.0%)**, **94 Fail (86 bug duy nhất: `BUG-001` → `BUG-086`)**, **5 Blocked**.
- Đã lập tài liệu kế hoạch tổng thể chia thành **6 đợt BigUpdate** theo mức ưu tiên (P1 → P2 → P3 + 5 TC thiết bị/môi trường thật) tại [plan-bigupdate-qa-300tc.md](../plan-bigupdate-qa-300tc.md).

### Thứ tự triển khai đề xuất cho các phiên sau
1. **Đợt 1 (P1 an ninh, tài chính, tính giá, chống gian lận)**: `BUG-046`, `BUG-050`, `BUG-054`, `BUG-055`, `BUG-061`, `BUG-074`, `BUG-002`, `BUG-003`, `BUG-059`, `BUG-077`.
2. **Đợt 2 (P1 Backend & Web Admin)**: `BUG-001`, `BUG-004`, `BUG-008`–`BUG-011`, `BUG-017`, `BUG-021`.
3. **Đợt 3 (P1 Mobile Hành khách, Nhân viên, Quầy, POS)**: `BUG-060`, `BUG-063`, `BUG-065`–`BUG-067`, `BUG-075`, `BUG-079`–`BUG-083`, `BUG-045`, `BUG-049`, `BUG-084`.
4. **Đợt 4 (P2 Web Admin / Web IT / Backend)**: 19 bug quản trị & vận hành (`BUG-005`, `007`, `012`–`014`, `016`, `018`, `019`, `023`, `025`, `027`–`029`, `032`, `034`, `036`, `040`, `043`, `044`).
5. **Đợt 5 (P2 Mobile)**: 12 bug (`BUG-047`, `048`, `051`, `052`, `057`, `058`, `062`, `068`, `072`, `073`, `076`, `085`).
6. **Đợt 6 (P3 UX/Filter/Export + 5 TC Blocked)**: 23 bug P3 + build 4 APK (`BUG-041`) + kiểm thử thiết bị/staging thật (`IT-47`, `ADM-40`, `POS-48`, `POS-49`, `PSG-47`).

### Quyết định và câu hỏi mở cần chốt trước khi code
Xem mục 2 của [plan-bigupdate-qa-300tc.md](../plan-bigupdate-qa-300tc.md):
- `BUG-016`: Tạm ngừng đơn vị vận tải giữ hiệu lực ngay ở `CENTER_OPS` hay chuyển sang `ChangeRequest` chờ `ADMIN` duyệt?
- `BUG-085`: `CccdScanner` tại Quầy có cho phép tự điền Họ tên/Ngày sinh/CCCD lên form hay giữ bảo mật chỉ kiểm tuổi?
- `BUG-067`: eKYC trên App Hành khách làm camera chụp CCCD + selfie thật hay giữ mô phỏng cho demo?
- `BUG-049`, `BUG-084`: Máy in nhiệt POS/Quầy tích hợp Bluetooth ESC/POS thật hay giả lập/PDF?
- `BUG-045`: POS có cần lưu X.509 certificate cục bộ hay giữ cơ chế ECDSA public-key pinning hiện tại?

### Kiểm tra
- Đối soát số liệu 6/6 sheet (300 TC, 94 Fail = 86 bug duy nhất + 8 bug trùng, 5 Blocked). Chưa sửa code.
