# Mô hình dữ liệu cốt lõi (Entities & Relationships)

Bản rút gọn dùng cho báo cáo: chỉ gồm 20 thực thể chính và cột quan trọng. Bản đầy đủ và là nguồn chuẩn: [ERD](../diagrams/erd/erd.md).

## Sơ đồ quan hệ

```mermaid
erDiagram
    TransportCompanies |o--o{ Users : "có nhân viên"
    TransportCompanies ||--o{ Routes : "khai thác"
    TransportCompanies |o--o{ Devices : "sở hữu"
    TransportCompanies ||--o{ Vehicles : "có xe"
    Users ||--|| Wallets : "có"
    Users ||--o{ UserRoles : "giữ"
    Users ||--o{ PhysicalCards : "sở hữu"
    Users ||--o{ Passes : "mua"
    Wallets ||--o{ WalletTransactions : "ghi sổ"
    Routes ||--o{ RouteVersions : "cách tính theo kỳ"
    FareGroups ||--o{ RouteVersions : "nhóm giá"
    FareGroups ||--o{ FareGroupPrices : "giá theo kỳ"
    Routes ||--o{ RouteStops : "gồm"
    Stops ||--o{ RouteStops : "nằm trên"
    Users ||--o{ ShiftAssignments : "được phân"
    Routes ||--o{ ShiftAssignments : "chạy tuyến"
    ShiftAssignments |o--o| Shifts : "mở thành"
    Devices ||--o{ Shifts : "mở trên máy"
    Shifts ||--o{ Trips : "gồm"
    Trips |o--o{ ScanLogs : "ghi lượt"
    Users |o--o{ ScanLogs : "đi xe"
    PhysicalCards |o--o{ ScanLogs : "quẹt bằng"
    ScanLogs |o--o{ WalletTransactions : "sinh giao dịch"

    Users {
        uuid id PK
        string phone UK
        string full_name
        uuid company_id FK "rỗng với khách"
        string status
    }
    Wallets {
        uuid id PK
        uuid user_id FK
        int debt_balance "tiền đang nợ"
    }
    WalletTransactions {
        uuid id PK
        uuid wallet_id FK
        string type "nạp, trừ lượt, hoàn, ghi nợ, trả nợ"
        int amount "âm là trừ"
        uuid scan_log_id FK
        string idempotency_key UK "chống ghi trùng"
    }
    PhysicalCards {
        uuid id PK
        string uid UK "mã thẻ NFC"
        uuid owner_user_id FK
        uuid managed_by_user_id FK "người thân"
        string status
    }
    Passes {
        uuid id PK
        uuid user_id FK
        string kind "ngày, tuần, tháng"
        timestamptz valid_until
    }
    Routes {
        uuid id PK
        string network "khóa cùng ref"
        string ref "số tuyến"
        uuid company_id FK
    }
    RouteVersions {
        uuid id PK
        uuid route_id FK
        uuid fare_group_id FK
        string fare_mode "đồng giá, theo số trạm"
        date valid_from
    }
    FareGroupPrices {
        uuid id PK
        uuid fare_group_id FK
        int base_fare
        date valid_from
    }
    ShiftAssignments {
        uuid id PK
        uuid user_id FK
        uuid route_id FK
        string vehicle_plate
        timestamptz start_at
        timestamptz end_at
    }
    Vehicles {
        uuid id PK
        uuid company_id FK
        string plate UK "biển số"
        string badge_no "phù hiệu"
        date badge_expires_on
    }
    Shifts {
        uuid id PK
        uuid shift_assignment_id FK
        uuid device_id FK
        int cash_collected "phải nộp"
        int cash_received "thực nhận"
        string status
    }
    Trips {
        uuid id PK
        uuid shift_id FK
        string direction "đi, về"
        timestamptz started_at
    }
    ScanLogs {
        uuid id PK "máy POS tự sinh"
        uuid trip_id FK
        uuid user_id FK "rỗng với vé lẻ"
        string method "QR, NFC, CCCD, tiền mặt"
        string tap "lên, xuống"
        string mode "có mạng, mất mạng"
        timestamptz scanned_at
        int fare_charged
    }
```

Ca được phân lưu biển số xe (`vehicle_plate`) như một bản chụp, nên xe ngừng dùng thì ca cũ vẫn giữ đúng thông tin.

`Blacklist` không vẽ đường nối, vì một dòng có thể chặn thẻ, tài khoản, thiết bị hoặc mã QR của trẻ em (`target_type`, `target_id`).

## Các thực thể

| Nhóm | Thực thể | Lưu gì |
|---|---|---|
| **Người và máy** | `TransportCompanies` | Đơn vị vận tải |
| | `Users`, `UserRoles` | Khách, nhân viên, quản lý; một người có thể giữ nhiều vai trò |
| | `Devices` | Điện thoại khách, máy POS, đầu đọc cửa ra, máy quầy |
| **Tiền và vé** | `Wallets`, `WalletTransactions` | Ví và sổ cái: mọi lần tiền vào, ra |
| | `PhysicalCards` | Thẻ NFC, chỉ là mã định danh, không chứa tiền |
| | `Passes` | Vé ngày, tuần, tháng |
| | `Blacklist` | Thẻ, tài khoản bị chặn vì mất, nợ, nghi sao chép |
| **Tuyến và giá** | `Routes`, `Stops`, `RouteStops` | Tuyến, trạm và thứ tự trạm trên từng chiều |
| | `RouteVersions` | Tuyến thuộc nhóm giá nào, tính theo cách nào, từ ngày nào |
| | `FareGroups`, `FareGroupPrices` | Nhóm giá và giá gốc theo từng thời kỳ |
| **Vận hành** | `Vehicles` | Xe của đơn vị, số và hạn phù hiệu |
| | `ShiftAssignments` | Ca được phân: ai, tuyến nào, xe nào, giờ nào |
| | `Shifts`, `Trips` | Ca thực tế và các chuyến trong ca |
| | `ScanLogs` | **Từng lượt lên, xuống xe; trung tâm của hệ thống** |

## Quan hệ quan trọng

| Quan hệ | Loại | Ý nghĩa |
|---|---|---|
| Users – Wallets | 1 – 1 | Mỗi người một ví, thẻ và QR dùng chung ví đó |
| Users – PhysicalCards | 1 – n | Một người có nhiều thẻ; thẻ có thể do người thân quản lý hộ |
| Routes – Stops | n – n | Qua bảng `RouteStops`, có thứ tự và chiều |
| ShiftAssignments – Shifts | 1 – 0..1 | Ca được phân có thể chưa mở; đã mở thì chỉ một lần |
| Shifts – Trips – ScanLogs | 1 – n – n | Từ một lượt biết được ca, xe, tuyến và đơn vị |
| ScanLogs – WalletTransactions | 1 – n | Một lượt có thể trừ tiền, ghi nợ rồi hoàn chênh |

## Quy tắc dữ liệu

- **Số dư không lưu thành một con số để sửa:** số dư là tổng các dòng trong `WalletTransactions`.
- **Chỉ thêm, không sửa, không xóa:** `ScanLogs`, `WalletTransactions`, nhật ký ([05-database](README.md)).
- **Không ghi trùng:** mã lượt do máy POS tự sinh, gửi lại cùng mã thì không tạo lượt mới.
- **Giá và tuyến có ngày hiệu lực:** lượt cũ luôn tính theo giá tại thời điểm đi.
- **Tiền là số nguyên (đồng)**, không dùng số thập phân.
- **CCCD:** số chỉ lưu mã băm; eKYC và hồ sơ ưu đãi lưu thêm ảnh đối chiếu ([08-security](../08-security/README.md)).

## Vì sao không có bảng "Vé" (Tickets)?

Hệ thống tính tiền theo **tài khoản**, không theo tờ vé (Account-Based Ticketing). Khách không mua sẵn từng vé lượt mà nạp ví, lên xe thì quét và bị trừ tiền. Vì vậy "vé" không phải một vật cần lưu riêng:

| Loại vé | Bản chất | Lưu ở |
|---|---|---|
| Vé lượt | Một lần đi xe, trừ ví | `ScanLogs` và `WalletTransactions` |
| Vé ngày, tuần, tháng | Quyền đi xe trong một thời hạn | `Passes` |
| Vé lẻ tiền mặt | Một lần đi xe, trả tiền mặt, có số biên lai | `ScanLogs` (`method = CASH`, `receipt_no`) |

- **Tránh trùng dữ liệu:** thêm bảng `Tickets` thì mỗi lượt bị ghi ở hai nơi và có thể lệch nhau.
- **Hợp với lúc mất mạng:** máy POS chỉ cần ghi một lượt quét, không phải tạo vé trước rồi mới soát.
- **Đánh đổi:** muốn liệt kê mọi loại vé đã bán thì phải ghép `ScanLogs` với `Passes`; phần báo cáo làm việc này.
