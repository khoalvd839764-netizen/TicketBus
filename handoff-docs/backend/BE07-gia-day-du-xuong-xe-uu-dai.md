# BE07 · Giá đầy đủ, vé kỳ, xác nhận xuống, eKYC, ưu đãi và trẻ em

Thuộc: P03, P04, P05 · Cần trước: BE04, DB02 · Quy tắc chung: [README](README.md)

- Hàm ghi thông báo trong `identity` (`Notifications`, danh sách ở [đặc tả mục 4](../../docs/00-dac-ta-tong-quan.md)) để gói này và BE08–BE10 gọi ngay (không bị chặn bởi hỗ trợ kỹ thuật hay độ đông).
- Giá đầy đủ & xác nhận xuống (`fare_wallet`, `pos_ops`): giá bậc số trạm, vé kỳ (`PassPrices`, đặc tả mua vé kỳ ở [TL01](../tai-lieu/TL01-dac-ta-con-thieu.md)), thấp điểm, chuyển tuyến, trần ([fare-calculation](../../docs/04-functions/fare-calculation.md)); xem trước giá; ghép lượt lên/xuống, hoàn chênh, tính lại khi lượt offline về muộn; nhận vị trí xe, so 3 vị trí (viết thành hàm thuần để test không cần thiết bị) và báo cáo tỷ lệ `PHONE_ONLY` ([exit-confirm](../../docs/04-functions/exit-confirm.md)).
- eKYC, ưu đãi & trẻ em (`identity`, `fare_wallet`): eKYC giả lập, ưu đãi cao tuổi, hồ sơ HSSV và duyệt ([concession-application](../../docs/04-functions/concession-application.md)); mã QR của con, trẻ đi kèm, chống khai khống CCCD/trẻ em/tỷ lệ lượt thủ công ([age-verification](../../docs/04-functions/age-verification.md)). Ảnh giấy tờ chỉ tải qua API có kiểm quyền; không lưu ảnh CCCD, khuôn mặt.
- Xong khi: đạt tiêu chí nghiệm thu của 4 file trên; test của `BE02` vẫn qua mà không sửa; lượt offline thành nợ thì khách có bản ghi thông báo sau đồng bộ.
