# TS02 · Mất mạng, đồng bộ và E2E Mốc 1

Thuộc: P05, P07, P08, P10 · Cần trước: FE05, FE07, BE04, BE05 · Quy tắc chung: [README](README.md)

- **Mất mạng & đồng bộ (trọng tâm, dùng làm kịch bản demo):** 4 kịch bản nghiệm thu ở [offline-sync](../../docs/04-functions/offline-sync.md), thêm server trả lời quanh mốc 700 ms, mạng chập chờn, tắt app khi đang gửi, giờ máy POS lệch, hàng đợi đầy 50.000 lượt, QR chụp lại quá 90 giây, thẻ quẹt trên hai xe. Nghiệm thu đủ tiêu chí của [dynamic-qr](../../docs/04-functions/dynamic-qr.md) và [device-enrollment](../../docs/04-functions/device-enrollment.md) với app và server thật.
- **E2E Web Admin (Playwright):** đăng nhập từng vai trò, menu đúng quyền; tạo nhân viên → phân ca; nhập tiền thực nhận → báo lệch → xử lý; đóng ca cưỡng bức khi POS hỏng → nộp tiền → mở ca mới → máy cũ sống lại gửi nốt lượt; tạo Quản lý Trung tâm chờ Admin thứ hai; khóa khẩn cấp, thu hồi máy; duyệt nhiều máy mới, từ chối, duyệt khẩn cấp; mở khóa thẻ kèm kết luận.
- **E2E App Hành khách & POS (Maestro + thử tay trên máy thật):** Hành khách đăng nhập, nạp tiền, mở QR, thấy lượt trong lịch sử; POS mở ca → quét Xanh/Đỏ/Vàng → tắt mạng quét tiếp → bật mạng → kết ca. Thử tay trên điện thoại thật: tốc độ quét QR, đọc màn hình ngoài nắng, chữ to 130%. Chạm thẻ NFC thật ghi "chưa chạy, chưa có thiết bị".
- Xong khi: mọi ca tự động xanh, kết quả thử tay trên 2 máy thật ghi vào handoff.
