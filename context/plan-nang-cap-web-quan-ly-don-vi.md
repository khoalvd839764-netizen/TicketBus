# Kế hoạch nâng cấp Web Quản lý đơn vị
Ngày: 2026-12-27 · Gói: P10 (kèm P01, P03, P13) · Người dùng đã duyệt: sửa hết lỗi, gộp Tổng quan với Báo cáo, thêm thưởng và khoản riêng từng người, thiết kế lại cho tiện điều hành. Không lấy Figma làm chuẩn.

Nguồn nghiệp vụ: [timetable-dispatch](../docs/04-functions/timetable-dispatch.md), [shift-reconciliation](../docs/04-functions/shift-reconciliation.md), [staff-app](../docs/04-functions/staff-app.md), [03-rbac](../docs/03-rbac/README.md).

## Giới hạn
- Không commit, push, stash, reset, đổi nhánh. Không ghi dấu vết công cụ AI vào code hay tài liệu. Không thêm thư viện.
- Cây làm việc đang có thay đổi chưa commit của đợt web IT: giữ nguyên, chỉ sửa thêm lên trên.
- Không sửa: `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md`, `context/handoffs/2026-12-small-tai-lieu.md`, `docs/*.pdf`, `docs/src/` (trừ `docs/src/build_tu_dien.py` khi thêm cột mới). `docs/07-ui-ux/README.md` chỉ sửa dòng "Phân biệt vai trò trên Web Admin".
- Trang dùng chung với IT, Trung tâm, Admin: không đổi hành vi của họ. Không sửa `packages/tokens`.
- Không dùng `overflow-x: clip` hay `hidden` ở khung trang để giấu tràn ngang: từng làm mất nút bấm.
- Backend và mock cùng hành vi, cùng mã lỗi. Mã lỗi mới có câu tiếng Việt ở `features/errors.ts`. Kiểm quyền và `company_id` ở server.

## A. Sửa lỗi nghiệp vụ
- **A1. Phân ca tuần** (`POST /admin/assignments`): dùng chung bộ kiểm của điều độ (`be09_service`), gồm nghỉ phép đã duyệt, giờ làm tối đa, giờ nghỉ giữa hai ca. Vi phạm cứng thì chặn. Vi phạm mềm trả `SOFT_CONSTRAINT_WARNING`; gửi lại kèm `override_reason` thì lưu, có ghi nhật ký.
- **A2. Ngày đã qua:** ca có giờ kết thúc không sau hiện tại thì 422 `ASSIGNMENT_IN_PAST`, ở phân ca và sinh ca. Ca đang trong khung giờ vẫn tạo được (xe hỏng, chạy tiếp bằng xe khác). Lưới tuần khóa ô ngày đã qua.
- **A3. Hỏi lại trước khi làm:** Báo vắng (kèm lý do), Duyệt đơn nghỉ (nêu số ca bị ảnh hưởng nếu biết), Lưu đơn giá (nêu giá cũ, giá mới, ngày), Ghi nhận xử lý lệch tiền. Thêm "Bỏ báo vắng" khi ca chưa có người thay và người đó không có đơn nghỉ đã duyệt; có API, có nhật ký.
- **A4. Không chọn sẵn** cách xử lý lệch tiền, lý do đóng ca cưỡng bức; không điền sẵn đơn giá. Chưa chọn thì khóa nút.
- **A5. Báo lỗi rõ:** thêm câu cho `SOFT_CONSTRAINT_WARNING`, `STAFF_ON_LEAVE`, `SHIFT_OVERLAP`, `CONTRACT_ROUTE_FORBIDDEN`, `NO_VEHICLES_AVAILABLE`, `ABSENCE_EXPIRED`, `PAY_RATE_BACKDATED`, `VEHICLE_NOT_FOUND`, `SHIFT_NOT_DEPOSITABLE`, `ALREADY_VOIDED`. Riêng vi phạm mềm phải hiện chi tiết server trả (`problem.detail`) và mở ô lý do, ở cả Điều độ, Phân ca tuần, Đơn nghỉ.
- **A6. Tuyến của đơn vị mình:** chia ca, phân ca chỉ hiện tuyến có hợp đồng hiệu lực vào ngày đang chọn. Thêm API cho Quản lý đơn vị nếu chưa có.
- **A7. Đổi xe:** không gợi ý chính xe đang gán; không còn xe thì nói rõ và khóa nút.
- **A8. Thiếu đơn giá:** chức danh có ca mà chưa có đơn giá thì cảnh báo, không lặng lẽ tính 0đ (web và App Nhân viên).

## B. Khó dùng, dễ hiểu nhầm
- **B1.** Bỏ mã thô: trạng thái đơn nghỉ, `(BREAKDOWN)`, `(AD9)`, `(AD14)`; ngày dạng `dd/mm/yyyy`.
- **B2. Phân ca tuần:** bấm ca mở chi tiết (giờ, tuyến, xe, nhiệm vụ, giữ POS, trạng thái), trong đó mới có Hủy ca. Ô đã có ca vẫn thêm được ca. Có nút "Tuần này".
- **B3. Chọn người thay:** hộp thoại nêu rõ đang thay ca nào (tuyến, xe, giờ, người vắng).
- **B4. Đối soát:** số trên tab "Lệch tiền" chỉ đếm ca chưa xử lý; ca đã xử lý vẫn xem được trong danh sách.
- **B5. Báo kết quả** sau đóng ca cưỡng bức, trả lời phản ánh, xử lý lệch tiền (dùng `features/flash.ts` khi chuyển trang).
- **B6. Đơn giá:** tách "Đang áp dụng", "Sắp áp dụng", "Đã hết hạn"; lỗi tải phải hiện, có nút thử lại.
- **B7. Chuyển chuyến giữa hai ca** (docs đã có, web chưa): chọn chuyến dự kiến, chuyển sang ca khác cùng tuyến, cùng ngày, cả hai chưa mở, không trùng giờ. Làm sau cùng.

## C. Lương: thưởng theo mốc và khoản riêng
Lương vẫn là **tạm tính**, tính khi xem. Thuế, bảo hiểm, phạt tiền: không làm. Không tự trừ lương khi ca lệch tiền. Không có đơn giá riêng từng người.

### Dữ liệu (migration `0035`)
- `pay_bonus_rules`: `company_id`, `duty`, `metric` (`TRIPS`, `DAYS`), `threshold`, `amount`, `valid_from`, `valid_to`, `created_by`. Chỉ thêm và đóng hạn. Hiệu lực từ ngày đầu tháng; không lùi về tháng đã qua, trừ lần đặt đầu của chức danh và loại mốc đó.
- `pay_adjustments`: `company_id`, `user_id`, `month` (ngày đầu tháng), `kind`, `amount`, `reason`, `corrects_id`, `status`, `created_by`, `reviewed_by`, `reviewed_at`, `review_note`, `voided_by`, `voided_at`, `void_reason`. Không cấp `DELETE` cho `tb_app`; `UPDATE` chỉ các cột duyệt và hủy.
- Quyền database, ERD, `docs/src/build_tu_dien.py`, từ điển dữ liệu cập nhật theo.

### Quy tắc
- **Thưởng theo mốc:** `TRIPS` đạt mốc thì cộng `amount` cho **mọi chuyến** của tháng ở chức danh đó; `DAYS` đạt mốc thì cộng một lần `amount`. Mỗi loại chỉ lấy mốc cao nhất đã đạt. Ngày công là số ngày có ca được tính lương.
- **Khoản riêng** (`kind`):
  - `ALLOWANCE` phụ cấp, `BONUS` thưởng, `BACKPAY` bù thiếu: số dương.
  - `CORRECTION` trừ khoản cộng nhầm: số âm, bắt buộc trỏ tới một khoản đã duyệt của **cùng người**, tổng trừ không vượt khoản đó. Không dùng để phạt.
- Chỉ cho tháng hiện tại và tháng trước. Nhân viên phải thuộc đơn vị. Lý do bắt buộc.
- **Hai người:** Quản lý tạo thì `PENDING`; Quản lý khác duyệt hoặc từ chối (kèm lý do). Người tạo tự duyệt thì 403 `SELF_APPROVAL_FORBIDDEN`. Chỉ khoản `APPROVED` mới tính. Khoản chờ duyệt: người tạo rút lại được. Khoản đã duyệt: Quản lý khác người tạo hủy, kèm lý do.
- Mọi bước ghi `AuditLogs` (có nhãn tiếng Việt). Duyệt, hủy thì báo cho nhân viên.
- Quyền: `MANAGER:COMPANY` tạo, duyệt trong đơn vị mình; `MANAGER:CENTER_OPS`, `ADMIN` xem; `IT` 403; đơn vị khác 404.
- **Một hàm tính chung** cho web (`payroll_preview`) và App Nhân viên (`staff_service.get_payroll`), hai nơi phải ra cùng số. Người có nhiều chức danh trong tháng thì tính riêng từng chức danh, không gộp vào chức danh đầu tiên như hiện nay.

### Giao diện
- Trang Lương hai tab: **Bảng lương** và **Đơn giá, thưởng**.
- Bảng lương: tháng, tổng tạm tính, số khoản chờ duyệt; mỗi người một dòng (lương chuyến/giờ, thưởng mốc, khoản riêng, tạm tính). Bấm dòng mở chi tiết: từng phần cộng thành tổng thế nào, các khoản kèm lý do, nút "Thêm khoản". Khoản chờ duyệt nằm đầu trang.
- Nhân viên sắp đạt mốc thì ghi "còn 8 chuyến nữa đạt mốc 200".
- App Nhân viên (`mobile/staff`, màn lương): hiện thưởng mốc và từng khoản đã duyệt kèm lý do; giữ câu "Tạm tính…". Không hiện khoản chờ duyệt.
- Ví dụ để viết test: tiếp viên 210 chuyến × 55.000 = 11.550.000; mốc 200 cộng 4.000 × 210 = 840.000; phụ cấp 300.000; tổng **12.690.000**.

### Docs
- `docs/01-overview/pham-vi.md`: đưa "thưởng theo mốc, phụ cấp" vào phạm vi; thuế, bảo hiểm, phạt vẫn ở hướng phát triển.
- `docs/04-functions/staff-app.md` mục lương, `docs/03-rbac/README.md` ma trận, `docs/06-api/moc-2-3.md`, `docs/02-requirements/danh-sach-yeu-cau.md` (FR31). Bảng API trong docs được test đối chiếu với mock: cột đường dẫn và vai trò chỉ ghi đúng định dạng cũ, chú thích để dưới bảng.

## D. Thiết kế lại cho người điều hành
**Người dùng:** Quản lý đơn vị vừa điều xe vừa giữ tiền, mở web nhiều lần trong ngày để hỏi "đang vướng gì, ai xử lý". **Điểm nhấn duy nhất:** bảng điều độ theo giờ, như tấm bảng phân xe ở bến. Mọi thứ khác giữ yên tĩnh.

### D1. Menu theo nhịp làm việc
| Mục | Tab trong trang |
|---|---|
| Tổng quan | Hôm nay · Báo cáo |
| Báo động SOS | |
| Điều độ | Trong ngày · Phân ca tuần · Đơn nghỉ |
| Tiền ca | Đối soát · Nộp ngân hàng |
| Lương | Bảng lương · Đơn giá, thưởng |
| Nhân viên | |
| Xe và máy | Danh sách xe · Thiết bị |
| Hỗ trợ, phản ánh | Hỗ trợ · Phản ánh khách |

- Giữ nguyên mọi URL cũ; `/company/reports` mở thẳng tab Báo cáo. Tìm nhanh (Ctrl+K) vẫn tìm được từng trang con.
- Số việc chờ hiện trên menu: SOS, Điều độ (ca cần người thay + đơn nghỉ), Tiền ca (lệch chưa xử lý + quá hạn nộp), Lương (khoản chờ mình duyệt), Nhân viên (đổi số chờ xác nhận).

### D2. Tổng quan, tab Hôm nay (trên xuống)
```
Hôm nay, Chủ Nhật 27/12                      cập nhật 18:06  [Tải lại]
Cần xử lý
  08:20  Ca 150, xe 51B-15001 thiếu người       [Chọn người thay]
  Quá hạn 4 giờ  Nguyễn Minh Quân chưa nộp tiền ca  [Nhận tiền]
  1 đơn nghỉ gấp của Trần Văn Bình              [Xem đơn]
Xe đang chạy        (bảng giờ rút gọn, bấm mở Điều độ)
Doanh thu · Lượt khách · Ca đang chạy · Chuyến đã chạy / kế hoạch
Theo tuyến (tên tuyến đầy đủ, lượt, doanh thu)
```
- "Cần xử lý" là **danh sách việc**, gấp nhất trên cùng, mỗi dòng một nút đi thẳng tới chỗ làm. Thứ tự: SOS mở; ca thiếu người (giờ gần nhất trước); máy chờ duyệt khẩn cấp; tiền quá hạn nộp; ca lệch chưa xử lý; đơn nghỉ; khoản lương chờ duyệt; đổi số; phản ánh chưa trả lời. Tối đa 8 dòng, còn lại "Xem thêm". Trống thì ghi "Không có việc nào đang chờ".
- Việc người đang đăng nhập không được làm (ví dụ chính họ nhận tiền) thì ghi "Chờ Quản lý khác", không có nút.
- API `GET /api/v1/admin/dashboard/company-attention`, chỉ `MANAGER:COMPANY`: danh sách trên và số cho menu, một lần hỏi dùng chung, 30 giây hỏi lại, tab ẩn thì ngừng (mở rộng `AttentionProvider`). Lỗi thì chỉ khối này báo lỗi.
- Tab Báo cáo giữ 6 báo cáo và Xuất Excel; bảng theo tuyến hiện tên tuyến.

### D3. Điều độ trong ngày: bảng giờ
```
            05   07   09   11   13   15   17   19   21
51B-15001   [ 150 Minh Quân      ][ 150 Văn Bình     ]
51B-00102   [ 08 cần người thay  ]        ┆ vạch giờ hiện tại
Quầy bến A  [ Lê Thu Hà          ]
```
- Mỗi hàng một xe hoặc quầy, mỗi ca một thanh theo giờ; vạch dọc là bây giờ. Thanh ghi tuyến, người giữ POS, số chuyến đã chạy trên kế hoạch.
- Bấm thanh (hoặc Enter) mở khung bên phải: đủ thông tin ca, tài xế và tiếp viên, và các việc làm được với trạng thái đó (Báo vắng, Đổi người, Đổi xe, Bỏ báo vắng, Chuyển chuyến). Không để nút trên từng dòng.
- Có nút chuyển "Bảng giờ / Danh sách". Màn dưới 900 px mặc định Danh sách, dạng thẻ. Có ngày trước, hôm nay, ngày sau.
- Khung giờ tự nới theo ca sớm nhất và muộn nhất; ca qua nửa đêm phải hiện đúng. Trạng thái có chữ, không chỉ màu. Trình đọc màn hình đọc được từng ca.

### D4. Tiền ca và các trang còn lại
- Đối soát: ca lệch chưa xử lý trước, ca quá hạn nộp có nhãn. Nộp ngân hàng: chọn được tất cả ca, tổng hiện cạnh ô số tiền, có nút "Điền bằng tổng".
- Mỗi trang chỉ một nút chính. "Đổi người" không còn là nút nổi trên từng dòng.
- Danh sách nhân viên: nhãn "Chờ đổi số" cạnh trạng thái, như bên IT.

### D5. Màu (chỉ `.tb-app-shell--light`, tức vai trò này)
Giữ xanh thương hiệu cho hành động. Nền chuyển sang xám xanh rất nhạt để bảng và thẻ tách khỏi nền.

| Tên | Mã | Dùng cho |
|---|---|---|
| Xanh xe buýt | `#075B3C` | Nút chính, link, ca đang chạy (chữ `#FFFDF7`) |
| Sân bến | `#F1F5F0` | Nền trang |
| Mặt bảng | `#FFFDF7` | Thẻ, bảng, ô nhập |
| Ca chờ | `#D3E5DA`, viền `#4F8468` | Ca chưa mở |
| Ca xong | `#E3E8E3` | Ca đã kết (chữ `#4D5F55`) |
| Vạch giờ | `#A65F00` | Chỉ vạch và nhãn giờ hiện tại |

- Menu `#E4EEE7`. Ca cần người thay dùng cặp nhãn xấu có sẵn, viền nét đứt.
- Tương phản đã tính: chữ trên nền 14,71; chữ phụ trên nền 6,18; chữ trên ca chạy 8,03; ca chờ 12,34, viền 4,27; ca xong 5,49; vạch giờ 4,85; chữ phụ trên menu 5,73.
- Đặt biến một chỗ như khối `--it-*`, dùng tiền tố `--dv-*`; mở rộng quy tắc kiểm tĩnh tương ứng. Màu quét vé, nhãn trạng thái, logo, font, bo góc giữ nguyên. Cập nhật dòng vai trò ở `docs/07-ui-ux/README.md` và `tuong-phan-wcag.md`.

### D6. Khung hẹp
390 px: bảng nằm trong `.tb-table-wrap` để cuộn trong khung, hoặc thành thẻ; mọi nút thao tác với tới được. Áp dụng cho các bảng còn trần: `BankDepositsPage`, `PayrollPage`, `AbsencesPage`, `FeedbackPage`, `LoginHistory`, `DispatchPage`.

## E. Mock
Sinh ca, đổi người, đổi xe, báo vắng, duyệt đơn làm đổi dữ liệu thật và đúng ngày đang xem. Có sẵn: ca đủ trạng thái trên nhiều xe, một SOS đang mở, đơn nghỉ đủ loại, ca quá hạn nộp, ca lệch chưa xử lý, mốc thưởng, khoản lương chờ duyệt do `ql.samco2` tạo để `ql.samco1` duyệt được.

## Thứ tự và kiểm
1. A → 2. B1–B6 → 3. C → 4. D → 5. E, B7. Sau mỗi nhóm chạy typecheck, lint, test liên quan.
- Backend: A1, A2, A3, A6, B4, B7; toàn bộ quy tắc C (hai người, đơn vị khác, IT, trừ quá khoản gốc, tháng cũ, ví dụ 12.690.000, web và app ra cùng số); `company-attention` không lộ dữ liệu đơn vị khác. Database: quyền không xóa, ràng buộc.
- Web: hỏi lại, vi phạm mềm, thứ tự việc cần xử lý, tính vị trí thanh ca (kể cả qua nửa đêm). App Nhân viên: màn lương.
- Handoff `context/handoffs/2026-12-27-nang-cap-web-quan-ly-don-vi.md`: ngắn, theo mẫu, ghi rõ mục chưa làm và test chưa chạy.
