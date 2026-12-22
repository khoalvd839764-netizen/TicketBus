# BE02 · Chứng chỉ thiết bị và QR động

Thuộc: P03 · Cần trước: BE01 · Quy tắc chung: [README](README.md)

- Làm: cấp, thu hồi chứng chỉ cho điện thoại khách ([dynamic-qr](../../docs/04-functions/dynamic-qr.md)) và máy POS ([device-enrollment](../../docs/04-functions/device-enrollment.md)); danh sách thu hồi cho POS tải; cấp khóa HMAC cho POS; danh sách máy, duyệt hoặc từ chối máy mới, duyệt khẩn cấp (AF6, AF8, AE1). Máy đầu tiên của nhân viên đòi có ca hôm nay, nên kiểm trọn luồng này sau [BE06](BE06-ca-chuyen.md).
- [dynamic-qr](../../docs/04-functions/dynamic-qr.md) đòi khách đã eKYC: mốc 1 dùng tài khoản mẫu đã xác thực, luồng eKYC ở [BE12](BE12-uu-dai-tre-em.md).
- Token, chứng chỉ, khóa HMAC chỉ cấp sau khi máy được duyệt.
- Xong khi: đạt tiêu chí nghiệm thu của hai file trên. Kiểm chữ ký tạo từ điện thoại thật, không chỉ từ code test.
