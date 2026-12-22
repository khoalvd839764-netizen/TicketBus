# FE08 · Hợp đồng API Mốc 2–3 và App Hành khách mở rộng

Thuộc: P01, P07, P08 · Cần trước: FE02, FE04 · Quy tắc chung: [README](README.md)

- **Đối chiếu:** ảnh và số đo từng khung ở [figma](../../docs/07-ui-ux/figma/README.md), nhóm FE08 (25 khung).
- Hợp đồng API mốc 2–3: bổ sung đầy đủ endpoint, request/response của mốc 2 và mốc 3 vào [06-api](../../docs/06-api/README.md) và bản giả lập trong `packages/api-client` **trước** khi dựng màn mốc 2–3 (`FE08–FE12`).
- App Hành khách mở rộng (25 khung):
  - Xác thực danh tính: G3, G5, G6, không bắt buộc, mở từ phần ưu đãi trong Tài khoản.
  - Chuyến đang đi, xác nhận xuống: H3–H5, J5, ghép lượt xuống trong H1, L1, L2 ([exit-confirm](../../docs/04-functions/exit-confirm.md)). GPS đo thật trên điện thoại; có vị trí giả ở bản dev để demo trong phòng. H6 (đang chờ xe rời trạm), J6, J7 (hai lý do chưa hoàn); mất mạng thì đo đủ 3 phút rồi gửi sau.
  - Vé kỳ K3, vé của tôi K5, hủy vé chưa dùng K6 · khiếu nại nhiều lượt L3 · tuyến, giá, độ đông M1–M3 · bản chưa đăng nhập M4, M5 (mở từ nút ở G1).
  - Tài khoản: N2 (thẻ của mình và người thân, báo mất), N3–N5, N6 (thông báo), N7 (trợ giúp); đánh giá chuyến sau khi xuống (dựng theo component chung).
- App Soát vé (`mobile/pos`, cần `FE04`): gửi vị trí xe định kỳ (15 giây/lần, cấu hình được) khi có mạng, tách khỏi hàng đợi lượt quét; bản dev có xe giả chạy theo tuyến để demo trong phòng.
- Xong khi: hợp đồng API mốc 2–3 hoàn chỉnh và đổi mock/real được; đi hết luồng tuyến 150 (lên trừ giá tối đa → xuống hoàn chênh → thấy trong lịch sử); tắt mạng vẫn xem được tuyến và lịch sử đã tải, có ghi "cập nhật lúc".
