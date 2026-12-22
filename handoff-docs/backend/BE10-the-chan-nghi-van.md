# BE10 · Thẻ, chặn, nợ và lượt nghi vấn

Thuộc: P04, P05 · Cần trước: BE08 · Quy tắc chung: [README](README.md)

- Làm: tra cứu thẻ, danh sách chặn, danh sách nợ, khóa và mở khóa kèm kết luận (AC1, AC6–AC8); danh sách và xử lý `ReviewFlags` (AC4, AC10).
- Phía khách (N2): xem thẻ của mình và thẻ quản lý hộ, nạp tiền, báo mất có OTP ([card-lifecycle](../../docs/04-functions/card-lifecycle.md), quyền người quản lý hộ ở [03-rbac](../../docs/03-rbac/README.md)). Phát, đổi, trả thẻ ở [BE16](BE16-quay.md).
- Dấu hiệu nghi vấn và quy tắc: [offline-sync](../../docs/04-functions/offline-sync.md), [age-verification](../../docs/04-functions/age-verification.md) mục "Chống khai khống".
- Xong khi: khóa thẻ thì POS có mạng báo Đỏ ngay; kết luận không sửa `ScanLogs`.
