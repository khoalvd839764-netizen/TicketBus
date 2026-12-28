# Hồ sơ và ưu đãi đối tượng (`concession-application`)

Tính năng: F9 · Gói: P03, P07, P09, P10 · Trạng thái: đã làm (đặc tả 2026-12-20).

Quy tắc đối tượng (người cao tuổi, HSSV, hạn 30/9, không in ảnh): [đặc tả mục 5](../00-dac-ta-tong-quan.md). Xác minh khi lên xe (CCCD, trẻ em): [age-verification](age-verification.md); không cần hồ sơ.

## Người cao tuổi có tài khoản (không bắt buộc)
Để dùng QR trên app hoặc thẻ NFC thay cho CCCD:
- **Tại quầy:** nhân viên xem CCCD gốc, quét QR CCCD → server tính tuổi từ năm sinh, lưu mã băm số CCCD + năm sinh → gắn ưu đãi "cao tuổi" (không hạn) vào tài khoản; mọi thẻ và QR của tài khoản đều được áp.
- **Trên app:** eKYC (mock) kèm ảnh CCCD → chờ `CENTER_CARE` duyệt mới áp ưu đãi ([đặc tả, đoạn "Đăng ký và eKYC"](../00-dac-ta-tong-quan.md)).
- Một số CCCD chỉ gắn với một tài khoản.

## HSSV (2 người kiểm soát)
1. **Nộp:** App Hành khách (chụp thẻ SV / giấy xác nhận, kèm ảnh CCCD nếu có) hoặc quầy chụp hộ → `CardApplications` trạng thái `SUBMITTED`, kèm trường, năm học.
2. **Duyệt:** Quản lý Trung tâm (Vé và khách hàng) xem ảnh giấy tờ trên Web Admin → `APPROVED` hoặc `REJECTED` (bắt buộc ghi lý do). Người duyệt khác người tiếp nhận. API danh sách và chi tiết trả thêm `full_name` và `phone_masked` (số điện thoại đã che) chỉ cho `MANAGER:CENTER_CARE` để đối chiếu tên trên thẻ; không trả dữ liệu cá nhân này cho vai trò khác.
3. **Áp ưu đãi:** duyệt xong thì tài khoản có ưu đãi HSSV đến 30/9 năm học đó, áp cho mọi thẻ và QR của tài khoản; không cần ra quầy.
4. **Thông báo trong app:** duyệt/từ chối; 14 ngày trước 30/9 nhắc nộp lại hồ sơ.
5. **Hết hạn:** từ 1/10 tính giá thường; hồ sơ năm mới đi lại từ bước 1.

## Màn "Đối tượng ưu tiên" trên App Hành khách
Người dùng chốt 2026-12-24; thay khung N5, mở từ Trang chủ và Tài khoản. Hai tab trong màn: HSSV, người cao tuổi (thanh dưới giữ 5 tab).
- Đã xác nhận: đối tượng, ngày kích hoạt (`users.concession_since`), hạn, mức ưu đãi; HSSV thêm trường, năm học và nút nộp hồ sơ năm mới.
- Ngày kích hoạt: lúc duyệt hồ sơ (HSSV) hoặc lúc duyệt eKYC hoặc xác minh tại quầy (người cao tuổi). Người cao tuổi xác nhận trước khi có cột này: "Chưa ghi nhận".
- Chưa đăng ký: HSSV nộp hồ sơ như N5; người cao tuổi được dẫn sang xác thực danh tính (đăng ký tại quầy chưa có trong code).

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Ảnh giấy tờ mờ, thiếu thông tin | `REJECTED` với lý do, khách nộp lại |
| CCCD đã gắn tài khoản khác | Từ chối, quầy hướng dẫn khách gửi yêu cầu tới Trung tâm |

## Tiêu chí nghiệm thu (đặc tả)
- Sơ đồ tuần tự luồng HSSV có 2 tác nhân khác nhau (quầy/khách nộp, Quản lý Trung tâm (Vé và khách hàng) duyệt).
- Ưu đãi áp đúng ở bước 4 tính giá ([fare-calculation](fare-calculation.md)), kể cả lượt offline (server áp khi đồng bộ).
