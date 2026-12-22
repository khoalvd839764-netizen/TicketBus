# TS05 · Luồng liên app và nghiệm thu Mốc 3

Thuộc: P07–P11, P13 · Cần trước: TS04, FE11, FE12, BE11, BE12 · Quy tắc chung: [README](README.md)

- Tuyến theo số trạm: lên ở POS → quẹt đầu đọc cửa ra → hoàn chênh → lịch sử; thử cả khi khách đã bấm trên app trước.
- Tiền ca: POS kết ca → quầy nhận → lệch → Quản lý đơn vị xử lý → báo cáo.
- Thẻ: phát hành → quẹt ở POS → báo mất → POS báo Đỏ → làm thẻ mới đủ số dư → trả thẻ, tiền mặt khớp ca quầy; thử trả thẻ có số dư vượt quỹ ca hoặc vượt hạn mức: quầy chi phần trong mức, ví còn đúng phần giữ lại. Đổi người giữa chuyến: công không tính hai lần.
- Tra cứu ở quầy: thiếu lý do, tự mở tài khoản mình, sai đơn vị đều bị từ chối.
- Đơn nghỉ & hỗ trợ: App Nhân viên gửi đơn nghỉ → duyệt → người thay → POS cho người mới mở ca; gửi báo lỗi → IT xử lý → người gửi thấy kết quả.
- Khiếu nại gửi hộ ở quầy → Trung tâm → Admin khi vượt ngưỡng → tiền về ví.
- Chạy lại `TS01`, `TS02`, `TS03`, rồi tập demo đủ kịch bản toàn hệ thống.
- Xong khi: mọi luồng liên app và hồi quy xanh, ghi kết quả (kèm rõ ca NFC thật chưa chạy) để đưa vào `TL04`.
