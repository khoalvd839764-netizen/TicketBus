<p align="center">
  <img src="docs/07-ui-ux/logo/logo-chinh-512.png" width="240" alt="Logo TicketBus: đầu xe buýt, kính trước là trống đồng Ngọc Lũ và bản đồ Việt Nam">
</p>

<h2 align="center">Bộ nhận diện TicketBus</h2>

<p align="center">Đầu xe buýt, kính trước chứa trọn mặt trống đồng Ngọc Lũ; màu đồng chỉ sáng trong hình bản đồ Việt Nam.</p>

<table align="center">
  <tr>
    <td align="center"><img src="docs/07-ui-ux/logo/logo-chinh-192.png" width="96" alt="Logo chính"><br><sub>Logo chính<br>từ 96px</sub></td>
    <td align="center"><img src="docs/07-ui-ux/logo/logo-nho.svg" width="96" alt="Logo nhỏ"><br><sub>Logo nhỏ<br>dưới 96px</sub></td>
    <td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/07-ui-ux/logo/logo-mot-mau-trang.svg"><img src="docs/07-ui-ux/logo/logo-mot-mau.svg" width="96" alt="Logo một màu"></picture><br><sub>Một màu<br>máy in nhiệt</sub></td>
  </tr>
</table>

<table align="center">
  <tr>
    <td align="center"><img src="docs/07-ui-ux/logo/icon-app/passenger.svg" width="96" alt="Icon app Hành khách"><br><sub>Hành khách</sub></td>
    <td align="center"><img src="docs/07-ui-ux/logo/icon-app/pos.svg" width="96" alt="Icon app Soát vé (POS)"><br><sub>Soát vé (POS)</sub></td>
    <td align="center"><img src="docs/07-ui-ux/logo/icon-app/counter.svg" width="96" alt="Icon app Quầy"><br><sub>Quầy</sub></td>
    <td align="center"><img src="docs/07-ui-ux/logo/icon-app/staff.svg" width="96" alt="Icon app Nhân viên"><br><sub>Nhân viên</sub></td>
    <td align="center"><img src="docs/07-ui-ux/logo/icon-app/favicon.svg" width="96" alt="Favicon Web Admin"><br><sub>Web Admin</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/07-ui-ux/logo/bang-mau.svg" width="820" alt="Bảng màu: xanh xe buýt #075B3C, xanh động cơ #06281C, vàng đồng #E9B44C, trắng ngà #FFF9EC, mực #13241B">
</p>

<p align="center">
  Chữ thương hiệu <b>Barlow Bold</b> · Chữ giao diện <b>Be Vietnam Pro</b> · Chữ số <b>Saira SemiCondensed</b><br>
  <sub>Quy tắc dùng logo và màu: <a href="docs/07-ui-ux/README.md#logo">docs/07-ui-ux</a> · Logo TicketBus được giữ bản quyền, xem <a href="LICENSE.md">LICENSE.md</a></sub>
</p>

---

# TicketBus

> [!IMPORTANT]
> **Bản quyền © 2026 Lê Võ Đăng Khoa. Giữ toàn bộ bản quyền (All rights reserved).**
>
> Repo này công khai **để xem**, không phải mã nguồn mở.
> - **Được:** đọc trên GitHub, dẫn link; giảng viên được tải về chạy để chấm; cài thử file APK demo.
> - **Không được**, nếu chưa có sự đồng ý bằng văn bản: sao chép, sửa, phân phối lại, dùng để kiếm tiền, **nộp thành bài của mình**, dùng tên hoặc logo TicketBus.
> - Dữ liệu bản đồ © OpenStreetMap contributors (ODbL), theo giấy phép riêng.
>
> Toàn văn: [LICENSE.md](LICENSE.md) · Xin phép: mở một Issue.
>
> *View only. No copying, modification, redistribution, commercial use, or academic submission without written permission.*

Hệ thống bán vé và xác thực hành khách xe buýt công cộng TP.HCM (vé QR online + thẻ NFC offline). Đồ án môn Phân tích Thiết kế Hệ thống.

## Bắt đầu đọc
- Đặc tả đã chốt: [docs/00-dac-ta-tong-quan.md](docs/00-dac-ta-tong-quan.md)
- Chỉ mục tài liệu và lệnh dự án: [context/INDEX.md](context/INDEX.md)
- Tiến độ các gói công việc: [context/PACKAGES.md](context/PACKAGES.md)
- Quy trình cho AI cộng tác: [AGENTS.md](AGENTS.md)

## Cây thư mục

Đây là nơi chuẩn của cấu trúc repo. Thêm hoặc dời thư mục thì sửa ở đây.

Ký hiệu: ✅ đã có nội dung · ⬜ khung rỗng (chỉ có `.gitkeep`) · `Pxx` là gói công việc trong [context/PACKAGES.md](context/PACKAGES.md).

```
TicketBus/
├── README.md                  ✅ file này
├── LICENSE.md                 ✅ giấy phép: chỉ cho xem, giữ toàn bộ bản quyền
├── AGENTS.md, CLAUDE.md       ✅ quy trình cho AI (CLAUDE.md chỉ trỏ tới AGENTS.md)
├── .gitignore                 ✅ bỏ qua config.js, .env
├── config.js                  ✅ MapTiler key cho demo (gitignore, tạo bằng setup.sh)
├── setup.sh                   ✅ nhập MapTiler key vào config.js
├── docker-compose.yml         ✅ toàn hệ thống; kèm docker-compose.dev.yml, docker-compose.aws.yml (docs/09-deployment/)
├── scripts/                   ✅ tb.sh (chạy, test, sao lưu), apk.sh (build APK), check-config.sh, aws/
├── .env.example               ✅ chỉ ghi tên biến (P02)
│
├── backend/                   ✅ FastAPI + SQLAlchemy, Modular Monolith (P03–P06, P10)
│   ├── app/
│   │   ├── core/              ✅ dùng chung: config, giao dịch DB, phạm vi, audit, duyệt thay đổi, hẹn giờ, HMAC/ECDSA
│   │   └── modules/
│   │       ├── identity/        ✅ đơn vị vận tải, tài khoản, vai trò, phiên, thiết bị, thông báo, hỗ trợ (P03)
│   │       ├── fare_wallet/     ✅ ví, sổ cái, tính giá, vé kỳ, thẻ, nợ, chặn (P04)
│   │       ├── pos_ops/         ✅ ca, chuyến, quét, đồng bộ, nghi vấn, đối soát, khiếu nại (P05)
│   │       ├── scheduling/      ✅ xe, lịch chạy, phân ca, điều độ, nghỉ, lương (P10)
│   │       ├── reporting/       ✅ báo cáo, chỉ đọc (P10)
│   │       └── route_crowding/  ✅ tuyến, trạm, hợp đồng giao tuyến, độ đông (P06)
│   │           ├── api/             router FastAPI, schema request/response
│   │           ├── application/     use case
│   │           ├── domain/          entity, quy tắc nghiệp vụ, interface repository
│   │           └── infrastructure/  model SQLAlchemy, repository, gọi dịch vụ ngoài
│   └── tests/                 ✅
│
├── mobile/                    ✅ React Native (Expo), chỉ Android
│   ├── passenger/             ✅ App Hành khách (P07)
│   ├── pos/                   ✅ App Soát vé – POS, SQLite offline (P08)
│   ├── counter/               ✅ App Quầy, chỉ online (P09)
│   └── staff/                 ✅ App Nhân viên: ca, lương, xin nghỉ, báo lỗi (P13)
│
├── web/                       ✅ React + Vite
│   └── admin/                 ✅ Web Admin (P10)
│
├── packages/                  ✅ phần dùng chung, npm workspaces
│   ├── tokens/                ✅ màu, cỡ chữ, khoảng cách (app và web)
│   ├── api-client/            ✅ kiểu dữ liệu, gọi API, bản giả lập (app và web)
│   └── ui-mobile/             ✅ component của 4 app
│
├── gateway/                   ✅ nginx.conf – API Gateway (P02)
├── db/
│   ├── init/                  ✅ tạo ba tài khoản database
│   ├── migrations/            ✅ (P02)
│   └── seed/                  ✅ dữ liệu demo: 5 tuyến 01, 08, 19, 53, 150; mọi tuyến OSM; dữ liệu mẫu 30 ngày (P02)
│
├── data/                      ✅ dữ liệu OpenStreetMap (P06)
│   ├── raw/                   ✅ hcm_bus_raw.json, hcm_metro_raw.json, truy vấn Overpass q.txt, q_metro.txt
│   ├── processed/             ✅ routes.json – hình tuyến rút gọn cho demo; seed_routes.json – 5 tuyến demo, trạm đúng thứ tự, để nạp database
│   └── etl/                   ✅ build_demo.py, build_metro.py, build_seed_routes.py, all_routes_template.html
│
├── routing/                   ✅ image OSRM tính đường đi bộ
│
├── demo/                      ✅ demo bản đồ tĩnh sinh từ data/etl, và các mẫu giao diện đã duyệt
│   ├── index.html             ✅ chọn từng tuyến (dữ liệu nhúng sẵn)
│   ├── all-routes.html        ✅ toàn bộ tuyến bus
│   └── metro.html             ✅ tuyến metro và trạm buýt kết nối
│
├── docs/                      ✅ định nghĩa chuẩn của dự án (P01)
│   ├── 00-dac-ta-tong-quan.md ✅ đặc tả đã chốt
│   ├── 00-architecture/ … 09-deployment/  ✅ chi tiết theo mảng, link về đặc tả
│   ├── 07-ui-ux/              ✅ logo/, icon/, hinh/, tokens.json, tokens.css lấy từ Figma
│   ├── diagrams/              ✅ erd/ (Mermaid), usecase/ (SVG, PNG, PlantUML); ⬜ sequence/, architecture/
│   ├── tham-khao.md           ✅ nguồn tham khảo
│   ├── TicketBus-Tong-quan-nhom.pdf, TicketBus-Man-hinh.pdf  ✅ PDF tổng quan, PDF màn hình
│   └── src/
│       ├── build_usecase.py     ✅ sinh sơ đồ Use Case
│       ├── build_tu_dien.py     ✅ sinh từ điển dữ liệu từ ERD
│       ├── build_de_xuat_2026_12_22.py  ✅ script build bản hiện hành
│       ├── de-xuat-2026-12-22/  ✅ font và ảnh màn hình cho script trên
│       └── build_de_xuat_pdf.py  ✅ script build bản cũ
│
├── context/                   ✅ trạng thái làm việc giữa các phiên AI
│   ├── INDEX.md               ✅ đọc đầu tiên
│   ├── PACKAGES.md            ✅ gói công việc P01–P13
│   └── handoffs/              ✅ bàn giao sau mỗi task
│
├── handoff-docs/              ✅ kế hoạch, gói công việc và trạng thái từng gói (45 gói)
│   ├── frontend/              ✅ FE00–FE14
│   ├── backend/               ✅ BE00–BE15
│   ├── database/              ✅ DB01–DB04
│   ├── test/                  ✅ TS01–TS06
│   ├── tai-lieu/              ✅ TL01–TL04: đặc tả, sơ đồ UML, báo cáo còn thiếu
│   └── do-phu.md              ✅ yêu cầu nào do gói nào làm và kiểm
│
├── .temp/                     ✅ ghi chú tạm: chinh-figma.md (việc cần sửa trên Figma)
│
├── skills/                    ✅ skill theo lĩnh vực của dự án
│   └── ticketbus-context/     ✅
└── .claude/                   ✅ launch.json (server demo), skills → ../skills
```

### Quy tắc phụ thuộc trong backend
- Trong một module: `api → application → domain ← infrastructure`. `domain` không import gì của tầng khác hay của framework.
- `core/` không import từ `modules/`.
- Ranh giới giữa các module: [docs/00-architecture/README.md](docs/00-architecture/README.md).

## Chạy demo bản đồ
Chạy `python3 -m http.server 8000` rồi mở `http://localhost:8000/demo/`. Các lệnh khác xem [context/INDEX.md](context/INDEX.md).

Dữ liệu: © OpenStreetMap contributors (ODbL).
