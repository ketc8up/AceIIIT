#!/usr/bin/env bash
# Regenerates the share image and logo PNGs from their sources with headless Chrome.
# Usage: bash scripts/make_brand_images.sh   (run from the project root)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROFILE="$(mktemp -d)"
trap 'rm -rf "$PROFILE"' EXIT
CHROME="${CHROME:-google-chrome}"
# Share image 1200x630
"$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars --user-data-dir="$PROFILE" \
  --virtual-time-budget=4000 --window-size=1200,630 --screenshot="$ROOT/assets/og/aceiiit-og.png" \
  "file://$ROOT/scripts/og-image.html" >/dev/null 2>&1
# Logo PNGs (512 transparent for structured data, 180 on paper for iOS, 192/512 for the manifest)
for spec in "512 transparent aceiiit-logo-512.png" "192 transparent aceiiit-logo-192.png" "180 paper apple-touch-icon.png"; do
  set -- $spec
  bg="background:transparent"; [ "$2" = paper ] && bg="background:#f3ecdf"
  page="$PROFILE/logo.html"
  printf '<html><body style="margin:0;%s"><img src="file://%s/assets/favicon-round.svg" style="width:%spx;height:%spx;display:block"></body></html>' "$bg" "$ROOT" "$1" "$1" > "$page"
  out="$ROOT/assets/brand/$3"; [ "$3" = apple-touch-icon.png ] && out="$ROOT/apple-touch-icon.png"
  "$CHROME" --headless=new --disable-gpu --no-sandbox --hide-scrollbars --user-data-dir="$PROFILE" \
    --default-background-color=00000000 --window-size="$1,$1" --screenshot="$out" "file://$page" >/dev/null 2>&1
done
echo "brand images written"
