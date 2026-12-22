# BE05 · Đối soát ca, báo cáo, thẻ, chặn, nợ và lượt nghi vấn

Thuộc: P04, P05, P10 · Cần trước: BE04 · Quy tắc chung: [README](README.md)

- Đối soát ca (`pos_ops`) & báo cáo (`reporting`): nhập tiền thực nhận, báo lệch, xử lý lệch ([shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)); báo cáo doanh thu, sản lượt, nợ, tiền mặt theo tuyến/đơn vị, tỷ lệ lượt offline và điểm sóng yếu từ GPS (màn ở `FE10`); truy vấn SQL trực tiếp chỉ đọc, xuất Excel, mọi truy vấn bắt buộc đi qua hàm chung có phạm vi và dùng tài khoản database chỉ đọc ([00-architecture](../../docs/00-architecture/README.md)).
- Thẻ, chặn, nợ & nghi vấn (`fare_wallet`, `pos_ops`): tra cứu thẻ, danh sách chặn/nợ, khóa và mở khóa kèm kết luận (AC1, AC6–AC8); danh sách và xử lý `ReviewFlags` (AC4, AC10); phía khách (N2) xem thẻ của mình và thẻ quản lý hộ, nạp tiền, báo mất có OTP ([card-lifecycle](../../docs/04-functions/card-lifecycle.md), [03-rbac](../../docs/03-rbac/README.md)); dấu hiệu nghi vấn offline ([offline-sync](../../docs/04-functions/offline-sync.md); dấu hiệu CCCD/trẻ em bổ sung ở [BE13](BE13-ekyc-uu-dai-tre-em.md)).
- Sản lượng không gồm lượt `VEHICLE_TRANSFER`; đếm số lần đóng ca cưỡng bức theo nhân viên.
- Xong khi: API không trả số phải nộp trước khi nhập số đếm được; tổng báo cáo khớp sổ cái; khóa thẻ thì POS online báo Đỏ ngay; kết luận không sửa `ScanLogs`.
