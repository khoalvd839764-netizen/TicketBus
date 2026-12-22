# Frontend: đưa giao diện Figma về code

- **Hình để đối chiếu có sẵn trong repo:** [docs/07-ui-ux/figma](../../docs/07-ui-ux/figma/README.md), 267 khung, mỗi khung một ảnh và một file số đo, xếp theo gói. Mở ra trước khi dựng màn.
- Thiết kế: [TicketBus – UI/UX Template](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt), mã khung (A1, G1, AA1…) là tên khung trên Figma. Quy tắc giao diện: [07-ui-ux](../../docs/07-ui-ux/README.md).
- Phạm vi: mọi khung trên Figma ([đặc tả 8.9](../../docs/00-dac-ta-tong-quan.md)). Danh sách gói và thứ tự: [README gốc](../README.md#frontend).

## Quy tắc chung
- TypeScript. App dùng Expo Router (`src/app`, mỗi file một màn), web dùng `src/pages`. File màn chỉ ghép giao diện; logic và gọi API nằm trong `src/features/<tên>`.
- Màu, cỡ chữ, khoảng cách lấy từ `packages/tokens`, không gõ thẳng mã màu trong màn.
- **App dùng component ở `packages/ui-mobile`, không tự vẽ lại.** Kiểu nút, nhãn, thanh dưới đặt tên theo component trên Figma; thiếu thì thêm vào đó, đối chiếu số đo Figma trước.
- Chữ luôn dùng `Txt` với `weight`; không dùng `Text` với `fontWeight`, vì Android sẽ rơi về font mặc định. Số tiền, số tuyến dùng `weight="number"`.
- Icon dùng `Icon` với tên trong `docs/07-ui-ux/icon`; không dùng emoji hay ký tự. Figma đổi icon thì xuất lại rồi chạy `npm --workspace=packages/ui-mobile run icons`.
- Thanh trạng thái dùng `SystemBars` của `react-native-edge-to-edge`; không dùng `StatusBar`, vì làm hỏng chế độ tràn màn hình. Lề trên dưới lấy từ safe area.
- Màn mẫu để làm theo: G1 (`mobile/passenger/src/features/auth/PhoneScreen.tsx`), H1 (`src/features/home/HomeScreen.tsx`). File màn chỉ nhận dữ liệu qua props; gọi API ở file route.
- Màn thử nằm ở `src/app/dev/`, chỉ mở được ở bản dev: `adb shell am start -a android.intent.action.VIEW -d "ticketbus-passenger://dev/components"`.
- Chưa có backend: màn gọi `packages/api-client` ở chế độ giả lập, bật/tắt bằng biến môi trường. Màn không tự chứa dữ liệu mẫu.
- App không tính giá vé; giá luôn do server trả về (bản giả lập trả số cố định).
- Quyền phải kiểm ở server; ẩn menu theo vai trò chỉ để dễ dùng.
- Phím số để mở trạng thái là mẹo của prototype, không đưa vào code. Trạng thái giả lập đặt trong màn chỉ có ở bản dev.

**Một màn xong khi:** đặt ảnh chụp cạnh ảnh khung trong `docs/07-ui-ux/figma` ở cùng kích thước, không lệch bố cục, màu, chữ; có đủ trạng thái đang tải, rỗng, lỗi, mất mạng (khung nào Figma chưa vẽ thì dùng component chung); chữ to 130% không vỡ; kiểm kiểu và lint sạch.
