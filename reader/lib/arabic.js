// Arabic text utilities for the deterministic reader: input clean-up (Live Text / OCR / pasted PDF text),
// tokenizing, and reading the harakat written on a word. Pure functions, no DOM, no engine state.

export const HARAKAT = 'ًٌٍَُِّْٰ';
const MARK_RE = /[ؐ-ًؚ-ٰٟۖ-ۭ]/;
const ALL_MARKS_RE = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
export const isMark = c => MARK_RE.test(c);
export const stripMarks = s => String(s || '').replace(ALL_MARKS_RE, '');
export const AR_LETTER = /[ء-غف-يٱپچژکگی]/;

const MARK_NAME = {
  'َ': 'a', 'ُ': 'u', 'ِ': 'i',
  'ً': 'A', 'ٌ': 'U', 'ٍ': 'I',
  'ْ': 'o', 'ّ': '~', 'ٰ': 'a',
};

/**
 * Cleans text pasted from Live Text, a PDF or OCR: presentation forms become ordinary letters (NFKC),
 * bidi controls, zero-width characters and tatweel go, Persian kaf/yeh become Arabic, and spacing is tidied.
 * Line breaks are kept: they mark verses and lines.
 */
export function cleanInput(text) {
  let s = String(text || '');
  // Presentation forms (ﻛﺘﺎﺏ) from PDFs and some OCR become base letters; NFKC also splits ligatures like ﻻ.
  s = s.replace(/[ﭐ-﷿ﹰ-﻿]+/g, m => m.normalize('NFKC'));
  s = s.replace(/[​-‏‪-‮⁦-⁩﻿؜]/g, '');
  s = s.replace(/ـ/g, '');
  s = s.replace(/ک/g, 'ك').replace(/ی/g, 'ي').replace(/ۀ/g, 'ة');
  // A haraka typed before shadda (ـَّ written as fatha + shadda) is put in the canonical order: shadda first.
  s = s.replace(/([ً-ِْ])ّ/g, 'ّ$1');
  s = s.replace(/\r\n?/g, '\n').replace(/[ \t ]+/g, m => (m.length >= 3 || /\t/.test(m) ? '   ' : ' '));
  s = s.split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

const WORD_RE = /[ء-غف-يٱپچژکگیً-ٰٟؐ-ؚۖ-ۭ]+/y;
const NUM_RE = /[0-9٠-٩۰-۹]+/y;

/**
 * Splits text into tokens: words, numbers, punctuation and breaks.
 * `break` tokens separate clauses hard (sentence punctuation, line ends, hemistich gaps);
 * `comma` tokens are soft separators.
 */
export function tokenize(text) {
  const out = [];
  const s = String(text || '');
  let i = 0;
  while (i < s.length) {
    WORD_RE.lastIndex = i;
    let m = WORD_RE.exec(s);
    if (m) {
      // A run of marks with no letter (a stray haraka) is not a word.
      if (AR_LETTER.test(m[0])) out.push({ type: 'word', text: m[0], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    NUM_RE.lastIndex = i;
    m = NUM_RE.exec(s);
    if (m) {
      out.push({ type: 'num', text: m[0], start: i, end: i + m[0].length });
      i += m[0].length;
      continue;
    }
    const c = s[i];
    if (c === '\n') out.push({ type: 'break', kind: 'line', text: c, start: i, end: i + 1 });
    else if (s.startsWith('   ', i)) {
      out.push({ type: 'break', kind: 'hemistich', text: '   ', start: i, end: i + 3 });
      i += 3;
      while (s[i] === ' ') i++;
      continue;
    } else if (/[.!?؟؛:…*۝«»"]/.test(c)) {
      out.push({ type: 'break', kind: 'punct', text: c, start: i, end: i + 1 });
    } else if (/[،,]/.test(c)) out.push({ type: 'comma', text: c, start: i, end: i + 1 });
    else if (/[(){}\[\]﴾﴿]/.test(c)) out.push({ type: 'punct', text: c, start: i, end: i + 1 });
    i++;
  }
  return out;
}

/** Letters of a word with the marks written on each: [{ ch: 'ك', marks: 'َ' }, …]. */
export function letters(word) {
  const out = [];
  for (const c of String(word || '')) {
    if (isMark(c)) {
      if (out.length) out[out.length - 1].marks += c;
    } else if (c !== 'ـ') out.push({ ch: c, marks: '' });
  }
  return out;
}

/** Short names for the vowel marks on one letter: 'a' 'u' 'i' (fatha/damma/kasra), 'A' 'U' 'I' (tanween), 'o' (sukun), '~' (shadda). */
export function markNames(marks) {
  return [...String(marks || '')].map(c => MARK_NAME[c]).filter(Boolean);
}

/** The case/mood vowel among a letter's marks (shadda ignored): 'a' 'u' 'i' 'A' 'U' 'I' 'o' or ''. */
export function vowelOf(marks) {
  const n = markNames(marks).filter(x => x !== '~');
  return n.length ? n[n.length - 1] : '';
}

/** True when most letters of a word carry a mark, i.e. the writer is vowelling it. */
export function isVowelled(word) {
  const L = letters(word).filter(l => AR_LETTER.test(l.ch));
  if (!L.length) return false;
  const marked = L.filter(l => l.marks).length;
  return marked >= Math.max(1, Math.ceil(L.length / 2) - 1);
}

export const hasAnyMark = word => /[ً-ْٰ]/.test(String(word || ''));

/** Arabic names of case and mood vowels, for explanations. */
export const VOWEL_AR = {
  u: 'الضمة', a: 'الفتحة', i: 'الكسرة', U: 'تنوين الضم', A: 'تنوين الفتح', I: 'تنوين الكسر', o: 'السكون',
};
export const VOWEL_EN = {
  u: 'ḍamma (-u)', a: 'fatḥa (-a)', i: 'kasra (-i)', U: 'tanwīn ḍamm (-un)', A: 'tanwīn fatḥ (-an)',
  I: 'tanwīn kasr (-in)', o: 'sukūn (no vowel)',
};

const HAMZA_CH = /[أإآءؤئ]/;
const baseOf = ch => ch.replace(/[أإآٱ]/, 'ا').replace('ى', 'ي').replace(/[ؤ]/, 'و').replace(/[ئ]/, 'ي').replace('ة', 'ه');

/**
 * How well a written word's stem (everything but the final case vowel) fits a candidate
 * vocalization: hamza seats, shadda and internal vowels. Positive is good, negative conflicts.
 * The final vowel is left out because that is what iʿrāb decides; a check of a sentence must not
 * let a wrong case ending pull the parser to a different word.
 */
export function stemFit(surface, voc) {
  const A = letters(surface).filter(l => AR_LETTER.test(l.ch));
  const B = letters(voc).filter(l => AR_LETTER.test(l.ch));
  if (!A.length || !B.length) return 0;
  // آ in one is ءا in the other: expand both so they line up
  const expand = L => L.flatMap(l => l.ch === 'آ' ? [{ ch: 'أ', marks: 'َ' }, { ch: 'ا', marks: l.marks }] : [l]);
  const a = expand(A), b = expand(B);
  if (a.length !== b.length) return a.map(l => baseOf(l.ch)).join('') === b.map(l => baseOf(l.ch)).join('') ? -2.5 : -3;
  const vowelled = isVowelled(surface);
  let s = 0;
  for (let k = 0; k < a.length; k++) {
    const x = a[k], y = b[k], last = k === a.length - 1;
    if (baseOf(x.ch) !== baseOf(y.ch) && !(HAMZA_CH.test(x.ch) && HAMZA_CH.test(y.ch))) return s - 2;
    const xh = HAMZA_CH.test(x.ch), yh = HAMZA_CH.test(y.ch);
    if (xh && !yh && y.ch !== 'ٱ') s -= 1.5;
    if (!xh && yh && vowelled) s -= k === 0 ? 0.4 : 1.5;
    const xs = x.marks.includes('ّ'), ys = y.marks.includes('ّ');
    if (xs && !ys) s -= 1.5;
    else if (!xs && ys && vowelled) s -= 0.8;
    else if (xs && ys) s += 0.5;
    if (last) continue;
    const xv = vowelOf(x.marks), yv = vowelOf(y.marks);
    if (xv && yv) s += xv === yv ? 0.4 : -1;
  }
  return s;
}
