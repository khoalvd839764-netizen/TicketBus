# Kế hoạch bổ sung App Nhân viên (đề xuất, chưa chốt)
Ngày: 2026-12-24 · Gói: P13, P10 · Hiện có: [staff-app](../docs/04-functions/staff-app.md).

## Đợt 1: sửa lỗi (xong 2026-12-24)
1. Đang mở ca thì mọi đơn xin nghỉ bị chặn, kể cả ngày khác (`scheduling/application/staff_service.py`, `_evaluate_absence`). Đã sửa: chỉ chặn khi khoảng nghỉ gồm ngày của ca đang mở.
2. Chọn "Từ ngày" sau "Đến ngày" thì báo lỗi ngay; nên tự đẩy "Đến ngày" theo.

## Đợt 2: thêm bằng dữ liệu đã có
3. Tổng giờ làm ngày, tuần và cảnh báo vượt ngưỡng, nghỉ giữa ca ngắn (ngưỡng `MAX_WORK_HOURS_DAY`, `MIN_REST_HOURS` đã có; hiện chỉ Web Admin thấy khi phân ca).
4. SOS cho tài xế không giữ POS (SOS hiện chỉ có trên POS, [sos-incident](../docs/04-functions/sos-incident.md)).

## Đợt 3: cần bảng và màn mới
6. Đổi ca giữa hai nhân viên, Quản lý đơn vị duyệt.
7. Nhắc hết hạn bằng lái, chứng chỉ (chưa lưu dữ liệu này).

## Không đề xuất
- Kiểm tra xe đầu ca (mục 5 cũ): người dùng bỏ 2026-12-24.
- Thông báo đẩy, số ngày phép còn lại: đặc tả đã loại.
- Đăng ký chọn ca theo thâm niên: quá lớn so với đồ án.

## Tham khảo
- Tính năng app vận tải (trang giới thiệu của nhà cung cấp): [TransitCheck](https://play.google.com/store/apps/details?id=com.revecorp.android.transitcheck&hl=en_US) (kiểm tra xe), [IntelliTransit](https://intellitransitinc.com/products/) (đổi ca, kiểm tra xe), [RouteSync](https://routesync.ai/platform/mobile-apps) (đổi ca, nghỉ).
- Giờ lái: báo đưa tin giới hạn 10 giờ/ngày, 48 giờ/tuần được chuyển sang theo Bộ luật Lao động từ 1/7/2026 ([VOV Giao thông](https://vovgiaothong.vn/newsaudio/bo-quy-dinh-lai-xe-khong-qua-10-gio-ngay-48-gio-tuan-d49720.html)); lái liên tục tối đa 4 giờ. Chưa đối chiếu văn bản gốc.
