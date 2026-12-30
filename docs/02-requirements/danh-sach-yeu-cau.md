# Danh sách yêu cầu và đặc tả cần có

Bản tổng hợp cho báo cáo PTTKHT. Quy tắc chi tiết của từng chức năng: [04-functions](../04-functions/README.md); phạm vi: [pham-vi](../01-overview/pham-vi.md).

## 1. Yêu cầu chức năng (Functional Requirements)

### Khách vãng lai, Khách hàng
| Mã | Chức năng |
|---|---|
| FR01 | Xem tuyến, trạm, giá vé, độ đông (không cần đăng nhập) |
| FR02 | Đăng ký, đăng nhập bằng OTP, xác thực danh tính (giả lập) |
| FR03 | Nạp tiền, xem số dư, lịch sử ví, trả nợ |
| FR04 | Mua vé ngày, tuần, tháng |
| FR05 | Hiện mã QR động để lên xe, kể cả khi điện thoại mất mạng |
| FR06 | Xác nhận xuống xe, nhận tiền hoàn chênh |
| FR07 | Xem lịch sử chuyến và cách tính tiền |
| FR08 | Quản lý thẻ NFC của mình và người thân, báo mất |
| FR09 | Tạo, khóa mã QR cho con |
| FR10 | Nộp hồ sơ ưu đãi học sinh, sinh viên |
| FR11 | Gửi khiếu nại trừ tiền sai |
| FR12 | Xem thông báo trong app |
| FR50 | Tìm địa điểm, xem gợi ý tuyến kèm giá (không cần đăng nhập) |
| FR53 | Báo xe tới đón ở trạm, xem xe gần nhất còn mấy trạm |
| FR54 | Gửi phản ánh dịch vụ, xem trả lời |

### Nhân viên xe
| Mã | Chức năng |
|---|---|
| FR13 | Mở ca, kết ca, bắt đầu và kết thúc chuyến |
| FR14 | Soát vé bằng QR, thẻ NFC (chưa thử trên thiết bị thật, [đặc tả 8.4](../00-dac-ta-tong-quan.md)), CCCD khi có mạng |
| FR15 | Soát vé khi mất mạng và tự đồng bộ sau |
| FR16 | Bán vé lẻ tiền mặt |
| FR17 | Ghi lượt miễn vé, thêm trẻ em đi cùng |
| FR51 | Nghe tiếng báo và thấy số khách, trạm khi khách bấm xuống xe trên app; thấy số khách chờ ở trạm sắp tới |

### Thu ngân
| Mã | Chức năng |
|---|---|
| FR18 | Mở ca, kết ca quầy |
| FR19 | Tra cứu khách có lý do |
| FR20 | Làm, đổi, trả, khóa thẻ |
| FR21 | Nạp tiền mặt |
| FR22 | Nhận hồ sơ ưu đãi, gửi khiếu nại hộ |
| FR23 | Nhận bàn giao tiền ca xe |

### Nhân viên xe và Thu ngân (App Nhân viên)
| Mã | Chức năng |
|---|---|
| FR24 | Xem lịch làm, chuyến, lương tạm tính |
| FR25 | Gửi, rút đơn xin nghỉ |
| FR26 | Gửi, theo dõi yêu cầu hỗ trợ kỹ thuật |

### Quản lý đơn vị
| Mã | Chức năng |
|---|---|
| FR27 | Quản lý danh sách xe và hạn phù hiệu |
| FR28 | Chia ca từ lịch chạy, phân ca tuần |
| FR29 | Điều độ trong ngày, duyệt đơn nghỉ, xếp người thay |
| FR30 | Đối soát ca, xử lý tiền lệch |
| FR31 | Đặt đơn giá lương, mốc thưởng và duyệt khoản phụ cấp/điều chỉnh riêng (hai người) |
| FR32 | Khóa tài khoản, thu hồi máy, duyệt máy mới khi khẩn cấp |
| FR55 | Ghi nhận nộp tiền ca vào ngân hàng, hủy phiếu ghi sai |
| FR56 | Trả lời phản ánh dịch vụ của khách |

### IT đơn vị
| Mã | Chức năng |
|---|---|
| FR33 | Tạo, sửa, khóa, cho nghỉ việc nhân viên |
| FR34 | Duyệt máy mới, quản lý thiết bị, đăng xuất phiên từ xa |
| FR35 | Xử lý yêu cầu hỗ trợ kỹ thuật |

### Quản lý Trung tâm

Phạm vi Khai thác: tuyến, giá, chính sách, lịch chạy, đơn vị vận tải. Phạm vi Vé và khách hàng: hồ sơ ưu đãi, khiếu nại, thẻ, nợ, lượt nghi vấn ([03-rbac](../03-rbac/README.md)).
| Mã | Chức năng |
|---|---|
| FR36 | Lập hồ sơ, tạm ngừng, chấm dứt đơn vị vận tải |
| FR37 | Soạn thay đổi tuyến, giá, chính sách, tài khoản nhận tiền |
| FR38 | Đặt lịch chạy, ngưỡng phân ca |
| FR39 | Duyệt hồ sơ ưu đãi; duyệt, thu hồi xác thực CCCD |
| FR40 | Xử lý khiếu nại, hoàn tiền |
| FR41 | Quản lý thẻ bị chặn, nợ, lượt nghi vấn |
| FR57 | Chuyển việc từ khiếu nại sang Khai thác xác minh; Khai thác trả lời |

### Admin
| Mã | Chức năng |
|---|---|
| FR42 | Duyệt thay đổi giá, chính sách, tuyến, đơn vị vận tải, hoàn tiền vượt ngưỡng |
| FR43 | Quản lý tài khoản Quản lý, IT, Admin |
| FR44 | Xem nhật ký thay đổi |

### Dùng chung và hệ thống tự làm
| Mã | Chức năng |
|---|---|
| FR45 | Đăng nhập, quên mật khẩu, đổi mật khẩu cho nhân viên và quản lý; Web Admin nhớ trình duyệt 30 ngày |
| FR46 | Xem, xuất báo cáo theo phạm vi (Quản lý đơn vị, Quản lý Trung tâm, Admin) |
| FR47 | Tính giá, trừ ví, ghi nợ, chặn và gỡ chặn |
| FR48 | Phát hiện lượt nghi vấn |
| FR49 | Đầu đọc cửa ra ghi nhận khách xuống xe |
| FR52 | Nhân viên xe báo khẩn cấp từ POS; Quản lý đơn vị nhận và đóng báo động |
| FR58 | Bắt buộc cập nhật khi bản app thấp hơn bản tối thiểu |

## 2. Yêu cầu phi chức năng (Non-functional Requirements)

| Mã | Nhóm | Yêu cầu | Đo bằng |
|---|---|---|---|
| NFR01 | Hiệu năng | Soát một khách dưới 1 giây | Đo từ lúc quét đến lúc hiện màu |
| NFR02 | Hiệu năng | Server chậm quá 700 ms thì POS tự quyết định | Giả lập mạng chậm |
| NFR03 | Sẵn sàng | Mất mạng giữa ca vẫn soát vé được | Tắt mạng, quét tiếp |
| NFR04 | Sẵn sàng | POS giữ được 50.000 lượt chưa gửi | Nạp thử dữ liệu |
| NFR05 | Tin cậy | Gửi lại lượt không trừ tiền hai lần | Gửi cùng lượt nhiều lần |
| NFR06 | Tin cậy | Số dư luôn bằng tổng sổ cái, kể cả khi trừ cùng lúc | Kiểm thử đồng thời |
| NFR07 | Tin cậy | Tắt app đột ngột không mất lượt đã ghi | Tắt app khi đang quét |
| NFR08 | Bảo mật | Mã QR quá 90 giây bị từ chối | Dùng ảnh chụp màn hình |
| NFR09 | Bảo mật | Mỗi API kiểm vai trò; đơn vị không thấy dữ liệu của nhau | Thử mọi vai trò với mọi API |
| NFR10 | Bảo mật | Khóa tài khoản, đăng xuất từ xa có hiệu lực ở yêu cầu kế tiếp | Khóa rồi gọi API |
| NFR11 | Riêng tư | Không lưu số CCCD thô; ảnh CCCD chỉ lưu khi khách nộp eKYC hoặc hồ sơ ưu đãi, chỉ người duyệt xem được; số điện thoại khách mặc định bị che | Xem dữ liệu và phản hồi API |
| NFR12 | Truy vết | Lượt đi, sổ cái, nhật ký không sửa, không xóa được | Thử sửa bằng tài khoản của backend |
| NFR13 | Truy vết | Lượt đi và sổ cái giữ 10 năm | Quy định lưu trữ (Điều 41 Luật Kế toán), không kiểm trong đồ án |
| NFR14 | Dễ dùng | Kết quả quét khác nhau cả màu và âm thanh; chữ phóng 130% không vỡ | Thử trên điện thoại |
| NFR15 | Dễ dùng | Chữ và nền đạt tương phản WCAG AA | Đo bằng công cụ |
| NFR16 | Bảo trì | Module chỉ gọi nhau theo một chiều | Kiểm thử tự động |
| NFR17 | Tương thích | App chạy trên Android; Web Admin chạy trên trình duyệt | Chạy thử |
| NFR18 | Triển khai | Một lệnh chạy đủ hệ thống | Chạy trên máy sạch |
| NFR19 | Hiệu năng | POS có mạng kêu trong 5 giây từ lúc khách bấm xuống | Hai máy, bấm giờ |
| NFR20 | Riêng tư | Điểm đi, điểm đến, từ khóa tìm không được lưu và không nằm trong nhật ký | Tìm rồi xem nhật ký nginx, backend |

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
| 12 | **Sơ đồ luồng dữ liệu** (DFD) mức ngữ cảnh, mức 0, mức 1 | **Chưa vẽ**; đã chốt Logical (ngữ cảnh, mức 0, mức 1) và Physical, có bảng cân bằng luồng | chưa có thư mục |
| 13 | Mô hình dữ liệu: ERD | Có | [ERD](../diagrams/erd/erd.md), [bản rút gọn](../05-database/mo-hinh-cot-loi.md) |
| 14 | Từ điển dữ liệu (kiểu, ràng buộc, ý nghĩa từng cột) | Có | [tu-dien-du-lieu](../05-database/tu-dien-du-lieu.md) |
| 15 | Kiến trúc, công nghệ | Có | [kien-truc-tech-stack](../00-architecture/kien-truc-tech-stack.md) |
| 16 | **Sơ đồ thành phần, triển khai** (Component, Deployment) | Một phần: có sơ đồ khối, chưa theo ký hiệu UML | [kien-truc-tech-stack](../00-architecture/kien-truc-tech-stack.md) |
| 17 | Thiết kế giao diện | Có | [07-ui-ux](../07-ui-ux/README.md) |
| 18 | Đặc tả API | Có cho mọi endpoint; FastAPI tự sinh OpenAPI | [06-api](../06-api/README.md) |
| 19 | **Ca kiểm thử** | Một phần: có tiêu chí nghiệm thu và test tự động, chưa có bảng ca kiểm thử để nộp | [04-functions](../04-functions/README.md) |
