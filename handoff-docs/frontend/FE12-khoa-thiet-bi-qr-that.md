# FE12 · Khóa thiết bị và mã QR ký thật

Thuộc: P07, P08 · Cần trước: FE03, FE05, BE02 · Quy tắc chung: [README](README.md)

- Phần dùng chung cho app: sinh khóa ECDSA P-256 trong Android Keystore, gửi khóa công khai, giữ chứng chỉ, ký và kiểm chữ ký.
- App Hành khách: thay QR giả lập ở H2 bằng QR ký tại chỗ, chạy khi mất mạng; đổi máy (G4) thu hồi máy cũ ([dynamic-qr](../../docs/04-functions/dynamic-qr.md)).
- POS: máy mới sinh khóa, chờ duyệt rồi nhận chứng chỉ ([device-enrollment](../../docs/04-functions/device-enrollment.md)); kiểm QR bằng khóa công khai và danh sách thu hồi đã tải; giữ khóa HMAC trong `expo-secure-store`.
- NFC: viết code đọc mã thẻ thật (`react-native-nfc-manager`) sau cùng một giao diện với nút giả lập, để FE10, FE13 dùng lại. **Chỉ viết code, chưa có thiết bị để thử** ([đặc tả 8.4](../../docs/00-dac-ta-tong-quan.md)); máy không có NFC thì app vẫn chạy, chỉ còn nút giả lập.
- Khi đo tốc độ quét, thử luôn `react-native-vision-camera` có báo được vị trí mã **chưa đọc được** không, và có tự phóng to được không. Được thì làm mức đầy đủ của "Hướng dẫn đưa mã vào camera" ([scan-ticket](../../docs/04-functions/scan-ticket.md)) cho POS; không thì giữ mức cơ bản. Ghi kết quả vào handoff.
- Cần bản build riêng (development build), không chạy trên Expo Go. **Làm thử sớm phần ký trong Keystore**: thư viện không ký được bằng khóa nằm trong Keystore thì phải viết native module, ảnh hưởng cả gói.
- Xong khi: đạt tiêu chí nghiệm thu của hai file trên, trên hai điện thoại thật; NFC chỉ cần build sạch và nút giả lập chạy, ghi "chưa kiểm thử" vào handoff; đo tốc độ quét QR thật và ghi vào `docs/00-architecture/online-offline.md` mục "Còn mở".
