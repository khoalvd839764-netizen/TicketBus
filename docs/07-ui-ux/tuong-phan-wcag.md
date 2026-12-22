# Đo tương phản màu WCAG 2.1 (`NFR15`)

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

## Ghi chú và rủi ro
- **Nhãn Tốt (chữ trên nền)** (`#15803D` trên `#DCF3E3`): **4.29:1** — Đạt chữ lớn.
- **Chữ vàng đồng trên xanh xe buýt (Kiểm rủi ro)** (`#E9B44C` trên `#075B3C`): **4.32:1** — Đạt chữ lớn.
- **Đường kẻ trên trắng ngà (UI border)** (`#CBD6CD` trên `#FFFDF7`): **1.47:1** — Chưa đạt.
- Cần kiểm thực tế ngoài nắng trên màn hình điện thoại thật đối với nền xanh đậm (`#06281C`, `#075B3C`).
