# Qamus Mac App — Professional UI/UX Redesign Report

**Direction:** Crisp Paper & Ink (`redesign/pro-ui`)  
**Baseline Tag:** `pre-pro-redesign` (`5d9a726`)  
**Backup App Bundle:** `/Applications/Qamus (before pro redesign).app`  
**Installed App Bundle:** `/Applications/Qamus.app`

---

## Executive Summary

The Qamus Mac app (`redesign/` web UI inside the `macos/` Swift shell) has been redesigned end-to-end across five phases:

1. **Native macOS Shell + Tactile Contrast:** Replaced decorative Metal ambient blobs and floating glass islands with an edge-to-edge native AppKit `.sidebar` vibrancy pane (`248 px`), crisp `1 px` hairline dividers, unified `48 px` stage toolbar with macOS trailing toolbar clearance, and opaque paper surfaces for reading and lexicographical study.
2. **Design System First (`redesign/tokens.css` & `#/styleguide`):** Established a single source of truth for Light, Dark, and Sepia palettes (all WCAG AA+ verified), one Cobalt-Lapis accent (`#1d5c96` / `#6cb0ef`), a `4 / 8 px` spacing grid, unified `--focus-ring`, a 28-glyph unified `1.5 px` stroke SVG icon set (`ICON`), and locally bundled Naskh typography (`Amiri-Regular.ttf`, `Amiri-Bold.ttf`, `NotoNaskhArabic-Variable.ttf`) with `line-height: 2.05`.
3. **Reader, Inspector & Arabic Craft:** Eliminated harakat clipping in `.insp-head` (`line-height: 2.05`, `padding-top: 8px`), constrained `.pdf-sheet` width cleanly to prevent horizontal scan cropping at `1100×700`, moved `.reader-dock` inline below passages so expanded `#grammar-tray` panels never cover reading controls, flattened nested cards into hairline sections, and resolved early-response grammar analysis race conditions in `lookup()`.
4. **Screen-by-Screen Rebuild:** Redesigned Desk, Texts, Books, New Text, Vocabulary & Folders, Browse, Flashcard Review, Learn Studio, History (date-grouped), Command Palette (`⌘K`), Settings, and dedicated Empty / Loading / Error states.
5. **GPU Compositor-Only Motion (`redesign/motion.js`):** Removed main-thread `pointermove` 3D tilt/sheen listeners and `void el.offsetWidth` forced reflows in favor of `requestAnimationFrame`-triggered `transform` and `opacity` transitions honoring `prefers-reduced-motion`.

---

## Before & After Visual Comparison

| Screen / State | Before (Light `1600×1000`) | After (Light `1600×1000`) | Before (Dark `1100×700`) | After (Dark `1100×700`) |
|---|---|---|---|---|
| **Desk** | [Before](screenshots/before/light/1600x1000/desk.png) | [After](screenshots/after/light/1600x1000/desk.png) | [Before](screenshots/before/dark/1100x700/desk.png) | [After](screenshots/after/dark/1100x700/desk.png) |
| **Text Reader** | [Before](screenshots/before/light/1600x1000/text-reader.png) | [After](screenshots/after/light/1600x1000/text-reader.png) | [Before](screenshots/before/dark/1100x700/text-reader.png) | [After](screenshots/after/dark/1100x700/text-reader.png) |
| **Book Reader** | [Before](screenshots/before/light/1600x1000/book-reader.png) | [After](screenshots/after/light/1600x1000/book-reader.png) | [Before](screenshots/before/dark/1100x700/book-reader.png) | [After](screenshots/after/dark/1100x700/book-reader.png) |
| **Inspector & Grammar** | [Before](screenshots/before/light/1600x1000/inspector-grammar.png) | [After](screenshots/after/light/1600x1000/inspector-grammar.png) | [Before](screenshots/before/dark/1100x700/inspector-grammar.png) | [After](screenshots/after/dark/1100x700/inspector-grammar.png) |
| **Dictionary Entry** | [Before](screenshots/before/light/1600x1000/entry.png) | [After](screenshots/after/light/1600x1000/entry.png) | [Before](screenshots/before/dark/1100x700/entry.png) | [After](screenshots/after/dark/1100x700/entry.png) |
| **Texts Library** | [Before](screenshots/before/light/1600x1000/texts.png) | [After](screenshots/after/light/1600x1000/texts.png) | [Before](screenshots/before/dark/1100x700/texts.png) | [After](screenshots/after/dark/1100x700/texts.png) |
| **Books Library** | [Before](screenshots/before/light/1600x1000/books.png) | [After](screenshots/after/light/1600x1000/books.png) | [Before](screenshots/before/dark/1100x700/books.png) | [After](screenshots/after/dark/1100x700/books.png) |
| **New Text Composer** | [Before](screenshots/before/light/1600x1000/new-text.png) | [After](screenshots/after/light/1600x1000/new-text.png) | [Before](screenshots/before/dark/1100x700/new-text.png) | [After](screenshots/after/dark/1100x700/new-text.png) |
| **Vocab Folders** | [Before](screenshots/before/light/1600x1000/vocab.png) | [After](screenshots/after/light/1600x1000/vocab.png) | [Before](screenshots/before/dark/1100x700/vocab.png) | [After](screenshots/after/dark/1100x700/vocab.png) |
| **Vocab Folder View** | [Before](screenshots/before/light/1600x1000/vocab-folder.png) | [After](screenshots/after/light/1600x1000/vocab-folder.png) | [Before](screenshots/before/dark/1100x700/vocab-folder.png) | [After](screenshots/after/dark/1100x700/vocab-folder.png) |
| **Browse Cards** | [Before](screenshots/before/light/1600x1000/browse.png) | [After](screenshots/after/light/1600x1000/browse.png) | [Before](screenshots/before/dark/1100x700/browse.png) | [After](screenshots/after/dark/1100x700/browse.png) |
| **Review Session** | [Before](screenshots/before/light/1600x1000/review.png) | [After](screenshots/after/light/1600x1000/review.png) | [Before](screenshots/before/dark/1100x700/review.png) | [After](screenshots/after/dark/1100x700/review.png) |
| **Learn Studio** | [Before](screenshots/before/light/1600x1000/learn.png) | [After](screenshots/after/light/1600x1000/learn.png) | [Before](screenshots/before/dark/1100x700/learn.png) | [After](screenshots/after/dark/1100x700/learn.png) |
| **History** | [Before](screenshots/before/light/1600x1000/history.png) | [After](screenshots/after/light/1600x1000/history.png) | [Before](screenshots/before/dark/1100x700/history.png) | [After](screenshots/after/dark/1100x700/history.png) |
| **Command Palette** | [Before](screenshots/before/light/1600x1000/palette.png) | [After](screenshots/after/light/1600x1000/palette.png) | [Before](screenshots/before/dark/1100x700/palette.png) | [After](screenshots/after/dark/1100x700/palette.png) |
| **Settings Popover** | [Before](screenshots/before/light/1600x1000/settings.png) | [After](screenshots/after/light/1600x1000/settings.png) | [Before](screenshots/before/dark/1100x700/settings.png) | [After](screenshots/after/dark/1100x700/settings.png) |
| **Empty State** | [Before](screenshots/before/light/1600x1000/states-empty.png) | [After](screenshots/after/light/1600x1000/states-empty.png) | [Before](screenshots/before/dark/1100x700/states-empty.png) | [After](screenshots/after/dark/1100x700/states-empty.png) |
| **Loading State** | [Before](screenshots/before/light/1600x1000/states-loading.png) | [After](screenshots/after/light/1600x1000/states-loading.png) | [Before](screenshots/before/dark/1100x700/states-loading.png) | [After](screenshots/after/dark/1100x700/states-loading.png) |
| **Error State** | [Before](screenshots/before/light/1600x1000/states-error.png) | [After](screenshots/after/light/1600x1000/states-error.png) | [Before](screenshots/before/dark/1100x700/states-error.png) | [After](screenshots/after/dark/1100x700/states-error.png) |
| **Styleguide (`#/styleguide`)** | — | [After](screenshots/after/light/1600x1000/styleguide.png) | — | [After](screenshots/after/dark/1100x700/styleguide.png) |

---

## Final Verification Results (Phase 5)

- **Diff Boundary Check:** `git diff --name-only pre-pro-redesign` returned `ROOT_CLEAN` — only files inside `redesign/` and `macos/` were modified; root website files (`index.html`, `app.js`, `style.css`, `engine.js`, `merge.js`, `sync.js`, `sw.js`) remain untouched.
- **Anti-Pattern Audit:** `NO_VIBE_ARTIFACTS` — zero emoji UI icons (`✨`, `⚠`, `✓`, `✕`), zero ambient gradient blobs, zero `backdrop-filter` glass-on-everything, zero 3D perspective card tilt.
- **Accessibility & Contrast (`audit-a11y-perf.mjs`):**
  - `15 / 15` core text/surface and button/accent color pairs passed WCAG AA (>= 4.5:1) across Light, Dark, and Sepia themes (`contrastFailures: []`).
  - `0` unlabeled visible icon buttons (`unlabeledCount: 0`).
  - Keyboard shortcuts verified: `ArrowLeft` word stepping (`keyboardArrowChangedWord: true`), `⌘K` / `Escape` Command Palette (`paletteOpenClose: true`).
  - `prefers-reduced-motion: reduce` resolves `--dur-base` to `0ms`.
  - `.hw-word` (`fontSize: 40`, `lineHeight: 82`, `top: 16`, `height: 90`) renders without harakat clipping; `scrollWidth === clientWidth === 1440`.
- **Performance (`capture-screens.mjs` & `audit-a11y-perf.mjs`):**
  - Word click latency: `37.4 ms` (light) / `38.4 ms` (dark).
  - Stage scroll cadence: `16.66 ms` avg / `16.8 ms` max (~60 fps steady).
- **Native Swift Evaluation (`sh macos/eval/run-eval.sh --selftest`):** All checks passed (`self-test: all passed`).
- **Release App Build & Live Verification (`verify-live-app.mjs`):**
  - `sh macos/build-app.sh` compiled Swift 6 release cleanly, bundled `tokens.css` & `redesign/fonts/` (`Amiri-Regular.ttf`, `Amiri-Bold.ttf`, `NotoNaskhArabic-Variable.ttf`), and signed `/Applications/Qamus.app`.
  - Live click-through against `http://127.0.0.1:41932/redesign/` confirmed `amiriLoaded: true`, all 9 routes rendered with `ok: true`, reader word click populated `"كانَ"`, palette/settings opened and closed cleanly, and `errors: []`.

---

## Definition of Done

- [x] Baseline tagged (`pre-pro-redesign`), work isolated on branch `redesign/pro-ui`, a commit per phase, and pre-redesign app backed up at `/Applications/Qamus (before pro redesign).app`
- [x] `redesign/docs/design-audit.md` and `redesign/docs/design-brief.md` written
- [x] `redesign/tokens.css` created with paired Latin & bundled Naskh Arabic scales and `#/styleguide` route built & verified
- [x] Every screen in the Phase 1 list redesigned in Light & Dark at both `1600×1000` and `1100×700`, scoring `8–9 / 10` in every category (see `design-audit.md`)
- [x] Every empty, loading, and error state designed (`state-empty`, `state-loading`, `state-error-banner`)
- [x] No vibe-coded items present anywhere
- [x] Arabic text never clips harakat (`--ar-lh: 2.05`, `.hw-word` `line-height: 2.05` + `padding-top: 8px`) and reads comfortably at length
- [x] No feature or shortcut removed; root website files untouched
- [x] Before/after screenshots collected in `redesign/docs/redesign-report.md` with exact revert instructions

---

## How to Revert

1. **Restore the previous macOS application bundle:**
   ```zsh
   pkill -x QamusMac || true
   rm -rf "/Applications/Qamus.app"
   cp -R "/Applications/Qamus (before pro redesign).app" "/Applications/Qamus.app"
   open "/Applications/Qamus.app"
   ```
2. **Revert the repository source code to the pre-redesign baseline:**
   ```zsh
   git checkout pre-pro-redesign
   ```
