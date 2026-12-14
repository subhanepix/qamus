#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WT_DIR="/tmp/qamus-gh-pages-deploy-$$"
DRY_RUN=0
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=1
fi

cleanup() {
  if [[ -d "$WT_DIR" ]]; then
    git -C "$ROOT_DIR" worktree remove --force "$WT_DIR" >/dev/null 2>&1 || rm -rf "$WT_DIR"
  fi
}
trap cleanup EXIT

cd "$ROOT_DIR"
git fetch origin gh-pages

if git show-ref --verify --quiet refs/heads/gh-pages; then
  git branch -f gh-pages origin/gh-pages >/dev/null
else
  git branch gh-pages origin/gh-pages >/dev/null
fi

git worktree add "$WT_DIR" gh-pages >/dev/null

# Copy full Opus Ink redesign + Qalam curriculum + Claude BYOK files into gh-pages root
# (preserving .nojekyll, reader/, sw.js)
for f in \
  index.html app.js gloss.js learn.js motion.js patterns.js sarf.js \
  claude-harness.js qalam-books.js pdf-books.js \
  tokens.css style.css reader.css inspector.css library.css study.css qalam.css \
  manifest.webmanifest; do
  cp "$ROOT_DIR/mobile-claude/$f" "$WT_DIR/$f"
done

rm -rf "$WT_DIR/fonts"
cp -R "$ROOT_DIR/mobile-claude/fonts" "$WT_DIR/fonts"

for f in engine.js fsrs.js merge.js sync.js particles.js icon-512.png; do
  cp "$ROOT_DIR/$f" "$WT_DIR/$f"
done
rm -rf "$WT_DIR/data"
cp -R "$ROOT_DIR/data" "$WT_DIR/data"

# Rewrite relative parent paths -> root hosting paths & inject GitHub Pages testing banner
WT_DIR="$WT_DIR" node <<'EOF'
const fs = require('node:fs');
const path = require('node:path');

const wt = process.env.WT_DIR;

// 1. JS modules importing ../engine.js or ../fsrs.js
for (const file of ['app.js', 'learn.js', 'sarf.js']) {
  const p = path.join(wt, file);
  let src = fs.readFileSync(p, 'utf8');
  src = src.replace(/from ['"]\.\.\/engine\.js['"]/g, "from './engine.js'");
  src = src.replace(/from ['"]\.\.\/fsrs\.js['"]/g, "from './fsrs.js'");
  if (file === 'app.js') {
    src = src.replace("new URL('../', import.meta.url)", "new URL('./', import.meta.url)");
  }
  fs.writeFileSync(p, src, 'utf8');
}

// 2. manifest.webmanifest
const manPath = path.join(wt, 'manifest.webmanifest');
let man = fs.readFileSync(manPath, 'utf8');
man = man.replace('"../icon-512.png"', '"./icon-512.png"');
fs.writeFileSync(manPath, man, 'utf8');

// 3. index.html
const idxPath = path.join(wt, 'index.html');
let html = fs.readFileSync(idxPath, 'utf8');
html = html.replace(/\.\.\/icon-512\.png/g, 'icon-512.png');
html = html.replace(/\.\.\/merge\.js/g, 'merge.js');
html = html.replace(/\.\.\/sync\.js/g, 'sync.js');

const bannerStyle = `  <style>
    /* Testing-site banner: shown only on the GitHub Pages copy (see the script below the banner). */
    :root { --banner-h: 0px; }
    .test-banner {
      display: flex; align-items: center; justify-content: center; gap: 10px;
      min-height: 36px; box-sizing: border-box;
      padding: calc(6px + env(safe-area-inset-top, 0px)) 44px 6px 16px;
      position: relative;
      background: #fdf0c8; color: #5c4307; border-bottom: 1px solid #e9cf83;
      font: 500 13px/1.4 system-ui, -apple-system, sans-serif; text-align: center;
    }
    .test-banner a { color: #3f2d00; font-weight: 650; text-decoration: underline; text-underline-offset: 2px; }
    .test-banner button {
      position: absolute; right: 8px; top: 50%; transform: translateY(-50%);
      width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent;
      color: inherit; font-size: 18px; line-height: 1; cursor: pointer;
    }
    .test-banner button:hover { background: rgba(92, 67, 7, 0.1); }
    @media (prefers-color-scheme: dark) {
      .test-banner { background: #3a2f12; color: #f2dc9e; border-bottom-color: #5a4a1d; }
      .test-banner a { color: #ffe7a3; }
      .test-banner button:hover { background: rgba(242, 220, 158, 0.12); }
    }
    /* The app fills the viewport and the page itself never scrolls, so give the banner's height back. */
    .desk { height: calc(100dvh - var(--banner-h)) !important; }
    @media (max-width: 900px) {
      .desk.desk.insp-open .stage { height: calc(100dvh - var(--sheet-h) - var(--banner-h)) !important; }
    }
    @media (max-width: 760px) {
      .desk.desk.desk.desk { height: calc(100dvh - var(--tab-h) - var(--banner-h)) !important; }
    }
  </style>
</head>`;

const bannerMarkup = `<body>
  <div class="test-banner" id="test-banner" role="note" hidden>
    <span>You're on the Qamus <strong>testing site</strong>: things here may be unfinished or change without notice. The main site is <a href="https://alqamus.pages.dev/">alqamus.pages.dev</a>.</span>
    <button type="button" id="test-banner-close" aria-label="Hide this notice">×</button>
  </div>
  <script>
    (function () {
      var banner = document.getElementById('test-banner');
      var onPages = /\\.github\\.io$/.test(location.hostname) || /[?&]testbanner=1\\b/.test(location.search);
      var dismissed = false;
      try { dismissed = sessionStorage.getItem('qamus.testBanner.hidden') === '1'; } catch (e) {}
      if (!onPages || dismissed) return;
      banner.hidden = false;
      var sync = function () {
        document.documentElement.style.setProperty('--banner-h', banner.hidden ? '0px' : banner.offsetHeight + 'px');
      };
      sync();
      if (window.ResizeObserver) new ResizeObserver(sync).observe(banner); else addEventListener('resize', sync);
      document.getElementById('test-banner-close').addEventListener('click', function () {
        banner.hidden = true;
        try { sessionStorage.setItem('qamus.testBanner.hidden', '1'); } catch (e) {}
        sync();
      });
    })();
  </script>`;

if (!html.includes('id="test-banner"')) {
  html = html.replace('</head>', bannerStyle).replace('<body>', bannerMarkup);
}
fs.writeFileSync(idxPath, html, 'utf8');
EOF

# Sanity assertions before committing
if grep -qE "from ['\"]\.\./(engine|fsrs)\.js|(src|href)=['\": ]*\.\./(icon-512\.png|merge\.js|sync\.js)|new URL\('\.\./" \
  "$WT_DIR/app.js" "$WT_DIR/learn.js" "$WT_DIR/sarf.js" "$WT_DIR/index.html" "$WT_DIR/manifest.webmanifest"; then
  echo "ERROR: Unrewritten ../ path left behind in deploy artifact!" >&2
  exit 1
fi
test -f "$WT_DIR/.nojekyll"
test -d "$WT_DIR/reader"
test -f "$WT_DIR/qalam-books.js"
test -f "$WT_DIR/tokens.css"
test -f "$WT_DIR/fsrs.js"
test -f "$WT_DIR/fonts/Amiri-Regular.ttf"
grep -q 'id="test-banner"' "$WT_DIR/index.html"

cd "$WT_DIR"
git add -A
if git diff --cached --quiet; then
  echo "No changes to deploy to gh-pages."
  exit 0
fi

git status --short | head -n 50
if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "Dry-run complete (skipping commit & push)."
  exit 0
fi

git commit -m "Deploy Opus Ink redesign + Qalam Cloud Option 1 (37 books, Claude BYOK, D1 shared cache)"
git push origin gh-pages
echo "Deployed cleanly to origin/gh-pages -> https://subhanepix.github.io/qamus/"
