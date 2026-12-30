# Kiến trúc và công nghệ (Architecture & Tech Stack)

Bản trình bày dùng cho báo cáo. Nguồn chuẩn: [đặc tả mục 6, 8](../00-dac-ta-tong-quan.md), [README](README.md) (ranh giới module), [online-offline](online-offline.md).

## 1. Kiến trúc tổng thể

Hệ thống theo mô hình **Client – Server 3 tầng**: giao diện, xử lý nghiệp vụ, dữ liệu. Mọi yêu cầu đi qua một cổng vào chung.

```mermaid
flowchart TB
    subgraph C["Tầng giao diện"]
        P["App Hành khách"]
        S["App Soát vé (POS)<br/>và đầu đọc cửa ra"]
        Q["App Quầy"]
        N["App Nhân viên"]
        W["Web Admin"]
    end
    L[("SQLite<br/>trên máy POS")]
    G["nginx: cổng vào chung"]
    B["Backend FastAPI<br/>6 module, một chương trình"]
    D[("PostgreSQL")]
    X["Thanh toán, eKYC, OTP<br/>(giả lập)"]
    S --- L
    P --> G
    S --> G
    Q --> G
    N --> G
    W --> G
    G --> B
    B --> D
    B -.-> X
    B --> O["OSRM: đường đi bộ"]
```

| Quyết định | Chọn | Vì sao | Không chọn |
|---|---|---|---|
| Kiểu backend | Một chương trình chia module (Modular Monolith) | Nhóm nhỏ làm và vận hành được; quét vé và trừ tiền nằm trong một giao dịch | Microservices: phải tự giữ dữ liệu khớp giữa nhiều dịch vụ |
| Bên trong module | Clean Architecture 4 tầng | Quy tắc tính tiền tách khỏi web và database, dễ kiểm thử | Viết gộp: nhanh lúc đầu, khó sửa về sau |
| Khi mất mạng | Online là chính, POS có dự phòng offline | Có mạng thì server quyết định chính xác; mất mạng vẫn soát được vé | Offline là chính: dữ liệu luôn trễ |
| Giao tiếp | REST API, đường dẫn chia theo loại app | Đơn giản, dễ kiểm thử, dễ phân quyền | GraphQL, gRPC: thừa cho quy mô này |
| Việc định kỳ | Bộ hẹn giờ trong backend | Ít việc, không cần thêm dịch vụ | Redis, Celery |

## 2. Sáu module của backend

```mermaid
flowchart TD
    PO["pos_ops<br/>ca, chuyến, quét vé, đồng bộ, đối soát"]
    FW["fare_wallet<br/>ví, giá, thẻ, vé kỳ, nợ, chặn"]
    SC["scheduling<br/>xe, lịch chạy, phân ca, nghỉ, lương"]
    RC["route_crowding<br/>tuyến, trạm, hợp đồng, độ đông"]
    ID["identity<br/>đơn vị, tài khoản, phiên, thiết bị"]
    RP["reporting<br/>báo cáo, duyệt thay đổi, khiếu nại, phản ánh"]
    PO --> FW
    PO --> SC
    PO --> RC
    PO --> ID
    FW --> RC
    FW --> ID
    SC --> RC
    SC --> ID
    RC --> ID
    RP -.->|"đọc dữ liệu mọi module"| PO
```

- Mũi tên là chiều được gọi, không gọi ngược, nên không có hai module phụ thuộc vòng nhau.
- `reporting` đọc dữ liệu của mọi module (hình chỉ vẽ một đường cho gọn); phần báo cáo chỉ đọc, phần duyệt thay đổi, khiếu nại, phản ánh có ghi.

Mỗi module có 4 tầng:

| Tầng | Việc |
|---|---|
| `api` | Nhận yêu cầu, kiểm dữ liệu vào, trả kết quả |
| `application` | Điều phối các bước của một nghiệp vụ |
| `domain` | Quy tắc nghiệp vụ, không phụ thuộc web hay database |
| `infrastructure` | Đọc ghi database, gọi dịch vụ ngoài |

## 3. Công nghệ

| Phần | Công nghệ | Vì sao |
|---|---|---|
| Backend | Python, FastAPI, SQLAlchemy, Alembic | Viết nhanh, tự sinh tài liệu API, kiểm dữ liệu vào sẵn |
| Database | PostgreSQL | Giao dịch chặt chẽ, cần cho sổ cái tiền |
| Bốn app Android | TypeScript, React Native (Expo) | Một ngôn ngữ cho app và web; dùng được camera, NFC, GPS, đọc pin (`expo-battery`), chọn và thu nhỏ ảnh (`expo-image-picker`, `expo-image-manipulator`) |
| Dữ liệu trên POS | SQLite | Lưu lượt khi mất mạng, tắt máy không mất |
| Web Admin | TypeScript, React, Vite | Phổ biến, dùng chung kiểu dữ liệu với app |
| Cổng vào | nginx | Một địa chỉ cho mọi app, giới hạn số lần gọi |
| Chạy hệ thống | Docker Compose | Một lệnh chạy đủ backend, database, web, cổng vào, OSRM |
| Bản đồ (App Hành khách) | Leaflet, OpenStreetMap, MapTiler; tìm địa điểm từ Overture Maps, đường đi bộ bằng OSRM tự chạy | Dữ liệu miễn phí, không gửi vị trí khách ra ngoài |

## 4. Bảo mật

| Vấn đề | Cách làm |
|---|---|
| Đăng nhập | JWT kèm phiên lưu ở server, đăng xuất từ xa có hiệu lực ngay; Web Admin thêm OTP, nhớ trình duyệt 30 ngày |
| Mật khẩu | Băm Argon2 |
| Mã QR đi xe | Điện thoại tự ký bằng ECDSA, đổi mỗi 30 giây |
| Lượt lưu trên POS | Nối chuỗi bằng HMAC-SHA256, xóa bớt là bị phát hiện |
| Dữ liệu giữa các đơn vị | Server lọc theo đơn vị của tài khoản |

Chi tiết: [08-security](../08-security/README.md), [03-rbac](../03-rbac/README.md).

## 5. Triển khai bản demo

Backend, PostgreSQL, Web Admin, nginx và OSRM chạy trên một laptop bằng Docker Compose. Các app Android cài trên điện thoại, gọi về laptop qua cùng một mạng Wi-Fi. Phần lõi không cần Internet; nền bản đồ thì cần. Có thêm một bản demo trên AWS, chỉ dùng dữ liệu giả ([aws](../09-deployment/aws.md)).

## 6. Giới hạn của kiến trúc

- Backend là một chương trình duy nhất, nên khi nó dừng thì các app mất kết nối; riêng POS vẫn soát vé được.
- Muốn phục vụ số lượng thật thì chạy nhiều bản backend sau nginx và tách bộ hẹn giờ ra riêng; phiên đã nằm ở database nên làm được.
