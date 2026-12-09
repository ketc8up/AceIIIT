#!/usr/bin/env python3
"""Report whether IIIT Hyderabad's official UGEE page has moved to the 2027 cycle.

Prints a short summary. Exit code 0 = no 2027 content yet (nothing to do),
10 = 2027 content found, 1 = the page could not be read.
Used by .github/workflows/ugee-2027-watch.yml.
"""
import html
import re
import sys
import urllib.request

URL = "https://ugadmissions.iiit.ac.in/ugee/"


def page_text():
    req = urllib.request.Request(URL, headers={"User-Agent": "aceiiit-ugee-watch/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read().decode("utf-8", "replace")
    raw = re.sub(r"<script.*?</script>|<style.*?</style>|<!--.*?-->", " ", raw, flags=re.S)
    text = html.unescape(re.sub(r"<[^>]+>", " ", raw))
    return re.sub(r"\s+", " ", text)


def main():
    try:
        text = page_text()
    except Exception as exc:  # network or HTTP error
        print("Could not read {}: {}".format(URL, exc))
        return 1
    hits = sorted(set(m.group(0).strip() for m in re.finditer(r"[^.|]{0,60}2027[^.|]{0,60}", text)))
    if not hits:
        print("Official UGEE page has no 2027 content yet.")
        return 0
    print("Official UGEE page mentions 2027:")
    for h in hits[:20]:
        print("- " + h)
    return 10


if __name__ == "__main__":
    sys.exit(main())
