# TicketBus – Đặc tả tổng quan (bản đã chốt)

**Đề tài:** Hệ thống bán vé và xác thực hành khách xe buýt công cộng tại TP.HCM (vé Online & thẻ Offline).
**Môn:** Phân tích Thiết kế Hệ thống (PTTKHT).

---

## 1. Bối cảnh thực tế (đến 12/2026)

- Từ 16/9/2025 TP.HCM nhận thẻ NAPAS không tiếp xúc trên xe buýt, mở rộng dần lên toàn mạng lưới; đã có thẻ MultiPass và app MultiGo (tra lộ trình, mua vé, định danh).
- Từ 3/2026, 16 tuyến thí điểm bỏ vé giấy (quét QR / chạm thẻ).
- Từ 1/7/2026 xe buýt nội tỉnh miễn phí đến hết 2026; giai đoạn 2027–2030 mới là dự thảo (dự kiến miễn cho học sinh, người cao tuổi; sinh viên giảm 50% vé tháng). Hành khách vẫn phải xác thực khi lên xe (CCCD, VNeID, thẻ ngân hàng, MultiGo). Thành phố chi trả cho doanh nghiệp theo sản lượng đếm bằng vé điện tử.
- Hệ thống cấu hình đổi giá và chính sách ưu đãi theo từng thời kỳ (miễn phí ↔ thu phí, từng mức giá/phần trăm do Quản lý tự đặt), không phải sửa code.

Nguồn: VnEconomy, Tuổi Trẻ, SGGP, VnExpress, CafeF, Tiền Phong, Báo Văn Hóa (xem `docs/tham-khao.md`).

## 2. Hạn chế hiện tại → Tính năng mới

| # | Hạn chế | Tính năng mới | Ưu tiên |
|---|---|---|---|
| H1 | Phụ thuộc mạng: xác thực/thanh toán online bị gián đoạn khi xe vào vùng sóng yếu, khách ùn ở cửa | **F1. POS Online-First + Offline Fallback** (server không trả lời trong 700 ms thì hiện kết quả offline; request chạy ngầm tới 2 giây) | Cốt lõi |
| H2 | Khi offline không kiểm tra được số dư → dễ bị lợi dụng, thất thu | **F2. Ghi nhận khi offline:** QR/thẻ gắn danh tính; POS offline kiểm chữ ký QR + Blacklist cục bộ + Anti-Passback rồi ghi lại; đồng bộ idempotent, server tính giá, thiếu tiền thì ghi nợ và khóa | Cốt lõi |
| H3 | Mã QR tĩnh/ảnh chụp màn hình bị chia sẻ | **F3. QR động ký trên thiết bị** (đổi 30–60 giây, ECDSA, xác thực được khi offline) | Cốt lõi |
| H4 | Nhiều hình thức xác thực, giờ cao điểm tiếp viên quá tải | **F4. Một màn hình soát vé thống nhất** (QR + NFC + CCCD, Xanh/Đỏ + âm thanh, < 1 giây/khách) | Cốt lõi |
| H5 | Ngân sách trợ giá/doanh thu tính theo sản lượng nhưng dễ đếm sai, quẹt trùng | **F5. Sổ cái giao dịch + đối soát ca tự động**; chế độ miễn phí vẫn ghi lượt (giá 0đ); gồm cả vận hành đơn vị, SOS và phản ánh dịch vụ (chốt 2026-12-30) | Cốt lõi |
| H6 | Giá vé cứng: đi nhiều, chuyển tuyến phải trả nhiều lần | **F6. Fare Capping** (trần ngày/tuần) và **F7. Transfer Window** (miễn chặng 2 trong 45 phút, cấu hình được) | Nên làm |
| H7 | Chính sách giá thay đổi (miễn phí ↔ thu phí) phải sửa nhiều chỗ | **F8. Nhóm giá & chính sách cấu hình được** (có hiệu lực theo thời kỳ) | Nên làm |
| H8 | Đối tượng ưu đãi phải xuất trình giấy tờ mỗi lần | **F9. eKYC/thẻ ưu đãi một lần** (ưu đãi gắn với tài khoản, không in ảnh) | Nên làm |
| H9 | Người không có điện thoại (người cao tuổi, trẻ em) bị bỏ lại khi số hóa | **F10. Hỗ trợ bao trùm:** quét QR CCCD, mã QR in cho trẻ em, lượt thủ công trên POS; thẻ NFC mua/nạp ở quầy khi khách yêu cầu, người thân quản lý thẻ hộ | Nên làm |
| H10 | Khách không biết xe đông; điều phối thiếu số liệu thời gian thực | **F11. Bản đồ tuyến + độ đông thời gian thực** (dữ liệu OSM 177 tuyến, 6.115 trạm) | Nên làm (đã có demo bản đồ) |
| H11 | Khách biết nơi cần tới nhưng không biết đi tuyến nào, lên xuống ở trạm nào | **F12. Tìm địa điểm và gợi ý tuyến** (đi thẳng hoặc chuyển một lần, kèm giá và tiền hoàn; [journey-planning](04-functions/journey-planning.md)) | Nên làm |

**Điểm nhấn của đề tài:** F1 + F2 (soát vé không cần mạng mà vẫn chống gian lận), có kịch bản demo tắt/bật mạng.

> Trong báo cáo viết "chưa được công bố áp dụng" thay vì khẳng định hệ thống thật không có các tính năng F1–F12.

## 3. Tác nhân (9) và vai trò (6)

**Chủ hệ thống:** Trung tâm Quản lý Giao thông công cộng TP.HCM ("Trung tâm"). Nhiều **đơn vị vận tải** cùng dùng; mỗi tuyến tại một thời điểm do đúng một đơn vị khai thác (lý do: mục 8.17).

| # | Tác nhân | Loại | Thuộc về | Giao diện |
|---|---|---|---|---|
| 1 | Khách hàng (hành khách) | Chính | — | App Hành khách (Android) |
| 2 | Khách vãng lai (chưa đăng nhập) | Chính | — | App Hành khách, hoặc không cần app |
| 3 | Nhân viên xe (tài xế, tiếp viên) | Chính | Đơn vị vận tải | App Soát vé – POS (máy POS); App Nhân viên (điện thoại cá nhân) |
| 4 | Thu ngân (quầy bến xe, trạm trung chuyển) | Chính | Đơn vị vận tải | App Quầy (máy tính bảng Android có NFC); App Nhân viên (điện thoại cá nhân) |
| 5 | Quản lý (phạm vi đơn vị hoặc Trung tâm) | Chính | Đơn vị vận tải hoặc Trung tâm | Web Admin |
| 6 | IT đơn vị | Chính | Đơn vị vận tải | Web Admin |
| 7 | Admin | Chính | Trung tâm | Web Admin |
| 8 | Cổng thanh toán (giả lập; xem mục 4, Nạp tiền) | Hệ thống ngoài | — | — |
| 9 | Dịch vụ định danh (VNeID/eKYC, mock) | Hệ thống ngoài | — | — |

**Khách vãng lai** là tác nhân nhưng không phải vai trò (trong UML, Khách hàng kế thừa Khách vãng lai): xem tuyến, trạm, giá, độ đông trên App Hành khách; đi xe bằng vé lẻ hoặc CCCD.

POS chỉ làm soát vé (không bán thẻ, không nạp tiền) để không gây ùn cửa xe; ngoại lệ là **bán vé lẻ** (thu tiền mặt 1 lượt, in biên lai; xem mục 8.8) và lượt thủ công miễn vé.

**Quản lý, một vai trò** phạm vi đơn vị hoặc Trung tâm (trong UML: Quản lý là tổng quát hóa của Quản lý đơn vị và Quản lý Trung tâm):
- **Quản lý đơn vị:** danh sách xe, sinh ca, phân ca, duyệt đơn xin nghỉ, điều độ, xử lý lệch tiền, đơn giá lương; chỉ thấy tuyến, xe, nhân viên, ca của đơn vị mình. Mỗi đơn vị có ít nhất 2 người.
- **Quản lý Trung tâm**, tách hẳn hai phạm vi, không có vai trò cha toàn quyền (chốt 2026-12-24; trong UML là tác nhân cha trừu tượng của hai phạm vi, giữ phần chung: SOS, tổng quan, báo cáo):
  - **Khai thác:** hồ sơ và hợp đồng đơn vị vận tải (mục 8.26), lịch chạy, ngưỡng phân ca, tài khoản nhận tiền, tắt khẩn cấp cách xác nhận xuống; **soạn** thay đổi giá, chính sách, tuyến để Admin duyệt.
  - **Vé và khách hàng:** duyệt hồ sơ HSSV, Blacklist, nợ, khiếu nại và hoàn tiền, lượt và máy nghi vấn; xem đủ số điện thoại khách khi xử lý, có nhật ký.
  - Một người giữ được cả hai khi Trung tâm ít người. Lý do tách: người giữ hợp đồng với đơn vị vận tải không kết luận lượt nghi vấn của đơn vị đó.

**IT đơn vị:** tài khoản nhân viên xe và thu ngân, thiết bị, yêu cầu hỗ trợ kỹ thuật của một đơn vị vận tải; không phân ca, không thấy số tiền (mục 8.22).

**Admin:** chủ yếu xem báo cáo và duyệt, không thao tác vận hành hằng ngày. Việc cần Admin duyệt: bảng giá, chính sách (ưu đãi, trần, chuyển tuyến), tuyến và trạm, hồ sơ và hợp đồng đơn vị vận tải (gồm giao tuyến), hoàn tiền khiếu nại vượt ngưỡng ([change-approval](04-functions/change-approval.md)). Admin tạo và khóa tài khoản Quản lý, IT đơn vị, Admin (một Admin làm có hiệu lực ngay, không cần Admin thứ hai xác nhận, chốt 2026-12-28). Luôn còn ít nhất 1 Admin đang hoạt động; Admin đổi số của chính mình cần xác minh OTP gửi tới số mới; trường hợp Admin duy nhất mất điện thoại thì khôi phục bằng lệnh máy chủ `tb.sh reset-admin-phone`.

**Nhân viên nhiều vai trò:** chỉ được kiêm Nhân viên xe và Thu ngân, mỗi ca gắn một vai trò, chọn khi mở ca; không mở hai ca cùng lúc; tiền mặt đối soát theo ca. Quản lý, IT đơn vị và Admin không kiêm vai trò nhân viên nào khác, để không ai tự kiểm soát việc của mình. Quyền chi tiết: [03-rbac](03-rbac/README.md).

**Không ai sửa được lượt khách đã ghi**, vì đơn vị vận tải được trả tiền theo sản lượng; sai thì ghi bút toán hoặc đánh dấu nghi vấn, không sửa `ScanLogs`.

**Máy POS và ca soát vé:** máy POS là máy cầm tay thuộc kho chung, không gắn với xe; nhân viên đăng nhập, POS hiện ca được phân công (tuyến, xe) để xác nhận mở ca, không tự chọn tuyến hay xe (mục 8.13); mất máy thì IT đơn vị (hoặc Quản lý đơn vị khi khẩn cấp) thu hồi chứng chỉ thiết bị. Xe chạy tuyến tính giá theo số trạm có thể lắp thêm **đầu đọc cửa ra** (tùy chọn, mục 8.20) gắn cố định theo biển số, không đăng nhập (mục 8.13). Mỗi ca đúng một tuyến, một xe; đổi tuyến hoặc đổi xe thì kết ca, mở ca mới. Chỉ kết ca được khi hàng đợi đã đồng bộ hết; máy hỏng hoặc mất thì Quản lý đơn vị đóng ca cưỡng bức ([shift-reconciliation](04-functions/shift-reconciliation.md)). Kết ca, POS hiện số vé lẻ và tiền mặt phải nộp cho nhân viên xe, in phiếu kết ca có mã ca (không in số tiền); nhân viên xe nộp tiền cho Thu ngân cùng đơn vị; Thu ngân nhập số đếm được trước, hệ thống mới hiện số phải nộp và báo lệch; Quản lý đơn vị xử lý lệch ([shift-reconciliation](04-functions/shift-reconciliation.md)).

## 4. Giao diện (28 màn hình)

**App Hành khách – Android (6):** Đăng nhập/Đăng ký/eKYC · Trang chủ (ví, vé tháng, nợ, thẻ "Chuyến đang đi", cảnh báo số dư tối thiểu) · Nạp tiền & Mua vé · QR động · Thẻ & trẻ em (thẻ NFC kể cả thẻ người thân, mã QR in cho con, nộp hồ sơ ưu đãi) & Lịch sử chuyến · Bản đồ tuyến & độ đông, tìm địa điểm và gợi ý tuyến (thêm 2026-12-24, chưa có khung Figma).

**App Hành khách với tuyến theo số trạm (2026-12-21):**
- **Số dư tối thiểu:** lên xe bị trừ giá bậc cao nhất, nên online thiếu tiền là Đỏ dù định đi ngắn. Trang chủ cảnh báo khi số dư dưới giá tối đa của tuyến hay đi ("Tuyến 150 cần tối thiểu 15.000đ khi lên · xuống sớm được hoàn"); bảng giá và chi tiết tuyến ghi cách tính và mức tối thiểu.
- **Thẻ "Chuyến đang đi":** sau lượt lên online trên tuyến theo số trạm: tuyến, trạm lên, giờ lên, số đã thu, tiền hoàn tối đa, nút "Xuống xe" và nút mở QR cho đầu đọc cửa ra (cùng một QR cho hai cửa), hiện theo cách đang bật ([exit-confirm](04-functions/exit-confirm.md)). Ẩn khi đã xác nhận xuống hoặc sau 3 giờ. Lượt lên offline không hiện (server chưa biết).
- **Lịch sử ghép chuyến:** lượt lên và xuống thành một dòng (tuyến, trạm lên → xuống, số trạm, đã thu, đã hoàn); trạng thái "Đã hoàn chênh", "Chưa xác nhận xuống · giữ giá tối đa", "Đang chờ tính".

**Đăng ký và eKYC (cập nhật 2026-12-26):** xác nhận số điện thoại bằng OTP là có ví và mã QR, đi xe được ngay, như thẻ NFC ở quầy. Ngay sau lần đăng ký đầu tiên trên App Hành khách, hệ thống mời người dùng định danh bằng CCCD (hoặc chọn **Bổ sung sau** trong mục Tài khoản): quét mã QR trên CCCD để tự động điền Họ tên, Ngày sinh, Năm sinh, Quê quán (hoặc nhập tay) và **chụp ảnh CCCD chứng minh gửi về server để đối chiếu** (lưu mã băm CCCD + thông tin nhân thân + ảnh đối chiếu; không lưu số CCCD thô). Server không tin lời khai của app. Người chưa tới tuổi cao tuổi được **xác minh nhanh (`AUTO_APPROVED`)** chỉ khi đã quét QR CCCD **và** có ảnh mặt trước; còn lại **chờ duyệt (`PENDING_REVIEW`)**. **Người cao tuổi** bắt buộc gửi ảnh mặt trước, luôn chờ duyệt, ưu đãi chỉ gắn khi Quản lý Trung tâm (`CENTER_CARE`) duyệt; người đang có ưu đãi nộp lại thì giữ ưu đãi trong lúc chờ. **HSSV** nộp hồ sơ (ảnh thẻ SV, kèm ảnh CCCD nếu có) và chờ duyệt. `CENTER_CARE` hậu kiểm và **thu hồi (`REVOKED`)** khi sai lệch; hồ sơ từng bị thu hồi nộp lại luôn phải duyệt tay. Duyệt và thu hồi đều báo cho khách. Cả 4 app Android đều có cơ chế **kiểm tra phiên bản bắt buộc (Force Update)** qua `/api/v1/app-version` (POS và Quầy hoãn khóa khi đang có ca mở hoặc còn hàng đợi offline chưa gửi). Rủi ro chấp nhận khi bỏ qua bước eKYC lúc đầu: tạo tài khoản bằng số khác để bỏ khoản nợ phát sinh lúc xe mất mạng.

**App Hành khách – quy tắc chung (chốt 2026-12-21, từ khảo sát MultiGo, BusMap, SimplyGo, TfL, Moovit, Octopus):**
- **Lịch sử có trạng thái:** mỗi lượt ghi rõ "Đã trừ", "Đang chờ tính" (lượt offline chưa đồng bộ), "Ghi nợ", "Hoàn chênh", "Hoàn khiếu nại", kèm quy tắc giá đã áp (`fare_rule_applied`). Lịch sử ví tách riêng: nạp, trừ lượt, hoàn, ghi nợ, trả nợ.
- **Đang nợ thì không đi được:** trang chủ và màn QR hiện dải đỏ số nợ, lý do và nút "Nạp để trả nợ"; QR vẫn hiện nhưng ghi rõ sẽ bị từ chối khi lên xe ([mục 8.12](#8-quyết-định-thiết-kế-khác)).
- **Đổi máy:** đăng nhập trên máy mới thì cảnh báo "QR trên máy cũ sẽ ngừng hoạt động" và bắt xác nhận OTP; chứng chỉ máy cũ bị thu hồi ([dynamic-qr](04-functions/dynamic-qr.md)).
- **Cảnh báo số dư thấp:** thông báo trong app và dải cảnh báo trên trang chủ; ngưỡng theo mục Thông báo trong app.
- **Xem trước giá** (không cần đăng nhập, khi đó không áp ưu đãi)**:** chọn tuyến (và trạm lên, trạm xuống nếu tuyến theo số trạm) → giá gốc, giá giờ thấp điểm, giá theo ưu đãi của tài khoản. Ghi "ước tính": chuyển tuyến và trần do server áp khi đi thật.
- **Theo dõi nạp tiền:** giao dịch nạp có trạng thái "Đang xử lý", "Thành công", "Thất bại" và mã giao dịch; cổng trả kết quả chậm thì app hỏi lại theo mã, không cho nạp lại cùng giao dịch (server idempotent theo mã giao dịch).
- **Đánh giá chuyến (thuộc F11):** sau chuyến, khách chọn độ đông (Vắng / Vừa / Đông) và tùy chọn 1–5 sao; dùng làm dữ liệu bổ sung cho độ đông, không bắt buộc.
- **Cache tuyến và trạm:** danh sách tuyến, trạm, bảng giá và lịch sử đã tải được lưu trên máy để xem khi mất mạng, ghi "cập nhật lúc …".
- **SOS trên POS (chốt 2026-12-24):** nhân viên xe giữ nút để báo khẩn cấp hoặc sự cố cho Quản lý đơn vị: [sos-incident](04-functions/sos-incident.md).
- **Tuần tính trần:** thứ Hai đến Chủ nhật (mục 5); trang chủ hiện tiến độ trần ngày/tuần.
- **Trang chủ, đối tượng ưu tiên, tài khoản (chốt 2026-12-24):** bố cục ở [07-ui-ux](07-ui-ux/README.md) mục "App Hành khách: Trang chủ và phần thêm ngoài khung".

**App Soát vé – POS (4):** Đăng nhập & Mở ca (xác nhận ca được phân công: tuyến, xe), Bắt đầu/Kết thúc chuyến · Màn hình quét (QR/NFC/CCCD, Xanh/Đỏ, trạng thái Online/Offline, dòng "Trạm kế" + nút "Đã đến", nút bán vé lẻ / lượt thủ công / thêm trẻ em) · Sơ đồ lộ trình (mục 8.15) · Hàng đợi đồng bộ & Kết ca (tiền mặt phải nộp).

**Đầu đọc cửa ra (1):** cùng app POS, chạy chế độ tự phục vụ theo loại thiết bị: màn quẹt xuống (trạm hiện tại, kết quả ghi nhận xuống và tiền hoàn chênh; không bao giờ chặn khách).

**App Nhân viên – Android (4, điện thoại cá nhân của nhân viên xe và thu ngân):** Lịch làm việc (ca hôm nay và trong tuần, thông báo) · Chuyến & lương tạm tính · Xin nghỉ (mục 8.18) · Tài khoản & Báo lỗi (mục 8.22).

**App Quầy – Android (4):** Ca làm việc (mở/kết ca) · Nhận bàn giao tiền ca · Bán thẻ & Nạp tiền (đọc mã thẻ bằng NFC của máy, gợi ý số tiền theo số dư tối thiểu, tra cứu khách có lý do ([03-rbac](03-rbac/README.md)), xem lượt theo chuyến khi khiếu nại, khóa thẻ mất, đổi thẻ lỗi, in phiếu hướng dẫn; không bán vé lẻ, không hoàn tiền tại chỗ) · Tiếp nhận hồ sơ ưu đãi (chụp giấy tờ bằng camera máy, gửi duyệt, gắn ưu đãi vào tài khoản).

**Web Admin (9; hiện theo vai trò và phạm vi):** Dashboard (doanh thu, sản lượng theo tuyến và đơn vị, độ đông; trang chính của Admin) · Chờ duyệt (so sánh cũ/mới, duyệt hoặc từ chối) · Tuyến & bảng giá (nhóm giá, cách tính đồng giá / theo số trạm và bậc giá, ưu đãi, mốc tuổi và giá trẻ em/người cao tuổi, trần, chuyển tuyến, cách xác nhận xuống) · Thẻ NFC (phát hành, khóa, duyệt hồ sơ ưu đãi, Blacklist, nợ) · Nhân viên & phân ca (tài khoản, lịch chạy, sinh ca, phân ca tuần, điều độ hôm nay, thiết bị: POS cầm tay, đầu đọc cửa ra, máy quầy; mục 8.16) · Đối soát ca & Báo cáo · Yêu cầu hỗ trợ (của IT đơn vị, mục 8.22) · Đơn vị vận tải (hồ sơ, hợp đồng, tạm ngừng; của Quản lý Trung tâm phạm vi Khai thác, mục 8.26) · Xe (biển số, phù hiệu; của Quản lý đơn vị). Tạo tài khoản nhân viên và quản lý thiết bị nằm ở menu của IT đơn vị.

**Báo cáo Web Admin:** doanh thu và sản lượt (theo tuyến, đơn vị vận tải, ngày, loại vé, nhóm đối tượng; căn cứ trợ giá) · thất thu và nợ (nợ phát sinh/đã thu, thẻ khóa do nghi sao chép, lượt offline thành nợ) · đối soát ca (tiền mặt phải nộp so với thực nhận, ca POS và ca quầy) · tiền nạp và cọc thẻ từng đơn vị thu hộ · tỷ lệ lượt offline theo tuyến (điểm sóng yếu trên bản đồ, từ GPS của lượt quét: **chưa làm**).

**Thông báo trong app (App Hành khách; hiện khi mở app, thông báo đẩy là hướng phát triển):** số dư thấp (gửi cả người thân quản lý thẻ; ngưỡng = giá tối đa của các tuyến khách đi trong 30 ngày) · nhắc xác nhận xuống xe (sau lượt lên online trên tuyến theo số trạm) · bị ghi nợ hoặc được hoàn chênh sau đồng bộ · hồ sơ ưu đãi, khiếu nại được duyệt/từ chối, ưu đãi HSSV sắp hết hạn · thẻ bị khóa (báo mất, nghi sao chép, nợ) · thay đổi tuyến, giá đã duyệt (cả App Nhân viên; [ai nhận, khi nào](04-functions/change-approval.md)).

Hệ thống gồm 5 phần: 4 app Android (App Hành khách, App Soát vé – POS, App Quầy, App Nhân viên) và 1 web (Web Admin). App Quầy đọc thẻ NFC trực tiếp, không cần thiết bị ngoại vi (xem mục 8.4, 8.6).

**Luồng thẻ ưu đãi (2 người kiểm soát):** Quầy/App tiếp nhận → Quản lý Trung tâm (Vé và khách hàng) duyệt → ưu đãi gắn vào tài khoản (chỉ HSSV; người cao tuổi xem mục 5).

## 5. Tính phí

**Loại vé:** vé lượt (theo nhóm giá tuyến), vé lượt ưu đãi (giảm % theo đối tượng), miễn vé (0đ, vẫn ghi lượt), vé tháng 1 tuyến, vé tháng liên tuyến, **vé lẻ giấy** (bán trên xe bằng POS, xem mục 8.8).

**Thẻ NFC:** chỉ phát hành khi khách yêu cầu, không phải cách mặc định cho nhóm nào (mục 8.21); bắt buộc đăng ký, có số điện thoại (người không có điện thoại dùng số người thân); không có thẻ ẩn danh. Thu tiền cọc khi phát hành (mặc định 20.000đ, cấu hình được). Không giới hạn số dư (thẻ đã đăng ký nên khóa và điều tra được khi bị clone). Trả thẻ tại quầy: thẻ còn nguyên thì hoàn cọc, cộng số dư theo sổ cái trừ nợ, trả bằng tiền mặt (không vượt quỹ tiền mặt hiện có của ca quầy và hạn mức hoàn tiền mặt tại quầy, mặc định 200.000đ, cấu hình được; phần vượt giữ trong ví để đi tiếp; muốn nhận tiền thì Trung tâm chi trả ngoài hệ thống); thẻ hỏng do khách thì không hoàn cọc. Báo mất: khóa thẻ, chuyển số dư sang thẻ mới. Thẻ tự hỏng (không do khách): đổi thẻ miễn phí, giữ cọc cũ, có audit log ([card-lifecycle](04-functions/card-lifecycle.md)). Luật dùng thẻ khi POS offline: `docs/00-architecture/online-offline.md` (Thẻ NFC).

**Nạp tiền:** tối thiểu 10.000đ một lần (cấu hình được); trên App Hành khách hoặc tiền mặt tại quầy. Nạp trên app, **tạm thời** (chốt 2026-12-24, chỉ bản dev và demo): app hiện mã VietQR của tài khoản nhận tiền (Quản lý Trung tâm phạm vi Khai thác nhập ở Web Admin, Admin duyệt mới có hiệu lực, áp dụng ngay), khách chuyển khoản rồi bấm "Tôi đã chuyển tiền" là ví cộng ngay, **không kiểm tiền về**. Vận hành thật: thay bằng cổng thanh toán có webhook đã kiểm chữ ký, đúng số tiền mới cộng ví (ứng viên: payOS). Chưa cấu hình tài khoản thì dùng cổng giả lập.

**Đối tượng ưu đãi:**
- Người cao tuổi (từ 60): lên xe bằng cách quét CCCD, không cần tài khoản hay thẻ ([age-verification](04-functions/age-verification.md)). Ai có tài khoản thì gắn được ưu đãi. Tại quầy, nhân viên xem CCCD gốc và quét QR CCCD, hệ thống tự áp ưu đãi theo năm sinh, không qua duyệt; trên app thì qua eKYC (mock) và chờ duyệt (mục "Đăng ký và eKYC").
- Trẻ em: dưới 6 tuổi nhân viên xe bấm lượt miễn phí; từ 6 đến dưới 16 tuổi trả **đồng giá trẻ em** trên mọi tuyến, trừ ví phụ huynh ([age-verification](04-functions/age-verification.md)).
- Mốc tuổi và giá từng nhóm (miễn phí, đồng giá, giảm %) đều cấu hình được, các số ở trên là mặc định.
- HSSV: nộp giấy xác nhận hoặc thẻ SV, qua luồng 2 người kiểm soát (mục 4). Ưu đãi hết hạn 30/9 hằng năm, nộp lại hồ sơ mỗi năm học; hết hạn thì thẻ vẫn dùng với giá thường.
- Thẻ ưu đãi không in ảnh. Đánh đổi: thẻ cho người khác mượn thì không phát hiện; POS (khi online) hiện "Thẻ HSSV"/"Thẻ người cao tuổi" để tiếp viên yêu cầu xuất trình giấy tờ khi nghi ngờ.

**Vé ngày/tuần/tháng:** hạn tính từ lượt quẹt đầu (lượt offline cũng tính: server kích hoạt theo thời điểm lượt khi đồng bộ); chưa dùng thì hết hạn kích hoạt sau 30 ngày kể từ lúc mua. Trong thời gian chưa kích hoạt, khách tự hủy trên app và được hoàn 100% vào ví; đã kích hoạt hoặc hết hạn kích hoạt thì không hoàn (chốt 2026-12-22). Vé ngày, vé tuần đi được mọi tuyến theo mặc định; Quản lý Trung tâm có thể bán thêm loại chỉ đi trong một nhóm giá. Giá, phạm vi, số ngày chờ kích hoạt cấu hình được.

**Nhóm giá:** gom tuyến thành nhóm (Nội thành, Ngoại thành, Liên tỉnh...). Giá tham khảo từ OSM: phổ biến 6.000đ, 7.000đ, 5.000đ; tuyến dài 15.000–40.000đ.

**Cách tính theo tuyến và khung giờ:** mỗi tuyến là **Đồng giá** (mặc định) hoặc **Theo số trạm** (mục 8.14). Tuyến theo số trạm: số trạm = vị trí trạm xuống − vị trí trạm lên; giá theo bậc của nhóm giá (mặc định 1–5 trạm, 6–15 trạm, trên 15 trạm); quẹt khi lên trừ giá bậc cao nhất của tuyến; xác nhận xuống bằng app hoặc đầu đọc cửa ra (cấu hình được, mục 8.20) không bắt buộc, được hoàn chênh; quên xác nhận không phạt. Giảm giá giờ thấp điểm (vd −20%), không tăng giá giờ cao điểm. Vé ngày/tuần/tháng mua online, gắn với tài khoản, dùng bằng QR hoặc thẻ NFC liên kết.

**Thứ tự tính cho 1 lượt** (bước 1–6 là tính giá, bước 7 là trừ tiền; "đủ 6 bước" ở dưới là bước 1–6):
1. Giá gốc theo nhóm giá và cách tính của tuyến (theo số trạm: bậc cao nhất khi lên, tính lại khi có xác nhận xuống)
2. Vé ngày/tuần/tháng còn hạn và phủ tuyến → 0đ, dừng
3. Ưu đãi khung giờ thấp điểm
4. Ưu đãi đối tượng (HSSV, người cao tuổi, trẻ em; miễn vé → 0đ, dừng; đồng giá → lấy đúng giá đó, bỏ qua bước 3, 5, 6)
5. Chuyển tuyến trong cửa sổ (mặc định 45 phút) → miễn
6. Giá trần ngày/tuần → chỉ trừ phần còn thiếu đến trần
7. Trừ ví/thẻ; thiếu tiền: từ chối (online) hoặc ghi nợ (offline)

**Cộng dồn (chốt 2026-12-21):** các bước giảm giá áp lần lượt trên kết quả của bước trước, mỗi bước làm tròn xuống 1.000đ; ví dụ 6.000đ → thấp điểm 4.000đ → HSSV 2.000đ. Tuyến theo số trạm: số thu khi lên là bậc cao nhất **đã chạy qua bước 2–6** (HSSV: 15.000đ → 7.000đ); mức số dư tối thiểu khi lên cũng tính theo số này.

Bảng giá thêm `FareStopBands`, `TimeBands` (đều có ngày hiệu lực).

**Giá trị mặc định** (mọi giá trị cấu hình ở mục này do Quản lý Trung tâm (Khai thác) soạn, Admin duyệt, có ngày hiệu lực trong tương lai và audit log): bậc số trạm 1–5 / 6–15 / trên 15 (giá theo nhóm giá); chuyển tuyến trong 45 phút miễn chặng 2; giờ thấp điểm 9h–16h và sau 20h giảm 20%; HSSV giảm 50% (cả vé lượt và [vé kỳ](04-functions/pass-purchase.md)); người cao tuổi từ 60 tuổi và trẻ dưới 6 tuổi miễn vé; trẻ từ 6 đến dưới 16 tuổi đồng giá 3.000đ (số minh họa); trần ngày = 3 lượt, trần tuần = 15 lượt (tuần từ thứ Hai đến Chủ nhật), quy ra tiền theo nhóm giá cao nhất khách đã đi trong kỳ, bật hoặc tắt riêng từng loại trần ([cách tính](04-functions/fare-calculation.md)); giá sau giảm % làm tròn xuống đến 1.000đ.

**Nơi tính:** luôn là server, đủ 6 bước (mô hình Account-Based Ticketing). Online: tính và trừ ngay. Offline: POS chỉ ghi nhận, server tính khi đồng bộ. POS chỉ biết giá vé lẻ niêm yết của tuyến (giá gốc nhóm giá; tuyến theo số trạm là giá bậc cao nhất).

## 6. Kiến trúc & công nghệ

**Kiến trúc:** N-Tier Client–Server (3-Tier + API Gateway) qua RESTful API. Backend **Modular Monolith**, mỗi module theo **Clean Architecture** (`api → application → domain ← infrastructure`). Client theo **Online-First, Offline Fallback**: online là đường chính, offline chỉ dự phòng; POS offline đầy đủ, App Hành khách một phần, App Quầy, App Nhân viên và Web Admin chỉ online (chi tiết: `docs/00-architecture/online-offline.md`). Triển khai **Docker Compose**, **nginx** làm API Gateway. Docker chạy backend, PostgreSQL, Web Admin, gateway và OSRM (đường đi bộ, mục 8.30); các app Android build thành file APK cài lên máy, gọi API qua gateway.

| Phần | Công nghệ |
|---|---|
| Backend | Python – FastAPI + SQLAlchemy |
| App mobile (hành khách, soát vé, quầy, nhân viên) | TypeScript – React Native (Expo), **chỉ Android giai đoạn này**; `react-native-nfc-manager`, `react-native-vision-camera`, `expo-sqlite`, `expo-secure-store` |
| Web Admin | TypeScript – React + Vite (chưa có màn bản đồ) |
| Database | PostgreSQL (server); SQLite (App Soát vé, offline) |
| Hạ tầng | Docker Compose, nginx |
| Bảo mật | JWT kèm phiên lưu ở server, HMAC-SHA256 (chuỗi băm sự kiện POS), ECDSA (QR động, chứng chỉ thiết bị) |

**Module backend (6):** `identity`, `fare_wallet`, `route_crowding`, `scheduling`, `pos_ops`, `reporting` (mục 8.23; ranh giới: [00-architecture](00-architecture/README.md)).

**Địa điểm:** Overture Maps, tải bằng script, không commit dữ liệu ([mục 8.27](#8-quyết-định-thiết-kế-khác)).

**Bản đồ:** tile MapTiler (key trong `config.js`, đã gitignore), dự phòng tile OSM. Tuyến & trạm import từ OSM; demo 5–10 tuyến nội thành đủ dữ liệu (01, 08, 19, 53, 150). Khóa tuyến là `network + ref` (số hiệu trùng giữa TP.HCM và Bình Dương).

## 7. Dữ liệu

**Bảng cốt lõi:** `Users`, `Wallets` (`debt_balance`), `PhysicalCards`, `Routes`, `Stops`, `RouteStops`, `Shifts`, `ScanLogs`, `Blacklist`.

**Bảng bổ sung:** `FareGroups` (nhóm giá), `FareGroupPrices` (giá gốc), `RouteVersions` (nhóm giá, cách tính, cách xuống và tên mới của tuyến), `PassPrices` (giá vé kỳ), đều có `valid_from/valid_to` trừ `FareGroups`, để lượt cũ luôn tính theo giá lúc đi; `FarePolicies` (ưu đãi, chuyển tuyến, trần), `Passes` (vé ngày/tuần/tháng: `purchased_at`, `activated_at`, `activate_before`), `WalletTransactions` (sổ cái: nạp, trừ lượt, hoàn chênh, ghi nợ, trả nợ, hoàn tiền khiếu nại, `CARD_DEPOSIT`, `DEPOSIT_REFUND`, `CARD_RETURN_REFUND`, `CASH_TOPUP`, `PASS_PURCHASE`, `PASS_REFUND`), `CardApplications` (hồ sơ thẻ ưu đãi), `Trips` (chuyến: `shift_id`, chiều đi/về, `started_at`, `ended_at`, `auto_closed`), `Complaints` (khiếu nại: trạng thái, người xử lý), `TransportCompanies` (đơn vị vận tải), `CompanyContracts`, `ContractRoutes` (hợp đồng và tuyến được giao), `Vehicles` (xe, phù hiệu), `ChangeRequests` (thay đổi chờ duyệt), `PayRates` (đơn giá lương theo đơn vị), `ChildPasses` (mã QR in của trẻ em), `Sessions`, `OtpChallenges`, `Notifications`, `PaymentOrders` (lệnh nạp qua cổng), `ReviewFlags` (lượt, thẻ, máy nghi vấn), `ComplaintScans`, `TripOccupancy`, `TripRatings` (độ đông), `VehiclePositions` (vị trí xe, giữ 35 ngày), `UserRoles` (vai trò của người dùng), `TrustedBrowsers`, `LoginAttempts` (đăng nhập Web Admin), `Incidents` (SOS), `ServiceFeedback` (phản ánh dịch vụ), `BankDeposits` (nộp tiền ca vào ngân hàng), `PickupRequests` (báo xe đón), `ShiftAssignments` (ca được phân), `TimeBands` (khung giờ thấp điểm), `PassRoutes` (tuyến của vé tháng một tuyến), `AuditLogs` (nhật ký thao tác). Đủ cột: [ERD](diagrams/erd/erd.md).

**Cột bổ sung:**
- `RouteVersions.fare_group_id`, `RouteVersions.fare_mode` (`FLAT`, `STOP_COUNT`)
- `FareStopBands` (bậc số trạm theo nhóm giá): `fare_group_id`, `from_stops`, `to_stops` (rỗng = trở lên), `fare`, `valid_from/valid_to`
- `Routes.exit_methods_suspended` (cách xuống đang bị tắt khẩn cấp), `RouteVersions.exit_methods` (`APP`, `READER`, `NONE` = tắt hết; rỗng = theo mặc định ở `FarePolicies`)
- `Devices.kind`: `PASSENGER_PHONE`, `POS` (cầm tay, kho chung, không gắn xe), `EXIT_READER` (gắn `vehicle_plate`, tối đa 1 mỗi xe), `COUNTER`, `STAFF_PHONE` (App Nhân viên)
- `company_id` ở `Users` (nhân viên), `Routes`, `Devices` (trừ điện thoại khách), `Shifts` (chụp lại lúc mở ca, vì tuyến có thể đổi đơn vị); `UserRoles.scope` (`COMPANY`, `CENTER_OPS`, `CENTER_CARE`; chỉ dùng cho Quản lý; `IT` luôn theo `company_id`)
- `ShiftAssignments.duty` (`DRIVER`, `ATTENDANT`), `pos_holder` (người mở ca POS)
- `ShiftAssignments.vehicle_plate` và `Shifts.vehicle_plate` (xe lấy từ phân công, không từ thiết bị)
- Lịch chạy (mục 8.16): `Timetables` (tuyến, chiều, loại ngày, `valid_from/valid_to`), `PlannedTrips` (giờ xuất bến, giờ đến ước tính), `ShiftAssignmentTrips` (chuyến dự kiến của ca), `Trips.planned_trip_id`, `StaffAbsences` (đơn xin nghỉ, có trạng thái duyệt), `SupportTickets` (yêu cầu hỗ trợ kỹ thuật, mục 8.22), `OpsSettings` (ngưỡng phân ca)
- `PhysicalCards`: `owner_user_id` (bắt buộc; người không dùng app vẫn có `Users` với số điện thoại), `managed_by_user_id`, `card_type`, `expiry_date`, `deposit_amount`, `status` (`ACTIVE`, `LOCKED`, `RETURNED`)
- `ScanLogs`: `method` (`QR`, `NFC`, `CCCD`, `CASH`, `MANUAL_FREE`, `APP_GPS`, `COMPANION`, `CHILD_QR`), `fare_charged`, `fare_rule_applied`
- Không có bảng `Tickets` (chốt 2026-12-22, lý do: [mo-hinh-cot-loi](05-database/mo-hinh-cot-loi.md)). Vé lẻ là một `ScanLogs` với `method = CASH` và `receipt_no` (số biên lai in ra)
- `ScanLogs.trip_id` (anti-passback theo chuyến; rỗng với lượt quẹt xuống), `ScanLogs.lat/lng` (báo cáo điểm sóng yếu, xác định trạm)
- `ScanLogs`: `tap` (`ON`, `OFF`), `stop_seq` + `stop_source` (`GPS`, `MANUAL`; trạm POS báo, để đối chiếu), `matched_on_id` (lượt quẹt xuống trỏ về lượt lên được ghép)
- `Shifts`: `cash_collected` (POS tính), `cash_received` + `received_by` (người nhận bàn giao nhập), `resolved_by` (Quản lý đơn vị xử lý lệch), `role` (vai trò của ca: `CREW` hoặc `CASHIER`); `WalletTransactions.shift_id`

Số dư ví là tổng các `WalletTransactions`, không cộng trừ trực tiếp.

## 8. Quyết định thiết kế khác

1. **QR động khi điện thoại offline:** thiết bị giữ khóa riêng (server cấp chứng chỉ khi đăng ký), tự ký QR kèm timestamp; POS xác thực bằng khóa công khai.
2. **CCCD:** quét QR (nhận cả mặt trước và mặt sau vì tùy mẫu thẻ), tính tuổi offline, đủ tuổi thì cho lên ngay, không có bước đối chiếu (bỏ 2026-12-22, rủi ro ở [age-verification](04-functions/age-verification.md)); chỉ để xác minh tuổi, không dùng để trừ ví; chỉ lưu mã băm số CCCD + năm sinh.
3. **Vì sao App Hành khách và App Soát vé là app mobile thay vì PWA:** cần đọc NFC và camera ổn định, SQLite thật, và lưu khóa ký QR trong Android Keystore; PWA/Web NFC không làm được đủ.
4. **NFC:** App Soát vé và App Quầy dùng NFC sẵn có trên máy Android, chỉ đọc mã thẻ (thẻ là mã định danh, không giữ số dư). **Tình trạng (chốt 2026-12-22): NFC thuộc phạm vi và có viết code đọc thẻ thật, nhưng chưa có thiết bị có NFC để thử, nên phần đọc thẻ thật chưa được kiểm thử**; demo và mọi ca kiểm thử dùng nút giả lập chạm thẻ. Báo cáo phải ghi đúng như vậy. Triển khai thật: MIFARE DESFire EV3 để chống sao chép (MIFARE Classic bị bẻ khóa). Code đọc mã thẻ theo cách chung cho mọi loại thẻ; có máy có NFC thì thử bằng thẻ phổ thông (NTAG213, thẻ chung cư, thẻ SV); **không kiểm thử DESFire EV3** và không làm xác thực AES.
5. **Thanh toán và định danh:** mock.
6. **Vì sao quầy là app Android riêng:** đọc thẻ trực tiếp bằng NFC của máy, bỏ NFC Bridge (dịch vụ WebSocket `127.0.0.1` mà trang web lạ trên cùng máy có thể gọi tới). Gắn quyền với thiết bị: máy quầy được server cấp chứng chỉ thiết bị (khóa trong Android Keystore, như POS); server chỉ nhận bán thẻ, nạp tiền khi đủ tài khoản vai trò `CASHIER` + thiết bị đã đăng ký + ca đang mở trên đúng thiết bị đó. App riêng, không gộp vào POS, để App Soát vé gọn và sơ đồ thành phần tách bạch. Đánh đổi: màn hình nhỏ hơn máy tính (dùng máy tính bảng); cần máy in Bluetooth. Thay cho phương án Web Quầy + NFC Bridge (chốt 2026-12-16).
7. **Ghi nhận khi offline (thay vé offline giữ tiền và số dư trên chip, 2026-12-20):** POS offline cho lên mọi QR có chữ ký hợp lệ và mọi thẻ NFC không bị chặn, ghi lại; server tính giá khi đồng bộ, thiếu thì ghi nợ. Lý do: TP.HCM ít mất sóng, mọi thẻ/QR gắn danh tính nên đòi nợ được; cơ chế giữ tiền trước và số dư chip phức tạp hơn mức rủi ro. POS không tải danh sách thẻ nên không biết thẻ lạ: vẫn cho lên, server ghi thất thu khi đồng bộ (chốt 2026-12-22). Không chọn: (a) tải danh sách thẻ xuống POS — thẻ vừa phát hành bị từ chối oan khi POS chưa cập nhật; (b) không nhận thẻ khi mất mạng — bỏ khách lại trạm. Chi tiết và rủi ro chấp nhận: `docs/00-architecture/online-offline.md`.
8. **Vé lẻ giấy chỉ bán trên xe bằng POS; quầy chỉ bán thẻ NFC và nạp tiền.** Tiếp viên thu tiền mặt theo giá vé lẻ niêm yết của tuyến (tuyến theo số trạm: giá bậc cao nhất, không hoàn chênh vì biên lai không quẹt xuống được), POS ghi lượt đi ngay và in biên lai; biên lai không có QR, không soát lại được, nên vé photo vô dụng (thất thu do vé lẻ = 0). Bán được cả khi offline (là một sự kiện trong hàng đợi). Đánh đổi: chỉ tiền mặt; vé lẻ không được miễn chặng 2 khi chuyển tuyến (muốn thì dùng thẻ NFC hoặc app); POS cần máy in nhiệt. Rủi ro chuyển sang tiếp viên thu tiền không in vé: mỗi lượt bán nằm trong chuỗi băm sự kiện, kết ca đối soát tiền mặt với số lượt bán, khách có quyền đòi biên lai. Thay cho phương án cũ (quầy in vé QR tĩnh hạn 3 giờ) vì vé photo dùng được trên nhiều xe cùng offline.
9. **Phạm vi code: toàn hệ thống (chốt lại 2026-12-22):** code F1–F12, mọi màn có trên Figma, gồm 4 app Android, đầu đọc cửa ra, Web Admin, và backend chạy thật cho tất cả. Danh sách làm, không làm, hướng phát triển: [pham-vi](01-overview/pham-vi.md). Thay cho phạm vi cũ chỉ F1–F5. Vẫn giả lập: cổng thanh toán, eKYC, gửi OTP, chạm thẻ NFC (có code đọc thẻ thật nhưng chưa có thiết bị để thử, mục 8.4), in biên lai và phiếu (hiện trên màn hình; chỗ nào ở mục 3, 4, 8.6, 8.8 nói in, máy in nhiệt, Bluetooth là mô tả khi triển khai thật, code không tích hợp máy in). Đánh đổi: khối lượng lớn cho một người, nên làm theo mốc, xong lõi soát vé (F1–F5 và vé lẻ) rồi mới mở rộng, để lúc nào cũng có bản demo được ([handoff-docs](../handoff-docs/README.md)).
10. **Anti-passback theo chuyến:** cùng thẻ/QR quẹt lại trong cùng chuyến xe thì báo "Đã quẹt" (màu Vàng, không trừ tiền), không báo Đỏ; sang chuyến khác thì tính lượt mới. Chuyến do tiếp viên bấm "Bắt đầu chuyến (chiều đi/về)" khi xuất bến và "Kết thúc chuyến" ở trạm cuối; POS thấy GPS ở trạm cuối thì nhắc bấm; quên bấm thì tự mở chuyến mới sau 3 giờ. Chạy được khi offline. Theo cách làm của driver console ở các hệ thống vé điện tử (chọn ca/chuyến, kết thúc chuyến); GPS tự động hay sai ở đầu/cuối tuyến.
11. **Khiếu nại trừ tiền sai:** khách chọn một hoặc nhiều lượt trong lịch sử trên app hoặc nhờ quầy gửi, trong 30 ngày; Quản lý Trung tâm (Vé và khách hàng) xem `ScanLogs` và xử lý, vượt ngưỡng thì Admin duyệt ([change-approval](04-functions/change-approval.md)); chấp nhận thì ghi bút toán hoàn tiền, không sửa lượt gốc.
12. **Nợ:** sau đồng bộ bị ghi nợ thì server đưa thẻ/tài khoản vào Blacklist (lý do "nợ"), POS báo Đỏ mọi nơi; lần nạp sau tự trừ nợ trước, hết nợ thì gỡ Blacklist. App hiện số nợ và lý do.
13. **Máy POS cầm tay kho chung + đầu đọc cửa ra cố định (2026-12-21):** máy cầm tay lấy từ kho mỗi ca, xe và tuyến lấy từ phân công khi mở ca, nên mở ca cần mạng; sau đó chạy offline như cũ. Xe chạy tuyến theo số trạm có thể lắp thêm đầu đọc ở cửa sau (từ 2026-12-22 là tùy chọn, mục 8.20) (đăng ký theo biển số, lấy điện từ xe), không đăng nhập, không ca, không bán vé; chỉ nhận quẹt xuống và không bao giờ chặn khách. Hai máy không liên lạc với nhau: server ghép lượt xuống với lượt lên chưa ghép gần nhất của cùng tài khoản trên cùng biển số. Đầu đọc biết tuyến nhờ tải lịch phân công của xe trong ngày; chưa có lịch vẫn ghi lượt, server tự xác định khi đồng bộ. Lý do: không có bước chọn vai trò hay ghép máy nên không thể nhầm cửa; đúng cách các hệ thống có quẹt xuống thường làm (đầu đọc gắn ở cửa). Không chọn: (a) chọn checkin/checkout khi đăng nhập — chọn nhầm là mất tiền, dễ gian lận; (b) đăng nhập 2 máy rồi server chia vai — lắp nhầm cửa thì khách lên không trả tiền; (c) tem QR dán ở cửa — thêm việc in và thay tem. Đánh đổi: tốn đầu đọc cho xe tuyến theo số trạm.
14. **Giá theo bậc số trạm thay cho vùng (2026-12-21):** bậc theo số trạm đi qua, cấu hình theo nhóm giá. Lý do: chia vùng cứng làm khách đi ngắn qua ranh vùng bị tính như đi xa; người cấu hình không phải vẽ ranh vùng cho từng tuyến; khách dễ hiểu ("đi 5 trạm"). Server xác định trạm từ GPS của lượt quẹt (trạm gần nhất theo chiều chạy), `stop_seq` POS gửi chỉ để đối chiếu; lệch nhiều trạm thì đánh dấu nghi vấn. Rủi ro chấp nhận: khoảng cách giữa các trạm không đều (5 trạm nội thành ngắn hơn ngoại thành); thêm/bớt trạm làm đổi giá, nên sửa danh sách trạm phải qua phiên bản có ngày hiệu lực. Đã cân nhắc tính theo km chia bậc (công bằng hơn, nhưng khách khó tự nhẩm).
15. **Sơ đồ lộ trình trên POS thay cho bản đồ (2026-12-21):** POS hiện danh sách trạm dạng đường thẳng, dòng "Trạm kế" trên bảng LED và nút "Đã đến" (hoàn tác trong 5 giây) để chỉnh tay khi GPS chậm. Không dùng bản đồ vì tile cần mạng mà POS phải chạy offline, GPS hay sai ở đầu/cuối tuyến, và màn quét cần chỗ cho camera. Danh sách trạm (`RouteStops` của tuyến) tải xuống khi mở ca. Đổi trạm không tạo lượt quét, không vào hàng đợi đồng bộ.
16. **Tài khoản, lịch chạy và điều độ trong Web Admin (2026-12-21):** theo cách chia lớp của phần mềm lập lịch xe buýt (Optibus, HASTUS): lịch chạy → ca (xe + tuyến + chuyến dự kiến) → phân ca tuần có kiểm ràng buộc → điều độ trong ngày (vắng, đổi xe) → so kế hoạch với thực tế. Không làm tối ưu tự động số xe/số người. Chi tiết: [timetable-dispatch](04-functions/timetable-dispatch.md).
17. **Hệ thống thuộc Trung tâm, Quản lý chia theo đơn vị vận tải (2026-12-22):** thay cho Quản trị viên 2 cấp và thủ quỹ ngoài hệ thống. Lý do: tuyến được giao cho nhiều công ty, còn ví dùng chung và số liệu trợ giá là của toàn mạng; giá tuyến trợ giá do thành phố ban hành nên công ty không tự đặt giá; người thu tiền, người nhận tiền và người xử lý lệch là ba người khác nhau. Không chọn: (a) hệ thống của một công ty — phải thu hẹp số tuyến và ví; (b) chia Quản lý theo khu vực địa lý — tuyến chạy qua nhiều khu vực, trách nhiệm thật đi theo đơn vị; (c) mọi Quản lý toàn quyền — khó quy trách nhiệm; (d) Quản lý tự đổi giá không cần duyệt. Tài xế và tiếp viên chung một vai trò vì quyền giống nhau, chỉ khác nhiệm vụ trong ca (`duty`). Người thân quản lý thẻ, đối tượng ưu đãi và đầu đọc cửa ra không phải vai trò. Quyết toán giữa Trung tâm và đơn vị (trợ giá, tiền nạp thẻ thu hộ) ngoài hệ thống, hệ thống chỉ ra báo cáo. Bàn giao tiền: [shift-reconciliation](04-functions/shift-reconciliation.md).
18. **App Nhân viên riêng trên điện thoại cá nhân (2026-12-22):** nhân viên xe và thu ngân xem ca, chuyến, lương tạm tính, nhận thông báo và xin nghỉ. Tách khỏi App Soát vé vì POS là máy kho chung trả sau ca, còn đây là việc cá nhân; tách ra thì App Soát vé chỉ lo soát vé, không cần chế độ riêng cho việc cá nhân. Đánh đổi: thêm một app. Lương chỉ tạm tính, không gồm thuế, bảo hiểm, thưởng phạt. Không làm tự đổi ca giữa hai nhân viên (hướng mở rộng). Chi tiết: [staff-app](04-functions/staff-app.md).
19. **Máy nghiệp vụ mới phải được duyệt một lần (đổi 2026-12-22):** áp dụng cho App Soát vé và App Quầy, để nhân viên không dùng được điện thoại cá nhân. Nhân viên có ca hôm nay đăng nhập trên máy lạ thì máy tự sinh khóa và vào trạng thái chờ duyệt, chưa mở ca được; IT đơn vị duyệt trên Web Admin (chọn nhiều máy cùng lúc được), hoặc tự đăng nhập trên máy đó để chuẩn bị trước. IT vắng thì Quản lý đơn vị duyệt khẩn cấp. Đầu đọc cửa ra do IT đơn vị đăng nhập một lần để chọn biển số. Thay cho cách tự ghi nhận không cần duyệt (chốt cùng ngày): máy quầy thu tiền và xem thông tin khách, máy POS giữ khóa ký lượt offline, còn điện thoại riêng dễ bị root hoặc sửa app. Không chọn: (a) mã kích hoạt từng máy, vì không thể nhập tay cho hàng trăm máy; (b) chặn theo máy trên Web Admin, vì đã có mật khẩu, OTP (trình duyệt đã nhớ thì miễn 30 ngày, [08-security](08-security/README.md)) và đăng xuất từ xa; (c) App Nhân viên, vì vốn dùng trên điện thoại cá nhân. Rủi ro chấp nhận: hệ thống không tự biết máy nào là máy cá nhân, chỉ chặn máy chưa duyệt, nên phụ thuộc IT đối chiếu mã trên màn hình với máy thật. Hướng phát triển: phần mềm quản lý thiết bị (MDM). Chi tiết: [device-enrollment](04-functions/device-enrollment.md).
20. **Hai cách xác nhận xuống, bật/tắt được (2026-12-22):** nút trên App Hành khách có so vị trí điện thoại, trạm và xe trước khi hoàn, và đầu đọc cửa ra; bật một, cả hai hoặc tắt hết, theo mặc định chung hoặc từng tuyến. Lý do: không phải lắp máy thứ hai trên mọi xe; đầu đọc vẫn cần cho người dùng thẻ NFC. Không chọn: (a) QR dán ở trạm — ảnh chụp dùng lại được nên không chứng minh khách đã xuống, lại phải in cho hàng nghìn trạm; (b) chỉ so điện thoại với trạm (cách ban đầu, đổi cùng ngày) — xe dừng lâu ở trạm thì khách chưa xuống vẫn được hoàn. Đánh đổi: khi có mạng, máy trên xe phải gửi vị trí 15 giây một lần. Xe mất mạng hoặc không có GPS thì chỉ dùng GPS điện thoại, chấp nhận rủi ro. Rủi ro chấp nhận và cấu hình: [exit-confirm](04-functions/exit-confirm.md).
21. **Xác minh người cao tuổi và trẻ em không cần phát thẻ (2026-12-22):** dùng giấy tờ và điện thoại đã có: CCCD cho người từ 60 tuổi, QR của phụ huynh hoặc mã QR in cho trẻ. Lý do: hạn chế phát hành thẻ; hai nhóm này miễn phí hoặc đồng giá nên chỉ cần xác minh khi lên. Thẻ NFC giữ lại cho người phải trả tiền mà không dùng điện thoại, phát khi có yêu cầu. Không chọn: (a) bỏ hẳn thẻ NFC — nhóm đó chỉ còn vé lẻ tiền mặt, và mất phần "thẻ Offline" của đề tài; (b) trừ tiền bằng CCCD — QR cố định, ảnh chụp dùng được, số CCCD không đổi được như mã thẻ. Rủi ro chấp nhận: mã QR in của trẻ chụp lại được, chặn bằng giới hạn lượt và khóa mã. Chi tiết: [age-verification](04-functions/age-verification.md).
22. **Vai trò IT đơn vị (2026-12-22):** tách tài khoản nhân viên và thiết bị khỏi Quản lý đơn vị, thêm xử lý yêu cầu hỗ trợ kỹ thuật. Lý do: Quản lý đơn vị vừa cấp tài khoản, vừa phân ca, vừa xử lý lệch tiền là quá nhiều quyền. IT tạo tài khoản khống cũng không soát vé hay thu tiền được vì phải có Quản lý đơn vị phân ca. IT không đặt và không thấy mật khẩu, để khi thiếu tiền hay có lượt gian lận vẫn quy được trách nhiệm. Không chọn: (a) gọi là "Điều hành", dễ nhầm với điều độ; (b) IT dùng chung cho mọi đơn vị, sẽ thấy nhân viên của đơn vị khác. Chi tiết: [support-ticket](04-functions/support-ticket.md), [03-rbac](03-rbac/README.md).
23. **6 module backend thay 4 (2026-12-22):** thay `auth_ekyc` bằng `identity`, `pos_sync_debt` bằng `pos_ops`; thêm `scheduling` (phân ca, lịch chạy, nghỉ, lương) và `reporting` (chỉ đọc); nợ và Blacklist chuyển sang `fare_wallet`. Lý do: quét vé gọi ví để trừ tiền, còn nạp tiền phải gỡ chặn, nên để nợ ở module quét vé thì hai module gọi vòng nhau; báo cáo cần ghép dữ liệu của mọi module. Mọi module giữ đủ 4 tầng cho đồng đều. Không chọn: (a) giữ 4 module và chỉ chuyển nợ — phân ca, đối soát, báo cáo vẫn dồn một chỗ; (b) microservices — quét và trừ tiền không còn chung một giao dịch database.
24. **Phiên lưu ở server (2026-12-22):** JWT mang mã phiên, server kiểm phiên ở mỗi yêu cầu, để đăng xuất từ xa, khóa tài khoản và đổi mật khẩu có hiệu lực ngay. Không chọn JWT thuần: người bị khóa còn dùng được tới khi token hết hạn. Quy tắc: [08-security](08-security/README.md).
25. **Không thêm Redis, Celery hay message broker (2026-12-22):** việc định kỳ chạy bằng bộ hẹn giờ trong backend, có khóa ở PostgreSQL để không chạy trùng; trạng thái hết hạn tính khi đọc. Đánh đổi: chỉ chạy được một tiến trình hẹn giờ; đủ cho quy mô demo.
26. **Đơn vị vận tải do Trung tâm đưa vào, không tự đăng ký (2026-12-22):** Quản lý Trung tâm (Khai thác) lập hồ sơ (giấy phép kinh doanh vận tải loại hình xe buýt, hợp đồng, tuyến), Admin duyệt; đủ người và xe thì đơn vị mới hoạt động; tạm ngừng và chấm dứt có điều kiện, dữ liệu cũ giữ nguyên. Lý do: ngoài đời tuyến được giao qua đấu thầu hoặc đặt hàng, có hợp đồng và thời hạn. Không chọn: (a) công ty tự đăng ký trên web — vẫn phải có người duyệt, thêm một trang công khai cần bảo vệ; (b) một mình Admin tạo — một người quyết việc giao tuyến. Chi tiết: [company-onboarding](04-functions/company-onboarding.md).
27. **Tìm địa điểm bằng dữ liệu mở trong database của mình, tự tính tuyến (2026-12-24):** địa điểm lấy từ Overture Maps (quanh TP.HCM có 503.824 nơi, 102.938 nơi ăn uống), nạp vào PostgreSQL; tuyến, chỗ chuyển và giá do server tự tính. Lý do: không có thẻ thanh toán và ngân sách; demo không phụ thuộc Internet; nội dung khách tìm không gửi ra ngoài; dịch vụ ngoài không biết giá theo số trạm, tiền hoàn và miễn chặng 2. Không chọn: (a) Google Places — cần thẻ, và không được hiện kết quả trên bản đồ khác Google; (b) VietMap — không đăng ký được tài khoản; (c) chỉ dùng OSM — thiếu nhiều quán nhỏ. Đánh đổi: ít đầy đủ hơn Google Maps, gần như không biết nơi đã đóng cửa, số nhà và hẻm có thể thiếu nên cho khách chấm điểm trên bản đồ. Chi tiết: [journey-planning](04-functions/journey-planning.md).
28. **Bấm xuống xe thì POS kêu ngay, tiền hoàn sau khi rời xe (2026-12-24):** một lần bấm làm hai việc: báo lên POS của đúng xe để nhân viên biết có khách xuống, và chờ đủ điều kiện mục 8.20 rồi mới hoàn. Khách bấm được từ khi còn trên xe. Không chọn: (a) hoàn ngay lúc bấm — khách bấm sớm, nhận tiền rồi đi tiếp; (b) WebSocket hoặc message broker — POS hỏi server 3 giây một lần là đủ, giữ quyết định 8.25. Đánh đổi: POS mất mạng thì không kêu. Chi tiết: [exit-confirm](04-functions/exit-confirm.md).
29. **Khách báo xe đón, POS thấy số khách chờ (2026-12-26):** báo cho mọi tuyến đi thẳng được từ trạm lên tới trạm xuống, chỉ hiện khi xe còn cách tối đa 5 trạm; khách thấy xe gần nhất còn mấy trạm. Vị trí xe lấy từ trạm hiện tại của POS nên dùng được cho cả tuyến đồng giá. Không chọn: (a) báo cho mọi xe chưa qua trạm — POS ở rất xa cũng hiện, gây nhiễu; (b) bắt mọi tuyến gửi GPS 15 giây một lần — tốn mạng mà không cần; (c) báo số phút — chưa có số liệu để ước tính. Đánh đổi: POS mất mạng thì không nhận, app nói rõ và nhắc khách vẫy xe. Chi tiết: [pickup-request](04-functions/pickup-request.md).
30. **Đường đi bộ bằng OSRM tự chạy (2026-12-26):** dữ liệu OpenStreetMap cắt quanh TP.HCM, đóng sẵn trong image, chỉ backend gọi được. Lý do: không tốn phí, không gửi vị trí khách ra ngoài, demo không cần Internet. Không chọn: (a) Google Directions, Mapbox — cần thẻ thanh toán và gửi vị trí khách cho bên thứ ba; (b) tự viết bộ tìm đường — thêm code phải bảo trì. GPS chỉ chạy khi app đang mở; chạy nền để sau vì phải thêm quyền vị trí nền và tốn pin. Chi tiết: [journey-planning](04-functions/journey-planning.md).

## 9. Cấu trúc repo

Cây thư mục chi tiết và trạng thái từng thư mục: [README.md](../README.md#cây-thư-mục) (nguồn chuẩn).

Đã chốt: mỗi module backend có đủ 4 tầng (`backend/app/modules/<module>/{api,application,domain,infrastructure}`), phần dùng chung ở `backend/app/core/`; client tách `mobile/` (passenger, pos, counter, staff), `web/` (admin). Phần dùng chung ở `packages/`: `tokens`, `api-client` (app và web), `ui-mobile` (4 app), nối bằng npm workspaces (chốt 2026-12-22, thay `web/shared`). Lý do: một người làm 5 giao diện, đổi một API chỉ sửa một chỗ và sai kiểu thì báo ngay. Đánh đổi: dựng ban đầu khó hơn, sửa sai phần chung thì hỏng nhiều app; nên màn hình và logic riêng vẫn để trong từng app.
