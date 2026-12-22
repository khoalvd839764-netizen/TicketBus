"""Dựng tài nguyên đối chiếu từ Figma: ảnh và số đo từng khung vào docs/07-ui-ux/figma/.

Đầu vào: PDF xuất từ từng khu (section) trên Figma, tên file theo cột "pdf" của docs/07-ui-ux/figma/khung.json.
Chạy:    pip install pymupdf pillow
         python3 docs/src/build_figma_ref.py <thư mục chứa PDF>

Khung mới trên Figma: thêm vào khung.json (id, name, x, y trong khu, gói) rồi chạy lại.
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/07-ui-ux/figma"
MANIFEST = OUT / "khung.json"
MARGIN = 40  # Figma chừa 40px quanh khu khi xuất PDF


def hexa(color):
    return "#" + "".join(f"{round(c * 255):02X}" for c in color[:3])


TOKENS = json.loads((ROOT / "docs/07-ui-ux/tokens.json").read_text(encoding="utf-8"))
PALETTE = sorted({v for v in TOKENS["mau"].values()} | {c for pair in TOKENS["nhan"].values() for c in pair.values()})


def rgb(value):
    return tuple(int(value[i:i + 2], 16) for i in (1, 3, 5))


def snap(color):
    """Đưa về màu trong tokens khi chỉ lệch do khử răng cưa."""
    near = min(PALETTE, key=lambda h: sum(abs(a - b) for a, b in zip(rgb(h), color)))
    return near if sum(abs(a - b) for a, b in zip(rgb(near), color)) <= 18 else hexa([c / 255 for c in color])


def text_color(image, zoom, box, clip):
    """Màu chữ: màu xuất hiện nhiều mà khác nền nhất trong vùng chữ."""
    area = image.crop((int((box.x0 - clip.x0) * zoom), int((box.y0 - clip.y0) * zoom),
                       int((box.x1 - clip.x0) * zoom) + 1, int((box.y1 - clip.y0) * zoom) + 1))
    colors = area.getcolors(1 << 24) or []
    if not colors:
        return "?"
    back = max(colors)[1]
    total = sum(n for n, _ in colors)
    common = [(n, c) for n, c in colors if n >= max(2, total * 0.004)]
    return snap(max(common or colors, key=lambda e: sum(abs(a - b) for a, b in zip(e[1], back)))[1])


def join_spans(spans):
    """PDF của Figma cắt một dòng chữ thành nhiều mẩu; ghép các mẩu cùng dòng, cùng cỡ, sát nhau."""
    lines = []
    for box, size, text in sorted(spans, key=lambda s: s[0].x0):
        middle = (box.y0 + box.y1) / 2
        for line in lines:
            gap = box.x0 - line["box"].x1
            if abs(line["size"] - size) < 0.6 and abs(line["middle"] - middle) < size * 0.35 and -size * 0.3 < gap < size * 0.6:
                space = " " if gap > size * 0.16 and not line["text"].endswith(" ") and not text.startswith(" ") else ""
                line["text"] += space + text
                line["box"] |= box
                break
        else:
            lines.append({"box": pymupdf.Rect(box), "size": size, "middle": middle, "text": text})
    return lines


def measure(frame, clip, spans, drawings, image, zoom):
    texts, shapes, outlines = [], [], set()
    for t in join_spans(spans):
        box, color = t["box"], None
        # Figma vẽ thêm nét chữ của cả dòng dưới dạng hình tô; lấy màu từ đó, không có mới dò trên ảnh
        for i, d in enumerate(drawings):
            r = d["rect"]
            if d.get("fill") and i not in outlines and abs(r.x0 - box.x0) < 5 and abs(r.width - box.width) < 8 + box.width * 0.06 \
                    and box.y0 - 3 < (r.y0 + r.y1) / 2 < box.y1 + 3 and r.height < box.height * 1.2 and not (r.height < 3):
                color = snap([round(c * 255) for c in d["fill"][:3]])
                outlines.add(i)
                break
        texts.append((round(box.y0 - clip.y0), round(box.x0 - clip.x0), round(box.width), round(t["size"], 1),
                      color or text_color(image, zoom, box, clip), " ".join(t["text"].split())))
    for i, d in enumerate(drawings):
        r = d["rect"]
        # bỏ nét chữ nhiều dòng và lớp bóng đổ màu đen
        if i in outlines or d.get("fill") and max(d["fill"][:3]) < 0.02 or len(d["items"]) > 40:
            continue
        if min(r.width, r.height) < 1 and max(r.width, r.height) < 40 or max(r.width, r.height) < 16 \
                or r.width >= frame["w"] - 1 and r.height >= frame["h"] - 1:
            continue
        fill = snap([round(c * 255) for c in d["fill"][:3]]) if d.get("fill") else ""
        stroke = f"{snap([round(c * 255) for c in d['color'][:3]])} {round(d['width'] or 0, 1)}px" if d.get("color") and "s" in d["type"] else ""
        if not fill and not stroke:
            continue
        opacity = d.get("fill_opacity")
        if fill and opacity is not None and opacity < 0.99:
            fill += f" {round(opacity * 100)}%"
        curves = [it for it in d["items"] if it[0] == "c"]
        radius = round(max(abs(it[1].x - it[4].x) for it in curves)) if curves and len(d["items"]) <= 9 else ""
        shapes.append((round(r.y0 - clip.y0), round(r.x0 - clip.x0), round(r.width), round(r.height), fill, stroke, radius))
    lines = [f"# {frame['name']} · {frame['w']}×{frame['h']}", "",
             "Đơn vị px của Figma, tính từ góc trên trái khung. Độ đậm chữ, chuyển màu và ảnh nền xem trên file ảnh.", "",
             "## Chữ", "y | x | rộng | cỡ | màu | nội dung"]
    lines += [" | ".join(map(str, row)) for row in sorted(texts)]
    lines += ["", "## Hình khối (thẻ, nút, ô nhập, đường kẻ)", "y | x | rộng | cao | nền | viền | bo góc"]
    lines += [" | ".join(str(v) if v != "" else "-" for v in row) for row in sorted(set(shapes), key=lambda r: (r[0], r[1], -r[2]))[:90]]
    return "\n".join(lines) + "\n"


def build(job):
    pdf, frames = job
    page = pymupdf.open(pdf)[0]
    spans = [(pymupdf.Rect(s["bbox"]), s["size"], s["text"])
             for b in page.get_text("dict")["blocks"] for line in b.get("lines", []) for s in line["spans"] if s["text"].strip()]
    drawings = page.get_drawings()
    display = page.get_displaylist()
    for f in frames:
        clip = pymupdf.Rect(f["x"] + MARGIN, f["y"] + MARGIN, f["x"] + MARGIN + f["w"], f["y"] + MARGIN + f["h"])
        folder = OUT / f["app"]
        folder.mkdir(exist_ok=True)
        zoom = 2 if f["w"] < 1000 else 1.25
        pix = display.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip)
        image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        image.save(folder / f"{f['code']}.webp", quality=88, method=4)
        inside = lambda r: clip.contains(pymupdf.Point((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2))  # noqa: E731
        (folder / f"{f['code']}.txt").write_text(
            measure(f, clip, [s for s in spans if inside(s[0])], [d for d in drawings if inside(d["rect"])], image, zoom), encoding="utf-8")
    return pdf.name, len(frames)


def main():
    source = Path(sys.argv[1])
    frames = json.loads(MANIFEST.read_text(encoding="utf-8"))["frames"]
    only = set(sys.argv[2:])
    jobs = [(source / f"{pdf}.pdf", [f for f in frames if f["pdf"] == pdf])
            for pdf in sorted({f["pdf"] for f in frames}) if not only or pdf in only]
    missing = [str(p) for p, _ in jobs if not p.exists()]
    if missing:
        sys.exit("Thiếu PDF: " + ", ".join(missing))
    with ProcessPoolExecutor(max_workers=4) as pool:
        for name, count in pool.map(build, jobs):
            print(f"{name}: {count} khung")


if __name__ == "__main__":
    main()
