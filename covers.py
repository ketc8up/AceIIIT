"""Sketchbook cover art for AceIIIT content pages.

Every page gets one small illustration in the site's hand-drawn style (cream graph paper,
wobbly ink lines, red marker, Caveat handwriting, gold sticky notes). The art is inline SVG,
so it uses the page's own fonts. All covers share the defs from DEFS (grid, sketch filter),
which build_guides.py writes once per page.

cover(path) returns the <svg> for a site path such as "/guides/ugee-cutoff".
"""
import math
import random

INK = "#1d1a17"
RED = "#c4282c"
GOLD = "#c5a028"
STICKY = "#f0dc9c"
PAPER = "#fbf5ea"
SOFT = "#e9dfcc"
HAND = "Caveat, 'Comic Sans MS', cursive"
MONO = "'Space Mono', ui-monospace, monospace"
W, H = 480, 270

DEFS = ('<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>'
        '<pattern id="ace-grid" width="16" height="16" patternUnits="userSpaceOnUse">'
        '<path d="M16 0H0V16" fill="none" stroke="#1d1a17" stroke-opacity=".07" stroke-width="1"/></pattern>'
        '<filter id="ace-sketch" x="-5%" y="-5%" width="110%" height="110%">'
        '<feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="7" result="n"/>'
        '<feDisplacementMap in="SourceGraphic" in2="n" scale="3.2" xChannelSelector="R" yChannelSelector="G"/></filter>'
        '</defs></svg>')


# ------------------------------------------------------------------ primitives
def _a(**kw):
    out = []
    for k, v in kw.items():
        if v is None:
            continue
        out.append('{}="{}"'.format(k.rstrip("_").replace("_", "-"), v))
    return " ".join(out)


def line(x1, y1, x2, y2, c=INK, w=2.2, dash=None, op=None):
    return "<line {}/>".format(_a(x1=x1, y1=y1, x2=x2, y2=y2, stroke=c, stroke_width=w, stroke_linecap="round",
                                  stroke_dasharray=dash, stroke_opacity=op))


def path(d, c=INK, w=2.2, fill="none", dash=None, op=None, fop=None):
    return "<path {}/>".format(_a(d=d, stroke=c, stroke_width=w, fill=fill, stroke_linecap="round",
                                  stroke_linejoin="round", stroke_dasharray=dash, stroke_opacity=op, fill_opacity=fop))


def rect(x, y, w, h, fill=PAPER, c=INK, sw=2.2, r=4, rot=None, op=None):
    t = "rotate({} {} {})".format(rot, x + w / 2, y + h / 2) if rot else None
    return "<rect {}/>".format(_a(x=x, y=y, width=w, height=h, rx=r, fill=fill, stroke=c, stroke_width=sw,
                                  transform=t, fill_opacity=op))


def circ(cx, cy, r, fill="none", c=INK, sw=2.2, op=None):
    return "<circle {}/>".format(_a(cx=cx, cy=cy, r=r, fill=fill, stroke=c, stroke_width=sw, fill_opacity=op))


def text(x, y, s, size=22, c=INK, font=HAND, anchor="start", weight=None, rot=None, ls=None):
    t = "rotate({} {} {})".format(rot, x, y) if rot else None
    return "<text {}>{}</text>".format(_a(x=x, y=y, font_family=font, font_size=size, fill=c, text_anchor=anchor,
                                         font_weight=weight, transform=t, letter_spacing=ls), s)


def mono(x, y, s, size=11, c=INK, anchor="start", op=None):
    return '<text {}>{}</text>'.format(_a(x=x, y=y, font_family=MONO, font_size=size, fill=c, text_anchor=anchor,
                                           letter_spacing="1.5", fill_opacity=op), s)


def shadowed(x, y, w, h, fill=PAPER, rot=None, r=4):
    """A sheet of paper with a soft offset shadow, like the brand's stacked notes."""
    return rect(x + 5, y + 6, w, h, fill=INK, c="none", sw=0, r=r, rot=rot, op=".1") + rect(x, y, w, h, fill=fill, r=r, rot=rot)


def sticky(x, y, w, h, note, rot=-4, size=22):
    cx, cy = x + w / 2, y + h / 2
    lines = note.split("|")
    t = "".join(text(cx, cy - (len(lines) - 1) * size * 0.5 + i * size + size * 0.32, s, size=size, anchor="middle")
                for i, s in enumerate(lines))
    return '<g transform="rotate({} {} {})">{}{}{}</g>'.format(
        rot, cx, cy, rect(x + 4, y + 5, w, h, fill=INK, c="none", sw=0, r=2, op=".1"),
        rect(x, y, w, h, fill=STICKY, c=INK, sw=1.4, r=2), t)


def underline(x1, x2, y, c=RED, w=3):
    m = (x1 + x2) / 2
    return path("M{} {} Q{} {} {} {}".format(x1, y + 2, m, y - 4, x2, y), c=c, w=w)


def arrow(x1, y1, x2, y2, c=RED, w=2.4, bend=0):
    mx, my = (x1 + x2) / 2 + bend, (y1 + y2) / 2 - abs(bend) * 0.4
    ang = math.atan2(y2 - my, x2 - mx)
    hx1, hy1 = x2 - 10 * math.cos(ang - 0.5), y2 - 10 * math.sin(ang - 0.5)
    hx2, hy2 = x2 - 10 * math.cos(ang + 0.5), y2 - 10 * math.sin(ang + 0.5)
    return path("M{} {} Q{:.1f} {:.1f} {} {}".format(x1, y1, mx, my, x2, y2), c=c, w=w) + \
        path("M{:.1f} {:.1f} L{} {} L{:.1f} {:.1f}".format(hx1, hy1, x2, y2, hx2, hy2), c=c, w=w)


def tick(x, y, s=1.0, c=RED, w=3):
    return path("M{} {} l{} {} l{} {}".format(x, y, 6 * s, 7 * s, 13 * s, -16 * s), c=c, w=w)


def cross(x, y, s=10, c=RED, w=3):
    return path("M{} {} l{} {} M{} {} l{} {}".format(x - s, y - s, 2 * s, 2 * s, x + s, y - s, -2 * s, 2 * s), c=c, w=w)


def scribble_circle(cx, cy, rx, ry, c=RED, w=2.6):
    return path("M{} {} C{} {} {} {} {} {} C{} {} {} {} {} {}".format(
        cx - rx, cy + 2, cx - rx, cy - ry * 1.3, cx + rx * 1.1, cy - ry * 1.2, cx + rx, cy + 2,
        cx + rx * 0.9, cy + ry * 1.25, cx - rx * 1.15, cy + ry * 1.1, cx - rx * 0.8, cy - ry * 0.7), c=c, w=w)


def text_lines(x, y, w, n, gap=13, c=INK, op=".35", rng=None):
    rng = rng or random.Random(1)
    return "".join(line(x, y + i * gap, x + w * rng.uniform(0.55, 1.0), y + i * gap, c=c, w=2, op=op) for i in range(n))


def bubble(x, y, w, h, tail="left", fill=PAPER):
    tx = x + 26 if tail == "left" else x + w - 26
    d = tx - 4 if tail == "left" else tx + 4
    tip = tx - 14 if tail == "left" else tx + 14
    return (rect(x + 4, y + 5, w, h, fill=INK, c="none", sw=0, r=16, op=".1") + rect(x, y, w, h, fill=fill, r=16) +
            path("M{} {} L{} {} L{} {}".format(d, y + h - 1, tip, y + h + 16, d + (12 if tail == "left" else -12), y + h - 1),
                 fill=fill))


# ------------------------------------------------------------------ motifs
# Each motif returns SVG body markup for a 480x270 canvas.
def m_exam_pattern(r):
    x0, px = 70, 1.9  # 1.9px per minute
    o = shadowed(x0, 70, 60 * px, 48, fill=STICKY) + mono(x0 + 12, 99, "SUPR", 13)
    o += text(x0 + 60 * px + 14, 101, "60 min", 22)
    o += shadowed(x0, 136, 120 * px, 48, fill="#f3d3cc") + mono(x0 + 12, 165, "REAP", 13)
    o += text(x0 + 120 * px + 14, 167, "120 min", 22)
    o += line(x0, 210, x0 + 180 * px, 210, w=2)
    for m in range(0, 181, 30):
        x = x0 + m * px
        o += line(x, 205, x, 215, w=2) + mono(x, 232, str(m), 10, anchor="middle", op=".6")
    o += text(410, 56, "3 hours, 2 papers", 24, c=RED, anchor="end") + underline(250, 410, 64)
    return o


def m_syllabus(r):
    o = ""
    cols = [("P", 8, 92), ("C", 6, 210), ("M", 7, 328)]
    for label, n, x in cols:
        o += circ(x + 30, 52, 17, fill=PAPER) + text(x + 30, 60, label, 24, anchor="middle")
        for i in range(n):
            y = 82 + i * 20
            hot = r.random() < 0.28
            o += rect(x, y, 60 + r.randint(-6, 6), 14, fill=STICKY if hot else PAPER, sw=1.8, r=3)
        o += tick(x + 70, 92 + r.randint(0, 3) * 20, 0.8)
    o += text(240, 248, "chapters that matter most", 22, anchor="middle", c=RED)
    return o


def m_study_plan(r):
    o = shadowed(92, 46, 296, 186) + rect(92, 46, 296, 32, fill="#f3d3cc", r=4)
    o += circ(130, 46, 6, fill=PAPER) + circ(350, 46, 6, fill=PAPER) + mono(240, 67, "WEEK PLAN", 12, anchor="middle")
    days = "MTWTFSS"
    for i, d in enumerate(days):
        o += mono(118 + i * 38, 96, d, 10, anchor="middle", op=".6")
    kinds = ["learn", "learn", "practise", "learn", "practise", "test", "review"]
    for row in range(3):
        for i, k in enumerate(kinds):
            x, y = 104 + i * 38, 106 + row * 40
            fill = {"learn": PAPER, "practise": STICKY, "test": "#f3d3cc", "review": PAPER}[k]
            o += rect(x, y, 28, 28, fill=fill, sw=1.6, r=3)
            if k == "test":
                o += scribble_circle(x + 14, y + 14, 12, 11, w=2)
            if k == "review":
                o += tick(x + 6, y + 14, 0.8, w=2.4)
    return o


def m_revision(r):
    o = line(60, 214, 430, 214) + line(60, 214, 60, 48)
    o += mono(64, 44, "MEMORY", 10, op=".6") + mono(430, 234, "DAYS", 10, anchor="end", op=".6")
    o += path("M60 60 C90 150 120 190 430 204", c=INK, w=2, dash="5 6", op=".45")
    o += path("M60 60 C80 110 95 128 118 136 L118 62 C150 100 172 112 210 116 L210 62 C252 86 290 96 330 98 "
              "L330 62 C370 74 400 80 430 82", c=RED, w=3)
    for x in (118, 210, 330):
        o += circ(x, 62, 6, fill=GOLD, sw=1.8)
    o += text(140, 186, "no revision", 20, c=INK) + text(300, 132, "revise, again, again", 21, c=RED)
    return o


def m_ugee(r):
    o = ""
    for i, (lab, fill, rot) in enumerate((("SUPR", STICKY, -7), ("REAP", "#f3d3cc", -1), ("INTERVIEW", "#efe6d4", 6))):
        x = 64 + i * 112
        o += '<g transform="rotate({} {} {})">'.format(rot, x + 75, 130)
        o += shadowed(x, 48, 150, 166, fill=fill) + mono(x + 16, 78, lab, 12) + text_lines(x + 16, 102, 110, 5, gap=17, rng=r)
        o += "</g>"
    o += tick(118, 196, 1.2) + tick(232, 196, 1.2)
    o += text(452, 254, "the whole route", 22, c=RED, anchor="end")
    return o


def m_admission(r):
    steps = ["apply", "exam", "shortlist", "interview", "offer"]
    o = path("M56 140 C120 120 160 160 240 140 C320 120 360 160 424 136", c=RED, w=3)
    xs = [56, 148, 240, 332, 424]
    ys = [140, 138, 140, 136, 136]
    for i, (x, y, s) in enumerate(zip(xs, ys, steps)):
        last = i == len(steps) - 1
        o += circ(x, y, 17 if last else 14, fill=GOLD if last else PAPER, sw=2.2)
        o += mono(x, y + 4, "{:02d}".format(i + 1), 10, anchor="middle")
        o += text(x, y + (46 if i % 2 == 0 else -30), s, 22, anchor="middle")
    o += sticky(300, 196, 120, 46, "you are here?", rot=-3, size=19)
    return o


def m_dates(r):
    o = shadowed(140, 44, 200, 186) + rect(140, 44, 200, 40, fill=RED, c=INK, r=4)
    o += circ(180, 44, 7, fill=PAPER) + circ(300, 44, 7, fill=PAPER) + mono(240, 70, "EXAM DAY", 12, c=PAPER, anchor="middle")
    for row in range(4):
        for col in range(6):
            o += circ(168 + col * 29, 108 + row * 32, 3.2, fill=INK, c="none", op=".35")
    o += scribble_circle(226, 140, 18, 14) + text(370, 150, "mark it", 24, c=RED) + arrow(366, 142, 248, 138, bend=-20)
    return o


def m_cutoff(r):
    o = line(60, 216, 430, 216) + line(60, 216, 60, 46)
    heights = [70, 96, 120, 150, 132, 104, 160, 84]
    for i, h in enumerate(heights):
        x = 78 + i * 38
        above = h >= 118
        o += rect(x, 216 - h, 24, h, fill="#f3d3cc" if above else SOFT, sw=1.8, r=2)
    o += line(60, 98, 436, 98, c=RED, w=2.6, dash="9 7") + text(436, 88, "cutoff", 26, c=RED, anchor="end")
    return o


def m_eligibility(r):
    o = shadowed(150, 40, 180, 200) + rect(205, 30, 70, 22, fill=SOFT, r=6)
    for i in range(4):
        y = 82 + i * 38
        o += rect(170, y, 20, 20, fill=PAPER, sw=2, r=3) + text_lines(204, y + 12, 104, 1, rng=r)
        if i < 3:
            o += tick(171, y + 9)
    o += text(352, 236, "can I apply?", 24, c=RED)
    return o


def m_books(r):
    o = line(60, 218, 420, 218, w=3)
    x = 84
    fills = [RED, STICKY, PAPER, "#efe6d4", INK, STICKY, PAPER, "#f3d3cc"]
    for i, f in enumerate(fills):
        w, h = r.randint(26, 38), r.randint(110, 156)
        if i == 5:
            o += rect(x + 10, 218 - h, w, h, fill=f, r=3, rot=14)
            x += w + 26
            continue
        o += rect(x, 218 - h, w, h, fill=f, r=3)
        o += line(x + 6, 218 - h + 18, x + w - 6, 218 - h + 18, c=PAPER if f in (RED, INK) else INK, w=2, op=".7")
        x += w + 4
    o += sticky(330, 52, 96, 60, "read|these", rot=6, size=20)
    return o


def m_mock(r):
    o = shadowed(110, 34, 220, 206)
    o += mono(128, 58, "ANSWER SHEET", 10, op=".7")
    for row in range(6):
        y = 84 + row * 26
        o += mono(128, y + 4, "{:02d}".format(row + 1), 10, op=".6")
        pick = r.randint(0, 3)
        for c in range(4):
            o += circ(166 + c * 26, y, 8, fill=INK if c == pick else "none", sw=1.6)
    o += '<g transform="rotate(-38 360 150)">' + rect(300, 140, 130, 18, fill=GOLD, r=3) + \
        path("M300 140 L284 149 L300 158 Z", fill=PAPER) + rect(420, 140, 14, 18, fill="#f3d3cc", r=2) + "</g>"
    o += text(372, 236, "full length", 22, c=RED, anchor="middle")
    return o


def m_pyq(r):
    o = shadowed(150, 50, 170, 190, fill="#efe6d4", rot=-9) + shadowed(166, 44, 170, 190, fill=PAPER, rot=4)
    o += shadowed(156, 40, 170, 190) + text_lines(176, 92, 130, 8, gap=15, rng=r)
    o += rect(282, 28, 60, 30, fill=RED, r=4) + mono(312, 48, "PYQ", 12, c=PAPER, anchor="middle")
    o += text(176, 70, "Q.", 24)
    return o


def m_pyq_hub(r):
    """/pyq: a recalled question paper beside the exam screen's question palette."""
    o = shadowed(52, 46, 168, 196, fill="#efe6d4", rot=-7) + shadowed(60, 40, 168, 196)
    o += text(78, 74, "Q.", 24) + text_lines(78, 96, 126, 7, gap=16, rng=r)
    o += rect(176, 26, 60, 28, fill=RED, r=4) + mono(206, 45, "PYQ", 12, c=PAPER, anchor="middle")
    o += rect(262, 54, 176, 150, fill=PAPER, sw=2, r=6)
    o += mono(276, 76, "SUPR", 10, op=".7") + mono(424, 76, "59:12", 10, c=RED, anchor="end")
    for row in range(3):
        for col in range(5):
            x, y = 276 + col * 31, 90 + row * 34
            k = r.random()
            if k < 0.5:
                o += rect(x, y, 24, 24, fill="#cfe5d6", sw=1.6, r=3) + tick(x + 5, y + 13, 0.65, c=INK, w=2)
            elif k < 0.72:
                o += rect(x, y, 24, 24, fill=STICKY, sw=1.6, r=12)
            else:
                o += rect(x, y, 24, 24, fill="none", sw=1.4, r=3, op=".4")
    o += text(350, 238, "sit it, then check it", 22, c=RED, anchor="middle") + arrow(300, 226, 262, 206, bend=-8)
    return o


def m_preparation(r):
    o = ""
    for i in range(5):
        x, y = 70 + i * 66, 214 - (i + 1) * 30
        o += rect(x, y, 66, 214 - y, fill=STICKY if i == 4 else PAPER, sw=2, r=2)
    o += line(394, 64, 394, 30, w=2.4) + path("M394 30 L428 38 L394 48 Z", fill=RED)
    o += text(80, 70, "one step a week", 24, c=RED) + underline(80, 230, 78)
    return o


def m_vs_jee(r):
    o = circ(190, 136, 86, fill="#f3d3cc", sw=2.4, op=".9") + circ(290, 136, 86, fill=PAPER, sw=2.4, op=".6")
    o += path("M240 66 C270 100 270 172 240 206 C210 172 210 100 240 66 Z", c=INK, w=1.6, fill=STICKY)
    o += mono(150, 140, "UGEE", 14, anchor="middle") + mono(332, 140, "JEE", 14, anchor="middle")
    o += text(240, 252, "what overlaps?", 22, c=RED, anchor="middle")
    return o


def m_branches(r):
    o = circ(240, 222, 16, fill=GOLD)
    ends = [(84, 78), (162, 54), (240, 44), (318, 54), (396, 78)]
    for x, y in ends:
        o += path("M240 206 C240 160 {} {} {} {}".format(x, y + 60, x, y + 16), w=2.2)
        o += circ(x, y, 14, fill=PAPER if x != 240 else "#f3d3cc")
    o += text(286, 228, "B.Tech + MS by Research", 20, c=RED)
    return o


def m_mistakes(r):
    o = shadowed(70, 60, 150, 150) + shadowed(262, 60, 150, 150, fill=STICKY)
    o += text_lines(90, 92, 110, 3, rng=r) + cross(145, 160, 22)
    o += text_lines(282, 92, 110, 3, rng=r) + tick(312, 160, 2.2, w=4)
    o += arrow(226, 134, 256, 134, c=INK)
    o += text(240, 244, "spot it, log it, fix it", 22, c=RED, anchor="middle")
    return o


def m_track(r):
    o = shadowed(66, 46, 260, 180) + line(86, 200, 306, 200, w=1.8) + line(86, 200, 86, 66, w=1.8)
    pts = [(96, 180), (126, 170), (156, 176), (186, 150), (216, 140), (246, 120), (276, 96), (300, 84)]
    o += path("M" + " L".join("{} {}".format(*p) for p in pts), c=RED, w=3)
    for p in pts:
        o += circ(p[0], p[1], 4, fill=PAPER, sw=1.8)
    o += circ(380, 120, 40, fill=PAPER, sw=8, c=SOFT) + path("M380 80 A40 40 0 1 1 341 128", c=RED, w=8)
    o += text(380, 218, "weekly check", 22, c=RED, anchor="middle")
    return o


def m_use_mocks(r):
    o = shadowed(80, 70, 170, 170, fill="#efe6d4", rot=-6) + text_lines(100, 110, 120, 6, gap=18, rng=r)
    o += circ(320, 132, 70, fill=PAPER, sw=2.6) + rect(308, 46, 24, 16, fill=INK, r=3)
    for k in range(12):
        a = k * math.pi / 6
        o += line(320 + 60 * math.cos(a), 132 + 60 * math.sin(a), 320 + 66 * math.cos(a), 132 + 66 * math.sin(a), w=2)
    o += path("M320 132 L320 84", w=3) + path("M320 132 L356 150", c=RED, w=3) + circ(320, 132, 5, fill=INK)
    o += text(452, 250, "attempt, then analyse", 22, c=RED, anchor="end")
    return o


def m_reap(r):
    o = ""
    pts = {}
    for row in range(4):
        for col in range(8):
            x, y = 64 + col * 50 + (row % 2) * 12, 62 + row * 44
            pts[(row, col)] = (x, y)
    route = [(3, 0), (2, 1), (2, 2), (1, 3), (1, 4), (2, 5), (1, 6), (0, 7)]
    for k, (x, y) in pts.items():
        o += circ(x, y, 5, fill=SOFT, sw=1.4)
    o += path("M" + " L".join("{} {}".format(*pts[k]) for k in route), c=RED, w=3)
    for k in route:
        o += circ(*pts[k], 6, fill=PAPER, sw=2)
    o += circ(*pts[route[0]], 9, fill=GOLD) + circ(*pts[route[-1]], 9, fill=RED)
    o += sticky(70, 196, 170, 50, "think, don't recall", rot=-3, size=20)
    return o


def m_physics(r):
    o = path("M80 136 A160 66 0 1 0 400 136 A160 66 0 1 0 80 136", w=2, dash="6 7")
    o += circ(240, 136, 34, fill=GOLD, sw=2.4) + circ(396, 120, 15, fill="#f3d3cc")
    o += arrow(394, 104, 348, 66, c=RED) + text(330, 56, "v", 26, c=RED)
    o += text(80, 238, "why does it stay up?", 22, c=RED)
    return o


def m_mechanics(r):
    o = path("M70 222 L410 222 L410 80 Z", fill=PAPER, w=2.4)
    a = math.degrees(math.atan2(142, 340))
    o += '<g transform="rotate({:.1f} 260 148)">'.format(-a) + rect(232, 112, 56, 36, fill=STICKY, r=3) + "</g>"
    o += arrow(262, 132, 262, 212, c=INK) + text(270, 206, "mg", 22)
    o += arrow(254, 124, 226, 64, c=RED) + text(206, 58, "N", 24, c=RED)
    o += arrow(286, 112, 340, 92, c=RED) + text(344, 92, "f", 24, c=RED)
    o += path("M120 222 A50 50 0 0 0 117 204", w=1.8) + text(128, 212, "θ", 18)
    return o


def m_electro(r):
    o = ""
    for k in (-60, -30, 0, 30, 60):
        o += path("M150 135 C200 {} 280 {} 330 135".format(135 + k * 1.7, 135 + k * 1.7), w=1.8, op=".8")
    o += circ(150, 135, 26, fill=RED, c=INK) + text(150, 145, "+", 32, c=PAPER, anchor="middle")
    o += circ(330, 135, 26, fill=PAPER) + text(330, 145, "−", 32, anchor="middle")
    o += arrow(232, 84, 252, 84, c=INK, w=2) + arrow(232, 186, 252, 186, c=INK, w=2)
    o += text(240, 246, "follow the field", 22, c=RED, anchor="middle")
    return o


def m_maths(r):
    o = line(60, 150, 430, 150, w=1.8) + line(90, 228, 90, 46, w=1.8)
    pts = " ".join("L{:.1f} {:.1f}".format(90 + t * 3.3, 150 - 60 * math.sin(t / 16)) for t in range(0, 101))
    area = "M140 150 " + " ".join("L{:.1f} {:.1f}".format(90 + t * 3.3, 150 - 60 * math.sin(t / 16))
                                  for t in range(15, 51)) + " L255 150 Z"
    o += path(area, c="none", fill=STICKY) + path("M90 150 " + pts, c=RED, w=3)
    o += text(330, 72, "∫ f(x) dx", 28, anchor="middle")
    return o


def m_calculus(r):
    f = lambda x: 210 - 0.0032 * (x - 80) ** 2 - 0.04 * (x - 80)
    o = line(60, 222, 430, 222, w=1.8) + line(80, 236, 80, 40, w=1.8)
    o += path("M80 210 " + " ".join("L{} {:.1f}".format(x, f(x)) for x in range(80, 400, 6)), c=INK, w=2.6)
    x0 = 250
    slope = (f(x0 + 1) - f(x0 - 1)) / 2
    o += line(x0 - 110, f(x0) - 110 * slope, x0 + 110, f(x0) + 110 * slope, c=RED, w=2.6)
    o += circ(x0, f(x0), 7, fill=GOLD) + text(x0 + 40, f(x0) + 50, "slope = f′(x)", 22, c=RED)
    return o


def m_probability(r):
    o = line(60, 214, 420, 214, w=1.8)
    bell = lambda x: 214 - 140 * math.exp(-((x - 240) / 62) ** 2)
    tail = "M320 214 " + " ".join("L{} {:.1f}".format(x, bell(x)) for x in range(320, 421, 4)) + " L420 214 Z"
    o += path(tail, c="none", fill="#f3d3cc") + path("M60 214 " + " ".join("L{} {:.1f}".format(x, bell(x)) for x in range(60, 421, 4)), c=INK, w=2.6)
    o += shadowed(70, 50, 46, 46, r=8) + circ(83, 63, 4, fill=INK) + circ(103, 83, 4, fill=INK) + circ(93, 73, 4, fill=INK)
    o += shadowed(126, 62, 46, 46, fill=STICKY, r=8) + circ(139, 75, 4, fill=INK) + circ(159, 95, 4, fill=INK)
    o += text(380, 150, "P(X > a)", 22, c=RED, anchor="middle")
    return o


def m_chemistry(r):
    o = path("M214 50 L214 114 L160 214 Q156 226 170 226 L310 226 Q324 226 320 214 L266 114 L266 50", w=2.6, fill=PAPER)
    o += path("M184 170 L296 170 L320 214 Q324 226 310 226 L170 226 Q156 226 160 214 Z", c="none", fill="#f3d3cc")
    o += line(206 , 50, 274, 50, w=2.6)
    for x, y, s in ((220, 192, 6), (250, 204, 4), (270, 184, 5), (236, 150, 4)):
        o += circ(x, y, s, fill=PAPER, sw=1.6)
    o += text(320, 96, "react, then explain", 22, c=RED)
    return o


def m_organic(r):
    cx, cy, s = 170, 136, 54
    hexp = " ".join("{}{:.1f} {:.1f}".format("M" if i == 0 else "L", cx + s * math.cos(math.radians(60 * i + 30)),
                                               cy + s * math.sin(math.radians(60 * i + 30))) for i in range(6)) + " Z"
    o = path(hexp, w=2.6, fill=PAPER) + circ(cx, cy, 30, sw=2)
    o += path("M{:.1f} {:.1f} L270 110 L310 136 L350 110 L390 136".format(cx + s * math.cos(math.radians(-30)), cy + s * math.sin(math.radians(-30))), w=2.6)
    o += text(400, 140, "OH", 24, c=RED)
    o += text(240, 236, "mechanism over memory", 22, c=RED, anchor="middle")
    return o


def m_interview_hub(r):
    o = bubble(70, 50, 210, 80) + text(96, 98, "Why does that work?", 22)
    o += bubble(200, 150, 210, 70, tail="right", fill=STICKY) + text(222, 192, "Let me reason it out...", 21)
    return o


def _person(x, y, s=1.0, fill=PAPER, flip=False):
    body = "M{} {} Q{} {} {} {} L{} {} L{} {} Q{} {} {} {} Z".format(
        x - 30 * s, y + 70 * s, x - 30 * s, y + 24 * s, x, y + 24 * s, x, y + 24 * s, x, y + 24 * s,
        x + 30 * s, y + 24 * s, x + 30 * s, y + 70 * s)
    return path(body, fill=fill, w=2.2) + circ(x, y, 16 * s, fill=PAPER)


def m_ugee_interview(r):
    o = line(60, 196, 420, 196, w=2.6)
    for x in (300, 350, 400):
        o += _person(x, 104, 0.8, fill="#efe6d4")
    o += rect(260, 160, 170, 36, fill=SOFT, r=3)
    o += _person(130, 116, 1.0, fill=STICKY)
    o += bubble(70, 30, 150, 48) + text(88, 62, "why? what if?", 21, c=RED)
    return o


def m_questions(r):
    o = shadowed(110, 70, 160, 150, fill="#efe6d4", rot=-10) + shadowed(170, 56, 160, 160, fill=STICKY, rot=5)
    o += text(250, 176, "?", 110, anchor="middle", c=RED, font="'DM Serif Display', Georgia, serif")
    o += text(380, 236, "and the follow-up", 22, anchor="middle")
    return o


def m_technical(r):
    o = bubble(100, 36, 280, 170)
    o += line(150, 62, 330, 62, w=2.4) + line(240, 62, 286, 160, w=2) + circ(290, 168, 12, fill=GOLD)
    o += path("M240 102 A40 40 0 0 1 257 98", w=1.6) + text(250, 120, "θ", 18)
    o += line(240, 62, 240, 166, dash="4 5", w=1.6, op=".5")
    o += text(130, 150, "T = 2π√(L/g)", 22, c=RED)
    return o


def m_problem_solving(r):
    o = ""
    walls = ["M80 50 L400 50 L400 220 L80 220 Z", "M80 100 L180 100", "M140 100 L140 170", "M200 50 L200 150",
             "M200 150 L270 150", "M260 100 L340 100", "M340 100 L340 180", "M260 180 L400 180", "M130 220 L130 170"]
    for d in walls:
        o += path(d, w=2.4, fill="none")
    o += path("M100 75 L170 75 L170 130 L230 130 L230 75 L370 75 L370 140 L300 140 L300 200 L382 200", c=RED, w=3, dash="7 6")
    o += circ(100, 75, 8, fill=GOLD) + circ(382, 200, 8, fill=RED)
    o += text(240, 256, "break it down", 22, c=RED, anchor="middle")
    return o


def m_projects(r):
    o = shadowed(80, 40, 320, 190) + rect(80, 40, 320, 30, fill=SOFT, r=4)
    for i, x in enumerate((98, 116, 134)):
        o += circ(x, 55, 5, fill=[RED, GOLD, PAPER][i], sw=1.4)
    rows = [(110, 120, RED), (126, 160, INK), (126, 110, INK), (142, 140, INK), (110, 60, RED)]
    for i, (x, w, c) in enumerate(rows):
        o += line(x, 98 + i * 22, x + w, 98 + i * 22, c=c, w=3, op=".75")
    o += text(330, 184, "</>", 34, anchor="middle", c=RED, font=MONO)
    return o


def m_mock_interview(r):
    o = line(60, 206, 420, 206, w=2.6)
    o += _person(150, 110, 1.0, fill="#efe6d4") + _person(330, 110, 1.0, fill=STICKY)
    o += bubble(186, 34, 108, 44) + text(204, 63, "explain?", 21, c=RED)
    o += shadowed(380, 150, 60, 74, rot=8) + tick(392, 176, 0.7, w=2.4) + tick(392, 200, 0.7, w=2.4)
    return o


def m_prepare_hub(r):
    o = path("M70 220 C130 160 110 110 190 120 C270 130 250 60 330 70 C380 76 380 50 410 44", c=RED, w=3, dash="8 7")
    for x, y in ((70, 220), (190, 120), (330, 70)):
        o += path("M{} {} c-12 -14 -12 -32 0 -32 c12 0 12 18 0 32 Z".format(x, y), fill=GOLD, w=2) + circ(x, y - 20, 4, fill=PAPER, sw=1.4)
    o += line(410, 44, 410, 14, w=2.4) + path("M410 14 L438 22 L410 30 Z", fill=RED)
    o += text(96, 92, "your route", 24) + underline(96, 196, 100)
    return o


def plan_ring(days):
    def m(r):
        segs = days // 5
        o = ""
        for i in range(segs):
            a0 = -math.pi / 2 + i * 2 * math.pi / segs + 0.05
            a1 = a0 + 2 * math.pi / segs - 0.1
            x0, y0 = 170 + 74 * math.cos(a0), 136 + 74 * math.sin(a0)
            x1, y1 = 170 + 74 * math.cos(a1), 136 + 74 * math.sin(a1)
            c = GOLD if i < segs / 3 else RED if i >= 2 * segs / 3 else "#d9765c"
            o += path("M{:.1f} {:.1f} A74 74 0 0 1 {:.1f} {:.1f}".format(x0, y0, x1, y1), c=c, w=12)
        o += text(170, 150, str(days), 54, anchor="middle", font="'DM Serif Display', Georgia, serif")
        o += mono(170, 172, "DAYS", 11, anchor="middle", op=".7")
        o += sticky(300, 64, 128, 60, "learn|practise", rot=4, size=19) + sticky(306, 152, 120, 56, "mock + fix", rot=-3, size=19)
        return o
    return m


def m_selection(r):
    o = ""
    for row in range(4):
        for col in range(6):
            x, y = 84 + col * 54, 44 + row * 46
            k = r.random()
            if k < 0.5:
                o += rect(x, y, 40, 34, fill=PAPER, sw=1.8, r=3) + tick(x + 10, y + 17, 0.9, c=INK, w=2.4)
            elif k < 0.75:
                o += rect(x, y, 40, 34, fill=STICKY, sw=1.8, r=3) + text(x + 20, y + 26, "?", 24, anchor="middle", c=RED)
            else:
                o += rect(x, y, 40, 34, fill="none", sw=1.6, r=3, op=".4") + line(x + 8, y + 17, x + 32, y + 17, w=2, op=".45")
    o += text(240, 250, "attempt · mark · skip", 22, c=RED, anchor="middle")
    return o


def m_time(r):
    cx, cy, R = 240, 190, 126
    o = path("M{} {} A{} {} 0 0 1 {} {}".format(cx - R, cy, R, R, cx + R, cy), c=SOFT, w=18)
    a = math.pi + math.pi / 3
    o += path("M{} {} A{} {} 0 0 1 {:.1f} {:.1f}".format(cx - R, cy, R, R, cx + R * math.cos(a), cy + R * math.sin(a)), c=GOLD, w=18)
    o += path("M{:.1f} {:.1f} A{} {} 0 0 1 {} {}".format(cx + R * math.cos(a), cy + R * math.sin(a), R, R, cx + R, cy), c=RED, w=18)
    o += line(cx, cy, cx + 92 * math.cos(math.radians(-58)), cy + 92 * math.sin(math.radians(-58)), w=3.4) + circ(cx, cy, 8, fill=INK)
    o += mono(cx - R, cy + 26, "SUPR", 11, anchor="middle") + mono(cx + R, cy + 26, "REAP", 11, anchor="middle")
    o += text(cx, cy + 30, "spend minutes on purpose", 22, c=RED, anchor="middle")
    return o


def m_weak(r):
    o = ""
    for row in range(5):
        for col in range(9):
            v = r.random()
            fill = RED if v > 0.86 else "#e9a58f" if v > 0.62 else STICKY if v > 0.35 else PAPER
            o += rect(70 + col * 38, 40 + row * 36, 32, 30, fill=fill, sw=1.2, r=3)
    o += circ(316, 112, 34, sw=3) + line(340, 136, 376, 172, w=6)
    o += text(140, 246, "find the red, fix it first", 22, c=RED)
    return o


def m_analyse_hub(r):
    o = line(70, 214, 410, 214, w=2)
    for i, h in enumerate((70, 110, 90, 140, 120, 160)):
        o += rect(88 + i * 50, 214 - h, 30, h, fill=STICKY if i != 3 else "#f3d3cc", sw=1.8, r=2)
    o += circ(260, 96, 44, fill=PAPER, sw=3, op=".55") + line(292, 128, 336, 172, w=7)
    o += text(110, 60, "why did I lose marks?", 22, c=RED)
    return o


def m_mock_analysis(r):
    o = shadowed(70, 40, 340, 196) + line(96, 206, 386, 206, w=1.8)
    for i in range(6):
        for j, f in enumerate((PAPER, "#f3d3cc")):
            h = r.randint(40, 130)
            o += rect(108 + i * 46 + j * 16, 206 - h, 14, h, fill=f, sw=1.4, r=1)
    o += scribble_circle(214, 160, 30, 50) + text(300, 76, "this one?", 22, c=RED) + arrow(296, 70, 238, 110, bend=-14)
    return o


def m_acc_speed(r):
    o = rect(240, 46, 180, 92, fill=STICKY, c="none", sw=0, r=0, op=".55")
    o += line(60, 138, 420, 138, w=1.6, op=".5") + line(240, 40, 240, 226, w=1.6, op=".5")
    o += line(60, 226, 420, 226, w=2.2) + line(60, 226, 60, 40, w=2.2)
    o += mono(420, 246, "SPEED", 10, anchor="end", op=".6") + mono(66, 36, "ACCURACY", 10, op=".6")
    for _ in range(18):
        x, y = r.uniform(80, 400), r.uniform(56, 214)
        o += circ(x, y, 4.5, fill=INK if r.random() < 0.6 else RED, c="none")
    o += text(330, 98, "sweet spot", 24, c=RED, anchor="middle")
    return o


def m_perf(r):
    cx, cy, R = 186, 140, 78
    labels = ["knowledge", "execution", "difficulty", "behaviour", "trajectory"]
    pt = lambda i, k: (cx + R * k * math.cos(-math.pi / 2 + i * 2 * math.pi / 5), cy + R * k * math.sin(-math.pi / 2 + i * 2 * math.pi / 5))
    o = ""
    for k in (0.33, 0.66, 1.0):
        o += path("M" + " L".join("{:.1f} {:.1f}".format(*pt(i, k)) for i in range(5)) + " Z", w=1.2, op=".35")
    vals = [0.85, 0.55, 0.7, 0.4, 0.75]
    o += path("M" + " L".join("{:.1f} {:.1f}".format(*pt(i, v)) for i, v in enumerate(vals)) + " Z", c=RED, w=2.6, fill="#f3d3cc", fop=".8")
    for i, l in enumerate(labels):
        x, y = pt(i, 1.22)
        o += mono(x, y + 4, l.upper(), 8.5, anchor="middle", op=".7")
    o += sticky(338, 96, 116, 72, "5 reasons|you drop|marks", rot=4, size=18)
    return o


def m_guides_hub(r):
    o = shadowed(80, 70, 150, 170, fill="#efe6d4", rot=-8) + shadowed(170, 50, 150, 180, fill=PAPER, rot=2)
    o += shadowed(250, 64, 150, 170, fill=STICKY, rot=9)
    o += text(244, 110, "UGEE", 34, anchor="middle", rot=2) + underline(200, 290, 122)
    o += text_lines(196, 150, 100, 4, gap=16, rng=r)
    return o


def m_course(r):
    """/ugee-course: a live class working on the Earth-tunnel problem, mentor and students at the side."""
    o = shadowed(58, 34, 364, 192, r=6) + line(58, 60, 422, 60, w=2)
    o += circ(76, 47, 5, fill=RED, sw=1.4) + mono(90, 51, "LIVE", 10, op=".7")
    o += line(332, 60, 332, 226, w=2)
    o += circ(150, 144, 62, fill=STICKY, sw=2.4) + circ(150, 144, 3, fill=INK, sw=1)
    o += line(94, 117, 200, 109, w=12, c=INK) + line(95, 117, 199, 109, w=8, c=PAPER)
    o += circ(112, 116, 6, fill=RED, sw=1.8) + arrow(118, 125, 143, 140, w=2.6)
    o += text(224, 100, "which way", 23) + text(224, 124, "is the pull?", 23) + underline(224, 312, 132)
    for i, y in enumerate((60, 115, 170)):
        if i:
            o += line(332, y, 422, y, w=1.8)
        o += _person(377, y + 19, 0.5, fill=[STICKY, "#efe6d4", "#f3d3cc"][i])
    return o


def m_note_demos(r):
    """The note demos card on /ugee-course: a REAP class sheet and a SUPR sheet, side by side."""
    o = shadowed(40, 30, 200, 214, rot=-5) + shadowed(238, 24, 200, 220, fill=STICKY, rot=4)
    o += text(68, 98, "REAP", 62, weight=700, rot=-5) + text(72, 136, "in class", 40, c=RED, rot=-5)
    o += path("M80 204 Q112 142 144 196 T208 180", w=2.6) + line(78, 224, 216, 212, w=1.8, op=".6")
    o += text(268, 84, "SUPR", 62, weight=700, rot=4) + text(266, 122, "notes", 40, c=RED, rot=4)
    o += '<g transform="rotate(4 338 134)">' + text_lines(266, 154, 140, 4, gap=20, rng=r) + "</g>"
    return o


MOTIFS = {
    "/ugee-course": m_course,
    "/ugee-course#notes": m_note_demos,  # card art only, not a page
    "/guides": m_guides_hub,
    "/guides/ugee": m_ugee,
    "/guides/ugee-exam-pattern": m_exam_pattern,
    "/guides/ugee-syllabus": m_syllabus,
    "/guides/ugee-admission-process": m_admission,
    "/guides/ugee-important-dates": m_dates,
    "/guides/ugee-cutoff": m_cutoff,
    "/guides/ugee-eligibility": m_eligibility,
    "/guides/ugee-books": m_books,
    "/guides/ugee-mock-test": m_mock,
    "/guides/ugee-previous-year-papers": m_pyq,
    "/pyq": m_pyq_hub,
    "/guides/ugee-preparation": m_preparation,
    "/guides/ugee-vs-jee": m_vs_jee,
    "/guides/iiit-hyderabad-dual-degree-branches": m_branches,
    "/guides/common-ugee-mistakes": m_mistakes,
    "/guides/how-to-track-preparation": m_track,
    "/guides/how-to-use-mock-tests": m_use_mocks,
    "/guides/ugee/reap": m_reap,
    "/guides/ugee/physics": m_physics,
    "/guides/ugee/physics/mechanics": m_mechanics,
    "/guides/ugee/physics/electrodynamics": m_electro,
    "/guides/ugee/mathematics": m_maths,
    "/guides/ugee/mathematics/calculus": m_calculus,
    "/guides/ugee/mathematics/probability": m_probability,
    "/guides/ugee/chemistry": m_chemistry,
    "/guides/ugee/chemistry/organic": m_organic,
    "/interview": m_interview_hub,
    "/interview/ugee-interview": m_ugee_interview,
    "/interview/ugee-interview-questions": m_questions,
    "/interview/technical-questions": m_technical,
    "/interview/problem-solving": m_problem_solving,
    "/interview/project-questions": m_projects,
    "/interview/mock-interview": m_mock_interview,
    "/prepare": m_prepare_hub,
    "/prepare/study-plan": m_study_plan,
    "/prepare/revision-strategy": m_revision,
    "/prepare/30-day-ugee-plan": plan_ring(30),
    "/prepare/60-day-ugee-plan": plan_ring(60),
    "/prepare/90-day-ugee-plan": plan_ring(90),
    "/prepare/question-selection": m_selection,
    "/prepare/time-management": m_time,
    "/prepare/weak-topics": m_weak,
    "/analyse": m_analyse_hub,
    "/analyse/mock-test-analysis": m_mock_analysis,
    "/analyse/accuracy-vs-speed": m_acc_speed,
    "/analyse/performance-intelligence": m_perf,
}


def has_cover(path):
    return path in MOTIFS


def cover(path, title="", cls="ace-cover"):
    """Inline SVG cover for a site path. title becomes the accessible name (empty = decorative)."""
    motif = MOTIFS[path]
    rng = random.Random(path)
    body = motif(rng)
    label = ('role="img" aria-label="{}"'.format(title.replace('"', "&quot;")) if title
             else 'aria-hidden="true" focusable="false"')
    return ('<svg class="{}" viewBox="0 0 {} {}" {} xmlns="http://www.w3.org/2000/svg">'
            '<rect width="{}" height="{}" fill="{}"/><rect width="{}" height="{}" fill="url(#ace-grid)"/>'
            '<g filter="url(#ace-sketch)">{}</g></svg>').format(cls, W, H, label, W, H, PAPER, W, H, body)


# ------------------------------------------------------------------ inline figures
# Markdown: [[figure:kind|caption|arg|arg...]] on its own line. Data comes from the page itself.
FW = 640


def _fig(h, shapes, words, label):
    return ('<svg class="pg-figure-art" viewBox="0 0 {w} {h}" role="img" aria-label="{l}" xmlns="http://www.w3.org/2000/svg">'
            '<rect width="{w}" height="{h}" fill="{p}"/><rect width="{w}" height="{h}" fill="url(#ace-grid)"/>'
            '<g filter="url(#ace-sketch)">{s}</g>{t}</svg>').format(w=FW, h=h, l=label.replace('"', "&quot;"), p=PAPER, s=shapes, t=words)


def f_durations(args):
    """Two papers, durations to scale. args: none."""
    x0, px = 150, 2.4
    sh = shadowed(x0, 46, 60 * px, 50, fill=STICKY) + shadowed(x0, 118, 120 * px, 50, fill="#f3d3cc")
    sh += line(x0, 196, x0 + 180 * px, 196, w=2)
    tx = mono(30, 77, "SUPR", 15) + mono(30, 149, "REAP", 15)
    tx += text(x0 + 60 * px + 16, 80, "60 minutes", 26) + text(x0 + 120 * px + 16, 152, "120 min", 26)
    for m in range(0, 181, 30):
        x = x0 + m * px
        sh += line(x, 190, x, 202, w=2)
        tx += mono(x, 222, str(m), 11, anchor="middle", op=".6")
    tx += mono(x0 + 180 * px, 244, "MINUTES", 10, anchor="end", op=".6")
    tx += text(x0, 252, "25% negative marking in both papers", 22, c=RED)
    return _fig(266, sh, tx, "SUPR is 60 minutes and REAP is 120 minutes, three hours in total, with 25% negative marking in both.")


def f_gantt(args):
    """Phases on one track. args: unit|total|Name:start-end:note|..."""
    unit, total, rows = args[0], int(args[1]), args[2:]
    lab_w, x0, x1 = 150, 170, 620
    px = (x1 - x0) / total
    h = 70 + len(rows) * 46
    fills = [STICKY, "#f3d3cc", "#efe6d4", PAPER]
    sh, tx = "", ""
    for i, row in enumerate(rows):
        name, span, note = (row.split(":") + [""])[:3]
        a, _, b = span.partition("-")
        a, b = int(a), int(b or a)
        y = 34 + i * 46
        x = x0 + (a - 1) * px
        w = max((b - a + 1) * px, 14)
        sh += rect(x, y, w, 32, fill=RED if i == len(rows) - 1 and "exam" in name.lower() else fills[i % len(fills)], sw=1.8, r=4)
        tx += text(20, y + 23, name, 22) + mono(x + w + 8 if x + w < 520 else x - 8, y + 21,
                                                    "{}{}".format(a, "-" + str(b) if b != a else ""), 11,
                                                    anchor="start" if x + w < 520 else "end", op=".7")
        if note:
            tx += mono(x + 8, y + 21, note.upper(), 9.5)
    base = 34 + len(rows) * 46 + 4
    sh += line(x0, base, x1, base, w=2)
    tx += mono(x1, base + 22, unit.upper(), 10, anchor="end", op=".6")
    return _fig(h + 10, sh, tx, "Phases by {}: ".format(unit) + "; ".join(r.split(":")[0] + " " + r.split(":")[1] for r in rows))


def f_split(args):
    """Stacked time split. args: Label,Label,...|RowName:pct,pct,...|RowName:pct,..."""
    labels = args[0].split(",")
    rows = [(r.split(":")[0], [float(v) for v in r.split(":")[1].split(",")]) for r in args[1:]]
    fills = [PAPER, STICKY, "#f3d3cc", "#e9a58f", SOFT]
    x0, x1 = 140, 620
    sh, tx = "", ""
    for i, (name, vals) in enumerate(rows):
        y, x = 30 + i * 70, x0
        tx += text(20, y + 30, name, 24)
        for k, v in enumerate(vals):
            w = (x1 - x0) * v / 100
            sh += rect(x, y, w, 44, fill=fills[k % len(fills)], sw=1.8, r=2)
            if v >= 8:
                tx += mono(x + w / 2, y + 27, "{:g}%".format(v), 11, anchor="middle")
            x += w
    ly = 30 + len(rows) * 70 + 10
    x = 20
    for k, l in enumerate(labels):
        sh += rect(x, ly, 16, 16, fill=fills[k % len(fills)], sw=1.4, r=2)
        tx += mono(x + 22, ly + 13, l.upper(), 10)
        x += 30 + len(l) * 8.5
    return _fig(ly + 34, sh, tx, "Time split: " + "; ".join("{} {}".format(n, ", ".join("{} {:g}%".format(l, v) for l, v in zip(labels, vals))) for n, vals in rows))


def f_quadrant(args):
    """2x2 grid, x = speed-like axis (low left), y = accuracy-like axis (high top).
    args: x-axis|y-axis|top-left|top-right|bottom-left|bottom-right, each cell 'Title;short line'"""
    xa, ya, cells = args[0], args[1], args[2:6]
    x0, y0, cw, ch = 70, 20, 270, 124
    fills = [PAPER, STICKY, "#f3d3cc", "#efe6d4"]
    sh, tx = "", ""
    for i, cell in enumerate(cells):
        title, _, sub = cell.partition(";")
        x, y = x0 + (i % 2) * (cw + 10), y0 + (i // 2) * (ch + 10)
        sh += rect(x, y, cw, ch, fill=fills[i], sw=1.8, r=6)
        tx += text(x + 16, y + 40, title, 28, c=RED if i == 1 else INK)
        words, cur, ly = sub.split(), "", y + 70
        for wd in words:
            if cur and len(cur) + 1 + len(wd) > 27:
                tx += mono(x + 16, ly, cur, 10.5)
                cur, ly = "", ly + 18
            cur = (cur + " " + wd).strip()
        tx += mono(x + 16, ly, cur, 10.5)
    by = y0 + 2 * ch + 10
    sh += arrow(x0, by + 18, x0 + 2 * cw + 10, by + 18, c=INK, w=2)
    sh += arrow(44, y0 + 2 * ch + 10, 44, y0, c=INK, w=2)
    tx += mono(x0, by + 40, "LOW " + xa.upper(), 10.5, op=".7") + mono(x0 + 2 * cw + 10, by + 40, "HIGH " + xa.upper(), 10.5, anchor="end", op=".7")
    for yy, lab in ((y0 + ch / 2, "HIGH"), (y0 + ch * 1.5 + 10, "LOW")):
        tx += '<text x="30" y="{0}" font-family="{1}" font-size="10.5" fill-opacity=".7" text-anchor="middle" letter-spacing="1.5" transform="rotate(-90 30 {0})">{2} {3}</text>'.format(yy, MONO, lab, ya.upper())
    return _fig(by + 54, sh, tx, "{} against {}: ".format(ya, xa) + "; ".join(c.replace(";", ": ") for c in cells))


def f_steps(args):
    """Numbered stage track, gates marked with *. args: Stage|Stage*|..."""
    n = len(args)
    per = 3 if n > 4 else n
    rows = math.ceil(n / per)
    cw = (FW - 40) / per
    sh, tx = "", ""
    for i, st in enumerate(args):
        gate = st.endswith("*")
        st = st.rstrip("*")
        r_, c_ = divmod(i, per)
        cx, cy = 20 + c_ * cw + cw / 2, 50 + r_ * 134
        if c_ < per - 1 and i < n - 1:
            sh += line(cx + 26, cy, cx + cw - 26, cy, w=2, dash="6 6")
        elif i < n - 1:
            sh += path("M{} {} C{} {} {} {} {} {}".format(cx, cy + 70, cx, cy + 100, 20 + cw / 2, cy + 80, 20 + cw / 2, cy + 108), w=2, dash="6 6")
        sh += circ(cx, cy, 22, fill=GOLD if i == n - 1 else "#f3d3cc" if gate else PAPER, sw=2.2)
        if gate:
            sh += scribble_circle(cx, cy, 30, 27, w=2.2)
        tx += mono(cx, cy + 5, "{:02d}".format(i + 1), 12, anchor="middle")
        tx += text(cx, cy + 56, st, 22, anchor="middle", c=RED if gate else INK)
    return _fig(rows * 134 - 10, sh, tx, "Stages: " + ", ".join(a.rstrip("*") for a in args))


FIGURES = {"durations": f_durations, "gantt": f_gantt, "split": f_split, "quadrant": f_quadrant, "steps": f_steps}


def figure(kind, caption, args):
    art = FIGURES[kind](args)
    cap = '<figcaption>{}</figcaption>'.format(caption) if caption else ""
    return '<figure class="pg-figure">{}{}</figure>'.format(art, cap)


def preview(out):
    """Write every cover to one HTML sheet for review."""
    cells = "".join('<figure><div>{}</div><figcaption>{}</figcaption></figure>'.format(cover(p), p) for p in MOTIFS)
    cells += figure("durations", "d", [])
    cells += figure("gantt", "g", ["days", "30", "Diagnose:1-3", "Repair:4-10", "Check:11-12", "Integrate:13-18", "Simulate:19-25", "Final week:26-28", "Day before:29", "Exam day:30"])
    cells += figure("split", "s", ["Concept,Practice,Mocks,Analysis,Revision", "Build:45,35,5,5,10", "Simulate:25,30,20,10,15"])
    cells += figure("quadrant", "q", ["Speed", "Accuracy", "Improve efficiency;You know it but take too long.", "Strong execution;Keep it, and push difficulty.", "Rebuild concepts;The knowledge is not there yet.", "Slow down;Speed is causing errors."])
    cells += figure("steps", "st", ["Eligibility", "Apply", "Sit UGEE", "Shortlist*", "Interview*", "Offer"])
    out.write_text(
        '<!doctype html><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Caveat:wght@400..700'
        '&family=DM+Serif+Display&family=Space+Mono&display=swap" rel="stylesheet"><style>body{margin:0;padding:24px;'
        'background:#f3ecdf;font:12px monospace;display:grid;grid-template-columns:repeat(4,1fr);gap:18px}'
        'figure{margin:0}svg{width:100%;height:auto;display:block;border-radius:10px;border:1px solid #0001}</style>'
        + DEFS + cells, encoding="utf-8")


if __name__ == "__main__":
    import sys
    from pathlib import Path
    preview(Path(sys.argv[1] if len(sys.argv) > 1 else "covers-preview.html"))
