## Hiệu ứng Web Admin và tự deploy
- Ngày: 2026-12-26 · Gói: P10, P02 · Công cụ: Claude Code · Trạng thái: xong, người dùng đã duyệt

### Kết quả
- Web Admin có màn chờ và bộ chuyển động mới ([ui-ux](../../docs/07-ui-ux/README.md) mục "Chuyển động trên Web Admin").
- Deploy tự chạy khi CI của lần push lên `main` xanh ([aws](../../docs/09-deployment/aws.md)).

### Kiểm tra
- typecheck, lint, 31 test web, `web:build` qua; xem trên trình duyệt bằng API giả lập. `deploy.yml` mới chưa chạy thật trên GitHub.

### Còn lại, rủi ro
- Theo dõi lần tự deploy đầu tiên trên GitHub Actions.
- Server EC2 đang tắt thì job Deploy tự chạy sẽ đỏ.
