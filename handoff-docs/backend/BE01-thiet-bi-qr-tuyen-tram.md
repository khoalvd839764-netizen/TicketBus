# BE01 · Chứng chỉ thiết bị, QR động và tuyến/trạm

Thuộc: P03, P06 · Cần trước: BE00 · Quy tắc chung: [README](README.md)

- Chứng chỉ thiết bị & QR động (`identity`): cấp/thu hồi chứng chỉ cho điện thoại khách ([dynamic-qr](../../docs/04-functions/dynamic-qr.md)) và máy POS ([device-enrollment](../../docs/04-functions/device-enrollment.md)); danh sách thu hồi cho POS tải; cấp khóa HMAC cho POS; danh sách máy, duyệt/từ chối máy mới, duyệt khẩn cấp (AF6, AF8, AE1). Token, chứng chỉ, khóa HMAC chỉ cấp sau khi máy được duyệt. Mốc 1 dùng tài khoản mẫu đã eKYC (`DB01`); kiểm trọn luồng "máy đầu tiên đòi có ca hôm nay" sau [BE03](BE03-ca-chuyen-quet-online.md).
- Tuyến và trạm (`route_crowding`): API danh sách tuyến, trạm theo chiều, giá vé niêm yết từ `data/processed/routes.json`; công khai không cần đăng nhập, giới hạn số lần gọi ở nginx. Độ đông ở [BE09](BE09-lich-chay-dieu-do-ho-tro-do-dong.md).
- Xong khi: đạt tiêu chí nghiệm thu của `dynamic-qr` và `device-enrollment` (kiểm chữ ký tạo từ điện thoại thật); 5 tuyến demo trả đúng thứ tự trạm cả hai chiều.
