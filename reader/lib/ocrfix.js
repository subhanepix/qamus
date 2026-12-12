// Deterministic clean-up of OCR output. Tesseract often gets the letter shape (rasm) right
// and the dots wrong, so a word with no dictionary reading is retried with dot-confusable
// letters swapped, and the swap is kept only when the word then has a real reading.

import { readingsFor } from './morph.js';
import { tokenize, isMark } from './arabic.js';

const GROUPS = ['بتثنيئ', 'جحخ', 'دذ', 'رز', 'سش', 'صض', 'طظ', 'عغ', 'فق', 'هة', 'ىي', 'اأإآ', 'وؤ'];
const ALT = new Map();
for (const g of GROUPS) for (const c of g) ALT.set(c, (ALT.get(c) || '') + g.replace(c, ''));

const known = w => readingsFor(w).some(r => r.src !== 'guess' && !r.unknown);
const best = w => Math.min(...readingsFor(w).filter(r => r.src !== 'guess').map(r => r.rank ?? 0));

/** Splits a word into [letter, marks] pairs. */
function units(word) {
  const out = [];
  for (const c of word) {
    if (isMark(c) && out.length) out[out.length - 1][1] += c;
    else out.push([c, '']);
  }
  return out;
}

/** Returns candidate spellings one or two dot-swaps away, nearest first. */
function* variants(word, maxEdits) {
  const u = units(word);
  const pos = u.map((x, i) => (ALT.has(x[0]) ? i : -1)).filter(i => i >= 0);
  const build = (repl) => u.map((x, i) => (repl.has(i) ? repl.get(i) : x[0]) + x[1]).join('');
  for (const i of pos) for (const a of ALT.get(u[i][0])) yield { w: build(new Map([[i, a]])), edits: 1 };
  // A dropped final ى (على read as عل) is common at line ends and after ل.
  yield { w: word + 'ى', edits: 1 };
  if (maxEdits < 2 || pos.length > 7) return;
  for (let p = 0; p < pos.length; p++) for (let q = p + 1; q < pos.length; q++) {
    for (const a of ALT.get(u[pos[p]][0])) for (const b of ALT.get(u[pos[q]][0])) {
      yield { w: build(new Map([[pos[p], a], [pos[q], b]])), edits: 2 };
    }
  }
}

/** Suggests up to three spellings for a word that has no reading, nearest first; null when it reads. */
export function fixWord(word, { maxEdits = 2 } = {}) {
  if (known(word)) return null;
  const seen = new Set(), alts = [];
  let nearest = Infinity;
  for (const v of variants(word, maxEdits)) {
    if (v.edits > nearest) break;
    if (seen.has(v.w) || !known(v.w)) continue;
    seen.add(v.w);
    nearest = v.edits;
    alts.push({ ...v, score: best(v.w) });
  }
  if (!alts.length) return null;
  alts.sort((a, b) => a.score - b.score);
  return { from: word, to: alts[0].w, edits: alts[0].edits, alts: alts.slice(0, 3).map(a => a.w) };
}

/**
 * Looks over OCR text for words that have no reading and suggests dot-swapped spellings.
 * Names the dictionary lacks (like وكيع) would also be "fixed", so nothing changes unless
 * apply is true; the screen shows the suggestions for the reader to accept one by one.
 */
export function fixOcrText(text, { apply = false, ...opts } = {}) {
  const toks = tokenize(text);
  let out = '', last = 0;
  const changes = [];
  for (const t of toks) {
    out += text.slice(last, t.start);
    let s = text.slice(t.start, t.end);
    if (t.type === 'word') {
      const f = fixWord(s, opts);
      if (f) { changes.push({ ...f, at: t.start }); if (apply) s = f.to; }
    }
    out += s;
    last = t.end;
  }
  out += text.slice(last);
  return { text: out, changes };
}
