# Đơn vị vận tải: tham gia, tạm ngừng, chấm dứt (`company-onboarding`)

Tính năng: F5 (mở rộng) · Gói: P03, P06, P10 · Trạng thái: đặc tả đã viết (2026-12-22).

Quyết định: [đặc tả 8.26](../00-dac-ta-tong-quan.md). Quyền: [03-rbac](../03-rbac/README.md). Căn cứ pháp lý và nguồn: [tham-khao](../tham-khao.md) mục "Đơn vị vận tải xe buýt".

## Quy định ngoài đời và cách hệ thống áp dụng
| Ngoài đời | Trong hệ thống |
|---|---|
| Phải có Giấy phép kinh doanh vận tải bằng ô tô, ghi loại hình xe buýt | Hồ sơ bắt buộc có số giấy phép, ngày cấp, nơi cấp, bản chụp |
| Tuyến có trợ giá giao qua đấu thầu hoặc đặt hàng, có hợp đồng và thời hạn | Hồ sơ bắt buộc có hợp đồng: số, hình thức, ngày bắt đầu, ngày kết thúc, danh sách tuyến |
| Mỗi xe phải có phù hiệu "XE BUÝT", phù hiệu có hạn | Danh sách xe có số và hạn phù hiệu; hết hạn thì không phân ca được. Không lưu ảnh phù hiệu (chốt 2026-12-22) |
| Bị thu hồi giấy phép thì phải dừng chạy | Trung tâm tạm ngừng đơn vị, không mở được ca mới |

Đấu thầu, thương thảo, ký hợp đồng diễn ra **ngoài hệ thống**. Đơn vị vận tải không tự đăng ký trên web.

## Trạng thái đơn vị
`PENDING` (chờ đủ điều kiện) → `ACTIVE` (hoạt động) ⇄ `SUSPENDED` (tạm ngừng) → `TERMINATED` (chấm dứt).

## Luồng tham gia
1. Đơn vị trúng thầu hoặc được đặt hàng, ký hợp đồng với Trung tâm (ngoài hệ thống).
2. Quản lý Trung tâm (Khai thác) tải ảnh chụp giấy phép kinh doanh vận tải (`POST /api/v1/admin/company-documents`, kiểm định dạng JPEG/PNG theo nội dung tệp và dung lượng như ảnh nộp ngân hàng), rồi lập hồ sơ: tên, mã số doanh nghiệp, địa chỉ, người đại diện, giấy phép (xác nhận có loại hình xe buýt và khóa tệp đã tải lên), hợp đồng (số hợp đồng, hình thức đấu thầu/đặt hàng, số quyết định, thời hạn, ít nhất một tuyến) → `ChangeRequests` `kind = COMPANY`. Không dùng giá trị giả điền sẵn; Khai thác và Admin xem bản chụp qua đường tải kiểm quyền. Hồ sơ cũ chưa có bản chụp thật hiện "Chưa có bản chụp".
3. Admin duyệt ([change-approval](change-approval.md)) → đơn vị `PENDING`.
4. Admin tạo ít nhất 2 Quản lý đơn vị và 1 IT đơn vị; họ tự đặt mật khẩu qua link.
5. Quản lý đơn vị nhập danh sách xe; IT đơn vị thêm nhân viên và máy. Khi đã có xe còn hạn phù hiệu, Quản lý đơn vị được **phân ca trước** cho các ngày nằm trong thời hạn hợp đồng (`starts_on`..`ends_on`), nhưng chưa mở ca được. Quyền với tuyến xét theo `ContractRoutes` **tại ngày của ca**, không theo đơn vị đang khai thác hôm nay, vì tuyến có thể còn thuộc đơn vị cũ; đơn vị cũ cũng không phân ca được từ ngày đó.
6. Server tự chuyển `ACTIVE` khi: hợp đồng đã tới ngày bắt đầu, đủ người ở bước 4 đã đăng nhập, có ít nhất một xe còn hạn phù hiệu. Màn chi tiết hiện điều kiện nào còn thiếu.
7. Từ ngày hiệu lực (khi đã `ACTIVE`), nhân viên của đơn vị mới mở ca chạy được.

## Quy tắc
- Mỗi tuyến tại một thời điểm thuộc đúng một đơn vị; không duyệt hai hợp đồng chồng ngày trên cùng tuyến.
- Tuyến không giao ngoài hợp đồng, không phân ca sau ngày hợp đồng kết thúc.
- Báo trước cho Quản lý Trung tâm (Khai thác) và Quản lý đơn vị khi hợp đồng còn 90 và 30 ngày, phù hiệu xe còn 30 ngày (mặc định, chỉnh được).
- **Đổi đơn vị chạy tuyến:** lượt, ca, doanh thu cũ vẫn thuộc đơn vị cũ (`Shifts.company_id`); đơn vị mới chỉ thấy số liệu từ ngày nhận tuyến.
- **Chuyển giao tuyến:** Quản lý Trung tâm (Khai thác) lập yêu cầu `COMPANY` (đơn vị nhận, ngày bàn giao từ hôm nay, ngày kết thúc), Admin duyệt. Đơn vị nhận phải `ACTIVE` hoặc `PENDING` và khác đơn vị đang khai thác; hợp đồng cũ kết thúc trước ngày bàn giao. Tuyến còn hợp đồng chưa hiệu lực thì từ chối.

## Tạm ngừng
- Lý do: giấy phép bị thu hồi hoặc tước quyền sử dụng, hết hạn hợp đồng, vi phạm hợp đồng.
- Quản lý Trung tâm (Khai thác) tạm ngừng được ngay, bắt buộc ghi lý do, Admin nhận thông báo; mở lại phải qua Admin duyệt.
- Không mở được ca mới. Ca đang chạy được chạy hết, đồng bộ, nộp tiền và đối soát bình thường.

## Chấm dứt
Chỉ chấm dứt khi: mọi tuyến đã chuyển đơn vị khác hoặc ngừng khai thác, mọi ca đã đối soát, không còn máy có lượt chưa gửi (phía server: lượt xuống ở đầu đọc chưa ghép và quẹt trong `OFFLINE_EXIT_MAX_HOURS` gần nhất). Sau đó khóa tài khoản quản lý và IT, thu hồi máy, gỡ vai trò nhân viên. Dữ liệu cũ giữ nguyên cho báo cáo; ví cá nhân của nhân viên không bị ảnh hưởng.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Mã số doanh nghiệp hoặc số giấy phép đã có | Từ chối, mở hồ sơ đang có |
| Giấy phép không có loại hình xe buýt | Không cho gửi duyệt |
| Tuyến đang thuộc đơn vị khác trong khoảng ngày đó | Không cho gửi duyệt, hiện hợp đồng đang giữ tuyến |
| Hợp đồng hết hạn mà chưa có đơn vị mới | Cảnh báo tuyến có nguy cơ không có xe chạy; gia hạn bằng hợp đồng mới |
| Máy còn lượt chưa gửi bị mất | Quản lý Trung tâm (Khai thác) ghi lý do rồi mới chấm dứt được |

## Tiêu chí nghiệm thu
- Tuyến 19 chuyển từ B sang A ngày 1/3: trong tháng 2, A phân được ca từ 1/3 và không phân được ca tháng 2; B thì ngược lại.
- Đơn vị `PENDING` hoặc `SUSPENDED`: gọi thẳng API mở ca bị từ chối.
- Phân ca cho xe hết hạn phù hiệu, hoặc ngày sau khi hợp đồng kết thúc, bị từ chối.
- Chuyển tuyến 19 từ B sang A: A không đọc được lượt của tuyến 19 trước ngày nhận, B vẫn đọc được.
