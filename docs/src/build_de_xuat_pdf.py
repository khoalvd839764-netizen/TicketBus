"""Tạo docs/TicketBus-De-xuat.pdf.

Cần reportlab:  pip install reportlab
Chạy:          python docs/src/build_de_xuat_pdf.py
"""
from pathlib import Path

from reportlab.graphics.shapes import Drawing, Line, Rect, String, Polygon
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (KeepTogether, PageBreak, Paragraph, SimpleDocTemplate,
                                Spacer, Table, TableStyle)

OUT = Path(__file__).resolve().parents[1] / "TicketBus-De-xuat.pdf"

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
pdfmetrics.registerFont(TTFont("Body", str(FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("Body-Bold", str(FONT_DIR / "DejaVuSans-Bold.ttf")))
pdfmetrics.registerFont(TTFont("Body-Italic", str(FONT_DIR / "DejaVuSans-Oblique.ttf")))
pdfmetrics.registerFont(TTFont("Body-BoldItalic", str(FONT_DIR / "DejaVuSans-BoldOblique.ttf")))
pdfmetrics.registerFontFamily("Body", normal="Body", bold="Body-Bold",
                              italic="Body-Italic", boldItalic="Body-BoldItalic")

INK = colors.HexColor("#1d2433")
MUTED = colors.HexColor("#5b6475")
ACCENT = colors.HexColor("#1d4ed8")
ACCENT_SOFT = colors.HexColor("#e8eefc")
LINE = colors.HexColor("#d5dae3")
WARN_SOFT = colors.HexColor("#fff6e0")

S = {
    "title": ParagraphStyle("title", fontName="Body-Bold", fontSize=22, leading=28,
                            textColor=INK, alignment=TA_CENTER, spaceAfter=6),
    "subtitle": ParagraphStyle("subtitle", fontName="Body", fontSize=12, leading=17,
                               textColor=MUTED, alignment=TA_CENTER),
    "h1": ParagraphStyle("h1", fontName="Body-Bold", fontSize=15, leading=20,
                         textColor=ACCENT, spaceBefore=14, spaceAfter=6),
    "h2": ParagraphStyle("h2", fontName="Body-Bold", fontSize=11.5, leading=15,
                         textColor=INK, spaceBefore=10, spaceAfter=4),
    "body": ParagraphStyle("body", fontName="Body", fontSize=9.5, leading=14,
                           textColor=INK, spaceAfter=4),
    "bullet": ParagraphStyle("bullet", fontName="Body", fontSize=9.5, leading=14,
                             textColor=INK, leftIndent=12, bulletIndent=2, spaceAfter=2),
    "cell": ParagraphStyle("cell", fontName="Body", fontSize=8.5, leading=11.5, textColor=INK),
    "cellb": ParagraphStyle("cellb", fontName="Body-Bold", fontSize=8.5, leading=11.5,
                            textColor=INK),
    "head": ParagraphStyle("head", fontName="Body-Bold", fontSize=8.5, leading=11.5,
                           textColor=colors.white),
    "note": ParagraphStyle("note", fontName="Body-Italic", fontSize=8.5, leading=12,
                           textColor=MUTED, spaceAfter=4),
    "callout": ParagraphStyle("callout", fontName="Body", fontSize=9.5, leading=14,
                              textColor=INK),
}

story = []


def h1(t): story.append(Paragraph(t, S["h1"]))
def h2(t): story.append(Paragraph(t, S["h2"]))
def p(t): story.append(Paragraph(t, S["body"]))
def note(t): story.append(Paragraph(t, S["note"]))


def bullets(items):
    for it in items:
        story.append(Paragraph(it, S["bullet"], bulletText="•"))


def table(rows, widths, bold_first_col=False):
    data = [[Paragraph(c, S["head"]) for c in rows[0]]]
    for r in rows[1:]:
        data.append([Paragraph(c, S["cellb"] if (bold_first_col and i == 0) else S["cell"])
                     for i, c in enumerate(r)])
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), ACCENT),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f6f8fb")]),
        ("GRID", (0, 0), (-1, -1), 0.4, LINE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(t)
    story.append(Spacer(1, 6))


def callout(t, bg=ACCENT_SOFT):
    box = Table([[Paragraph(t, S["callout"])]], colWidths=[170 * mm])
    box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg),
        ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(box)
    story.append(Spacer(1, 6))


def architecture_diagram():
    W, H = 170 * mm, 112 * mm
    d = Drawing(W, H)

    def box(x, y, w, h, title, sub="", fill=ACCENT_SOFT, stroke=ACCENT):
        d.add(Rect(x, y, w, h, rx=4, ry=4, fillColor=fill, strokeColor=stroke, strokeWidth=0.8))
        d.add(String(x + w / 2, y + h - 13, title, fontName="Body-Bold", fontSize=8,
                     fillColor=INK, textAnchor="middle"))
        for i, line in enumerate(sub.split("\n") if sub else []):
            d.add(String(x + w / 2, y + h - 25 - i * 10, line, fontName="Body", fontSize=6.8,
                         fillColor=MUTED, textAnchor="middle"))

    def arrow(x1, y1, x2, y2, label=""):
        d.add(Line(x1, y1, x2, y2, strokeColor=MUTED, strokeWidth=0.8))
        import math
        a = math.atan2(y2 - y1, x2 - x1)
        s = 4
        d.add(Polygon([x2, y2,
                       x2 - s * math.cos(a - 0.4), y2 - s * math.sin(a - 0.4),
                       x2 - s * math.cos(a + 0.4), y2 - s * math.sin(a + 0.4)],
                      fillColor=MUTED, strokeColor=MUTED))
        if label:
            d.add(String((x1 + x2) / 2 + 3, (y1 + y2) / 2, label, fontName="Body", fontSize=6.5,
                         fillColor=MUTED))

    # Tầng 1: clients
    d.add(String(2, H - 10, "TẦNG TRÌNH BÀY", fontName="Body-Bold", fontSize=7, fillColor=ACCENT))
    cw, ch, cy = 92, 46, H - 64
    xs = [8, 8 + 116, 8 + 232, 8 + 348]
    clients = [("App Hành khách", "Android – React Native\nQR động, ví, bản đồ"),
               ("Soát vé – POS", "App Android\nNFC, SQLite cục bộ"),
               ("App Quầy", "App Android (tablet)\nBán thẻ, nạp tiền"),
               ("Web Admin", "React\nDashboard, giá, đối soát")]
    for x, (t, s) in zip(xs, clients):
        box(x, cy, cw, ch, t, s, fill=colors.white)

    # Gateway
    gy = cy - 34
    box(8, gy, 440, 22, "API Gateway – nginx (một cổng duy nhất, HTTPS)", fill=WARN_SOFT,
        stroke=colors.HexColor("#c58a00"))
    for x in xs:
        arrow(x + cw / 2, cy, x + cw / 2, gy + 22)

    # Backend
    d.add(String(2, gy - 12, "TẦNG NGHIỆP VỤ", fontName="Body-Bold", fontSize=7, fillColor=ACCENT))
    by, bh = gy - 92, 74
    d.add(Rect(8, by, 440, bh, rx=4, ry=4, fillColor=colors.HexColor("#f6f8fb"),
               strokeColor=ACCENT, strokeWidth=0.8))
    d.add(String(228, by + bh - 12, "Backend FastAPI – Modular Monolith (Clean Architecture trong từng module)",
                 fontName="Body-Bold", fontSize=7.5, fillColor=INK, textAnchor="middle"))
    mods = [("auth_ekyc", "Đăng nhập, eKYC,\nthẻ ưu đãi"),
            ("fare_wallet", "Tính giá, ví,\nsổ cái, vé tuần/tháng"),
            ("pos_sync_debt", "Đồng bộ lô,\nghi nợ, Blacklist"),
            ("route_crowding", "Tuyến, trạm, vùng,\nđộ đông")]
    for x, (t, s) in zip(xs, mods):
        box(x + 4, by + 8, cw - 8, 44, t, s, fill=colors.white)
    arrow(228, gy, 228, by + bh)

    # Data + external
    d.add(String(2, by - 12, "TẦNG DỮ LIỆU & HỆ THỐNG NGOÀI", fontName="Body-Bold", fontSize=7,
                 fillColor=ACCENT))
    dy = by - 62
    box(8, dy, 150, 42, "PostgreSQL", "Tài khoản, vé, giá, sổ cái,\ntuyến/trạm (từ OSM)")
    box(176, dy, 128, 42, "Cổng thanh toán", "MoMo / VNPay (mock)", fill=colors.white)
    box(320, dy, 128, 42, "Dịch vụ định danh", "VNeID / eKYC (mock)", fill=colors.white)
    arrow(83, by, 83, dy + 42)
    arrow(240, by, 240, dy + 42)
    arrow(384, by, 384, dy + 42)
    return d


# ---------------------------------------------------------------- Bìa
story += [Spacer(1, 40 * mm),
          Paragraph("TICKETBUS", S["title"]),
          Paragraph("Hệ thống bán vé và xác thực hành khách xe buýt công cộng TP.HCM",
                    ParagraphStyle("t2", parent=S["title"], fontSize=15, leading=21)),
          Spacer(1, 6),
          Paragraph("Hỗ trợ vé Online (QR động) và thẻ Offline (NFC) – hoạt động cả khi mất mạng",
                    S["subtitle"]),
          Spacer(1, 18 * mm),
          Paragraph("Tài liệu đề xuất – Đồ án môn Phân tích Thiết kế Hệ thống", S["subtitle"]),
          Paragraph("Tháng 12/2026", S["subtitle"]),
          Spacer(1, 30 * mm)]
callout("<b>Nội dung:</b> 1. Đề tài và mục tiêu · 2. Bối cảnh thực tế · 3. Các ứng dụng hiện có và hạn chế · "
        "4. Đề xuất tính năng mới · 5. Tác nhân và giao diện · 6. Kiến trúc và công nghệ · "
        "7. Phạm vi thực hiện · 8. Tài liệu tham khảo")
story.append(PageBreak())

# ---------------------------------------------------------------- 1
h1("1. Đề tài và mục tiêu")
p("<b>Tên đề tài:</b> Hệ thống bán vé và xác thực hành khách xe buýt công cộng tại TP.HCM, "
  "hỗ trợ vé Online (mã QR động trên điện thoại) và thẻ Offline (thẻ NFC có chữ ký số).")
p("<b>Mục tiêu:</b>")
bullets([
    "Hành khách lên xe nhanh (dưới 1 giây mỗi lượt), <b>kể cả khi xe đi qua vùng mất sóng</b>.",
    "Không thất thu: chống dùng trùng vé, chống giả mã QR, đối soát tự động từng ca.",
    "Giá vé linh hoạt: theo vùng, theo khung giờ, vé ngày/tuần/tháng, giá trần, ưu đãi chuyển tuyến.",
    "Không bỏ lại ai: người cao tuổi, trẻ em, người không có điện thoại vẫn đi được.",
    "Cung cấp dữ liệu vận hành: sản lượng khách theo tuyến, độ đông thời gian thực.",
])

# ---------------------------------------------------------------- 2
h1("2. Bối cảnh thực tế (đến tháng 12/2026)")
bullets([
    "Từ 16/9/2025, xe buýt TP.HCM nhận <b>thẻ NAPAS không tiếp xúc</b>, mở rộng dần ra toàn mạng lưới.",
    "Đã có <b>thẻ MultiPass</b> và <b>ứng dụng MultiGo</b> (tra lộ trình, mua vé, định danh).",
    "Từ 3/2026, <b>16 tuyến thí điểm bỏ vé giấy</b>: hành khách quét QR hoặc chạm thẻ.",
    "Từ 1/7/2026 xe buýt nội tỉnh <b>miễn phí</b>, dự kiến kéo dài hết 2027; hành khách <b>vẫn phải xác thực</b> "
    "khi lên xe và thành phố trả tiền cho doanh nghiệp theo <b>số lượt đếm bằng vé điện tử</b>.",
    "Sau giai đoạn miễn phí, hệ thống sẽ <b>thu phí trở lại</b>: cần một cơ chế tính phí linh hoạt.",
])
note("Nguồn: VnEconomy, Tuổi Trẻ, SGGP, Tiền Phong, Báo Văn Hóa (mục 8).")

# ---------------------------------------------------------------- 3
h1("3. Các ứng dụng hiện có và hạn chế")
h2("3.1. Các ứng dụng đang dùng")
table([
    ["Ứng dụng", "Chức năng chính (theo thông tin công bố)", "Điểm chưa đáp ứng"],
    ["MultiGo (TT QLGTCC TP.HCM)", "Tra lộ trình, mua vé, định danh hành khách, dùng cùng thẻ MultiPass",
     "Chưa thấy công bố: cơ chế khi mất mạng, giá trần, ưu đãi chuyển tuyến, thẻ do người thân quản lý"],
    ["GoMo by BusMap", "Tra cứu tuyến, lộ trình, vị trí xe; thanh toán trong ứng dụng",
     "Ứng dụng của bên thứ ba, không phải hệ thống soát vé trên xe; không xử lý đối soát cho đơn vị vận hành"],
    ["Go!Bus TPHCM", "Tra cứu tuyến và trạm xe buýt", "Chỉ tra cứu, không bán vé"],
    ["Google Maps", "Chỉ đường bằng phương tiện công cộng", "Không bán vé, không có dữ liệu giá và độ đông chính thức"],
    ["Thẻ NAPAS / thẻ ngân hàng", "Chạm thẻ trả tiền trên xe",
     "Cần tài khoản ngân hàng; phụ thuộc kết nối để xác thực; không áp dụng vé tuần/tháng hay ưu đãi đối tượng"],
], [36, 64, 70], bold_first_col=True)
note("Các nhận xét \"chưa thấy công bố\" dựa trên thông tin công khai; không khẳng định các hệ thống trên không có tính năng đó.")

h2("3.2. Hạn chế chung của cách bán và soát vé hiện nay")
table([
    ["#", "Hạn chế", "Hệ quả"],
    ["H1", "Xác thực và thanh toán phụ thuộc mạng", "Xe vào vùng sóng yếu thì máy soát vé treo, khách ùn ở cửa"],
    ["H2", "Khi mất mạng không kiểm tra được số dư", "Dễ bị lợi dụng đi không trả tiền, thất thu"],
    ["H3", "Mã QR tĩnh, ảnh chụp màn hình", "Một mã bị chia sẻ cho nhiều người"],
    ["H4", "Nhiều hình thức xác thực (CCCD, VNeID, thẻ, app)", "Giờ cao điểm tiếp viên không kịp hướng dẫn (báo chí đã nêu)"],
    ["H5", "Trợ giá và doanh thu tính theo số lượt", "Quẹt trùng, đếm sai làm sai lệch tiền ngân sách chi trả"],
    ["H6", "Giá vé cố định cho mọi chuyến", "Đi xa hay gần, giờ cao điểm hay thấp điểm đều cùng giá; chuyển tuyến bị tính nhiều lần"],
    ["H7", "Thay đổi chính sách giá phải sửa thủ công", "Chuyển giữa miễn phí và thu phí, đổi giá theo năm đều tốn công"],
    ["H8", "Người không có điện thoại", "Người cao tuổi, trẻ em khó tiếp cận vé điện tử"],
    ["H9", "Đối tượng ưu đãi phải trình giấy tờ mỗi lần", "Chậm, dễ gian lận thẻ ưu đãi"],
    ["H10", "Thiếu dữ liệu thời gian thực", "Hành khách không biết xe đông; điều phối thiếu số liệu"],
], [12, 66, 92], bold_first_col=True)

# ---------------------------------------------------------------- 4
h1("4. Đề xuất tính năng mới")

h2("4.1. Soát vé khi mất mạng (Online-First, Offline Fallback) – giải quyết H1, H2, H3")
p("Máy soát vé (POS) luôn ưu tiên gọi máy chủ và đồng thời tự kiểm vé tại chỗ. Nếu máy chủ không trả lời trong <b>700 ms</b>, "
  "POS hiện ngay kết quả kiểm tại chỗ để khách vẫn lên xe dưới 1 giây; lỗi 3 lần liên tiếp thì POS chuyển hẳn sang chế độ Offline.")
table([
    ["Loại vé", "Khi có mạng", "Khi mất mạng", "Khi có mạng trở lại"],
    ["Thẻ NFC", "Máy chủ kiểm tra và trừ tiền", "Thẻ chỉ là mã định danh tài khoản: POS kiểm <b>Blacklist</b> cục bộ và <b>Anti-Passback</b>, hợp lệ thì <b>ghi nhận</b> và cho lên xe",
     "Máy chủ trừ tiền; nếu thiếu thì <b>ghi nợ âm ví</b> và đưa vào Blacklist đến khi trả nợ"],
    ["QR động trên điện thoại", "Máy chủ kiểm tra và trừ tiền",
     "POS kiểm tra <b>chữ ký số</b> (chống QR giả), <b>Anti-Passback</b> (không tính lại trong cùng chuyến xe), "
     "<b>Blacklist</b> cục bộ; hợp lệ thì cho lên xe",
     "Máy chủ trừ tiền; nếu thiếu thì <b>ghi nợ âm ví</b> và đưa vào Blacklist đến khi trả nợ"],
    ["CCCD", "Tra cứu đối tượng ưu đãi", "Đọc ngày sinh trong mã QR trên CCCD để tính ưu đãi theo tuổi", "Đồng bộ lượt đi"],
], [26, 34, 62, 48], bold_first_col=True)
bullets([
    "<b>QR động</b>: điện thoại giữ khóa riêng do máy chủ cấp khi đăng ký, tự ký mã mới mỗi 30–60 giây kèm thời gian, "
    "nên tạo được QR hợp lệ <b>ngay cả khi điện thoại mất mạng</b>.",
    "<b>Đồng bộ an toàn</b>: mỗi lượt quét có mã định danh duy nhất (idempotency key), gửi lại nhiều lần cũng <b>không bị trừ tiền hai lần</b>.",
    "<b>Tính giá khi đồng bộ</b>: lượt đi lúc mất mạng được máy chủ tính đủ ưu đãi, chuyển tuyến, giá trần như lượt có mạng. TP.HCM ít mất sóng và mọi thẻ, QR đều gắn danh tính, nên ghi nhận rồi tính sau là đủ.",
])

h2("4.2. Giá vé theo khu vực và khung giờ – giải quyết H6, H7")
p("<b>Theo khu vực (vùng giá):</b> chia địa bàn thành các vùng. Giá một lượt phụ thuộc số vùng mà chuyến đi đi qua. "
  "Sau khi TP.HCM mở rộng địa giới, các tuyến dài liên vùng cần giá khác tuyến nội đô.")
table([
    ["Vùng", "Phạm vi (đề xuất)", "Giá tham khảo"],
    ["Vùng 1", "Khu vực trung tâm, nội thành", "6.000đ"],
    ["Vùng 2", "Ngoại thành", "+2.000đ mỗi vùng vượt"],
    ["Vùng 3", "Khu vực mở rộng (Bình Dương, Bà Rịa – Vũng Tàu cũ), tuyến liên tỉnh", "Theo nhóm giá tuyến"],
], [22, 98, 50], bold_first_col=True)
bullets([
    "Khách chỉ cần <b>chạm khi lên</b>: hệ thống tính theo giá tối đa của tuyến.",
    "<b>Chạm khi xuống (không bắt buộc)</b>: hệ thống biết đi ngắn và <b>hoàn lại phần chênh</b>. Khuyến khích chạm ra mà không làm chậm cửa xuống.",
])
p("<b>Theo khung giờ:</b> đề xuất <b>giảm giá giờ thấp điểm</b> (ví dụ 9h–16h và sau 20h giảm 20%) "
  "thay vì tăng giá giờ cao điểm.")
callout("<b>Lý do không tăng giá giờ cao điểm:</b> người đi giờ cao điểm chủ yếu là người đi làm, đi học, "
        "không có lựa chọn khác; tăng giá đi ngược mục tiêu khuyến khích giao thông công cộng. "
        "Giảm giá giờ thấp điểm vẫn giãn được lượng khách mà không gây phản ứng.", bg=WARN_SOFT)
p("<b>Cấu hình được:</b> vùng, khung giờ, mức giá đều là dữ liệu có <b>ngày hiệu lực</b> trong bảng giá. "
  "Chuyển giữa miễn phí và thu phí, hay đổi giá theo năm, chỉ cần quản trị viên sửa cấu hình.")

h2("4.3. Thứ tự tính giá cho một lượt")
table([
    ["Bước", "Quy tắc", "Ví dụ"],
    ["1", "Giá gốc theo vùng và nhóm giá của tuyến", "Tuyến 08, vùng 1: 6.000đ"],
    ["2", "Có vé ngày/tuần/tháng còn hạn và phủ tuyến này", "Trừ 0đ, dừng"],
    ["3", "Ưu đãi khung giờ thấp điểm", "−20% → 4.800đ"],
    ["4", "Ưu đãi đối tượng (HSSV, người cao tuổi; miễn vé → 0đ)", "HSSV −50% → 2.400đ"],
    ["5", "Chuyển tuyến trong 30–45 phút", "Chặng 2 miễn phí"],
    ["6", "Giá trần ngày/tuần", "Đã đủ 20.000đ trong ngày → các lượt sau 0đ"],
    ["7", "Trừ ví hoặc thẻ", "Thiếu tiền: từ chối (online) hoặc ghi nợ (offline)"],
], [14, 86, 70])

h2("4.4. Đăng ký các loại vé Online và thẻ Online – giải quyết H8, H9")
table([
    ["Loại vé", "Mô tả", "Cách dùng"],
    ["Vé lượt", "Trừ tiền từng lượt theo bảng giá", "QR hoặc thẻ NFC"],
    ["Vé ngày", "Đi không giới hạn trong ngày", "QR hoặc thẻ NFC"],
    ["Vé tuần", "7 ngày, 1 tuyến hoặc liên tuyến", "QR hoặc thẻ NFC"],
    ["Vé tháng", "30 ngày, 1 tuyến / liên tuyến / theo vùng", "QR hoặc thẻ NFC"],
    ["Vé HSSV, người cao tuổi", "Giảm giá theo đối tượng, xác thực một lần (eKYC hoặc tại quầy)", "Ưu đãi gắn với tài khoản, áp cho mọi thẻ và QR"],
], [36, 80, 54], bold_first_col=True)
bullets([
    "Mua và gia hạn <b>hoàn toàn online</b> trong ứng dụng, thanh toán qua MoMo/VNPay.",
    "<b>Vé gắn với tài khoản, không gắn với phương tiện</b>: cùng một vé tháng dùng được bằng QR trên điện thoại hoặc thẻ NFC đã liên kết.",
    "<b>Thẻ Online</b>: mỗi tài khoản có một thẻ ảo trong ứng dụng (chính là mã QR động); có thể liên kết thêm thẻ NFC vật lý.",
    "Nhắc gia hạn trước khi vé hết hạn; tùy chọn <b>tự động gia hạn</b>.",
])

h2("4.5. Thẻ NFC và nạp tiền cho người cao tuổi, trẻ em – giải quyết H8")
bullets([
    "<b>Mua thẻ và nạp tiền mặt tại quầy</b> ở bến xe, trạm trung chuyển (Nhân viên điểm bán). Không cần điện thoại.",
    "<b>Người thân quản lý hộ</b>: con cháu liên kết thẻ của ông bà vào tài khoản của mình, nạp tiền từ xa, xem lịch sử đi lại.",
    "<b>Cảnh báo số dư thấp</b> gửi tới người thân quản lý thẻ.",
    "<b>Thẻ ưu đãi</b> cho người cao tuổi, HSSV: đăng ký một lần, ưu đãi gắn với tài khoản, máy chủ tự áp cả cho lượt đi lúc mất mạng.",
    "<b>Quét CCCD</b>: không cần đăng ký trước; POS đọc ngày sinh để áp dụng ưu đãi theo tuổi. Chỉ lưu mã băm số CCCD và năm sinh.",
    "<b>Lượt thủ công trên POS</b>: trẻ em miễn vé đi cùng người lớn, hoặc bán vé lẻ: thu tiền mặt một lượt và in biên lai. Vé lẻ chỉ bán trên xe (quầy chỉ bán thẻ và nạp tiền) nên vé photo không dùng lại được. Mọi lượt đều được ghi nhận.",
    "<b>Báo mất thẻ</b>: khóa thẻ ngay và chuyển số dư sang thẻ mới.",
])

h2("4.6. Gợi ý thêm")
table([
    ["Tính năng", "Giá trị"],
    ["Giá trần ngày/tuần (Fare Capping)", "Đi nhiều không lo tốn; không cần tính trước có nên mua vé tháng"],
    ["Ưu đãi chuyển tuyến (Transfer Window)", "Không bị tính tiền hai lần khi phải đổi tuyến"],
    ["Ước tính giá trước chuyến", "Chọn điểm đi, điểm đến trên bản đồ, hệ thống báo giá và tuyến phù hợp"],
    ["Độ đông thời gian thực", "Ước lượng từ lượt quét; khách chọn chuyến vắng, điều phối biết tuyến cần tăng xe"],
    ["Chế độ miễn phí có ghi lượt", "Giá 0đ nhưng vẫn đếm lượt để đối soát trợ giá với doanh nghiệp"],
    ["Tự động nạp tiền (Auto top-up)", "Số dư dưới ngưỡng thì tự nạp từ ví liên kết"],
    ["Khiếu nại và hoàn tiền", "Khách báo trừ tiền sai; quản trị xem lại lượt quét và hoàn tiền"],
    ["Sổ cái giao dịch và đối soát ca", "Mọi biến động tiền đều truy vết được; kết ca không cần đếm tay"],
], [62, 108], bold_first_col=True)

# ---------------------------------------------------------------- 5
h1("5. Tác nhân và giao diện cần thiết")
h2("5.1. Tác nhân (6)")
table([
    ["#", "Tác nhân", "Loại", "Giao diện sử dụng"],
    ["1", "Hành khách (kể cả người thân quản lý thẻ hộ)", "Chính", "App Hành khách (Android)"],
    ["2", "Nhân viên soát vé / Tài xế", "Chính", "App Soát vé – POS (Android)"],
    ["3", "Nhân viên điểm bán (quầy bến xe, trạm trung chuyển)", "Chính", "App Quầy (máy tính bảng Android)"],
    ["4", "Quản trị viên", "Chính", "Web Admin (trình duyệt)"],
    ["5", "Cổng thanh toán (MoMo / VNPay)", "Hệ thống ngoài", "Không có, giao tiếp qua API"],
    ["6", "Dịch vụ định danh (VNeID / eKYC)", "Hệ thống ngoài", "Không có, giao tiếp qua API"],
], [10, 72, 28, 60])
note("App Soát vé và App Quầy là hai app riêng. Máy quầy được cấp chứng chỉ thiết bị: chỉ máy quầy đã đăng ký, đúng nhân viên, đúng ca mới bán thẻ, nạp tiền được.")

h2("5.2. Giao diện (4 ứng dụng, 17 màn hình)")
table([
    ["Phân hệ", "Màn hình"],
    ["App Hành khách – Android (6)",
     "1. Đăng nhập / Đăng ký / eKYC  ·  2. Trang chủ: số dư, vé đang có, nợ  ·  3. Mua vé (lượt, ngày, tuần, tháng) và nạp tiền  ·  "
     "4. Mã QR động  ·  5. Thẻ NFC: liên kết, thẻ người thân, báo mất, lịch sử chuyến  ·  6. Bản đồ tuyến, ước tính giá, độ đông"],
    ["App Soát vé – POS (3)",
     "1. Đăng nhập và mở ca (tuyến, biển số)  ·  2. Màn hình quét QR / NFC / CCCD, báo Xanh/Đỏ, trạng thái Online/Offline, nút bán vé lẻ / lượt thủ công  ·  "
     "3. Hàng đợi đồng bộ và kết ca"],
    ["App Quầy – Android (3)",
     "1. Ca làm việc: mở/kết ca, đối soát tiền mặt  ·  2. Bán thẻ và nạp tiền, tra cứu, khóa thẻ mất  ·  "
     "3. Tiếp nhận hồ sơ thẻ ưu đãi, chụp giấy tờ, gửi duyệt"],
    ["Web Admin – trình duyệt (5)",
     "1. Dashboard: doanh thu, sản lượng theo tuyến, độ đông  ·  2. Tuyến, vùng giá, khung giờ, bảng giá, chính sách  ·  "
     "3. Thẻ NFC: phát hành, duyệt hồ sơ ưu đãi, Blacklist, nợ  ·  4. Nhân viên và phân ca  ·  5. Đối soát ca, khiếu nại, báo cáo"],
], [40, 130], bold_first_col=True)
callout("<b>Luồng cấp thẻ ưu đãi có 2 người kiểm soát:</b> Quầy (hoặc App) tiếp nhận hồ sơ → Quản trị viên duyệt → "
        "ưu đãi gắn vào tài khoản. Chống cấp ưu đãi sai đối tượng.")

# ---------------------------------------------------------------- 6
h1("6. Kiến trúc và công nghệ đề xuất")
h2("6.1. Kiến trúc tổng thể")
bullets([
    "<b>3 tầng Client – Server</b> giao tiếp qua RESTful API.",
    "<b>Backend Modular Monolith</b>: một ứng dụng, chia 4 module có ranh giới rõ; mỗi module theo "
    "<b>Clean Architecture</b> (api → application → domain ← infrastructure). Có thể tách thành microservice sau này.",
    "<b>POS Offline-First</b>: kho lưu trữ cục bộ, hàng đợi đồng bộ, máy chủ xử lý lô theo kiểu idempotent "
    "(theo mô hình Account-Based Ticketing của ngành vé công cộng).",
    "<b>4 ứng dụng:</b> App Hành khách, App Soát vé – POS, App Quầy (đều Android), Web Admin. "
    "Giai đoạn này chỉ làm Android; React Native cho phép bổ sung iOS sau mà không viết lại.",
    "<b>Triển khai bằng Docker Compose</b>, nginx làm API Gateway: một lệnh chạy backend, CSDL và Web Admin; "
    "hai app Android build thành file APK, gọi API qua gateway.",
])
story.append(KeepTogether([architecture_diagram(), Spacer(1, 4),
                           Paragraph("Hình 1. Sơ đồ kiến trúc tổng thể TicketBus", S["note"])]))

h2("6.2. Công nghệ")
table([
    ["Thành phần", "Công nghệ", "Lý do chọn"],
    ["Backend", "Python, FastAPI, SQLAlchemy", "Code ngắn, tự sinh tài liệu API (Swagger), thư viện ký số sẵn có"],
    ["App mobile (Hành khách, Nhân viên)", "TypeScript, React Native (Expo), chỉ Android giai đoạn này", "Dùng chung TypeScript/React với web; truy cập NFC, camera, kho khóa bảo mật của máy; sau này build thêm iOS từ cùng mã nguồn"],
    ["Thư viện mobile", "react-native-nfc-manager, react-native-vision-camera, expo-sqlite, expo-secure-store", "Đọc/ghi thẻ NFC (MIFARE), quét QR nhanh, SQLite thật, lưu khóa ký QR trong Android Keystore"],
    ["Web Admin", "TypeScript, React, Vite", "Dashboard, cấu hình giá, đối soát trên máy tính"],
    ["Bản đồ", "Leaflet, tile MapTiler/OpenStreetMap", "Miễn phí; dữ liệu 177 tuyến, 6.115 trạm lấy từ OpenStreetMap"],
    ["CSDL máy chủ", "PostgreSQL", "Ổn định, hỗ trợ giao dịch chặt chẽ cho ví và sổ cái"],
    ["Lưu trữ trên POS", "SQLite (expo-sqlite)", "Lưu lượt quét chờ đồng bộ và Blacklist khi offline"],
    ["Bảo mật", "JWT, ECDSA, HMAC-SHA256, HTTPS", "Xác thực người dùng, ký QR động, chuỗi băm nhật ký POS"],
    ["NFC", "NFC sẵn có trên điện thoại / máy tính bảng Android", "Không cần đầu đọc chuyên dụng; demo bằng điện thoại Android có NFC"],
    ["Triển khai", "Docker Compose, nginx", "Chạy giống nhau trên mọi máy"],
], [30, 56, 84], bold_first_col=True)

h2("6.3. Dữ liệu chính")
p("<b>Người dùng và ví:</b> Users, Wallets (có debt_balance), WalletTransactions (sổ cái), CardApplications.  "
  "<b>Vé:</b> Tickets, Passes (ngày/tuần/tháng), PhysicalCards.  "
  "<b>Giá:</b> FareZones, FareGroups, TimeBands, FarePolicies (đều có ngày hiệu lực).  "
  "<b>Mạng lưới:</b> Routes, Stops, RouteStops.  "
  "<b>Vận hành:</b> Shifts, ScanLogs (phương thức QR/NFC/CCCD/tiền mặt/thủ công, giá đã trừ, quy tắc áp dụng), Blacklist.")
note("Số dư ví bằng tổng các giao dịch trong sổ cái, không cộng trừ trực tiếp, để đối soát và truy vết được.")

# ---------------------------------------------------------------- 7
h1("7. Phạm vi thực hiện")
table([
    ["Mức", "Tính năng", "Cách thể hiện"],
    ["Cốt lõi (code và demo)", "Soát vé Online/Offline, chống dùng trùng, QR động, đồng bộ và ghi nợ, sổ cái",
     "Demo trực tiếp: tắt mạng POS vẫn soát vé, bật lại thì tự đồng bộ và ghi nợ"],
    ["Nên làm", "Giá theo vùng và khung giờ, vé ngày/tuần/tháng, giá trần, chuyển tuyến, thẻ NFC cho người cao tuổi",
     "Chạy ở backend, demo bằng các tình huống mẫu"],
    ["Đặc tả", "Độ đông thời gian thực, eKYC, khiếu nại, tự động nạp", "Sơ đồ và mô tả trong báo cáo"],
], [36, 74, 60], bold_first_col=True)
callout("<b>Điểm nhấn:</b> \"Soát vé không cần mạng mà vẫn chống gian lận\": giải quyết vấn đề thật, "
        "có chiều sâu kỹ thuật và demo được tại chỗ.")

# ---------------------------------------------------------------- 8
h1("8. Tài liệu tham khảo")
refs = [
    "VnEconomy – TP. Hồ Chí Minh triển khai thanh toán không tiếp xúc trên xe buýt. vneconomy.vn",
    "VnEconomy – TP.HCM triển khai vé điện tử và thanh toán liên thông cho giao thông công cộng. vneconomy.vn",
    "Tuổi Trẻ – TP.HCM không in vé giấy trên 16 tuyến xe buýt (11/3/2026). tuoitre.vn",
    "SGGP – TPHCM thí điểm không in vé giấy 16 tuyến xe buýt. sggp.org.vn",
    "Tiền Phong – TPHCM miễn phí vé xe buýt cho người dân trong năm 2027. tienphong.vn",
    "Báo Văn Hóa – TP.HCM tính miễn vé xe buýt thêm một năm, lên xe vẫn cần xác thực. baovanhoa.vn",
    "INIT – Account-Based Ticketing whitepaper. initse.com",
    "Cubic – Account-Based Ticketing. cubic.com",
    "Vix Technology – What is Account-Based Ticketing. vixtechnology.com",
    "OpenStreetMap contributors – dữ liệu tuyến và trạm xe buýt (ODbL). openstreetmap.org",
]
for i, r in enumerate(refs, 1):
    story.append(Paragraph(f"[{i}] {r}", S["bullet"]))


def on_page(canvas, doc):
    if doc.page == 1:
        return
    canvas.saveState()
    canvas.setFont("Body", 7.5)
    canvas.setFillColor(MUTED)
    canvas.drawString(20 * mm, 12 * mm, "TicketBus – Tài liệu đề xuất")
    canvas.drawRightString(190 * mm, 12 * mm, f"Trang {doc.page}")
    canvas.setStrokeColor(LINE)
    canvas.line(20 * mm, 15 * mm, 190 * mm, 15 * mm)
    canvas.restoreState()


doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                        topMargin=18 * mm, bottomMargin=20 * mm,
                        title="TicketBus – Tài liệu đề xuất", author="Nhóm TicketBus")
doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
print(f"Wrote {OUT}")
