# BE11 · API App Quầy và Đầu đọc cửa ra

Thuộc: P03, P04, P05, P09 · Cần trước: BE05, BE08, BE10, BE13 · Quy tắc chung: [README](README.md)

- **API App Quầy:** ca quầy (mở, kết, nhận bàn giao tiền ca xe, bàn giao ca sau — [shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)); thẻ (phát hành, nạp tiền mặt, báo mất, đổi thẻ lỗi, trả thẻ, gợi ý mức nạp, mã chống ghi hai lần — [card-lifecycle](../../docs/04-functions/card-lifecycle.md)); nhận hộ hồ sơ HSSV, gắn ưu đãi cao tuổi, gửi khiếu nại hộ; tra cứu khách bắt buộc có lý do và ghi nhật ký ([03-rbac](../../docs/03-rbac/README.md)); báo cáo tiền nạp và cọc thẻ từng đơn vị thu hộ.
- **API Đầu đọc cửa ra:** IT đơn vị gắn máy với xe (tối đa 1 đầu đọc/xe), máy tự đăng nhập bằng khóa, tải lịch xe trong ngày, nhận lượt xuống có chuỗi băm riêng ([scan-ticket](../../docs/04-functions/scan-ticket.md) mục "Đầu đọc cửa ra", [device-enrollment](../../docs/04-functions/device-enrollment.md)); nhận vị trí xe (ưu tiên hơn POS); ghép lượt lên cùng biển số (ưu tiên hơn app — [exit-confirm](../../docs/04-functions/exit-confirm.md)).
- Làm và báo xong từng phần, App Quầy trước, đầu đọc sau; hai phần không phụ thuộc nhau.
- Xong khi: thiếu một trong ba điều kiện vai trò `CASHIER`, máy quầy đã duyệt, ca đang mở thì bị từ chối; trả thẻ vượt quỹ hoặc hạn mức thì chỉ chi phần trong mức, phần còn lại vẫn ở ví, quỹ không âm; lượt xuống về trước lượt lên vẫn hoàn đúng, gửi lại không hoàn hai lần; mỗi xe tối đa một đầu đọc.
