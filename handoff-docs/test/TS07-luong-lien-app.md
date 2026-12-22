# TS07 · Luồng qua nhiều app, nghiệm thu mốc 3

Thuộc: P07–P11, P13 · Cần trước: TS08, FE10, FE11, FE13, BE16, BE18, BE19 · Quy tắc chung: [README](README.md)

- Tuyến theo số trạm: lên ở POS → quẹt đầu đọc cửa ra → hoàn chênh → lịch sử; thử cả khi khách đã bấm trên app trước.
- Tiền ca: POS kết ca → quầy nhận → lệch → Quản lý đơn vị xử lý → báo cáo.
- Thẻ: phát hành → quẹt ở POS → báo mất → POS báo Đỏ → làm thẻ mới đủ số dư → trả thẻ, tiền mặt khớp ca quầy.
- Tra cứu ở quầy: thiếu lý do, tự mở tài khoản mình, sai đơn vị đều bị từ chối.
- Đơn nghỉ: App Nhân viên → duyệt → người thay → POS cho người mới mở ca. Báo lỗi → IT xử lý → người gửi thấy kết quả.
- Khiếu nại gửi hộ ở quầy → Trung tâm → Admin khi vượt ngưỡng → tiền về ví.
- Chạy lại TS02, TS03, TS06, rồi tập demo đủ kịch bản.
