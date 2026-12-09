"""Render a 1200x630 share image for every content page that has cover art.

Usage: python3 scripts/make_og_covers.py   (from the project root; needs google-chrome and Pillow)
Writes assets/og/pages/<slug>.jpg, then re-run build_guides.py so pages point at them.
"""
import html
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build_guides  # noqa: E402
import covers  # noqa: E402

OUT = ROOT / "assets" / "og" / "pages"
CHROME = os.environ.get("CHROME", "google-chrome")

PAGE = """<!doctype html><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Caveat:wght@400..700&family=DM+Serif+Display:ital@0;1&family=Space+Mono:wght@400;700&family=Manrope:wght@500;700&display=swap" rel="stylesheet">
<style>
*{{box-sizing:border-box}}
body{{margin:0;width:1200px;height:630px;overflow:hidden;background:#f3ecdf;font-family:Manrope,sans-serif;color:#14110f;
  display:grid;grid-template-columns:600px 1fr;align-items:center;gap:40px;padding:0 64px}}
.eyebrow{{font:700 17px 'Space Mono',monospace;letter-spacing:.18em;text-transform:uppercase;color:#a88411;margin:0 0 22px}}
h1{{font:400 {size}px/1.05 'DM Serif Display',serif;margin:0 0 30px;letter-spacing:-.01em}}
h1 em{{color:#8f2d1f}}
.by{{font:600 20px Manrope,sans-serif;color:#4f463d}}
.brand{{position:absolute;left:64px;top:48px;font:800 30px Manrope,sans-serif;letter-spacing:-.02em}}
.brand span{{color:#8f2d1f}}
.art{{position:relative;transform:rotate(2deg)}}
.art svg{{display:block;width:100%;height:auto;border:1px solid #14110f22;border-radius:8px;box-shadow:12px 14px 0 #14110f12}}
.art:before{{content:"";position:absolute;top:-16px;left:50%;width:130px;height:32px;transform:translateX(-50%) rotate(-4deg);
  background:#c5a02859;border:1px solid #a8841140;z-index:1}}
.url{{position:absolute;left:64px;bottom:44px;font:700 16px 'Space Mono',monospace;letter-spacing:.12em;color:#8e877d}}
</style>
{defs}
<div class="brand">Ace<span>IIIT</span></div>
<div><p class="eyebrow">{eyebrow}</p><h1>{h1}</h1><p class="by">By IIIT Hyderabad students who cleared UGEE</p></div>
<div class="art">{art}</div>
<div class="url">ACEIIIT.IN{path}</div>
"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        for page, src in build_guides.all_sources():
            if not covers.has_cover(page["path"]):
                continue
            slug = page["path"].strip("/").replace("/", "-")
            h1 = src["h1"]
            size = 64 if len(h1) < 40 else 54 if len(h1) < 60 else 46
            doc = PAGE.format(defs=covers.DEFS, eyebrow=html.escape(page["eyebrow"] or page["parent"][0]),
                              h1=build_guides.h1_html(h1, page["accent"]), size=size,
                              art=covers.cover(page["path"]), path=html.escape(page["path"].upper()))
            f = tmp / (slug + ".html")
            f.write_text(doc, encoding="utf-8")
            png = tmp / (slug + ".png")
            subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
                            "--user-data-dir=" + str(tmp / "profile"), "--virtual-time-budget=4000",
                            "--window-size=1200,630", "--screenshot=" + str(png), f.as_uri()],
                           check=True, capture_output=True)
            Image.open(png).convert("RGB").save(OUT / (slug + ".jpg"), quality=86, optimize=True, progressive=True)
            print("og", slug)


if __name__ == "__main__":
    main()
