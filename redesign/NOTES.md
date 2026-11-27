# Qamus — critique, roadmap, and the "Reading Desk" redesign

This folder is a standalone redesign. It reuses the real `engine.js`, `particles.js` and `data/`
from the repo root and touches nothing else. Run it with the existing dev server:

```bash
node tests/serve.js 8000
```

then open http://127.0.0.1:8000/redesign/

Its saved words, texts and history live under the `qamus.desk.v1` localStorage key, separate
from the real app's IndexedDB, so trying it can't corrupt your vocab.

**Stale files?** The main app's service worker is cache-first (with `ignoreSearch`) for *every*
same-origin file, `/redesign/` included, so you see each edit one reload late. If you've opened the
main app on `127.0.0.1:8000` before, unregister its worker in DevTools → Application, or use a
private window. That cache-first-everything behaviour is worth fixing in `sw.js` anyway: scope
it to the files in `SHELL`.

### Lookup fix found while building this (now in `engine.js`)
- **A conjunction glued to a particle.** فلمّا found no curated particle, so the Particles & Grammar
  card never showed. `lookupWord` now retries `lookupParticles` without a leading و/ف and marks those
  particles with `_prefix`, so فلمّا reads as فَ + لَمَّا "when". Roots and hits are unchanged, and the
  §8 regression still passes.
- (An earlier note here said يقرأ led with قرء "menses". That bug was in this redesign's own sort,
  not in the engine, which already puts قرأ first. There's now a guard test for it.)

---

## 1. Critique

### What's genuinely good
- **The engine is the crown jewel.** Buckwalter segmentation feeding Hans Wehr roots, soft
  tashkeel scoring, hamza-aware disambiguation, the ال / emphatic-ن retries, Qur'an-frequency
  ranking: this is better lookup than most commercial Arabic dictionaries. It's also cleanly
  separated (`engine.js` has no DOM), which is what made this redesign cheap.
- **Data loading is thoughtful.** Chunked Hans Wehr, shards loaded per first letter, split SW caches.
- **The Mac app's core idea is right.** "Scan a page → tap words in reading order → get each word
  explained in its own line" is the killer workflow for someone reading classical PDFs.
- **Grounding the LLM in retrieved entries + locking morphology to Buckwalter's parse**
  (`ContextualWordAnalysis.anchored`) is a smart way to stop the model hallucinating verb forms.
- The test suite (Playwright specs per feature + the SPEC §8 regression table) is unusually disciplined.

### Problems in the macOS app

1. **Three design languages in one window.** The web view is an editorial woodblock look (navy/gold,
   Newsreader serif, wave rules). The SwiftUI dock and inspector are stock system teal with
   hard-coded `Geeza Pro`. The native toolbar adds a third layer of chrome. The inspector even
   receives `theme` from the web view and never uses it. It reads as two apps glued together.

2. **Layout breaks at the default window size.** The web app shows its side rail only at
   `min-width: 960px`. Default window = 1320 px − 400 px inspector = **920 px**, so the Mac app opens
   in the *tablet* layout with a **phone bottom-nav** inside a desktop window. At the minimum window
   (900 − 340) the web view is 560 px: full phone layout.

3. **The AI grounding scrapes the DOM.** `observerJS` reads `innerText` from `.rh-word`,
   `section[data-sec="hw"]`, `.entry-row.hit`, `.root-chip [lang="ar"]`… Every web redesign
   (including the uncommitted one in your working tree) can silently starve the model of context
   with no error. The engine already has the structured data; expose it (`window.qamus.current()`)
   instead of parsing pixels-as-text.

4. **The origin can change under you.** `LocalWebServer` falls back to ports 41933, 41934, then any.
   IndexedDB is keyed by origin *including port*, so if 41932 is ever taken (a second copy, a crash
   leaving the socket, another app), the user opens Qamus to **empty history and vocab**. That isn't
   lost, but it's invisible until the next sync, and it's terrifying. Use a `WKURLSchemeHandler`
   (`qamus://app/`) for a stable origin, or fail loudly instead of silently changing port.

5. **Fonts need the network.** Five Google Font families are loaded from `fonts.googleapis.com`,
   and the Mac shell replaces `sw.js` with a no-op, so nothing caches them. Offline, Amiri /
   Scheherazade / Newsreader silently fall back. Bundle the woff2 files.

6. **First run assumes Ollama.** The default backend is `Local MLX / Ollama` with `gemma3:12b`, and
   Hybrid OCR is the default OCR mode. On a fresh Mac with no Ollama, the first scan and first
   analysis both error. Default to Apple Vision + Apple on-device model, detect Ollama with
   `/api/tags`, and offer to switch.

7. **The scan dock header is overloaded.** About 14 controls in one row: engine label, page pager,
   an OCR menu containing "Re-scan", *plus* a separate re-scan button, image toggle, edit toggle,
   A−/A+, Paste, folder, close. Re-scan is duplicated, and A−/A+ belongs in View menu (⌘+ / ⌘−).

8. **Scans are thrown away.** Pages live in memory (max 8) and vanish on quit. For a reading tool,
   the scanned page *is* the document. It should be persisted and reopenable.

9. **No path from "I understood this word" to "I'll remember it".** Tapping a word in a scan
   doesn't carry the line into the vocab save sheet. That's exactly the "faster word capture" item
   already sitting in `FUTURE-IDEAS.md`. The AI grammar card also can't be attached to a flashcard.

10. **Smaller things:**
    - Paste-and-scan logic is duplicated in `QamusApp.commands` and `ContentView`.
    - `developerExtrasEnabled` ships on in release builds.
    - The 1.1 s fallback timer in `handleScannedWordTap` races the DOM observer. Structured
      lookups would remove the need for it.
    - The inspector uses fixed `.system(size: 9.5/10)` fonts, which ignore Dynamic Type and
      accessibility text size.
    - The window doesn't follow system dark mode. The web theme is a manual cycle button.
    - `ScholarAIEngine.swift` is 1,000+ lines with three backends, prompt building and lenient JSON
      repair in one type.

### Problems in the web app
- **Docs and UI disagree.** README says *Paper Light / Parchment Sepia / Obsidian Night*; the current
  UI says *Washi / Prussian / Aged*.
- **The home page is a landing page.** "Five Arabic lexicons, one quiet desk." plus marketing copy
  and illustrations, for an app whose main use is fast lookups. Home should be: search, what's due,
  and what you were reading.
- **Results are a wall.** For يكتبون you get the morph strip, then *every* Hans Wehr entry under
  ك ت ب in full (a 9,000 px page). The word you actually searched is highlighted somewhere in the
  middle. Lead with the answer (the matched entry + parse), and make the rest of the root opt-in.
- **Bidi soup in definitions.** Hans Wehr lines like `to prescribe (ل s.th. to s.o.)` mix scripts
  inline, and parentheses flip. Wrapping each Arabic run in `<bdi>` (which `defHtml` already does)
  helps, but preposition hints read better as small chips.
- **`app.js` is 3,000 lines** with HTML-in-template-strings everywhere, and `style.css` is 71 KB
  including large SVG data URIs. Neither is broken, but every change costs more than it should.

---

## 2. Recommended features (roughly by value ÷ effort)

| # | Feature | Why |
|---|---|---|
| 1 | **Reader as the home of the Mac app.** Paste or scan text once, click any word, ← / → to step through words | It's how you actually use Qamus (FUTURE-IDEAS says ~80% lookup-while-reading) |
| 2 | **Save with context.** Saving from the reader stores the sentence and the exact inflected form | Turns lookups into study material for free |
| 3 | **Known-word highlighting.** Words already in your vocab are marked in the reader | Shows progress; you can skim past what you know |
| 4 | **Persist scanned pages as Texts** (image + corrected OCR), reopenable from the sidebar | A scan is a document, not a clipboard |
| 5 | **Structured lookup API** (`window.qamus.current()`), replacing DOM scraping | Fixes fragility; lets Swift render AI cards from real data |
| 6 | **System-wide lookup:** a Services menu item and a global hotkey (select Arabic in Preview, Safari or a PDF → Qamus panel) | Most reading happens in *other* apps |
| 7 | **Cloze review cards:** the context sentence with the word blanked | Better recall than word → meaning alone |
| 8 | **Bundle fonts + stable origin + Apple-first AI defaults** | Removes the three "it broke for no reason" failure modes |
| 9 | **Morphology drills:** "which form is اِسْتَكْتَبَ?" using the existing verb-form data | Uses data you already ship |
| 10 | **Reading stats:** words looked up per text, unknown-word density, streak | Motivation, cheap to compute |
| 11 | **Export a text with glosses** (interlinear PDF / Markdown) | Good for class notes |
| 12 | **Shortcuts / App Intents:** "Look up in Qamus", "Add to vocab" | Native Mac integration |

---

## 3. The redesign: "Reading Desk"

The main idea is to **flip the hierarchy.** The dictionary stops being the page and becomes the
*inspector*. The page is what you're reading.

```
┌─────────────┬──────────────────────────────────┬──────────────────────┐
│ Library     │  Reader (or full Entry)           │  Lookup inspector    │
│  Desk       │                                   │   كَتَبَ  kataba      │
│  Texts   3  │  كانَ الطالبُ يقرأُ [كتابًا] قديمًا… │   ك + تاب ← root     │
│  Vocab  12  │                                   │   In this sentence   │
│  Review  4  │   ← → step words · S save         │   Hans Wehr ▸        │
│  History    │                                   │   Lane ▸  Mufradāt ▸ │
└─────────────┴──────────────────────────────────┴──────────────────────┘
```

- **One visual language.** System UI font + a single serif Arabic face, neutral chrome, one ink accent
  and a saffron highlight for the active word. It's meant to sit next to native SwiftUI without
  clashing. It follows the system light/dark setting by default.
- **Three panes that degrade.** Under 1,100 px the inspector becomes a sheet, under 760 px the sidebar
  collapses, and on a phone the inspector is a bottom sheet. At the Mac app's default size it's
  always the full desktop layout.
- **Inspector leads with the answer.** The word as written, its parse (prefix + stem + suffix), the
  matched meaning, then the sentence you found it in. The dictionaries are collapsible sections below.
  "Open full entry" moves the whole entry into the centre pane.
- **⌘K command palette** for search + commands (paste text, theme, go to review).
- **Built for the native shell.** `window.qamus` exposes `openPassage(text, meta)`, `lookup(word)`,
  `current()` (structured JSON, no scraping) and `showAnalysis(json)`, which renders the
  ContextualWordAnalysis card *inside* the web inspector. It also posts `{type:'analyze', …}` to
  `webkit.messageHandlers.qamusNative` when running in the Mac app. That would let the SwiftUI
  inspector and scan dock shrink to an OCR service that calls `openPassage`.
