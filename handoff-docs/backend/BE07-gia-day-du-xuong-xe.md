# BE07 · Giá đầy đủ, vé kỳ và xác nhận xuống

Thuộc: P04, P05 · Cần trước: BE04, DB02 · Quy tắc chung: [README](README.md)

- Giá đầy đủ & xác nhận xuống (`fare_wallet`, `pos_ops`): giá bậc số trạm, vé kỳ (`PassPrices`, đặc tả mua vé kỳ ở [TL01](../tai-lieu/TL01-dac-ta-con-thieu.md)), thấp điểm, chuyển tuyến, trần ([fare-calculation](../../docs/04-functions/fare-calculation.md)); xem trước giá; ghép lượt lên/xuống, hoàn chênh, tính lại khi lượt offline về muộn; nhận vị trí xe, so 3 vị trí (viết thành hàm thuần để test không cần thiết bị) và báo cáo tỷ lệ `PHONE_ONLY` ([exit-confirm](../../docs/04-functions/exit-confirm.md)).
- Chuyến bị sự cố: hoàn chênh khi khách xuống từ xe thay thế, không so với xe cũ.
- Trần giá theo mục "Trần giá" của fare-calculation; hủy vé kỳ chưa kích hoạt và hoàn vào ví. Mọi con số đọc từ `FarePolicies`, `PassPrices`.
- Ưu đãi đối tượng (bước 4) nhận từ tài khoản qua một giao diện; phần cấp ưu đãi, đồng giá trẻ em ở [BE13](BE13-ekyc-uu-dai-tre-em.md).
- Xong khi: đạt tiêu chí nghiệm thu của `fare-calculation`, `exit-confirm`; test của `BE02` vẫn qua mà không sửa.
