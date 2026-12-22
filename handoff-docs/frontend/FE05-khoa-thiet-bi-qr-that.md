# FE05 · Khóa thiết bị, mã QR ký thật và code NFC

Thuộc: P07, P08 · Cần trước: FE02, FE04, BE01 · Quy tắc chung: [README](README.md)

- Áp kết quả thử nghiệm Keystore từ [FE00](FE00-khung-token-spike-keystore.md) thành phần dùng chung cho app: sinh khóa ECDSA P-256 trong Android Keystore, gửi khóa công khai, giữ chứng chỉ, ký và kiểm chữ ký.
- App Hành khách: thay QR giả lập ở H2 bằng QR ký tại chỗ (CBOR + Base45), chạy khi mất mạng; đổi máy (G4) thu hồi máy cũ ([dynamic-qr](../../docs/04-functions/dynamic-qr.md)).
- POS: máy mới sinh khóa, chờ duyệt rồi nhận chứng chỉ ([device-enrollment](../../docs/04-functions/device-enrollment.md)); kiểm QR bằng khóa công khai và danh sách thu hồi đã tải; giữ khóa HMAC trong `expo-secure-store`.
- NFC: viết code đọc mã thẻ thật (`react-native-nfc-manager`) sau cùng giao diện với nút giả lập, để [FE11](FE11-app-quay-dau-doc.md) dùng lại. **Chỉ viết code, chưa có thiết bị để thử** ([đặc tả 8.4](../../docs/00-dac-ta-tong-quan.md)); máy không có NFC vẫn chạy bình thường với nút giả lập.
- Khi đo tốc độ quét, thử luôn `react-native-vision-camera` có báo được vị trí mã **chưa đọc được** và tự phóng to không: được thì làm mức đầy đủ của "Hướng dẫn đưa mã vào camera" ([scan-ticket](../../docs/04-functions/scan-ticket.md)); không thì giữ mức cơ bản và ghi kết quả vào handoff.
- Xong khi: đạt tiêu chí nghiệm thu của `dynamic-qr` và `device-enrollment` trên hai điện thoại thật; NFC build sạch và nút giả lập chạy (ghi "chưa kiểm thử" vào handoff); đo tốc độ quét QR thật và cập nhật `docs/00-architecture/online-offline.md` mục "Còn mở".
