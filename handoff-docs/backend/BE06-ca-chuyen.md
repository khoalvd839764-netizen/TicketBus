# BE06 · Phân ca, mở ca, chuyến

Thuộc: P05 · Cần trước: BE01, BE05 · Quy tắc chung: [README](README.md)

- Làm: Quản lý đơn vị phân ca; POS lấy ca được phân, mở ca, bắt đầu và kết thúc chuyến, kết ca ([shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)). Phân ca thuộc `scheduling`, ca và chuyến thuộc `pos_ops`. Sinh ca, kiểm ràng buộc ở [BE14](BE14-lich-chay-dieu-do.md).
- Xong khi: máy chưa duyệt hoặc chưa phân ca thì không mở được; một người không mở hai ca; còn lượt chưa gửi thì không kết ca được.
