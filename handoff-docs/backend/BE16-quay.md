# BE16 · API App Quầy

Thuộc: P04, P05, P09 · Cần trước: BE09, BE10, BE12, BE13 · Quy tắc chung: [README](README.md)

- Ca quầy: mở, kết, nhận bàn giao tiền ca xe, bàn giao ca sau ([shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)).
- Thẻ: phát hành, nạp tiền mặt, báo mất, đổi thẻ lỗi, trả thẻ, gợi ý mức nạp ([card-lifecycle](../../docs/04-functions/card-lifecycle.md)). Mọi thao tác tiền có mã chống ghi hai lần.
- Nhận hộ hồ sơ HSSV, gắn ưu đãi cao tuổi, gửi khiếu nại hộ.
- Tra cứu khách bắt buộc có lý do, ghi nhật ký; kiểm đủ vai trò, máy và ca đang mở ([03-rbac](../../docs/03-rbac/README.md)).
- Báo cáo tiền nạp và cọc thẻ từng đơn vị thu hộ.
- Xong khi: đạt tiêu chí của hai file trên; thiếu một trong ba điều kiện vai trò, máy, ca thì bị từ chối.
