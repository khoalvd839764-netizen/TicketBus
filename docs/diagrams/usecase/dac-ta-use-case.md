# Đặc tả Use Case

Đặc tả 15 use case chính theo mẫu. Danh sách đủ 68 use case và sơ đồ: [README](README.md). File này trình bày cho báo cáo; quy tắc chuẩn nằm ở file dẫn cuối mỗi use case.

Điều kiện chung: trừ UC01, UC02, UC03, tác nhân phải đăng nhập đúng vai trò; hệ thống kiểm quyền ở server.

### UC02. Đăng ký tài khoản

| | |
|---|---|
| **Tác nhân** | Khách vãng lai; Dịch vụ định danh (phụ) |
| **Mục tiêu** | Có tài khoản và ví để đi xe |
| **Điều kiện trước** | Có số điện thoại chưa đăng ký |
| **Điều kiện sau** | Tài khoản và ví được tạo, điện thoại được cấp chứng chỉ để ký mã QR |

**Luồng chính**

1. Khách nhập số điện thoại.
2. Hệ thống gửi mã OTP (UC53).
3. Khách nhập mã OTP.
4. Hệ thống tạo tài khoản, ví, đăng ký điện thoại ký mã QR.
5. App mời xác thực danh tính bằng CCCD; khách làm ngay (UC54) hoặc chọn "Bổ sung sau".
6. App mở trang chủ, khách đi xe được ngay.

**Luồng phụ, ngoại lệ**

- **3a. OTP sai hoặc hết hạn:** báo lỗi, cho gửi lại mã; sai nhiều lần thì phải xin mã mới.
- **1a. Số đã có tài khoản:** chuyển sang đăng nhập (UC03).
- **5a. Khách làm xác thực:** quét QR trên CCCD và có ảnh mặt trước thì xác minh ngay; thiếu một trong hai, hoặc là người cao tuổi, thì chờ Trung tâm (Vé và khách hàng) duyệt.
- **5b. CCCD đã gắn tài khoản khác:** từ chối, hướng dẫn liên hệ Trung tâm.
- **5c. Bỏ qua:** vẫn có ví và mã QR; chỉ chưa có ưu đãi.

Quy tắc chi tiết: [auth-ekyc](../../04-functions/auth-ekyc.md), [dynamic-qr](../../04-functions/dynamic-qr.md), [08-security](../../08-security/README.md)

### UC04. Nạp tiền vào ví

| | |
|---|---|
| **Tác nhân** | Khách hàng; Cổng thanh toán (phụ) |
| **Mục tiêu** | Thêm tiền vào ví |
| **Điều kiện trước** | Đã đăng nhập, có mạng |
| **Điều kiện sau** | Ví được cộng tiền đúng một lần, sổ cái có giao dịch nạp |

**Luồng chính**

1. Khách chọn số tiền.
2. Hệ thống tạo lệnh nạp, hiện "Đang xử lý" và mã giao dịch.
3. Cổng thanh toán trả kết quả thành công.
4. Hệ thống ghi giao dịch nạp vào sổ cái.
5. Hệ thống báo thành công và số dư mới.

**Luồng phụ, ngoại lệ**

- **1a. Dưới mức tối thiểu 10.000đ:** không cho gửi.
- **3a. Cổng trả kết quả chậm:** giữ "Đang xử lý", app hỏi lại theo mã giao dịch, không cho nạp lại lệnh đó.
- **3b. Thất bại:** báo thất bại, ví không đổi.
- **3c. Cổng gọi lại hai lần:** chỉ cộng tiền một lần.
- **4a. Đang nợ (UC55):** trừ nợ trước, phần còn lại vào ví; hết nợ thì tự gỡ chặn.

Cổng thanh toán hiện là giả lập. Bản demo đã nhập tài khoản nhận tiền thì bước 3 là khách chuyển khoản theo mã VietQR rồi tự bấm xác nhận, không kiểm tiền về ([đặc tả mục 4](../../00-dac-ta-tong-quan.md), Nạp tiền).

Quy tắc chi tiết: [đặc tả mục 4, 5](../../00-dac-ta-tong-quan.md)

### UC07. Xác nhận xuống xe

| | |
|---|---|
| **Tác nhân** | Khách hàng |
| **Mục tiêu** | Được hoàn phần tiền chênh trên tuyến tính theo số trạm |
| **Điều kiện trước** | Có lượt lên chưa xác nhận xuống trong 3 giờ; tuyến có bật cách xác nhận |
| **Điều kiện sau** | Có lượt xuống ghép với lượt lên, ví được hoàn tiền chênh |

**Luồng chính**

1. Khách bấm "Xuống xe" khi sắp xuống hoặc vừa xuống; POS của xe kêu báo.
2. App đo vị trí lần 1, hiện trạm gần nhất và đếm ngược 35 giây.
3. Giây 30, app đo vị trí lần 2 và gửi cả hai lần đo.
4. Hệ thống kiểm hai lần đo cùng gần một trạm phía sau trạm lên, xe đã ghé trạm đó và điện thoại đã tách khỏi xe.
5. Hệ thống tính lại giá theo số trạm đã đi, ghi giao dịch hoàn chênh.
6. App hiện số trạm, giá chuyến và số tiền hoàn.

**Luồng phụ, ngoại lệ**

- **1a. Dùng đầu đọc cửa ra:** khách quẹt QR hoặc thẻ ở cửa sau, hệ thống làm từ bước 5.
- **4a. Đã rời trạm hoặc GPS yếu:** không hoàn, cho thử lại khi còn gần trạm.
- **4b. Xe còn ở trạm:** chờ tối đa 3 phút tới khi điện thoại và xe tách nhau; cùng rời trạm thì không hoàn.
- **4c. Không có vị trí xe (mất mạng, không GPS):** chỉ dùng GPS điện thoại.
- **4d. Phát hiện vị trí giả:** từ chối, đánh dấu tài khoản nghi vấn.
- **3a. Điện thoại mất mạng:** app ký và lưu lại, gửi sau trong 24 giờ.
- **Khách quên xác nhận:** giữ mức đã thu khi lên, không phạt.

Quy tắc chi tiết: [exit-confirm](../../04-functions/exit-confirm.md), [fare-calculation](../../04-functions/fare-calculation.md)

### UC12. Gửi khiếu nại

| | |
|---|---|
| **Tác nhân** | Khách hàng, hoặc Thu ngân gửi hộ |
| **Mục tiêu** | Báo lượt bị trừ tiền sai |
| **Điều kiện trước** | Có lượt đi trong 30 ngày gần nhất |
| **Điều kiện sau** | Có khiếu nại ở trạng thái chờ xử lý |

**Luồng chính**

1. Khách mở lịch sử và chọn một hoặc nhiều lượt cùng lý do.
2. Khách chọn lý do, ghi mô tả và gửi.
3. Hệ thống tạo khiếu nại gắn với các lượt đã chọn.
4. Hệ thống báo đã nhận. Kết quả được báo sau khi xử lý (UC46).

**Luồng phụ, ngoại lệ**

- **1a. Lượt quá 30 ngày:** không cho chọn.
- **1b. Lượt đang có khiếu nại chưa xong:** không cho gửi thêm.
- **1c. Khách nhờ quầy:** thu ngân tra cứu khách với lý do khiếu nại (UC23) rồi làm từ bước 1.

Quy tắc chi tiết: [complaint](../../04-functions/complaint.md)

### UC14. Mở ca soát vé

| | |
|---|---|
| **Tác nhân** | Nhân viên xe |
| **Mục tiêu** | Bắt đầu ca trên đúng tuyến và xe được phân |
| **Điều kiện trước** | Được phân ca hôm nay; máy POS đã được duyệt và có mạng; đơn vị vận tải đang hoạt động |
| **Điều kiện sau** | Ca ở trạng thái đang mở, POS có dữ liệu để chạy khi mất mạng |

**Luồng chính**

1. Nhân viên đăng nhập trên máy POS.
2. Hệ thống kiểm tài khoản và máy cùng đơn vị.
3. Hệ thống hiện ca được phân: tuyến, xe, giờ.
4. Nhân viên xác nhận mở ca.
5. POS tải danh sách chặn, trạm, giá vé lẻ, chính sách tuổi.
6. Hệ thống ghi nhận ca đã mở.

**Luồng phụ, ngoại lệ**

- **2a. Máy của đơn vị khác:** từ chối.
- **2b. Máy mới:** hệ thống ghi nhận máy ở trạng thái chờ duyệt, chưa mở ca được; IT đơn vị duyệt xong thì tiếp tục bước 3.
- **3a. Chưa được phân ca:** báo "Bạn chưa được phân ca hôm nay".
- **4a. Đang có ca khác chưa kết:** không cho mở.
- **4b. Dữ liệu cũ trên máy quá 24 giờ chưa gửi:** phải đồng bộ xong mới mở được ca.

Quy tắc chi tiết: [shift-reconciliation](../../04-functions/shift-reconciliation.md), [device-enrollment](../../04-functions/device-enrollment.md)

### UC16. Soát vé

| | |
|---|---|
| **Tác nhân** | Nhân viên xe |
| **Mục tiêu** | Xác nhận khách được lên xe và thu đúng tiền |
| **Điều kiện trước** | Ca đang mở, có chuyến đang chạy, POS có mạng |
| **Điều kiện sau** | Có lượt đi; ví khách bị trừ đúng giá |

**Luồng chính**

1. Khách đưa mã QR, thẻ NFC hoặc CCCD.
2. POS đọc mã, kiểm chữ ký, danh sách chặn và lượt trùng trong chuyến.
3. POS gửi lượt lên server với mã lượt riêng.
4. Server tính giá và trừ ví (UC52).
5. Server trả kết quả trong 700 ms.
6. POS hiện màu Xanh và phát âm thanh.

**Luồng phụ, ngoại lệ**

- **2a. Mã sai, hết hạn hoặc bị chặn:** màu Đỏ kèm lý do.
- **2b. Đã quẹt trong chuyến này:** màu Vàng, không trừ tiền.
- **1a. CCCD:** đủ 60 tuổi thì Xanh, 0đ, không cần tài khoản; chưa đủ thì Đỏ.
- **4a. Không đủ tiền:** màu Đỏ; khách có thể mua vé lẻ (UC20).
- **5a. Server không trả lời trong 700 ms:** chuyển sang UC17.
- **6a. Có trẻ đi cùng:** thêm trẻ em, trừ vào ví khách vừa quét (UC21).

Quy tắc chi tiết: [scan-ticket](../../04-functions/scan-ticket.md), [fare-calculation](../../04-functions/fare-calculation.md)

### UC17. Soát vé khi mất mạng

| | |
|---|---|
| **Tác nhân** | Nhân viên xe |
| **Mục tiêu** | Vẫn cho khách lên xe khi không có mạng |
| **Điều kiện trước** | Ca đã mở; POS mất mạng hoặc server chậm quá 700 ms |
| **Điều kiện sau** | Lượt nằm trong hàng đợi của POS; có mạng thì được tính tiền đúng một lần |

**Luồng chính**

1. POS kiểm chữ ký mã QR hoặc mã thẻ, danh sách chặn trên máy, lượt trùng trong chuyến.
2. POS hiện Xanh "Đã ghi nhận", không hiện giá.
3. POS lưu lượt vào máy kèm số thứ tự và mã nối chuỗi.
4. Có mạng lại, POS gửi từng lượt theo thứ tự (UC18).
5. Server kiểm chuỗi, tính giá theo thời điểm đi và trừ ví (UC52).
6. Server báo đã nhận, POS bỏ lượt khỏi hàng đợi.

**Luồng phụ, ngoại lệ**

- **1a. Mã sai hoặc bị chặn:** màu Đỏ.
- **5a. Ví không đủ tiền:** ghi nợ phần thiếu và chặn tài khoản tới khi trả nợ (UC55).
- **4a. Gửi lại lượt đã nhận:** server trả kết quả cũ, không trừ thêm.
- **5b. Thiếu lượt hoặc sai chuỗi:** vẫn nhận lượt hợp lệ, đánh dấu máy nghi vấn, ca không tự đối soát.
- **4b. Hàng đợi quá 4 giờ chưa gửi:** cảnh báo nhân viên xe.

Quy tắc chi tiết: [offline-sync](../../04-functions/offline-sync.md), [online-offline](../../00-architecture/online-offline.md)

### UC19. Kết ca soát vé

| | |
|---|---|
| **Tác nhân** | Nhân viên xe |
| **Mục tiêu** | Đóng ca và biết số tiền mặt phải nộp |
| **Điều kiện trước** | Ca đang mở, đã kết thúc chuyến |
| **Điều kiện sau** | Ca ở trạng thái đã kết, chờ nộp tiền; có phiếu kết ca |

**Luồng chính**

1. Nhân viên chọn "Kết ca".
2. POS gửi hết lượt còn chờ (UC18).
3. Hệ thống tính số lượt theo từng loại và tiền mặt phải nộp.
4. Nhân viên xác nhận.
5. Hệ thống đóng ca và hiện phiếu kết ca có mã ca, không ghi số tiền.
6. Nhân viên mang tiền và phiếu đến thu ngân (UC28).

**Luồng phụ, ngoại lệ**

- **2a. Còn lượt chưa gửi được:** không cho kết ca, hiện số lượt còn lại.

Quy tắc chi tiết: [shift-reconciliation](../../04-functions/shift-reconciliation.md)

### UC20. Bán vé lẻ

| | |
|---|---|
| **Tác nhân** | Nhân viên xe |
| **Mục tiêu** | Bán vé cho khách không có tài khoản hoặc không đủ tiền |
| **Điều kiện trước** | Có chuyến đang chạy |
| **Điều kiện sau** | Mỗi vé là một lượt tiền mặt có số biên lai |

**Luồng chính**

1. Nhân viên chọn "Bán vé lẻ".
2. POS hiện giá niêm yết của tuyến, không sửa được.
3. Nhân viên chọn số vé và số tiền khách đưa.
4. POS tính tiền thối.
5. Nhân viên thu tiền và bấm "Đã thu".
6. POS ghi lượt và hiện biên lai.

**Luồng phụ, ngoại lệ**

- **Mất mạng:** vẫn bán được, lượt gửi lên sau (UC18).
- **6a. Máy in hết giấy:** lượt vẫn được ghi, cho in lại hoặc khách chụp số vé.
- **Bấm nhầm:** không sửa, không hủy trên POS; lệch tiền xử lý khi đối soát.

Quy tắc chi tiết: [scan-ticket](../../04-functions/scan-ticket.md)

### UC24. Làm thẻ mới

| | |
|---|---|
| **Tác nhân** | Thu ngân; Khách hàng (đọc mã OTP) |
| **Mục tiêu** | Cấp thẻ NFC cho khách có yêu cầu |
| **Điều kiện trước** | Ca quầy đang mở, có mạng; thẻ chưa gắn tài khoản nào |
| **Điều kiện sau** | Thẻ gắn với tài khoản khách; sổ cái có tiền cọc và tiền nạp |

**Luồng chính**

1. Thu ngân chọn lý do "Làm thẻ mới", nhập số điện thoại khách.
2. Hệ thống gửi OTP, khách đọc mã (UC53).
3. Hệ thống tìm hoặc tạo tài khoản theo số điện thoại.
4. Thu ngân thu tiền cọc và tiền nạp ban đầu (nếu có).
5. Thu ngân chạm thẻ mới vào máy.
6. Hệ thống gắn thẻ, ghi sổ cái và báo hoàn tất.

**Luồng phụ, ngoại lệ**

- **5a. Thẻ đã gắn tài khoản khác:** từ chối.
- **1a. Khách không có điện thoại:** dùng số của người thân và gán người quản lý hộ.
- **1b. Tài khoản của chính thu ngân:** từ chối, nhờ thu ngân khác.
- **Mất mạng:** khóa mọi thao tác thu tiền.

Quy tắc chi tiết: [card-lifecycle](../../04-functions/card-lifecycle.md)

### UC28. Nhận bàn giao tiền ca

| | |
|---|---|
| **Tác nhân** | Thu ngân |
| **Mục tiêu** | Nhận đúng tiền mặt của ca xe |
| **Điều kiện trước** | Ca quầy đang mở; ca xe cùng đơn vị đã kết; người nhận khác người nộp |
| **Điều kiện sau** | Ca xe đã đối soát, hoặc được đánh dấu lệch |

**Luồng chính**

1. Thu ngân quét mã trên phiếu kết ca hoặc chọn ca trong danh sách.
2. Thu ngân đếm tiền và nhập số đếm được.
3. Thu ngân xác nhận.
4. Hệ thống so với số phải nộp và hiện kết quả.
5. Khớp thì ca chuyển sang đã đối soát, tiền cộng vào ca quầy.

**Luồng phụ, ngoại lệ**

- **4a. Lệch:** ca chuyển sang trạng thái lệch, Quản lý đơn vị xử lý (UC36).
- **1a. Ca do chính mình chạy:** từ chối.
- **Trước bước 3:** hệ thống không hiện số phải nộp, kể cả trong phản hồi API.
- **Quầy không có người:** Quản lý đơn vị nhận thay, và quản lý khác xử lý nếu lệch.

Quy tắc chi tiết: [shift-reconciliation](../../04-functions/shift-reconciliation.md)

### UC33. Phân ca

| | |
|---|---|
| **Tác nhân** | Quản lý đơn vị |
| **Mục tiêu** | Xếp người và xe cho từng ca trong tuần |
| **Điều kiện trước** | Có lịch chạy, nhân viên, xe còn hạn phù hiệu; hợp đồng còn hiệu lực |
| **Điều kiện sau** | Ca được gửi tới nhân viên; POS cho mở ca đúng người |

**Luồng chính**

1. Quản lý chọn tuần và chọn chia ca từ lịch chạy.
2. Hệ thống đề xuất các ca theo số xe.
3. Quản lý gán nhân viên và xe vào từng ca.
4. Hệ thống kiểm ràng buộc sau mỗi lần gán.
5. Quản lý gửi lịch, nhân viên nhận thông báo trong app.

**Luồng phụ, ngoại lệ**

- **4a. Trùng giờ, sai vai trò, xe hết hạn phù hiệu, ngoài hợp đồng:** không cho lưu.
- **4b. Quá giờ làm hoặc nghỉ giữa ca quá ngắn:** cảnh báo, lưu được khi ghi lý do.
- **3a. Nhân viên đã được duyệt nghỉ:** không cho gán.
- **5a. Còn ca chưa có người:** vẫn gửi được, hiện danh sách ca thiếu.

Quy tắc chi tiết: [timetable-dispatch](../../04-functions/timetable-dispatch.md), [company-onboarding](../../04-functions/company-onboarding.md)

### UC42. Quản lý đơn vị vận tải

| | |
|---|---|
| **Tác nhân** | Trung tâm Khai thác |
| **Mục tiêu** | Đưa đơn vị vận tải mới vào hệ thống, tạm ngừng hoặc chấm dứt |
| **Điều kiện trước** | Đơn vị đã ký hợp đồng với Trung tâm (ngoài hệ thống) |
| **Điều kiện sau** | Hồ sơ đơn vị chờ Admin duyệt; duyệt và đủ điều kiện thì đơn vị hoạt động |

**Luồng chính**

1. Trung tâm Khai thác chọn "Thêm đơn vị".
2. Nhập thông tin công ty, giấy phép, hợp đồng và các tuyến được giao.
3. Hệ thống kiểm giấy phép có loại hình xe buýt và tuyến không trùng thời gian.
4. Quản lý gửi duyệt; Admin duyệt bằng UC48.
5. Admin tạo ít nhất 2 Quản lý đơn vị và 1 IT đơn vị (UC49).
6. Đơn vị nhập xe và nhân viên.
7. Tới ngày hợp đồng và đủ điều kiện, hệ thống chuyển đơn vị sang hoạt động.

**Luồng phụ, ngoại lệ**

- **3a. Tuyến đang thuộc đơn vị khác:** không cho gửi, hiện hợp đồng đang giữ tuyến.
- **3b. Mã số doanh nghiệp đã có:** mở hồ sơ đang có.
- **Tạm ngừng:** có hiệu lực ngay, bắt buộc ghi lý do; ca đang chạy vẫn chạy hết. Mở lại phải qua Admin.
- **Chấm dứt:** chỉ khi đã chuyển hết tuyến và đối soát xong mọi ca.

Quy tắc chi tiết: [company-onboarding](../../04-functions/company-onboarding.md)

### UC46. Xử lý khiếu nại

| | |
|---|---|
| **Tác nhân** | Trung tâm Vé, khách hàng |
| **Mục tiêu** | Trả lời khiếu nại và hoàn tiền khi đúng |
| **Điều kiện trước** | Có khiếu nại đang mở; người xử lý không phải chủ khiếu nại |
| **Điều kiện sau** | Khiếu nại đã đóng; tiền hoàn (nếu có) vào ví bằng giao dịch mới |

**Luồng chính**

1. Quản lý mở khiếu nại.
2. Hệ thống hiện lượt gốc và kết quả tính lại.
3. Quản lý kết luận khách đúng, nhập số tiền hoàn và lời trả lời.
4. Hệ thống kiểm tổng đã hoàn cho khách trong 30 ngày.
5. Hệ thống ghi giao dịch hoàn tiền và báo khách.

**Luồng phụ, ngoại lệ**

- **3a. Khách không đúng:** từ chối, bắt buộc ghi lý do.
- **4a. Tổng hoàn vượt 100.000đ:** chờ Admin duyệt (UC48), chưa ghi sổ cái.
- **3b. Số hoàn lớn hơn số đã trừ:** không cho nhập.
- **2a. Lượt chưa tính xong:** xử lý sau khi server tính lại.

Quy tắc chi tiết: [complaint](../../04-functions/complaint.md), [change-approval](../../04-functions/change-approval.md)

### UC48. Duyệt thay đổi

| | |
|---|---|
| **Tác nhân** | Admin |
| **Mục tiêu** | Kiểm soát các thay đổi quan trọng |
| **Điều kiện trước** | Có yêu cầu đang chờ; Admin không phải người soạn |
| **Điều kiện sau** | Thay đổi có hiệu lực từ ngày đã chọn, hoặc bị từ chối |

**Luồng chính**

1. Admin mở danh sách chờ duyệt.
2. Admin chọn một yêu cầu.
3. Hệ thống hiện nội dung cũ và mới, phạm vi ảnh hưởng.
4. Admin duyệt.
5. Hệ thống ghi phiên bản mới với ngày hiệu lực và lưu nhật ký.

**Luồng phụ, ngoại lệ**

- **4a. Từ chối:** bắt buộc ghi lý do, trả lại người soạn.
- **4b. Quá ngày hiệu lực:** không cho duyệt, người soạn chọn ngày khác.
- **4c. Dữ liệu gốc đã đổi từ lúc soạn:** yêu cầu soạn lại.
- **Hoàn tiền khiếu nại:** ghi giao dịch ngay khi duyệt, không chờ ngày hiệu lực.

Quy tắc chi tiết: [change-approval](../../04-functions/change-approval.md)
