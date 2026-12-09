#!/usr/bin/env python3
"""Check every page in the sitemap for the basics search engines need.

Usage:
  python3 scripts/seo-check.py                      # live site, https://www.aceiiit.in
  python3 scripts/seo-check.py --base http://127.0.0.1:8765 --local
      (--local: fetch <path>.html from a plain static server without clean URLs)

Checks per URL: HTTP 200; no noindex (header or meta); exactly one canonical equal to the
sitemap <loc>; exactly one meta description of 120-160 characters; exactly one <h1>;
og:title and og:image present. Across pages: no duplicate titles or descriptions.
Exit code 1 if any check fails.
"""
import argparse
import html as htmllib
import re
import sys
import urllib.request
from collections import defaultdict

SITE = "https://www.aceiiit.in"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "aceiiit-seo-check/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, dict(r.headers), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=SITE)
    ap.add_argument("--local", action="store_true")
    args = ap.parse_args()

    status, _, sitemap = fetch(args.base.rstrip("/") + "/sitemap.xml")
    if status != 200:
        sys.exit("sitemap.xml returned {}".format(status))
    locs = re.findall(r"<loc>([^<]+)</loc>", sitemap)
    failures, titles, descs = 0, defaultdict(list), defaultdict(list)

    for loc in locs:
        path = loc[len(SITE):] or "/"
        if args.local:
            path = "/index.html" if path == "/" else path + ".html"
        status, headers, html = fetch(args.base.rstrip("/") + path)
        problems = []
        if status != 200:
            problems.append("status {}".format(status))
        robots_header = " ".join(v for k, v in headers.items() if k.lower() == "x-robots-tag")
        if "noindex" in robots_header.lower() or re.search(r'<meta name="robots" content="[^"]*noindex', html):
            problems.append("noindex")
        canon = re.findall(r'<link rel="canonical" href="([^"]+)"', html)
        if canon != [loc]:
            problems.append("canonical {}".format(canon))
        desc = [htmllib.unescape(d) for d in re.findall(r'<meta name="description" content="([^"]*)"', html)]
        if len(desc) != 1:
            problems.append("{} descriptions".format(len(desc)))
        elif not 120 <= len(desc[0]) <= 160:
            problems.append("description {} chars".format(len(desc[0])))
        h1 = len(re.findall(r"<h1[\s>]", html))
        if h1 != 1:
            problems.append("{} h1".format(h1))
        for prop in ("og:title", "og:image"):
            if 'property="{}"'.format(prop) not in html:
                problems.append("no " + prop)
        title = re.search(r"<title>([^<]*)</title>", html)
        if title:
            titles[title.group(1).strip()].append(loc)
        else:
            problems.append("no title")
        if desc:
            descs[desc[0]].append(loc)
        if problems:
            failures += 1
        print("{:4} {:60} {}".format("FAIL" if problems else "ok", loc, "; ".join(problems)))

    for label, table in (("title", titles), ("description", descs)):
        for text, urls in table.items():
            if len(urls) > 1:
                failures += 1
                print("FAIL duplicate {}: {!r} on {}".format(label, text[:60], ", ".join(urls)))

    print("\n{} URLs checked, {} problems".format(len(locs), failures))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
