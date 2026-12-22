"""Dựng docs/TicketBus-De-xuat-2026-12-22.pdf từ HTML bằng Chrome/Chromium headless.

Chạy: python3 docs/src/build_de_xuat_2026_12_22.py
Đặt biến môi trường CHROME nếu Chrome không nằm ở chỗ thường gặp.
Ảnh màn hình và font nằm trong docs/src/de-xuat-2026-12-22/.
"""
import glob
import html
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ASSETS = HERE / "de-xuat-2026-12-22"
LOGO = HERE.parent / "07-ui-ux" / "logo"
OUT = HERE.parent / "TicketBus-De-xuat-2026-12-22.pdf"

# ---------------------------------------------------------------- nội dung
# Trang màn hình: (tiêu đề, dòng phụ, kiểu, [(mã nhóm, tên, mô tả, [(mã màn, tên, chú thích)])])
POS = "App Soát vé – POS"
POS_SUB = "Máy cầm tay của nhân viên xe. 26 khung, nhóm A đến F."
PAS = "App Hành khách"
PAS_SUB = "Điện thoại của khách. 29 khung, nhóm G đến N."
CTR = "App Quầy"
CTR_SUB = "Máy tính bảng của thu ngân, cần mạng. 14 khung, nhóm U đến X."
WEB = "Web Admin"

SCREENS = [
    ("pos", POS, POS_SUB, "phone", [
        ("A", "Vào ca", "Đăng nhập, xác nhận ca được phân, bắt đầu chuyến.", [
            ("A2", "Xác nhận ca", "Tuyến và xe có sẵn. Tải đủ dữ liệu để chạy khi mất mạng."),
            ("A3", "Bắt đầu chuyến", "Chiều chạy chọn sẵn theo lịch."),
        ]),
        ("B", "Đang chạy", "Một màn quét dùng gần như cả chuyến, nhận QR, thẻ NFC và CCCD.", [
            ("B1", "Quét khi có mạng", "Trạm kế ở trên, vùng quét ở giữa, hai nút hay dùng ở dưới."),
            ("B2", "Quét khi mất mạng", "Thao tác y hệt, thêm số lượt chờ gửi."),
            ("B3", "Sơ đồ lộ trình", "Chỉnh trạm bằng tay khi GPS sai."),
        ]),
    ]),
    ("pos", POS, POS_SUB, "phone", [
        ("C", "Kết quả quét", "Phủ cả màn hình, mỗi màu một âm thanh, nhìn lướt là biết. Khách kế quét được ngay.", [
            ("C1", "Hợp lệ", "Báo số tiền đã thu và cách nhận lại tiền thừa."),
            ("C2", "Vé trẻ em", "Nhắc nhân viên nhìn đúng là trẻ em."),
            ("C3", "Từ chối", "Nói rõ lý do, có lối sang bán vé lẻ."),
            ("C4", "Đã quẹt", "Quẹt lại trong cùng chuyến, không trừ tiền."),
            ("C5", "Ghi nhận khi mất mạng", "Khách vẫn lên xe, tiền tính sau."),
        ]),
    ]),
    ("pos", POS, POS_SUB, "phone", [
        ("D", "Bán vé lẻ", "Cho khách không có app, thẻ, hoặc hết tiền trong ví. Chỉ nhận tiền mặt.", [
            ("D2", "Thu tiền", "Chọn số vé, máy tính tiền thối."),
            ("D4", "Biên lai giấy", "Không in QR nên photo lại cũng vô ích."),
        ]),
        ("E", "Trường hợp đặc biệt", "Người cao tuổi, trẻ em, miễn vé.", [
            ("E1", "Quét CCCD", "Đủ tuổi là qua, không cần bấm gì."),
        ]),
        ("F", "Hết ca", "Gửi hết lượt còn chờ, in phiếu, rồi nộp tiền cho Thu ngân.", [
            ("F3", "Kết ca", "Tổng số lượt và tiền mặt phải nộp."),
            ("F4", "Nộp tiền", "Phiếu không ghi số tiền, để Thu ngân tự đếm."),
        ]),
    ]),
    ("exit", "Đầu đọc cửa ra", "Máy gắn ở cửa sau, khách tự quẹt. Chỉ cần trên tuyến tính giá theo số trạm. 10 khung, nhóm P và Q.", "phone", [
        ("P", "Lúc chờ", "Bật xe là chạy, không cần đăng nhập hằng ngày.", [
            ("P2", "Chờ khách quẹt", "Hiện trạm đang dừng, nhận QR và thẻ."),
            ("P3", "Chờ khi mất mạng", "Vẫn quẹt được, lượt gửi sau."),
        ]),
        ("Q", "Kết quả quẹt xuống", "Đi ngắn thì được hoàn tiền. Máy không bao giờ chặn khách xuống xe.", [
            ("Q1", "Có hoàn tiền", "Số tiền hoàn là chữ to nhất."),
            ("Q2", "Khi mất mạng", "Tiền hoàn tính khi có mạng lại."),
            ("Q4", "Không thấy lượt lên", "Khách trả tiền mặt hoặc được miễn vé, vẫn xuống bình thường."),
        ]),
    ]),
    ("pas", PAS, PAS_SUB, "phone", [
        ("G", "Bắt đầu dùng", "Làm một lần khi cài app hoặc đổi điện thoại.", [
            ("G1", "Nhập số điện thoại", "Đăng ký và đăng nhập chung một màn."),
            ("G3", "Xác thực danh tính", "Cần có trước khi được cấp mã QR."),
        ]),
        ("H", "Đi xe", "Luồng hằng ngày: mở app, đưa mã, lên xe, xác nhận xuống.", [
            ("H1", "Trang chủ", "Số dư, vé tháng và nút mã QR luôn ở giữa."),
            ("H2", "Mã QR lên xe", "Đổi mã mỗi 30 giây, không cần mạng."),
            ("H3", "Đang trên xe", "Bấm “Tôi đã xuống xe” để được hoàn tiền."),
        ]),
    ]),
    ("pas", PAS, PAS_SUB, "phone", [
        ("J", "Khi có vấn đề", "Nói rõ chuyện gì xảy ra và bấm gì để đi tiếp.", [
            ("J1", "Số dư thấp", "Báo trước tuyến nào chưa đủ tiền."),
            ("J2", "Đang nợ", "Ghi rõ nợ từ chuyến nào, nạp là trả xong."),
            ("J4", "Điện thoại mất mạng", "Mã vẫn dùng được bình thường."),
        ]),
        ("K", "Tiền và vé", "Một ví cho mọi chuyến, nạp trên app hoặc ở quầy.", [
            ("K1", "Nạp tiền", "Gợi ý mức đủ đi tuyến hay đi."),
            ("K3", "Mua vé kỳ", "Vé ngày, tuần, tháng; tính từ lần quẹt đầu."),
        ]),
    ]),
    ("pas", PAS, PAS_SUB, "phone", [
        ("L", "Lịch sử chuyến", "Mỗi chuyến một dòng, trạng thái viết bằng chữ.", [
            ("L1", "Danh sách chuyến", "Lượt lên và lượt xuống ghép làm một."),
            ("L2", "Chi tiết một chuyến", "Từng bước tính tiền, kèm nút báo sai."),
        ]),
        ("M", "Tuyến", "Tìm tuyến, xem độ đông và biết giá trước khi đi.", [
            ("M1", "Bản đồ", "Tuyến gần bạn. Dữ liệu © OpenStreetMap contributors."),
            ("M2", "Chi tiết tuyến", "Các mức giá theo số trạm và số dư cần có."),
            ("M3", "Xem trước giá", "Chọn trạm lên, trạm xuống để ước tính."),
        ]),
    ]),
    ("pas", PAS, PAS_SUB, "phone", [
        ("N", "Tài khoản, thẻ và trẻ em", "Những việc ít làm, để chung một chỗ. Một tài khoản lo được cho cả nhà.", [
            ("N1", "Tài khoản", "Mỗi dòng ghi luôn trạng thái."),
            ("N2", "Thẻ NFC", "Quản lý thẻ của mình và của người thân."),
            ("N3", "Mã QR cho con", "In ra cho trẻ không có điện thoại."),
            ("N4", "Thêm con", "Dành cho trẻ từ 6 đến dưới 16 tuổi đi một mình."),
            ("N5", "Ưu đãi HSSV", "Chụp giấy tờ, gửi duyệt ngay trên app."),
        ]),
    ]),
    ("staff", "App Nhân viên", "Điện thoại cá nhân của nhân viên xe và thu ngân. 17 khung, nhóm R, S, T và TA.", "phone", [
        ("R", "Lịch làm việc", "Mở app là thấy ca hôm nay.", [
            ("R2", "Ca hôm nay", "Tuyến, xe, đi cùng ai, ai giữ máy POS."),
            ("R3", "Lịch cả tuần", "Ca vừa đổi được đánh dấu."),
        ]),
        ("S", "Lương tạm tính", "Theo chuyến hoặc theo giờ.", [
            ("S1", "Lương tháng", "Cộng từng ca, ghi rõ là tạm tính."),
        ]),
        ("T", "Xin nghỉ", "Gửi thẳng cho Quản lý đơn vị.", [
            ("T2", "Tạo đơn", "Thấy ngay ca nào bị ảnh hưởng."),
        ]),
        ("TA", "Báo lỗi", "Lỗi máy, mạng, tài khoản gửi IT.", [
            ("TA2", "Báo lỗi", "Đang trong ca thì được xử lý trước."),
        ]),
    ]),
    ("counter", CTR, CTR_SUB, "wide", [
        ("U", "Ca và tiền mặt", "Mở ca, nhận tiền của nhân viên xe và kết ca quầy. Mọi khoản tiền mặt đều gắn với một ca.", [
            ("U2", "Nhận tiền ca xe", "Thu ngân nhập số đếm được trước khi thấy số phải nộp."),
            ("U3", "Kết quả bàn giao", "Lệch thì chuyển Quản lý đơn vị xử lý."),
        ]),
        ("V", "Phục vụ khách", "Chạm thẻ hoặc nhập số điện thoại là ra khách, rồi làm mọi việc từ đó.", [
            ("V2", "Thông tin khách", "Số dư, ưu đãi, chuyến gần nhất, gửi khiếu nại hộ."),
            ("V3", "Nạp tiền mặt", "Vào ví ngay, không cần chạm lại thẻ."),
        ]),
    ]),
    ("counter", CTR, CTR_SUB, "wide", [
        ("W", "Thẻ NFC", "Làm thẻ, khóa thẻ mất, đổi thẻ lỗi, trả thẻ. Chỉ phát thẻ khi khách yêu cầu.", [
            ("W1", "Làm thẻ mới", "Ba bước, người thân có thể quản lý hộ."),
            ("W2", "Báo mất thẻ", "Khóa ngay, số dư và ưu đãi giữ nguyên."),
        ]),
        ("X", "Hồ sơ và mất mạng", "Quầy chỉ tiếp nhận hồ sơ ưu đãi, người khác duyệt. Mất mạng thì quầy tạm dừng việc liên quan tới tiền.", [
            ("X1", "Hồ sơ HSSV", "Chụp giấy tờ, gửi Trung tâm duyệt."),
            ("X3", "Quầy mất mạng", "Chỉ khách cách khác để đi ngay."),
        ]),
    ]),
    ("web", WEB, "Trang web cho Admin, Quản lý và IT đơn vị. 41 khung, nhóm AA đến AF. Mỗi vai trò một kiểu thanh menu.", "web", [
        ("AA", "Admin", "Xem số liệu toàn hệ thống, duyệt thay đổi và cấp tài khoản quản lý. Không vận hành hằng ngày.", [
            ("AA1", "Tổng quan", "Việc chờ duyệt nằm trên cùng, số liệu ở dưới."),
            ("AA3", "So sánh rồi duyệt", "Giá cũ và giá mới đặt cạnh nhau."),
        ]),
        ("AB", "Quản lý Trung tâm: mạng lưới", "So sánh các đơn vị, soạn tuyến, giá, lịch chạy. Giá và tuyến phải chờ Admin duyệt.", [
            ("AB5", "Tổng quan", "Việc đang chờ và đơn vị nào cần chú ý."),
            ("AB6", "Xem một đơn vị", "Nhãn “Chỉ xem” ghi rõ ai là người sửa được."),
        ]),
    ]),
    ("web", WEB, "Trang web cho Admin, Quản lý và IT đơn vị. 41 khung, nhóm AA đến AF. Mỗi vai trò một kiểu thanh menu.", "web", [
        ("AC", "Quản lý Trung tâm: khách hàng", "Duyệt hồ sơ ưu đãi, xử lý khiếu nại, nợ và lượt nghi vấn của toàn hệ thống.", [
            ("AC2", "Duyệt hồ sơ HSSV", "Duyệt xong là áp ưu đãi ngay."),
            ("AC3", "Xử lý khiếu nại", "So lượt đã tính với số tiền đúng ra phải trả."),
        ]),
        ("AD", "Quản lý đơn vị: người và ca", "Phân ca, điều độ và duyệt nghỉ. Chỉ thấy tuyến, xe, nhân viên của đơn vị mình.", [
            ("AD7", "Tổng quan", "Việc phải làm ngay trong ngày."),
            ("AD1", "Điều độ hôm nay", "Ca thiếu người hiện rõ, có gợi ý người thay."),
        ]),
    ]),
    ("web", WEB, "Trang web cho Admin, Quản lý và IT đơn vị. 41 khung, nhóm AA đến AF. Mỗi vai trò một kiểu thanh menu.", "web", [
        ("AE", "Quản lý đơn vị: tiền và báo cáo", "Đối soát tiền từng ca, xem thiết bị và báo cáo của đơn vị.", [
            ("AE2", "Đối soát ca", "Người xử lý lệch khác người đã nhận tiền."),
            ("AE3", "Báo cáo", "Doanh thu, lượt khách, tỷ lệ chạy đúng lịch."),
        ]),
        ("AF", "IT đơn vị", "Cấp tài khoản nhân viên, quản lý máy và xử lý yêu cầu hỗ trợ. Không thấy số tiền, không thấy mật khẩu.", [
            ("AF1", "Yêu cầu hỗ trợ", "Người đang trong ca được xếp lên đầu."),
            ("AF4", "Thêm nhân viên", "Chọn vai trò là thấy ngay quyền sẽ có."),
        ]),
    ]),
]

# (thuộc về, mô tả, [(vai trò, vai trò nhỏ hoặc phạm vi, làm gì, app, nhóm màn)])
ROLES = [
    ("Trung tâm", "Chủ hệ thống, thấy toàn mạng lưới", [
        ("Admin", "Cấp cao nhất", "Xem báo cáo, duyệt thay đổi, cấp tài khoản cấp quản lý.", "Web Admin", "AA"),
        ("Quản lý Trung tâm", "Quản lý, phạm vi toàn hệ thống", "Soạn tuyến, giá, chính sách; đặt lịch chạy; duyệt hồ sơ, xử lý khiếu nại.", "Web Admin", "AB AC"),
    ]),
    ("Đơn vị vận tải", "Công ty chạy tuyến, chỉ thấy dữ liệu của mình", [
        ("Quản lý đơn vị", "Quản lý, phạm vi một đơn vị", "Phân ca, điều độ, duyệt nghỉ, xử lý lệch tiền.", "Web Admin", "AD AE"),
        ("IT đơn vị", "Kỹ thuật của đơn vị", "Tài khoản nhân viên, thiết bị và yêu cầu hỗ trợ kỹ thuật.", "Web Admin", "AF"),
        ("Nhân viên xe", "Gồm tài xế và tiếp viên", "Mở ca, soát vé, bán vé lẻ, nộp tiền cuối ca; xem lịch, lương, xin nghỉ.", "App Soát vé, App Nhân viên", "A B C D E F, R S T TA"),
        ("Thu ngân", "Quầy ở bến và trạm", "Nạp tiền, làm thẻ, nhận hồ sơ ưu đãi, nhận tiền của nhân viên xe.", "App Quầy, App Nhân viên", "U V W X, R S T TA"),
    ]),
    ("Bên ngoài", "Người đi xe", [
        ("Khách hàng", "Dùng cho mình và người thân", "Nạp tiền, mua vé, đưa mã QR khi lên xe; quản lý thẻ và vé cho người thân.", "App Hành khách", "G H J K L M N"),
    ]),
]

# (vai trò, phạm vi, kiểu thanh menu, mục dùng được, mục chỉ xem)
MENUS = [
    ("Admin", "Trung tâm, toàn hệ thống", "adm", ["Tổng quan", "Chờ duyệt", "Báo cáo", "Tài khoản quản lý", "Nhật ký thay đổi"], []),
    ("Quản lý Trung tâm", "Trung tâm, toàn hệ thống", "ctr", ["Tổng quan", "Tuyến", "Giá và chính sách", "Lịch chạy", "Thẻ, chặn, nợ", "Hồ sơ ưu đãi", "Khiếu nại", "Lượt nghi vấn", "Báo cáo"], ["Đơn vị vận tải"]),
    ("Quản lý đơn vị", "Đơn vị vận tải, chỉ đơn vị mình", "unit", ["Tổng quan", "Điều độ hôm nay", "Phân ca tuần", "Đơn xin nghỉ", "Nhân viên", "Thiết bị", "Đối soát ca", "Báo cáo", "Yêu cầu hỗ trợ"], []),
    ("IT đơn vị", "Đơn vị vận tải, chỉ đơn vị mình", "unit", ["Yêu cầu hỗ trợ", "Nhân viên", "Thiết bị"], []),
]

# Quyền mở màn hình, theo docs/03-rbac/README.md. Cột: Admin, Quản lý Trung tâm,
# Quản lý đơn vị, IT đơn vị, Nhân viên xe, Thu ngân, Khách hàng.
# "-" khóa, "+" mở, chữ bắt đầu bằng "Xem" là chỉ xem.
ACCESS = [
    ("App và máy", [
        ("App Hành khách", "G đến N", "- - - - - - +"),
        ("App Soát vé – POS", "A đến F", "- - - - + - -"),
        ("Đầu đọc cửa ra", "P, Q", "- - - Gắn_máy - - Tự_quẹt"),
        ("App Quầy", "U đến X", "- - - - - + -"),
        ("App Nhân viên", "R, S, T, TA", "- - - - + + -"),
    ]),
    ("Web Admin", [
        ("Tổng quan", "AA1, AB5, AD7", "+ + + - - - -"),
        ("Báo cáo", "AA7, AC5, AE3", "+ + + - - - -"),
        ("Chờ duyệt", "AA2, AA3", "+ - - - - - -"),
        ("Tài khoản quản lý, nhật ký", "AA4 đến AA6, AA8", "+ - - - - - -"),
        ("Tuyến, giá, chính sách", "AB1 đến AB3", "- + - - - - -"),
        ("Lịch chạy", "AB4", "- + - - - - -"),
        ("Thẻ, hồ sơ ưu đãi, khiếu nại", "AC1 đến AC3", "- + - - - - -"),
        ("Lượt nghi vấn", "AC4", "- + - - - - -"),
        ("Điều độ, phân ca, đơn nghỉ", "AD1 đến AD3, AB6", "- Xem + - - - -"),
        ("Đối soát ca", "AE2, AB7", "- Xem + - - - -"),
        ("Nhân viên", "AD4 đến AD6, AF3 đến AF5, AB8", "- Xem Xem,_khóa_gấp + - - -"),
        ("Thiết bị", "AE1, AF6, AB9", "- Xem Xem,_thu_hồi + - - -"),
        ("Yêu cầu hỗ trợ", "AF1, AF2, AE5", "- - Xem,_gửi + - - -"),
    ]),
]

e = html.escape


def plate(code):
    return f'<span class="plate">{e(code)}</span>'


def plates(text):
    return "".join('<span class="brk"></span>' if t == "|" else plate(t)
                   for t in text.replace(",", " |").split())


def shot(code, cls=""):
    return f'<img class="shot {cls}" src="{(ASSETS / "man-hinh" / (code + ".jpg")).as_uri()}" alt="{code}">'


def page(title, sub, body, no, anchor="", cls=""):
    a = f' id="{anchor}"' if anchor else ""
    return (f'<section class="page {cls}"{a}><header><h1>{e(title)}</h1><p>{e(sub)}</p></header>'
            f'<div class="sheet">{body}</div><footer><a href="#muc-luc">TicketBus, đề xuất tháng 12/2026</a><b>{no}</b></footer></section>')


def screens_body(kind, groups):
    out = []
    if kind == "phone":
        for code, name, desc, items in groups:
            out.append(f'<div class="ghead" id="nhom-{code}" style="grid-column:span {len(items)}">'
                       f'<h2>{plate(code)}{e(name)}</h2><p>{e(desc)}</p></div>')
        for *_, items in groups:
            for c, n, d in items:
                out.append(f'<figure>{shot(c)}<figcaption><b><i>{c}</i> {e(n)}</b>{e(d)}</figcaption></figure>')
        return f'<div class="phones">{"".join(out)}</div>'
    for code, name, desc, items in groups:
        figs = "".join(f'<figure>{shot(c)}<figcaption><b><i>{c}</i> {e(n)}</b>{e(d)}</figcaption></figure>'
                       for c, n, d in items)
        out.append(f'<div class="row" id="nhom-{code}"><div class="ghead"><h2>{plate(code)}<span>{e(name).replace(": ", ":<br>")}</span></h2>'
                   f'<p>{e(desc)}</p></div>{figs}</div>')
    return f'<div class="rows {kind}">{"".join(out)}</div>'


def overview():
    pairs = [
        ("Sóng yếu là soát vé bị nghẽn", "Máy tự chuyển sang ghi nhận tại chỗ, dưới 1 giây mỗi khách"),
        ("Ảnh chụp mã QR dễ bị chia sẻ", "Mã QR đổi mỗi 30 giây, tạo ngay trên điện thoại"),
        ("Quá nhiều cách trả tiền, tiếp viên quá tải", "Một màn quét cho QR, thẻ NFC và CCCD"),
        ("Người già, trẻ em bị bỏ lại", "Quét CCCD, mã QR in cho con, thẻ NFC cho ai cần"),
    ]
    apps = [("App Hành khách", "Ví, vé, mã QR", 6), ("App Soát vé – POS", "Kèm đầu đọc cửa ra", 5),
            ("App Quầy", "Nạp tiền, thẻ", 4), ("App Nhân viên", "Ca, lương, xin nghỉ", 4), ("Web Admin", "Quản lý, báo cáo", 7)]
    p = "".join(f"<tr><td>{e(a)}</td><td>{e(b)}</td></tr>" for a, b in pairs)
    ap = "".join(f"<li><b>{e(a)}</b><span>{e(b)}</span><em>{n} màn hình</em></li>" for a, b, n in apps)
    return f"""<div class="ov"><div class="ovl">
<p class="lead">TicketBus bán và soát vé xe buýt TP.HCM. Trung tâm Quản lý Giao thông công cộng làm chủ hệ thống, nhiều đơn vị vận tải cùng dùng.</p>
<table class="pairs"><thead><tr><th>Vấn đề</th><th>Cách giải quyết</th></tr></thead><tbody>{p}</tbody></table>
<h2 class="h">Năm phần, 26 màn hình</h2><ul class="apps">{ap}</ul>
<p class="note">Bản demo dự kiến làm phần soát vé, đồng bộ và đối soát ca; các phần còn lại dừng ở thiết kế. Tên, giá và số liệu trên màn hình là dữ liệu minh họa.</p>
</div><div class="glass"><h2>Mất mạng vẫn soát vé</h2><div class="gp">{shot("B2")}{shot("C5")}</div>
<ol><li><b>Quét</b>Máy kiểm chữ ký mã QR, danh sách chặn và lượt quẹt trùng.</li><li><b>Ghi lại</b>Khách lên xe ngay, lượt nằm trong hàng chờ.</li><li><b>Đồng bộ</b>Có mạng thì tự gửi, không trùng. Ví thiếu tiền thì ghi nợ.</li></ol></div></div>"""


def roles():
    rows = []
    for org, desc, items in ROLES:
        for k, (name, sub, what, app, grp) in enumerate(items):
            first = f'<th class="org" rowspan="{len(items)}"><div>{e(org)}<span>{e(desc)}</span></div></th>' if k == 0 else ""
            rows.append(f'<tr class="{"first" if k == 0 else ""}">{first}<th>{e(name)}<span>{e(sub)}</span></th><td>{e(what)}</td>'
                        f'<td>{e(app).replace(", ", "<br>")}</td><td class="pl">{plates(grp)}</td></tr>')
    return f"""<table class="roles"><thead><tr><th>Thuộc về</th><th>Vai trò</th><th>Làm gì</th><th>Dùng</th><th>Nhóm màn</th></tr></thead>
<tbody>{"".join(rows)}</tbody></table>
<div class="ext"><h2 class="h">Hai hệ thống ngoài</h2><p><b>Cổng thanh toán</b> (MoMo, VNPay) nhận tiền nạp ví từ app.</p>
<p><b>Dịch vụ định danh</b> (VNeID, eKYC) xác thực khách khi đăng ký.</p><p>Cả hai được giả lập trong bản demo.</p></div>
<p class="note">Quản lý Trung tâm và Quản lý đơn vị là một vai trò với hai phạm vi, nên tổng cộng là 6 vai trò. Chỉ Nhân viên xe và Thu ngân được kiêm nhau, mỗi ca một vai trò. Nhóm P, Q là đầu đọc cửa ra, khách tự quẹt.</p>"""


LOCK = ('<svg viewBox="0 0 12 12"><path d="M3.6 5.2V3.7a2.4 2.4 0 0 1 4.8 0v1.5" fill="none" stroke="currentColor" stroke-width="1.1"/>'
        '<rect x="2.3" y="5.2" width="7.4" height="5.3" rx="1.2" fill="currentColor"/></svg>')


def matrix():
    def cell(v):
        v = v.replace("_", " ")
        if v == "-":
            return f'<td class="lk">{LOCK}Khóa</td>'
        if v.startswith("Xem"):
            return f'<td><span class="vw">{e(v)}</span></td>'
        return f'<td><span class="op">{"Mở" if v == "+" else e(v)}</span></td>'
    body = "".join(
        f'<tr class="sec"><th colspan="8">{e(sec)}</th></tr>' + "".join(
            f'<tr><th>{e(n)}<span>{e(c)}</span></th>{"".join(cell(v) for v in vals.split())}</tr>' for n, c, vals in rows)
        for sec, rows in ACCESS)
    return f"""<table class="mx"><colgroup><col class="c0"><col span="7"></colgroup><thead>
<tr><td></td><th colspan="2"><div>Trung tâm</div></th><th colspan="4"><div>Đơn vị vận tải</div></th><th><div>Bên ngoài</div></th></tr>
<tr><td></td><th>Admin</th><th>Quản lý<br>Trung tâm</th><th>Quản lý<br>đơn vị</th><th>IT<br>đơn vị</th><th>Nhân viên<br>xe</th><th>Thu ngân</th><th>Khách hàng</th></tr></thead>
<tbody>{body}</tbody></table>
<p class="note">Quản lý đơn vị và IT đơn vị chỉ mở được dữ liệu của đơn vị mình. App Soát vé và App Quầy chỉ vào được khi có ca hôm nay. Nhân viên đi xe như khách thì dùng App Hành khách.</p>"""


def access():
    def items(xs):
        return "<ul>" + "".join(f"<li>{e(x)}</li>" for x in xs) + "</ul>"
    cols = "".join(f'<div class="menu {k}"><h3>{e(n)}</h3><p>{e(s)}</p>{items(it)}{"<h4>Chỉ xem</h4>" + items(ro) if ro else ""}</div>'
                   for n, s, k, it, ro in MENUS)
    return f"""<div class="acc"><div><h2 class="h">Web Admin: 3 vai trò, 4 menu</h2>
<p class="t">Cùng một trang web, đăng nhập vai trò nào thì thấy menu đó. Màu thanh menu khác nhau để biết ngay mình đang ở vai trò nào.</p>
<div class="menus">{cols}</div></div>
<div><h2 class="h">Ai cấp tài khoản cho ai</h2>
<div class="tree">
<div class="tr"><div class="who">Admin</div><div class="arrow"><span>tạo, khóa</span></div><div class="to"><span>Quản lý Trung tâm</span><span>Quản lý đơn vị</span><span>IT đơn vị</span><span>Admin khác</span></div></div>
<div class="tr"><div class="who">IT đơn vị</div><div class="arrow"><span>tạo, khóa</span></div><div class="to"><span>Nhân viên xe</span><span>Thu ngân</span></div></div>
<div class="tr"><div class="who">Khách hàng</div><div class="arrow"><span>tự đăng ký</span></div><div class="to"><span>Trên app, bằng số điện thoại</span></div></div>
</div>
<ul class="guard"><li><b>Quản lý đơn vị không tạo tài khoản</b>, chỉ khóa khẩn cấp khi cần.</li><li><b>Không ai thấy mật khẩu của người khác.</b> Link đặt mật khẩu gửi thẳng tới số điện thoại.</li><li><b>Có tài khoản chưa đủ để soát vé.</b> Phải được Quản lý đơn vị phân ca.</li></ul>
</div></div>"""


CSS = """
@page{size:297mm 210mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
:root{--g:#075B3C;--d:#06281C;--au:#E9B44C;--iv:#FFFDF7;--ink:#13241B;--mut:#4E6157;--ln:#D5DED6;--soft:#EBF1EB}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:400 9.5pt/1.45 "Be Vietnam Pro";color:var(--ink)}
a{color:inherit;text-decoration:none}ul,ol{list-style:none}
.page{width:297mm;height:210mm;position:relative;overflow:hidden;break-after:page;background:var(--g)}
.page:last-child{break-after:auto}
header{height:25mm;padding:0 16mm;display:flex;align-items:center;justify-content:space-between;gap:12mm;color:var(--iv)}
h1{font-size:21pt;font-weight:700;letter-spacing:-.01em;white-space:nowrap}
header p{font-size:9.5pt;text-align:right;max-width:125mm;color:#DCE8DF}
.sheet{position:absolute;inset:25mm 0 0 0;background:var(--iv);border-radius:9mm 9mm 0 0;padding:8mm 16mm 0}
footer{position:absolute;left:16mm;right:16mm;bottom:5mm;display:flex;justify-content:space-between;font-size:8pt;color:var(--mut)}
footer b{color:var(--ink);font-size:9pt}
.plate{display:inline-block;background:var(--d);color:var(--au);font-weight:700;border-radius:1.3mm;padding:0 1.8mm;min-width:6.5mm;text-align:center}
.ghead h2{font-size:13pt;line-height:1.3;font-weight:700;display:flex;align-items:flex-start;gap:2.2mm}
.ghead p{color:var(--mut);margin-top:1.4mm;max-width:125mm}
.shot{display:block;width:100%}
figcaption{font-size:8.6pt;line-height:1.38;color:var(--mut);margin-top:2.2mm}
figcaption b{display:block;color:var(--ink);font-weight:600;font-size:9.2pt}
figcaption i{font-style:normal;color:var(--g);font-weight:700;margin-right:.6mm}
.phones{display:grid;grid-template-columns:repeat(5,1fr);column-gap:6mm;row-gap:4.5mm}
.phones .shot{border-radius:3.75mm;border:.25mm solid var(--ln)}
.phone .sheet{padding-top:11mm}
header p,.ghead,figcaption,.roles td,.pairs td,.glass li,.note,.guard li,.ext p{text-wrap:balance}
.rows{display:grid;row-gap:5mm}
.row{display:grid;grid-template-columns:1fr auto auto;column-gap:7mm}
.row .ghead h2{flex-direction:column;gap:2mm}
.wide figure{width:89mm}.web figure{width:98mm}
.wide .shot{border-radius:1.8mm;border:.25mm solid var(--ln)}
.web .shot{border-radius:1.2mm;border:.25mm solid var(--ln)}
h2.h{font-size:13pt;font-weight:700;line-height:1.3}
.note{font-size:8.4pt;color:var(--mut)}
/* bìa */
.cover{background:var(--d);color:var(--iv)}
.cover .logo{position:absolute;left:18mm;top:25mm;width:158mm}
.cover .txt{position:absolute;left:186mm;right:16mm;top:64mm}
.cover h1{font-size:43pt;line-height:1.1;letter-spacing:-.025em}
.cover .s{font-size:15pt;line-height:1.45;margin-top:6mm;font-weight:500}
.cover .m{font-size:10pt;line-height:1.6;margin-top:14mm;color:#C4D5CA}
/* mục lục */
.toc{columns:2;column-gap:18mm}
.toc>div{break-inside:avoid;margin-bottom:4.4mm}
.toc a{display:flex;align-items:baseline;gap:2.5mm}
.toc a::before{content:"";order:1;flex:1;border-bottom:.3mm dotted #9DB0A4}
.toc a b:last-child{order:2}
.toc .top{font-size:12.5pt;font-weight:700;color:var(--g)}
.toc .sub{font-size:9.6pt;line-height:1.25;margin-top:1.7mm}
.toc .sub b{font-weight:600}.toc .plate{font-size:8.4pt;min-width:8.5mm}
/* overview */
.ov{display:grid;grid-template-columns:1fr 105mm;gap:11mm}
.lead{font-size:12pt;line-height:1.5;font-weight:500}
.pairs{width:100%;border-collapse:collapse;margin:5mm 0 6mm}
.pairs th{text-align:left;font-size:9pt;color:var(--mut);font-weight:500;padding-bottom:1.5mm}
.pairs td{width:50%;vertical-align:top;padding:2.3mm 5mm 2.3mm 0;border-top:.25mm solid var(--ln);line-height:1.4}
.pairs td+td{font-weight:600;color:var(--g);padding-right:0}
.apps{margin:1.5mm 0 4.5mm}
.apps li{display:grid;grid-template-columns:47mm 1fr auto;padding:1.55mm 0;border-top:.25mm solid var(--ln)}
.apps li:first-child{border:0}.apps span{color:var(--mut)}.apps em{font-style:normal;font-weight:600}
.glass{background:var(--d);border:.7mm solid var(--au);border-radius:11mm;color:var(--iv);padding:7mm 8mm;height:166mm}
.glass h2{font-size:16pt;line-height:1.25}
.gp{display:grid;grid-template-columns:1fr 1fr;gap:5mm;margin:4.5mm 0 4.5mm}.gp .shot{border-radius:3.1mm}
.glass ol{counter-reset:n}.glass li{counter-increment:n;position:relative;padding-left:8mm;font-size:9pt;line-height:1.4;margin-top:2mm;color:#DCE8DF}
.glass li::before{content:counter(n);position:absolute;left:0;top:-.6mm;font-size:13pt;font-weight:700;color:var(--au);line-height:1.3}
.glass li b{color:var(--iv);margin-right:1.5mm}
/* quyền màn hình */
.p-mx .sheet{padding-top:5.5mm}
.mx{width:100%;border-collapse:collapse;table-layout:fixed}.mx .c0{width:80mm}
.mx thead th{font-size:8.8pt;line-height:1.25;font-weight:700;padding:1mm 0 1.4mm;vertical-align:middle}
.mx thead tr:first-child th{padding:0 .8mm}
.mx thead div{background:var(--g);color:var(--iv);border-radius:2mm;padding:.8mm 0;font-size:9pt}
.mx tbody th{text-align:left;font-size:9.4pt;font-weight:600;white-space:nowrap}
.mx tbody th span{font-weight:400;font-size:8.2pt;color:var(--mut);margin-left:2.2mm}
.mx tbody td{text-align:center;font-size:8.4pt}
.mx tbody td,.mx tbody th{border-top:.25mm solid var(--ln);height:6.25mm;line-height:1.2}
.mx .sec th{border-top:0;color:var(--g);font-weight:700;font-size:10pt;height:7mm;vertical-align:bottom;padding-bottom:.8mm}
.op,.vw{display:inline-block;border-radius:1.4mm;padding:.65mm 0 .35mm;width:24.6mm;font-weight:600;white-space:nowrap}
.op{background:var(--g);color:var(--iv)}.vw{background:#FBEBC8;color:#5A3E00}
.lk{color:#6E7E74}.lk svg{width:2.7mm;height:2.7mm;margin-right:1mm;vertical-align:-.35mm}
.p-mx .note{margin-top:2.4mm}
/* vai trò */
.roles{width:100%;border-collapse:collapse}
.roles thead th{font-size:9pt;font-weight:500;color:var(--mut);text-align:left;padding:0 4mm 1.5mm 0}
.roles tbody th{text-align:left;font-size:12pt;font-weight:700;width:52mm;line-height:1.3}
.roles tbody th span{display:block;font-size:8.6pt;font-weight:400;color:var(--mut)}
.roles tbody th,.roles tbody td{border-top:.25mm solid var(--ln);padding:2.5mm 5mm 2.5mm 0;vertical-align:middle}
.roles thead th:first-child{width:46mm}
.roles tbody th.org{width:46mm;padding:0 6mm 0 0;height:1px;border-top:0}
.roles th.org div{background:var(--g);color:var(--iv);border-radius:4mm;padding:3mm 4mm;height:100%;font-size:13pt}
.roles tbody th.org span{color:#DCE8DF;margin-top:1mm;text-wrap:balance}
.roles tr.first:not(:first-child)>*{border-top:2.5mm solid var(--iv)}
.roles td:nth-last-child(2){width:41mm;font-weight:500}.roles td.pl{width:50mm;padding-right:0;line-height:1.75}
.roles .plate{font-size:8.4pt;margin-right:.7mm;line-height:1.5;min-width:6mm;padding:0 1.4mm}.brk{display:block}
.ext{background:var(--soft);border-radius:4mm;padding:3.6mm 6mm;margin:3mm 0 3mm;display:grid;grid-template-columns:40mm 1fr 1fr 40mm;gap:6mm;align-items:center;font-size:9pt}
.ext h2.h{font-size:11.5pt}
.acc{display:grid;gap:6mm}.t{color:var(--mut);margin-top:1mm}
.menus{display:grid;grid-template-columns:repeat(4,1fr);gap:5mm;margin-top:4mm}
.menu{background:var(--g);color:var(--iv);border-radius:4mm;padding:4.5mm 5mm;height:85mm}
.menu.adm{background:var(--d);border:.5mm solid var(--au)}.menu.unit{background:var(--soft);color:var(--ink);border:.35mm solid var(--g)}
.menu.unit h3{color:var(--g)}.menu.unit p,.menu.unit h4{color:var(--mut)}
.menu h4{font-size:8.6pt;font-weight:600;color:var(--au);margin-top:1mm}
.menu h3{font-size:12pt;line-height:1.3}.menu p{font-size:8.6pt;color:var(--au);margin-bottom:2.5mm}
.menu li{font-size:9pt;line-height:1.35;padding:.5mm 0}
.tree{margin-top:3mm;float:left;width:170mm}
.tr{display:grid;grid-template-columns:32mm 26mm 1fr;align-items:center;margin-bottom:3.2mm}
.who{background:var(--d);color:var(--au);font-weight:700;border-radius:2mm;padding:2mm 3mm;text-align:center}
.arrow{position:relative;height:9mm;text-align:center;font-size:8pt;color:var(--mut);margin:0 2mm}
.arrow::before{content:"";position:absolute;left:0;right:1mm;top:6mm;border-top:.35mm solid var(--g)}
.arrow::after{content:"";position:absolute;right:0;top:4.95mm;border-left:2mm solid var(--g);border-top:1.2mm solid transparent;border-bottom:1.2mm solid transparent}
.to{display:flex;flex-wrap:wrap;gap:1.6mm}.to span{background:var(--soft);border-radius:2mm;padding:1.4mm 2.8mm;font-weight:500;font-size:9pt}
.guard{margin-left:180mm;margin-top:3mm}.guard li{margin-bottom:2.6mm;color:var(--mut);line-height:1.42}.guard b{color:var(--ink);font-weight:600}
"""


def fonts():
    ranges = {
        "vietnamese": "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
        "latin-ext": "U+0100-0101,U+0104-010F,U+0112-0127,U+012A-0167,U+016A-019F,U+01A2-01AE,U+01B1-02BA,U+1E00-1E9F",
        "latin": "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02DC,U+2000-206F,U+20AC,U+2122,U+2212",
    }
    return "".join(
        f'@font-face{{font-family:"Be Vietnam Pro";font-weight:{w};src:url("{(ASSETS / "fonts" / f"{s}-{w}.woff2").as_uri()}") format("woff2");unicode-range:{r}}}'
        for w in (400, 500, 600, 700) for s, r in ranges.items())


def build_html():
    first = 7  # trang đầu của phần màn hình
    toc = {}
    pages = []
    for i, (key, title, sub, kind, groups) in enumerate(SCREENS):
        no = first + i
        new = key not in toc
        toc.setdefault(key, (title, no, []))[2].extend((g[0], g[1], no) for g in groups)
        pages.append(page(title, sub, screens_body(kind, groups), no, f"phan-{key}" if new else "", f"p-{key} {kind}"))
    t = [f'<div><a class="top" href="#{a}"><b>{n}</b><b>{p}</b></a></div>' for a, n, p in
         [("overview", "Tổng quan nhanh", 3), ("vai-tro", "Tác nhân và vai trò", 4), ("tai-khoan", "Web Admin và cấp tài khoản", 5), ("quyen", "Màn hình mở và khóa theo vai trò", 6)]]
    for key, (title, no, gs) in toc.items():
        subs = "".join(f'<a class="sub" href="#nhom-{c}">{plate(c)}<span>{e(n)}</span><b>{p}</b></a>' for c, n, p in gs)
        t.append(f'<div><a class="top" href="#phan-{key}"><b>{e(title)}</b><b>{no}</b></a>{subs}</div>')
    cover = (f'<section class="page cover"><img class="logo" src="{(LOGO / "logo-chinh.png").as_uri()}" alt="Logo TicketBus">'
             '<div class="txt"><h1>TicketBus</h1><p class="s">Bán vé và soát vé xe buýt TP.HCM, kể cả khi xe mất mạng.</p>'
             '<p class="m">Bản đề xuất, 22/12/2026<br>Đồ án môn Phân tích Thiết kế Hệ thống</p></div></section>')
    head = [cover,
            page("Mục lục", "Bấm vào từng dòng để tới trang. Chữ trong ô là mã nhóm màn hình trên Figma.", f'<div class="toc">{"".join(t)}</div>', 2, "muc-luc"),
            page("Tổng quan nhanh", "Vấn đề, cách giải quyết và năm phần của hệ thống.", overview(), 3, "overview"),
            page("Tác nhân và vai trò", "Trung tâm có 2 vai trò, mỗi đơn vị vận tải có 4, cùng với khách hàng.", roles(), 4, "vai-tro"),
            page("Web Admin và cấp tài khoản", "Ai thấy menu nào, ai tạo tài khoản cho ai.", access(), 5, "tai-khoan"),
            page("Màn hình mở và khóa theo vai trò", "Mở là dùng được, Xem là không sửa được, Khóa là không vào được.", matrix(), 6, "quyen", "p-mx")]
    return ('<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>TicketBus – Bản đề xuất 22/12/2026</title>'
            f"<style>{fonts()}{CSS}</style></head><body>{''.join(head + pages)}</body></html>")


def find_chrome():
    home = Path.home()
    names = [os.environ.get("CHROME"), *map(shutil.which, ("google-chrome", "chromium", "chromium-browser"))]
    names += sorted(glob.glob(str(home / ".cache/puppeteer/chrome-headless-shell/*/*/chrome-headless-shell")), reverse=True)
    names += sorted(glob.glob(str(home / ".cache/ms-playwright/chromium-*/chrome-linux*/chrome")), reverse=True)
    for n in names:
        if n and Path(n).exists():
            return n
    sys.exit("Không tìm thấy Chrome/Chromium. Đặt biến CHROME trỏ tới file chạy.")


def main():
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "de-xuat.html"
        src.write_text(build_html(), encoding="utf-8")
        subprocess.run([find_chrome(), "--headless", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files",
                        "--virtual-time-budget=10000", f"--user-data-dir={tmp}/profile",
                        f"--print-to-pdf={OUT}", src.as_uri()], check=True, stderr=subprocess.DEVNULL, timeout=100)
    print(OUT, f"{OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
