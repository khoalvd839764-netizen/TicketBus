# BE19 · API đầu đọc cửa ra

Thuộc: P03, P05 · Cần trước: BE11, BE17 · Quy tắc chung: [README](README.md)

- Làm: IT đơn vị gắn máy với xe, máy tự đăng nhập bằng khóa, tải lịch xe trong ngày, nhận lượt xuống có chuỗi băm riêng ([scan-ticket](../../docs/04-functions/scan-ticket.md) mục "Đầu đọc cửa ra", [device-enrollment](../../docs/04-functions/device-enrollment.md)).
- Nhận vị trí xe từ đầu đọc, ưu tiên hơn vị trí từ POS.
- Ghép với lượt lên cùng biển số; đầu đọc được ưu tiên hơn app ([exit-confirm](../../docs/04-functions/exit-confirm.md)).
- Xong khi: lượt xuống về trước lượt lên vẫn hoàn đúng; gửi lại không hoàn hai lần; mỗi xe tối đa một đầu đọc.
