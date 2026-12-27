# Kế hoạch tách web Quản lý Khai thác và Quản lý Vé và khách hàng
Ngày: 2026-12-27 · Gói: P10 (kèm P01, P03, P05) · Người dùng đã duyệt: tách bạch hai người, 4 điểm ở mục "Quyết định", sửa 8 chức năng làm dở. Không lấy Figma làm chuẩn.

Nguồn: [03-rbac](../docs/03-rbac/README.md) mục "Hai phạm vi Trung tâm", [change-approval](../docs/04-functions/change-approval.md), [company-onboarding](../docs/04-functions/company-onboarding.md), [timetable-dispatch](../docs/04-functions/timetable-dispatch.md), [complaint](../docs/04-functions/complaint.md), [support-ticket](../docs/04-functions/support-ticket.md), [offline-sync](../docs/04-functions/offline-sync.md). Hiện trạng lấy từ bản mock và đọc code; chưa chạy thử backend.

**Chỉ bắt đầu khi đợt [Quản lý đơn vị](plan-nang-cap-web-quan-ly-don-vi.md) đã xong**, vì hai đợt sửa chung nhiều file.

## Hai người này là ai
| | Quản lý Khai thác (`CENTER_OPS`) | Quản lý Vé và khách hàng (`CENTER_CARE`) |
|---|---|---|
| Lo cho | Tuyến, lịch, giá, đơn vị vận tải | Khách, thẻ, ví, lượt nghi vấn |
| Câu hỏi khi mở web | Mạng lưới hôm nay có gì hỏng, hợp đồng nào sắp hết? | Khách nào đang chờ, việc nào sắp quá hạn? |
| Không làm | Kết luận khiếu nại, nghi vấn; xem thông tin khách | Soạn giá, tuyến, hợp đồng; xem ca lệch tiền |

## Quyết định (người dùng chốt 2026-12-27)
1. Vé và khách hàng có màu riêng: tím mận. Khai thác giữ xanh hiện tại.
2. Khai thác thấy **số** phản ánh và vi phạm theo đơn vị, tuyến; không thấy nội dung, tên, số điện thoại.
3. Ca lệch tiền: trong hai phạm vi Trung tâm, chỉ Khai thác xem.
4. Có nút "Chuyển Khai thác" trong khiếu nại.

## Giới hạn
- Không commit, push, stash, reset, đổi nhánh. Không ghi dấu vết công cụ AI vào code hay tài liệu. Không thêm thư viện.
- Giữ nguyên thay đổi chưa commit của các đợt trước, chỉ sửa thêm lên trên.
- Không sửa: `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md`, `context/handoffs/2026-12-small-tai-lieu.md`, `docs/*.pdf`, `docs/src/` (trừ `docs/src/build_tu_dien.py` khi thêm cột, bảng), `packages/tokens`.
- Không đổi hành vi của Admin, IT, Quản lý đơn vị, trừ chỗ ghi rõ. Mã phạm vi `CENTER_OPS`, `CENTER_CARE` và mọi URL cũ giữ nguyên.
- Không dùng `overflow-x: clip` hay `hidden` ở khung trang để giấu tràn ngang.
- Quyền kiểm ở server; web chỉ ẩn. Backend và mock cùng hành vi, cùng mã lỗi. Mã lỗi mới có câu tiếng Việt ở `features/errors.ts`.
- **Không làm đợt này:** thêm tuyến mới, sửa danh sách trạm ([plan riêng](plan-sua-tuyen-tren-ban-do.md)), nhập/xuất GTFS. Ghi "chưa làm" vào `change-approval`, `timetable-dispatch`.

## A. Tách quyền và dữ liệu
### A1. Quyền theo việc
| Việc | Khai thác | Vé và khách hàng | API |
|---|---|---|---|
| Doanh thu và lượt, đúng lịch, mất mạng, đối soát tiền, xác nhận xuống chỉ bằng điện thoại | ✓ | 403 | `reports/revenue`, `schedule-adherence`, `offline-sync`, `offline`, `reconciliation`, `phone-only-exits` |
| Nợ và thất thu, thu hộ tại quầy | 403 | ✓ | `reports/debt`, `counter-collections` |
| Khiếu nại và hoàn tiền (mới) | 403 | ✓ | `reports/complaints` |
| Chất lượng phục vụ (mới, chỉ có số) | ✓ | 403 | `reports/service-quality` |
| Ca lệch: xem | ✓ | 403 | `shifts`, `shifts/counts` |
| Báo ca lệch (`notify-discrepancy`) | 403 | 403 | chỉ còn `MANAGER:COMPANY`, vì ma trận ghi Trung tâm chỉ xem |
| Ngưỡng phân ca: sửa | ✓ | 403 | `PUT ops-settings`; bỏ `ADMIN` cho khớp ma trận |

- Áp dụng cả với đường xuất Excel. `ADMIN` và `MANAGER:COMPANY` giữ quyền báo cáo như cũ; `ADMIN` xem thêm hai báo cáo mới.
- `reports/{kind}` dùng chung một route: kiểm phạm vi theo `kind` trong service.
- `GET /admin/dashboard`: người chỉ giữ Khai thác nhận `debt`, `open_review_flags` là `null`; người chỉ giữ Vé và khách hàng nhận `discrepancy_shifts`, doanh thu là `null`.
- Người giữ cả hai được hợp quyền của hai bên.
- `reports/service-quality`: theo đơn vị và tuyến, gồm số phản ánh từng loại, số chưa trả lời, số lượt nghi vấn đã kết luận vi phạm. Không trả mã, nội dung hay người gửi. API `admin/feedback` vẫn 403 với Khai thác.

### A2. Việc cần xử lý
`GET /api/v1/admin/dashboard/center-attention`, chỉ hai phạm vi Trung tâm. Trả `ops` và `care`; phạm vi nào không giữ thì `null`. Mỗi khối gồm danh sách việc (loại, mức gấp, hạn, đường dẫn) và số cho menu. Mở rộng `AttentionProvider`: 30 giây hỏi lại, tab ẩn thì ngừng, lỗi thì chỉ khối này báo lỗi.
- **`ops`:** SOS mở; đơn vị đang tạm ngừng; hợp đồng còn 90, 30 ngày; tuyến bỏ chuyến hôm nay; yêu cầu bị Admin từ chối hoặc quá ngày hiệu lực; việc Vé và khách hàng chuyển sang; ca lệch chưa xử lý (chỉ xem).
- **`care`:** SOS mở; khiếu nại quá hạn, còn dưới 24 giờ; khoản hoàn Admin trả lại; câu trả lời của Khai thác; hồ sơ HSSV, CCCD chờ duyệt; lượt nghi vấn chờ xem.

## B. Sửa chức năng làm dở: Vé và khách hàng
### B1. Lượt nghi vấn có việc tiếp theo
| Đối tượng | "Đánh dấu vi phạm" thì |
|---|---|
| Máy (`DEVICE`) | Tạo yêu cầu hỗ trợ loại máy cho IT của đơn vị: "Kiểm tra máy …, thiếu N lượt" |
| Thẻ (`CARD`) | Chọn: giữ khóa và báo khách, hoặc mở khóa. Thẻ chưa khóa thì có "Khóa thẻ" |
| Khách, mã trẻ em | Gửi thông báo cho khách hoặc phụ huynh, nội dung bắt buộc |
| Ca (`SHIFT`) | Báo Quản lý đơn vị: hiện ở "Cần xử lý" của họ (`company-attention`) tới khi bấm "Đã xem" |

- Kết luận và việc tiếp theo nằm trong **một giao dịch**; có nhật ký. `hold-and-notify` hiện chưa ghi nhật ký: bổ sung.
- Yêu cầu gửi IT không chứa số lượt khách của ca, tên khách hay số tiền. Trang nghi vấn hiện trạng thái và cách IT đã xử lý.
- **Gỡ nhãn nghi vấn của máy:** khi bỏ qua lượt nghi vấn, hoặc IT xong yêu cầu; chỉ gỡ nếu máy không còn lượt `OPEN` hay yêu cầu kiểm tra nào chưa xong.
- Không kết luận lượt của thẻ, tài khoản, ca của chính mình: 403 `SELF_ACTION_FORBIDDEN`.
- Sửa `support-ticket`: Trung tâm vẫn là nơi kết luận; IT chỉ nhận việc kiểm tra máy sau kết luận.

### B2. Admin từ chối khoản hoàn
- `reject_change_request` với `REFUND`: khiếu nại quay về `OPEN`, `refund_amount` về `null`. **Không** báo khách, không gửi lý do của Admin cho khách.
- Vé và khách hàng thấy "Admin trả lại" kèm lý do, rồi sửa số tiền gửi lại hoặc tự từ chối với lời của mình. Mỗi lần gửi là một yêu cầu mới, lịch sử giữ nguyên. Hạn trả lời khách không đổi.

### B3. Đủ căn cứ để xử lý khiếu nại
- Trang chi tiết hiện: lý do khách chọn; giờ, trạm, luật giá đã áp của từng lượt; lượt cùng ngày dạng bảng; sự kiện POS bằng tiếng Việt.
- **Kết quả tính lại:** server tính lại giá tại thời điểm lượt đi bằng `calculate_trip_fare`, chỉ đọc, không ghi sổ, không kích hoạt vé. Hiện "đã trừ", "tính lại", "chênh". Không tính được thì nói rõ, không đoán số. Số chênh chỉ là gợi ý; không điền sẵn số tiền hoàn.
- Danh sách sắp theo hạn, nhãn "Quá hạn", "Còn … giờ". Thêm tab "Từ chối". Hoàn tiền phải hỏi lại, nêu số tiền.

### B4. Tra cứu khách có lý do
- Bắt buộc chọn lý do: khiếu nại, thẻ, nợ, hồ sơ ưu đãi, lượt nghi vấn. Thiếu thì 422 `REASON_REQUIRED`. Lý do ghi nhật ký.
- Hai bước: tìm ra danh sách gồm tên rút gọn, số đã che; chọn một người mới mở chi tiết (`GET /admin/center/passengers/{user_id}?reason=`).
- Lịch sử đi lại chỉ mở với lý do khiếu nại hoặc lượt nghi vấn. Không mở chi tiết của chính mình.
- Ghi quy tắc này vào mục "Tra cứu khách có ngữ cảnh" của 03-rbac.

### B5. Chuyển Khai thác
- Trong khiếu nại đang `OPEN`: chọn tuyến (lấy từ lượt), loại (giá, trạm, lịch), ghi chú. Khiếu nại vẫn thuộc Vé và khách hàng, hạn không đổi.
- Khai thác thấy số khiếu nại, tuyến, loại, ghi chú; **không** thấy khách, lượt, số tiền. Trả lời một lần, bắt buộc có nội dung.
- Ghi chú có dãy từ 9 chữ số trở lên thì 422 `PERSONAL_DATA_NOT_ALLOWED`; ô nhập nhắc không ghi tên khách.
- API: `POST /admin/complaints/{id}/referrals` (`CENTER_CARE`), `GET /admin/ops-referrals`, `POST /admin/ops-referrals/{id}/answer` (`CENTER_OPS`). Mỗi khiếu nại chỉ một lần chuyển đang chờ: 409 `REFERRAL_EXISTS`.

## C. Sửa chức năng làm dở: Khai thác
### C1. Hồ sơ đơn vị vận tải
- Bắt buộc ảnh chụp giấy phép: tải lên qua `POST /admin/company-documents` (`CENTER_OPS`), lưu bằng `FileStorage`, kiểm định dạng và dung lượng như ảnh nộp ngân hàng. Yêu cầu duyệt chỉ giữ khóa tệp. Khai thác và Admin xem được, đường tải kiểm quyền.
- Bỏ giá trị giả ở web và server: "TP.HCM", "Người đại diện", "QĐ-HĐ", `QD-HD`, `uploaded-license.pdf`, ngày cấp và ngày hết hạn điền sẵn. Thiếu thì báo ngay dưới ô.
- Chọn hình thức (đấu thầu, đặt hàng), nhiều tuyến; người lập tự đánh dấu "Giấy phép có loại hình xe buýt".
- Hồ sơ cũ mang tên tệp giả thì hiện "Chưa có bản chụp".

### C2. Vòng đời đơn vị
- Thêm nút **Mở lại**, **Chấm dứt**, **Hợp đồng mới** (gia hạn). Đều là yêu cầu `COMPANY` gửi Admin; server đã có `company:{id}:reopen`, `:terminate`, `:contract`.
- Nút chỉ hiện đúng trạng thái. Chấm dứt nêu điều kiện còn vướng (còn tuyến, còn ca chưa đối soát, còn lượt chưa gửi).
- Tạm ngừng hỏi lại, nêu số tuyến và số ca đang chạy.

### C3. Lịch chạy
- Ngày hiệu lực phải sau hôm nay: 422 `EFFECTIVE_DATE_INVALID`. Đã có bản cùng tuyến, chiều, loại ngày, ngày hiệu lực: 409 `TIMETABLE_EXISTS`; khóa để hai người lưu cùng lúc không ra hai bản. Không thêm ràng buộc `UNIQUE` vì dữ liệu cũ có thể đã trùng.
- Biểu mẫu: theo tần suất (có khung và số phút cao điểm) hoặc danh sách giờ; thời gian chạy một chuyến là ô bắt buộc. Xem trước số chuyến và so với bản đang chạy rồi mới lưu.
- Xem được từng chuyến. Lưu xong nêu các ngày đã sinh ca theo lịch cũ để Khai thác báo đơn vị; không tự đổi ca.
- Thêm tab **Ngưỡng phân ca** cho `ops-settings`, có đơn vị tính và giải thích từng ngưỡng.

### C4. Giá
- Sửa bậc theo số trạm của nhóm đang có (`fare_stop_bands:{id}`) và khung giờ giảm giá (`time_bands`); server đã nhận. Bậc phải liền nhau, không chồng; khung giờ không chồng. Hiện so sánh cũ, mới.
- Không gửi khi giá trị không đổi. Hỏi lại trước khi gửi duyệt.

### C5. Yêu cầu đã gửi
- Trang `/center/requests`: mọi yêu cầu giá, chính sách, tuyến, đơn vị, tài khoản nhận tiền; lọc theo trạng thái; hiện lý do Admin từ chối. Dùng lại cách diễn giải ở `features/changeRequests.ts`, không hiện mã thô.
- Bị từ chối hoặc quá ngày thì "Soạn lại" mở biểu mẫu điền sẵn. Gửi nháp, rút lại chỉ với yêu cầu của mình. Bỏ khối "Yêu cầu gần đây" ở trang Giá.

## D. Dữ liệu (migration kế tiếp số lớn nhất lúc làm)
- `ops_referrals`: `id`, `complaint_id`, `route_id`, `kind`, `note`, `status` (`OPEN`, `ANSWERED`), `created_by`, `created_at`, `answer`, `answered_by`, `answered_at`. Tối đa một dòng `OPEN` mỗi khiếu nại. Không cấp `DELETE` cho `tb_app`.
- `support_tickets.review_flag_id` (tùy chọn). `review_flags.company_seen_by`, `company_seen_at` cho nút "Đã xem".
- Cập nhật quyền database (gồm `tb_report`), ERD, `docs/src/build_tu_dien.py`, từ điển dữ liệu.

## E. Giao diện
### E1. Tên
| Người dùng | Tên trên thẻ vai trò | Dòng dưới |
|---|---|---|
| Chỉ Khai thác | Quản lý Khai thác | Trung tâm, toàn hệ thống |
| Chỉ Vé và khách hàng | Quản lý Vé và khách hàng | Trung tâm, toàn hệ thống |
| Cả hai | Quản lý Trung tâm | Khai thác · Vé và khách hàng |

Dùng cùng tên ở màn xác nhận phiên, màn chờ, tài khoản quản lý, nhật ký.

### E2. Menu
| Quản lý Khai thác | Tab trong trang |
|---|---|
| Hôm nay | |
| Báo động SOS | |
| Tuyến và lịch | Tuyến · Lịch chạy · Ngưỡng phân ca |
| Giá và thanh toán | Giá và chính sách · Tài khoản nhận tiền |
| Đơn vị vận tải | |
| Yêu cầu đã gửi | |
| Báo cáo | |
| Nhật ký thay đổi | |

| Quản lý Vé và khách hàng | Tab trong trang |
|---|---|
| Việc chờ | |
| Báo động SOS | |
| Khiếu nại | |
| Lượt nghi vấn | |
| Khách và thẻ | Tra cứu khách · Thẻ, chặn, nợ |
| Duyệt hồ sơ | Ưu đãi HSSV · CCCD |
| Phản ánh dịch vụ | |
| Báo cáo | |
| Nhật ký thay đổi | |

- **Cả hai cùng có:** SOS (việc an toàn, ai rảnh thì nhận; quy tắc báo giữ nguyên) và Nhật ký (docs cho cả hai).
- **Nhân viên, Thiết bị** rời menu chính, quyền xem giữ nguyên: Khai thác xem trong từng đơn vị; Vé và khách hàng mở từ lượt nghi vấn. URL cũ vẫn mở được.
- **Giữ cả hai:** một lần Trang chủ, SOS, Báo cáo, Nhật ký; phần còn lại chia hai nhóm có tiêu đề "Khai thác" và "Vé và khách hàng". Báo cáo cũng chia hai nhóm.
- Số trên menu lấy từ A2. Thêm trang mới vào `routing.ts` kèm phạm vi. Tìm nhanh chỉ ra trang người đó mở được.

### E3. Trang chủ (cùng URL `/center/dashboard`)
```
KHAI THÁC                                    VÉ VÀ KHÁCH HÀNG
Hôm nay, Chủ Nhật 27/12       [Tải lại]      Việc chờ, Chủ Nhật 27/12      [Tải lại]
Cần xử lý                                    Đến hạn trước
  Tuyến 19 bỏ 3 chuyến        [Xem đơn vị]     Quá 2 giờ  Khiếu nại #1001     [Xử lý]
  Hợp đồng SAMCO còn 28 ngày  [Gia hạn]        Admin trả lại  Khiếu nại #998  [Sửa]
  Admin từ chối: đổi giá      [Soạn lại]       Thẻ 7730 trên hai xe           [Xem lượt]
Mạng lưới hôm nay                            Hàng chờ
  Tuyến | Kế hoạch | Đã chạy | Trễ | Bỏ        Khiếu nại 4 · HSSV 12 · CCCD 3 · Nghi vấn 2
Đơn vị vận tải                               Khách đang nợ, thẻ đang chặn (số, bấm mở)
  Tên | Ca đang chạy | Lượt | Hợp đồng còn
```
- Tối đa 8 việc, còn lại "Xem thêm"; trống thì "Không có việc nào đang chờ". Mỗi dòng một nút đi thẳng tới chỗ làm.
- Người giữ cả hai: khối "Vé và khách hàng" trước vì có khách đang chờ, rồi tới "Khai thác". SOS chỉ hiện một lần, trên cùng.

### E4. Trang đơn vị vận tải (Khai thác)
Tách trang chi tiết `/center/companies/:id`, tab: Hồ sơ · Hợp đồng · Điều độ · Xe · Nhân viên · Thiết bị · Ca lệch · Chất lượng. Chỉ Hồ sơ và Hợp đồng có nút sửa. Trang Admin (`readOnly`) giữ như cũ.

### E5. Màu Vé và khách hàng
**Lý do đổi quy tắc:** docs không cho mỗi vai trò một màu vì Xanh, Đỏ, Vàng dành cho kết quả quét. Tím mận không trùng ba màu đó; nút chính cũng thôi dùng xanh, nên xanh chỉ còn nghĩa "tốt".

| Tên | Mã | Dùng cho |
|---|---|---|
| Mận chín | `#46283F` | Menu, tấm số liệu |
| Mận nổi | `#5F3A57` | Mục đang chọn, thẻ vai trò |
| Mận | `#6B3F62` | Nút chính, link, focus |
| Nền | `#F6F1F4` | Nền trang |
| Mặt thẻ | `#FFFDF7` | Thẻ, bảng, ô nhập |
| Vàng đồng | `#E9B44C` | Chỉ trong menu, tấm tối |

Phụ trợ: chữ `#2A1D27`; chữ phụ `#5E4C59`; viền ô nhập `#8A7384`.

Tương phản đã tính: chữ ngà trên menu 12,62, trên mục chọn 9,26, trên nút 8,22; vàng đồng trên menu 6,78, trên mục chọn 4,98; link trên nền 7,49; chữ trên nền 14,43; chữ phụ 7,09; viền ô nhập trên thẻ 4,24.

- Khung `.tb-app-shell--care`, biến `--vk-*` đặt một chỗ như khối `--it-*`; mở rộng quy tắc kiểm tĩnh. Hộp thoại, tìm nhanh, màn xác nhận phiên cũng phải đúng màu.
- Khai thác và người giữ cả hai dùng khung xanh hiện tại. Màu không phải dấu hiệu duy nhất: tên vai trò luôn hiện.
- Nhãn trạng thái, màu quét vé, logo, font, bo góc giữ nguyên.

### E6. Chung
- Bỏ mã trong nhãn: `(AB4)`, `(AB10)`, `(AB25)`, `(AC9)`, `(BE09)`. Dịch loại bút toán, cách quét, trạng thái ở Tra cứu khách. Ngày `dd/mm/yyyy`.
- 390 px: bảng cuộn trong `.tb-table-wrap` hoặc thành thẻ, mọi nút với tới được. Các lưới cố định cột ở trang Tuyến, Khiếu nại, Tra cứu, Đơn vị phải xếp dọc.

## F. Mock
- Thêm `ql.khaithac` (chỉ `CENTER_OPS`), `ql.khachhang` (chỉ `CENTER_CARE`); `ql.trungtam` giữ cả hai. Thêm tương ứng vào `db/seed/seed_m1.py`.
- Bổ sung API đang thiếu: hồ sơ HSSV, CCCD phía Trung tâm (hiện báo lỗi).
- Danh sách nhân viên của Trung tâm chỉ có `CREW`, `CASHIER` như backend; hiện mock trả cả Admin, Quản lý, IT.
- Thao tác làm đổi dữ liệu thật. Có sẵn: khiếu nại quá hạn, gần hạn, Admin trả lại, đang chờ Khai thác; nghi vấn đủ bốn loại đối tượng; đơn vị tạm ngừng; hợp đồng còn 28 ngày; yêu cầu bị từ chối; tuyến bỏ chuyến.

## G. Docs sửa cùng đợt
- 03-rbac: ma trận (ca lệch, báo cáo tách hai dòng, chất lượng phục vụ, chuyển Khai thác), mục "Hai phạm vi Trung tâm", tra cứu khách; `duoc-lam-khong-duoc-lam.md`.
- `complaint`, `change-approval` (Admin từ chối khoản hoàn), `service-feedback` (Khai thác xem số), `offline-sync`, `support-ticket`, `timetable-dispatch`, `company-onboarding`.
- `docs/06-api/moc-1.md`, `moc-2-3.md` (test đối chiếu cột đường dẫn và vai trò với mock, giữ đúng định dạng). `07-ui-ux/README.md` chỉ sửa dòng "Phân biệt vai trò trên Web Admin"; thêm cặp màu vào `tuong-phan-wcag.md`.

## Thứ tự và kiểm
1. A, tài khoản mock ở F → 2. B1, B2, C1, C2 (sai hoặc đứt quy trình) → 3. E1–E4, C5 → 4. B3, B4, B5, C3, C4 → 5. E5, E6, phần mock còn lại. Docs sửa cùng từng bước. Sau mỗi bước chạy typecheck, lint, test liên quan.
- **Backend:** mỗi dòng bảng A1 thử đủ bốn trường hợp: chỉ Khai thác, chỉ Vé và khách hàng, cả hai, Admin; kể cả xuất Excel. `center-attention`, `service-quality`, `ops-referrals` không lộ tên, số điện thoại, nội dung phản ánh.
- **B1:** kết luận và yêu cầu IT cùng thành công hoặc cùng hủy; gỡ nhãn đúng khi máy còn lượt khác đang mở; IT đơn vị khác không thấy yêu cầu.
- **B2:** Admin từ chối thì không có thông báo tới khách, gửi lại được, sổ cái không đổi. **B3:** tính lại không ghi gì.
- **C1–C4:** thiếu giấy phép bị từ chối; mở lại, gia hạn, chấm dứt đi hết luồng duyệt; hai lần lưu lịch cùng lúc chỉ ra một bản; bậc giá hở hoặc chồng bị từ chối.
- **Web:** menu và trang chủ của ba tài khoản; gõ thẳng URL của người kia ra "Không có quyền" và không gọi API. Test cũ sai vì hành vi mới thì sửa và nói rõ lý do.
- **Mắt:** đăng nhập lần lượt ba tài khoản ở 1440 px và 390 px; hai người đơn phạm vi phải khác nhau ngay ở màn xác nhận phiên.
- `npm run typecheck`, `npm run lint`, test `web/admin`, `packages/api-client`, backend trên `db_test` (`bash scripts/tb.sh test`).
- Handoff `context/handoffs/2026-12-27-tach-quan-ly-trung-tam.md` (đổi ngày theo lúc làm): theo mẫu, ghi rõ mục chưa làm, test chưa chạy.
