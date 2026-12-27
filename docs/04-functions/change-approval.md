# Duyệt thay đổi quan trọng (`change-approval`)

Tính năng: F8 (mở rộng) · Gói: P10 · Trạng thái: đặc tả đã viết (2026-12-22).

Vì sao có luồng này: [đặc tả 8.17](../00-dac-ta-tong-quan.md). Ai được làm gì: [03-rbac](../03-rbac/README.md).

## Loại yêu cầu
| `kind` | Nội dung |
|---|---|
| `FARE` | Nhóm giá, bậc số trạm (server kiểm bắt đầu từ trạm 1, nối tiếp không hở, không chồng, bậc cuối mở), giá vé kỳ, khung giờ giảm giá (server kiểm không chồng) |
| `POLICY` | Ưu đãi, trần, chuyển tuyến, cọc thẻ, hạn mức hoàn tiền mặt khi trả thẻ, mức nạp tối thiểu, ngưỡng hoàn tiền, cách xác nhận xuống mặc định và tham số GPS |
| `ROUTE` | Đổi tên tuyến, nhóm giá, cách tính giá, cách xác nhận xuống của tuyến (thêm tuyến mới và sửa danh sách trạm trên bản đồ: **chưa làm**, xem `context/plan-sua-tuyen-tren-ban-do.md`) |
| `COMPANY` | Hồ sơ, hợp đồng, giao tuyến, mở lại, chấm dứt đơn vị vận tải ([company-onboarding](company-onboarding.md)) |
| `REFUND` | Hoàn tiền khiếu nại vượt ngưỡng |
| `PAYEE` | Tài khoản nhận tiền nạp ví (ngân hàng, số tài khoản, tên chủ). Không có ngày hiệu lực, áp dụng ngay khi duyệt; bảng `payee_accounts` chỉ thêm dòng |

**Thêm nhóm giá** (chốt 2026-12-24): một yêu cầu `FARE` gồm tên (không trùng), giá vé lượt, ngày hiệu lực, số quyết định, bậc số trạm (không bắt buộc). Duyệt xong mới có nhóm; chuyển tuyến sang nhóm là yêu cầu `ROUTE`, ngày hiệu lực phải từ ngày nhóm có giá. Chưa đổi tên, xóa nhóm.

Không qua duyệt: lịch chạy, phân ca, điều độ, khóa thẻ, hồ sơ HSSV, hoàn tiền dưới ngưỡng, tắt khẩn cấp cách xác nhận xuống ([exit-confirm](exit-confirm.md)), tạm ngừng đơn vị vận tải. Bắt duyệt cả các việc hằng ngày thì Admin thành nút thắt.

## Luồng
1. Quản lý Trung tâm (Khai thác) soạn thay đổi (lưu nháp được, `DRAFT`), ghi lý do và số quyết định của thành phố (bắt buộc với `FARE` của tuyến trợ giá), chọn ngày hiệu lực trong tương lai → `ChangeRequests` `PENDING`. Bảng giá đang chạy chưa đổi.
2. Admin mở "Chờ duyệt", xem so sánh cũ/mới và các tuyến bị ảnh hưởng → `APPROVED`, hoặc `REJECTED` (bắt buộc ghi lý do). Riêng loại `REFUND`, khi Admin từ chối thì khiếu nại quay về `OPEN`, `refund_amount` về trống, giữ nguyên hạn trả lời và khóa lượt (`is_open`), không báo khách và không ghi lý do của Admin vào trả lời cho khách; Quản lý Trung tâm (Vé và khách hàng) thấy mục "Admin trả lại" kèm lý do để sửa số tiền gửi yêu cầu mới hoặc tự từ chối.
3. `APPROVED`: hệ thống ghi bản mới với `valid_from`, đóng `valid_to` của bản cũ, ghi audit log. `REFUND` thì ghi bút toán hoàn tiền ngay, không cần ngày hiệu lực. Với `ROUTE`, tên mới lưu chờ theo bản `RouteVersions`; `Routes.name` là tên đang dùng và bộ hẹn giờ của server chỉ đổi khi tới ngày hiệu lực (giờ Việt Nam, server tắt qua ngày thì đổi khi chạy lại). Bật lại cách xuống bị tắt khẩn cấp có hiệu lực ngay khi duyệt ([exit-confirm](exit-confirm.md)). `COMPANY` theo luồng riêng ở [company-onboarding](company-onboarding.md).
4. Người soạn rút lại được khi còn `PENDING` (`CANCELLED`).

**Ngưỡng `REFUND`:** tổng tiền hoàn khiếu nại của một tài khoản trong 30 ngày, tính cả lần này, vượt 100.000đ (mặc định, chỉnh được). Tính theo tổng vì hoàn một lượt không bao giờ vượt giá một lượt.

## Thông báo trong app (chốt 2026-12-23)
- Gửi khi duyệt `ROUTE`, `FARE` và `POLICY` làm đổi số tiền khách trả: `CAP_DAY_ENABLED`, `CAP_WEEK_ENABLED`, `CAP_DAY_RIDES`, `CAP_WEEK_RIDES`, `TRANSFER_MINUTES`, `STUDENT_PERCENT`, `CHILD_FARE`, `ELDERLY_FARE`, `INFANT_MAX_AGE`, `CHILD_MAX_AGE`, `ELDERLY_MIN_AGE`, `MIN_TOPUP`. Không gửi cho tham số khác (kể cả `EXIT_METHODS` mặc định, chốt 2026-12-23), `REFUND`, `COMPANY`, hủy, từ chối, hay khi không có gì đổi.
- Gửi ngay khi duyệt (cùng giao dịch) và nhắc một lần vào ngày hiệu lực; server tắt lâu quá 7 ngày thì bỏ lần nhắc. Phần có hiệu lực ngay (tắt, bật lại cách xuống) không nhắc lại. Người nhận tính tại lúc gửi.
- Khách: có lượt lên xe trong 30 ngày hoặc còn vé kỳ. Thay đổi gắn tuyến (tuyến, nhóm giá, bậc trạm, vé kỳ theo nhóm giá) thì chỉ tính lượt trên tuyến đó và vé dùng được trên tuyến đó. Kèm người quản lý hộ thẻ và người giám hộ của mã trẻ em đã đi.
- Nhân viên: có phân ca đã công bố từ ngày hiệu lực trở đi (trên tuyến bị ảnh hưởng nếu gắn tuyến).
- Mỗi người một thông báo mỗi đợt cho mỗi vai (khách, nhân viên); hai vai tách nhau.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Quá ngày hiệu lực mà chưa duyệt | Không cho duyệt; người soạn chọn ngày mới và gửi lại |
| Hai yêu cầu đang chờ cùng sửa một mục | Không cho gửi yêu cầu sau, báo yêu cầu đang chờ |
| Mục đã có thay đổi được duyệt, lên lịch từ ngày bằng hoặc sau ngày hiệu lực mới | Không cho gửi, không cho duyệt; báo ngày đã lên lịch, người soạn chọn ngày sau đó. Không ghi đè bản đã duyệt |
| Dữ liệu gốc đã đổi từ lúc soạn | Không cho duyệt, yêu cầu soạn lại trên bản mới |
| Thêm nhóm giá trùng tên nhóm đã có hoặc đang chờ duyệt | Không cho gửi, không cho duyệt |
| Gán tuyến vào nhóm chưa có giá tại ngày hiệu lực | Không cho gửi |

## Tiêu chí nghiệm thu (đặc tả)
- Trước khi duyệt và trước ngày hiệu lực, server vẫn tính theo giá cũ.
- Người soạn không duyệt được yêu cầu của mình.
