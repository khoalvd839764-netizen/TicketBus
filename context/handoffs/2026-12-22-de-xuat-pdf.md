## PDF đề xuất mới
- Ngày: 2026-12-22 · Gói: P11, P12 · Trạng thái: chờ góp ý

### Kết quả
- `TicketBus-De-xuat-2026-12-22.pdf`, 20 trang A4 ngang; người dùng đã chuyển ra `~/Downloads/`, chạy script thì dựng lại vào `docs/`. Lệnh dựng: `context/INDEX.md`.
- Nội dung và danh sách màn nằm trong biến `SCREENS`, `ROLES`, `MENUS`, `ACCESS` của script; số trang mục lục tự tính.

### Cần biết khi sửa
- Ảnh màn là bản chụp từ Figma ngày 2026-12-22; Figma đổi thì phải xuất lại vào `docs/src/de-xuat-2026-12-22/man-hinh/`.
- Xuất nhanh: `download_assets` cả section ở scale 3 (điện thoại) hoặc 2 (tablet) rồi cắt theo tọa độ khung, cộng lề 40px. Section Web Admin nay quá rộng, Figma tự thu nhỏ, phải xuất từng khung. `get_screenshot` không phóng to quá 1x.
- Máy chưa có font Saira nên số trong phần chữ của PDF dùng Be Vietnam Pro.

### Còn lại, câu hỏi mở
- Giữ hay xóa `docs/TicketBus-De-xuat.pdf` và script cũ: người dùng quyết.
- Màn U2 trong PDF còn tuyến 19 của Đơn vị B; trên Figma đã sửa.

## Phân biệt vai trò trên Web Admin
- Ngày: 2026-12-22 · Gói: P12, P10 · Trạng thái: chờ góp ý

### Kết quả
- Quy tắc: `docs/07-ui-ux/README.md` mục "Giao diện hiện hành". Người dùng yêu cầu phân biệt rõ vai trò và mỗi mục menu phải có giao diện đầy đủ.
- 12 khung mới: AA7, AA8 (Admin); AB5 đến AB9, AC5 (Trung tâm); AD7, AD8, AE4, AE5 (đơn vị).
- Bản trước khi sửa: Version history của Figma, "Trước khi phân biệt vai trò Web Admin".

### Còn lại, rủi ro
- Theo yêu cầu "tab nào có gì bên trong cũng phải vẽ", đã thêm 45 khung: AA9 đến AA17, AB10 đến AB20, AC6 đến AC16, AD9 đến AD12, AE6 đến AE13, AF7, AF8.
- Prototype: đã kiểm bằng script, cả 82 khung tới được từ 4 trang đầu; chưa bấm thử bằng Present.
- PDF đề xuất còn theo bản 41 khung Web Admin, người dùng bảo làm sau. Dự kiến: mỗi vai trò minh họa đủ các tab (Admin 5, Trung tâm 10, Quản lý đơn vị 9, IT 3).
- Id 4 khu: Admin `123:5055`, Quản lý Trung tâm `123:5078`, Quản lý đơn vị `123:5125`, IT đơn vị `123:5164` (section cũ `84:3015` đã bỏ). Lấy ảnh cả khu bằng `get_screenshot` với `maxDimension` lớn (tới 1x), `download_assets` thì bị thu nhỏ.
- Tỷ lệ mất mạng tháng 12 của Đơn vị A đổi 1,7% thành 1,6% ở AA7, AC5, AE3 cho khớp tổng các tuyến. Ảnh AE3 trong PDF còn số cũ.
- Người dùng cho xóa mục chỉ xem mà vai trò không làm gì: Quản lý đơn vị bỏ Lịch chạy (AD8, AD11, AD12) và Lượt nghi vấn (AE4), đã sửa RBAC. Lấy lại từ Version history, bản "Web Admin đủ tab con". Còn chờ người dùng quyết: mục "Đơn vị vận tải" chỉ xem của Quản lý Trung tâm (AB6 đến AB9, AB13 đến AB20).
- PDF: người dùng bảo giữ nguyên tới khi duyệt xong Figma. Khi làm lại: chia theo vai trò, bỏ bảng "Khóa" ở trang 6, chỉ nêu màn mỗi vai trò dùng.

## App Nhân viên theo vai trò
- Ngày: 2026-12-22 · Gói: P12, P13 · Trạng thái: chờ người dùng duyệt
- Quy tắc hiển thị: `docs/07-ui-ux/README.md`. Thêm 22 khung: R6 đến R12, S4 đến S6, T6 đến T12, TA5 đến TA9.
- Đề xuất khi thiết kế, chưa có trong đặc tả: thu ngân thấy "Nhận ca từ" và "Bàn giao cho"; người kiêm vai trò thì app đổi kiểu theo vai trò của ca.
- Prototype đã kiểm bằng script, chưa bấm thử bằng Present. Ở khu Kiêm hai vai trò, Báo lỗi, Thông báo và Đổi mật khẩu không có đích riêng.
- PDF còn 17 khung App Nhân viên theo bản cũ.

## Đăng nhập và phiên theo đơn vị
- Ngày: 2026-12-22 · Gói: P12, P03 · Trạng thái: chờ người dùng duyệt
- Quy tắc đề xuất: `docs/08-security/README.md` mục "Đăng nhập và phiên theo đơn vị". Duyệt xong thì chuyển sang "Đã chốt" và thêm quyền xem, đăng xuất phiên vào `docs/03-rbac/README.md`.
- Khung mới: AG1 đến AG11, AF9, AA18 (web); A5 (POS); U5, U6 (Quầy); R13 đến R15 (Nhân viên).
- Chưa có trong đặc tả lẫn bản vẽ: màn Admin tạo đơn vị vận tải mới.
