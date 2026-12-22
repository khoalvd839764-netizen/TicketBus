# BE10 · Đơn vị vận tải, hợp đồng và xe

Thuộc: P03, P06, P10 · Cần trước: BE08, BE09 · Quy tắc chung: [README](README.md)

- Làm: hồ sơ, hợp đồng, giao tuyến, trạng thái đơn vị, danh sách xe và phù hiệu ([company-onboarding](../../docs/04-functions/company-onboarding.md)); đăng ký hàm áp thay đổi `COMPANY` với `core`.
- Bổ sung vào phân ca và mở ca: xét quyền với tuyến theo `ContractRoutes` tại ngày của ca; cho phép phân ca trước trong khoảng ngày hợp đồng khi đơn vị `PENDING` đã có xe còn phù hiệu; chặn xe hết phù hiệu, ngày ngoài hợp đồng khi phân ca; chặn mở ca khi đơn vị chưa `ACTIVE` hoặc tạm ngừng; tuyến đổi đơn vị vẫn giữ số liệu cũ cho đơn vị cũ.
- Việc định kỳ: nhắc hạn hợp đồng, phù hiệu; kích hoạt đơn vị tới ngày hợp đồng.
- Xong khi: đạt mọi tiêu chí nghiệm thu của `company-onboarding`.
