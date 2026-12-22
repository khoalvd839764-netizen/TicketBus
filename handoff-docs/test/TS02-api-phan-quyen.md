# TS02 · Hợp đồng API và phân quyền

Thuộc: P03–P06 · Cần trước: FE02, BE01 · Quy tắc chung: [README](README.md)

- So phản hồi thật với hợp đồng trong [06-api](../../docs/06-api/README.md); bản giả lập của frontend cũng phải qua cùng bộ này.
- Phân quyền: mọi vai trò × endpoint theo [03-rbac](../../docs/03-rbac/README.md), gồm cả truy cập chéo đơn vị vận tải (phải trả 404, thử cả file Excel và ảnh), tự thao tác trên tài khoản của mình, gọi khi chưa đăng nhập, và tra cứu khách ở quầy không có lý do. Mỗi ô trống trong ma trận là một ca phải bị từ chối; API mới không khai báo quyền thì test đỏ.
- Khóa tài khoản, đăng xuất từ xa có hiệu lực ở yêu cầu kế tiếp; số điện thoại khách bị che trong phản hồi và file Excel; tài khoản database của backend không sửa, xóa được lượt đi, sổ cái, nhật ký.
- Máy chờ duyệt, bị từ chối, đã thu hồi gọi API soát vé và API quầy đều bị từ chối.
- Tài khoản database: backend không tự cấp thêm quyền được; tài khoản báo cáo không ghi được và không đọc được bảng phiên, OTP. Gọi hàm báo cáo thiếu phạm vi thì báo lỗi.
- Mỗi mốc có API mới thì chạy lại cả bộ.
- Chạy được sớm với bản giả lập, không phải chờ hết backend.
