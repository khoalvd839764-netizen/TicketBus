# Kế hoạch nâng cấp Web IT đơn vị
Ngày: 2026-12-27 · Gói: P10 (kèm P03) · Nguồn: xem từng trang trên bản mock, đối chiếu [03-rbac](../docs/03-rbac/README.md), [support-ticket](../docs/04-functions/support-ticket.md), [device-enrollment](../docs/04-functions/device-enrollment.md). Không lấy Figma làm chuẩn.

## Giới hạn
- Không commit, push, stash, reset, đổi nhánh. Không ghi dấu vết công cụ AI vào code hay tài liệu.
- Không sửa: `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md`, `context/handoffs/2026-12-small-tai-lieu.md`, `docs/src/`, `docs/*.pdf` (đang có thay đổi riêng chưa commit). `docs/07-ui-ux/README.md` chỉ sửa đúng dòng "Phân biệt vai trò trên Web Admin".
- Trang dùng chung (`mode` = `it` / `company` / `center`): không làm đổi hành vi của vai trò khác, trừ chỗ ghi rõ.
- Không cần migration. Không thêm thư viện. Không chạy định dạng cả file; chỉ sửa dòng liên quan.
- Mã lỗi mới phải có câu tiếng Việt trong `web/admin/src/features/errors.ts`. Mock và backend cùng hành vi, cùng mã lỗi.

## A. Nghiệp vụ và rủi ro
### A1. Số điện thoại
- Backend: chuyển `_normalize_phone` (`pos_ops/application/counter_service.py`) thành hàm dùng chung ở `app/core`. Khi tạo tài khoản, đề nghị đổi số và `new_phone` của yêu cầu hỗ trợ: chuẩn hóa (bỏ khoảng trắng, gạch, `+84` thành `0`) rồi đòi `^0\d{9}$`; sai trả 422 `PHONE_INVALID`. Kiểm trùng bằng số đã chuẩn hóa.
- Web: báo ngay dưới ô nhập ở Thêm nhân viên, Đề nghị đổi số, Yêu cầu hỗ trợ. Mock kiểm giống backend.
### A2. Đổi số khi đang có đề nghị chờ
- `request_phone_change` thêm `replace_pending: bool = false`. Đang có `pending_phone` mà không bật cờ thì 409 `PHONE_CHANGE_EXISTS`.
- Web: đang có số chờ thì hộp thoại nêu số chờ (đã che), nút đổi thành "Thay đề nghị cũ" và gửi cờ. Trong yêu cầu hỗ trợ thì chỉ báo lỗi, không cho thay.
### A3. Duyệt máy
- `DeviceBatchApprovePage`: mặc định không chọn máy nào; bấm duyệt thì mở hộp xác nhận liệt kê mã và tên, nhắc đối chiếu mã với màn hình máy thật.
- `DeviceApprovePage` ở `mode="it"`: thêm lời nhắc đối chiếu mã và nút quay lại.
- `TicketActions`: "Duyệt máy" mở hộp thoại hiện mã, cho đặt tên. API `actions` nhận thêm `name` (tùy chọn). Thêm câu cho `ENROLLMENT_EXPIRED`.
### A4. Đổi vai trò
- Backend: bỏ vai trò mà người đó đang mở ca với đúng vai trò ấy thì 409 `ROLE_IN_OPEN_SHIFT`; bỏ được thì đăng xuất các phiên của họ.
- Web: vai trò thay đổi thì hỏi lại trước khi lưu, nêu thêm gì, bỏ gì và việc đăng xuất. Chỉ đổi tên thì lưu thẳng.
### A5. Ghi nhận sự cố
- IT được ghi hộ, bắt buộc chọn nhân viên (`CREW`, `CASHIER`) trong đơn vị; không ghi cho chính mình. Backend: người gọi là `IT` mà thiếu `for_user_id`, hoặc người đó không phải nhân viên đơn vị, thì từ chối. Quản lý đơn vị giữ nguyên cách cũ.
- Web: thêm ô chọn nhân viên có tìm kiếm cho IT. Mock mở quyền cho IT, dùng đúng `for_user_id`.
- Docs: sửa ma trận 03-rbac (ô IT: "ghi hộ"), mục Đầu vào của support-ticket, và `docs/03-rbac/duoc-lam-khong-duoc-lam.md` nếu có nhắc.
### A6. Thu hồi máy
- Không chọn sẵn lý do; chưa chọn thì khóa nút. `useReason` dùng chung với trang duyệt khẩn cấp: áp dụng cho cả hai. Ở `mode="it"` bỏ câu "IT đơn vị nhận thông báo".
### A7. Giờ làm
- IT không thấy "Giờ làm tuần này" (căn cứ tính lương): ẩn cột, và backend trả `week_hours = null` khi người gọi là IT. Mock cũng vậy. Ghi một dòng vào quy tắc "IT đơn vị" của 03-rbac.

## B. Gây hiểu nhầm
- **B1. Yêu cầu hỗ trợ:** khóa "Hoàn tất" khi trống cách xử lý hoặc đang chờ Quản lý mà còn `pending_phone`; mock trả 422 giống backend. Câu "Nhận yêu cầu rồi…" chỉ hiện khi `OPEN`; `WAITING_MANAGER` ghi "Đang chờ Quản lý đơn vị xác nhận". Hiện giờ gửi, người đang xử lý. Ô "Ưu tiên trong ca" lọc được danh sách. Gửi link đặt lại mật khẩu có hỏi lại, cả ở trang nhân viên.
- **B2. Nhật ký đơn vị:** mock có dữ liệu mẫu đủ loại và ghi thêm khi thao tác. API thêm lọc theo nhóm (tài khoản, thiết bị, phiên) và khoảng ngày. Hiện mã yêu cầu khi có `reference`. Riêng `USER_UPDATE` trả thêm vai trò trước, sau (không trả gì khác của before/after) và web hiện bằng tiếng Việt. Dùng `auditLabels.ts` thay bảng `ACTIONS` riêng.
- **B3. Cho nghỉ việc:** thêm nút Hủy; xong thì danh sách báo "Đã cho … nghỉ việc". Bỏ lựa chọn "Đã nghỉ việc" khỏi bộ lọc: người nghỉ đã rời đơn vị nên không bao giờ ra kết quả.
- **B4. Danh sách nhân viên:** IT thấy nhãn "Chờ đổi số" cạnh trạng thái, không che mất trạng thái khóa.

## C. Giao diện và mock
- **C1. 390 px:** Nhân viên, Phiên đang mở, Thiết bị, Máy chờ duyệt, Danh sách xe, Nhật ký không làm cả trang tràn ngang; bảng cuộn trong khung của nó hoặc xếp thành thẻ, nút thao tác vẫn với tới được. Menu thu gọn sau một nút, có `aria-expanded`, chọn trang thì đóng. Áp dụng cho mọi vai trò vì dùng chung khung.
- **C2.** Trang nhân viên: tách "Lịch sử đăng nhập" khỏi hàng nút, thêm nút quay lại.
- **C3.** Phiên đang mở: thêm số "Ngoài ca"; "Cần kiểm tra" đổi thành "Đăng nhập hai máy". Bỏ cột Đơn vị vì luôn là đơn vị mình.
- **C4.** Danh sách xe: ngày dạng `dd/mm/yyyy`; lỗi tải có nút thử lại.
- **C5.** Thiết bị: ô tìm theo tên, mã, người dùng (tham số `q` ở API, mock); CSV ghi trạng thái tiếng Việt.
- **C6.** Mock yêu cầu hỗ trợ: thao tác làm đổi trạng thái máy, tài khoản thật trong mock; máy của yêu cầu mẫu phải có trong danh sách thiết bị. Thêm yêu cầu mẫu các loại, các trạng thái.

## D. Màu web IT
**Ý tưởng:** xưởng kỹ thuật bến xe: menu màu thép xanh dầu, mặt làm việc sáng và mát, vàng đồng là điểm nhấn duy nhất. Màu xám đá hiện tại làm trang xỉn; nút chính xanh lá lại trùng họ với nhãn "Đang làm", "Đang dùng". Chuyển hành động sang xanh thép thì xanh lá chỉ còn nghĩa "tốt".

| Tên | Mã | Dùng cho |
|---|---|---|
| Khoang máy | `#10303F` | Menu, tấm số liệu, tấm quyền |
| Thép nổi | `#1B4557` | Mục menu đang chọn, thẻ vai trò |
| Xanh thép | `#1D5B75` | Nút chính, viền nút phụ, link, ô chọn, focus |
| Mặt xưởng | `#EEF3F5` | Nền trang |
| Mặt thẻ | `#FBFDFD` | Thẻ, bảng, ô nhập |
| Vàng đồng | `#E9B44C` | Chỉ trong menu và tấm tối: mục đang chọn, tên vai trò |

Phụ trợ: chữ `#14232B`; chữ phụ `#475962`; khối nền `#E1EBEF`; đường kẻ `#C6D3D9`; viền ô nhập `#6B828E`.

Tương phản đã tính: trắng ngà trên menu 13,61; vàng đồng trên menu 7,32, trên mục chọn 5,45; chữ trên nút 7,36; chữ phụ trên nền 6,53, trên khối nền 6,03; viền ô nhập trên thẻ 3,95.

- Chỉ áp dụng vai trò IT: gán lại biến `--mau-*` trong `.tb-app-shell--it`, bỏ các `color-mix` xám đá cũ. Đặt mã màu thành biến một chỗ, không rải mã hex. Không sửa `packages/tokens` (app mobile dùng chung).
- Hộp thoại, tìm nhanh cũng phải đúng màu; nếu nằm ngoài khung `--it` thì xử lý, không để lẫn xanh lá.
- Giữ nguyên nhãn Tốt, Chờ, Xấu, màu kết quả quét, logo, font, bo góc. Vàng đồng không dùng làm nút trên nền sáng.
- "Gửi link đặt lại mật khẩu" trong yêu cầu là nút phụ, không phải nút vàng.
- Docs: dòng "Phân biệt vai trò trên Web Admin" ở 07-ui-ux, và thêm các cặp màu trên vào `docs/07-ui-ux/tuong-phan-wcag.md`.

## Thứ tự và kiểm
1. A (backend, api-client, mock, web, docs) → 2. B → 3. C → 4. D.
- Test backend cho A1, A2, A4, A5, A7, B2 (gồm: IT đơn vị A không ghi hộ được nhân viên đơn vị B). Test web cho luồng chính của A3, A4, A6, B1. Test cũ sai vì hành vi mới thì sửa test và nói rõ lý do.
- `npm run typecheck`, `npm run lint`, test của `web/admin` và `packages/api-client`, test backend trên `db_test` (`bash scripts/tb.sh test`).
- Viết handoff `context/handoffs/2026-12-27-nang-cap-web-it.md` theo mẫu; ghi rõ mục nào chưa làm, test nào chưa chạy.
