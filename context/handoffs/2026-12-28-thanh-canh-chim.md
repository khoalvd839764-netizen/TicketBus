# Thanh cánh chim và sửa bất tiện App Hành khách (P07, P02)

## Đã xong, chờ người dùng thử (chưa commit)
- Thanh dưới kiểu cánh chim: quy tắc ở [ui-ux](../../docs/07-ui-ux/README.md) mục App Hành khách.
- Màn Tuyến: tìm không dấu, tìm theo tên trạm, xếp gần khách từ mọi tuyến; dùng API mới `GET /passenger/public/stops` ([moc-2-3](../../docs/06-api/moc-2-3.md)).
- Màn đăng nhập và mở app kiểu cánh chim: quy tắc ở ui-ux mục Màn chờ và mục Logo. Đã quay phim từng nhịp trên máy ảo, thử gõ khi hoạt ảnh đang chạy, báo lỗi, máy 360×640.
- Phản ánh, Khiếu nại, Tài khoản, Thông báo, Thẻ NFC: chọn loại rõ hơn, menu lên trên, trạng thái rỗng có hướng dẫn.
- Kiểm: app 83, api-client 82, `test_public_stops` pass; typecheck, lint sạch; đã xem trên máy ảo (cả chữ to 1,3). Chưa chạy trọn bộ test backend.

## Quyết định
- Gzip chỉ bật cho `/api/v1/passenger/public/` (tránh BREACH với API có phiên). Danh sách trạm 588 KB, nén còn 133 KB, app lưu 24 giờ.
- 4 nút tròn ở Trang chủ trùng 2 tab nhưng giữ nguyên, vì người dùng đã chốt trước đó.

- Mở app khi đã đăng nhập chỉ chạy bản ngắn, không chạy trọn logo động: khách hay mở app lúc đứng ở cửa xe.

## Rủi ro
- APK release của App Hành khách trong `mobile/passenger/android` vẫn trỏ IP LAN cũ và chưa có các thay đổi này; build lại trước khi cài lên điện thoại.
- Một lần ngay sau khi cài đè, app hiện nền trống (log có hai dòng `Running "main"`); mở lại thì hết, chưa rõ nguyên nhân.
- Chưa thử: nhịp đèn khi mạng chậm, máy bật giảm chuyển động, máy tính bảng, điện thoại thật cấu hình thấp.
- Database demo có thêm một khách thử số 0912000321 (chưa xác minh, số dư 0đ).
