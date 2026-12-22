# FE08 · App Hành khách, phần mở rộng

Thuộc: P07, P08 · Cần trước: FE03 · Quy tắc chung: [README](README.md)

- Xác thực danh tính: G3, G5, G6.
- Chuyến đang đi, xác nhận xuống: H3–H5, J5, và phần ghép lượt xuống trong H1, L1, L2 ([exit-confirm](../../docs/04-functions/exit-confirm.md)). GPS đo thật trên điện thoại; có vị trí giả ở bản dev để demo trong phòng.
- Trạng thái "Đang chờ xe rời trạm" (Figma chưa vẽ, dựng theo H4); mất mạng thì đo đủ 3 phút rồi gửi sau.
- App Soát vé: gửi vị trí xe khi có mạng, tách khỏi hàng đợi lượt quét. Bản dev có xe giả chạy theo tuyến để demo trong phòng.
- Vé kỳ K3 · khiếu nại nhiều lượt L3 · tuyến, giá, độ đông M1–M3 · bản chưa đăng nhập M4, M5, mở từ nút ở G1.
- Tài khoản: N2 (thẻ của mình và người thân, báo mất), N3, N4, N5, N6 (thông báo), N7 (trợ giúp).
- Đánh giá chuyến sau khi xuống (độ đông, sao): [đặc tả mục 4](../../docs/00-dac-ta-tong-quan.md); Figma chưa có khung riêng, dựng theo component chung.
- Xong khi: đi hết luồng tuyến 150, lên trừ giá tối đa, xuống được hoàn chênh, thấy trong lịch sử; tắt mạng vẫn xem được tuyến và lịch sử đã tải, có ghi "cập nhật lúc".
