# Redesign report

A new look for the whole Mac app, on the branch `redesign/pro-ui-2`. Nothing was removed: every screen, shortcut, button and saved item is still there. The website is untouched.

## What changed

- **Look.** White or near-black pages, one set of greys, thin lines instead of boxes. Colour now only says something about a word: yellow is the word you are on, green is known, amber is due, red is wrong. The paper feel lives on in the Sepia theme.
- **Reading.** The passage is the largest and darkest thing on screen. In a small window the sidebar steps away while you read. Book pages and pasted texts work the same way.
- **The word panel.** It answers in order: what the word means here, what it can mean, how it is built, then the dictionaries. The grammar bar sits under the text and folds away.
- **Dictionary entries.** Hans Wehr's shorthand is spelled out. `(ل هـ s.th. to s.o.)` now reads "something to someone, using ل". Phrases and plurals carry their vowels where the transliteration allows it.
- **Study mode.** One question at a time, with a hint, a choice of answers, and two quiet ways out.
- **Review and Learn.** One card shape, buttons that stay in one place, and the next review date on every grade.
- **Look up.** ⌘K finds words, roots, English meanings, your texts, your books and every command.
- **Empty, loading and error screens.** All designed. If the grammar model is off, the error offers to start it.
- **Mac.** The sidebar uses the system's own material, the toolbar is unified, and the app follows Reduce Motion and Increase Contrast.

All colours, sizes and timings are in `redesign/tokens.css`. The page `#/styleguide` shows them in use.

The plan is in [design-brief.md](design-brief.md). Every problem found and every score is in [design-audit.md](design-audit.md).

## Checks

| Check | Result |
|---|---|
| Every route, shortcut and main button, on sample data | 68 of 68 pass in light and dark, at both window sizes |
| Redesign tests | 29 of 29 pass |
| Website unit tests | 52 of 52 pass |
| Website browser tests | 27 of 28 pass |
| Text contrast (WCAG AA) | 81 of 81 colour pairs pass |
| Buttons and links without a spoken name | None |
| Word click to meaning on screen | 18 ms, the same as before (17.7 ms) |
| Scrolling | 16.7 ms per frame at most, a steady 60 per second |
| Reduce Motion | Animations are off |
| Website files | Unchanged |

The one failing website test is `intro.spec.js`. It expects a next review in 4 days and gets 16, because of the new review schedule already on `feat/fsrs-lisan`. This work does not touch it.

**In the installed app,** on a real library with real scans, I opened the Desk, Texts, Books, a book page, New text, Review, Learn, Vocabulary, History, Look up, Settings, the side panel and the engine settings, and switched between dark, sepia and light. That turned up two faults the browser screenshots could not show, both fixed: the toolbar buttons followed the Mac's light or dark setting instead of Qamus's own, and Learn briefly showed one text's estimate under another.

**Not checked by hand in the installed app:** looking up a word and grading a card (the app was signed in, and both would have changed real study data), Paste picture, dragging the window to a new size, and the "Start Ollama" button. The first two pass in the same code on sample data, and the layout was checked at two window sizes.

## How to go back

**The app.** The version you had before is kept in Applications as `Qamus (before pro redesign 2)`. Quit Qamus and open that one. To put it back for good, delete `Qamus`, then rename the old one to `Qamus`. Your words, texts and reviews are stored apart from the app, so switching either way loses nothing.

**The code.** The state before this work is tagged:

```bash
git checkout pre-pro-redesign-2
```

Closing the pull request without merging also leaves everything as it was. If it has been merged, revert the merge commit.

## Before and after

Sample data throughout. Each pair is light at 1600×1000, then dark at 1100×700. The other two combinations are in [`shots/`](shots/).

### Reading a text

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/text-reader.jpg) | ![After, light](shots/after/light/1600x1000/text-reader.jpg) |
| ![Before, dark](shots/before/dark/1100x700/text-reader.jpg) | ![After, dark](shots/after/dark/1100x700/text-reader.jpg) |

### Word panel and grammar

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/inspector-grammar.jpg) | ![After, light](shots/after/light/1600x1000/inspector-grammar.jpg) |
| ![Before, dark](shots/before/dark/1100x700/inspector-grammar.jpg) | ![After, dark](shots/after/dark/1100x700/inspector-grammar.jpg) |

### Study mode, typed root

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/study-mode.jpg) | ![After, light](shots/after/light/1600x1000/study-mode.jpg) |
| ![Before, dark](shots/before/dark/1100x700/study-mode.jpg) | ![After, dark](shots/after/dark/1100x700/study-mode.jpg) |

### Study mode, choices

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/study-mode-2.jpg) | ![After, light](shots/after/light/1600x1000/study-mode-2.jpg) |
| ![Before, dark](shots/before/dark/1100x700/study-mode-2.jpg) | ![After, dark](shots/after/dark/1100x700/study-mode-2.jpg) |

### Focus mode

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/focus-mode.jpg) | ![After, light](shots/after/light/1600x1000/focus-mode.jpg) |
| ![Before, dark](shots/before/dark/1100x700/focus-mode.jpg) | ![After, dark](shots/after/dark/1100x700/focus-mode.jpg) |

### Reading a book page

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/book-reader.jpg) | ![After, light](shots/after/light/1600x1000/book-reader.jpg) |
| ![Before, dark](shots/before/dark/1100x700/book-reader.jpg) | ![After, dark](shots/after/dark/1100x700/book-reader.jpg) |

### A word on a book page

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/book-reader-lookup.jpg) | ![After, light](shots/after/light/1600x1000/book-reader-lookup.jpg) |
| ![Before, dark](shots/before/dark/1100x700/book-reader-lookup.jpg) | ![After, dark](shots/after/dark/1100x700/book-reader-lookup.jpg) |

### Loading

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/states-loading.jpg) | ![After, light](shots/after/light/1600x1000/states-loading.jpg) |
| ![Before, dark](shots/before/dark/1100x700/states-loading.jpg) | ![After, dark](shots/after/dark/1100x700/states-loading.jpg) |

### Error

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/states-error.jpg) | ![After, light](shots/after/light/1600x1000/states-error.jpg) |
| ![Before, dark](shots/before/dark/1100x700/states-error.jpg) | ![After, dark](shots/after/dark/1100x700/states-error.jpg) |

### Dictionary entry, a word

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/entry.jpg) | ![After, light](shots/after/light/1600x1000/entry.jpg) |
| ![Before, dark](shots/before/dark/1100x700/entry.jpg) | ![After, dark](shots/after/dark/1100x700/entry.jpg) |

### Dictionary entry, a root

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/entry-root.jpg) | ![After, light](shots/after/light/1600x1000/entry-root.jpg) |
| ![Before, dark](shots/before/dark/1100x700/entry-root.jpg) | ![After, dark](shots/after/dark/1100x700/entry-root.jpg) |

### English search

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/entry-english.jpg) | ![After, light](shots/after/light/1600x1000/entry-english.jpg) |
| ![Before, dark](shots/before/dark/1100x700/entry-english.jpg) | ![After, dark](shots/after/dark/1100x700/entry-english.jpg) |

### Desk

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/desk.jpg) | ![After, light](shots/after/light/1600x1000/desk.jpg) |
| ![Before, dark](shots/before/dark/1100x700/desk.jpg) | ![After, dark](shots/after/dark/1100x700/desk.jpg) |

### Desk, first run

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/desk-empty.jpg) | ![After, light](shots/after/light/1600x1000/desk-empty.jpg) |
| ![Before, dark](shots/before/dark/1100x700/desk-empty.jpg) | ![After, dark](shots/after/dark/1100x700/desk-empty.jpg) |

### Texts

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/texts.jpg) | ![After, light](shots/after/light/1600x1000/texts.jpg) |
| ![Before, dark](shots/before/dark/1100x700/texts.jpg) | ![After, dark](shots/after/dark/1100x700/texts.jpg) |

### Texts, empty

| Before | After |
|---|---|
| Not photographed before | ![After, light](shots/after/light/1600x1000/texts-empty.jpg) |
| Not photographed before | ![After, dark](shots/after/dark/1100x700/texts-empty.jpg) |

### Books

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/books.jpg) | ![After, light](shots/after/light/1600x1000/books.jpg) |
| ![Before, dark](shots/before/dark/1100x700/books.jpg) | ![After, dark](shots/after/dark/1100x700/books.jpg) |

### Books, empty

| Before | After |
|---|---|
| Not photographed before | ![After, light](shots/after/light/1600x1000/books-empty.jpg) |
| Not photographed before | ![After, dark](shots/after/dark/1100x700/books-empty.jpg) |

### New text

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/new-text.jpg) | ![After, light](shots/after/light/1600x1000/new-text.jpg) |
| ![Before, dark](shots/before/dark/1100x700/new-text.jpg) | ![After, dark](shots/after/dark/1100x700/new-text.jpg) |

### Vocabulary

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/vocab.jpg) | ![After, light](shots/after/light/1600x1000/vocab.jpg) |
| ![Before, dark](shots/before/dark/1100x700/vocab.jpg) | ![After, dark](shots/after/dark/1100x700/vocab.jpg) |

### Vocabulary folder

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/vocab-folder.jpg) | ![After, light](shots/after/light/1600x1000/vocab-folder.jpg) |
| ![Before, dark](shots/before/dark/1100x700/vocab-folder.jpg) | ![After, dark](shots/after/dark/1100x700/vocab-folder.jpg) |

### Vocabulary, selecting

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/vocab-select.jpg) | ![After, light](shots/after/light/1600x1000/vocab-select.jpg) |
| ![Before, dark](shots/before/dark/1100x700/vocab-select.jpg) | ![After, dark](shots/after/dark/1100x700/vocab-select.jpg) |

### Vocabulary, empty

| Before | After |
|---|---|
| Not photographed before | ![After, light](shots/after/light/1600x1000/vocab-empty.jpg) |
| Not photographed before | ![After, dark](shots/after/dark/1100x700/vocab-empty.jpg) |

### History

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/history.jpg) | ![After, light](shots/after/light/1600x1000/history.jpg) |
| ![Before, dark](shots/before/dark/1100x700/history.jpg) | ![After, dark](shots/after/dark/1100x700/history.jpg) |

### History, empty

| Before | After |
|---|---|
| Not photographed before | ![After, light](shots/after/light/1600x1000/history-empty.jpg) |
| Not photographed before | ![After, dark](shots/after/dark/1100x700/history-empty.jpg) |

### Nothing found

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/states-empty.jpg) | ![After, light](shots/after/light/1600x1000/states-empty.jpg) |
| ![Before, dark](shots/before/dark/1100x700/states-empty.jpg) | ![After, dark](shots/after/dark/1100x700/states-empty.jpg) |

### Look up, with results

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/palette.jpg) | ![After, light](shots/after/light/1600x1000/palette.jpg) |
| ![Before, dark](shots/before/dark/1100x700/palette.jpg) | ![After, dark](shots/after/dark/1100x700/palette.jpg) |

### Look up, just opened

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/palette-home.jpg) | ![After, light](shots/after/light/1600x1000/palette-home.jpg) |
| ![Before, dark](shots/before/dark/1100x700/palette-home.jpg) | ![After, dark](shots/after/dark/1100x700/palette-home.jpg) |

### Settings

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/settings.jpg) | ![After, light](shots/after/light/1600x1000/settings.jpg) |
| ![Before, dark](shots/before/dark/1100x700/settings.jpg) | ![After, dark](shots/after/dark/1100x700/settings.jpg) |

### Learn

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/learn.jpg) | ![After, light](shots/after/light/1600x1000/learn.jpg) |
| ![Before, dark](shots/before/dark/1100x700/learn.jpg) | ![After, dark](shots/after/dark/1100x700/learn.jpg) |

### Learn, empty

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/learn-empty.jpg) | ![After, light](shots/after/light/1600x1000/learn-empty.jpg) |
| ![Before, dark](shots/before/dark/1100x700/learn-empty.jpg) | ![After, dark](shots/after/dark/1100x700/learn-empty.jpg) |

### Learn session, question

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/learn-session.jpg) | ![After, light](shots/after/light/1600x1000/learn-session.jpg) |
| ![Before, dark](shots/before/dark/1100x700/learn-session.jpg) | ![After, dark](shots/after/dark/1100x700/learn-session.jpg) |

### Learn session, answer

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/learn-session-2.jpg) | ![After, light](shots/after/light/1600x1000/learn-session-2.jpg) |
| ![Before, dark](shots/before/dark/1100x700/learn-session-2.jpg) | ![After, dark](shots/after/dark/1100x700/learn-session-2.jpg) |

### Review, question

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/review.jpg) | ![After, light](shots/after/light/1600x1000/review.jpg) |
| ![Before, dark](shots/before/dark/1100x700/review.jpg) | ![After, dark](shots/after/dark/1100x700/review.jpg) |

### Review, answer

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/review-answer.jpg) | ![After, light](shots/after/light/1600x1000/review-answer.jpg) |
| ![Before, dark](shots/before/dark/1100x700/review-answer.jpg) | ![After, dark](shots/after/dark/1100x700/review-answer.jpg) |

### Review, empty

| Before | After |
|---|---|
| Not photographed before | ![After, light](shots/after/light/1600x1000/review-empty.jpg) |
| Not photographed before | ![After, dark](shots/after/dark/1100x700/review-empty.jpg) |

### Flashcards

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/browse.jpg) | ![After, light](shots/after/light/1600x1000/browse.jpg) |
| ![Before, dark](shots/before/dark/1100x700/browse.jpg) | ![After, dark](shots/after/dark/1100x700/browse.jpg) |

### Style guide

| Before | After |
|---|---|
| ![Before, light](shots/before/light/1600x1000/styleguide.jpg) | ![After, light](shots/after/light/1600x1000/styleguide.jpg) |
| ![Before, dark](shots/before/dark/1100x700/styleguide.jpg) | ![After, dark](shots/after/dark/1100x700/styleguide.jpg) |
