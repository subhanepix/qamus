#!/usr/bin/env bash
# Builds a self-contained copy of the reader for the GitHub Pages testing site.
# The gh-pages branch carries its own (older) engine.js and data/, so the reader gets its own copies
# under reader/ and its paths are rewritten to start at reader/ instead of the site root.
# Usage: scripts/pages-reader.sh <gh-pages checkout>
set -euo pipefail
src="$(cd "$(dirname "$0")/.." && pwd)"
dest="${1:?give the gh-pages checkout}"
[ -f "$dest/.nojekyll" ] || { echo "not a gh-pages checkout: $dest" >&2; exit 1; }
out="$dest/reader"
rm -rf -- "$out"
cp -R "$src/reader" "$out"
cp "$src/engine.js" "$src/particles.js" "$src/icon-512.png" "$out/"
mkdir -p "$out/data"
cp "$src/data/morph.json" "$out/data/"
cp -R "$src/data/hw" "$out/data/hw"
rm -f -- "$out/README.md"
# Paths: the page's base becomes reader/ itself.
sed -i -e '/<base href="\.\.\/">/d' -e '/every relative path starts at the site root/d' \
  -e 's#href="reader/#href="#g; s#src="reader/#src="#g' \
  -e 's#<a href="\./">Open Qamus#<a href="../">Open Qamus#' "$out/index.html"
sed -i -e "s#'reader/sw.js'#'sw.js'#; s#'reader/vendor/tesseract/'#'vendor/tesseract/'#" "$out/app.js"
sed -i -e "s#'\.\./\.\./engine\.js'#'../engine.js'#" "$out"/lib/*.js
sed -i -e "s#'\.\./\([a-z0-9/.-]*\)'#'\1'#g" "$out/sw.js"
sed -i -e 's#"\.\./icon-512\.png"#"icon-512.png"#' "$out/manifest.webmanifest"
# Anything still reaching above reader/ would load the testing site's older files.
if grep -nE "'\.\./|href=\"reader/|src=\"reader/|<base " "$out"/index.html "$out"/app.js "$out"/sw.js "$out"/manifest.webmanifest \
   || grep -rn "\.\./\.\./" "$out"/lib; then
  echo "unrewritten path above" >&2; exit 1
fi
echo "reader copied to $out"
