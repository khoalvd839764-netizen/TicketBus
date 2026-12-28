# AWS và CI/CD

Trạng thái (2026-12-28): đã dựng CloudFormation, cấu hình CI/CD và **đã deploy lên EC2 `ticketbus.khoadang.site`**. Docker nền: [docker.md](docker.md).

```
Điện thoại, trình duyệt ──HTTPS──> EC2: Caddy > gateway > backend > PostgreSQL
                                                       > web
GitHub Actions ──OIDC──> IAM role ──> ECR (image), S3 (gói cấu hình), SSM ──> EC2 chạy deploy.sh
EC2 ──> S3 (sao lưu hằng đêm) ; Parameter Store (mật khẩu, khóa)
```

## Quyết định
| Việc | Chọn | Lý do |
|---|---|---|
| Môi trường | `APP_ENV=demo`, chỉ dữ liệu giả | Chưa có SMS, cổng thanh toán thật: ở `prod` không ai nhận được OTP. Trang OTP cho người có token vào mọi tài khoản hành khách |
| Máy | Một EC2 chạy Docker Compose, không ECS, ALB, RDS | Backend chỉ chạy được một tiến trình; dữ liệu mẫu nhỏ; rẻ |
| Cỡ máy | `t4g.small` ARM | Miễn phí 750 giờ/tháng tới 31/12/2027 ([EC2 FAQ](https://aws.amazon.com/ec2/faqs/)), tính chung cả tài khoản |
| Vào máy, deploy | SSM, không mở cổng 22 | Không phải giữ khóa SSH; GitHub chỉ gọi được document `ticketbus-deploy` |
| Deploy | Tự chạy khi CI của lần push lên `main` xanh; vẫn bấm tay được | Người dùng chọn 2026-12-26. Không có bước duyệt: merge vào `main` là lên server |

## Đã tạo
| Thứ | Giá trị |
|---|---|
| Tài khoản | `151154229361`, đăng nhập bằng GitHub, gói Free còn khoảng 94 USD |
| Vùng | Sydney `ap-southeast-2`, AWS khóa theo tài khoản; đổi vùng phải nâng gói trả phí và bật advanced features |
| EC2 | `i-0a4056c6eaeef0bc2` (`ticketbus-demo`), Ubuntu 24.04 ARM, 30 GB mã hóa, CPU credit Standard |
| Elastic IP | `54.252.65.217`, có từ trước; `oisms.khoadang.site` (dự án khác, đã ngừng) vẫn trỏ về đây |
| Security group | `sg-0803137b9948cc8ab`, chỉ mở 80, 443 |
| IAM role của máy | `ticketbus-ec2`, mới có `AmazonSSMManagedInstanceCore` |

Chi phí khoảng 8 USD/tháng (IP, ổ đĩa, lưu trữ), trừ vào credit; hết dùng thử thì khoảng 23 USD.

## Cài lần đầu
1. Tên miền `ticketbus.khoadang.site` (DNS ở Tenten) đã trỏ về `54.252.65.217`.
2. Console > CloudFormation (vùng Sydney): tạo stack `ticketbus` từ `infra/aws/ticketbus.yml`. Ghi lại `BucketName`, `DeployRoleArn`.
3. CloudShell: tải `scripts/aws/init-secrets.sh` lên rồi chạy `bash init-secrets.sh <tên miền>`.
4. CloudShell: chống xóa nhầm và không cho container lấy quyền của máy:
   ```bash
   aws ec2 modify-instance-attribute --instance-id i-0a4056c6eaeef0bc2 --disable-api-termination
   ```
   ```bash
   aws ec2 modify-instance-metadata-options --instance-id i-0a4056c6eaeef0bc2 --http-put-response-hop-limit 1
   ```
5. Vào máy (EC2 > Connect > SSM Session Manager), chép `scripts/aws/bootstrap.sh` lên, chạy `sudo bash bootstrap.sh ap-southeast-2 151154229361 <BucketName>`.
6. GitHub > Settings > Secrets and variables > Actions > Variables: `AWS_DEPLOY_ROLE` (= `DeployRoleArn`), `AWS_BUCKET`, `AWS_INSTANCE_ID`, `SITE_URL` (`https://<tên miền>`).
7. Actions > Deploy > Run workflow trên `main`, tích ô nạp dữ liệu mẫu.
8. APK: `bash scripts/apk.sh build https://<tên miền>`, `bash scripts/apk.sh upload` (đưa lên GitHub Release `apk`), rồi chạy Deploy.

## CI, CD
- `ci.yml`: mỗi pull request và mỗi lần đẩy lên `main`. Ruff mới chặn lỗi nặng, còn khoảng 350 lỗi kiểu viết có sẵn.
- Test backend chạy một mạch: đổi thứ tự hoặc chia nhóm file thì `seed_m1.py` hỏng.
- `deploy.yml`: chỉ chạy khi CI của đúng commit đã xanh. Nạp dữ liệu mẫu thì bấm tay (Run workflow). Trên máy: sao lưu > migration > bật bản mới > chờ khỏe; hỏng thì tự về image trước.
- Nạp dữ liệu mẫu trên AWS gồm cả dữ liệu vận hành 30 ngày; tên doanh nghiệp thật được đổi thành "Đơn vị vận tải A/B (giả định)" vì số liệu là bịa và trang công khai.
- **Migration không tự hạ**: thay đổi bảng phải chạy được với bản code trước.
- Sửa trust policy nếu job deploy dùng `environment:`; `sub` của repo này có kèm ID.

- **Thêm dịch vụ có image riêng** (như `osrm`, 2026-12-26): phải cập nhật stack CloudFormation `ticketbus` từ `infra/aws/ticketbus.yml` để có kho ECR và quyền **trước** khi đẩy lên `main`; không thì bước đẩy image của deploy hỏng, máy chủ giữ bản cũ.

## Vận hành
- Mật khẩu nhân viên mẫu, token trang OTP: Parameter Store, `/ticketbus/demo/SEED_STAFF_PASSWORD`, `/ticketbus/demo/DEV_OTP_TOKEN`.
- Đổi `*_PASSWORD` ở Parameter Store không đổi mật khẩu trong PostgreSQL đã có dữ liệu. Mất `HMAC_ENC_KEY`, `CCCD_HASH_KEY` thì bản sao lưu không dùng được trọn vẹn.
- Trên máy: `cd /opt/ticketbus/current`, thêm `TB_AWS=1` trước `bash scripts/tb.sh status` (`logs`, `psql`, `restore`...).
- Sao lưu 2:30 sáng vào `s3://<bucket>/backups/`, giữ 30 ngày. Tải về máy rồi `tb.sh restore` như bản local.
- Ngày demo: chạy Deploy có tích nạp dữ liệu mẫu để có ca của hôm đó.

## Rủi ro, việc còn lại
- **Gói Free tự đóng tài khoản khoảng đầu tháng 5/2027** (hoặc khi hết credit); nâng gói trả phí trước hạn.
- Kết nối tới Sydney khoảng 0,21 giây, POS chờ server 0,7 giây rồi chuyển offline: phải thử quét vé qua 4G.
- Chưa thử: `deploy.sh` từ đầu tới cuối, nhánh quay về bản cũ, khôi phục từ S3.
- APK ký bằng khóa debug mặc định, chỉ hợp cho demo.
- Chưa có cảnh báo khi máy hỏng.
