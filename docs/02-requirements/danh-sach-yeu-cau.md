# Danh sách yêu cầu và đặc tả cần có

Bản tổng hợp cho báo cáo PTTKHT. Quy tắc chi tiết của từng chức năng: [04-functions](../04-functions/README.md); phạm vi: [pham-vi](../01-overview/pham-vi.md).

## 1. Yêu cầu chức năng (Functional Requirements)

Chia theo 7 nhóm của sơ đồ phân rã chức năng (báo cáo, Bảng 4.1). Mã có dạng `FR-<nhóm>-<số>`, `NFR-<nhóm>-<số>`. Thêm yêu cầu mới thì lấy số kế tiếp trong nhóm, không đánh số lại mã cũ vì use case, user story và ca kiểm thử dẫn theo mã.

### 1. Xác thực, tài khoản, thiết bị, QR động (`FR-AUTH`)
| Mã | Chức năng | Vai trò |
|---|---|---|
| FR-AUTH-01 | Đăng ký, đăng nhập bằng OTP, xác thực danh tính (giả lập) | Khách vãng lai, Khách hàng |
| FR-AUTH-02 | Hiện mã QR động để lên xe, kể cả khi điện thoại mất mạng | Khách hàng |
| FR-AUTH-03 | Khóa tài khoản, thu hồi máy, duyệt máy mới khi khẩn cấp | Quản lý đơn vị |
| FR-AUTH-04 | Tạo, sửa, khóa, cho nghỉ việc nhân viên | IT đơn vị |
| FR-AUTH-05 | Duyệt máy mới, quản lý thiết bị, đăng xuất phiên từ xa | IT đơn vị |
| FR-AUTH-06 | Quản lý tài khoản Quản lý, IT, Admin | Admin |
| FR-AUTH-07 | Đăng nhập, quên mật khẩu, đổi mật khẩu cho nhân viên và quản lý; Web Admin nhớ trình duyệt 30 ngày | Nhân viên, quản lý |
| FR-AUTH-08 | Bắt buộc cập nhật khi bản app thấp hơn bản tối thiểu | Bốn app Android |

### 2. Ví, giá vé, thẻ NFC, vé kỳ (`FR-PAY`)
| Mã | Chức năng | Vai trò |
|---|---|---|
| FR-PAY-01 | Nạp tiền, xem số dư, lịch sử ví, trả nợ | Khách hàng |
| FR-PAY-02 | Mua vé ngày, tuần, tháng | Khách hàng |
| FR-PAY-03 | Xác nhận xuống xe, nhận tiền hoàn chênh | Khách hàng |
| FR-PAY-04 | Xem lịch sử chuyến và cách tính tiền | Khách hàng |
| FR-PAY-05 | Quản lý thẻ NFC của mình và người thân, báo mất | Khách hàng |
| FR-PAY-06 | Tra cứu khách có lý do | Thu ngân |
| FR-PAY-07 | Làm, đổi, trả, khóa thẻ | Thu ngân |
| FR-PAY-08 | Nạp tiền mặt | Thu ngân |
| FR-PAY-09 | Tính giá, trừ ví, ghi nợ, chặn và gỡ chặn | Hệ thống |
| FR-PAY-10 | Đầu đọc cửa ra ghi nhận khách xuống xe | Hệ thống |

### 3. Soát vé, ca xe, đồng bộ offline (`FR-SCAN`)
| Mã | Chức năng | Vai trò |
|---|---|---|
| FR-SCAN-01 | Mở ca, kết ca, bắt đầu và kết thúc chuyến | Nhân viên xe |
| FR-SCAN-02 | Soát vé bằng QR, thẻ NFC (chưa thử trên thiết bị thật, [đặc tả 8.4](../00-dac-ta-tong-quan.md)), CCCD khi có mạng | Nhân viên xe |
| FR-SCAN-03 | Soát vé khi mất mạng và tự đồng bộ sau | Nhân viên xe |
| FR-SCAN-04 | Bán vé lẻ tiền mặt | Nhân viên xe |
| FR-SCAN-05 | Ghi lượt miễn vé, thêm trẻ em đi cùng | Nhân viên xe |
| FR-SCAN-06 | Mở ca, kết ca quầy | Thu ngân |
| FR-SCAN-07 | Nhận bàn giao tiền ca xe | Thu ngân |
| FR-SCAN-08 | Đối soát ca, xử lý tiền lệch | Quản lý đơn vị |
| FR-SCAN-09 | Phát hiện lượt nghi vấn | Hệ thống |
| FR-SCAN-10 | Nghe tiếng báo và thấy số khách, trạm khi khách bấm xuống xe trên app; thấy số khách chờ ở trạm sắp tới | Nhân viên xe |
| FR-SCAN-11 | Ghi nhận nộp tiền ca vào ngân hàng, hủy phiếu ghi sai | Quản lý đơn vị |

### 4. Đối tượng ưu đãi (`FR-DISC`)
| Mã | Chức năng | Vai trò |
|---|---|---|
| FR-DISC-01 | Tạo, khóa mã QR cho con | Khách hàng |
| FR-DISC-02 | Nộp hồ sơ ưu đãi học sinh, sinh viên | Khách hàng |
| FR-DISC-03 | Nhận hồ sơ ưu đãi, gửi khiếu nại hộ | Thu ngân |
| FR-DISC-04 | Duyệt hồ sơ ưu đãi; duyệt, thu hồi xác thực CCCD | Trung tâm Vé và khách hàng |

### 5. Hành trình, bản đồ, độ đông (`FR-MAP`)
| Mã | Chức năng | Vai trò |
|---|---|---|
| FR-MAP-01 | Xem tuyến, trạm, giá vé, độ đông (không cần đăng nhập) | Khách vãng lai, Khách hàng |
| FR-MAP-02 | Tìm địa điểm, xem gợi ý tuyến kèm giá (không cần đăng nhập) | Khách vãng lai, Khách hàng |
| FR-MAP-03 | Báo xe tới đón ở trạm, xem xe gần nhất còn mấy trạm | Khách hàng |

### 6. Đơn vị vận tải, phân ca, nhân viên (`FR-OPS`)
| Mã | Chức năng | Vai trò |
|---|---|---|
| FR-OPS-01 | Xem lịch làm, chuyến, lương tạm tính | Nhân viên xe, Thu ngân |
| FR-OPS-02 | Gửi, rút đơn xin nghỉ | Nhân viên xe, Thu ngân |
| FR-OPS-03 | Gửi, theo dõi yêu cầu hỗ trợ kỹ thuật | Nhân viên xe, Thu ngân |
| FR-OPS-04 | Quản lý danh sách xe và hạn phù hiệu | Quản lý đơn vị |
| FR-OPS-05 | Chia ca từ lịch chạy, phân ca tuần | Quản lý đơn vị |
| FR-OPS-06 | Điều độ trong ngày, duyệt đơn nghỉ, xếp người thay | Quản lý đơn vị |
| FR-OPS-07 | Đặt đơn giá lương, mốc thưởng và duyệt khoản phụ cấp/điều chỉnh riêng (hai người) | Quản lý đơn vị |
| FR-OPS-08 | Xử lý yêu cầu hỗ trợ kỹ thuật | IT đơn vị |
| FR-OPS-09 | Lập hồ sơ, tạm ngừng, chấm dứt đơn vị vận tải | Trung tâm Khai thác |
| FR-OPS-10 | Đặt lịch chạy, ngưỡng phân ca | Trung tâm Khai thác |

### 7. Phê duyệt, khiếu nại, SOS, báo cáo (`FR-MGT`)
| Mã | Chức năng | Vai trò |
|---|---|---|
| FR-MGT-01 | Gửi khiếu nại trừ tiền sai | Khách hàng |
| FR-MGT-02 | Xem thông báo trong app | Khách hàng |
| FR-MGT-03 | Soạn thay đổi tuyến, giá, chính sách, tài khoản nhận tiền | Trung tâm Khai thác |
| FR-MGT-04 | Xử lý khiếu nại, hoàn tiền | Trung tâm Vé và khách hàng |
| FR-MGT-05 | Quản lý thẻ bị chặn, nợ, lượt nghi vấn | Trung tâm Vé và khách hàng |
| FR-MGT-06 | Duyệt thay đổi giá, chính sách, tuyến, đơn vị vận tải, hoàn tiền vượt ngưỡng | Admin |
| FR-MGT-07 | Xem nhật ký thay đổi | Admin |
| FR-MGT-08 | Xem, xuất báo cáo theo phạm vi (Quản lý đơn vị, Quản lý Trung tâm, Admin) | Quản lý đơn vị, Trung tâm, Admin |
| FR-MGT-09 | Nhân viên xe báo khẩn cấp từ POS; Quản lý đơn vị nhận và đóng báo động | Nhân viên xe, Quản lý đơn vị |
| FR-MGT-10 | Gửi phản ánh dịch vụ, xem trả lời | Khách hàng |
| FR-MGT-11 | Trả lời phản ánh dịch vụ của khách | Quản lý đơn vị |
| FR-MGT-12 | Chuyển việc từ khiếu nại sang Khai thác xác minh; Khai thác trả lời | Hai phạm vi Trung tâm |

## 2. Yêu cầu phi chức năng (Non-functional Requirements)

| Mã | Nhóm | Yêu cầu | Đo bằng |
|---|---|---|---|
| NFR-PERF-01 | Hiệu năng | Soát một khách dưới 1 giây | Đo từ lúc quét đến lúc hiện màu |
| NFR-PERF-02 | Hiệu năng | Server chậm quá 700 ms thì POS tự quyết định | Giả lập mạng chậm |
| NFR-PERF-03 | Hiệu năng | POS có mạng kêu trong 5 giây từ lúc khách bấm xuống | Hai máy, bấm giờ |
| NFR-AVL-01 | Sẵn sàng | Mất mạng giữa ca vẫn soát vé được | Tắt mạng, quét tiếp |
| NFR-AVL-02 | Sẵn sàng | POS giữ được 50.000 lượt chưa gửi | Nạp thử dữ liệu |
| NFR-REL-01 | Tin cậy | Gửi lại lượt không trừ tiền hai lần | Gửi cùng lượt nhiều lần |
| NFR-REL-02 | Tin cậy | Số dư luôn bằng tổng sổ cái, kể cả khi trừ cùng lúc | Kiểm thử đồng thời |
| NFR-REL-03 | Tin cậy | Tắt app đột ngột không mất lượt đã ghi | Tắt app khi đang quét |
| NFR-SEC-01 | Bảo mật | Mã QR quá 90 giây bị từ chối | Dùng ảnh chụp màn hình |
| NFR-SEC-02 | Bảo mật | Mỗi API kiểm vai trò; đơn vị không thấy dữ liệu của nhau | Thử mọi vai trò với mọi API |
| NFR-SEC-03 | Bảo mật | Khóa tài khoản, đăng xuất từ xa có hiệu lực ở yêu cầu kế tiếp | Khóa rồi gọi API |
| NFR-PRV-01 | Riêng tư | Không lưu số CCCD thô; ảnh CCCD chỉ lưu khi khách nộp eKYC hoặc hồ sơ ưu đãi, chỉ người duyệt xem được; số điện thoại khách mặc định bị che | Xem dữ liệu và phản hồi API |
| NFR-PRV-02 | Riêng tư | Điểm đi, điểm đến, từ khóa tìm không được lưu và không nằm trong nhật ký | Tìm rồi xem nhật ký nginx, backend |
| NFR-AUD-01 | Truy vết | Lượt đi, sổ cái, nhật ký không sửa, không xóa được | Thử sửa bằng tài khoản của backend |
| NFR-AUD-02 | Truy vết | Lượt đi và sổ cái giữ 10 năm | Quy định lưu trữ (Điều 41 Luật Kế toán), không kiểm trong đồ án |
| NFR-UX-01 | Dễ dùng | Kết quả quét khác nhau cả màu và âm thanh; chữ phóng 130% không vỡ | Thử trên điện thoại |
| NFR-UX-02 | Dễ dùng | Chữ và nền đạt tương phản WCAG AA | Đo bằng công cụ |
| NFR-MNT-01 | Bảo trì | Module chỉ gọi nhau theo một chiều | Kiểm thử tự động |
| NFR-CMP-01 | Tương thích | App chạy trên Android; Web Admin chạy trên trình duyệt | Chạy thử |
| NFR-DEP-01 | Triển khai | Một lệnh chạy đủ hệ thống | Chạy trên máy sạch |

## 3. Đặc tả cần có trong môn PTTKHT

Danh sách theo giáo trình Kendall & Kendall và phương pháp đã chọn ([01-overview](../01-overview/README.md)); **đối chiếu lại với đề cương của giảng viên**.

| # | Đặc tả | Trạng thái | Ở đâu |
|---|---|---|---|
| 1 | Mô tả bài toán, phạm vi, người dùng | Có | [01-overview](../01-overview/README.md) |
| 2 | Yêu cầu chức năng, phi chức năng | Có | File này |
| 3 | Ràng buộc, ngoại lệ, quy tắc nghiệp vụ | Có | [ngoai-le-rang-buoc](ngoai-le-rang-buoc.md) |
| 4 | Phân quyền | Có | [03-rbac](../03-rbac/README.md) |
| 5 | Sơ đồ Use Case (tổng quát và theo tác nhân) | Có | [usecase](../diagrams/usecase/README.md) |
| 6 | Đặc tả từng Use Case (tác nhân, điều kiện trước và sau, luồng chính, luồng phụ) | Có cho 15 use case chính; còn lại chỉ có tên và tác nhân | [dac-ta-use-case](../diagrams/usecase/dac-ta-use-case.md) |
| 7 | **Sơ đồ hoạt động** (Activity) | Một phần: có 9 sơ đồ luồng, chưa vẽ theo ký hiệu UML | [luong-nghiep-vu](../01-overview/luong-nghiep-vu.md) |
| 8 | **Sơ đồ tuần tự** (Sequence) | **Chưa** | `docs/diagrams/sequence/` |
| 9 | **Sơ đồ lớp** (Class) | **Chưa** | chưa có thư mục |
| 10 | **Sơ đồ trạng thái** (State): ca, thẻ, đơn nghỉ, đơn vị vận tải | **Chưa** | chưa có thư mục |
| 11 | **Sơ đồ phân rã chức năng** (BFD) | **Chưa** | chưa có thư mục |
| 12 | **Sơ đồ luồng dữ liệu** (DFD) | **Chưa vẽ**; mức vẽ đã chốt ở [tổng quan](../01-overview/README.md), bảng cân bằng luồng ở báo cáo, Bảng 4.2 | chưa có thư mục |
| 13 | Mô hình dữ liệu: ERD | Có | [ERD](../diagrams/erd/erd.md), [bản rút gọn](../05-database/mo-hinh-cot-loi.md) |
| 14 | Từ điển dữ liệu (kiểu, ràng buộc, ý nghĩa từng cột) | Có | [tu-dien-du-lieu](../05-database/tu-dien-du-lieu.md) |
| 15 | Kiến trúc, công nghệ | Có | [kien-truc-tech-stack](../00-architecture/kien-truc-tech-stack.md) |
| 16 | **Sơ đồ thành phần, triển khai** (Component, Deployment) | Một phần: có sơ đồ khối, chưa theo ký hiệu UML | [kien-truc-tech-stack](../00-architecture/kien-truc-tech-stack.md) |
| 17 | Thiết kế giao diện | Có | [07-ui-ux](../07-ui-ux/README.md) |
| 18 | Đặc tả API | Có cho mọi endpoint; FastAPI tự sinh OpenAPI | [06-api](../06-api/README.md) |
| 19 | **Ca kiểm thử** | Một phần: có tiêu chí nghiệm thu và test tự động, chưa có bảng ca kiểm thử để nộp | [04-functions](../04-functions/README.md) |
