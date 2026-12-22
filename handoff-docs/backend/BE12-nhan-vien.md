# BE12 · API App Nhân viên

Thuộc: P13 · Cần trước: BE09 · Quy tắc chung: [README](README.md)

- Làm: lịch ca, chuyến đã chạy, lương tạm tính, gửi và rút đơn nghỉ, thông báo cho nhân viên ([staff-app](../../docs/04-functions/staff-app.md)). Yêu cầu hỗ trợ dùng API của [BE09](BE09-lich-chay-dieu-do-ho-tro-do-dong.md); duyệt đơn ở `BE09`.
- Token riêng của App Nhân viên, phạm vi hẹp ([08-security](../../docs/08-security/README.md)).
- Chuyến tính cho người có ca chứa lúc chuyến bắt đầu; đổi người giữa chuyến không tính hai lần.
- Xong khi: đạt tiêu chí của `staff-app`; token này gọi API soát vé, bán vé, mở ca bị từ chối; đổi đơn giá giữa tháng thì mỗi ca tính theo đơn giá của ngày đó.
