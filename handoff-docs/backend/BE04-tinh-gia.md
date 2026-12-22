# BE04 · Tính giá và trừ tiền

Thuộc: P04 · Cần trước: BE03, BE05 · Quy tắc chung: [README](README.md)

- Mốc 1: đồng giá theo nhóm giá của tuyến, miễn phí theo tuổi khi quét CCCD. Các bước còn lại ở [BE11](BE11-gia-day-du-xuong-xe.md).
- Viết theo chuỗi bước như [fare-calculation](../../docs/04-functions/fare-calculation.md) để thêm bước sau không phải sửa bước cũ.
- Lấy giá theo thời điểm lượt đi từ `RouteVersions` rồi `FareGroupPrices`, không lấy bản mới nhất.
- Xong khi: cùng một lượt đi online hay offline ra cùng giá; đổi bảng giá không ảnh hưởng lượt trước ngày hiệu lực.
