## Timeline công việc để giao cho AI khác
- Ngày: 2026-12-22 · Gói: P01–P13 · Trạng thái: chờ giao

Mỗi **đợt** là một phần chức năng trọn vẹn: giao diện, backend và kiểm thử đi cùng nhau, xong là demo được. Giao mỗi AI **một đợt**, xong mới giao đợt kế.
Trạng thái từng gói nằm ở [handoff-docs](../../handoff-docs/README.md); file này chỉ nói gom và giao thế nào.

### Đang ở đâu
- Đặc tả, ERD, từ điển dữ liệu, kế hoạch gói: xong. **Chưa có code ứng dụng.**
- Đã chạy được: database trong Docker (`bash scripts/tb.sh init`, rồi `dev`), chưa có bảng nào; dữ liệu 5 tuyến demo.
- Máy ảo Android `Medium_Phone_API_37.2` đã tạo và chạy được, dùng cho hầu hết việc dựng app; `ANDROID_HOME` chưa đặt, SDK ở `~/Android/Sdk`. Từ máy ảo gọi backend bằng `10.0.2.2` hoặc `adb reverse`.
- **Bắt buộc máy thật**, không thay bằng máy ảo: kết luận Keystore của FE00, tốc độ quét QR, soát vé giữa hai máy, GPS ngoài đường. Chưa có máy thật thì ghi "chưa chạy".
- **Hình Figma có sẵn trong repo**: `docs/07-ui-ux/figma/README.md`, 267 khung kèm số đo, xếp theo gói. Dựng màn nào thì mở khung đó ra trước, xong thì chụp lại đặt cạnh.

### Thứ tự
```
Mốc 1:  1 → 2 → 3 → 4 → 5      (A chạy song song, sau TL01)
Mốc 2:  6 → 7 → 8
Mốc 3:  9 → 10 → B
```

| Đợt | Chức năng | Mốc | Gói, làm theo thứ tự này | Trạng thái | Đang giữ |
|---|---|---|---|---|---|
| 1 | Nền chạy được | 1 | [DB01](../../handoff-docs/database/DB01-postgres-bang-du-lieu-moc-1.md), [TL01](../../handoff-docs/tai-lieu/TL01-dac-ta-con-thieu.md), [FE00](../../handoff-docs/frontend/FE00-khung-token-spike-keystore.md), [BE00](../../handoff-docs/backend/BE00-khung-dang-nhap-tai-khoan.md) | chờ review | DB01, TL01, BE00 xong; FE00 chờ kiểm máy thật |
| 2 | Tài khoản, nhân viên, duyệt máy | 1 | [FE01](../../handoff-docs/frontend/FE01-hop-dong-api-moc-1.md), [FE06](../../handoff-docs/frontend/FE06-web-admin-khung-tai-khoan-thiet-bi.md), [BE01](../../handoff-docs/backend/BE01-thiet-bi-qr-tuyen-tram.md) | xong | |
| 3 | Ví và đi xe khi có mạng | 1 | [FE02](../../handoff-docs/frontend/FE02-app-hanh-khach-loi.md), [FE03](../../handoff-docs/frontend/FE03-app-soat-ve-giao-dien.md), [BE02](../../handoff-docs/backend/BE02-vi-so-cai-tinh-gia-co-ban.md), [BE03](../../handoff-docs/backend/BE03-ca-chuyen-quet-online.md), [TS01](../../handoff-docs/test/TS01-tien-gia-api-phan-quyen.md) | xong | Còn vài ca chưa chạy, xem [handoff](2026-12-22-dot-3.md) |
| 4 | Soát vé khi mất mạng | 1 | [FE04](../../handoff-docs/frontend/FE04-app-soat-ve-sqlite-mat-mang.md), [BE04](../../handoff-docs/backend/BE04-dong-bo-offline.md), [FE05](../../handoff-docs/frontend/FE05-khoa-thiet-bi-qr-that.md) | xong | Còn phần kiểm trên máy thật, xem [handoff](2026-12-23-dot-4.md) |
| 5 | Tiền ca, báo cáo, nghiệm thu mốc 1 | 1 | [FE07](../../handoff-docs/frontend/FE07-web-admin-doi-soat-bao-cao-loi.md), [BE05](../../handoff-docs/backend/BE05-doi-soat-bao-cao-the-chan.md), [BE06](../../handoff-docs/backend/BE06-dong-goi-demo.md), [TS02](../../handoff-docs/test/TS02-offline-va-e2e-moc-1.md), [TS03](../../handoff-docs/test/TS03-nghiem-thu-moc-1-demo.md) | chờ kiểm máy thật | TS03 cần hai điện thoại thật, xem [handoff](2026-12-23-dot-5.md) |
| 6 | Giá đầy đủ, xuống xe, ưu đãi | 2 | [DB02](../../handoff-docs/database/DB02-bang-du-lieu-moc-2-3.md), [FE08](../../handoff-docs/frontend/FE08-api-moc-2-app-hanh-khach-mo-rong.md), [BE07](../../handoff-docs/backend/BE07-gia-day-du-xuong-xe.md), [BE13](../../handoff-docs/backend/BE13-ekyc-uu-dai-tre-em.md) | chờ kiểm máy thật | BE07, BE13 xong; FE08 bổ sung N2/N3/POS `CHILD_QR_ENABLED` |
| 7 | Đặt giá, duyệt, khiếu nại | 2 | [FE09](../../handoff-docs/frontend/FE09-web-admin-gia-tuyen-duyet-khieu-nai.md), [BE08](../../handoff-docs/backend/BE08-duyet-khieu-nai.md), [DB03](../../handoff-docs/database/DB03-chi-muc-do-truy-van.md) | chờ review | Đã đóng nợ chụp Figma, gateway E2E và đo HTTP p50/p95 |
| 8 | Điều độ, đơn vị vận tải, nghiệm thu mốc 2 | 2 | [FE10](../../handoff-docs/frontend/FE10-web-admin-dieu-do-don-vi-van-tai.md), [BE09](../../handoff-docs/backend/BE09-lich-chay-dieu-do-ho-tro-do-dong.md), [BE10](../../handoff-docs/backend/BE10-don-vi-van-tai.md), [TS04](../../handoff-docs/test/TS04-nghiem-thu-moc-2.md) | chờ review | Xem [handoff](2026-12-23-dot-8.md); DB 8, BE 335, FE 181 pass |
| 9 | App Quầy và đầu đọc cửa ra | 3 | [BE11](../../handoff-docs/backend/BE11-quay-va-dau-doc-cua-ra.md), [FE11](../../handoff-docs/frontend/FE11-app-quay-dau-doc.md) | chờ review | Xem [handoff](2026-12-23-dot-9.md); FE 186 pass, BE 338/340 (2 test cũ thiếu `device_id`) |
| 10 | App Nhân viên, nghiệm thu toàn hệ thống | 3 | [BE12](../../handoff-docs/backend/BE12-nhan-vien.md), [FE12](../../handoff-docs/frontend/FE12-app-nhan-vien.md), [TS05](../../handoff-docs/test/TS05-luong-lien-app-moc-3.md) | chờ review | Xem [handoff](2026-12-23-dot-10.md); FE 189 pass, BE 342/344 (2 test cũ thiếu `device_id`) |
| A | Sơ đồ và đặc tả cho báo cáo | 1 | [TL02](../../handoff-docs/tai-lieu/TL02-so-do-uml-thiet-ke.md), [TL03](../../handoff-docs/tai-lieu/TL03-bfd-dfd-use-case.md) | chưa giao | |
| B | Báo cáo và tài liệu nộp | 3 | [TL04](../../handoff-docs/tai-lieu/TL04-bao-cao-tai-lieu-nop.md) | chưa giao | |

Chỉ đợt A được chạy cùng lúc với đợt khác. Hai AI cùng sửa code trên một thư mục sẽ đè lên nhau.

### Từng đợt

**Đợt 1. Nền chạy được**
- Xong thì demo được: Bật một lệnh có database và backend; app Hành khách, POS và web mở được; đăng nhập qua API.
- Docker đã có `db`, ba tài khoản, `scripts/tb.sh`: làm tiếp, không dựng lại ([docker](../../docs/09-deployment/docker.md)).
- Nạp trạm từ `data/processed/seed_routes.json`, không dùng `routes.json` (sai thứ tự trạm).
- FE00: thử ký bằng Android Keystore **trước tiên**. Không ký được thì dừng, báo người dùng.
- TL01: viết phần đăng ký, đăng nhập trước BE00.
- Cần người dùng: Điện thoại Android cắm cáp, bật gỡ lỗi USB. Chưa có thì thử Keystore trên máy ảo trước; ký được trên máy ảo mới chứng minh thư viện gọi đúng, chưa chứng minh khóa nằm trong phần cứng.

**Đợt 2. Tài khoản, nhân viên, duyệt máy**
- Xong thì demo được: Web Admin đăng nhập theo vai trò, thêm nhân viên, phân ca, duyệt máy mới.
- FE01 viết hợp đồng API cho cả mốc 1, làm xong mới sang gói khác.
- Luồng "máy mới" trọn vẹn cần ca làm, nên kiểm lại ở đợt 3.

**Đợt 3. Ví và đi xe khi có mạng**
- Xong thì demo được: Khách nạp tiền, mở QR; nhân viên mở ca, quét Xanh, Đỏ, Vàng, bán vé lẻ, kết ca.
- QR ở đợt này còn là giả lập, ký thật ở đợt 4.
- Trừ tiền đồng thời và gửi lại cùng mã lượt là hai chỗ dễ sai nhất.

**Đợt 4. Soát vé khi mất mạng**
- Xong thì demo được: Tắt mạng vẫn quét được, bật mạng tự gửi và trừ tiền; QR chụp lại bị từ chối.
- **Điểm nhấn của đề tài**, làm kỹ nhất, không rút gọn.
- Bảng trên POS theo [sqlite-pos](../../docs/05-database/sqlite-pos.md), đã chạy thử SQL.
- Cần người dùng: Hai điện thoại Android.

**Đợt 5. Tiền ca, báo cáo, nghiệm thu mốc 1**
- Xong thì demo được: Trọn mốc 1 trên máy sạch, có kịch bản tắt và bật mạng.
- Số phải nộp không được xuất hiện trong API trước khi nhập số đếm được.
- Không sang đợt 6 khi TS03 chưa qua.
- Cần người dùng: Hai điện thoại; xem và duyệt bản demo.

**Đợt 6. Giá đầy đủ, xuống xe, ưu đãi**
- Xong thì demo được: Tuyến 150: lên thu tối đa, xuống được hoàn; vé kỳ, trần giá, sinh viên, trẻ em.
- FE08 viết hợp đồng API cho cả mốc 2 và 3, làm xong mới sang gói khác.
- Test giá của đợt 3 phải qua mà không sửa.
- Cần người dùng: Đi thử ngoài đường để đo GPS.

**Đợt 7. Đặt giá, duyệt, khiếu nại**
- Xong thì demo được: Soạn giá mới, Admin duyệt, tới ngày hiệu lực thì áp; khiếu nại được hoàn tiền.
- DB03 đo với 1 triệu lượt: đo trước, thêm chỉ mục sau.

**Làm bù ngay sau đợt 7, trước khi sang đợt 8** (người dùng chốt 2026-12-23)
- Đóng FE08. Chi tiết: [handoff đợt 6](2026-12-23-dot-6.md) mục "Nghiệm thu đợt 6, lần 2" và "Làm bù FE08 sau đợt 7".
  - [ ] Màn còn thiếu: bản đồ và tuyến gần bạn (M1, M4 — chờ cài `react-native-webview` + Leaflet); tên, số dư thẻ quản lý hộ (N2 — đã làm); số lượt hôm nay (N3 — đã làm) và "Lưu ảnh để in" (chờ cài `expo-media-library` + `react-native-view-shot`).
  - [ ] Chụp màn thật 360×800, so từng khung nhóm FE08 với Figma.
  - [x] POS mất mạng báo Đỏ khi mã in của trẻ đã tắt (`CHILD_QR_ENABLED`).
- [ ] Kiểm trên hai điện thoại thật, gộp một lần cho FE05, TS03 và FE08.

**Đợt 8. Điều độ, đơn vị vận tải, nghiệm thu mốc 2**
- Xong thì demo được: Chia ca từ lịch chạy, báo vắng, xếp người thay; thêm đơn vị vận tải và xe.
- Không để lộ dữ liệu giữa hai đơn vị khi tuyến đổi chủ.
- Không sang đợt 9 khi TS04 chưa qua.
- Cần người dùng: Xem và duyệt bản demo.

**Đợt 9. App Quầy và đầu đọc cửa ra**
- Xong thì demo được: Làm thẻ, nạp tiền mặt, nhận tiền ca; quẹt xuống ở cửa sau được hoàn tiền.
- Làm xong phần Quầy rồi mới sang đầu đọc.
- Chạm thẻ NFC chỉ thử được bằng nút giả lập.
- Cần người dùng: Máy tính bảng Android.

**Đợt 10. App Nhân viên, nghiệm thu toàn hệ thống**
- Xong thì demo được: Xem ca, lương tạm tính, xin nghỉ, báo lỗi; chạy hết các luồng qua nhiều app.
- Token của app này không được gọi API soát vé.
- Cần người dùng: Xem và duyệt bản demo.

**Đợt A. Sơ đồ và đặc tả cho báo cáo**
- Xong thì demo được: Đủ sơ đồ UML, BFD, use case còn thiếu.
- Không đụng tới code, nên giao song song với đợt 2–5 được, sau khi có TL01.
- Phần sơ đồ tuần tự và trạng thái nên xong trước đợt 3.
- Cần người dùng: Hỏi giảng viên: có cần DFD không, mẫu đặc tả use case.

**Đợt B. Báo cáo và tài liệu nộp**
- Xong thì demo được: Bảng ca kiểm thử, số đo, PDF đề xuất, kịch bản demo.
- Ca NFC thật ghi "chưa chạy", không ghi là đạt.

### Lời giao việc
Dán nguyên đoạn dưới cho AI nhận việc, thay `<số>` bằng số đợt:

```
Bạn nhận Đợt <số> của dự án TicketBus.

Đọc theo thứ tự: AGENTS.md, context/INDEX.md, context/handoffs/2026-12-22-timeline-cong-viec.md (mục "Đang ở đâu", "Luật chung" và Đợt <số>), rồi từng file gói trong đợt và các docs gói đó dẫn tới.

Làm lần lượt từng gói theo thứ tự ghi trong bảng. Mỗi gói:
1. Kiểm các gói "Cần trước" đã xong; chưa xong thì dừng và báo tôi.
2. Ghi "đang làm" vào handoff-docs/README.md.
3. Làm đúng phạm vi gói, có test, chạy test thật.
4. Đạt hết mục "Xong khi" thì đổi trạng thái, viết handoff, rồi mới sang gói kế.

Hết đợt: nối giao diện với backend thật, chạy thử phần "Xong thì demo được", rồi báo tôi kết quả, gồm cả phần chưa đạt.
```

### Luật chung cho AI nhận việc
- Docs là chuẩn. Thấy docs mâu thuẫn hoặc thiếu thì **hỏi người dùng**, không tự chọn. Thấy yêu cầu có rủi ro thì nói thẳng và đề xuất cách khác.
- Trả lời và viết tài liệu bằng tiếng Việt, ngắn, dễ hiểu.
- **Không ghi dấu AI ở bất kỳ đâu:** không `Co-Authored-By`, không "Generated with…" trong commit, code, tài liệu.
- Mỗi gói một commit. Hỏi người dùng trước khi commit hoặc đẩy lên GitHub lần đầu trong đợt.
- Không commit `.env`, `config.js`, `backups/`. Không ghi mật khẩu vào docs hay handoff.
- Mọi con số nghiệp vụ (giá, trần, ngưỡng, thời gian) đọc từ cấu hình, không gán cứng.
- Báo đúng sự thật: test hỏng thì đưa kết quả ra, việc chưa thử thì ghi "chưa chạy". Phần "Xong khi" nào không kiểm được thì gói chưa xong.
- Trên máy còn các project Docker khác (`oisms`…): không `docker prune`, không đụng container hay volume không mang tên `ticketbus`.
- Đổi ERD thì chạy lại `python3 docs/src/build_tu_dien.py`.
- Handoff cũ có thể dùng mã gói cũ; bảng đổi mã ở cuối phần "Rà lại bản 38 gói" trong [2026-12-22-ke-hoach-code.md](2026-12-22-ke-hoach-code.md).
