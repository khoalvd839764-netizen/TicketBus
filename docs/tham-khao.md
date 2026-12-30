# Tài liệu tham khảo

## Giáo trình
- Kenneth E. Kendall, Julie E. Kendall – *Systems Analysis and Design*, bản 10.

## Thực tế vé xe buýt TP.HCM
- VnEconomy – TP.HCM triển khai thanh toán không tiếp xúc trên xe buýt: https://vneconomy.vn/tp-ho-chi-minh-trien-khai-thanh-toan-khong-tiep-xuc-tren-xe-buyt.htm
- VnEconomy – TP.HCM triển khai vé điện tử và thanh toán liên thông: https://vneconomy.vn/tp-hcm-trien-khai-ve-dien-tu-va-thanh-toan-lien-thong-cho-giao-thong-cong-cong.htm
- Diễn đàn Doanh nghiệp – Thanh toán thẻ NAPAS không tiếp xúc: https://diendandoanhnghiep.vn/giao-thong-cong-cong-tp-ho-chi-minh-hien-dai-hoa-voi-thanh-toan-the-napas-khong-tiep-xuc-10160584.html
- Nông nghiệp & Môi trường – Bước tiến cho giao thông xanh: https://nongnghiepmoitruong.vn/buoc-tien-cho-giao-thong-xanh-tai-tphcm-d773261.html
- Tuổi Trẻ – Không in vé giấy trên 16 tuyến: https://tuoitre.vn/tp-hcm-khong-in-ve-giay-tren-16-tuyen-xe-buyt-20260311175836014.htm
- SGGP – Thí điểm không in vé giấy 16 tuyến: https://www.sggp.org.vn/tphcm-thi-diem-khong-in-ve-giay-16-tuyen-xe-buyt-post842407.html
- Tiền Phong – Miễn phí vé xe buýt năm 2027: https://tienphong.vn/tphcm-mien-phi-ve-xe-buyt-cho-nguoi-dan-trong-nam-2027-post1901548.tpo
- Báo Văn Hóa – Miễn vé thêm một năm, lên xe vẫn cần xác thực: https://baovanhoa.vn/tp-hcm-tinh-mien-ve-xe-buyt-them-mot-nam-len-xe-van-can-xac-thuc.html
- CafeF – Miễn phí vé xe buýt năm 2027: https://cafef.vn/tphcm-mien-phi-ve-xe-buyt-cho-nguoi-dan-trong-nam-2027-188261209161738227.chn
- VnExpress – TP.HCM miễn vé xe buýt từ hôm nay (đến hết 2026): https://vnexpress.net/tp-hcm-mien-ve-xe-buyt-tu-hom-nay-5091793.html
- CafeF – Ai được miễn giảm giá vé xe buýt và metro tại TP.HCM giai đoạn 2027–2030 (dự thảo): https://cafef.vn/ai-duoc-mien-giam-gia-ve-xe-buyt-va-metro-tai-tphcm-giai-doan-2027-2030-188261213204159433.chn
- Tuổi Trẻ, 24/12/2026 – 182 tuyến, 134 tuyến miễn vé đạt hơn 63 triệu lượt (1/7–22/12): https://tuoitre.vn/xe-buyt-mien-ve-o-tphcm-tang-44-khach-metro-tang-25-100261224162655556.htm

## Mô hình Account-Based Ticketing
- INIT whitepaper: https://www.initse.com/fileadmin/user_upload/Content/3_Solutions/2_Ticketing/INIT_whitepaper_ID_account_based_ticketing_en.pdf
- Cubic – Account-Based Ticketing: https://www.cubic.com/transportation/solutions/fare-collection-solutions/account-based-ticketing
- Vix Technology – What is ABT: https://vixtechnology.com/account-based-ticketing
- Telia – Ticket validation: https://business.teliacompany.com/internet-of-things/smart-public-transport/ticket-validation

## Dữ liệu bản đồ
- OpenStreetMap (ODbL), truy vấn qua Overpass API: https://www.openstreetmap.org

## Hệ thống tương tự (mã nguồn mở, để so sánh và tham khảo thiết kế)
- pretix / pretixSCAN – bán và soát vé sự kiện, có offline và đồng bộ; thừa nhận rủi ro dùng trùng giữa 2 máy offline, giải bằng proxy cục bộ: https://docs.pretix.eu/guides/pretixscan/ · thuật toán check-in: https://docs.pretix.eu/dev/_sources/development/algorithms/checkin.rst.txt
- Cal-ITP Benefits – xác minh đối tượng ưu đãi và gắn vào thẻ (AGPL-3.0): https://github.com/cal-itp/benefits
- Metrodroid – đọc thẻ giao thông MIFARE nhiều thành phố (bố cục dữ liệu chip): https://github.com/micolous/metrodroid
- TU Dresden – e-ticketing soát offline qua NFC: https://wwwpub.zih.tu-dresden.de/~s0278016/publications/Gudymenko-Sousa-Koepsell-Urb-IoT-camera-ready.pdf
- IST Lisbon – soát QR offline, QR đổi liên tục: https://fenix.tecnico.ulisboa.pt/downloadFile/563345090419984/87678-jose-oliveira-resumo.pdf

## Vận hành trên xe (chuyến, ca, tiền mặt)
- Transport for NSW – Driver Console: chọn ca/chuyến, kết thúc chuyến, đăng xuất: https://www.nsw.gov.au/departments-and-agencies/transport-for-nsw/bus-operators-nsw/transport-connected-bus-portal/driver-console
- NZ Bus Services Equipment Operations Manual – driver console thu tiền mặt, ghi sự kiện chuyến: https://fyi.org.nz/request/9130/response/30964/attach/html/4/Attachment%205%20to%20OIA%202018%20348%20Bus%20Services%20Equipment%20Operations%20ManualBESOM%20v1.5%20Dec%202018.pdf.html
- National Academies (TCRP) – AVL khó xác định đầu/cuối chuyến ở bến cuối: https://nap.nationalacademies.org/read/13917/chapter/11
- Tuổi Trẻ – "Xe buýt: khách ảo, trợ giá thật" (xé vé khống): https://tuoitre.vn/xe-buyt-khach-ao-tro-gia-that-560999.htm

## Pháp lý
- Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15; Luật Kế toán 88/2015/QH13, Điều 41 (lưu chứng từ ít nhất 10 năm).
- Văn bản hợp nhất 58/VBHN-BXD (Nghị định 158/2024 sửa bởi 218/2026, hiệu lực 10/8/2026): https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/7/58-vbhn-bxd.signed.pdf

## Đơn vị vận tải xe buýt (tra 2026-12-22)
- Nghị định 158/2024/NĐ-CP: Điều 5 (xe buýt, phù hiệu, công bố tuyến), Điều 19–21 (nội dung, cấp, thu hồi giấy phép), Điều 23 (phù hiệu, hạn 1–7 năm): https://hethongphapluat.com/nghi-dinh-158-2024-nd-cp-quy-dinh-ve-hoat-dong-van-tai-duong-bo/dieu-5
  - Đọc trên trang bên thứ ba. Nghị định đã được sửa bởi 218/2026/NĐ-CP, **chưa đối chiếu bản sửa**; kiểm lại văn bản chính thức trước khi trích trong báo cáo.
- Báo Đấu thầu, 12/2026 – Trung tâm Quản lý giao thông công cộng TP.HCM đấu thầu 4 gói xe buýt, thực hiện 60 tháng: https://baodauthau.vn/tphcm-hon-1422-ty-dong-dau-thau-cung-ung-dich-vu-van-tai-bang-xe-buyt-post215179.html
- SGGP, 6/2026 – đặt hàng 31 tuyến, Trung tâm giám sát và nghiệm thu: https://www.sggp.org.vn/tphcm-phe-duyet-hon-1665-ty-dong-dat-hang-dich-vu-xe-buyt-trong-6-thang-dau-nam-2026-post858036.html
