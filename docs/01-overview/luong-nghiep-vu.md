# Luồng nghiệp vụ chính (Core User Flows)

Bản tóm tắt dùng cho báo cáo. Quy tắc chi tiết và trường hợp lỗi nằm ở file được dẫn trong từng luồng; khác nhau thì theo file đó.

| # | Luồng | Người tham gia |
|---|---|---|
| 1 | Đăng ký, nạp tiền, mua vé kỳ | Khách hàng |
| 2 | Lên xe khi có mạng | Khách hàng, nhân viên xe |
| 3 | **Lên xe khi mất mạng, đồng bộ sau** (điểm nhấn) | Khách hàng, nhân viên xe |
| 4 | Xuống xe, hoàn tiền chênh | Khách hàng |
| 5 | Ca làm việc và đối soát tiền | Quản lý đơn vị, nhân viên xe, thu ngân |
| 6 | Làm thẻ và nạp tiền ở quầy | Khách hàng, thu ngân |
| 7 | Khiếu nại trừ tiền sai | Khách hàng, Trung tâm (Vé và khách hàng), Admin |
| 8 | Đổi giá vé | Trung tâm (Khai thác), Admin |
| 9 | Thêm đơn vị vận tải | Trung tâm (Khai thác), Admin, Quản lý đơn vị, IT đơn vị |

## 1. Đăng ký, nạp tiền, mua vé kỳ

```mermaid
flowchart LR
    A["Nhập số điện thoại"] --> B["Nhập OTP"] --> D["Có ví và mã QR"]
    D -.-> C["Xác thực danh tính (giả lập),<br/>chỉ khi cần ưu đãi"]
    D --> E["Nạp tiền: VietQR khách tự xác nhận,<br/>hoặc cổng giả lập"] --> F{"Kết quả?"}
    F -- "Thành công" --> G["Cộng ví, trừ nợ trước nếu có"]
    F -- "Thất bại" --> E
    G --> H["Đi xe bằng ví"]
    G --> I["Mua vé ngày, tuần, tháng<br/>(trừ vào ví)"]
```

- Vé lượt không phải mua trước: quét khi lên xe thì trừ ví.
- Vé kỳ tính hạn từ lần quẹt đầu tiên.
- Quy tắc: [đặc tả mục 4, 5](../00-dac-ta-tong-quan.md).

## 2. Lên xe khi có mạng

```mermaid
flowchart TD
    A["Khách đưa QR, thẻ NFC hoặc CCCD"] --> B{"POS kiểm: mã thật,<br/>không bị chặn?"}
    B -- "Không" --> R["ĐỎ: từ chối, hiện lý do"]
    B -- "Có" --> C{"Đã quẹt trong<br/>chuyến này?"}
    C -- "Rồi" --> Y["VÀNG: không trừ tiền"]
    C -- "Chưa" --> D["Server tính giá"] --> E{"Đủ tiền?"}
    E -- "Có" --> G["XANH: trừ ví, cho lên"]
    E -- "Không" --> R
    R -.-> V["Khách có thể mua vé lẻ<br/>bằng tiền mặt"]
```

- Server không trả lời trong 700 ms thì chuyển sang luồng 3.
- Người từ 60 tuổi quét CCCD đi miễn phí, không cần tài khoản.
- Chi tiết: [scan-ticket](../04-functions/scan-ticket.md).

## 3. Lên xe khi mất mạng, đồng bộ sau

```mermaid
flowchart TD
    A["Khách quét QR hoặc thẻ,<br/>POS không có mạng"] --> B{"Mã thật, không bị chặn,<br/>chưa quẹt trong chuyến?"}
    B -- "Mã sai hoặc bị chặn" --> R["ĐỎ: từ chối"]
    B -- "Đã quẹt" --> Y["VÀNG"]
    B -- "Đạt" --> C["XANH: Đã ghi nhận.<br/>Lưu lượt vào máy"]
    C --> D["Có mạng lại:<br/>POS gửi từng lượt"]
    D --> E["Server bỏ lượt trùng,<br/>tính giá"] --> F{"Ví đủ tiền?"}
    F -- "Đủ" --> G["Trừ ví"]
    F -- "Thiếu" --> H["Ghi nợ, chặn tài khoản"]
    H --> I["Khách nạp tiền:<br/>tự trừ nợ, gỡ chặn"]
```

- POS không biết số dư nên không hiện giá.
- Mỗi lượt có mã riêng, gửi lại nhiều lần cũng chỉ trừ tiền một lần.
- Chi tiết: [online-offline](../00-architecture/online-offline.md), [offline-sync](../04-functions/offline-sync.md).

## 4. Xuống xe, hoàn tiền chênh

Chỉ áp dụng cho tuyến tính giá theo số trạm.

```mermaid
flowchart LR
    A["Lên xe: thu mức<br/>cao nhất của tuyến"] --> B{"Khi xuống xe"}
    B -- "Bấm nút trên app (POS kêu báo),<br/>rời xe rồi so vị trí điện thoại, trạm, xe" --> C["Server tính<br/>số trạm đã đi"]
    B -- "Quẹt ở đầu đọc<br/>cửa ra" --> C
    B -- "Quên xác nhận" --> D["Giữ mức đã thu,<br/>không phạt"]
    C --> E["Hoàn phần chênh vào ví"]
```

- Ví dụ tuyến 150: lên thu 15.000đ, đi 7 trạm giá 10.000đ, hoàn 5.000đ (số minh họa).
- Chi tiết: [exit-confirm](../04-functions/exit-confirm.md).

## 5. Ca làm việc và đối soát tiền

```mermaid
flowchart TD
    A["Quản lý đơn vị phân ca"] --> B["Nhân viên xe đăng nhập POS,<br/>xác nhận ca"]
    B --> C["Chạy chuyến: soát vé,<br/>bán vé lẻ"]
    C --> D{"Đã gửi hết lượt?"}
    D -- "Chưa" --> C2["Chờ có mạng để gửi"] --> D
    D -- "Rồi" --> E["Kết ca, nhận phiếu"]
    E --> F["Thu ngân đếm tiền,<br/>nhập số đếm được"]
    F --> G{"Khớp số phải nộp?"}
    G -- "Khớp" --> H["Ca đã đối soát"]
    G -- "Lệch" --> I["Quản lý đơn vị xử lý,<br/>ghi lý do"]
```

- Thu ngân nhập số đếm được **trước**, hệ thống mới hiện số phải nộp.
- Người nộp, người nhận và người xử lý lệch là ba người khác nhau.
- Chi tiết: [shift-reconciliation](../04-functions/shift-reconciliation.md).

## 6. Làm thẻ và nạp tiền ở quầy

```mermaid
flowchart LR
    A["Thu ngân mở ca,<br/>chọn lý do phục vụ"] --> B{"Khách cần gì?"}
    B -- "Thẻ mới" --> C["Nhập số điện thoại, OTP"] --> D["Thu cọc và tiền nạp"] --> E["Chạm thẻ mới,<br/>gắn vào tài khoản"]
    B -- "Nạp tiền" --> F["Chạm thẻ hoặc<br/>nhập số điện thoại"] --> G["Thu tiền mặt, cộng ví"]
    B -- "Mất thẻ" --> H["Xác nhận OTP"] --> I["Khóa thẻ cũ"] --> D
```

- Thẻ chỉ là mã định danh, tiền nằm trong ví ở server nên mất thẻ không mất tiền.
- Chi tiết: [card-lifecycle](../04-functions/card-lifecycle.md).

## 7. Khiếu nại trừ tiền sai

```mermaid
flowchart LR
    A["Khách chọn lượt đi,<br/>gửi trên app hoặc nhờ quầy"] --> B["Trung tâm (Vé và khách hàng)<br/>xem lượt gốc, tính lại"]
    B --> C{"Khách đúng?"}
    C -- "Không" --> D["Từ chối, ghi lý do"]
    C -- "Đúng" --> E{"Vượt ngưỡng hoàn?"}
    E -- "Không" --> G["Hoàn tiền vào ví"]
    E -- "Có" --> F{"Admin duyệt?"}
    F -- "Duyệt" --> G
    F -- "Từ chối" --> B
```

- Admin từ chối thì khiếu nại quay lại Trung tâm (Vé và khách hàng) để sửa số tiền hoặc tự kết luận; khách chưa nhận thông báo.
- Lượt gốc không bị sửa; tiền hoàn là một giao dịch mới trong sổ cái.
- Chi tiết: [complaint](../04-functions/complaint.md).

## 8. Đổi giá vé

```mermaid
flowchart LR
    A["Trung tâm (Khai thác) soạn<br/>giá mới, chọn ngày hiệu lực"] --> B["Gửi Admin"]
    B --> C{"Admin so sánh<br/>giá cũ và mới"}
    C -- "Từ chối" --> D["Trả lại kèm lý do"]
    C -- "Duyệt" --> E["Chờ tới ngày hiệu lực"] --> F["Server tính theo giá mới"]
```

- Trước ngày hiệu lực vẫn tính giá cũ; người soạn không tự duyệt được.
- Đổi chính sách ưu đãi và đổi tuyến đi theo cùng luồng này.
- Chi tiết: [change-approval](../04-functions/change-approval.md).

## 9. Thêm đơn vị vận tải

```mermaid
flowchart TD
    A["Trúng thầu hoặc được đặt hàng,<br/>ký hợp đồng (ngoài hệ thống)"] --> B["Trung tâm (Khai thác) lập hồ sơ:<br/>giấy phép, hợp đồng, tuyến"]
    B --> C{"Admin duyệt?"}
    C -- "Từ chối" --> B
    C -- "Duyệt" --> D["Admin tạo 2 Quản lý đơn vị,<br/>1 IT đơn vị"]
    D --> E["Đơn vị nhập xe,<br/>nhân viên, máy"]
    E --> F{"Đủ điều kiện,<br/>tới ngày hợp đồng?"}
    F -- "Chưa" --> E
    F -- "Đủ" --> G["Đơn vị hoạt động,<br/>mở ca chạy được"]
```

- Đơn vị vận tải không tự đăng ký; phải có giấy phép loại hình xe buýt và hợp đồng.
- Bị thu hồi giấy phép hoặc hết hợp đồng thì tạm ngừng: không mở ca mới, dữ liệu cũ giữ nguyên.
- Chi tiết: [company-onboarding](../04-functions/company-onboarding.md).
