## Hiệu ứng Web Admin và tự deploy
- Ngày: 2026-12-26 · Gói: P10, P02 · Công cụ: Claude Code · Trạng thái: xong, người dùng đã duyệt

### Kết quả
- Web Admin có màn chờ và bộ chuyển động mới ([ui-ux](../../docs/07-ui-ux/README.md) mục "Chuyển động trên Web Admin").
- Deploy tự chạy khi CI của lần push lên `main` xanh ([aws](../../docs/09-deployment/aws.md)).

### Kiểm tra
- typecheck, lint, 31 test web, `web:build` qua; xem trên trình duyệt bằng API giả lập. Lần tự deploy đầu tiên (commit `53bdeae`) đã xanh ngày 2026-12-26.

### Còn lại, rủi ro
- Server EC2 đang tắt thì job Deploy tự chạy sẽ đỏ.

## Hiệu ứng màn đăng nhập Web Admin (Liquid Glass, đèn pin mật khẩu, chào mừng)
- Ngày: 2026-12-27 · Gói: P10 · Trạng thái: chờ người dùng duyệt

### Kết quả
- Đánh giá theo tiêu chí `heydamir/unslop`: bỏ radial wash, neon glow, drop-shadow, blinking dot, shimmer, chữ in hoa giãn; dùng icon nét `eye`/`eyeOff` trong `Icon.tsx`.
- `AuthShell.tsx`: nền xanh đậm tối giản kèm nhịp ánh sáng đơn sắc rất khẽ (`14s`) và 3 vệt tín hiệu xe mảnh trôi chậm (`18–24s`) dọc 3 đường tuyến phía sau thẻ **Liquid Glass** (`backdrop-filter: blur(28px) saturate(165%)`); đồng hồ ngày giờ thực TP.HCM + ca trực (`Asia/Ho_Chi_Minh`, `tabular-nums`) thay cho pill `GO`.
- `LoginPage.tsx`, `AuthShell.tsx` & `motion.css` (**focus đồng bộ, gọn và bảo mật**):
  - `AuthShell` hỗ trợ `dimLevel: "none" | "soft" | "deep"` — chọn **Tài khoản** dịu nhẹ (`0.16–0.22`), chuyển sang **Mật khẩu** dịu sâu vừa phải (`0.62–0.72`) để giữ rõ thẻ kính mờ.
  - Bỏ quầng sáng lớn tràn mép và **bỏ hẳn gợi ý nhóm vai trò theo tiền tố tài khoản** (tránh lộ quy tắc đặt tên tài khoản đăng nhập).
  - Hai ô cùng ngôn ngữ: icon đầu ô (`users`/`lock`), viền và vạch đáy vàng đồng, nâng nhẹ `-1px`; riêng ô **Mật khẩu** giữ nhãn ngà khi focus, chữ `Chế độ bảo mật` / `Đang hiện mật khẩu` và nón đèn pin ngang (`conic-gradient`) khi bấm icon mắt.
- `DashboardPage.tsx`, `index.css` & `motion.css`:
  - Biểu đồ **Lượt khách theo giờ** chuyển sang tương tác (`HourlyRidesChart`): rê chuột, bấm ghim hoặc phím mũi tên trái/phải đổi cột đang xem, thẻ tóm tắt full chiều ngang (`33,0%` / `67,0%`, sửa lỗi nhân 100 hai lần với `formatPercent`), đường trung bình (`TB <số>`) nét đứt, chiều cao biểu đồ `296px`.
  - Sửa bố cục màn rộng (`index.css`): `.tb-main` nới từ `1200px` lên `max-width: 1600px; margin-inline: auto;`, bỏ margin âm `-16px` của `.tb-hero` / `.tb-dash-grid`, lưới `.tb-dash-grid` chia tỷ lệ `1.25fr / 0.85fr`, `.tb-hero-kpis` chia `repeat(3, minmax(0, 1fr))` và `.tb-bar-col` co giãn `flex: 1 1 0; max-width: 72px`.
- `Sidebar.tsx`, `CommandPalette.tsx`, `App.tsx`, `roles.ts` & `index.css`: thu gọn menu dài theo chuẩn Stripe/Linear/Vercel — các mục cùng `section` gộp thành **1 dòng trên sidebar** (Trung tâm: 17 → 8 mục, Quản lý đơn vị: 14 → 7 mục, **hết thanh cuộn**), các trang con hiện thành **tab ngang (`tb-subnav`)** ngay đầu trang, giữ nguyên toàn bộ URL cũ & test; thêm hộp thoại **`Ctrl+K` / `Cmd+K` (`Tìm nhanh`)** lọc nhanh mọi trang.
- `Sidebar.tsx`, `roles.ts`, `App.tsx`, `index.css`, `motion.css` & `docs/07-ui-ux/README.md`: tách riêng menu **IT đơn vị** sang nền **xám đá tối (`theme: "it"`, pha từ `--mau-mat-mang`)** khác hẳn Admin (`#06281C`), Trung tâm (`#075B3C`) và Quản lý đơn vị (`#EDF3EC`), đồng thời phủ nền nội dung `.tb-app-shell--it` tông xám đá dịu (`11%` `--mau-mat-mang`) để không bị chói tương phản bên cạnh sidebar tối.
- `Sidebar.tsx`, `Icon.tsx` & `motion.css`: nâng cấp góc đăng xuất cuối menu thành thẻ tài khoản gọn (avatar chữ viết tắt, tên, vai trò, nút icon `logout` có hiệu ứng cảnh báo đỏ khi rê chuột), tương thích cả 4 nền menu (`admin`, `center`, `it`, `light`).
- `SupportTicketsPage.tsx` & `motion.css`: nâng cấp màn **Yêu cầu hỗ trợ kỹ thuật (`/it/support`, `/company/support`)** sang bố cục ITSM **Master–Detail** (tái dùng `.tb-cr-*`, `TicketActions`, `TicketThread`), 4 ô KPI lọc nhanh (`Ưu tiên trong ca`, `Mới`, `Đang xử lý`, `Chờ quản lý`), chip trạng thái + keycap `<kbd>J</kbd><kbd>K</kbd>`, tag `Loại · thiết bị` một dòng (sửa lỗi ô `<select>` kéo cao ở header).
- `ChangeRequestsPage.tsx`, `ChangeRequestDetailPage.tsx` & `motion.css`: nâng cấp màn **Chờ duyệt** sang bố cục **Master–Detail + Diff Trước → Sau** (tái dùng `buildComparisonRows` & `formatDateVn`), thêm chip lọc loại nhanh, đếm số mục ở tab `Chờ duyệt (N)`, nhãn cảnh báo cho mục nhạy cảm (`PAYEE`/`REFUND`), phím `J`/`K` hoặc mũi tên, và hộp nhập lý do từ chối ngay tại chỗ.
- `WelcomeSplash.tsx` & `App.tsx`: đăng nhập thành công (trực tiếp hoặc qua OTP) hiện màn chào Liquid Glass *"Chúc bạn có một ngày / làm việc tốt lành"* kèm vòng tròn dấu tích tự vẽ và thanh tiến độ 1,45 giây (có nút `Vào ngay` / Enter / Esc).

- Rà soát & dọn **`heydamir/unslop`** trên toàn bộ phần đã sửa:
  - Bỏ lưới `64px`, vòng cung, 3 lớp radial wash và tia chạy lặp trên nền `/login`; chỉ giữ chuyển sắc xanh đậm 1 hướng + 3 đường tuyến mảnh tĩnh sau thẻ Liquid Glass.
  - Bỏ `scale(1.12)` trên icon menu, curve nảy lò xo ở biểu đồ/modal và bóng xanh khi hover nút; chuẩn hóa một đường cong `cubic-bezier(0.22, 1, 0.36, 1)`. Giữ lại tia lướt `tb-glare` một lần trên tấm kính xanh (`.tb-hero`, `.tb-session-card`, `.tb-stats`, `.tb-diff`) theo yêu cầu người dùng.
  - Hạ `font-weight: 700` → `600`, đổi chip lọc `999px` → `8px` (`12px`/`16px` cho thẻ/panel), rút gọn copy giải thích thừa ở `/admin/change-requests` & `/admin/dashboard`, thêm keycap `<kbd>J</kbd><kbd>K</kbd>`, và rút `WelcomeSplash` xuống `1,45s`.

### Kiểm tra
- `typecheck`, `eslint`, 34/34 test web, `web:build` qua; không dùng mã màu cứng; tôn trọng `prefers-reduced-motion`; đã chạy `VITE_API_MODE=mock npm run web:dev` tại `http://localhost:5173/` và thử đăng nhập mẫu (`admin1` / `demo` / OTP `654321`).

### Còn lại
- Chờ người dùng xem trên local và chốt để cập nhật `docs/07-ui-ux/README.md`.

## Xe buýt 3D ở màn chờ và chào mừng
- Ngày: 2026-12-30 · Gói: P10 · Trạng thái: xong, người dùng đã duyệt

### Kết quả
- Quy tắc: [ui-ux](../../docs/07-ui-ux/README.md) mục "Chuyển động trên Web Admin". Component `Bus360.tsx`.

### Cần biết
- Vòng xoay là video H.264 60 hình/giây. Bản ảnh ghép 48 khung bị người dùng chê giật, đừng quay lại cách đó.
- Nền video in sẵn màu `--mau-xanh-dong-co`; đổi màu nền màn chờ thì phải xuất lại video.
- Model và script render (`build_vinbus.py`, `render_turntable.py`) nằm ở repo portfolio, thư mục `blender/`. Script chỉ ra ảnh PNG, ghép video bằng ffmpeg.
