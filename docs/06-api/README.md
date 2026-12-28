# API

Trạng thái: quy ước đã chốt (2026-12-20); đủ mọi endpoint ở [moc-1](moc-1.md), [moc-2-3](moc-2-3.md), [moc-4](moc-4.md), đã đối chiếu với code (2026-12-29).

Nguồn chuẩn kiến trúc: [../00-dac-ta-tong-quan.md – mục 6](../00-dac-ta-tong-quan.md).

## Đã chốt
- RESTful, đi qua nginx gateway; xác thực JWT kèm phiên ([08-security](../08-security/README.md)).
- Endpoint đồng bộ từ POS phải idempotent.
- Tiền tố `/api/v1/<client>/...`, `<client>` ∈ `passenger`, `pos`, `counter`, `staff`, `admin` (đường dẫn chia theo loại client, RBAC ở server).
- Lỗi theo RFC 9457 (`application/problem+json`): `type`, `title`, `status`, `detail`, thêm `code` (mã lỗi nghiệp vụ, vd `INSUFFICIENT_BALANCE`).
- Xem tuyến, trạm, giá, độ đông (`/api/v1/passenger/public/...`) không cần đăng nhập, giới hạn số lần gọi ở nginx. Mọi endpoint khác phải có phiên.
- Bản ghi của đơn vị khác trả 404, không trả 403 ([03-rbac](../03-rbac/README.md)).
- Tra cứu khách ở quầy bắt buộc có trường lý do; thiếu thì từ chối.
- Số điện thoại khách mặc định trả dạng che; endpoint xem đủ số là endpoint riêng, có nhật ký.
- Phân trang dạng cursor (`?cursor=&limit=`), trả `next_cursor`.

## Ghi chú
- FastAPI tự sinh OpenAPI; file này ghi quy ước và các endpoint quan trọng, không chép lại toàn bộ schema.

## File con

- [moc-1.md](moc-1.md) — Hợp đồng API mốc 1 (`FE02`, `FE03`, `FE04`, `FE06`, `FE07`) và đối chiếu phần BE00 đã có / cần bổ sung.
- [moc-4.md](moc-4.md) — Hợp đồng API mốc 4 (`BE14`, `BE15`, `FE13`, `FE14`): báo xuống xe lên POS, tìm địa điểm, gợi ý tuyến.
- [moc-2-3.md](moc-2-3.md) — Hợp đồng API mốc 2–3 (`FE08–FE12`, `BE07–BE13`) và các API bổ sung của mốc 1 (`N2`, xem SĐT có nhật ký, giữ khóa báo khách, báo Quản lý khác khi ca lệch).
