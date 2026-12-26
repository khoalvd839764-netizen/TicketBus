## POS bị thu hồi thì đăng xuất ngay
- Ngày: 2026-12-24 · Gói: P05 · Công cụ: AI · Trạng thái: xong, chưa commit

### Kết quả
Vòng hỏi phiên 5 giây trong `mobile/pos/src/lib/api.tsx`; quy tắc: [device-enrollment](../../docs/04-functions/device-enrollment.md).

### Kiểm tra
POS typecheck đạt, test 98/98. APK release mới (18:50) đã cài đè trên máy tính bảng `8de80af3`; máy ảo vẫn bản cũ. Thử trên máy tính bảng: thu hồi phiên (sửa thẳng database dev), app đứng yên tự về màn đăng nhập trong dưới 8 giây. Nhánh thu hồi máy (`403`) chưa thử bằng bản mới.
- Máy tính bảng đã đăng ký lại thành `POS-BY3` (`POS-TS06` đã thu hồi).
- Build cần `ANDROID_HOME=$HOME/Android/Sdk`.

### Còn lại, rủi ro, câu hỏi mở
- Máy mất mạng vẫn không biết bị thu hồi cho tới khi có mạng.
- App Quầy chưa rà cùng lỗi này.
