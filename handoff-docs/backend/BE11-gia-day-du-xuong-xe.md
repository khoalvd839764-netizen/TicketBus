# BE11 · Giá đầy đủ, vé kỳ, xác nhận xuống

Thuộc: P04, P05 · Cần trước: BE08, BE15, DB06 · Quy tắc chung: [README](README.md)

- Làm: giá theo số trạm, vé kỳ, thấp điểm, chuyển tuyến, trần ([fare-calculation](../../docs/04-functions/fare-calculation.md)); mua vé kỳ (giá ở `PassPrices`), xem trước giá; ghép lượt lên và xuống, hoàn chênh ([exit-confirm](../../docs/04-functions/exit-confirm.md)); tính lại khi lượt offline về muộn.
- Nhận vị trí xe, so ba vị trí trước khi hoàn, chỉ dùng GPS điện thoại khi không có vị trí xe ([exit-confirm](../../docs/04-functions/exit-confirm.md) mục "So ba vị trí"). Viết thành hàm thuần nhận các điểm đo, để test không cần thiết bị.
- Báo cáo lượt hoàn qua app và tỷ lệ `PHONE_ONLY` theo tuyến, trạm, tài khoản, xe.
- Đặc tả mua vé kỳ: viết ở [TL01](../tai-lieu/TL01-dac-ta-con-thieu.md).
- Ưu đãi đối tượng nhận từ tài khoản; đồng giá trẻ em ở [BE12](BE12-uu-dai-tre-em.md).
- Xong khi: đạt tiêu chí của hai file trên; test của BE04 vẫn qua mà không sửa.
