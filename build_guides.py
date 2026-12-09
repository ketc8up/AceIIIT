"""Build the long-form UGEE guide pages from docs/ugee-seo-content.md.

Usage: python3 build_guides.py

The markdown doc is the source of truth. For each page this script keeps the
page's existing header and footer, and replaces its <head> SEO tags and its
<main> content. Re-run it after editing the doc.
"""
import html
import json
import re
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent
DOC = ROOT / "docs" / "ugee-seo-content.md"
SITE = "https://www.aceiiit.in"
MOCK = "https://mock.aceiiit.in/?utm_source=aceiiit.in&utm_medium=guide"
UPDATED = "2026-12-09"
UPDATED_TEXT = "9 December 2026"

AUTHORS = [
    {
        "name": "Uman Debnath",
        "credential": "UGEE AIR 2",
        "img": "/assets/images/uman.jpg",
        "desc": "Mentor at AceIIIT. IIIT Hyderabad CS Dual Degree, UGEE AIR 2.",
    },
    {
        "name": "Priyanshu Sekhar De",
        "credential": "UGEE AIR 176",
        "img": "/assets/images/priyanshu.jpg",
        "desc": "Mentor at AceIIIT. IIIT Hyderabad CS Dual Degree, UGEE AIR 176.",
    },
]

# Each page: where its text starts and ends in the doc, and where it is written.
PAGES = [
    {
        "file": "prepare/study-plan.html",
        "path": "/prepare/study-plan",
        "start": "# **Build Your UGEE Study Plan",
        "end": "A structured breakdown of the subjects",
        "eyebrow": "UGEE Study Plan 2027",
        "parent": ("Prepare", "/prepare"),
        "shift": 1,
        "faq": True,
        "related": [
            ("UGEE Syllabus and Important Chapters", "/guides/ugee-syllabus"),
            ("UGEE Exam Pattern and Cutoffs", "/guides/ugee-exam-pattern"),
            ("UGEE Revision Strategy", "/prepare/revision-strategy"),
            ("Understanding REAP", "/guides/ugee/reap"),
            ("How to Use Mock Tests", "/guides/how-to-use-mock-tests"),
        ],
    },
    {
        "file": "guides/ugee-syllabus.html",
        "path": "/guides/ugee-syllabus",
        "start": "A structured breakdown of the subjects",
        "end": "Revision That Actually Works:",
        "eyebrow": "UGEE Syllabus 2027",
        "parent": ("Guides", "/guides"),
        "shift": 0,
        "related": [
            ("UGEE Study Plan: SUPR and REAP", "/prepare/study-plan"),
            ("UGEE Exam Pattern and Cutoffs", "/guides/ugee-exam-pattern"),
            ("Physics for UGEE", "/guides/ugee/physics"),
            ("Chemistry for UGEE", "/guides/ugee/chemistry"),
            ("Mathematics for UGEE", "/guides/ugee/mathematics"),
        ],
    },
    {
        "file": "prepare/revision-strategy.html",
        "path": "/prepare/revision-strategy",
        "start": "# Revision That Actually Works",
        "end": "EXAM PATTERN AND CUTOFFS:",
        "eyebrow": "UGEE Revision Strategy",
        "parent": ("Prepare", "/prepare"),
        "shift": 0,
        "related": [
            ("UGEE Study Plan: SUPR and REAP", "/prepare/study-plan"),
            ("UGEE Syllabus and Important Chapters", "/guides/ugee-syllabus"),
            ("Common UGEE Mistakes", "/guides/common-ugee-mistakes"),
            ("UGEE Books", "/guides/ugee-books"),
        ],
    },
    {
        "file": "guides/ugee-exam-pattern.html",
        "path": "/guides/ugee-exam-pattern",
        "start": "# Understand the UGEE Exam Pattern",
        "end": None,
        "eyebrow": "UGEE Exam Pattern 2027",
        "parent": ("Guides", "/guides"),
        "shift": 0,
        "related": [
            ("UGEE Study Plan: SUPR and REAP", "/prepare/study-plan"),
            ("UGEE Syllabus and Important Chapters", "/guides/ugee-syllabus"),
            ("UGEE Important Dates", "/guides/ugee-important-dates"),
            ("UGEE Admission Process", "/guides/ugee-admission-process"),
        ],
    },
]

META_RE = re.compile(
    r"^\**(SEO title|SEO Title|Meta description|Meta Description|URL|Suggested URL Slug|"
    r"Primary keywords?|Primary Keywords|Secondary keywords|Secondary Keywords|Last updated)"
    r"(?::\*\*|\*\*:|:)\s*(.*)$"
)


def slice_doc(doc, start, end):
    a = doc.index(start)
    b = doc.index(end, a) if end else len(doc)
    return doc[a:b].strip()


def pull_meta(text):
    meta, body = {}, []
    for line in text.split("\n"):
        m = META_RE.match(line.strip())
        if m:
            meta[m.group(1).lower()] = m.group(2).strip().strip("`")
        else:
            body.append(line)
    return meta, "\n".join(body)


def plain(s):
    return re.sub(r"\*\*|`", "", s).strip()


def weekly_cycle_to_flow(body):
    """The 5-step weekly cycle becomes the site's existing .pg-flow component."""
    pat = re.compile(r"(\d)\. \*\*(\w+)\*\*\s*\n\s*\n\s+(.+)")
    first = pat.search(body)
    if not first:
        return body
    items = list(pat.finditer(body))
    steps = "".join(
        '<div class="pg-flow-step"><div class="pg-flow-num">{}</div>'
        '<div class="pg-flow-body"><h4>{}</h4><p>{}</p></div></div>'.format(
            m.group(1), m.group(2), html.escape(m.group(3).strip())
        )
        for m in items
    )
    return (
        body[: items[0].start()]
        + '\n<div class="pg-flow">' + steps + "</div>\n"
        + body[items[-1].end():]
    )


def prepare_markdown(body, page):
    lines = body.split("\n")
    out = []
    for line in lines:
        s = line.strip()
        # Headings: drop bold markers, shift levels so the page body starts at h2.
        m = re.match(r"^(#{1,6})\s+(.*)$", s)
        if m:
            level = len(m.group(1)) + page["shift"]
            title = plain(m.group(2))
            if title.startswith("Priority ="):
                out.append("")
                out.append('<p class="pg-formula">' + html.escape(title) + "</p>")
                out.append("")
                continue
            out.append("#" * min(level, 6) + " " + title)
            continue
        # "CLASS 11 · 14 CHAPTERS" labels use the existing section label style.
        if re.match(r"^CLASS 1[12] · \d+ CHAPTERS$", s):
            out += ["", '<p class="pg-section-label">' + s.title().replace("Chapters", "chapters") + "</p>", ""]
            continue
        # Lists must start after a blank line in markdown.
        if re.match(r"^(\d+\.|-)\s", s) and out and out[-1].strip() and not re.match(
            r"^(\d+\.|-)\s", out[-1].strip()
        ):
            out.append("")
        out.append(line)
    text = "\n".join(out)

    # Syllabus page: the PCM chapter list sits under its own h2.
    text = text.replace("# UGEE Syllabus: Physics, Chemistry & Mathematics\n", "## UGEE Syllabus: Physics, Chemistry & Mathematics\n")
    text = re.sub(r"^## (Physics|Chemistry|Mathematics)$", r"### \1", text, flags=re.M)

    # Inline LaTeX is not rendered on the site.
    text = text.replace(r"\(5 \times 4!\)", "5 × 4!").replace(r"\(4!\)", "4!")

    # The worked REAP question becomes a card.
    a = text.find("**A hypothetical situation:**")
    b = text.find("**Correct answer: (C)**")
    if a != -1 and b != -1:
        b += len("**Correct answer: (C)**")
        text = text[:a] + '<div class="pg-card pg-question" markdown="1">\n\n' + text[a:b] + "\n\n</div>" + text[b:]

    text = weekly_cycle_to_flow(text)
    # Leading horizontal rule left over after the meta lines.
    text = re.sub(r"^\s*---\s*\n", "", text)
    return text


def to_html(text):
    md = markdown.Markdown(extensions=["tables", "toc", "md_in_html", "sane_lists"])
    out = md.convert(text)
    out = re.sub(r"<table>", '<div class="table-wrap" role="region" tabindex="0"><table>', out)
    out = out.replace("</table>", "</table></div>")
    out = out.replace('href="' + SITE + "/", 'href="/')
    out = re.sub(
        r'<a href="(https?://(?!mock\.aceiiit\.in)[^"]+)"',
        r'<a href="\1" target="_blank" rel="noopener noreferrer"',
        out,
    )
    return out


def faq_items(body):
    part = body.split("Frequently Asked Questions About UGEE Preparation", 1)[1]
    part = part.split("Prepare Smarter with AceIIIT", 1)[0]
    items = []
    for block in re.split(r"\n#{2,4} ", part)[1:]:
        q, _, a = block.partition("\n")
        q = re.sub(r"^\d+\.\s*", "", plain(q))
        a = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", a)
        a = plain(re.sub(r"\s+", " ", a))
        if q and a:
            items.append((q, a))
    return items


def byline():
    imgs = "".join(
        '<img src="{}" alt="{}" width="40" height="40" loading="lazy">'.format(a["img"], a["name"])
        for a in AUTHORS
    )
    names = " and ".join(
        '<a href="/about">{}</a> ({})'.format(a["name"], a["credential"]) for a in AUTHORS
    )
    return (
        '<div class="pg-byline"><span class="pg-byline-avatars">' + imgs + "</span>"
        "<span>By " + names + ", IIIT Hyderabad CS Dual Degree"
        ' · Updated <time datetime="' + UPDATED + '">' + UPDATED_TEXT + "</time></span></div>"
    )


def schema(page, title, desc, h1, faqs):
    url = SITE + page["path"]
    graph = [
        {
            "@type": "Article",
            "headline": h1,
            "description": desc,
            "url": url,
            "mainEntityOfPage": url,
            "inLanguage": "en-IN",
            "datePublished": UPDATED,
            "dateModified": UPDATED,
            "author": [
                {
                    "@type": "Person",
                    "name": a["name"],
                    "description": a["desc"],
                    "image": SITE + a["img"],
                    "url": SITE + "/about",
                    "alumniOf": {"@type": "CollegeOrUniversity", "name": "IIIT Hyderabad"},
                }
                for a in AUTHORS
            ],
            "publisher": {"@type": "Organization", "name": "AceIIIT", "url": SITE + "/"},
        },
        {
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
                {"@type": "ListItem", "position": 2, "name": page["parent"][0], "item": SITE + page["parent"][1]},
                {"@type": "ListItem", "position": 3, "name": title.split(":")[0].replace(" | AceIIIT", ""), "item": url},
            ],
        },
    ]
    if faqs:
        graph.append(
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in faqs
                ],
            }
        )
    data = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=2)
    return '<script type="application/ld+json">\n' + data.replace("</", "<\\/") + "\n</script>"


def head_tags(page, title, desc, h1, faqs):
    url = SITE + page["path"]
    e = lambda s: html.escape(s, quote=True)
    return "\n".join(
        [
            "  <title>" + e(title) + "</title>",
            '  <meta name="description" content="' + e(desc) + '">',
            '  <link rel="canonical" href="' + url + '">',
            '  <meta name="author" content="' + e(", ".join(a["name"] for a in AUTHORS)) + '">',
            '  <meta property="og:type" content="article">',
            '  <meta property="og:site_name" content="AceIIIT">',
            '  <meta property="og:locale" content="en_IN">',
            '  <meta property="og:title" content="' + e(title) + '">',
            '  <meta property="og:description" content="' + e(desc) + '">',
            '  <meta property="og:url" content="' + url + '">',
            '  <meta property="article:modified_time" content="' + UPDATED + '">',
            '  <meta name="twitter:card" content="summary">',
            '  <meta name="twitter:title" content="' + e(title) + '">',
            '  <meta name="twitter:description" content="' + e(desc) + '">',
            "  " + schema(page, title, desc, h1, faqs),
        ]
    )


def build(page, doc):
    raw = slice_doc(doc, page["start"], page["end"])
    meta, body = pull_meta(raw)
    sub = ""
    if not body.lstrip().startswith("#"):
        # A sentence before the H1 is the hero subtitle (syllabus page).
        first, _, body = body.strip().partition("\n")
        sub = first.strip()
    h1_line, _, body = body.strip().partition("\n")
    h1 = plain(h1_line.lstrip("#"))
    title = meta.get("seo title")
    desc = meta.get("meta description")
    if not title or not desc:
        raise SystemExit("missing SEO title or meta description for " + page["file"])

    faqs = faq_items(body) if page.get("faq") else []
    article = to_html(prepare_markdown(body, page))
    related = "".join('<li><a href="{}">{}</a></li>'.format(u, html.escape(t)) for t, u in page["related"])
    slug = page["path"].rsplit("/", 1)[1]

    main = (
        '  <main class="page-main">\n    <div class="page-container wide">\n\n'
        '      <div class="pg-hero">\n'
        '        <p class="pg-hero-eyebrow">' + html.escape(page["eyebrow"]) + "</p>\n"
        "        <h1>" + html.escape(h1) + "</h1>\n"
        + ('        <p class="pg-hero-sub">' + html.escape(sub) + "</p>\n" if sub else "")
        + "        " + byline() + "\n"
        "      </div>\n"
        '      <article class="pg-section pg-article">\n' + article + "\n      </article>\n"
        '      <section class="pg-section">\n        <h2>Related</h2>\n        <ul>' + related + "</ul>\n      </section>\n"
        '      <div class="pg-cta">\n'
        "        <h2>Start with 2 free UGEE mocks.</h2>\n"
        "        <p>Sign up on the AceIIIT mock portal and get 2 full UGEE mock tests free, with solutions and performance analysis.</p>\n"
        '        <a href="' + MOCK + "&utm_campaign=" + slug + '&utm_content=page-cta">Take a free mock &rarr;</a>\n'
        "      </div>\n\n"
        "    </div>\n  </main>"
    )

    path = ROOT / page["file"]
    src = path.read_text(encoding="utf-8")
    head_start = src.index("<head>")
    head_end = src.index("</head>")
    head = src[head_start:head_end]
    # Drop any JSON-LD block from an earlier run, then the old title/description/SEO tags.
    # Charset, viewport, icons, fonts and stylesheets are kept as they are.
    head = re.sub(r"\s*<script type=\"application/ld\+json\">.*?</script>", "", head, flags=re.S)
    head_kept = "\n".join(
        l for l in head.split("\n")[1:]
        if l.strip() and not re.search(r"<title>|name=\"description\"|rel=\"canonical\"|property=\"og:|name=\"twitter:|name=\"author\"|property=\"article:", l)
    )
    new_head = "<head>\n" + head_kept + "\n" + head_tags(page, title, desc, h1, faqs) + "\n"
    src = src[:head_start] + new_head + src[head_end:]
    src = re.sub(r"  <main class=\"page-main\">.*?</main>", lambda _: main, src, count=1, flags=re.S)
    path.write_text(src, encoding="utf-8")
    print("built", page["file"], "|", title, "|", len(faqs), "faqs")


SITEMAP_SKIP = {"404", "admin", "checkout", "dashboard", "aceiiit-testimonials"}
SITEMAP_DIRS = ["", "guides", "guides/ugee", "guides/ugee/chemistry", "guides/ugee/mathematics",
                "guides/ugee/physics", "prepare", "interview", "analyse"]


def write_sitemap():
    """sitemap.xml lists every public page; pages built here carry their update date."""
    built = {p["path"] for p in PAGES}
    urls = []
    for d in SITEMAP_DIRS:
        for f in sorted((ROOT / d).glob("*.html")):
            name = f.stem
            if d == "" and name in SITEMAP_SKIP:
                continue
            path = "/" if (d == "" and name == "index") else "/" + (d + "/" if d else "") + name
            lastmod = "\n    <lastmod>" + UPDATED + "</lastmod>" if path in built else ""
            urls.append("  <url>\n    <loc>" + SITE + path + "</loc>" + lastmod + "\n  </url>")
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(urls) + "\n</urlset>\n")
    (ROOT / "sitemap.xml").write_text(xml, encoding="utf-8")
    print("built sitemap.xml |", len(urls), "urls")


def main():
    doc = DOC.read_text(encoding="utf-8")
    for page in PAGES:
        build(page, doc)
    write_sitemap()


if __name__ == "__main__":
    main()
