# Duyệt thay đổi quan trọng (`change-approval`)

Tính năng: F8 (mở rộng) · Gói: P10 · Trạng thái: đặc tả đã viết (2026-12-22).

Vì sao có luồng này: [đặc tả 8.17](../00-dac-ta-tong-quan.md). Ai được làm gì: [03-rbac](../03-rbac/README.md).

## Loại yêu cầu
| `kind` | Nội dung |
|---|---|
| `FARE` | Nhóm giá, bậc số trạm, giá vé kỳ, khung giờ |
| `POLICY` | Ưu đãi, trần, chuyển tuyến, cọc thẻ, hạn mức hoàn tiền mặt khi trả thẻ, mức nạp tối thiểu, ngưỡng hoàn tiền, cách xác nhận xuống mặc định và tham số GPS |
| `ROUTE` | Thêm/đổi tuyến, danh sách trạm, cách tính giá, cách xác nhận xuống của tuyến |
| `COMPANY` | Hồ sơ, hợp đồng, giao tuyến, mở lại, chấm dứt đơn vị vận tải ([company-onboarding](company-onboarding.md)) |
| `REFUND` | Hoàn tiền khiếu nại vượt ngưỡng |

Không qua duyệt: lịch chạy, phân ca, điều độ, khóa thẻ, hồ sơ HSSV, hoàn tiền dưới ngưỡng, tắt khẩn cấp cách xác nhận xuống ([exit-confirm](exit-confirm.md)), tạm ngừng đơn vị vận tải. Bắt duyệt cả các việc hằng ngày thì Admin thành nút thắt.

## Luồng
1. Quản lý Trung tâm soạn thay đổi (lưu nháp được, `DRAFT`), ghi lý do và số quyết định của thành phố (bắt buộc với `FARE` của tuyến trợ giá), chọn ngày hiệu lực trong tương lai → `ChangeRequests` `PENDING`. Bảng giá đang chạy chưa đổi.
2. Admin mở "Chờ duyệt", xem so sánh cũ/mới và các tuyến bị ảnh hưởng → `APPROVED`, hoặc `REJECTED` (bắt buộc ghi lý do).
3. `APPROVED`: hệ thống ghi bản mới với `valid_from`, đóng `valid_to` của bản cũ, ghi audit log. `REFUND` thì ghi bút toán hoàn tiền ngay, không cần ngày hiệu lực. `COMPANY` theo luồng riêng ở [company-onboarding](company-onboarding.md).
4. Người soạn rút lại được khi còn `PENDING` (`CANCELLED`).

**Ngưỡng `REFUND`:** tổng tiền hoàn khiếu nại của một tài khoản trong 30 ngày, tính cả lần này, vượt 100.000đ (mặc định, chỉnh được). Tính theo tổng vì hoàn một lượt không bao giờ vượt giá một lượt.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Quá ngày hiệu lực mà chưa duyệt | Không cho duyệt; người soạn chọn ngày mới và gửi lại |
| Hai yêu cầu đang chờ cùng sửa một mục | Không cho gửi yêu cầu sau, báo yêu cầu đang chờ |
| Dữ liệu gốc đã đổi từ lúc soạn | Không cho duyệt, yêu cầu soạn lại trên bản mới |

## Tiêu chí nghiệm thu (đặc tả)
- Trước khi duyệt và trước ngày hiệu lực, server vẫn tính theo giá cũ.
- Người soạn không duyệt được yêu cầu của mình.
