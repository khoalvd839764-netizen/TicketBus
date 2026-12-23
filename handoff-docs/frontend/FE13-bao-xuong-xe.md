# FE13 · Bấm xuống từ trên xe và POS kêu báo

Thuộc: P07, P08 · Cần trước: FE08, BE14 · Quy tắc chung: [README](README.md)

- Kiểu và giả lập cho [moc-4 mục 1](../../docs/06-api/moc-4.md) trong `packages/api-client`.
- App Hành khách: gửi tín hiệu ngay khi bấm; trạng thái "Đang chờ tới trạm"; tự chờ trạm kế khi vẫn trên xe. Luồng ở [exit-confirm](../../docs/04-functions/exit-confirm.md), sửa `src/logic/exit.ts`.
- POS: hỏi tín hiệu 3 giây một lần, bỏ trùng theo `id`, âm riêng, dải báo. Dải không che camera và không thay các dải nhắc đang có ở `scan.tsx`.
- Chưa có khung Figma: dựng theo component sẵn có.
- Xong khi: hai máy ảo cho thấy POS kêu trong 5 giây; tắt mạng POS thì app báo chưa tới xe mà vẫn hoàn tiền; API báo lỗi không chặn hoàn tiền; bộ test luồng xuống xe cũ còn xanh.
