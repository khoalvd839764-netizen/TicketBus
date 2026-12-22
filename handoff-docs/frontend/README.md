# Frontend: đưa giao diện Figma về code

- Thiết kế: [TicketBus – UI/UX Template](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt), mã khung (A1, G1, AA1…) là tên khung trên Figma. Quy tắc giao diện: [07-ui-ux](../../docs/07-ui-ux/README.md).
- Phạm vi: mọi khung trên Figma ([đặc tả 8.9](../../docs/00-dac-ta-tong-quan.md)). Danh sách gói và thứ tự: [README gốc](../README.md#frontend).

## Quy tắc chung
- TypeScript. App dùng Expo Router (`src/app`, mỗi file một màn), web dùng `src/pages`. File màn chỉ ghép giao diện; logic và gọi API nằm trong `src/features/<tên>`.
- Màu, cỡ chữ, khoảng cách lấy từ `packages/tokens`, không gõ thẳng mã màu trong màn.
- Chưa có backend: màn gọi `packages/api-client` ở chế độ giả lập, bật/tắt bằng biến môi trường. Màn không tự chứa dữ liệu mẫu.
- App không tính giá vé; giá luôn do server trả về (bản giả lập trả số cố định).
- Quyền phải kiểm ở server; ẩn menu theo vai trò chỉ để dễ dùng.
- Phím số để mở trạng thái là mẹo của prototype, không đưa vào code. Trạng thái giả lập đặt trong màn chỉ có ở bản dev.

**Một màn xong khi:** so ảnh chụp với khung Figma cùng kích thước không lệch bố cục, màu, chữ; có đủ trạng thái đang tải, rỗng, lỗi, mất mạng (khung nào Figma chưa vẽ thì dùng component chung); chữ to 130% không vỡ; kiểm kiểu và lint sạch.
