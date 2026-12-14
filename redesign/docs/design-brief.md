# Qamus Mac App — Phase 2 Design Brief: Crisp Paper & Ink

---

## Visual Direction

Qamus is an edge-to-edge native macOS reading studio built on **Crisp Paper & Ink**: an understated, tactile study environment where real macOS `.sidebar` vibrancy lives exclusively on the left navigation rail, while the reading canvas and lookup inspector sit on clean, opaque tonal paper planes separated by razor-sharp 1 px hairlines rather than floating glass cards or ambient background gradients. Light mode uses bright warm archival white (`#faf9f6` / `#ffffff`) paired with deep charcoal ink (`#161614`); Dark mode uses calm Codex/Linear graphite (`#111215` / `#17181c`) paired with soft ivory ink (`#f2f1ed`); Sepia mode provides low-glare candlelit paper (`#f5efe2` / `#faf5ea`) for late-night *muṭālaʿa*; and a single disciplined cobalt-lapis accent carries interactive focus while green and amber remain strictly semantic for vocabulary mastery and SRS review state.

---

## Why This Direction Fits Classical Arabic Study

1. **Zero Visual Fatigue Over Multi-Hour Sessions:** Students reading *tafsīr*, *fiqh*, or *ḥadīth* spend 45–120 minutes scanning dense, fully vocalized Arabic lines. Removing animated radial gradients, heavy drop shadows, and competing frosted layers lets the eye rest solely on crisp Naskh ink against opaque paper—just like a well-lit printed critical edition.
2. **Harakat Fidelity Above All:** Vocalized classical Arabic (*tashkīl* — *fatḥa*, *ḍamma*, *kasra*, *shadda*, *sukūn*, *tanwīn*) adds vertical diacritic tracks both above and below the baseline. A high-craft locally bundled Naskh face (`Amiri` for traditional calligraphic poise; `Noto Naskh Arabic` for crisp contemporary clarity) rendered at generous line-height (`2.05`) with unconstrained vertical padding guarantees no *ḍamma* or *shadda* ever clips against container bounds.
3. **Instant Lookups Without Breaking Reading Flow:** Just as Readwise Reader lets a reader inspect highlights/definitions in a calm docked side pane, clicking an Arabic word opens its root, Buckwalter breakdown, contextual *iʿrāb*, and classical lexicons on the right without shifting the Arabic text column, dimming the passage, or covering navigation controls.
4. **Native macOS Tooling Credibility:** Treating Qamus like Codex, Linear, and Apple Dictionary—unified 44 px toolbar, edge-to-edge translucent sidebar with properly inset traffic lights, `⌘K` command palette, `←/→` word stepping, and `1–4` flashcard grading—turns Arabic study from a fragile web dashboard into a lifelong scholarly instrument.

---

## Five Core Design Principles

1. **Text Is King; Chrome Recedes.**  
   The Arabic passage owns the center viewport. Reading canvases stay opaque, generous in measure (`680 px`), and quiet; toolbars sit at a crisp 44 px height separated by 1 px hairlines with zero floating margins or decorative gradients.
2. **Hierarchy by Typography & Tone, Not Boxes.**  
   Do not wrap every block inside a shadowed rounded box inside another box. Separate sections through intentional scale steps, tabular metadata, whitespace (`4/8 px` grid), and subtle surface shifts (`--bg-canvas` → `--bg-surface` → `--bg-subtle`) + 1 px hairlines.
3. **One Accent, Honest Semantics.**  
   Use a single scholarly cobalt-lapis accent (`--accent`) for active selection, primary CTAs, and focus rings. Reserve emerald (`--status-known`), amber (`--status-warn`), and vermilion (`--status-danger`) strictly for saved mastery, clicked/sticky attention, and real errors.
4. **Every Pixel & Glyph Is Intentional.**  
   Zero emojis as UI icons; one unified 1.5 px rounded-stroke SVG icon family. Zero placeholder filler, zero undecorated empty/loading/error strings, and zero clipped Arabic diacritics anywhere in the DOM.
5. **Keyboard-First, Zero-Lag Physics.**  
   Every action (`⌘K` palette, `⌘N` new text, `⌘\` focus mode, `←/→` word navigation, `S` save, `Enter` full entry, `Space`/`1–4` SRS review) works at 60/120 fps using `transform` and `opacity` only, honoring `prefers-reduced-motion` and macOS increased contrast.

---

## Specific Lessons Synthesized from Top Reference Apps

| Reference App | Specific Problem Solved in Qamus | Concrete Pattern Adopted |
|---|---|---|
| **Readwise Reader** | Reading pane felt boxed inside a small card; Inspector competed visually with prose. | Full-height calm opaque reading plane (`max-width: 680 px`); subtle inline highlight (`--hl`) on clicked words; docked hairline-separated right Inspector that updates instantaneously without stealing scroll position. |
| **Linear** | Card bloat, uneven whitespace in Desk/Texts/Vocab/History, generic multi-colored badges. | Asymmetric compact Desk layout; scannable list rows with aligned metadata columns (`font-variant-numeric: tabular-nums`), crisp 1 px hairlines, restrained surface elevation, and section-grouped `⌘K` command rows. |
| **OpenAI Codex Mac App** | Floating rounded sidebar gap & animated ambient gradient blobs distracted from focused work. | Edge-to-edge native macOS `.sidebar` vibrancy strip on the left (`248 px`) meeting an opaque monochrome main canvas across a 1 px vertical border; unified inset traffic lights (`--mac-safe-top`). |
| **Apple macOS HIG / Books / Dictionary / Notes** | Cramped inspector cards; un-unified focus rings; raw HTML form feel in New Text; mixed font rendering. | Apple Dictionary's clean typographic lexicon rhythm (authoritative headword + root + collapsible source sections without boxed clutter); Notes-style borderless New Text composer; Books-like Light/Dark/Sepia reading modes; native focus rings & `aria-label` VoiceOver discipline. |
| **Things 3 & Craft** | Empty/completion states felt bare; review/learn transitions lacked calm poise. | Warm, purposeful empty states with stroke icon + 1 concise sentence + clear CTA; quiet Craft-like document margins; serene centered flashcard study stage without gimmicky card-border stripes. |
| **Raycast & Arc** | Command Palette felt bare without footer key hints; Settings popover crowded the sidebar. | Raycast-style palette with section labels and `↵ open · ↑↓ move · esc close` footer hints; clean sidebar utility footer with crisp theme swatches and non-overlapping Settings popover. |
| **Material 3** | Unsystematic color shades & ad-hoc font sizes across routes. | Strict semantic token mapping (`surface`, `surface-subtle`, `ink-1/2/3`, `border-1/2`, `accent`, `status-*`) paired with a disciplined 7-step Latin scale and matching Arabic Naskh scale in `redesign/tokens.css`. |

---

## Explicit Design Assumptions Log

- **Offline Font Bundling:** Bundling `Amiri` (400, 700) and `Noto Naskh Arabic` (400, 600) locally in `redesign/fonts/` removes external Google Fonts requests so typography works cleanly in offline desktop use, with `"DecoType Naskh", "Geeza Pro", serif` as system fallbacks. Legacy saved `arFont: 'decotype'` or `'system'` values map gracefully so nothing breaks.
- **Native Shell Layout:** Keeping the Mac sidebar native (`NSVisualEffectView` `.sidebar`, `.behindWindow`) strictly inside the `248 px` left region on Desk routes (`isDesk`) avoids `backdrop-filter` cost on scrolling WebKit layers while delivering authentic macOS depth.
- **Grammar Tray + Reader Controls:** In Text and Book readers, the expanded Grammar Tray (`#grammar-tray`) docks cleanly at the bottom edge while the reader navigation bar sits above/inside the reading flow (or top/header compact bar on Book Reader) so expanded grammar analysis **never** overlaps Next/Prev/Save controls.
- **Styleguide Route Scope:** `#/styleguide` is hidden from the primary left sidebar nav (reachable directly via hash or Command Palette for verification) so student workflows stay uncluttered.
