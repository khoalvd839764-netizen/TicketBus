# BE02 · Ví, sổ cái, nạp tiền giả lập và tính giá cơ bản

Thuộc: P04 · Cần trước: BE01 · Quy tắc chung: [README](README.md)

- Ví & sổ cái (`fare_wallet`): số dư luôn tính từ `WalletTransactions`; lệnh nạp ở `PaymentOrders` (chỉ khi thành công mới ghi sổ cái), cổng giả lập đủ trạng thái (đang xử lý, thành công, thất bại, trả lời trễ), nợ và tự trừ nợ khi nạp, lịch sử ví ([đặc tả mục 4, 5, 8.12](../../docs/00-dac-ta-tong-quan.md)).
- Tính giá cơ bản (`fare_wallet`): mốc 1 gồm đồng giá theo nhóm giá của tuyến, miễn phí theo tuổi khi quét CCCD; lấy giá theo thời điểm lượt đi từ `RouteVersions` rồi `FareGroupPrices` (không lấy bản mới nhất). Viết theo chuỗi bước như [fare-calculation](../../docs/04-functions/fare-calculation.md) để [BE07](BE07-gia-day-du-xuong-xe-uu-dai.md) mở rộng không sửa bước cũ.
- Xong khi: hai lệnh trừ tiền đồng thời không sai số dư; cổng gọi lại hai lần cùng mã giao dịch chỉ cộng một lần; cùng lượt đi online hay offline ra cùng giá; đổi bảng giá không ảnh hưởng lượt trước ngày hiệu lực.
