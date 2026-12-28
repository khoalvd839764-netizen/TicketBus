"""Dựng hai PDF ở docs/: TicketBus-Tong-quan-nhom, TicketBus-Man-hinh, từ index.html trong docs/src/."""
import subprocess
import tempfile
from pathlib import Path

from build_de_xuat_2026_12_22 import find_chrome

ROOT = Path(__file__).resolve().parents[2]
PDFS = {"tong-quan-nhom": "TicketBus-Tong-quan-nhom.pdf", "man-hinh-bao-cao": "TicketBus-Man-hinh.pdf"}
FONT = ROOT / "node_modules/@expo-google-fonts/be-vietnam-pro"

faces = "".join(
    f'@font-face{{font-family:"Be Vietnam Pro";font-weight:{w};src:url("{(FONT / n / f"BeVietnamPro_{n}.ttf").as_uri()}")}}'
    for w, n in ((400, "400Regular"), (700, "700Bold")))
for folder, name in PDFS.items():
    base = ROOT / "docs/src" / folder
    out = ROOT / "docs" / name
    html = (base / "index.html").read_text(encoding="utf-8").replace("/*FONTS*/", faces)
    html = html.replace("LOGO", (ROOT / "docs/07-ui-ux/logo/logo-chinh-512.png").as_uri())
    html = html.replace("<head>", f'<head><base href="{base.as_uri()}/">', 1)
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "index.html"
        src.write_text(html, encoding="utf-8")
        subprocess.run([find_chrome(), "--headless", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files",
                        f"--user-data-dir={tmp}/profile", f"--print-to-pdf={out}", src.as_uri()],
                       check=True, stderr=subprocess.DEVNULL, timeout=100)
    print(out)
