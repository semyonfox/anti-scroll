#!/usr/bin/env bash
# builds the two store packages. the same commit always gives the same bytes, so anyone can check a release
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(node -p 'require("./manifest.json").version')
stamp=$(git log -1 --format=%ct)
node scripts/build-extension.js all
for browser in chromium firefox; do
  out="$PWD/dist/anti-scroll-$version-$browser.zip"
  rm -f "$out"
  (
    cd "dist/$browser"
    find . -type f -exec chmod 644 {} + -exec touch -d "@$stamp" {} +
    find . -type f | LC_ALL=C sort | TZ=UTC zip -X -q "$out" -@
  )
done
cd dist && sha256sum "anti-scroll-$version"-*.zip
