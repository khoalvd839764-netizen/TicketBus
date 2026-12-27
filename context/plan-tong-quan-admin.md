# Kế hoạch nâng cấp Web Admin cho vai trò Admin: Chờ duyệt, Tổng quan, Báo cáo (đã làm, chờ review)
Ngày: 2026-12-27 · Gói: P10 · Người dùng đã đồng ý hướng; **không lấy khung Figma AA1 làm chuẩn** cho trang Tổng quan.

Mục tiêu: mở trang là biết việc cần xử lý, rồi mới tới số liệu. Vai trò Admin: [đặc tả mục 3](../docs/00-dac-ta-tong-quan.md), [03-rbac](../docs/03-rbac/README.md).

## Thứ tự cả đợt
1. Nền chung: API `attention` (cả mock) và K1, vì C6 và khối "Cần xử lý" đều cần.
2. Trang Chờ duyệt (C1–C6).
3. Tổng quan và Báo cáo: các bước 1–5 bên dưới, kèm R1–R5.
4. K2, K3.

Kết quả và phần còn lại: [handoff](handoffs/2026-12-27-nang-cap-web-admin.md).

## Tổng quan: bố cục mới (trên xuống)
1. **Cần xử lý:** 5 ô. Ô bằng 0 thì mờ đi, không ẩn, để vị trí không nhảy.
   | Ô | Nội dung | Bấm vào |
   |---|---|---|
   | Báo động SOS | Số đang mở; lớn hơn 0 thì màu đỏ | `/admin/sos` |
   | Chờ duyệt | Số yêu cầu, ngày hiệu lực gần nhất, số đã quá ngày hiệu lực | `/admin/change-requests` |
   | Tài khoản chờ xác nhận | Số tài khoản, đề nghị đổi số chờ Admin thứ hai; **không** tính cái do chính mình tạo hoặc đề nghị | `/admin/users` |
   | Ca lệch tiền | Số ca chưa xử lý | Báo cáo, tab Đối soát tiền |
   | Lượt nghi vấn | Số đang mở | Không có link: Admin không có màn này |
2. **Hôm nay:** doanh thu, lượt khách, lượt mất mạng, giờ cập nhật, nút tải lại. "Nợ chưa thu" tách riêng, ghi "cộng dồn đến nay".
3. **Lượt khách theo giờ:** giữ biểu đồ hiện có.
4. **Hai bảng:** theo đơn vị; theo tuyến (5 tuyến nhiều lượt nhất, lượt, doanh thu, độ đông). Bấm dòng thì mở báo cáo doanh thu đúng cách nhóm.

Giữ trống đồng nhưng thu thấp thẻ xanh; khung hẹp thì ẩn hình để không đè chữ.

## Các bước
### 1. Docs
- `docs/06-api/moc-1.md`: trường mới của `dashboard`, endpoint `attention`.
- `docs/07-ui-ux/README.md`: ghi trang này khác AA1 và lý do.

### 2. Backend `reporting`
- `GET /api/v1/admin/dashboard`, thêm:
  - `as_of`: giờ server tính số liệu.
  - `compare`: phần thu qua ví hôm nay và cùng thứ tuần trước, **cả hai tính tới cùng giờ**. Giữ `revenue_prev_week` để không vỡ client cũ.
  - `top_routes`: tối đa 5 tuyến, chỉ trả khi phạm vi toàn hệ thống; kèm mức độ đông.
- `GET /api/v1/admin/dashboard/attention`, chỉ `ADMIN`: số SOS mở, yêu cầu chờ duyệt (tổng, ngày hiệu lực gần nhất, số quá hạn), tài khoản và đề nghị đổi số chờ người đang đăng nhập xác nhận, ca lệch, lượt nghi vấn. Tách riêng vì web hỏi lại mỗi 30 giây, không nên chạy lại truy vấn doanh thu.
- Độ đông lấy bằng một truy vấn gộp, không gọi `get_route_crowding` từng tuyến. `reporting` không import `route_crowding` (NFR16).
- Không cần migration: `tb_report` đã đọc được mọi bảng liên quan.

### 3. `packages/api-client`
- Kiểu dữ liệu, hàm gọi, mock cho hai phần trên. Mock có đủ giờ trong ngày để xem được biểu đồ.

### 4. Web Admin
- Tách `AdminDashboard` khỏi `DashboardPage.tsx` thành file riêng; không đổi trang của Trung tâm và đơn vị.
- Số chờ duyệt và SOS hiện thêm trên menu bên trái, dùng chung một lần hỏi `attention`; tab bị ẩn thì ngừng hỏi.
- `ReportsPage` nhận tab và cách nhóm từ URL để bấm từ Tổng quan vào đúng chỗ.
- `attention` lỗi thì chỉ khối đó báo lỗi, phần số liệu vẫn hiện.
- Ô bấm được là nút hoặc link thật, dùng được bàn phím; trạng thái có chữ, không chỉ có màu.

### 5. Kiểm
- Backend: quyền của `attention`; so sánh cùng giờ; số quá hạn; `top_routes` không lộ vé lẻ của ca chưa nhận tiền; Quản lý đơn vị không nhận `top_routes`.
- Web: test hành vi, typecheck, lint; xem trên trình duyệt ở 1440, 1024 và 390 px, với dữ liệu trống, có SOS, và lỗi mạng.
- Chờ duyệt: đủ mọi loại yêu cầu, đủ các dạng `COMPANY`, yêu cầu quá hạn, bấm đúp nút duyệt.
- Chạy thử với backend thật, không chỉ mock.

## Trang Chờ duyệt (làm ngay sau nền chung)
Thấy khi đọc code, chưa bấm thử. Sửa ở `ChangeRequestsPage.tsx`, `ChangeRequestDetailPage.tsx` (`buildComparisonRows` dùng chung hai màn).

| # | Vấn đề | Cách sửa |
|---|---|---|
| C1 | Yêu cầu `COMPANY` không đủ thông tin để duyệt: `route_transfer:*` và `company:*:terminate` chỉ hiện mã kỹ thuật; hồ sơ mới, hợp đồng thêm không hiện tuyến được giao | So sánh riêng cho từng loại: hồ sơ mới, thêm hợp đồng, chuyển tuyến (tuyến, đơn vị cũ → mới, ngày bàn giao, hạn hợp đồng), mở lại, chấm dứt. `after` chỉ có mã, nên server trả kèm tên tuyến, tên đơn vị; tiêu đề cũng ghi rõ loại |
| C2 | Bấm một lần là duyệt; duyệt xong, yêu cầu kế tiếp hiện ngay dưới con trỏ | Hộp xác nhận nêu rõ nội dung và lúc có hiệu lực; xong thì giữ kết quả trên màn, người dùng tự chuyển sang yêu cầu sau |
| C3 | Khung duyệt nhanh thiếu số quyết định, tuyến bị ảnh hưởng (`affected_routes` chỉ có ở API chi tiết) | Chọn yêu cầu thì gọi API chi tiết; chưa tải xong thì chưa cho duyệt |
| C4 | Nút "Duyệt & áp dụng" sai nghĩa khi ngày hiệu lực ở tương lai | "Duyệt, áp dụng từ dd/mm" như màn chi tiết; loại áp dụng ngay thì ghi rõ "áp dụng ngay" |
| C5 | Quá ngày hiệu lực vẫn cho bấm duyệt rồi mới báo lỗi | Gắn nhãn "Quá hạn", khóa nút duyệt kèm lý do, vẫn cho từ chối. Cùng điều kiện với server: hiệu lực từ hôm nay trở về trước; không áp cho `REFUND`, `COMPANY`, `PAYEE` |
| C6 | "Chờ duyệt (n)" chỉ đếm số dòng đã tải | Lấy tổng từ `attention` |

## Trang khác
| # | Vấn đề | Cách sửa |
|---|---|---|
| K1 | Mock chặn `ADMIN` xem SOS, trong khi backend và docs cho xem. Đã thấy trên trình duyệt | Mock cho `ADMIN` xem hai API danh sách, vẫn chặn nhận và đóng |
| K2 | Trang SOS tràn ngang khi khung hẹp (đã thấy) | Hàng lọc loại tự xuống dòng hoặc cuộn trong khung |
| K3 | Nhật ký hiện mã thô (`CHANGE_REQUEST_SUBMIT`); cột "Kết quả" lại ghi loại đối tượng | Nhãn tiếng Việt cho hành động và đối tượng, mã lạ thì hiện nguyên mã; đổi tên cột; mở dòng xem trước/sau |

## Trang Báo cáo (làm cùng đợt)
Các lỗi R1–R4 thấy khi đọc code, **chưa chạy thử**: viết test tái hiện trước rồi mới sửa. Trang dùng chung cho Admin, Trung tâm và Quản lý đơn vị nên phải kiểm cả ba vai.

| # | Vấn đề | Cách sửa |
|---|---|---|
| R1 (làm trước) | `reports/offline-sync` đếm cả vé lẻ của ca chưa nhận tiền, trái [moc-1](../docs/06-api/moc-1.md); Quản lý đơn vị xem được | Lọc giống `query_offline_rows`: chỉ lượt lên hợp lệ, bỏ vé lẻ của ca chưa nhận tiền. Tỷ lệ khi đó khớp với tab Doanh thu |
| R2 | `reports/schedule-adherence` tính chuyến chưa tới giờ là "Bỏ chuyến" | Chỉ kết luận bỏ chuyến khi đã qua giờ chạy cộng `TRIP_MATCH_MINUTES`; chuyến chưa tới hạn không vào mẫu số |
| R3 | Ô "Nhóm theo" vẫn hiện ở tab Đúng lịch, Mất mạng dù không có tác dụng | Ẩn ở hai tab đó |
| R4 | Nút "Xuất Excel" ở hai tab đó tải về CSV | Xuất `.xlsx` từ server như các tab khác |
| R5 | Đặc tả mục báo cáo cần tiền nạp, cọc thẻ thu hộ; đã có `reports/counter-collections`, web chưa có màn | Thêm tab "Thu hộ tại quầy", hàm gọi và mock ở `api-client` |

Thứ tự: R1, R2 cùng bước 2 (backend); R4 phần server cũng ở bước 2; R3, R4, R5 phần web ở bước 4, chung lúc cho `ReportsPage` nhận tab từ URL.

## Ràng buộc dễ sai
- **So sánh doanh thu không dùng tổng doanh thu.** Tiền mặt chỉ được cộng sau khi nhận tiền ca, nên hôm nay luôn thiếu so với tuần trước dù cắt cùng giờ. Vì vậy chỉ so phần thu qua ví và ghi rõ trên nhãn.
- **Chỉ trả mức độ đông** (Vắng, Vừa, Đông), không trả số khách trên xe: `trip_occupancy` có thể gồm khách vé lẻ, làm suy ngược ra số phải nộp ([moc-1](../docs/06-api/moc-1.md)).
- Yêu cầu quá ngày hiệu lực thì không duyệt được nữa ([change-approval](../docs/04-functions/change-approval.md)), nên phải tách khỏi số "còn duyệt được".
- Admin chỉ xem SOS, ca lệch, nghi vấn; không thêm nút xử lý.
- Web Admin đang có nhiều sửa đổi chưa commit, gồm cả `DashboardPage.tsx`: làm tiếp trên đó, không khôi phục về bản cũ.

## Lỗi có sẵn, liên quan độ đông
`get_route_crowding` lệch với [route-map-crowding](../docs/04-functions/route-map-crowding.md): đúng 75% đang tính là Đông (docs: Vừa); số ghế dự phòng trong code là 45 (docs: 50). Sửa theo docs ở bước 2, nếu không hai nơi sẽ hiện khác nhau.

## Để sau
- Xu hướng 7 ngày: cần truy vấn theo ngày và đo lại tốc độ.
- Báo cáo doanh thu theo ngày, loại vé, nhóm đối tượng; bản đồ điểm sóng yếu (đặc tả có yêu cầu, chưa có API).
