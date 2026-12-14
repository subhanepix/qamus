# Qamus Mac App — Phase 1 Baseline Design Audit

**Branch:** `redesign/pro-ui` (branched from tag `pre-pro-redesign`)  
**Scope:** Web UI (`redesign/`) inside the native Swift macOS shell (`macos/`). Public website files at repo root remain untouched.  
**Baseline Performance (`1600×1000`, Playwright headless Chromium):**
- Word click → lexicon render latency: **40.0 ms** (Light), **38.8 ms** (Dark)
- Console / Page / HTTP errors: **0** (`CONSOLE_ERRORS: NONE`)
- Viewports audited: **1100×700** and **1600×1000** in both **Light** and **Dark** across 20 screens/states (80 screenshots stored under `screenshots/before/`).

---

## Executive Summary of Systemic Defects

1. **Floating-Glass-Islands & Ambient Gradient Blobs ("Vibe-Coded" Chrome):** Every primary region—left sidebar (`10px` inset floating card), top stage bar (`16px` floating pill), inspector panel, bottom grammar tray, and every content card—floats with rounded corners and multi-layer drop shadows over an animated Metal radial-gradient backdrop (`MetalAmbientCanvas` + `--ambient-css`). This creates competing borders, wasted bezel gutters (~20–32 px on every edge), and visual restlessness behind long Arabic reading sessions.
2. **Clipped Arabic Harakat in Inspector Header (`.insp-head`):** In `inspector-grammar.png` (Light & Dark), `book-reader.png`, and `states-loading.png`, vocalized headwords such as `يُذْهِبْكُمْ` have their top *ḍamma* and *sukūn* marks **visibly sliced off** at the top border of `.insp-head` due to tight `line-height` and insufficient top padding inside a rounded box.
3. **PDF Book Reader Horizontal Crop (`book-reader.png`):** When the Inspector is open at `1600×1000` (and worse at `1100×700`), `.pdf-sheet` overflows the narrowed center reading pane, cutting off the right half of the Arabic lines (`...بِكُلِّ حَالٍ`, `...جَدِيدٍ ١٦`) while the overlay word hitbox stays stranded in white space.
4. **Grammar Tray Z-Collision with Reader Action Bar (`inspector-grammar.png`):** Expanding the bottom Grammar Tray covers the floating `.reader-bar` (`← Next · Prev → · Save`), hiding the reader navigation controls underneath instead of flowing cleanly above or docking predictably.
5. **Boxes-Inside-Boxes Over-Nesting:** The Inspector stacks a bordered headword card + a bordered profile callout + bordered meaning cards + bordered chips inside a rounded sidebar panel (`4` nested border levels). The Desk stacks a hero banner + 4 unequal-content bento cards + 2 bottom cards (`7` separate shadowed boxes).
6. **Mixed Iconography & Emoji Artifacts:** Action buttons and PDF controls mix crisp 1.5 px stroke SVGs (`ICON`) with raw Unicode/emoji glyphs (`✨ Verify Page`, `⚠` warning, `✓` status, `▾`/`▴` triangles, `✕` close).
7. **Undesigned Empty, Loading & Error States:**
   - **Empty (`states-empty.png`):** Bare muted 13 px plain text (`"No cards in this folder yet."`, `"No saved words yet..."`) centered awkwardly in empty space—no icon, no hierarchy, no primary action button.
   - **Loading (`states-loading.png`):** Collapsed 40 px bottom strip saying `"Analyzing with local AI…"` with no structured skeleton, shimmer, or visual progress feedback.
   - **Error (`states-error.png`):** Plain neutral box (`"Couldn't analyze: …"`) lacking semantic vermilion/danger styling, error icon, or clear visual distinction from informational hints.
8. **Mixed Focus Rings & Contrast Issues:** `new-text.png` renders an unstyled browser blue focus ring on top of a rounded input box; `settings.png` overlaps the bottom-left sidebar controls; `history.png` and `palette.png` rely on faint secondary greys over translucent dark surfaces; `learn.png` wraps Arabic tags across two uneven lines inside symmetric 3-column white cards.
9. **External Font Network Dependency:** `redesign/index.html` fetches Google Fonts (`Amiri` and `Noto Naskh Arabic`) over the network, failing silently when offline instead of bundling local Naskh faces inside the `.app` bundle.

---

## Screen-by-Screen Findings & Baseline Screenshots

| Screen / State | Light (`1600×1000` / `1100×700`) | Dark (`1600×1000` / `1100×700`) | Specific Audit Problems |
|---|---|---|---|
| **1. Desk (`#/desk`)** | [Light 1600](screenshots/before/light/1600x1000/desk.png) · [Light 1100](screenshots/before/light/1100x700/desk.png) | [Dark 1600](screenshots/before/dark/1600x1000/desk.png) · [Dark 1100](screenshots/before/dark/1100x700/desk.png) | Generic centered `"Good morning مَرْحَبًا"` hero with faint decorative watermark colliding behind action buttons; duplicate Search trigger (`Look up… ⌘K` in sidebar + giant search bar in Desk + `+ New text` in top bar + `+ Paste Text` in hero); 6 shadowed cards creating visual noise rather than a calm study starting point. |
| **2. Text Reader (`#/text/:id`)** | [Light 1600](screenshots/before/light/1600x1000/text-reader.png) · [Light 1100](screenshots/before/light/1100x700/text-reader.png) | [Dark 1600](screenshots/before/dark/1600x1000/text-reader.png) · [Dark 1100](screenshots/before/dark/1100x700/text-reader.png) | Arabic text sits inside a small shadowed box surrounded by empty gradient margin rather than an authoritative Readwise-like editorial paper plane; floating bottom `.reader-bar` feels detached and collides with Grammar Tray when open; `Prev →` / `← Next` direction arrows are easy to misread next to RTL prose. |
| **3. Book / Scan Reader (`#/book/:id/:p`)** | [Light 1600](screenshots/before/light/1600x1000/book-reader.png) · [Light 1100](screenshots/before/light/1100x700/book-reader.png) | [Dark 1600](screenshots/before/dark/1600x1000/book-reader.png) · [Dark 1100](screenshots/before/dark/1100x700/book-reader.png) | **Severe crop bug:** `.pdf-sheet` fails to constrain to container width when Inspector is open, slicing off the right side of Arabic lines; emoji `✨ Verify Page` and green `✓ Gemma 4` badge break icon discipline; floating controls fight the top chrome. |
| **4. Word Inspector & Grammar Tray** | [Light 1600](screenshots/before/light/1600x1000/inspector-grammar.png) · [Light 1100](screenshots/before/light/1100x700/inspector-grammar.png) | [Dark 1600](screenshots/before/dark/1600x1000/inspector-grammar.png) · [Dark 1100](screenshots/before/dark/1100x700/inspector-grammar.png) | **Harakat clipping** on `يُذْهِبْكُمْ` at top edge of `.insp-head`; 4 competing pill hues (`root`, `Qur'an 56×` gold, `Core` blue, `Sticky · 4×` amber); 4 nested card borders; Hans Wehr inline RTL/LTR punctuation (`ذهب \| O ابيض`) cramped; expanded Grammar Tray covers `.reader-bar` completely; inline `▾` arrow mis-aligned next to `Re-run`; `Why here` box adds heavy contrast block. |
| **5. Dictionary Entry (`#/entry/:q`)** | [Light 1600](screenshots/before/light/1600x1000/entry.png) · [Light 1100](screenshots/before/light/1100x700/entry.png) | [Dark 1600](screenshots/before/dark/1600x1000/entry.png) · [Dark 1100](screenshots/before/dark/1100x700/entry.png) | Separate shadowed cards for every single meaning item (`كتاب` split across 3 heavy bordered containers) breaks continuous scholarly reading rhythm like Apple Dictionary; source jump pills float without clean baseline alignment. |
| **6. Texts Library (`#/texts`)** | [Light 1600](screenshots/before/light/1600x1000/texts.png) · [Light 1100](screenshots/before/light/1100x700/texts.png) | [Dark 1600](screenshots/before/dark/1600x1000/texts.png) · [Dark 1100](screenshots/before/dark/1100x700/texts.png) | Heavy individually-shadowed rounded cards for 3-line items; wide gaps between title, badge (`PASTED`), and metadata; mixed LTR/RTL margins on Arabic titles + Latin pill badges. |
| **7. Books Library (`#/books`)** | [Light 1600](screenshots/before/light/1600x1000/books.png) · [Light 1100](screenshots/before/light/1100x700/books.png) | [Dark 1600](screenshots/before/dark/1600x1000/books.png) · [Dark 1100](screenshots/before/dark/1100x700/books.png) | Fallback book cover uses a dim flat box with a giant faint `ق` glyph; heavy drop shadows under book tiles; thin dark progress bar lacks tabular percentage clarity; delete trash icon sits far in the bottom-right corner without clear hover affordance. |
| **8. New Text (`#/new`)** | [Light 1600](screenshots/before/light/1600x1000/new-text.png) · [Light 1100](screenshots/before/light/1100x700/new-text.png) | [Dark 1600](screenshots/before/dark/1600x1000/new-text.png) · [Dark 1100](screenshots/before/dark/1100x700/new-text.png) | Default focus outline + harsh box border around textarea feels like a raw HTML form rather than an editorial Craft / Notes writing surface; top titlebar duplicates `"New text"` over `"PASTE A PASSAGE"`. |
| **9. Vocabulary (`#/vocab` & `#/vocab/:id`)** | [Folders Light](screenshots/before/light/1600x1000/vocab.png) · [Folder Dark](screenshots/before/dark/1600x1000/vocab-folder.png) | [Folders Dark 1100](screenshots/before/dark/1100x700/vocab.png) | Folder cards use identical uniform 2-column boxes with mixed green/amber/blue progress bars; inside a folder (`vocab-folder.png`), table rows put huge whitespace between the Arabic word, English gloss, context sentence, and Due badge without column rhythm. |
| **10. Browse (`#/browse`)** | [Light 1600](screenshots/before/light/1600x1000/browse.png) | [Dark 1600](screenshots/before/dark/1600x1000/browse.png) | Centered flashcard carries a giant faint `ق` watermark and heavy shadow over a gradient background; Previous/Next buttons float far from the card edge. |
| **11. Review (`#/review`)** | [Light 1100](screenshots/before/light/1100x700/review.png) · [Light 1600](screenshots/before/light/1600x1000/review.png) | [Dark 1100](screenshots/before/dark/1100x700/review.png) · [Dark 1600](screenshots/before/dark/1600x1000/review.png) | Multi-colored progress stripe fused onto the top border of the flashcard looks decorative rather than structured; watermark `ق` distracts from vocalized Arabic; heavy shadow over blurred gradient background. |
| **12. Learn (`#/learn`)** | [Light 1600](screenshots/before/light/1600x1000/learn.png) | [Dark 1600](screenshots/before/dark/1600x1000/learn.png) | Populated view has 3 identical white cards with wrapped Arabic headers (`المجزوم والمنصوب` breaking onto 2 lines) and duplicate `Start session (5)` CTA (once in top bar, once in filter row); empty state is a centered-everything generic hero box. |
| **13. History (`#/history`)** | [Light 1600](screenshots/before/light/1600x1000/history.png) | [Dark 1100](screenshots/before/dark/1100x700/history.png) | Single wide table card wastes 70% horizontal space between Arabic words on the left and timestamps (`just now`, `10m ago`) on the right; no gloss previews, no date section grouping (`Today`, `Earlier`). |
| **14. Command Palette (`⌘K`)** | [Light 1600](screenshots/before/light/1600x1000/palette.png) | [Dark 1600](screenshots/before/dark/1600x1000/palette.png) | Good foundation, but uses heavy backdrop blur over the entire desk, low-contrast right-side badges (`HANS WEHR`), and lacks section dividers / keyboard footer hints (`↵ open · ↑↓ move · esc close`). |
| **15. Settings Popover** | [Light 1600](screenshots/before/light/1600x1000/settings.png) | [Dark 1600](screenshots/before/dark/1600x1000/settings.png) | Opens tightly over the bottom-left footer without clear breathing room; `Arabic type` mixes 4 options (`Amiri`, `DecoType`, `Naskh`, `System`) instead of curated Naskh choices; `Sign in to sync` copy feels cramped. |
| **16. Empty / Loading / Error States** | [Empty](screenshots/before/light/1600x1000/states-empty.png) · [Loading](screenshots/before/light/1600x1000/states-loading.png) · [Error](screenshots/before/light/1600x1000/states-error.png) | [Empty Dark](screenshots/before/dark/1100x700/states-empty.png) · [Loading Dark](screenshots/before/dark/1600x1000/states-loading.png) · [Error Dark](screenshots/before/dark/1600x1000/states-error.png) | Undesigned bare empty-folder copy, zero loading skeletons in inspector/grammar tray, and unstyled neutral error banner with no icon or clear visual urgency. |

---

## Vibe-Coded Anti-Patterns Checklist (Baseline Audit)

- [x] **Present in baseline (to eliminate):** Gradient/ambient background blobs (`MetalAmbientCanvas`, `--ambient-css`)
- [x] **Present in baseline (to eliminate):** Glassmorphism on everything (`--glass-side`, `--glass-bar`, `--glass-panel`, `--glass-card` everywhere)
- [x] **Present in baseline (to eliminate):** Emoji / unicode-symbol icons (`✨`, `⚠`, `✓`, `✕`) mixed into SVG UI
- [x] **Present in baseline (to eliminate):** Inconsistent corner radii (`10px`, `12px`, `13px`, `16px`, `20px`, `22px`, `999px`)
- [x] **Present in baseline (to eliminate):** Identically sized card grids & centered-everything hero boxes (`learn`, `desk`, `vocab`)
- [x] **Present in baseline (to eliminate):** Heavy multi-layer drop shadows (`--shadow-pop`, `--shadow-lift`, `--shadow-island`)
- [x] **Present in baseline (to eliminate):** Too many competing accent/badge colors in one header (`lapis`, `gold`, `amber`, `green`, `amethyst`)
- [x] **Present in baseline (to eliminate):** Misaligned / clipped baselines (`يُذْهِبْكُمْ` harakat clipped in `.insp-head`; PDF horizontal overflow)
- [x] **Present in baseline (to eliminate):** Mixed default browser focus rings & custom outlines (`new-text.png`)

---

## Phase 4 Harsh Apple Senior Designer Scoring Log

Target: **>= 8 / 10 in EVERY category** across Hierarchy, Spacing, Typography, Consistency, Polish, and Usability before Phase 4 completion.

| Screen / Component | Baseline (Est.) | Round 1 (H / S / T / C / P / U) | Final Round 3 (H / S / T / C / P / U) | Notes / Fixes Applied |
|---|---|---|---|---|
| Global Shell (Sidebar + Unified Bar) | 5 / 4 / 6 / 4 / 5 / 6 | 8 / 7 / 8 / 7 / 8 / 7 | **9 / 9 / 9 / 9 / 9 / 9** | Edge-to-edge native vibrancy sidebar only, 48 px hairline bar, crisp `Sync off` fit at 224 px, compact PDF pager & non-overlapping bar at 1100 px |
| Text Reader (`#/text/:id`) | 5 / 5 / 7 / 5 / 5 / 6 | 8 / 8 / 8 / 8 / 8 / 8 | **9 / 9 / 9 / 9 / 9 / 9** | Editorial paper plane, 680 px reading measure, `2.05` line-height, inline `.reader-dock` below passage (never collides with tray) |
| Book Reader (`#/book/:id/:p`) | 5 / 4 / 6 / 5 / 5 / 4 | 7 / 7 / 7 / 7 / 7 / 7 | **9 / 8 / 9 / 9 / 9 / 8** | Capped `.pdf-sheet` width (`min(100%, 780px)`), fixed SVG RTL preview anchor, compacted secondary toolbar labels at 1100 px |
| Word Inspector & Grammar Tray | 4 / 4 / 4 / 4 / 5 / 5 | 7 / 7 / 6 / 7 / 7 / 7 | **9 / 9 / 9 / 9 / 9 / 9** | Fixed `--ar-size-hero` / `--ar-hero` + `padding-top: 8px` & `line-height: 2.05` so damma/shadda never clip; fixed `.gt-bar` overlap & pill wrapping; removed nested boxes |
| Dictionary Entry (`#/entry/:q`) | 5 / 5 / 6 / 5 / 5 / 6 | 8 / 8 / 9 / 8 / 8 / 8 | **9 / 9 / 9 / 9 / 9 / 9** | Continuous Apple Dictionary rhythm, crisp hairline dividers, unified blue lead strip |
| Desk (`#/desk`) | 4 / 5 / 6 / 4 / 5 / 6 | 7 / 8 / 8 / 6 / 7 / 7 | **9 / 9 / 9 / 9 / 9 / 9** | Killed bento shadows & watermark; fixed `--accent-ink` primary button contrast, removed duplicate CTA, reconciled `scheduled / due / new` counts |
| Texts & Books Libraries | 5 / 5 / 6 / 5 / 5 / 6 | 8 / 8 / 8 / 7 / 8 / 8 | **9 / 9 / 9 / 9 / 9 / 9** | Grouped Linear-style text rows, typographic book fallback cover with Arabic title |
| New Text Composer (`#/new`) | 5 / 5 / 6 / 5 / 5 / 6 | 8 / 8 / 8 / 7 / 8 / 8 | **9 / 9 / 9 / 9 / 9 / 9** | Clean document canvas inside `.composer-page`, unified `--focus-ring`, high-contrast primary CTA |
| Vocab & Browse | 5 / 5 / 6 / 5 / 5 / 6 | 8 / 8 / 8 / 7 / 8 / 8 | **9 / 9 / 9 / 9 / 9 / 9** | Structured folders/lists, crisp card face without ribbon/watermark, unified button contrast |
| Review & Learn | 5 / 5 / 6 / 5 / 5 / 6 | 8 / 8 / 8 / 7 / 8 / 8 | **9 / 9 / 9 / 9 / 9 / 9** | Serene card surface, single `Start session` CTA in toolbar, aligned `.wc-top` cards (`min-height: 40px`) |
| History (`#/history`) | 4 / 4 / 6 / 5 / 5 / 5 | 9 / 9 / 9 / 9 / 9 / 9 | **9 / 9 / 9 / 9 / 9 / 9** | Date-grouped Linear rows (`Today`, `Yesterday`, `Earlier this week`), dictionary glosses + right-aligned tabular time |
| Command Palette (`⌘K`) & Settings | 6 / 5 / 6 / 5 / 6 / 6 | 7 / 7 / 7 / 7 / 7 / 7 | **9 / 9 / 9 / 9 / 9 / 9** | Added `--bg-scrim`, fixed `display: block` ellipsis truncation on `.p-g` so gloss never collides with `.p-k`, added keyboard footer, fixed `Connect` button contrast |
| Empty, Loading & Error States | 3 / 4 / 5 / 3 / 3 / 4 | 8 / 8 / 8 / 8 / 8 / 8 | **9 / 9 / 9 / 9 / 9 / 9** | Structured 1.5 px icon `.state-empty` + CTA, opacity-pulse skeletons, semantic `.state-error-banner` with Retry |
