# Tài khoản, lịch chạy và điều độ (`timetable-dispatch`)

Tính năng: F5 (mở rộng) · Gói: P01, P10 (P05 phần phân công cho POS) · Trạng thái: đã làm (đặc tả 2026-12-21).

Quyết định và phạm vi code: [đặc tả 8.16](../00-dac-ta-tong-quan.md). Quy tắc ca (một vai trò, một tuyến, một xe; đổi xe thì kết ca, mở ca mới): [đặc tả mục 3](../00-dac-ta-tong-quan.md). Mở ca trên POS: [shift-reconciliation](shift-reconciliation.md).

## 1. Tài khoản nhân viên
- IT đơn vị tạo tài khoản `CREW`, `CASHIER` của đơn vị mình; Admin tạo tài khoản `MANAGER`, `IT`, `ADMIN` (một Admin làm có hiệu lực ngay, chốt 2026-12-28). Quyền chi tiết, chuyển đơn vị: [03-rbac](../03-rbac/README.md).
- Quản lý đơn vị chỉ xem và khóa khẩn cấp (bắt buộc ghi lý do, IT đơn vị nhận thông báo); mở khóa do IT đơn vị làm. Khóa không tự gỡ ca sắp tới, Quản lý đơn vị xếp người thay ở màn điều độ.
- Tạo, gán vai trò (tổ hợp được phép: [03-rbac](../03-rbac/README.md)), khóa/mở khóa; lịch sử đăng nhập (giờ, thiết bị).
  - Lịch sử đăng nhập: IT đơn vị và Quản lý đơn vị xem, chỉ nhân viên xe, thu ngân cùng đơn vị. Không gồm App Hành khách, không gồm phiên từ trước lần cho nghỉ việc gần nhất.
- Đặt lại mật khẩu: gửi link/OTP tới số điện thoại nhân viên. Người quản trị không bao giờ thấy hay nhập mật khẩu.
- Không tự khóa tài khoản đang dùng. Mọi thay đổi ghi `AuditLogs`.

## 2. Lịch chạy (chỉ Quản lý Trung tâm (Khai thác))
- Quản lý đơn vị không mở lịch chạy; chỉ nhận chuyến dự kiến khi sinh ca (mục 3).
- Theo tuyến × chiều (đi/về) × loại ngày (`WEEKDAY`, `SATURDAY`, `SUNDAY_HOLIDAY`).
- Nhập theo tần suất (`HEADWAY`: giờ đầu, giờ cuối, số phút mỗi chuyến, có thể khác ở khung cao điểm) hoặc danh sách giờ xuất bến (`LIST`); bắt buộc nhập thời gian chạy một chuyến (5–300 phút). Hệ thống sinh `PlannedTrips` (giờ xuất bến, giờ đến ước tính).
- Nhập hàng loạt từ CSV (`POST /api/v1/admin/timetables/import-csv`): hỗ trợ xem trước (`dry_run=true`) và báo lỗi từng dòng, đi qua đúng luật tạo lịch hiện có (`valid_from` sau hôm nay, chống trùng trong file và DB, tính lại `valid_to` của cả chuỗi phiên bản). Tệp có lỗi thì không ghi dòng nào (`422 CSV_IMPORT_INVALID`).
- Sửa/xóa trực tiếp (`PATCH`/`DELETE /api/v1/admin/timetables/{id}`): chỉ cho phép lịch chưa có hiệu lực (`valid_from > hôm nay`) và chưa sinh ca; lịch đã hiệu lực (`409 TIMETABLE_ACTIVE`) hoặc đã dùng sinh ca (`409 TIMETABLE_IN_USE`) bắt buộc tạo bản mới. Tạo, sửa, xóa và nhập CSV đều tính lại `valid_to` cho cả chuỗi cùng `(tuyến, chiều, loại ngày)` (bản sau bắt đầu ngày nào thì bản trước kết thúc ngày hôm trước, không chồng khoảng ngày, giữ nguyên khoảng trống có chủ ý nếu có, không đổi `valid_from` hay nội dung lịch đã có hiệu lực).
- Ngày hiệu lực bắt buộc sau hôm nay (`422 EFFECTIVE_DATE_INVALID`); không cho trùng cùng `(tuyến, chiều, loại ngày, ngày hiệu lực)` kể cả khi hai người lưu đồng thời (`409 TIMETABLE_EXISTS`, khóa giao dịch). Lưu xong báo danh sách ngày đã sinh ca theo lịch cũ để Khai thác báo đơn vị, không tự đổi ca. Có phiên bản, so sánh cũ/mới, xem từng chuyến, audit log.
- Nhập/xuất GTFS (`trips.txt`, `stop_times.txt`, `calendar.txt`) để dùng công cụ ngoài (**chưa làm**); dữ liệu OSM chỉ có tuyến và trạm, không có giờ.
- Lịch tham khảo cho bản demo (chốt 2026-12-24): `bash scripts/tb.sh load-timetables`, nguồn [mittohoa/toidi-data](https://github.com/mittohoa/toidi-data), không phải lịch chính thức; dữ liệu không commit vì bản quyền thuộc đơn vị công bố ([script](../../db/seed/load_timetables.py)).

## 3. Ca từ lịch chạy (Quản lý đơn vị)
- Một ca (`ShiftAssignments`) = 1 xe + 1 tuyến + khung giờ + danh sách chuyến dự kiến (đi/về xen kẽ). Xe có cả tài xế và tiếp viên thì hai phân công, một người giữ POS ([staff-app](staff-app.md)).
- "Sinh ca": chia chuyến dự kiến của tuyến trong ngày thành các ca theo số xe nhập vào; sửa tay được (chuyển chuyến sang ca khác).
- Tuyến theo số trạm có bật `READER` mà xe chưa có đầu đọc cửa ra → cảnh báo, vẫn phân được ([exit-confirm](exit-confirm.md)).
- Không tối ưu tự động số xe/số người (ngoài phạm vi).

## 4. Phân ca tuần (Quản lý đơn vị)
- Lưới nhân viên × ngày; gán ca vào ô. Hiện tổng giờ tuần so với mức cấu hình (ví dụ `29/48 giờ`, tuần tính từ thứ Hai đến Chủ nhật theo giờ Việt Nam) và báo rõ nếu vượt ngưỡng nào.
- Ràng buộc (ngưỡng do Quản lý Trung tâm (Khai thác) cấu hình ở `OpsSettings`, không cố định trong code): trùng giờ; vượt giờ làm tối đa trong ngày (`MAX_WORK_HOURS_DAY`, mặc định 10 giờ); vượt giờ làm tối đa trong tuần (`MAX_WORK_HOURS_WEEK`, mặc định 48 giờ, thứ Hai–Chủ nhật giờ Việt Nam); nghỉ giữa hai ca dưới mức tối thiểu (`MIN_REST_HOURS`, mặc định 12 giờ); lái xe liên tục quá mức (`MAX_DRIVING_CONTINUOUS_HOURS`, mặc định 4 giờ — chỉ xét cho `duty = DRIVER` dựa trên chuyến dự kiến của ca, hai chuyến cách nhau dưới 15 phút tính là lái liên tục; tổng thời lượng các chuyến trong chuỗi vượt ngưỡng sẽ cảnh báo); sai vai trò (ca POS cần `CREW`, ca quầy cần `CASHIER`); xe hết hạn phù hiệu hoặc ngày ngoài hợp đồng ([company-onboarding](company-onboarding.md)); nhân viên đang nghỉ (`StaffAbsences` đã duyệt).
- Căn cứ tham khảo cho giá trị mặc định: Điều 110 Bộ luật Lao động 2019 (nghỉ chuyển ca ít nhất 12 giờ) và Điều 64 Luật Trật tự, an toàn giao thông đường bộ 2024 sửa bởi Luật 118/2025/QH15 (giữ mức 4 giờ lái xe liên tục) — **cần đối chiếu văn bản gốc** trước khi trích vào báo cáo.
- Áp dụng trên mọi đường tạo/đổi ca (phân tay, gán người, chia ca từ lịch chạy, thay người, chuyển chuyến); chia tự động từ lịch chạy không được tự vượt `MAX_WORK_HOURS_DAY` và (với tài xế) `MAX_DRIVING_CONTINUOUS_HOURS`.
- Vi phạm cứng (trùng giờ, sai vai trò, xe, hợp đồng) → không cho lưu; vi phạm mềm (giờ làm ngày/tuần, nghỉ giữa ca, lái liên tục) → cảnh báo, lưu được kèm lý do.

## 5. Điều độ hôm nay (Quản lý đơn vị)
- Bảng ca trong ngày: nhân viên, xe, tuyến, trạng thái (Chưa mở / Đang chạy / Đã kết).
- Đánh dấu vắng, hoặc duyệt đơn xin nghỉ ([staff-app](staff-app.md)) → gợi ý người thay (cùng vai trò, rảnh trong khung giờ, không vi phạm ràng buộc cứng) → chọn → ca đổi người. Chỉ đổi được ca chưa mở.
- Xe hỏng khi ca đang chạy → không sửa ca đang mở: tiếp viên bấm "Kết thúc chuyến", chọn "Xe gặp sự cố", rồi kết ca (khi hàng đợi đã đồng bộ; máy POS cũng hỏng thì Quản lý đơn vị đóng ca cưỡng bức theo [shift-reconciliation](shift-reconciliation.md) và đánh dấu sự cố). Quản lý đơn vị tạo ca mới trên xe thay thế cho các chuyến còn lại. Khách chuyển xe: [scan-ticket](scan-ticket.md) mục "Chuyển xe do sự cố".
- POS nhận phân công mới ở lần đăng nhập sau. Mọi thay đổi ghi audit log.

## 6. Kế hoạch so với thực tế
- Ghép `Trips` (tiếp viên bấm "Bắt đầu chuyến") với `PlannedTrips` của ca: cùng chiều, chuyến dự kiến gần nhất chưa ghép, lệch tối đa 30 phút (mặc định ban đầu, chỉnh trong `OpsSettings`).
- Kết quả: đúng giờ / trễ N phút / bỏ chuyến (dự kiến không có chuyến thực) / ngoài lịch (chuyến thực không ghép được). Báo cáo tỷ lệ thực hiện theo tuyến, ngày.
- POS: màn "Lịch trình chuyến" hiện chuyến dự kiến của ca; màn Bắt đầu chuyến hiện "Chuyến kế: 07:24 chiều đi" và số phút trễ. Danh sách chuyến dự kiến tải xuống khi mở ca, xem được khi offline.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Đổi lịch chạy khi đã có ca sinh từ bản cũ | Ca đã sinh giữ nguyên; bản mới áp từ ngày hiệu lực, Quản lý đơn vị sinh lại ca cho các ngày sau đó |
| Nhân viên đăng nhập POS nhưng ca đã bị đổi người | POS báo "Bạn chưa được phân ca hôm nay" |
| Không có người thay phù hợp | Cảnh báo chuyến có nguy cơ bỏ; vẫn cho gán thủ công nếu chỉ vi phạm ràng buộc mềm |
| Tiếp viên chạy chuyến không có trong lịch | Vẫn soát vé bình thường; báo cáo ghi "ngoài lịch" |

## Tiêu chí nghiệm thu (đặc tả)
- Sinh ca từ lịch chạy ra đúng số chuyến; mỗi chuyến dự kiến thuộc đúng một ca.
- Gán trùng giờ hoặc sai vai trò không lưu được.
- Đánh dấu vắng gợi ý được người thay hợp lệ; ca đang mở không đổi được người.
- Báo cáo kế hoạch so với thực tế khớp với `Trips` đã chạy.
