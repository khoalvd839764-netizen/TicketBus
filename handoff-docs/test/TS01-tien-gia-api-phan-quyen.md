# TS01 · Kiểm thử tiền, giá, hợp đồng API và phân quyền

Thuộc: P03–P06 · Cần trước: FE01, BE02 · Quy tắc chung: [README](README.md)

- Bộ test lớn dần theo mốc, mỗi gói backend xong thì thêm ca của gói đó. Ca chưa có API ghi "chưa chạy", không tính là đạt hay hỏng:

| Lúc | Ca phải xanh |
|---|---|
| Xong gói này (sau BE02) | Tiền, giá cơ bản, trừ tiền đồng thời; đăng nhập, phiên, thiết bị, tài khoản database; hợp đồng và quyền của API đã có |
| Trước TS03 | Thêm soát vé và máy chưa duyệt (BE03), lượt offline về sau ngày đổi giá (BE04), báo cáo thiếu phạm vi, file Excel (BE05) |
| Trong TS04 | Thêm mọi API mốc 2, ảnh giấy tờ |
| Trong TS05 | Thêm API App Quầy, đầu đọc, App Nhân viên; tra cứu thiếu lý do |

- Tiền và giá: từng bước giá, làm tròn xuống 1.000đ, bảng giá đổi giữa hai ngày, lượt offline đi trước ngày đổi giá nhưng về sau, thiếu tiền, nợ rồi nạp; trừ tiền đồng thời nhiều lượt cùng một ví, tổng sổ cái luôn khớp số dư.
- Hợp đồng API: so phản hồi thật với hợp đồng trong [06-api](../../docs/06-api/README.md); bản giả lập của frontend cũng phải qua cùng bộ này.
- Phân quyền nhiều lớp: mọi vai trò × endpoint theo [03-rbac](../../docs/03-rbac/README.md), gồm truy cập chéo đơn vị trả 404 (cả Excel và ảnh), tự thao tác, gọi khi chưa đăng nhập, tra cứu ở quầy thiếu lý do; API mới chưa khai báo quyền thì test đỏ.
- Bảo mật phiên, thiết bị & DB: khóa tài khoản và đăng xuất từ xa có hiệu lực ngay ở yêu cầu kế tiếp; SĐT khách bị che trong phản hồi và Excel; máy chờ duyệt/từ chối/thu hồi gọi API soát vé hoặc quầy bị từ chối; tài khoản database `backend` không sửa/xóa được `ScanLogs`, `WalletTransactions`, `AuditLogs` và không tự cấp quyền; tài khoản `báo cáo` không ghi được và không đọc được bảng phiên, OTP; gọi hàm báo cáo thiếu phạm vi thì báo lỗi.
- Xong khi: mọi ca ở dòng đầu bảng xanh; danh sách ca "chưa chạy" ghi rõ chờ gói nào.
