# Overview

Trạng thái: đã chốt.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 1, 2, 3](../00-dac-ta-tong-quan.md).

## Tóm tắt
- **Đề tài:** hệ thống bán vé và xác thực hành khách xe buýt công cộng TP.HCM, vé Online (QR động) và thẻ Offline (NFC).
- **Bối cảnh:** đồ án môn Phân tích Thiết kế Hệ thống (PTTKHT). Làm theo nhóm.
- **Người dùng:** khách hàng (gồm khách vãng lai), nhân viên xe, thu ngân, quản lý, IT đơn vị, admin; hệ thống thuộc Trung tâm Quản lý Giao thông công cộng, nhiều đơn vị vận tải cùng dùng.
- **5 phần client:** App Hành khách, App Soát vé – POS, App Quầy, App Nhân viên (Android); Web Admin.
- **Ba trụ cột:** vận hành nhiều đơn vị vận tải; hỗ trợ hành khách trọn hành trình; soát vé ổn định khi mất mạng.
- **Điểm nhấn:** F1 + F2 – mất mạng vẫn soát vé dưới 1 giây (ghi nhận theo danh tính, kiểm chữ ký QR, blacklist, anti-passback), có mạng lại thì đồng bộ không trùng, tính giá và ghi nợ đúng; demo tắt/bật mạng.

## Phạm vi
- Trong phạm vi: F1–F12 trong đặc tả (mức ưu tiên Cốt lõi / Nên làm).
- Ngoài phạm vi: iOS; cổng thanh toán và định danh thật (chỉ mock); triển khai production.
- Ngoài phạm vi: **Metro**. Chỉ làm xe buýt (chốt 2026-12-16). Hướng mở rộng ghi trong báo cáo: một QR dùng chung buýt và Metro; cổng soát vé là app Android kiosk dùng chung lõi xác thực với POS; chạm vào/ra, giá theo ga; chuyển tuyến và giá trần tính chung.
- Danh sách chi tiết làm và không làm: [pham-vi.md](pham-vi.md).
- Đọc thẻ NFC thật: trong phạm vi, có viết code, **chưa kiểm thử** vì chưa có thiết bị có NFC ([đặc tả 8.4](../00-dac-ta-tong-quan.md)).
- Kế hoạch giả định 16 tuần (báo cáo, mục 2.5); hạn nộp thật chưa xác nhận.

## Phương pháp phân tích
- Quy trình **Waterfall 7 pha SDLC** theo Kendall & Kendall (*Systems Analysis and Design*, bản 10), trình bày ở [báo cáo](https://docs.google.com/document/d/1ooQhtAaRmHAEAn6Lonzaw6GT_XL2RlzRq66OLPMUZS0/edit). Lý do: quy tắc tiền và phân quyền chặt, cần chốt đặc tả trước khi cài đặt.
- Kết hợp hướng đối tượng (UML: Use Case + đặc tả, Activity, Sequence, Class, State, Component/Deployment) và hướng cấu trúc (BFD, DFD, từ điển dữ liệu, Structured English, bảng và cây quyết định).
- DFD vẽ Logical (ngữ cảnh, Diagram 0 gồm 7 tiến trình, Diagram 2 và 3) và Physical (chỉ tiến trình 3, soát vé), ký hiệu Gane & Sarson.

## Thuật ngữ
| Thuật ngữ | Nghĩa |
|---|---|
| POS | App Soát vé, chạy trên máy Android của đơn vị (đặc tả 8.19) |
| Anti-Passback | Quét lại cùng QR/thẻ trong cùng chuyến thì báo Vàng, không trừ tiền (đặc tả 8.10) |
| Xác nhận xuống | Bấm nút trên app hoặc quẹt đầu đọc cửa ra để được hoàn chênh (đặc tả 8.20) |
| Fare Capping | Giá trần ngày/tuần: vượt trần thì không trừ thêm |
| Transfer Window | Cửa sổ chuyển tuyến (mặc định 45 phút) được miễn chặng 2 |
| Trung tâm | Trung tâm Quản lý Giao thông công cộng TP.HCM, chủ hệ thống |
| Đơn vị vận tải | Công ty khai thác tuyến, vd Phương Trang, VinBus |
| Phù hiệu xe buýt | Giấy dán trên xe chứng nhận được chạy xe buýt, có thời hạn; hết hạn thì không phân ca |
| Khách vãng lai | Người chưa đăng nhập: xem tuyến, giá; đi xe bằng vé lẻ hoặc CCCD |
| Ghi nợ âm ví | Lượt offline khi ví không đủ tiền được ghi vào `debt_balance` |
| Nhóm giá | Gom tuyến (Nội thành, Ngoại thành, Liên tỉnh...) có cùng bảng giá |

## Thế nào là thành công
- Demo được luồng: mua vé → QR động → soát vé online → tắt mạng soát vé offline → bật mạng đồng bộ, server tính giá và ghi nợ đúng.
- TODO: tiêu chí chấm điểm của môn (nếu có).

## File con

- [bai-toan.md](bai-toan.md): hệ thống giải quyết bài toán gì (dùng cho báo cáo).
- [pham-vi.md](pham-vi.md): làm gì, không làm gì, hướng phát triển (dùng cho báo cáo).
- [nguoi-dung.md](nguoi-dung.md): ai dùng hệ thống, dùng app nào, làm gì (dùng cho báo cáo).
- [luong-nghiep-vu.md](luong-nghiep-vu.md): 9 luồng nghiệp vụ chính kèm sơ đồ (dùng cho báo cáo).
