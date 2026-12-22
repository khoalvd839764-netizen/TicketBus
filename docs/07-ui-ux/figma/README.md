# Khung Figma để đối chiếu khi code

Bản chụp ngày 2026-12-22 của [TicketBus – UI/UX Template](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt), 267 khung. Có sẵn trong repo nên không cần tài khoản Figma. Figma là bản gốc; Figma đổi thì phải chụp lại.

## Cách dùng
1. Tìm khung của gói ở bảng dưới, mở ảnh `.webp` để xem giao diện.
2. Mở `.txt` cùng tên để lấy số đo: vị trí, cỡ chữ, màu, bo góc, nội dung chữ. Đơn vị là px của Figma, bằng dp trên app và px trên web.
3. Ghép bằng component có sẵn ([ui-mobile](../../../packages/ui-mobile/src/index.tsx) cho app), không vẽ lại từng hình theo số đo.
4. Xong thì chụp màn ở đúng cỡ khung (app 360×800, quầy 1024×768, web 1440×900), đặt cạnh ảnh này. Khác có chủ ý thì ghi vào handoff.

Màu, cỡ chữ chung: [tokens.json](../tokens.json). Bảng component: [nút, nhãn, ô nhập, thanh dưới, menu](components.webp), [màu và chữ](foundations.webp). Icon: [icon/](../icon/). Logo, trống đồng: [logo/](../logo/), [hinh/](../hinh/).

**Lưu ý:** số liệu trên khung là minh họa. Mã QR là hình giả. Quy tắc nghiệp vụ theo docs; khung và docs khác nhau thì hỏi người dùng.

## Khung theo gói

### [FE02](../../../handoff-docs/frontend/FE02-app-hanh-khach-loi.md) · App Hành khách, phần lõi (15 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [G1 Nhập số điện thoại](hanh-khach/G1.webp) | [txt](hanh-khach/G1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-19) |
| [G2 Nhập mã OTP](hanh-khach/G2.webp) | [txt](hanh-khach/G2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-35) |
| [G4 Đổi điện thoại](hanh-khach/G4.webp) | [txt](hanh-khach/G4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-93) |
| [H1 Trang chủ](hanh-khach/H1.webp) | [txt](hanh-khach/H1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-123) |
| [H2 Mã QR lên xe](hanh-khach/H2.webp) | [txt](hanh-khach/H2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-237) |
| [J1 Số dư thấp](hanh-khach/J1.webp) | [txt](hanh-khach/J1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-384) |
| [J2 Đang nợ](hanh-khach/J2.webp) | [txt](hanh-khach/J2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-437) |
| [J3 Mã QR khi đang nợ](hanh-khach/J3.webp) | [txt](hanh-khach/J3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-487) |
| [J4 Điện thoại mất mạng](hanh-khach/J4.webp) | [txt](hanh-khach/J4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-513) |
| [K1 Nạp tiền](hanh-khach/K1.webp) | [txt](hanh-khach/K1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-562) |
| [K2 Đang chờ kết quả](hanh-khach/K2.webp) | [txt](hanh-khach/K2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-602) |
| [K4 Lịch sử ví](hanh-khach/K4.webp) | [txt](hanh-khach/K4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-668) |
| [L1 Lịch sử chuyến](hanh-khach/L1.webp) | [txt](hanh-khach/L1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-725) |
| [L2 Chi tiết một chuyến](hanh-khach/L2.webp) | [txt](hanh-khach/L2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-818) |
| [N1 Tài khoản](hanh-khach/N1.webp) | [txt](hanh-khach/N1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-1094) |

### [FE03](../../../handoff-docs/frontend/FE03-app-soat-ve-giao-dien.md) · App Soát vé (35 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [A1 Đăng nhập](pos/A1.webp) | [txt](pos/A1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-562) |
| [A2 Xác nhận ca](pos/A2.webp) | [txt](pos/A2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-582) |
| [A3 Bắt đầu chuyến](pos/A3.webp) | [txt](pos/A3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-625) |
| [A4 Chưa được phân ca](pos/A4.webp) | [txt](pos/A4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-677) |
| [A5 Sai đơn vị](pos/A5.webp) | [txt](pos/A5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=138-315) |
| [A6 Máy chờ duyệt](pos/A6.webp) | [txt](pos/A6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=166-325) |
| [A7 Máy không được duyệt](pos/A7.webp) | [txt](pos/A7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=166-346) |
| [B1 Màn quét, có mạng](pos/B1.webp) | [txt](pos/B1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-699) |
| [B2 Màn quét, mất mạng](pos/B2.webp) | [txt](pos/B2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-741) |
| [B3 Sơ đồ lộ trình](pos/B3.webp) | [txt](pos/B3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-784) |
| [B4 Menu ca](pos/B4.webp) | [txt](pos/B4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-858) |
| [B5 Lịch trình chuyến](pos/B5.webp) | [txt](pos/B5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-896) |
| [B6 Đồng bộ](pos/B6.webp) | [txt](pos/B6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=155-7241) |
| [B7 Nhắc đưa mã gần hơn](pos/B7.webp) | [txt](pos/B7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=166-366) |
| [B8 Chạy ngược chiều, chưa kết thúc chuyến](pos/B8.webp) | [txt](pos/B8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=166-410) |
| [C1 Xanh: hợp lệ](pos/C1.webp) | [txt](pos/C1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-939) |
| [C2 Xanh: mã QR in của trẻ](pos/C2.webp) | [txt](pos/C2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-954) |
| [C3 Đỏ: từ chối](pos/C3.webp) | [txt](pos/C3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-970) |
| [C4 Vàng: đã quẹt](pos/C4.webp) | [txt](pos/C4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-985) |
| [C5 Xanh: ghi nhận khi mất mạng](pos/C5.webp) | [txt](pos/C5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=75-998) |
| [D1 Mở ra là bán được](pos/D1.webp) | [txt](pos/D1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-79) |
| [D2 Nhiều vé, có tiền thối](pos/D2.webp) | [txt](pos/D2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-119) |
| [D3 Đã bán](pos/D3.webp) | [txt](pos/D3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-161) |
| [D4 Biên lai giấy](pos/D4.webp) | [txt](pos/D4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-201) |
| [D5 Máy in hết giấy](pos/D5.webp) | [txt](pos/D5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-238) |
| [D6 Hỏi lại khi bán nhiều vé](pos/D6.webp) | [txt](pos/D6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=166-550) |
| [E1 Quét CCCD người cao tuổi](pos/E1.webp) | [txt](pos/E1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-275) |
| [E2 Thêm trẻ em](pos/E2.webp) | [txt](pos/E2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-287) |
| [E3 Lượt thủ công](pos/E3.webp) | [txt](pos/E3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-325) |
| [E4 Lượt thủ công: chuyển xe do sự cố](pos/E4.webp) | [txt](pos/E4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=166-457) |
| [F1 Kết thúc chuyến](pos/F1.webp) | [txt](pos/F1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-350) |
| [F2 Kết ca, còn lượt chờ](pos/F2.webp) | [txt](pos/F2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-408) |
| [F3 Kết ca, đã gửi hết](pos/F3.webp) | [txt](pos/F3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-432) |
| [F4 Nộp tiền](pos/F4.webp) | [txt](pos/F4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-471) |
| [F5 Kết thúc chuyến: xe gặp sự cố](pos/F5.webp) | [txt](pos/F5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=166-489) |

### [FE06](../../../handoff-docs/frontend/FE06-web-admin-khung-tai-khoan-thiet-bi.md) · Web Admin: tài khoản, thiết bị, phân ca (32 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [AA4 Tài khoản quản lý](web-admin/AA4.webp) | [txt](web-admin/AA4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-1437) |
| [AA5 Thêm tài khoản quản lý](web-admin/AA5.webp) | [txt](web-admin/AA5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=88-1398) |
| [AA6 Sửa tài khoản quản lý](web-admin/AA6.webp) | [txt](web-admin/AA6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=98-1915) |
| [AA18 Phiên quản lý đang mở](web-admin/AA18.webp) | [txt](web-admin/AA18.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5638) |
| [AA19 Thêm Quản lý Trung tâm, cần Admin thứ hai](web-admin/AA19.webp) | [txt](web-admin/AA19.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=151-5926) |
| [AD2 Phân ca tuần](web-admin/AD2.webp) | [txt](web-admin/AD2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-2985) |
| [AD4 Nhân viên và đơn giá](web-admin/AD4.webp) | [txt](web-admin/AD4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-3324) |
| [AD5 Xem nhân viên](web-admin/AD5.webp) | [txt](web-admin/AD5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=98-1707) |
| [AD6 Khóa khẩn cấp tài khoản](web-admin/AD6.webp) | [txt](web-admin/AD6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=98-1796) |
| [AE1 Thiết bị](web-admin/AE1.webp) | [txt](web-admin/AE1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-3520) |
| [AE8 Thu hồi máy khẩn cấp](web-admin/AE8.webp) | [txt](web-admin/AE8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-6495) |
| [AE17 Duyệt máy khẩn cấp](web-admin/AE17.webp) | [txt](web-admin/AE17.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=170-6548) |
| [AF3 Nhân viên](web-admin/AF3.webp) | [txt](web-admin/AF3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=94-1583) |
| [AF4 Thêm nhân viên](web-admin/AF4.webp) | [txt](web-admin/AF4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=88-1512) |
| [AF5 Sửa vai trò nhân viên](web-admin/AF5.webp) | [txt](web-admin/AF5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=88-1623) |
| [AF6 Thiết bị](web-admin/AF6.webp) | [txt](web-admin/AF6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=94-1710) |
| [AF8 Duyệt máy mới](web-admin/AF8.webp) | [txt](web-admin/AF8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-8699) |
| [AF9 Phiên đang mở của đơn vị](web-admin/AF9.webp) | [txt](web-admin/AF9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5398) |
| [AF10 Cho nghỉ việc](web-admin/AF10.webp) | [txt](web-admin/AF10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=151-6056) |
| [AF11 Thêm nhân viên: số đang thuộc đơn vị khác](web-admin/AF11.webp) | [txt](web-admin/AF11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=151-6198) |
| [AF12 Duyệt nhiều máy mới](web-admin/AF12.webp) | [txt](web-admin/AF12.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=170-6347) |
| [AG1 Đăng nhập](web-admin/AG1.webp) | [txt](web-admin/AG1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5070) |
| [AG2 Nhập mã xác nhận](web-admin/AG2.webp) | [txt](web-admin/AG2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5094) |
| [AG3 Phiên của Quản lý đơn vị](web-admin/AG3.webp) | [txt](web-admin/AG3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5125) |
| [AG4 Phiên của IT đơn vị](web-admin/AG4.webp) | [txt](web-admin/AG4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5165) |
| [AG5 Phiên của Quản lý Trung tâm](web-admin/AG5.webp) | [txt](web-admin/AG5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5205) |
| [AG6 Phiên của Admin](web-admin/AG6.webp) | [txt](web-admin/AG6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5245) |
| [AG7 Quên mật khẩu](web-admin/AG7.webp) | [txt](web-admin/AG7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5285) |
| [AG8 Đặt mật khẩu mới](web-admin/AG8.webp) | [txt](web-admin/AG8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5307) |
| [AG9 Tài khoản bị khóa](web-admin/AG9.webp) | [txt](web-admin/AG9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5332) |
| [AG10 Không phải đơn vị của tôi](web-admin/AG10.webp) | [txt](web-admin/AG10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5350) |
| [AG11 Hết phiên](web-admin/AG11.webp) | [txt](web-admin/AG11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=132-5374) |

### [FE07](../../../handoff-docs/frontend/FE07-web-admin-doi-soat-bao-cao-loi.md) · Web Admin: đối soát, chặn, nợ, báo cáo (25 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [AA1 Tổng quan](web-admin/AA1.webp) | [txt](web-admin/AA1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-1044) |
| [AA7 Báo cáo toàn hệ thống](web-admin/AA7.webp) | [txt](web-admin/AA7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-2139) |
| [AA12 Báo cáo: nợ, thất thu](web-admin/AA12.webp) | [txt](web-admin/AA12.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-3903) |
| [AA13 Báo cáo: đối soát tiền](web-admin/AA13.webp) | [txt](web-admin/AA13.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-4226) |
| [AB5 Tổng quan Trung tâm](web-admin/AB5.webp) | [txt](web-admin/AB5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-2477) |
| [AC1 Thẻ, chặn, nợ](web-admin/AC1.webp) | [txt](web-admin/AC1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-2221) |
| [AC4 Lượt nghi vấn](web-admin/AC4.webp) | [txt](web-admin/AC4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-2638) |
| [AC5 Báo cáo toàn hệ thống](web-admin/AC5.webp) | [txt](web-admin/AC5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-3322) |
| [AC6 Tài khoản đang nợ](web-admin/AC6.webp) | [txt](web-admin/AC6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-8664) |
| [AC7 Tất cả thẻ](web-admin/AC7.webp) | [txt](web-admin/AC7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-8963) |
| [AC8 Chi tiết thẻ bị chặn](web-admin/AC8.webp) | [txt](web-admin/AC8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-9277) |
| [AC10 Xem lượt nghi vấn](web-admin/AC10.webp) | [txt](web-admin/AC10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-9892) |
| [AC12 Báo cáo: nợ, thất thu](web-admin/AC12.webp) | [txt](web-admin/AC12.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-10549) |
| [AC13 Báo cáo: đối soát tiền](web-admin/AC13.webp) | [txt](web-admin/AC13.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-10890) |
| [AD7 Tổng quan đơn vị](web-admin/AD7.webp) | [txt](web-admin/AD7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-3491) |
| [AE2 Đối soát ca](web-admin/AE2.webp) | [txt](web-admin/AE2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-3686) |
| [AE3 Báo cáo](web-admin/AE3.webp) | [txt](web-admin/AE3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-3816) |
| [AE6 Đối soát: chờ nộp](web-admin/AE6.webp) | [txt](web-admin/AE6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-5838) |
| [AE7 Đối soát: đã khớp](web-admin/AE7.webp) | [txt](web-admin/AE7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-6176) |
| [AE11 Báo cáo: nợ, thất thu](web-admin/AE11.webp) | [txt](web-admin/AE11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-7396) |
| [AE12 Báo cáo: đối soát tiền](web-admin/AE12.webp) | [txt](web-admin/AE12.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-7746) |
| [AE14 Đối soát: bạn là người nhận tiền](web-admin/AE14.webp) | [txt](web-admin/AE14.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=153-5492) |
| [AE15 Nhập tiền đếm được](web-admin/AE15.webp) | [txt](web-admin/AE15.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=153-5623) |
| [AE16 Kết quả nhận tiền](web-admin/AE16.webp) | [txt](web-admin/AE16.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=153-5810) |
| [AE18 Đóng ca cưỡng bức](web-admin/AE18.webp) | [txt](web-admin/AE18.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=170-6647) |

### [FE08](../../../handoff-docs/frontend/FE08-api-moc-2-app-hanh-khach-mo-rong.md) · App Hành khách, mở rộng (25 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [G3 Xác thực danh tính](hanh-khach/G3.webp) | [txt](hanh-khach/G3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-59) |
| [G5 Chụp mặt sau CCCD](hanh-khach/G5.webp) | [txt](hanh-khach/G5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=149-711) |
| [G6 Chụp khuôn mặt](hanh-khach/G6.webp) | [txt](hanh-khach/G6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=149-744) |
| [H3 Đang trên xe](hanh-khach/H3.webp) | [txt](hanh-khach/H3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-253) |
| [H4 Xác nhận đã xuống](hanh-khach/H4.webp) | [txt](hanh-khach/H4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-311) |
| [H5 Đã hoàn tiền](hanh-khach/H5.webp) | [txt](hanh-khach/H5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-338) |
| [H6 Đang chờ xe rời trạm](hanh-khach/H6.webp) | [txt](hanh-khach/H6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=168-1371) |
| [J5 Chưa xác nhận được xuống xe](hanh-khach/J5.webp) | [txt](hanh-khach/J5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-539) |
| [J6 Vẫn đang ở gần xe](hanh-khach/J6.webp) | [txt](hanh-khach/J6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=168-1394) |
| [J7 Xe chưa ghé trạm này](hanh-khach/J7.webp) | [txt](hanh-khach/J7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=168-1411) |
| [K3 Mua vé ngày, tuần, tháng](hanh-khach/K3.webp) | [txt](hanh-khach/K3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-629) |
| [K5 Vé của tôi](hanh-khach/K5.webp) | [txt](hanh-khach/K5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=168-1428) |
| [K6 Xác nhận hủy vé](hanh-khach/K6.webp) | [txt](hanh-khach/K6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=168-1469) |
| [L3 Báo trừ tiền sai](hanh-khach/L3.webp) | [txt](hanh-khach/L3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-863) |
| [M1 Bản đồ và tìm tuyến](hanh-khach/M1.webp) | [txt](hanh-khach/M1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-899) |
| [M2 Chi tiết tuyến](hanh-khach/M2.webp) | [txt](hanh-khach/M2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-988) |
| [M3 Xem trước giá](hanh-khach/M3.webp) | [txt](hanh-khach/M3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-1051) |
| [M4 Tìm tuyến, chưa đăng nhập](hanh-khach/M4.webp) | [txt](hanh-khach/M4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=149-577) |
| [M5 Xem trước giá, chưa đăng nhập](hanh-khach/M5.webp) | [txt](hanh-khach/M5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=149-670) |
| [N2 Thẻ NFC](hanh-khach/N2.webp) | [txt](hanh-khach/N2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-1199) |
| [N3 Mã QR cho con](hanh-khach/N3.webp) | [txt](hanh-khach/N3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-1244) |
| [N4 Thêm con](hanh-khach/N4.webp) | [txt](hanh-khach/N4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-1276) |
| [N5 Ưu đãi học sinh, sinh viên](hanh-khach/N5.webp) | [txt](hanh-khach/N5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=77-1305) |
| [N6 Thông báo](hanh-khach/N6.webp) | [txt](hanh-khach/N6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=149-777) |
| [N7 Trợ giúp](hanh-khach/N7.webp) | [txt](hanh-khach/N7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=149-869) |

### [FE09](../../../handoff-docs/frontend/FE09-web-admin-gia-tuyen-duyet-khieu-nai.md) · Web Admin: giá, tuyến, duyệt, khiếu nại (22 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [AA2 Chờ duyệt](web-admin/AA2.webp) | [txt](web-admin/AA2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-1202) |
| [AA3 So sánh rồi duyệt](web-admin/AA3.webp) | [txt](web-admin/AA3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-1342) |
| [AA8 Nhật ký thay đổi](web-admin/AA8.webp) | [txt](web-admin/AA8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-2308) |
| [AA9 Duyệt chính sách](web-admin/AA9.webp) | [txt](web-admin/AA9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-3051) |
| [AA10 Duyệt hoàn tiền](web-admin/AA10.webp) | [txt](web-admin/AA10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-3310) |
| [AA15 Nhật ký: giá, chính sách](web-admin/AA15.webp) | [txt](web-admin/AA15.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-4862) |
| [AA16 Nhật ký: tuyến](web-admin/AA16.webp) | [txt](web-admin/AA16.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-5145) |
| [AA17 Nhật ký: tài khoản](web-admin/AA17.webp) | [txt](web-admin/AA17.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-5425) |
| [AB1 Tuyến](web-admin/AB1.webp) | [txt](web-admin/AB1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-1578) |
| [AB2 Soạn bảng giá mới](web-admin/AB2.webp) | [txt](web-admin/AB2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-1751) |
| [AB3 Chính sách theo tuổi và ưu đãi](web-admin/AB3.webp) | [txt](web-admin/AB3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-1892) |
| [AB4 Lịch chạy](web-admin/AB4.webp) | [txt](web-admin/AB4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-2041) |
| [AB10 Soạn thay đổi tuyến](web-admin/AB10.webp) | [txt](web-admin/AB10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-5708) |
| [AB11 Lịch chạy: thứ bảy](web-admin/AB11.webp) | [txt](web-admin/AB11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-4506) |
| [AB12 Lịch chạy: chủ nhật, lễ](web-admin/AB12.webp) | [txt](web-admin/AB12.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-4681) |
| [AB26 Trần giá ngày, tuần](web-admin/AB26.webp) | [txt](web-admin/AB26.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=170-6797) |
| [AB27 Giá vé ngày, tuần, tháng](web-admin/AB27.webp) | [txt](web-admin/AB27.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=170-6966) |
| [AC2 Duyệt hồ sơ HSSV](web-admin/AC2.webp) | [txt](web-admin/AC2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-2383) |
| [AC3 Xử lý khiếu nại](web-admin/AC3.webp) | [txt](web-admin/AC3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-2518) |
| [AC9 Danh sách khiếu nại](web-admin/AC9.webp) | [txt](web-admin/AC9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-9575) |
| [AC15 Khiếu nại chờ Admin](web-admin/AC15.webp) | [txt](web-admin/AC15.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=117-5440) |
| [AC16 Khiếu nại đã xong](web-admin/AC16.webp) | [txt](web-admin/AC16.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=117-5585) |

### [FE10](../../../handoff-docs/frontend/FE10-web-admin-dieu-do-don-vi-van-tai.md) · Web Admin: điều độ, hỗ trợ, đơn vị vận tải (37 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [AA11 Báo cáo: đúng lịch](web-admin/AA11.webp) | [txt](web-admin/AA11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-3577) |
| [AA14 Báo cáo: mất mạng](web-admin/AA14.webp) | [txt](web-admin/AA14.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-4544) |
| [AA20 Duyệt đơn vị vận tải](web-admin/AA20.webp) | [txt](web-admin/AA20.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=154-6832) |
| [AB6 Đơn vị vận tải: điều độ](web-admin/AB6.webp) | [txt](web-admin/AB6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-2646) |
| [AB7 Đơn vị vận tải: đối soát ca](web-admin/AB7.webp) | [txt](web-admin/AB7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-2815) |
| [AB8 Đơn vị vận tải: nhân viên](web-admin/AB8.webp) | [txt](web-admin/AB8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-2984) |
| [AB9 Đơn vị vận tải: thiết bị](web-admin/AB9.webp) | [txt](web-admin/AB9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-3153) |
| [AB13 Đơn vị B: điều độ](web-admin/AB13.webp) | [txt](web-admin/AB13.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-6021) |
| [AB14 Đơn vị B: đối soát ca](web-admin/AB14.webp) | [txt](web-admin/AB14.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-6373) |
| [AB15 Đơn vị B: nhân viên](web-admin/AB15.webp) | [txt](web-admin/AB15.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-6688) |
| [AB16 Đơn vị B: thiết bị](web-admin/AB16.webp) | [txt](web-admin/AB16.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-6997) |
| [AB17 Đơn vị C: điều độ](web-admin/AB17.webp) | [txt](web-admin/AB17.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-7335) |
| [AB18 Đơn vị C: đối soát ca](web-admin/AB18.webp) | [txt](web-admin/AB18.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-7684) |
| [AB19 Đơn vị C: nhân viên](web-admin/AB19.webp) | [txt](web-admin/AB19.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-8012) |
| [AB20 Đơn vị C: thiết bị](web-admin/AB20.webp) | [txt](web-admin/AB20.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-8321) |
| [AB21 Danh sách đơn vị vận tải](web-admin/AB21.webp) | [txt](web-admin/AB21.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=154-5652) |
| [AB22 Lập hồ sơ đơn vị vận tải](web-admin/AB22.webp) | [txt](web-admin/AB22.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=154-5899) |
| [AB23 Lập hồ sơ: tuyến bị trùng](web-admin/AB23.webp) | [txt](web-admin/AB23.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=154-6135) |
| [AB24 Chi tiết đơn vị vận tải](web-admin/AB24.webp) | [txt](web-admin/AB24.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=154-6375) |
| [AB25 Tạm ngừng đơn vị](web-admin/AB25.webp) | [txt](web-admin/AB25.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=154-6620) |
| [AC11 Báo cáo: đúng lịch](web-admin/AC11.webp) | [txt](web-admin/AC11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-10205) |
| [AC14 Báo cáo: mất mạng](web-admin/AC14.webp) | [txt](web-admin/AC14.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=115-11226) |
| [AD1 Điều độ hôm nay](web-admin/AD1.webp) | [txt](web-admin/AD1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-2799) |
| [AD3 Duyệt đơn xin nghỉ](web-admin/AD3.webp) | [txt](web-admin/AD3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=79-3197) |
| [AD9 Chia ca từ lịch chạy](web-admin/AD9.webp) | [txt](web-admin/AD9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-4858) |
| [AD10 Đổi đơn giá lương](web-admin/AD10.webp) | [txt](web-admin/AD10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-5188) |
| [AD13 Danh sách xe](web-admin/AD13.webp) | [txt](web-admin/AD13.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=155-6073) |
| [AD14 Thêm xe](web-admin/AD14.webp) | [txt](web-admin/AD14.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=155-6404) |
| [AD15 Thêm xe: có lỗi](web-admin/AD15.webp) | [txt](web-admin/AD15.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=155-6629) |
| [AD16 Ngừng dùng xe](web-admin/AD16.webp) | [txt](web-admin/AD16.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=155-6862) |
| [AE5 Yêu cầu hỗ trợ của đơn vị](web-admin/AE5.webp) | [txt](web-admin/AE5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=109-3829) |
| [AE9 Yêu cầu đã xong](web-admin/AE9.webp) | [txt](web-admin/AE9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-6753) |
| [AE10 Báo cáo: đúng lịch](web-admin/AE10.webp) | [txt](web-admin/AE10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-7043) |
| [AE13 Báo cáo: mất mạng](web-admin/AE13.webp) | [txt](web-admin/AE13.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-8091) |
| [AF1 Yêu cầu hỗ trợ](web-admin/AF1.webp) | [txt](web-admin/AF1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=94-2061) |
| [AF2 Xử lý yêu cầu](web-admin/AF2.webp) | [txt](web-admin/AF2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=94-2189) |
| [AF7 Yêu cầu đã xong](web-admin/AF7.webp) | [txt](web-admin/AF7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=116-8438) |

### [FE11](../../../handoff-docs/frontend/FE11-app-quay-dau-doc.md) · App Quầy và đầu đọc cửa ra (34 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [P1 Gắn vào xe, làm một lần](dau-doc/P1.webp) | [txt](dau-doc/P1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-499) |
| [P2 Chờ khách quẹt](dau-doc/P2.webp) | [txt](dau-doc/P2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-519) |
| [P3 Chờ khi mất mạng](dau-doc/P3.webp) | [txt](dau-doc/P3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-548) |
| [P4 Không cần quẹt](dau-doc/P4.webp) | [txt](dau-doc/P4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-578) |
| [P5 Chưa tải được lịch](dau-doc/P5.webp) | [txt](dau-doc/P5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-592) |
| [P6 Nhắc đưa mã gần hơn](dau-doc/P6.webp) | [txt](dau-doc/P6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=167-946) |
| [Q1 Đã xuống, có hoàn tiền](dau-doc/Q1.webp) | [txt](dau-doc/Q1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-622) |
| [Q2 Đã xuống, khi mất mạng](dau-doc/Q2.webp) | [txt](dau-doc/Q2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-633) |
| [Q3 Đã quẹt rồi](dau-doc/Q3.webp) | [txt](dau-doc/Q3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-644) |
| [Q4 Không thấy lượt lên](dau-doc/Q4.webp) | [txt](dau-doc/Q4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-655) |
| [Q5 Chưa đọc được](dau-doc/Q5.webp) | [txt](dau-doc/Q5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=76-666) |
| [U1 Mở ca](quay/U1.webp) | [txt](quay/U1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-695) |
| [U2 Nhận bàn giao: đếm trước](quay/U2.webp) | [txt](quay/U2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-782) |
| [U3 Kết quả bàn giao](quay/U3.webp) | [txt](quay/U3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-889) |
| [U4 Kết ca](quay/U4.webp) | [txt](quay/U4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-948) |
| [U5 Đăng nhập](quay/U5.webp) | [txt](quay/U5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=138-880) |
| [U6 Sai đơn vị](quay/U6.webp) | [txt](quay/U6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=138-900) |
| [U7 Máy chờ duyệt](quay/U7.webp) | [txt](quay/U7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=169-892) |
| [U8 Máy không được duyệt](quay/U8.webp) | [txt](quay/U8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=169-909) |
| [V1 Chờ khách](quay/V1.webp) | [txt](quay/V1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1012) |
| [V2 Thông tin khách](quay/V2.webp) | [txt](quay/V2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1108) |
| [V3 Nạp tiền mặt](quay/V3.webp) | [txt](quay/V3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1202) |
| [V4 Chọn lý do phục vụ](quay/V4.webp) | [txt](quay/V4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=150-1341) |
| [V5 Nhập OTP khi khách mất thẻ](quay/V5.webp) | [txt](quay/V5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=150-1206) |
| [V6 Tài khoản của chính mình](quay/V6.webp) | [txt](quay/V6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=150-1286) |
| [V7 Thông tin khách, khi khiếu nại](quay/V7.webp) | [txt](quay/V7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=150-1479) |
| [W1 Làm thẻ mới](quay/W1.webp) | [txt](quay/W1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1274) |
| [W2 Báo mất thẻ](quay/W2.webp) | [txt](quay/W2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1354) |
| [W3 Đổi thẻ lỗi miễn phí](quay/W3.webp) | [txt](quay/W3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1428) |
| [W4 Trả thẻ](quay/W4.webp) | [txt](quay/W4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1490) |
| [W5 Trả thẻ, vượt hạn mức tiền mặt](quay/W5.webp) | [txt](quay/W5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=169-925) |
| [X1 Hồ sơ học sinh, sinh viên](quay/X1.webp) | [txt](quay/X1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1555) |
| [X2 Ưu đãi người cao tuổi](quay/X2.webp) | [txt](quay/X2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1629) |
| [X3 Quầy mất mạng](quay/X3.webp) | [txt](quay/X3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-1682) |

### [FE12](../../../handoff-docs/frontend/FE12-app-nhan-vien.md) · App Nhân viên (42 khung)
| Khung | Số đo | Figma |
|---|---|---|
| [R1 Đăng nhập](nhan-vien/R1.webp) | [txt](nhan-vien/R1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-19) |
| [R2 Ca hôm nay, tài xế](nhan-vien/R2.webp) | [txt](nhan-vien/R2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-39) |
| [R3 Lịch cả tuần](nhan-vien/R3.webp) | [txt](nhan-vien/R3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-107) |
| [R4 Các chuyến trong ca](nhan-vien/R4.webp) | [txt](nhan-vien/R4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-181) |
| [R5 Thông báo](nhan-vien/R5.webp) | [txt](nhan-vien/R5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-221) |
| [R6 Ca hôm nay, tiếp viên](nhan-vien/R6.webp) | [txt](nhan-vien/R6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-449) |
| [R7 Ca hôm nay, thu ngân](nhan-vien/R7.webp) | [txt](nhan-vien/R7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-550) |
| [R8 Lịch cả tuần, thu ngân](nhan-vien/R8.webp) | [txt](nhan-vien/R8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-643) |
| [R9 Thông báo, thu ngân](nhan-vien/R9.webp) | [txt](nhan-vien/R9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-737) |
| [R10 Hôm nay làm thu ngân](nhan-vien/R10.webp) | [txt](nhan-vien/R10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1254) |
| [R11 Lịch cả tuần, hai vai trò](nhan-vien/R11.webp) | [txt](nhan-vien/R11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1399) |
| [R12 Hôm sau làm nhân viên xe](nhan-vien/R12.webp) | [txt](nhan-vien/R12.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1338) |
| [R13 Xác nhận đơn vị, nhân viên xe](nhan-vien/R13.webp) | [txt](nhan-vien/R13.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=138-1610) |
| [R14 Xác nhận đơn vị, thu ngân](nhan-vien/R14.webp) | [txt](nhan-vien/R14.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=138-1645) |
| [R15 Sai đơn vị](nhan-vien/R15.webp) | [txt](nhan-vien/R15.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=138-1680) |
| [S1 Lương tháng](nhan-vien/S1.webp) | [txt](nhan-vien/S1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-257) |
| [S2 Chi tiết một ca](nhan-vien/S2.webp) | [txt](nhan-vien/S2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-327) |
| [S3 Lương của thu ngân](nhan-vien/S3.webp) | [txt](nhan-vien/S3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-370) |
| [S4 Chi tiết một ca quầy](nhan-vien/S4.webp) | [txt](nhan-vien/S4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-769) |
| [S5 Lương tháng, hai vai trò](nhan-vien/S5.webp) | [txt](nhan-vien/S5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1470) |
| [S6 Lương tháng, tiếp viên](nhan-vien/S6.webp) | [txt](nhan-vien/S6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-510) |
| [T1 Đơn của tôi](nhan-vien/T1.webp) | [txt](nhan-vien/T1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-428) |
| [T2 Tạo đơn](nhan-vien/T2.webp) | [txt](nhan-vien/T2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-486) |
| [T3 Đang chờ duyệt](nhan-vien/T3.webp) | [txt](nhan-vien/T3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-524) |
| [T4 Bị từ chối](nhan-vien/T4.webp) | [txt](nhan-vien/T4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-553) |
| [T5 Nghỉ ốm gấp](nhan-vien/T5.webp) | [txt](nhan-vien/T5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=78-582) |
| [T6 Đơn của tôi, thu ngân](nhan-vien/T6.webp) | [txt](nhan-vien/T6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-836) |
| [T7 Tạo đơn, thu ngân](nhan-vien/T7.webp) | [txt](nhan-vien/T7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-913) |
| [T8 Đang chờ duyệt, thu ngân](nhan-vien/T8.webp) | [txt](nhan-vien/T8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-949) |
| [T9 Bị từ chối, thu ngân](nhan-vien/T9.webp) | [txt](nhan-vien/T9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-976) |
| [T10 Nghỉ ốm gấp, thu ngân](nhan-vien/T10.webp) | [txt](nhan-vien/T10.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1003) |
| [T11 Đơn của tôi, hai vai trò](nhan-vien/T11.webp) | [txt](nhan-vien/T11.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1510) |
| [T12 Tạo đơn, hai vai trò](nhan-vien/T12.webp) | [txt](nhan-vien/T12.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1537) |
| [TA1 Tài khoản](nhan-vien/TA1.webp) | [txt](nhan-vien/TA1.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=95-375) |
| [TA2 Báo lỗi](nhan-vien/TA2.webp) | [txt](nhan-vien/TA2.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=95-453) |
| [TA3 Theo dõi yêu cầu](nhan-vien/TA3.webp) | [txt](nhan-vien/TA3.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=95-499) |
| [TA4 Đổi mật khẩu](nhan-vien/TA4.webp) | [txt](nhan-vien/TA4.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=98-2342) |
| [TA5 Tài khoản, thu ngân](nhan-vien/TA5.webp) | [txt](nhan-vien/TA5.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1039) |
| [TA6 Báo lỗi, thu ngân](nhan-vien/TA6.webp) | [txt](nhan-vien/TA6.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1136) |
| [TA7 Theo dõi yêu cầu, thu ngân](nhan-vien/TA7.webp) | [txt](nhan-vien/TA7.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1180) |
| [TA8 Đổi mật khẩu, thu ngân](nhan-vien/TA8.webp) | [txt](nhan-vien/TA8.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1228) |
| [TA9 Tài khoản, hai vai trò](nhan-vien/TA9.webp) | [txt](nhan-vien/TA9.txt) | [mở](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt?node-id=128-1558) |

## Chụp lại khi Figma đổi
1. Xuất PDF từng khu trên Figma (mã khu ở `section` trong [khung.json](khung.json)), đặt tên theo khóa tương ứng.
2. Khung mới: thêm vào `khung.json`.
3. Chạy `python3 docs/src/build_figma_ref.py <thư mục PDF>` (cần `pymupdf`, `pillow`).
