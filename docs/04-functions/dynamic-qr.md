# QR động ký trên thiết bị (`dynamic-qr`)

Tính năng: F3 · Gói: P03, P07 (POS kiểm: P08) · Trạng thái: đặc tả đã viết (2026-12-20).

Cơ chế khóa và chữ ký: [đặc tả 8.1](../00-dac-ta-tong-quan.md), [security](../08-security/README.md). Vì sao QR phải ký dù POS offline chỉ ghi nhận: [online-offline.md – Ghi nhận khi offline](../00-architecture/online-offline.md).

## Đăng ký thiết bị
1. Khách đăng nhập bằng OTP (không cần eKYC, [đặc tả mục 4](../00-dac-ta-tong-quan.md)). App sinh cặp khóa ECDSA P-256 trong Android Keystore; khóa riêng không rời máy.
2. App gửi khóa công khai lên server; server cấp **chứng chỉ thiết bị**: (user ID, khóa công khai thiết bị, hạn), ký bằng khóa server.
3. Mỗi tài khoản một thiết bị hoạt động; đổi máy thì chứng chỉ cũ bị thu hồi (đưa vào danh sách thu hồi tải xuống POS).

## Nội dung QR
- Chứng chỉ thiết bị.
- Timestamp + nonce, ký bằng khóa riêng thiết bị.
- Mã hóa CBOR rồi Base45 (như chứng nhận COVID số của EU) để QR nhỏ.
- Ước tính khoảng 200 byte → QR khoảng phiên bản 10, mức sửa lỗi M. TODO: đo tốc độ quét trên máy POS demo.

## Luồng trên app
- Mở màn QR thì tự tăng sáng tối đa, rời màn thì trả về mức cũ; mã vẽ to, nền trắng, đủ lề.
- Mở màn hình QR → sinh QR mới mỗi 30 giây (chỉ tiêu 30–60 giây), không cần mạng.

## POS kiểm (cả khi offline)
1. Chứng chỉ thiết bị do server ký, còn hạn, không trong danh sách thu hồi.
2. Chữ ký thiết bị trên timestamp đúng.
3. Timestamp lệch giờ POS (đã chỉnh) không quá 90 giây; quá → Đỏ "Mã hết hạn, mở lại QR".
4. Tài khoản/thiết bị không trong blacklist.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Chụp màn hình QR gửi người khác | Hết hiệu lực sau 90 giây; trong 90 giây, mọi lượt dùng QR đều trừ vào chủ tài khoản, server đánh dấu nghi vấn |
| Đồng hồ điện thoại sai | Timestamp lệch quá 90 giây → Đỏ; app nhắc bật giờ tự động |
| Điện thoại bị root, lộ khóa | Thu hồi chứng chỉ thiết bị; lượt dùng khóa lộ vẫn trừ vào tài khoản đó |

## Tiêu chí nghiệm thu
- Tắt mạng cả điện thoại và POS: QR vẫn sinh, POS vẫn Xanh "Đã ghi nhận"; bật mạng thì server trừ tiền.
- QR chụp lại sau 90 giây bị Đỏ.
- Đổi máy: QR từ máy cũ bị Đỏ sau khi POS tải danh sách thu hồi.
