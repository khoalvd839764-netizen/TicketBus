"""Vẽ sơ đồ Use Case (SVG, PNG) và xuất bản PlantUML từ cùng một nguồn dữ liệu.

Chạy từ gốc repo: python3 docs/src/build_usecase.py   (cần rsvg-convert để ra PNG)
Sửa sơ đồ: sửa D bên dưới rồi chạy lại, không sửa tay các file sinh ra.
"""
import math, os, re, subprocess
from html import escape

OUT = "docs/diagrams/usecase"
RX, RY = 122, 32
X1, X2, X3 = 400, 740, 1080          # ba cột use case
ROW = 86

UC = {
 1:"Tra cứu tuyến, trạm, giá vé", 2:"Đăng ký tài khoản", 3:"Đăng nhập", 4:"Nạp tiền vào ví", 5:"Mua vé ngày, tuần, tháng",
 6:"Hiện mã QR lên xe", 7:"Xác nhận xuống xe", 8:"Xem lịch sử chuyến và ví", 9:"Quản lý thẻ NFC", 10:"Quản lý mã QR của con",
 11:"Nộp hồ sơ ưu đãi", 12:"Gửi khiếu nại", 13:"Xem thông báo", 14:"Mở ca soát vé", 15:"Bắt đầu, kết thúc chuyến",
 16:"Soát vé", 17:"Soát vé khi mất mạng", 18:"Đồng bộ lượt đã ghi", 19:"Kết ca soát vé", 20:"Bán vé lẻ",
 21:"Thêm trẻ em đi cùng", 22:"Mở, kết ca quầy", 23:"Tra cứu khách", 24:"Làm thẻ mới", 25:"Đổi, trả, khóa thẻ",
 26:"Nạp tiền mặt", 27:"Nhận hồ sơ ưu đãi", 28:"Nhận bàn giao tiền ca", 29:"Xem lịch làm, lương tạm tính", 30:"Xin nghỉ",
 31:"Gửi yêu cầu hỗ trợ", 32:"Quản lý xe", 33:"Phân ca", 34:"Điều độ trong ngày", 35:"Duyệt đơn nghỉ",
 36:"Đối soát ca, xử lý lệch tiền", 37:"Đặt đơn giá lương", 38:"Khóa, thu hồi khẩn cấp", 39:"Quản lý nhân viên", 40:"Quản lý thiết bị, phiên",
 41:"Xử lý yêu cầu hỗ trợ", 42:"Quản lý đơn vị vận tải", 43:"Soạn thay đổi tuyến, giá, chính sách", 44:"Đặt lịch chạy", 45:"Duyệt hồ sơ ưu đãi",
 46:"Xử lý khiếu nại", 47:"Xử lý thẻ chặn, nợ, lượt nghi vấn", 48:"Duyệt thay đổi", 49:"Quản lý tài khoản quản lý", 50:"Xem nhật ký thay đổi",
 51:"Xem, xuất báo cáo", 52:"Tính giá và trừ ví", 53:"Xác thực OTP", 54:"Xác thực danh tính", 55:"Trả nợ", 56:"Báo mất thẻ", 57:"Xếp người thay", 58:"Ghi lượt miễn vé",
 59:"Tìm địa điểm, gợi ý tuyến", 60:"Báo xe tới đón", 61:"Gửi phản ánh dịch vụ", 62:"Báo khẩn cấp (SOS)", 63:"Xử lý báo động SOS",
 64:"Trả lời phản ánh dịch vụ", 65:"Ghi nhận nộp tiền ngân hàng", 66:"Xác minh việc từ khiếu nại", 67:"Duyệt, thu hồi xác thực CCCD", 68:"Nhận báo khách xuống, khách chờ",
}
# mỗi sơ đồ: actors {tên: (bên, hàng)}, ucs {mã: (cột, hàng)}, assoc, inc (gốc→được gọi), ext (mở rộng→gốc), gen (con→cha)
D = [
 dict(f="uc0-tong-quat", t="Use Case tổng quát", names={
   "a":"Tra cứu tuyến, giá vé","b":"Đăng ký, đăng nhập","c":"Quản lý ví, vé kỳ, thẻ","d":"Đi xe","e":"Khiếu nại, hồ sơ ưu đãi",
   "f":"Soát vé, bán vé lẻ","g":"Quản lý ca, đối soát tiền","h":"Phục vụ khách tại quầy","i":"Lịch làm, lương, xin nghỉ","j":"Quản lý nhân viên, thiết bị, hỗ trợ",
   "k":"Quản lý đơn vị vận tải","l":"Quản lý tuyến, giá, lịch chạy","m":"Duyệt thay đổi","n":"Quản lý tài khoản, nhật ký","o":"Báo cáo","p":"Phân ca, điều độ, xe","q":"Xử lý khiếu nại, ưu đãi, thẻ"},
   actors={"Khách vãng lai":("L",0.4),"Khách hàng":("L",2.6),"Nhân viên xe":("L",5),"Thu ngân":("L",7),"IT đơn vị":("L",9),
           "Dịch vụ định danh":("R",0),"Cổng thanh toán":("R",1.3),"Quản lý Trung tâm":("R",2.8),"Trung tâm Khai thác":("R",4.5),"Trung tâm Vé, khách hàng":("R",6),"Admin":("R",7.8),"Quản lý đơn vị":("R",9.4)},
   ucs={"a":(1,0),"b":(1,1),"c":(1,2),"d":(1,3),"e":(1,4),"f":(1,5),"g":(1,6),"h":(1,7),"i":(1,8),"j":(1,9),
        "o":(3,2.8),"k":(3,4),"l":(3,5),"q":(3,6),"m":(3,7),"n":(3,8),"p":(3,9)},
   assoc=[("Khách vãng lai","a"),("Khách vãng lai","b"),("Khách hàng","c"),("Khách hàng","d"),("Khách hàng","e"),("Nhân viên xe","f"),("Nhân viên xe","g"),("Thu ngân","g"),("Thu ngân","h"),("Thu ngân","i"),("Nhân viên xe","i"),("IT đơn vị","j"),
          ("Dịch vụ định danh","b"),("Cổng thanh toán","c"),("Trung tâm Khai thác","k"),("Trung tâm Khai thác","l"),("Trung tâm Vé, khách hàng","q"),("Quản lý Trung tâm","o"),("Admin","m"),("Admin","n"),("Admin","o"),("Quản lý đơn vị","o"),("Quản lý đơn vị","p")],
   gen=[("Khách hàng","Khách vãng lai"),("Trung tâm Khai thác","Quản lý Trung tâm"),("Trung tâm Vé, khách hàng","Quản lý Trung tâm")]),
 dict(f="uc1-khach-hang", t="Khách vãng lai và Khách hàng (App Hành khách)",
   actors={"Khách vãng lai":("L",0.8),"Khách hàng":("L",8),"Dịch vụ định danh":("R",2),"Cổng thanh toán":("R",4)},
   ucs={1:(1,0),59:(1,1),2:(1,2),53:(2,1.45),54:(2,2.45),3:(1,3),4:(1,4),55:(2,4.75),5:(1,5),6:(1,6),60:(1,7),7:(1,8),8:(1,9),12:(2,9),9:(1,10),56:(2,10),10:(1,11),11:(1,12),61:(1,13),13:(1,14)},
   assoc=[("Khách vãng lai",1),("Khách vãng lai",59),("Khách vãng lai",2)]+[("Khách hàng",u) for u in (3,4,5,6,60,7,8,9,10,11,61,13)]+[("Dịch vụ định danh",54),("Cổng thanh toán",4)],
   inc=[(2,53),(3,53)], ext=[(54,2),(55,4),(12,8),(56,9)], gen=[("Khách hàng","Khách vãng lai")]),
 dict(f="uc2-nhan-vien-xe", t="Nhân viên xe (App Soát vé)",
   actors={"Nhân viên xe":("L",3)},
   ucs={14:(1,0),15:(1,1),16:(1,2.4),52:(2,1.4),17:(2,2.4),21:(2,3.4),20:(1,4),58:(1,5),68:(1,6),62:(1,7),19:(1,8),18:(2,8)},
   assoc=[("Nhân viên xe",u) for u in (14,15,16,20,58,68,62,19)], inc=[(16,52),(19,18)], ext=[(17,16),(21,16)],
   note="Khách đưa QR, thẻ hoặc CCCD cho nhân viên xe, không thao tác trên App Soát vé nên không nối vào sơ đồ này."),
 dict(f="uc3-thu-ngan", t="Thu ngân (App Quầy)",
   actors={"Thu ngân":("L",3.1),"Khách hàng":("R",1)},
   ucs={22:(1,0),24:(1,1),53:(2,1),26:(1,2),25:(1,3),27:(1,4),12:(1,5),23:(2,3.2),28:(1,6.2)},
   assoc=[("Thu ngân",u) for u in (22,24,26,25,27,12,28)]+[("Khách hàng",53)], inc=[(24,53),(26,23),(25,23),(27,23),(12,23)], ext=[]),
 dict(f="uc4-app-nhan-vien", t="Nhân viên xe và Thu ngân (App Nhân viên)",
   actors={"Nhân viên":("L",1),"Nhân viên xe":("L",3.1),"Thu ngân":("L",4.9),"Quản lý đơn vị":("R",1),"IT đơn vị":("R",2.6)},
   ucs={29:(1,0),30:(1,1),31:(1,2.2),35:(2,1),41:(2,2.6)},
   assoc=[("Nhân viên",29),("Nhân viên",30),("Nhân viên",31),("Quản lý đơn vị",35),("IT đơn vị",41)],
   gen=[("Nhân viên xe","Nhân viên"),("Thu ngân","Nhân viên")],
   note="Đơn nghỉ và yêu cầu nằm chờ; người khác xử lý sau bằng UC35, UC41."),
 dict(f="uc5-don-vi", t="Quản lý đơn vị và IT đơn vị (Web Admin)",
   actors={"Quản lý đơn vị":("L",5),"IT đơn vị":("L",12)},
   ucs={32:(1,0),33:(1,1),34:(1,2),57:(2,2.5),35:(1,3),36:(1,4),65:(1,5),37:(1,6),38:(1,7),63:(1,8),64:(1,9),51:(1,10),39:(1,11),40:(1,12),41:(1,13)},
   assoc=[("Quản lý đơn vị",u) for u in (32,33,34,35,36,65,37,38,63,64,51)]+[("IT đơn vị",u) for u in (39,40,41)], ext=[(57,34),(57,35)],
   note="Quản lý đơn vị gửi yêu cầu hỗ trợ (UC31) giống nhân viên, không vẽ lại ở đây."),
 dict(f="uc6-trung-tam", t="Quản lý Trung tâm và Admin (Web Admin)",
   actors={"Quản lý Trung tâm":("L",0),"Trung tâm Khai thác":("L",3.6),"Trung tâm Vé, khách hàng":("L",7.6),"Admin":("R",4)},
   ucs={51:(2,0),63:(1,0.9),42:(1,2.1),43:(1,3.1),44:(1,4.1),66:(1,5.1),45:(1,6.1),67:(1,7.1),46:(1,8.1),47:(1,9.1),48:(2,2.8),49:(2,4),50:(2,5.2)},
   assoc=[("Trung tâm Khai thác",u) for u in (42,43,44,66)]+[("Trung tâm Vé, khách hàng",u) for u in (45,67,46,47)]+[("Quản lý Trung tâm",51),("Quản lý Trung tâm",63)]+[("Admin",u) for u in (48,49,50,51)],
   gen=[("Trung tâm Khai thác","Quản lý Trung tâm"),("Trung tâm Vé, khách hàng","Quản lý Trung tâm")],
   note="Thay đổi do UC42, UC43 soạn và khoản hoàn vượt ngưỡng ở UC46 nằm chờ, Admin xử lý sau bằng UC48."),
]
CX = {1:X1,2:X2,3:X3}

def wrap(s, n=24):
    """Ngắt tối đa hai dòng, chọn chỗ ngắt cho hai dòng dài gần bằng nhau."""
    w = s.split()
    if len(s) <= n or len(w) < 2: return [s]
    i = min(range(1, len(w)), key=lambda k: abs(len(" ".join(w[:k]))-len(" ".join(w[k:]))))
    return [" ".join(w[:i]), " ".join(w[i:])]
def edge(cx, cy, tx, ty, rx=RX, ry=RY):
    a, b = tx-cx, ty-cy; k = 1/math.sqrt((a/rx)**2+(b/ry)**2); return cx+a*k, cy+b*k
def hits(p, q, c):
    n = 60
    return any(((p[0]+(q[0]-p[0])*i/n-c[0])/(RX+4))**2+((p[1]+(q[1]-p[1])*i/n-c[1])/(RY+4))**2 < 1 for i in range(1, n))

def draw(d):
    names = d.get("names") or {k: UC[k] for k in d["ucs"]}
    maxr = max([r for _, r in d["ucs"].values()]+[r+.4 for _, r in d["actors"].values()])
    cols = max(c for c, _ in d["ucs"].values()); right = CX[cols]+RX+50
    hasR = any(s == "R" for s, _ in d["actors"].values())
    W = right+(220 if hasR else 40); top = 130; H = int(top+maxr*ROW+RY+60+(30 if d.get("note") else 0))
    pos = {k: (CX[c], top+r*ROW) for k, (c, r) in d["ucs"].items()}
    act = {n: (90 if s == "L" else W-90, top+r*ROW) for n, (s, r) in d["actors"].items()}
    o, warn = [], []
    def line(p, q, dash=False, m=""): o.append(f'<line x1="{p[0]:.1f}" y1="{p[1]:.1f}" x2="{q[0]:.1f}" y2="{q[1]:.1f}" stroke="#13241B" stroke-width="1.3"{" stroke-dasharray=\"6 4\"" if dash else ""}{m}/>')
    box = X1-RX-40
    o.append(f'<rect x="{box}" y="56" width="{right-box}" height="{H-56-(50 if d.get("note") else 20)}" fill="#F8FBF7" stroke="#075B3C" stroke-width="1.6"/>')
    o.append(f'<text x="{(box+right)/2}" y="82" text-anchor="middle" font-size="17" font-weight="700" fill="#075B3C">Hệ thống TicketBus</text>')
    def chk(p, q, skip, lab):
        for k, c in pos.items():
            if k not in skip and hits(p, q, c): warn.append(f"{d['f']}: {lab} đè lên {names[k]}")
    for a, u in d["assoc"]:
        s = d["actors"][a][0]; p = (act[a][0]+(48 if s == "L" else -48), act[a][1]); q = (pos[u][0]+(-RX if s == "L" else RX), pos[u][1]); line(p, q); chk(p, q, {u}, f"{a}–{names[u]}")
    for kind, rel in (("include", d.get("inc", [])), ("extend", d.get("ext", []))):
        for a, b in rel:
            p, q = edge(*pos[a], *pos[b]), edge(*pos[b], *pos[a]); line(p, q, True, ' marker-end="url(#mo)"'); chk(p, q, {a, b}, f"{kind} {names[a]}→{names[b]}")
            k = .3 if kind == "include" else .5; mx, my = p[0]+(q[0]-p[0])*k, p[1]+(q[1]-p[1])*k
            o.append(f'<text x="{mx:.1f}" y="{my-5:.1f}" text-anchor="middle" font-size="12" font-style="italic" fill="#13241B" stroke="#F8FBF7" stroke-width="4" paint-order="stroke">«{kind}»</text>')
    for a, b in d.get("gen", []):
        (x, y0), (x2, y1) = act[a], act[b]
        siblings = [g for g, h in d["gen"] if h == b]; off = 0 if len(siblings) == 1 else (-46 if a == siblings[-1] else 0)
        if off: o.append(f'<path d="M{x-24} {y0-10} H{x+off-14} V{y1+10} H{x-30}" fill="none" stroke="#13241B" stroke-width="1.3" marker-end="url(#ke)"/>')
        else: line((x, y0-46), (x2, y1+(66 if len(wrap(b, 12)) == 1 else 76)), m=' marker-end="url(#ke)"')
    for k, (x, y) in pos.items():
        o.append(f'<ellipse cx="{x}" cy="{y:.1f}" rx="{RX}" ry="{RY}" fill="#FFFFFF" stroke="#13241B" stroke-width="1.4"/>')
        L = wrap(names[k]); code = f"UC{k:02d}" if isinstance(k, int) else None
        rows = ([code] if code else [])+L; h = 15; y0 = y-(len(rows)-1)*h/2+4.5
        for i, t in enumerate(rows):
            c = code and i == 0
            o.append(f'<text x="{x}" y="{y0+i*h:.1f}" text-anchor="middle" font-size="{11 if c else 13.5}" fill="{"#4D5F55" if c else "#13241B"}">{escape(t)}</text>')
    for n, (x, y) in act.items():
        ext = n in ("Cổng thanh toán", "Dịch vụ định danh")
        o.append(f'<g fill="none" stroke="#13241B" stroke-width="1.7"><circle cx="{x}" cy="{y-28:.1f}" r="10" fill="#fff"/><path d="M{x} {y-18:.1f}V{y+8:.1f}M{x-17} {y-8:.1f}H{x+17}M{x} {y+8:.1f}L{x-13} {y+28:.1f}M{x} {y+8:.1f}L{x+13} {y+28:.1f}"/></g>')
        nl = wrap(n, 12)
        for i, t in enumerate(nl): o.append(f'<text x="{x}" y="{y+45+i*16:.1f}" text-anchor="middle" font-size="14" font-weight="700" fill="#13241B">{escape(t)}</text>')
        if ext: o.append(f'<text x="{x}" y="{y+45+len(nl)*16:.1f}" text-anchor="middle" font-size="12" fill="#4D5F55">«hệ thống ngoài»</text>')
    if d.get("note"): o.append(f'<text x="{box}" y="{H-18}" font-size="13" fill="#4D5F55">{escape(d["note"])}</text>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="\'Be Vietnam Pro\',\'Noto Sans\',\'DejaVu Sans\',sans-serif">'
      '<defs><marker id="mo" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto"><path d="M1 1L11 6L1 11" fill="none" stroke="#13241B" stroke-width="1.4"/></marker>'
      '<marker id="ke" viewBox="0 0 14 14" refX="13" refY="7" markerWidth="13" markerHeight="13" orient="auto"><path d="M1 1L13 7L1 13Z" fill="#fff" stroke="#13241B" stroke-width="1.3"/></marker></defs>'
      f'<rect width="{W}" height="{H}" fill="#fff"/><text x="{W/2}" y="34" text-anchor="middle" font-size="21" font-weight="700" fill="#13241B">{escape(d["t"])}</text>'+"".join(o)+'</svg>')
    open(f"{OUT}/{d['f']}.svg", "w", encoding="utf-8").write(svg)
    subprocess.run(["rsvg-convert", "-z", "1.6", "-o", f"{OUT}/{d['f']}.png", f"{OUT}/{d['f']}.svg"], check=True)
    ida = {n: f"A{i}" for i, n in enumerate(d["actors"])}; idu = {k: (f"UC{k:02d}" if isinstance(k, int) else f"G{k}") for k in d["ucs"]}
    pu = ["@startuml", f"title {d['t']}", "left to right direction"]+[f'actor "{n}" as {i}' for n, i in ida.items()]+['rectangle "Hệ thống TicketBus" {']+[f'  usecase "{names[k]}" as {i}' for k, i in idu.items()]+["}"]
    pu += [f"{ida[a]} -- {idu[u]}" for a, u in d["assoc"]]+[f"{idu[a]} ..> {idu[b]} : <<include>>" for a, b in d.get("inc", [])]+[f"{idu[a]} ..> {idu[b]} : <<extend>>" for a, b in d.get("ext", [])]+[f"{ida[a]} --|> {ida[b]}" for a, b in d.get("gen", [])]+["@enduml", ""]
    open(f"{OUT}/{d['f']}.puml", "w", encoding="utf-8").write("\n".join(pu))
    return warn

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    w = [x for d in D for x in draw(d)]
    print("\n".join(w) or "Không có đường nối nào đè lên use case khác")
    used = {k for d in D for k in d["ucs"] if isinstance(k, int)}; print("Use case chưa vẽ:", sorted(set(UC)-used))
