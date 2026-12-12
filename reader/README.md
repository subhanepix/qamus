# Qāriʾ: a deterministic Arabic reader

A phone-browser app that reads Arabic the way Qamus does, without any AI model. Every reading,
meaning and iʿrāb comes from fixed rules over the Buckwalter morphology and Hans Wehr data that
Qamus already ships, so the same text always gets the same answer and it all runs offline.

Open `/reader/` on the site (it shares `engine.js` and `data/` with Qamus). Locally:
`npx http-server -p 8765 .` from the repo root, then open http://localhost:8765/reader/.

## What it does

- **Read**: paste text (or iOS Live Text), or take a photo. Each word shows an English crib under it;
  tapping a word opens its vowelled form, part of speech and root, the meaning that fits this sentence
  with the reason it was chosen, other senses and set phrases, and its full iʿrāb in Arabic.
  Words can be saved with the sentence they came from.
- **Check my Arabic**: write a sentence with its endings; each written ending is checked against the
  case or mood the sentence structure needs (for example إنّ + مرفوع, لم + مرفوع), with the reason.

## How it works (reader/lib)

| File | Job |
|---|---|
| `arabic.js` | Clean-up, tokenizing, marks, and `stemFit` (how well a written vowelled word fits a reading) |
| `lexicon.js` | Closed-class words: particles, pronouns, demonstratives, kāna/inna/ẓanna sisters |
| `morph.js` | All readings of a word: clitics, Buckwalter analyses, synthesized imperatives, guesses |
| `syntax.js` | A beam search over readings and grammatical roles, scored by rules (verbal and nominal sentences, inna/kāna, moods, idāfa, naʿt, ḥāl, tamyīz, exception, vocative, conditionals) |
| `endings.js` | The ending each case or mood needs per noun or verb class, and what was written |
| `analyze.js` | Puts it together and writes the iʿrāb text |
| `sense.js` | Parses Hans Wehr entries into senses and picks one from the prepositions, object and nearby words |
| `ocr.js` | Swappable OCR adapter; Tesseract 5 (WebAssembly) on the device, with photo clean-up |
| `ocrfix.js` | Suggests dot-swapped spellings for OCR words the dictionary doesn't know |

Tests: `node --test tests/reader.test.js` (gold roles, a held-out set, blind verse, the checker, meanings, OCR fix-ups).

## Licenses

- Tesseract.js and tesseract.js-core 5.1.1: Apache-2.0 (`vendor/tesseract/LICENSE-*`).
- Arabic model `ara.traineddata` (tessdata_fast): Apache-2.0, from the Tesseract project.
- Buckwalter morphology and Hans Wehr data: already part of Qamus (`data/`), same terms as there.
