# Đề xuất nâng cấp theo tác nhân (đã làm, chờ review)
Ngày: 2026-12-24 · Gói: P03, P10, P13 · Quyền hiện hành: [03-rbac](../docs/03-rbac/README.md). Làm mục nào thì đưa vào docs chuẩn trước.

Tiến độ 2026-12-25: **đã xong** IT1, IT2, IT8, IT9, IT10, hai điểm "Cần quyết định", tách Quản lý Trung tâm, phản ánh dịch vụ, ghi nhận nộp ngân hàng, "Docs cần thống nhất". Còn: đọc pin trên POS (cần thêm thư viện). Chi tiết: [handoff](handoffs/2026-12-24-nang-cap-tac-nhan.md).

## Đã chốt
- **Không** thêm Kiểm tra viên, kế toán, nhân sự, điều độ viên, tổng đài.
- **Không** làm nhập nhân viên từ Excel cho IT.
- **Không** làm kiểm tra xe đầu ca cho nhân viên xe.
- Người đóng ca cưỡng bức không được xử lý lệch của ca đó: đã làm, xem [shift-reconciliation](../docs/04-functions/shift-reconciliation.md).
- Đồng ý hướng các mục ở "Tác nhân khác"; chưa chốt lúc nào làm.

## IT đơn vị
Đủ việc cốt lõi: tài khoản, cho nghỉ việc, đổi số, thiết bị, phiên, nhận yêu cầu hỗ trợ. Còn thiếu:

### Đợt 1: docs đã yêu cầu, code chưa có hoặc chưa đủ
| # | Thiếu | Hiện trạng | Yêu cầu ở |
|---|---|---|---|
| IT1 | Xử lý ngay trong yêu cầu: gửi link đặt lại mật khẩu, mở khóa, duyệt hoặc thu hồi máy | `SupportTicketsPage.tsx` chỉ có Nhận, đổi số, Hoàn tất; IT phải sang màn khác | [support-ticket](../docs/04-functions/support-ticket.md), khung AF2 |
| IT2 | Lịch sử đăng nhập của nhân viên (giờ, máy) | Chỉ thấy lần đăng nhập gần nhất và phiên đang mở | [timetable-dispatch](../docs/04-functions/timetable-dispatch.md) mục 1 |

IT3–IT7 đã sửa 2026-12-24: [handoff](handoffs/2026-12-24-tac-nhan.md).

### Đợt 2: chức năng mới
- **IT8. Hỏi lại người gửi:** trao đổi trong yêu cầu; hiện phải ghi vào "Cách xử lý". Cần bảng mới.
- **IT9. Sức khỏe thiết bị:** lần liên lạc cuối, phiên bản app, pin, số lượt chưa đồng bộ; cảnh báo máy lâu không liên lạc. POS cần gửi thêm dữ liệu. Chỉ hiện số lượt chờ gửi, không hiện tiền, để giữ đúng quyền của IT.
- **IT10. Nhật ký thao tác của đơn vị:** chỉ tài khoản, thiết bị, phiên. Nhật ký hiện chỉ mở cho Admin và Quản lý Trung tâm.

Không thêm cho IT: phân ca, tiền, lương, lượt khách, đặt mật khẩu, xử lý máy nghi vấn.

## Tác nhân khác
| Ưu tiên | Tác nhân | Đề xuất |
|---|---|---|
| 1 | Khách hàng | Phản ánh dịch vụ (thái độ, bỏ trạm, để quên đồ); đơn vị trả lời, Trung tâm theo dõi. Khiếu nại hiện chỉ nhận chuyện trừ tiền sai |
| 2 | Quản lý đơn vị | Ghi nhận đã nộp tiền ngân hàng: số tiền, ngày, ảnh chứng từ |
| 3 | Quản lý Trung tâm | Tách hẳn hai phạm vi, đã chốt thiết kế: mục dưới. Làm sau IT1, IT2 |

## Tách Quản lý Trung tâm (người dùng chốt 2026-12-24, chưa code)
Tách hẳn, **không** có tài khoản cha toàn quyền: còn cha thì mọi người dùng cha, việc tách mất tác dụng.

| | Khai thác | Vé và khách hàng |
|---|---|---|
| Làm | Tuyến, giá, chính sách, lịch chạy, đơn vị vận tải, tài khoản nhận tiền, tắt khẩn cấp cách xác nhận xuống | Khiếu nại, hoàn tiền, nợ, thẻ bị chặn, hồ sơ ưu đãi, lượt và máy nghi vấn |
| Xem đủ số điện thoại khách | Không | Có, ghi nhật ký |
| Cả hai | SOS, tổng quan, báo cáo, xem nhân viên và thiết bị | như bên trái |

- Người giữ hợp đồng với đơn vị vận tải không kết luận lượt nghi vấn của đơn vị đó.
- Trung tâm ít người: Admin gán cả hai phạm vi cho một người, Admin thứ hai xác nhận. Thêm phạm vi thứ hai cũng phải qua xác nhận.
- Tài khoản `CENTER` đang có: khi chuyển đổi nhận cả hai phạm vi, Admin gỡ bớt sau.
- UML: "Quản lý Trung tâm" là tác nhân cha trừu tượng (SOS, báo cáo), hai tác nhân con kế thừa; không có tài khoản mang vai trò cha.
- **Cần migration:** `user_roles` có khóa chính `(user_id, role)` nên một người chưa giữ được hai phạm vi; `ck_user_roles_scope` cũng chỉ nhận `COMPANY`, `CENTER`. Web chọn một vai trò chính (`derivePrimaryRole`), nên người giữ cả hai cần menu gộp.
- Khi làm: sửa đặc tả mục 3 và ma trận [03-rbac](../docs/03-rbac/README.md) trước, rồi server, menu, test, Figma.

## Cần quyết định
- **Đơn giá lương lùi ngày:** Quản lý đơn vị đặt được `valid_from` trong quá khứ nên lương tạm tính của tháng đã qua đổi theo, chỉ có nhật ký ghi lại. Đề xuất: chỉ cho từ hôm nay trở đi, trừ lần đặt đầu tiên.
- **Đổi số của Quản lý, IT, Admin:** chưa vai trò nào làm được. Đề xuất: Admin soạn, Admin thứ hai xác nhận.

## Docs cần thống nhất
- Cổng thanh toán: đặc tả mục 3 ghi MoMo/VNPay, thực tế là VietQR khách tự xác nhận ([pham-vi](../docs/01-overview/pham-vi.md)).
- Khách vãng lai là tác nhân trong [đặc tả use case](../docs/diagrams/usecase/dac-ta-use-case.md) nhưng không có trong bảng 8 tác nhân.

## Thứ tự đề xuất
IT1 → IT2 → phản ánh dịch vụ → phần còn lại.
