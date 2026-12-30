# Task nhỏ: tài liệu

## PDF tổng quan cho nhóm
- Ngày: 2026-12-27 · Gói: P11 · Trạng thái: xong, chưa commit
- `docs/TicketBus-Tong-quan-nhom.pdf` là bản rút gọn, không phải nguồn chuẩn; trang 4 (tình trạng, việc còn lại) là ảnh chụp ngày 2026-12-27, cũ nhanh nhất.
- `docs/09-deployment/aws.md` còn ghi "chưa deploy lần nào" nhưng bản demo đã chạy (`/healthz` trả `ok`, job Deploy xanh ngày 2026-12-26). Chưa sửa.

## PDF màn hình để báo cáo, trang ảnh trên Figma
- Ngày: 2026-12-27 · Gói: P11, P12 · Trạng thái: xong, chưa commit
- `docs/TicketBus-Man-hinh.pdf`: 14 ảnh app thật; 6 màn có nhãn "Bản thiết kế" lấy từ Figma vì app chặn chụp mã QR và máy ảo không quét được QR.
- Chụp lại: build APK `x86_64` với `EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8080`, giữ lại bản release cũ để `apk.sh collect` không gom nhầm. Không build và chạy máy ảo cùng lúc (hết RAM).
- Database local có thêm dữ liệu mẫu hôm 27/12: một ca POS tuyến 19 đã kết (0 lượt) và một máy quầy đã duyệt.
- Lỗi thấy khi chụp, chưa sửa: Web Admin màn Lịch chạy và Khiếu nại lộ mã nội bộ trên giao diện (BE09, AB4, AC9...).

## PDF màn hình theo vai trò (thay bản 11 trang)
- Ngày: 2026-12-27 · Gói: P11 · Trạng thái: xong, chưa commit
- `docs/TicketBus-Man-hinh.pdf` 20 trang; sửa trực tiếp `docs/src/man-hinh-bao-cao/index.html` rồi chạy script dựng.
- Ảnh Web Admin chụp ở bản giả lập (`web-mock`), ẩn hộp báo động SOS khi chụp. Ảnh app di động vẫn là bản chụp trưa 27/12; màn Lương của App Nhân viên đã đổi code sau đó, chưa chụp lại.
- Màn "Ưu đãi HSSV" bỏ khỏi PDF vì bản giả lập hiện ảnh giấy tờ bị hỏng, chưa sửa.
- Trang 2–4 (phạm vi, làm một phần, ngoài phạm vi): nguồn là [pham-vi](../../docs/01-overview/pham-vi.md); cột "làm một phần" là tình trạng ngày 28/12, cũ nhanh, PDF giờ 23 trang.

## Đối chiếu báo cáo trên Google Docs
- Ngày: 2026-12-30 · Gói: P11 · Trạng thái: xong lượt đối chiếu, báo cáo còn dở
- [Báo cáo](https://docs.google.com/document/d/1ooQhtAaRmHAEAn6Lonzaw6GT_XL2RlzRq66OLPMUZS0/edit) trình bày Waterfall như bản kế hoạch, docs mô tả sản phẩm cuối; hai bên phải khớp, không ghi quá trình nâng cấp vào báo cáo (người dùng chốt 2026-12-30). Mục lục là bảng gõ tay, thêm nội dung thì phải sửa số trang.
- Mã yêu cầu đổi sang `FR-<nhóm>-<số>`, `NFR-<nhóm>-<số>` ở cả hai nơi (người dùng chốt 2026-12-30), 7 nhóm FR theo Bảng 4.1. Handoff cũ vẫn ghi mã FR01–FR58, NFR01–NFR20; tra mã cũ bằng `git show 4ce29a4:docs/02-requirements/danh-sach-yeu-cau.md`.
- Chương 4 báo cáo theo Kendall & Kendall (10th ed.), mỗi hình ghi số Figure và trang làm mẫu. Giữ số hình 4.1–4.16 vì [bảng phân công](https://docs.google.com/spreadsheets/d/1972ThSlR4q1gRg_hLnt9i05flfxCmFtcfvVhrp8I5fA/edit?gid=1701098745) đã giao người; tách hình thì thêm hậu tố a, b, c. Ô có nhãn "[Sửa 30/12]" là yêu cầu vẽ đã đổi.
- Hình 4.5 (Nhóm 1) vẽ từ Hình 4.4b (Nhóm 2), nên 4.4b phải chốt trước. 16 hình đều chưa dán vào báo cáo, hạn 03/01/2027.
- Chưa có nguồn cho số 2.432 phương tiện (mục 2.4.2, 3.2.2); các điều khoản của Nghị định 218/2026 chưa đối chiếu văn bản gốc.
