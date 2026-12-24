"""Build AceIIIT's content pages (guides, prepare, interview, analyse) from markdown.

Usage: python3 build_guides.py

Sources:
  1. docs/ugee-seo-content.md   the long SEO doc; four pages are cut from it (BIG_DOC_PAGES).
  2. docs/pages/<site path>.md  one file per page, with a front-matter block.

For each page the script keeps the page's existing <head> assets, header and footer,
and replaces the SEO tags in <head> and everything inside <main>. It also writes
sitemap.xml. Re-run it after editing any source file.

Front matter (docs/pages/*.md):
  ---
  title: UGEE Interview Questions 2027: Maths, Physics, Projects | AceIIIT
  description: 140 to 160 character meta description.
  eyebrow: UGEE Interview
  h1: UGEE Interview Questions and How to Answer Them
  accent: How to Answer Them          (optional: this part of the h1 is set in italic wine)
  sub: One or two sentence hero subtitle.
  parent: Interview | /interview
  related: Title | /path ; Title | /path
  cta: mock                           (final call to action: mock | mockseries | course | enrol | interview)
  layout: article                     (article or hub)
  schema: course                      (optional: adds Course markup from COURSE)
  updated: 2026-12-23                 (optional: this page's own date, instead of UPDATED)
  published: 2026-12-23               (optional: first publish date, when it differs from updated)
  ---

Body conventions (plain markdown plus):
  [text](MOCK)        link to the mock portal, tagged for analytics
  [[cta:mock]]        inline call-to-action card (mock | mockseries | course | enrol | notes | interview)
  > **Key takeaway:** ...   callout (also: Note, Remember, Example, Tip, Warning)
  - **Lead** rest     a list where every item starts in bold renders as cards
  1. **Step** rest    an ordered list where every item starts in bold renders as numbered steps
  ## Frequently asked questions   with ### questions underneath becomes FAQ schema
  [[figure:kind|caption|arg|...]]  sketch diagram from covers.FIGURES (durations, gantt, split, quadrant, steps)

Cover art: every page in covers.MOTIFS gets a sketch illustration in its hero, on cards that link to it,
and as its share image (assets/og/pages/<slug>.jpg, made by scripts/make_og_covers.py).
"""
import html
import json
import math
import re
from datetime import date
from pathlib import Path

import markdown

import covers

ROOT = Path(__file__).resolve().parent
BIG_DOC = ROOT / "docs" / "ugee-seo-content.md"
PAGES_DIR = ROOT / "docs" / "pages"
SITE = "https://www.aceiiit.in"
MOCK = "https://mock.aceiiit.in/?utm_source=aceiiit.in&utm_medium=guide"
UPDATED = "2026-12-09"
UPDATED_TEXT = "9 December 2026"
MINUTES = {}  # site path -> read time, filled before pages are written
SECTION_NAMES = {"guides": "Guide", "prepare": "Prepare", "interview": "Interview", "analyse": "Analyse", "ugee-course": "Course"}
OG_DIR = ROOT / "assets" / "og" / "pages"

AUTHORS = [
    {"name": "Uman Debnath", "credential": "UGEE AIR 2", "img": "/assets/images/uman.jpg",
     "desc": "Mentor at AceIIIT. IIIT Hyderabad CS Dual Degree, UGEE AIR 2."},
    {"name": "Priyanshu Sekhar De", "credential": "UGEE AIR 176", "img": "/assets/images/priyanshu.jpg",
     "desc": "Mentor at AceIIIT. IIIT Hyderabad CS Dual Degree, UGEE AIR 176."},
]

# The Class + Notes course (/ugee-course). Facts here also appear in docs/pages/ugee-course.md, and the
# price in js/course-box/app.js, js/checkout.js and the product table: change them together.
COURSE = {
    "name": "UGEE Preparation Course",
    "price": "1499",
    "workload": "PT24H",  # about 16 classes of about 1.5 hours
    "teaches": ["REAP problem-solving", "Physics", "Chemistry", "Mathematics", "Logical reasoning", "SUPR practice"],
}

# PYQ Practice (/pyq). Keep False until the first real paper is published in the admin
# PYQ Builder; then set True and rebuild. When True, every [[cta:pyq]] card and the footer
# "PYQ Practice" link appear. When False, both stay
# hidden, so students never land on an empty practice hub.
PYQ_LIVE = True
PYQ_GUIDE_HREF = "/guides/ugee-previous-year-papers"

CTAS = {
    "pyq": {
        "label": "Free PYQ practice",
        "title": "Practise past UGEE papers, free.",
        "text": "Sit memory-based UGEE papers in an exam screen built like the real one, or go question by question "
                "with hints and full solutions. No login. PDF download included.",
        "button": "Open PYQ practice",
        "href": "/pyq",
    },
    "mock": {
        "label": "Free mock tests",
        "title": "Take 2 free UGEE mock tests.",
        "text": "Sign up on the AceIIIT mock portal and get 2 full SUPR + REAP mocks free, with solutions and performance analysis.",
        "button": "Take a free mock",
        "href": "MOCK",
    },
    "mockseries": {
        "label": "Mock series",
        "title": "Practise on papers built like UGEE.",
        "text": "2 free mocks on signup, then 4 full-length UGEE mocks with detailed solutions and analytics.",
        "button": "See the mock series",
        "href": "/?course=mock#packages",
    },
    "course": {
        "label": "Full course",
        "title": "Prepare with people who cleared UGEE.",
        "text": "About 16 live REAP classes with recordings, handwritten SUPR notes, assignments, quizzes and a final mock.",
        "button": "Explore the course",
        "href": "/ugee-course",
    },
    # On /ugee-course itself: straight to the package, already ticked.
    "enrol": {
        "label": "Class + Notes",
        "title": "Join the UGEE course.",
        "text": "Live REAP classes with recordings, SUPR notes, assignments, quizzes and a final mock. ₹1,499, one-time.",
        "button": "Get the course",
        "href": "/?course=class#packages",
    },
    # The demos sit in the portal under Resources > Study material, free for every signed-in student.
    # Signed-out visitors land on the dashboard after login, so the text must name the way there.
    "notes": {
        "label": "Free note demos",
        "title": "Open a REAP or SUPR demo.",
        "text": "Sign in to the mock portal with a free account, then open Resources and choose Study material.",
        "button": "Open the note demos",
        "href": "MOCK",
        "hash": "#resources/materials",
    },
    "interview": {
        "label": "Interview guidance",
        "title": "Walk into the interview prepared.",
        "text": "Personal interview preparation, portfolio review, SOP help and mock interviews with IIIT Hyderabad students.",
        "button": "Explore interview guidance",
        "href": "/?course=interview#packages",
    },
}

# Each call to action carries the sketch of what it offers and a short hand-written note.
# Notes only restate what the card itself says; no new claims.
CTA_ART = {
    "pyq": ("/pyq", "free, no login", "Free"),
    "mock": ("/guides/ugee-mock-test", "2 mocks, free", "Free"),
    "mockseries": ("/guides/ugee-mock-test", "starts with 2 free", "2 free"),
    "course": ("/ugee-course", "classes + notes", ""),
    "enrol": ("/ugee-course", "classes + notes", ""),
    "notes": ("/ugee-course#notes", "look before you pay", "Free"),
    "interview": ("/interview", "with IIITH students", ""),
}
SCRIBBLE_ARROW = ('<svg class="pg-scribble-arrow" width="34" height="20" viewBox="0 0 60 34" aria-hidden="true" focusable="false">'
                  '<path d="M56 4 C40 6 22 12 9 27" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'
                  '<path d="M7 16 L8 29 L20 27" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>')


def cta_extras(kind):
    path, note, stamp = CTA_ART[kind]
    stamp_html = '<span class="pg-stamp" aria-hidden="true">' + esc(stamp) + "</span>" if stamp else ""
    return covers.cover(path), '<span class="pg-scribble">' + SCRIBBLE_ARROW + esc(note) + "</span>", stamp_html

# Pages cut from the long SEO doc.
BIG_DOC_PAGES = [
    {
        "file": "prepare/study-plan.html", "path": "/prepare/study-plan",
        "start": "# **Build Your UGEE Study Plan", "end": "A structured breakdown of the subjects",
        "eyebrow": "UGEE Study Plan 2027", "accent": "for SUPR and REAP",
        "parent": ("Prepare", "/prepare"), "shift": 1, "cta": "mock",
        "related": [("UGEE Syllabus and Important Chapters", "/guides/ugee-syllabus"),
                    ("UGEE Exam Pattern and Cutoffs", "/guides/ugee-exam-pattern"),
                    ("UGEE Revision Strategy", "/prepare/revision-strategy"),
                    ("Understanding REAP", "/guides/ugee/reap")],
    },
    {
        "file": "guides/ugee-syllabus.html", "path": "/guides/ugee-syllabus",
        "start": "A structured breakdown of the subjects", "end": "Revision That Actually Works:",
        "eyebrow": "UGEE Syllabus 2027", "accent": "What You Actually Need to Prepare",
        "parent": ("Guides", "/guides"), "shift": 0, "cta": "mock",
        "related": [("UGEE Study Plan: SUPR and REAP", "/prepare/study-plan"),
                    ("UGEE Exam Pattern and Cutoffs", "/guides/ugee-exam-pattern"),
                    ("Physics for UGEE", "/guides/ugee/physics"),
                    ("Mathematics for UGEE", "/guides/ugee/mathematics")],
    },
    {
        "file": "prepare/revision-strategy.html", "path": "/prepare/revision-strategy",
        "start": "# Revision That Actually Works", "end": "EXAM PATTERN AND CUTOFFS:",
        "eyebrow": "UGEE Revision Strategy", "accent": "Actually Works",
        "parent": ("Prepare", "/prepare"), "shift": 0, "cta": "mock",
        "related": [("UGEE Study Plan: SUPR and REAP", "/prepare/study-plan"),
                    ("Common UGEE Mistakes", "/guides/common-ugee-mistakes"),
                    ("UGEE Books", "/guides/ugee-books"),
                    ("Weak Topics", "/prepare/weak-topics")],
    },
    {
        "file": "guides/ugee-exam-pattern.html", "path": "/guides/ugee-exam-pattern",
        "start": "# Understand the UGEE Exam Pattern", "end": None,
        "eyebrow": "UGEE Exam Pattern 2027", "accent": "Exam Pattern",
        "parent": ("Guides", "/guides"), "shift": 0, "cta": "mock",
        "related": [("UGEE Study Plan: SUPR and REAP", "/prepare/study-plan"),
                    ("UGEE Syllabus and Important Chapters", "/guides/ugee-syllabus"),
                    ("UGEE Important Dates", "/guides/ugee-important-dates"),
                    ("UGEE Admission Process", "/guides/ugee-admission-process")],
    },
]

META_RE = re.compile(
    r"^\**(SEO title|SEO Title|Meta description|Meta Description|URL|Suggested URL Slug|"
    r"Primary keywords?|Primary Keywords|Secondary keywords|Secondary Keywords|Last updated)"
    r"(?::\*\*|\*\*:|:)\s*(.*)$"
)
CALLOUT_KINDS = ("key takeaway", "the key takeaway", "note", "remember", "example", "tip", "warning",
                 "the important distinction", "important")


def updated(page):
    """A page's own date from front matter, else the site-wide UPDATED. Returns (iso, text)."""
    iso = page.get("updated")
    if not iso:
        return UPDATED, UPDATED_TEXT
    d = date.fromisoformat(iso)
    return iso, "{} {:%B %Y}".format(d.day, d)


def plain(s):
    return re.sub(r"\*\*|`", "", s).strip()


def esc(s):
    return html.escape(s, quote=True)


# ---------------------------------------------------------------- big doc
def big_doc_source(page, doc):
    a = doc.index(page["start"])
    b = doc.index(page["end"], a) if page["end"] else len(doc)
    meta, body = {}, []
    for line in doc[a:b].strip().split("\n"):
        m = META_RE.match(line.strip())
        if m:
            meta[m.group(1).lower()] = m.group(2).strip().strip("`")
        else:
            body.append(line)
    body = "\n".join(body)
    sub = ""
    if not body.lstrip().startswith("#"):
        first, _, body = body.strip().partition("\n")
        sub = first.strip()
    h1_line, _, body = body.strip().partition("\n")
    return {
        "title": meta["seo title"], "description": meta["meta description"],
        "h1": plain(h1_line.lstrip("#")), "sub": sub, "body": big_doc_markdown(body, page),
        "layout": "article",
    }


def weekly_cycle_to_steps(body):
    """The doc's weekly cycle uses indented paragraphs; turn it into a bold-lead ordered list."""
    pat = re.compile(r"(\d)\. \*\*(\w+)\*\*\s*\n\s*\n\s+(.+)")
    items = list(pat.finditer(body))
    if not items:
        return body
    lst = "\n".join("{}. **{}** {}".format(m.group(1), m.group(2), m.group(3).strip()) for m in items)
    return body[: items[0].start()] + "\n" + lst + "\n" + body[items[-1].end():]


def big_doc_markdown(body, page):
    out = []
    for line in body.split("\n"):
        s = line.strip()
        m = re.match(r"^(#{1,6})\s+(.*)$", s)
        if m:
            title = plain(m.group(2))
            if title.startswith("Priority ="):
                out += ["", '<p class="pg-formula">' + esc(title) + "</p>", ""]
                continue
            level = len(m.group(1)) + page["shift"]
            if title == "Prepare Smarter with AceIIIT":
                level = 2  # closing section, not a question inside the FAQ
            out.append("#" * min(level, 6) + " " + title)
            continue
        if re.match(r"^CLASS 1[12] · \d+ CHAPTERS$", s):
            out += ["", '<p class="pg-section-label">' + s.title().replace("Chapters", "chapters") + "</p>", ""]
            continue
        out.append(line)
    text = "\n".join(out)
    text = text.replace("# UGEE Syllabus: Physics, Chemistry & Mathematics\n",
                        "## UGEE Syllabus: Physics, Chemistry & Mathematics\n")
    text = re.sub(r"^## (Physics|Chemistry|Mathematics)$", r"### \1", text, flags=re.M)
    text = text.replace(r"\(5 \times 4!\)", "5 × 4!").replace(r"\(4!\)", "4!")
    a = text.find("**A hypothetical situation:**")
    b = text.find("**Correct answer: (C)**")
    if a != -1 and b != -1:
        b += len("**Correct answer: (C)**")
        text = text[:a] + '<div class="pg-question" markdown="1">\n\n' + text[a:b] + "\n\n</div>" + text[b:]
    text = weekly_cycle_to_steps(text)
    text = re.sub(r"^\s*---\s*\n", "", text)
    # Doc links to the site become relative.
    return text.replace(SITE + "/", "/")


# ---------------------------------------------------------------- page files
def page_file_source(md_path):
    raw = md_path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", raw, re.S)
    if not m:
        raise SystemExit("missing front matter: " + str(md_path))
    fm = {}
    for line in m.group(1).split("\n"):
        if ":" in line:
            k, _, v = line.partition(":")
            fm[k.strip()] = v.strip()
    rel = md_path.relative_to(PAGES_DIR).with_suffix("")
    path = "/" + rel.as_posix()
    parent = [p.strip() for p in fm.get("parent", "Guides | /guides").split("|")]
    related = []
    for item in filter(None, [r.strip() for r in fm.get("related", "").split(";")]):
        t, _, u = item.partition("|")
        related.append((t.strip(), u.strip()))
    for key in ("title", "description", "h1"):
        if not fm.get(key):
            raise SystemExit("front matter missing '{}' in {}".format(key, md_path))
    page = {
        "file": rel.as_posix() + ".html", "path": path, "eyebrow": fm.get("eyebrow", ""),
        "accent": fm.get("accent", ""), "parent": (parent[0], parent[1]), "cta": fm.get("cta", "mock"),
        "related": related, "schema": fm.get("schema", ""), "updated": fm.get("updated", ""), "published": fm.get("published", ""),
    }
    src = {"title": fm["title"], "description": fm["description"], "h1": fm["h1"],
           "sub": fm.get("sub", ""), "body": m.group(2), "layout": fm.get("layout", "article")}
    return page, src


# ---------------------------------------------------------------- rendering
def rail_html(slug):
    """Right rail for article pages: the two free ways to practise. Shown from 1200px up."""
    def card(label, title, text, href, button, cls=""):
        return ('<div class="pg-rail-card{}"><p class="pg-rail-label">{}</p><p class="pg-rail-title">{}</p><p>{}</p>'
                '<a href="{}">{} &rarr;</a></div>').format(cls, esc(label), esc(title), esc(text), esc(href), esc(button))
    cards = ""
    if PYQ_LIVE:
        cards += card("Free PYQ practice", "Past UGEE papers, solved",
                      "Sit a memory-based paper in an exam screen like the real one, or go question by question with hints.",
                      "/pyq", "Open PYQ practice", " is-paper")
    cards += card("Free mocks", "2 full UGEE mocks, free",
                  "Full SUPR + REAP mocks on signup, with solutions and performance analysis.",
                  "{}&utm_campaign={}&utm_content=rail".format(MOCK, slug), "Take a free mock")
    return '        <aside class="pg-rail" aria-label="Practise for UGEE">' + cards + "</aside>\n"


def final_cta_html(kind, c, href):
    art, note, stamp = cta_extras(kind)
    return ('      <div class="pg-cta has-art">' + stamp + '\n        <div class="pg-cta-text">\n        <p class="pg-cta-label">{}</p>\n'
            '        <h2><span class="pg-mark">{}</span></h2>\n        <p>{}</p>\n'
            '        <div class="pg-cta-go"><a href="{}">{} <span class="btn-arrow">&rarr;</span></a>{}</div>\n        </div>\n'
            '        <div class="pg-cta-art">{}</div>\n      </div>\n').format(
        esc(c["label"]), esc(c["title"]), esc(c["text"]), esc(href), esc(c["button"]), note, art)


def cta_card(kind, slug, n):
    c = CTAS[kind]
    href = c["href"] if c["href"] != "MOCK" else "{}&utm_campaign={}&utm_content=inline-{}".format(MOCK, slug, n)
    href += c.get("hash", "")
    art, note, stamp = cta_extras(kind)
    return ('<aside class="pg-inline-cta has-art">' + stamp + '<span class="pg-inline-cta-art">{}</span><div class="pg-inline-cta-body">'
            '<p class="pg-inline-cta-label">{}</p><p class="pg-inline-cta-title"><span class="pg-mark">{}</span></p><p>{}</p></div>'
            '<div class="pg-cta-go"><a class="btn btn-primary" href="{}">{} <span class="btn-arrow">&rarr;</span></a>{}</div></aside>').format(
        art, esc(c["label"]), esc(c["title"]), esc(c["text"]), esc(href), esc(c["button"]), note)


def to_html(body, slug):
    n = [0]

    def cta(m):
        if m.group(1) == "pyq" and not PYQ_LIVE:
            return "\n"
        n[0] += 1
        return "\n\n" + cta_card(m.group(1), slug, n[0]) + "\n\n"

    body = re.sub(r"^\[\[cta:(\w+)\]\]\s*$", cta, body, flags=re.M)

    def fig(m):
        parts = [x.strip() for x in m.group(1).split("|")]
        return "\n\n" + covers.figure(parts[0], esc(parts[1]) if len(parts) > 1 else "", parts[2:]) + "\n\n"

    body = re.sub(r"^\[\[figure:(.+?)\]\]\s*$", fig, body, flags=re.M)
    # Lists need a blank line before them in markdown.
    lines, out = body.split("\n"), []
    for line in lines:
        s = line.strip()
        if re.match(r"^(\d+\.|-)\s", s) and out and out[-1].strip() and not re.match(r"^(\d+\.|-)\s", out[-1].strip()) \
                and not out[-1].startswith((" ", "\t")):
            out.append("")
        out.append(line)
    body = "\n".join(out)

    k = [0]

    def mock_link(m):
        k[0] += 1
        return "]({}&utm_campaign={}&utm_content=link-{})".format(MOCK, slug, k[0])

    body = re.sub(r"\]\(MOCK\)", mock_link, body)
    body = re.sub(r"\]\((https://mock\.aceiiit\.in/\?utm_source=aceiiit\.in&utm_medium=guide&utm_campaign=[^)]+)\)",
                  lambda m: "](" + m.group(1) + ")", body)

    md = markdown.Markdown(extensions=["tables", "toc", "md_in_html", "sane_lists"],
                           extension_configs={"toc": {"toc_depth": "2-3"}})
    out = md.convert(body)
    toc = [(t["id"], t["name"]) for t in md.toc_tokens]

    out = out.replace("<table>", '<div class="table-wrap" role="region" tabindex="0"><table>').replace("</table>", "</table></div>")
    out = re.sub(r'<a href="(https?://(?!mock\.aceiiit\.in|www\.aceiiit\.in)[^"]+)"',
                 r'<a href="\1" target="_blank" rel="noopener noreferrer"', out)

    def classify_list(m):
        tag, inner = m.group(1), m.group(2)
        items = re.findall(r"<li>(.*?)</li>", inner, re.S)
        if items and all(re.match(r"\s*(<p>)?\s*<strong>", i) for i in items):
            # Card titles read as headings: drop the trailing colon of the bold lead.
            inner = re.sub(r"(<li>\s*(?:<p>)?\s*<strong>[^<]*?):(</strong>)(\s*)([a-z])?",
                           lambda m: m.group(1) + m.group(2) + m.group(3) + (m.group(4) or "").upper(), inner)
            return '<{} class="{}">{}</{}>'.format(tag, "pg-steps" if tag == "ol" else "pg-leads", inner, tag)
        return m.group(0)

    out = re.sub(r"<(ul|ol)>((?:(?!<(?:ul|ol)[ >]).)*?)</\1>", classify_list, out, flags=re.S)

    def callout(m):
        inner = m.group(1)
        lead = re.match(r"\s*<p><strong>([^<:]+):?</strong>", inner)
        kind = "note"
        if lead and lead.group(1).strip().lower().rstrip(":") in CALLOUT_KINDS:
            kind = "takeaway" if "takeaway" in lead.group(1).lower() or "important" in lead.group(1).lower() else \
                lead.group(1).strip().lower().split()[-1].rstrip(":")
        return '<aside class="pg-callout pg-callout--{}">{}</aside>'.format(kind, inner)

    # Paragraphs that open with a bold lead such as "The key takeaway:" become callouts too.
    out = re.sub(r"(?<!<blockquote>\n)<p><strong>((?:The key takeaway|Key takeaway|Remember|The important distinction|One important distinction|A note on prioritisation|Note)[^<]*)</strong>(.*?)</p>",
                 r'<aside class="pg-callout pg-callout--takeaway"><p><strong>\1</strong>\2</p></aside>', out, flags=re.S)
    out = re.sub(r"<blockquote>(.*?)</blockquote>", callout, out, flags=re.S)
    return out, toc


def faq_items(article_html):
    m = re.search(r'<h2 id="[^"]*">Frequently [Aa]sked [Qq]uestions[^<]*</h2>(.*?)(?=<h2 |$)', article_html, re.S)
    if not m:
        return []
    items = []
    for _, q, a in re.findall(r"<h([34])[^>]*>(.*?)</h\1>(.*?)(?=<h[34]|$)", m.group(1), re.S):
        q = re.sub(r"^\d+\.\s*", "", html.unescape(re.sub(r"<[^>]+>", "", q))).strip()
        a = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", a))).strip()
        if q and a:
            items.append((q, a))
    return items


def mark_faq(article_html):
    return re.sub(r'(<h2 id="[^"]*">Frequently [Aa]sked [Qq]uestions[^<]*</h2>)(.*?)(?=<h2 |$)',
                  lambda m: m.group(1) + '<div class="pg-faq">' + m.group(2) + "</div>", article_html, flags=re.S)


def word_count(s):
    return len(re.sub(r"<[^>]+>", " ", s).split())


def byline(minutes, page):
    imgs = "".join('<img src="{}" alt="{}" width="40" height="40" loading="lazy">'.format(a["img"], esc(a["name"]))
                   for a in AUTHORS)
    names = " and ".join('<a href="/about">{}</a> <span class="pg-byline-cred">{}</span>'.format(
        esc(a["name"]), esc(a["credential"])) for a in AUTHORS)
    return ('<div class="pg-byline"><span class="pg-byline-avatars">{}</span><div class="pg-byline-text">'
            '<span>By {}</span><span class="pg-byline-meta">IIIT Hyderabad CS Dual Degree · Updated '
            '<time datetime="{}">{}</time> · {} min read</span></div></div>').format(imgs, names, *updated(page), minutes)


def h1_html(h1, accent):
    """Headline plus deck. The H1 text is unchanged (it is the page's SEO title); a title
    with a colon shows the part after it as a smaller deck line. The red italic accent
    is kept only when it falls in the headline itself."""
    def accented(text):
        if accent and accent in text:
            a = text.index(accent)
            return esc(text[:a]) + "<em>" + esc(accent) + "</em>" + esc(text[a + len(accent):])
        return esc(text)
    if ": " in h1:
        head, deck = h1.split(": ", 1)
        return accented(head) + '<span class="pg-h1-colon">:</span><span class="pg-h1-deck"> ' + esc(deck) + "</span>"
    return accented(h1)


def schema(page, src, faqs):
    url = SITE + page["path"]
    crumb_name = page["eyebrow"] or src["h1"]
    graph = [
        {"@type": "Article", "headline": src["h1"], "description": src["description"], "url": url,
         "mainEntityOfPage": url, "image": og_image(page), "inLanguage": "en-IN", "datePublished": page.get("published") or updated(page)[0], "dateModified": updated(page)[0],
         "author": [{"@type": "Person", "name": a["name"], "description": a["desc"], "image": SITE + a["img"],
                     "url": SITE + "/about", "alumniOf": {"@type": "CollegeOrUniversity", "name": "IIIT Hyderabad"}}
                    for a in AUTHORS],
         "publisher": {"@type": "Organization", "name": "AceIIIT", "url": SITE + "/"}},
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": page["parent"][0], "item": SITE + page["parent"][1]},
            {"@type": "ListItem", "position": 3, "name": crumb_name, "item": url}]},
    ]
    if page["parent"][1] == "/":
        graph[1]["itemListElement"] = [graph[1]["itemListElement"][0],
                                       {"@type": "ListItem", "position": 2, "name": crumb_name, "item": url}]
    if src["layout"] == "hub":
        graph[0]["@type"] = "CollectionPage"
        graph[0].pop("headline")
        graph[0]["name"] = src["h1"]
    if page.get("schema") == "course":
        # Facts only, all visible on the page. The schedule is tentative, so no dates are marked up.
        graph.append({
            "@type": "Course", "@id": url + "#course", "name": COURSE["name"], "description": src["description"], "url": url,
            "inLanguage": "en-IN", "teaches": COURSE["teaches"],
            "provider": {"@type": "Organization", "@id": ORG_ID, "name": "AceIIIT", "url": SITE + "/"},
            "offers": {"@type": "Offer", "category": "Paid", "price": COURSE["price"], "priceCurrency": "INR", "url": url},
            "hasCourseInstance": {"@type": "CourseInstance", "courseMode": "Online", "courseWorkload": COURSE["workload"]}})
        graph[0]["about"] = {"@id": url + "#course"}
    if faqs:
        graph.append({"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faqs]})
    data = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=2)
    return '<script type="application/ld+json">\n' + data.replace("</", "<\\/") + "\n</script>"


def head_tags(page, src, faqs):
    url = SITE + page["path"]
    t, d = esc(src["title"]), esc(src["description"])
    return "\n".join([
        "  <title>" + t + "</title>",
        '  <meta name="description" content="' + d + '">',
        '  <link rel="canonical" href="' + url + '">',
        '  <meta name="author" content="' + esc(", ".join(a["name"] for a in AUTHORS)) + '">',
        '  <meta property="og:type" content="article">',
        '  <meta property="og:site_name" content="AceIIIT">',
        '  <meta property="og:locale" content="en_IN">',
        '  <meta property="og:title" content="' + t + '">',
        '  <meta property="og:description" content="' + d + '">',
        '  <meta property="og:url" content="' + url + '">',
        '  <meta property="article:modified_time" content="' + updated(page)[0] + '">',
        '  <meta property="og:image" content="' + og_image(page) + '">',
        '  <meta property="og:image:width" content="1200">',
        '  <meta property="og:image:height" content="630">',
        '  <meta property="og:image:alt" content="' + t + '">',
        '  <meta name="robots" content="max-image-preview:large">',
        '  <meta name="twitter:card" content="summary_large_image">',
        '  <link rel="apple-touch-icon" href="/apple-touch-icon.png">',
        '  <link rel="manifest" href="/site.webmanifest">',
        '  <meta name="twitter:title" content="' + t + '">',
        '  <meta name="twitter:description" content="' + d + '">',
        "  " + schema(page, src, faqs),
    ])


def related_card(title, url):
    path = url.split("#")[0].rstrip("/") or "/"
    art = '<span class="pg-related-art">' + covers.cover(path) + "</span>" if covers.has_cover(path) else ""
    section = SECTION_NAMES.get(path.strip("/").split("/")[0], "Guide")
    meta = section + (" · {} min read".format(MINUTES[path]) if path in MINUTES else "")
    return ('<a class="pg-related-card{}" href="{}">{}<span class="pg-related-body"><span class="pg-related-meta">{}</span>'
            '<span class="pg-related-title">{}</span><span class="pg-related-arrow" aria-hidden="true">&rarr;</span></span></a>').format(
        " has-art" if art else "", esc(url), art, esc(meta), esc(title))


def hub_card_art(article_html):
    """Hub pages: each lead card that links to a page gets that page's cover on top."""
    def add(m):
        href = m.group(2)
        path = href.split("#")[0].rstrip("/")
        if not covers.has_cover(path):
            return m.group(0)
        return '<li class="has-art"><a class="pg-lead-art" href="{}" tabindex="-1" aria-hidden="true">{}</a>{}'.format(
            href, covers.cover(path), m.group(1))
    return re.sub(r'<li>((?:<p>)?<strong><a href="(/[^"]+)")', add, article_html)


def og_image(page):
    slug = page["path"].strip("/").replace("/", "-")
    if (OG_DIR / (slug + ".jpg")).exists():
        return SITE + "/assets/og/pages/" + slug + ".jpg"
    return SITE + "/assets/og/aceiiit-og.png"


def render_main(page, src):
    slug = page["path"].strip("/").replace("/", "-")
    article, toc = to_html(src["body"], slug)
    if src["layout"] == "hub":
        article = hub_card_art(article)
    faqs = faq_items(article)
    article = mark_faq(article)
    minutes = max(1, math.ceil(word_count(article) / 200))
    hub = src["layout"] == "hub"

    middle = "" if page["parent"][1] == "/" else '<a href="{}">{}</a><span aria-hidden="true">/</span>'.format(
        esc(page["parent"][1]), esc(page["parent"][0]))
    crumbs = ('<nav class="pg-crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span>'
              '{}<span aria-current="page">{}</span></nav>').format(middle, esc(page["eyebrow"] or src["h1"]))
    art = ""
    if covers.has_cover(page["path"]):
        art = '        <div class="pg-hero-art">' + covers.cover(page["path"], "Illustration: " + src["h1"]) + "</div>\n"
    hero = ('      <header class="pg-hero pg-hero--article{}">\n        <div class="pg-hero-text">\n        {}\n'
            '        <p class="pg-hero-eyebrow">{}</p>\n        <h1>{}</h1>\n{}        {}\n        </div>\n{}      </header>\n').format(
        " pg-hero--art" if art else "", crumbs, esc(page["eyebrow"]), h1_html(src["h1"], page["accent"]),
        '        <p class="pg-hero-sub">' + esc(src["sub"]) + "</p>\n" if src["sub"] else "",
        "" if hub else byline(minutes, page), art)

    toc_items = [(i, n) for i, n in toc if not hub]
    toc_html = ""
    if len(toc_items) >= 3:
        toc_html = ('<details class="pg-toc"><summary>On this page</summary><ol>' + "".join(
            '<li><a href="#{}">{}</a></li>'.format(i, esc(html.unescape(n))) for i, n in toc_items) + "</ol></details>")

    related = ""
    if page["related"]:
        related = ('      <section class="pg-related" aria-label="Related guides">\n        <p class="pg-related-label">Keep reading</p>\n'
                   '        <div class="pg-related-grid">' + "".join(related_card(t, u) for t, u in page["related"]) +
                   "</div>\n      </section>\n")
    c = CTAS[page["cta"]]
    href = c["href"] if c["href"] != "MOCK" else "{}&utm_campaign={}&utm_content=page-cta".format(MOCK, slug)
    final = final_cta_html(page["cta"], c, href)

    layout_cls = "pg-layout pg-layout--hub" if hub or not toc_html else "pg-layout"
    # Every article page gets a practice rail on wide screens (page.css); hubs use the width for cards.
    rail = "" if hub else rail_html(slug)
    if rail:
        layout_cls += " has-rail"
    main = ('  <main class="page-main pg-article-page">\n    ' + covers.DEFS + '\n    <div class="pg-progress" aria-hidden="true"><span></span></div>\n'
            '    <div class="page-container wide">\n\n' + hero +
            '      <div class="' + layout_cls + '">\n        ' + toc_html + '\n        <article class="pg-article' + (" pg-article--hub" if hub else "") + '">\n'
            + article + "\n        </article>\n" + rail + "      </div>\n" + related + final + "\n    </div>\n  </main>")
    return main, faqs


def ensure_page_file(page):
    """New pages start as a copy of an existing guide page (same head assets, header and footer)."""
    target = ROOT / page["file"]
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text((ROOT / "guides" / "ugee-syllabus.html").read_text(encoding="utf-8"), encoding="utf-8")
        print("new  ", page["file"])


def write_page(page, src):
    main, faqs = render_main(page, src)
    path = ROOT / page["file"]
    text = path.read_text(encoding="utf-8")
    hs, he = text.index("<head>"), text.index("</head>")
    head = re.sub(r"\s*<script type=\"application/ld\+json\">.*?</script>", "", text[hs:he], flags=re.S)
    kept = "\n".join(l for l in head.split("\n")[1:] if l.strip() and not re.search(
        r"<title>|name=\"description\"|rel=\"canonical\"|property=\"og:|name=\"twitter:|name=\"author\"|property=\"article:|rel=\"apple-touch-icon\"|rel=\"manifest\"|name=\"robots\"", l))
    text = text[:hs] + "<head>\n" + kept + "\n" + head_tags(page, src, faqs) + "\n" + text[he:]
    text = re.sub(r"  <main class=\"page-main[^\"]*\">.*?</main>", lambda _: main, text, count=1, flags=re.S)
    if "/js/article.js" not in text:
        text = text.replace('<script src="/js/nav.js" defer></script>',
                            '<script src="/js/nav.js" defer></script>\n  <script src="/js/article.js" defer></script>')
    path.write_text(text, encoding="utf-8")
    print("built {:45} {:5} words  {} faqs".format(page["file"], word_count(main), len(faqs)))


# ---------------------------------------------------------------- static pages
ORG_ID = SITE + "/#org"
STATIC_PAGES = {
    "index.html": ("/", "UGEE 2027 Preparation and Free Mock Tests | AceIIIT",
                   "Prepare for IIIT Hyderabad UGEE 2027 with SUPR and REAP strategy, syllabus, previous-year questions and full-length mock tests. 2 free mocks on signup.",
                   "website"),
    "about.html": ("/about", "About AceIIIT: UGEE Prep Built by IIIT Hyderabad Students",
                   "AceIIIT is a UGEE preparation platform built by IIIT Hyderabad students who cleared the exam: guides, mock tests, analysis and interview preparation.",
                   "website"),
    "contact.html": ("/contact", "Contact AceIIIT Support | AceIIIT",
                     "Contact AceIIIT for help with courses, mock tests, accounts and billing. Email support@aceiiit.in, or hello@aceiiit.in for partnerships and press.",
                     "website"),
    "privacy.html": ("/privacy", "Privacy Policy | AceIIIT",
                     "How AceIIIT collects, uses and protects your data on www.aceiiit.in and the AceIIIT Mock Portal, including Google sign-in and Calendar data.",
                     "website"),
    "terms.html": ("/terms", "Terms of Service | AceIIIT",
                   "The terms for using AceIIIT: lawful use, keeping your account secure, intellectual property in our course materials and changes to the service.",
                   "website"),
    "analytics.html": ("/analytics", "Performance Intelligence: Why You Lose Marks in UGEE Mocks | AceIIIT",
                       "AceIIIT Performance Intelligence turns your UGEE mock attempts into a picture of why you lose marks: knowledge, execution, difficulty, behaviour, trajectory.",
                       "website"),
    "refund.html": ("/refund", "Cancellation and Refund Policy | AceIIIT",
                    "AceIIIT's cancellation and refund policy: digital purchases are final, and billing errors such as duplicate payments are reviewed case by case.",
                    "website"),
}
# Pages that must stay out of search results (served with X-Robots-Tag from vercel.json too).
NOINDEX = {"404", "admin", "checkout", "dashboard", "aceiiit-testimonials"}


def org_schema():
    graph = [
        {"@type": "Organization", "@id": ORG_ID, "name": "AceIIIT", "alternateName": ["Ace IIIT", "ACEIIIT"],
         "url": SITE + "/", "logo": SITE + "/assets/brand/aceiiit-logo-512.png", "email": "support@aceiiit.in",
         "sameAs": ["https://www.youtube.com/@aceiiit", "https://www.instagram.com/aceiiit",
                    "https://www.linkedin.com/company/aceiiit"]},
        {"@type": "WebSite", "@id": SITE + "/#website", "name": "AceIIIT",
         "alternateName": ["Ace IIIT", "aceiiit.in"], "url": SITE + "/", "publisher": {"@id": ORG_ID}},
    ]
    data = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=2)
    return '<script type="application/ld+json">\n' + data.replace("</", "<\\/") + "\n</script>"


def write_static_heads():
    """Canonical, description, share tags and icons for pages that are not built from markdown."""
    for name, (path, title, desc, kind) in STATIC_PAGES.items():
        f = ROOT / name
        text = f.read_text(encoding="utf-8")
        hs, he = text.index("<head>"), text.index("</head>")
        head = re.sub(r"\s*<script type=\"application/ld\+json\">.*?</script>", "", text[hs:he], flags=re.S)
        kept = "\n".join(l for l in head.split("\n")[1:] if l.strip() and not re.search(
            r"<title>|name=\"description\"|rel=\"canonical\"|property=\"og:|name=\"twitter:|rel=\"apple-touch-icon\"|rel=\"manifest\"", l))
        url = SITE + path
        tags = [
            "  <title>" + esc(title) + "</title>",
            '  <meta name="description" content="' + esc(desc) + '">',
            '  <link rel="canonical" href="' + url + '">',
            '  <meta property="og:type" content="' + kind + '">',
            '  <meta property="og:site_name" content="AceIIIT">',
            '  <meta property="og:locale" content="en_IN">',
            '  <meta property="og:title" content="' + esc(title) + '">',
            '  <meta property="og:description" content="' + esc(desc) + '">',
            '  <meta property="og:url" content="' + url + '">',
            '  <meta property="og:image" content="' + SITE + '/assets/og/aceiiit-og.png">',
            '  <meta property="og:image:width" content="1200">',
            '  <meta property="og:image:height" content="630">',
            '  <meta name="twitter:card" content="summary_large_image">',
            '  <link rel="apple-touch-icon" href="/apple-touch-icon.png">',
            '  <link rel="manifest" href="/site.webmanifest">',
        ]
        if name == "index.html":
            tags.append("  " + org_schema())
        text = text[:hs] + "<head>\n" + kept + "\n" + "\n".join(tags) + "\n" + text[he:]
        f.write_text(text, encoding="utf-8")
        print("head  ", name)


# ---------------------------------------------------------------- sitemap
# /analytics redirects to /analyse/performance-intelligence (vercel.json), so it is not listed.
SITEMAP_SKIP = NOINDEX | {"analytics"}
SITEMAP_DIRS = ["", "guides", "guides/ugee", "guides/ugee/chemistry", "guides/ugee/mathematics",
                "guides/ugee/physics", "prepare", "interview", "analyse"]


def git_date(f):
    """Last commit date of a page's source; today's date when it has uncommitted changes."""
    import subprocess
    src = f
    md = PAGES_DIR / f.relative_to(ROOT).with_suffix(".md")
    if md.exists():
        src = md
    rel = str(src.relative_to(ROOT))
    dirty = subprocess.run(["git", "status", "--porcelain", "--", rel, str(f.relative_to(ROOT))], cwd=ROOT,
                           capture_output=True, text=True).stdout.strip()
    if dirty:
        return UPDATED
    out = subprocess.run(["git", "log", "-1", "--format=%cs", "--", rel], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    return out or UPDATED


def write_sitemap(built):
    urls = []
    for d in SITEMAP_DIRS:
        for f in sorted((ROOT / d).glob("*.html")):
            if d == "" and f.stem in SITEMAP_SKIP:
                continue
            path = "/" if (d == "" and f.stem == "index") else "/" + (d + "/" if d else "") + f.stem
            lastmod = "\n    <lastmod>" + git_date(f) + "</lastmod>"
            urls.append("  <url>\n    <loc>" + SITE + path + "</loc>" + lastmod + "\n  </url>")
    (ROOT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n'
                                      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                      + "\n".join(urls) + "\n</urlset>\n", encoding="utf-8")
    print("built sitemap.xml", len(urls), "urls")


def all_sources():
    doc = BIG_DOC.read_text(encoding="utf-8")
    out = [(page, big_doc_source(page, doc)) for page in BIG_DOC_PAGES]
    for md_path in sorted(PAGES_DIR.rglob("*.md")) if PAGES_DIR.exists() else []:
        out.append(page_file_source(md_path))
    for page, src in out:
        if src["layout"] != "hub":
            MINUTES[page["path"]] = max(1, math.ceil(word_count(to_html(src["body"], "x")[0]) / 200))
    return out


# Footer "Login": students sign in on the mock portal, not on the checkout page.
LOGIN_URL = "https://mock.aceiiit.in/login"

# Footer link columns, left to right. Keep every group to about 7 links so the columns stay level;
# groups in the same inner list share one column (stacked) on wide screens.
FOOTER_COLUMNS = [
    [("PREPARE", [
        ("/prepare/study-plan", "Study Plans"),
        ("/guides/ugee-preparation", "UGEE Preparation"),
        ("/prepare/90-day-ugee-plan", "90-Day Plan"),
        ("/prepare/60-day-ugee-plan", "60-Day Plan"),
        ("/prepare/30-day-ugee-plan", "30-Day Plan"),
        ("/prepare/weak-topics", "Weak Topics"),
        ("/prepare/revision-strategy", "Revision"),
    ])],
    [("PRACTICE", [
        ("/pyq", "PYQ Practice"),
        (PYQ_GUIDE_HREF, "Previous Year Papers"),
        ("/guides/how-to-use-mock-tests", "Mock Test Strategy"),
        ("/analyse/mock-test-analysis", "Mock Test Analysis"),
        ("/analyse", "Analyse Your Mocks"),
        ("/prepare/question-selection", "Question Selection"),
        ("/prepare/time-management", "Time Management"),
    ])],
    [("UGEE EXAM", [
        ("/guides/ugee", "Complete UGEE Guide"),
        ("/guides/ugee-syllabus", "UGEE Syllabus"),
        ("/guides/ugee-exam-pattern", "Exam Pattern"),
        ("/guides/ugee-cutoff", "UGEE Cutoff"),
        ("/guides/ugee-admission-process", "Admission Process"),
        ("/guides/ugee-vs-jee", "UGEE vs JEE"),
        ("/guides/iiit-hyderabad-dual-degree-branches", "Dual Degree Branches"),
    ])],
    [("RESOURCES", [
        ("/guides#subjects", "Subject Guides"),
        ("/guides/ugee/mathematics", "Mathematics"),
        ("/guides/ugee/physics", "Physics"),
        ("/guides/ugee/chemistry", "Chemistry"),
        ("/guides/ugee-books", "Best Books"),
        ("/guides/common-ugee-mistakes", "Common Mistakes"),
    ])],
    [("INTERVIEW", [
        ("/interview/ugee-interview", "UGEE Interview"),
        ("/interview/ugee-interview-questions", "Interview Questions"),
        ("/interview/mock-interview", "Mock Interview"),
    ]),
     ("ACEIIIT", [
        ("/ugee-course", "UGEE Course"),
        ("/about", "About"),
        ("/contact", "Support"),
        (LOGIN_URL, "Login"),
    ])],
]


def footer_columns_html():
    def group(title, links, pad):
        items = "".join('{}    <li><a href="{}">{}</a></li>\n'.format(pad, u, n) for u, n in links if u != "/pyq" or PYQ_LIVE)
        return ('{0}<div class="footer-col">\n{0}  <h4 class="footer-col-title">{1}</h4>\n{0}  <ul class="footer-links">\n'
                '{2}{0}  </ul>\n{0}</div>\n').format(pad, title, items)
    out = []
    for groups in FOOTER_COLUMNS:
        if len(groups) == 1:
            out.append(group(*groups[0], " " * 6))
        else:
            out.append('      <div class="footer-stack">\n' + "".join(group(*g, " " * 8) for g in groups) + "      </div>\n")
    return "\n".join(out)


def write_footer_links():
    """Footer: write FOOTER_COLUMNS into every page that has the shared footer."""
    columns = footer_columns_html()
    changed = 0
    for f in ROOT.rglob("*.html"):
        rel = f.relative_to(ROOT).as_posix()
        if rel.startswith(("node_modules/", "api/", "web/", "saas/", ".claude/")):
            continue
        text = f.read_text(encoding="utf-8")
        if '<footer class="site-footer">' not in text:
            continue
        out, n = re.subn(r'[ \t]*<div class="footer-(?:col|stack)">.*?</div>\s*<div class="footer-bottom">',
                         lambda m: columns + '    </div>\n\n    <div class="footer-bottom">', text, count=1, flags=re.S)
        assert n == 1, rel
        if out != text:
            f.write_text(out, encoding="utf-8")
            changed += 1
    if changed:
        print("footer links", changed, "pages")


def write_karvon_credit():
    """Footer: every page carries the "Powered by KARVON.STUDIO" credit from the home page,
    with its script. Generated pages were copied from guides made before the credit existed."""
    home = (ROOT / "index.html").read_text(encoding="utf-8")
    m = re.search(r'<a class="karvon-credit".*?</a>', home, re.S)
    if not m:
        return
    credit, script = m.group(0), '<script src="/js/karvon-credit.js" defer></script>'
    changed = 0
    for f in ROOT.rglob("*.html"):
        rel = f.relative_to(ROOT).as_posix()
        if rel.startswith(("node_modules/", "api/", "web/", "saas/", ".claude/", "assets/")) or rel in (
                "admin.html", "checkout.html", "dashboard.html", "aceiiit-testimonials.html"):
            continue
        html = f.read_text(encoding="utf-8")
        if "karvon-credit" in html or '<div class="footer-bottom">' not in html:
            continue
        out = re.sub(r'([ \t]*)(<div class="copyright">.*?</div>)', lambda k: k.group(0) + "\n" + k.group(1) + credit, html, count=1, flags=re.S)
        out = out.replace('<script src="/js/nav.js" defer></script>', '<script src="/js/nav.js" defer></script>\n  ' + script, 1)
        if out != html:
            f.write_text(out, encoding="utf-8")
            changed += 1
    if changed:
        print("karvon credit", changed, "pages")


# "Keep reading" on /pyq pages: same cards (cover art, reading time) as the guides.
PYQ_RELATED = [
    ("UGEE Previous Year Papers and How to Use Them", "/guides/ugee-previous-year-papers"),
    ("UGEE Exam Pattern and Cutoffs", "/guides/ugee-exam-pattern"),
    ("UGEE Question Selection Strategy", "/prepare/question-selection"),
]


def write_pyq_shell():
    """Give the API the site's page shell (head assets, header, footer) for /pyq pages.

    The API renders PYQ pages at request time, so it needs the same header and footer as
    the built pages. Written as a TypeScript module so it is bundled with the function.
    """
    src = (ROOT / "guides" / "ugee-previous-year-papers.html").read_text(encoding="utf-8")
    head_start = src.index('<link href="/css/page.css" rel="stylesheet">') + len('<link href="/css/page.css" rel="stylesheet">')
    head_end = src.index("</head>")
    main_start = src.index("<main")
    main_end = src.index("</main>") + len("</main>")
    shell = (src[:head_start] + '\n  <link href="/css/pyq.css" rel="stylesheet">\n<!--PYQ_HEAD-->\n' + src[head_end:main_start]
             + "<!--PYQ_MAIN-->" + src[main_end:])
    shell = re.sub(r"<title>.*?</title>", "", shell, flags=re.S)
    shell = shell.replace('<script src="/js/article.js" defer></script>', '<!--PYQ_SCRIPTS-->')
    shell = shell.replace('<a href="/pyq">Previous Year Papers</a>', '<a href="{}">Previous Year Papers</a>'.format(PYQ_GUIDE_HREF))
    for marker in ("<!--PYQ_HEAD-->", "<!--PYQ_MAIN-->", "<!--PYQ_SCRIPTS-->"):
        assert shell.count(marker) == 1, marker
    out = ROOT / "api" / "src" / "pyq" / "shell.generated.ts"
    body = ("// Generated by build_guides.py (write_pyq_shell). Do not edit by hand.\n"
            "// The site page shell for server-rendered /pyq pages.\n"
            "export const PYQ_LIVE = {};\n"
            "export const SHELL = {};\n"
            "export const RELATED_HTML = {};\n"
            "export const HUB_COVER = {};\n"
            "export const MOCK_CTA_ART = {};\n").format(
                "true" if PYQ_LIVE else "false", json.dumps(shell),
                json.dumps(covers.DEFS + '<section class="pg-related" aria-label="Related guides"><p class="pg-related-label">Keep reading</p>'
                           '<div class="pg-related-grid">' + "".join(related_card(t, u) for t, u in PYQ_RELATED) + "</div></section>"),
                json.dumps(covers.cover("/pyq", "Illustration: a UGEE question paper beside an exam question palette")),
                json.dumps(cta_extras("mock")))
    if not out.exists() or out.read_text(encoding="utf-8") != body:
        out.write_text(body, encoding="utf-8")
        print("built", out.relative_to(ROOT))


def main():
    import sys
    sources = all_sources()
    # --only docs/pages/a.md docs/pages/b.md   builds just those pages (no big doc, no sitemap).
    if "--only" in sys.argv:
        for arg in sys.argv[sys.argv.index("--only") + 1:]:
            page, src = page_file_source(Path(arg).resolve())
            ensure_page_file(page)
            write_page(page, src)
        return
    built = set()
    for page, src in sources:
        ensure_page_file(page)
        write_page(page, src)
        built.add(page["path"])
    write_static_heads()
    write_sitemap(built)
    write_footer_links()
    write_karvon_credit()
    write_pyq_shell()


if __name__ == "__main__":
    main()
