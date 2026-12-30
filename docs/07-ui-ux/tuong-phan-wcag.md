# Đo tương phản màu WCAG 2.1 (`NFR-UX-02`)

Nguồn màu: [tokens.json](tokens.json) (dùng chung trong `packages/tokens`).
Ngưỡng chuẩn WCAG AA: chữ thường **≥ 4.5:1**, chữ lớn (≥ 18pt / 14pt đậm) và thành phần UI **≥ 3.0:1**.

| Cặp màu | Chữ | Nền | Tỉ lệ | Đánh giá AA |
|---|---|---|---:|---|
| Chữ mực trên nền trắng ngà | `#13241B` | `#FFFDF7` | 15.93:1 | Đạt |
| Chữ phụ trên nền trắng ngà | `#4D5F55` | `#FFFDF7` | 6.70:1 | Đạt |
| Chữ mực trên khối nền | `#13241B` | `#EDF3EC` | 14.38:1 | Đạt |
| Chữ phụ trên khối nền | `#4D5F55` | `#EDF3EC` | 6.04:1 | Đạt |
| Chữ trắng ngà trên xanh xe buýt (Primary button) | `#FFFDF7` | `#075B3C` | 8.03:1 | Đạt |
| Chữ vàng đồng trên xanh động cơ (Glass panel) | `#E9B44C` | `#06281C` | 8.36:1 | Đạt |
| Chữ trắng ngà trên xanh động cơ (Glass body) | `#FFFDF7` | `#06281C` | 15.55:1 | Đạt |
| Chữ trắng ngà trên xanh xe buýt (Route badge) | `#FFFDF7` | `#075B3C` | 8.03:1 | Đạt |
| Chữ xanh động cơ trên vàng đồng (Route badge dark) | `#06281C` | `#E9B44C` | 8.36:1 | Đạt |
| Chữ trắng ngà trên đỏ từ chối (Danger button) | `#FFFDF7` | `#B91C1C` | 6.36:1 | Đạt |
| Chữ mực trên vàng đã quẹt (Warning button) | `#13241B` | `#FACC15` | 10.58:1 | Đạt |
| Chữ trắng ngà trên xám mất mạng (Offline badge) | `#FFFDF7` | `#59646B` | 5.97:1 | Đạt |
| Chữ trắng ngà trên xanh hợp lệ (POS GREEN) | `#FFFDF7` | `#15803D` | 4.93:1 | Đạt |
| Nhãn Tốt (chữ trên nền) | `#15803D` | `#DCF3E3` | 4.29:1 | Đạt chữ lớn |
| Nhãn Chờ (chữ trên nền) | `#7A4F00` | `#FDEEC8` | 6.19:1 | Đạt |
| Nhãn Xấu (chữ trên nền) | `#B91C1C` | `#FBE0DF` | 5.19:1 | Đạt |
| Nhãn Trung tính (chữ trên nền) | `#4D5F55` | `#EDF3EC` | 6.04:1 | Đạt |
| Chữ vàng đồng trên xanh xe buýt (Kiểm rủi ro) | `#E9B44C` | `#075B3C` | 4.32:1 | Đạt chữ lớn |
| Đường kẻ trên trắng ngà (UI border) | `#CBD6CD` | `#FFFDF7` | 1.47:1 | Chưa đạt |

## Web Admin (FE06)
Đo trên trình duyệt từ màu đang hiển thị (computed style) ở chế độ giả lập. Nút bị khóa không tính theo WCAG.

| Cặp màu (nơi dùng) | Chữ / viền | Nền | Tỉ lệ | Đánh giá AA |
|---|---|---|---:|---|
| Vàng đồng trên xanh xe buýt đậm thêm 8% (mục menu Admin, thẻ phiên Trung tâm, ô ca sáng và quầy) | `#E9B44C` | `#065437` | 4.78:1 | Đạt |
| Trắng ngà trên xanh đậm thêm 8% | `#FFFDF7` | `#065437` | 8.89:1 | Đạt |
| Vàng đồng trên xanh động cơ (menu Trung tâm, tấm quyền) | `#E9B44C` | `#06281C` | 8.36:1 | Đạt |
| Trắng ngà trên xanh xe buýt (nút chính, menu đơn vị và IT) | `#FFFDF7` | `#075B3C` | 8.03:1 | Đạt |
| Xanh xe buýt trên khối nền (thẻ phiên đơn vị) | `#075B3C` | `#EDF3EC` | 7.25:1 | Đạt |
| Mực trên khối nền (menu sáng) | `#13241B` | `#EDF3EC` | 14.38:1 | Đạt |
| Mực trên trắng ngà | `#13241B` | `#FFFDF7` | 15.93:1 | Đạt |
| Chữ phụ trên trắng ngà / khối nền | `#4D5F55` | `#FFFDF7` / `#EDF3EC` | 6.70:1 / 6.04:1 | Đạt |
| Nhãn Tốt (`--nhan-tot-chu-dam`) | `#116631` | `#DCF3E3` | 6.05:1 | Đạt |
| Nhãn Chờ | `#7A4F00` | `#FDEEC8` | 6.19:1 | Đạt |
| Nút nguy hiểm | `#B91C1C` | `#FFFDF7` | 6.36:1 | Đạt |
| Nút vàng đồng | `#13241B` | `#E9B44C` | 8.56:1 | Đạt |
| Mực trên dải cảnh báo đỏ / vàng | `#13241B` | `#FBE0DF` / `#FDEEC8` | 12.99:1 / 14.08:1 | Đạt |
| Viền ô nhập, thẻ chọn (`--mau-vien-nhap`) | `#75887C` | `#FFFDF7` | 3.71:1 | Đạt thành phần UI (≥ 3:1) |
| Đường kẻ bảng (trang trí) | `#CBD6CD` | `#FFFDF7` | 1.47:1 | Chỉ kẻ dòng |

Khác Figma để đạt AA: ba nền dùng xanh đậm thêm 8%, chữ nhãn Tốt đậm hơn, viền ô nhập đậm hơn.

## Web Admin — theme chung và màu nhấn vai trò (2026-12-29)
Biến `--web-*`, `--dv-*` trong `web/admin/src/index.css`, không sửa `packages/tokens`. Quy tắc dùng: [README](README.md) mục màu Web Admin.

| Cặp màu (nơi dùng) | Chữ / viền | Nền | Tỉ lệ | Đánh giá AA |
|---|---|---|---:|---|
| Trắng trên menu | `#FFFFFF` | `#06281C` | 15.81:1 | Đạt |
| Vàng đồng trên menu, tấm tối | `#E9B44C` | `#06281C` | 8.36:1 | Đạt |
| Chữ trên thẻ vai trò Admin | `#06281C` | `#E9B44C` | 8.36:1 | Đạt |
| Chữ trên thẻ vai trò Khai thác | `#06281C` | `#6FD0A0` | 8.44:1 | Đạt |
| Chữ trên thẻ vai trò Vé và khách hàng | `#06281C` | `#DCCBFA` | 10.52:1 | Đạt |
| Chữ trên thẻ vai trò Quản lý đơn vị | `#06281C` | `#FFFDF7` | 15.55:1 | Đạt |
| Chữ trên thẻ vai trò IT đơn vị | `#06281C` | `#5AB4E0` | 6.81:1 | Đạt |
| Nút chính, link | `#FFFFFF` / `#075B3C` | `#075B3C` / `#FFFFFF` | 8.17:1 | Đạt |
| Chữ mực trên nền trang | `#13241B` | `#F3F6F4` | 14.89:1 | Đạt |
| Chữ phụ trên nền trang / khối nền | `#4D5F55` | `#F3F6F4` / `#E6EFE9` | 6.26:1 / 5.80:1 | Đạt |
| Viền ô nhập trên nền trang | `#6F8277` | `#F3F6F4` | 3.76:1 | Đạt thành phần UI (≥ 3:1) |
| Chữ mực trên ca chờ | `#13241B` | `#D3E5DA` | 12.34:1 | Đạt |
| Chữ phụ trên ca xong | `#4D5F55` | `#E3E8E3` | 5.49:1 | Đạt |

## Ghi chú và rủi ro
- **Nhãn Tốt** (`#15803D` trên `#DCF3E3`): **4.29:1**, không đạt chữ thường (13px). Web Admin dùng `#116631`; app cần kiểm riêng.
- **Vàng đồng trên xanh xe buýt** (`#E9B44C` trên `#075B3C`): **4.32:1**, chỉ đạt chữ lớn (≥ 24px, hoặc ≥ 18,66px đậm).
- **Đường kẻ trên trắng ngà** (`#CBD6CD`): **1.47:1**, không dùng làm viền ô nhập.
- Cần kiểm thực tế ngoài nắng trên màn hình điện thoại thật đối với nền xanh đậm (`#06281C`, `#075B3C`).
