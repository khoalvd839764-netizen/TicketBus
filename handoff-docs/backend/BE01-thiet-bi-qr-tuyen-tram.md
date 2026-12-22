# BE01 · Chứng chỉ thiết bị, QR động và tuyến/trạm

Thuộc: P03, P06 · Cần trước: BE00 · Quy tắc chung: [README](README.md)

- Chứng chỉ thiết bị & QR động (`identity`): cấp/thu hồi chứng chỉ cho điện thoại khách ([dynamic-qr](../../docs/04-functions/dynamic-qr.md)) và máy POS ([device-enrollment](../../docs/04-functions/device-enrollment.md)); danh sách thu hồi cho POS tải; cấp khóa HMAC cho POS; danh sách máy, duyệt/từ chối máy mới, duyệt khẩn cấp (AF6, AF8, AE1). Token, chứng chỉ, khóa HMAC chỉ cấp sau khi máy được duyệt. Khách chỉ cần đăng nhập OTP là được cấp chứng chỉ, không cần eKYC; kiểm trọn luồng "máy đầu tiên đòi có ca hôm nay" sau [BE03](BE03-ca-chuyen-quet-online.md).
- Tuyến và trạm (`route_crowding`): API danh sách tuyến, trạm theo chiều, giá vé niêm yết từ `data/processed/routes.json`; công khai không cần đăng nhập, giới hạn số lần gọi ở nginx. Độ đông ở [BE09](BE09-lich-chay-dieu-do-ho-tro-do-dong.md).
- Xong khi: server kiểm đúng chữ ký do bản thử Keystore ở [FE00](../frontend/FE00-khung-token-spike-keystore.md) tạo trên điện thoại thật; cấp, duyệt, từ chối, thu hồi chạy đúng qua API; máy chưa duyệt không nhận được token. Tiêu chí đầy đủ của `dynamic-qr`, `device-enrollment` nghiệm thu ở [FE05](../frontend/FE05-khoa-thiet-bi-qr-that.md) và [TS02](../test/TS02-offline-va-e2e-moc-1.md); 5 tuyến demo trả đúng thứ tự trạm cả hai chiều.
