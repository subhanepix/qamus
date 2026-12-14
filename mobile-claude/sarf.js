// Deterministic Arabic morphology (ṣarf) & weak-spot classifier.
// Pure local JS (<0.2 ms, zero extra AI calls). Reuses Buckwalter parse tuples from engine.js
// and reconciles them with Gemma 4's contextual analysis (Gemma wins on disagreement).

import { norm, VERB_PATTERNS } from '../engine.js';

const DIAC_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g;
const stripDiac = s => String(s || '').replace(DIAC_RE, '');
const MARK_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u0640]/;

const WEAK = new Set(['و', 'ي', 'ى', 'ا']);
const HAMZATED_RE = /[أإآءؤئ]/;
const ARABIC_LETTER_RE = /[\u0621-\u064A]/;

export const ROOT_TYPE_META = {
  sound: { label: 'Sound root', ar: 'سالم', hint: 'All three radicals stay stable across conjugations.' },
  hollow: { label: 'Hollow root', ar: 'أجوف', hint: 'Middle weak radical (و/ي) shifts into ا/ُ/ِ or drops in jussive & imperative.' },
  defective: { label: 'Defective root', ar: 'ناقص', hint: 'Final weak radical (و/ي/ى) drops or mutates at word endings.' },
  assimilated: { label: 'Assimilated root', ar: 'مثال', hint: 'Initial و typically drops in the active present (وَجَدَ → يَجِدُ).' },
  'doubly-weak': { label: 'Doubly weak root', ar: 'لفيف', hint: 'Two weak radicals (و/ي); conjugates defectively at the end.' },
  hamzated: { label: 'Hamzated root', ar: 'مهموز', hint: 'Contains hamza; its seat (أ/إ/ؤ/ئ/آ) shifts with adjacent vowels.' },
  doubled: { label: 'Doubled / geminate root', ar: 'مضاعف', hint: 'Identical 2nd & 3rd radicals contract with shadda (مَرَّ) and separate before consonant suffixes (مَرَرْتُ).' },
  quadriliteral: { label: 'Quadriliteral / non-triliteral', ar: 'رباعي', hint: 'Four-letter root or fixed noun pattern.' },
};

/** Normalizes root letters cleanly (strips harakat, replaces impossible ة with ه, returns spaced letters). */
export function normalizeRootLetters(letters) {
  const cleaned = stripDiac(String(letters || '')).replace(/ة/g, 'ه');
  const chars = [...cleaned].filter(c => ARABIC_LETTER_RE.test(c));
  return chars.join(' ');
}

/**
 * Classifies a root BEFORE hamza folding so hamzated roots (`أ ج ر`, `س أ ل`) stay distinguishable from weak ones.
 * Accepts spaced letters (`"ق و ل"`, `"م ر ر"`) or compact root strings (`"قول"`, `"مر"`).
 */
export function rootType(letters) {
  const raw = stripDiac(String(letters || '')).replace(/ة/g, 'ه').replace(/\s+/g, '');
  if (!raw) return 'sound';
  const chars = [...raw].filter(c => ARABIC_LETTER_RE.test(c));
  if (!chars.length) return 'sound';
  if (chars.length >= 4) return 'quadriliteral';

  // Two-letter Hans Wehr keys like "مر" or "حث" are geminates (م ر ر), unless preceded/ended by weak letter edge cases.
  if (chars.length === 2) {
    if (HAMZATED_RE.test(raw) || chars.includes('ا')) return 'hamzated';
    if (WEAK.has(chars[1])) return 'defective';
    if (WEAK.has(chars[0])) return 'assimilated';
    return 'doubled';
  }

  const c1 = chars[0], c2 = chars[1], c3 = chars[2];
  const n1 = norm(c1), n2 = norm(c2), n3 = norm(c3);

  // Dictionary root keys fold every hamza seat (أ إ ء ؤ ئ) to ا, while weak radicals are written و / ي / ى.
  // So a radical ا is a hamza: قرا = ق ر أ, سال = س أ ل, اخذ = أ خ ذ (never defective / hollow / sound).
  if (HAMZATED_RE.test(raw) || chars.includes('ا')) return 'hamzated';
  if (n2 === n3) return 'doubled';
  const weakCount = [c1, c2, c3].filter(c => c === 'و' || c === 'ي' || c === 'ى').length;
  if (weakCount >= 2) return 'doubly-weak';
  if (c2 === 'و' || c2 === 'ي') return 'hollow';
  if (c3 === 'و' || c3 === 'ي' || c3 === 'ى') return 'defective';
  if (c1 === 'و' || c1 === 'ي') return 'assimilated';
  if (n1 === n2) return 'sound';
  return 'sound';
}

/** Extracts verb form (I–X) from a classical Arabic wazn tag like `(فَعَّلَ)`, `(افْتَعَلَ)`, or `(أَفْعَلَ)`. */
export function formFromArabicTag(arabicTag = '') {
  const s = String(arabicTag || '').replace(/\u0671/g, 'ا').replace(/[\u064B-\u0650\u0652-\u065F\u0670\u0640]/g, '');
  if (!s) return null;
  // Normalize ّ order if needed; inspect parenthesized patterns first, then full string
  const targets = [...[...s.matchAll(/\(([^)]+)\)/g)].map(m => m[1]), s];
  for (const t of targets) {
    const clean = t.trim();
    if (/استفعل|يستفعل/.test(clean)) return 'X';
    if (/انفعل|ينفعل/.test(clean)) return 'VII';
    if (/افتعل|يفتعل/.test(clean)) return 'VIII';
    if (/افعل\u0651|يفعل\u0651/.test(clean)) return 'IX';
    if (/تفاعل|يتفاعل/.test(clean)) return 'VI';
    if (/تفع\u0651ل|يتفع\u0651ل/.test(clean)) return 'V';
    if (/فاعل|يفاعل/.test(clean)) return 'III';
    if (/(?:أفعل|افعل)/.test(clean) && !/\u0651/.test(clean)) return 'IV';
    if (/فع\u0651ل|يفع\u0651ل/.test(clean)) return 'II';
    if (/^فعل$/.test(clean) || /^يفعل$/.test(clean)) return 'I';
  }
  return null;
}

/** Root letters for display: a folded radical ا is shown as the hamza it stands for (ق ر ا -> ق ر أ). */
export function displayRootLetters(letters) {
  const chars = [...String(letters || '').replace(/\s+/g, '')].filter(c => ARABIC_LETTER_RE.test(c));
  return chars.map(c => (c === 'ا' ? 'أ' : c)).join(' ');
}

/**
 * Verb form from the dictionary lemma (the 3rd masc. sg. past, e.g. قال, ٱِسْتَخْلَف, أَكْرَم, قاتَل), which is far
 * more reliable than the inflected surface word: hollow قال has a long ā like Form III قاتَل but only 3 letters.
 * `root` (spaced or compact letters) settles the few shapes the lemma alone can't: استمع (VIII of س م ع) vs
 * استحى (X of ح ي ي). Returns null rather than guess (آمَنَ Form IV and آخَذَ Form III are spelled alike).
 */
export function formFromLemma(lemma = '', root = '') {
  const raw = String(lemma || '').trim();
  const startsWasla = /^\u0671/.test(raw);
  const v = raw.replace(/\u0671/g, 'ا');
  const bare = stripDiac(v);
  if (!bare) return null;
  const n = bare.length;
  const hasShadda = /\u0651/.test(v);
  const r0 = [...stripDiac(String(root || '')).replace(/\s+/g, '')][0] || '';
  // Index of the base letter carrying the (first) shadda.
  let shaddaAt = -1;
  { let i = -1; for (const ch of v) { if (ch === '\u0651') { if (shaddaAt < 0) shaddaAt = i; } else if (!MARK_RE.test(ch)) i++; } }
  // آ + two letters: Form IV آمَنَ / آتَى (from أَأْفَعَلَ) or Form III آخَذَ / آزَرَ (from أَافَعَلَ). Undecidable here.
  if (/^آ/.test(bare)) return n === 3 && !hasShadda ? null : (n === 2 && hasShadda ? 'IV' : null);
  if (/^است/.test(bare)) {
    if (n >= 6) return 'X';
    if (n === 5) {
      if (hasShadda && r0 !== 'س') return 'X';                 // اسْتَمَرَّ
      if (r0 && r0 !== 'س') return 'X';                         // اسْتَحَى (ح ي ي)
      if (r0 === 'س') return 'VIII';                            // اسْتَمَعَ (س م ع)
      return null;
    }
  }
  // انْتَظَرَ / انْتَهَى are Form VIII of ن-initial roots, not Form VII.
  if (/^انت/.test(bare) && n === 5 && (!r0 || r0 === 'ن')) return 'VIII';
  if (/^ان/.test(bare) && (n === 5 || (n === 4 && hasShadda && shaddaAt === 3)) && r0 !== 'ن') return 'VII';
  // Form VIII, incl. assimilated infix: اصْطَبَرَ، ازْدَادَ، اتَّصَلَ، ادَّعَى، اطَّلَعَ، اذَّكَرَ، اضْطَرَّ
  if (/^ا/.test(bare)) {
    if (n === 5 && /^ا.[تطد]/.test(bare)) return 'VIII';
    if (n === 4 && shaddaAt === 1 && /^ا[تدذزصضطظث]/.test(bare)) return 'VIII';
    if (n === 4 && /^ا.[تطد]/.test(bare) && shaddaAt === 3) return 'VIII';  // اضْطَرَّ، احْتَلَّ
    if (n === 5 && bare[3] === bare[4]) return 'IX';                         // اِحْمَارَّ-type spelled out
    if (n === 4 && shaddaAt === 3) return 'IX';                              // اِحْمَرَّ
  }
  if (/^ت/.test(bare) && n === 5 && bare[2] === 'ا') return 'VI';
  if (/^ت/.test(bare) && n === 4 && shaddaAt === 2) return 'V';
  if (n === 4 && bare[1] === 'ا') return 'III';
  if (!startsWasla && /^أ/.test(bare) && ((n === 4 && !hasShadda) || (n === 3 && shaddaAt === 2))) return 'IV';  // أَكْرَمَ، أَحَبَّ
  // Form II: shadda on the middle radical of a 3-letter verb (سَلَّم), not on the last (geminate مَرّ).
  if (n === 3 && shaddaAt === 1) return 'II';
  if (n === 3 || (n === 2 && hasShadda)) return 'I';
  return null;
}

/** Form from Gemma's explicit "Form N" label (the Mac app anchors it to the Buckwalter candidate it chose). */
function formFromLabel(posText = '') {
  const pm = String(posText || '').match(/\bForm\s+(XI|IX|X|IV|V?I{1,3})\b/i);
  return pm && VERB_PATTERNS[pm[1].toUpperCase()] ? pm[1].toUpperCase() : null;
}

// Imperfect-verb prefixes end with the person marker (يَ / تَ / أَ / نَ): that's inflection, not a clitic.
function parseProclitics(preAr = '', preCat = '') {
  const out = [];
  let p = stripDiac(preAr).replace(/ٱ/g, 'ا');
  const c = String(preCat || '');
  if (/^IVPref-/i.test(c) && /[يتأان]$/.test(p)) p = p.slice(0, -1);
  while (p) {
    if (p.startsWith('ال')) { out.push('ال'); p = p.slice(2); continue; }
    if (p.startsWith('لل')) { out.push('لِ', 'ال'); p = p.slice(2); continue; }
    const ch = p[0];
    if (ch === 'و') out.push('و');
    else if (ch === 'ف') out.push('ف');
    else if (ch === 'ب') out.push('بِ');
    else if (ch === 'ك') out.push('كَ');
    else if (ch === 'س') out.push('سَ');
    else if (ch === 'ل') out.push(/Pref-La\b|PVPref-La/i.test(c) ? 'لَ' : 'لِ');
    else if (ch === 'أ' || ch === 'ا') out.push('أَ');
    p = p.slice(1);
  }
  return [...new Set(out)];
}

// Buckwalter suffix glosses read "<subject>  <object>" (two spaces): "we  it/him", "you [masc.pl.]  it/him",
// "he/it  us". Imperfect suffixes carry only agreement ("[masc.pl.]") or only an object ("you" on IVSuff-k).
function splitSuffixGloss(sufCat = '', sufGloss = '', stemCat = '') {
  const g = String(sufGloss || '').trim();
  const parts = g.split(/\s{2,}/).map(x => x.trim()).filter(Boolean);
  if (/^IV/.test(stemCat)) {
    // IV subject comes from the prefix; a bracketed tag is agreement, anything else is an object pronoun.
    const agr = parts.filter(x => /^\[/.test(x));
    const obj = parts.filter(x => !/^\[/.test(x));
    return { subject: agr[0] || '', object: obj[0] || '' };
  }
  if (/^(PV|CV)/.test(stemCat)) return { subject: parts[0] || '', object: parts[1] || '' };
  // Nouns: NSuff-h "its/his", "our"… is a possessive pronoun; bracketed tags are case/number.
  const poss = parts.filter(x => !/^\[/.test(x));
  return { subject: '', object: poss[0] || '' };
}

// Subject person / number / gender from a past or imperative verb's suffix gloss.
function subjectFromGloss(subject = '', sufCat = '', sufBare = '') {
  const s = String(subject || '').toLowerCase();
  if (!s) return null;
  if (/^i$/.test(s)) return { person: 1, number: 'sg', gender: null };
  if (/^we$/.test(s)) return { person: 1, number: 'pl', gender: null };
  if (/^you\b/.test(s)) {
    if (/du\.|both/.test(s)) return { person: 2, number: 'dual', gender: null };
    if (/fem\.pl/.test(s)) return { person: 2, number: 'pl', gender: 'f' };
    if (/masc\.pl/.test(s)) return { person: 2, number: 'pl', gender: 'm' };
    if (/fem\.sg/.test(s)) return { person: 2, number: 'sg', gender: 'f' };
    if (/masc\.sg/.test(s)) return { person: 2, number: 'sg', gender: 'm' };
    return null;
  }
  if (/they\s*\(both\)/.test(s)) return { person: 3, number: 'dual', gender: /PVSuff-at/i.test(sufCat) || sufBare.startsWith('ت') ? 'f' : 'm' };
  if (/fem\.pl|\(women\)/.test(s)) return { person: 3, number: 'pl', gender: 'f' };
  if (/^they\b/.test(s)) return { person: 3, number: 'pl', gender: 'm' };
  if (/she|\[fem\.sg\.\]/.test(s)) return { person: 3, number: 'sg', gender: 'f' };
  if (/^he\/it|\[masc\.sg\.\]/.test(s)) return { person: 3, number: 'sg', gender: 'm' };
  return null;
}

const PRON_SUFFIXES = ['هما', 'هم', 'هن', 'كما', 'كم', 'كن', 'ها', 'نا', 'ني', 'ه', 'ك', 'ي'];
function attachedPronounFrom(sufAr = '', object = '') {
  if (!object) return null;
  const s = stripDiac(sufAr);
  for (const p of PRON_SUFFIXES) if (s.endsWith(p)) return p;
  return null;
}

/**
 * Extracts normalized morphological features from a Buckwalter `rawParse` + optional Gemma `analysis`.
 * The parse must be the reading actually in the sentence (learn.js picks it by matching Gemma's vocalization);
 * anything neither source states is left null, and incomplete features are never drilled.
 */
export function featuresFor(rawParse, analysis = null, word = '') {
  const pre = rawParse?.pre || ['', '', ''];
  const stem = rawParse?.stem || ['', '', ''];
  const suf = rawParse?.suf || ['', '', ''];

  const stemCat = String(stem[1] || '');
  const preCat = String(pre[1] || '');
  const sufCat = String(suf[1] || '');
  const sufBare = stripDiac(suf[0] || '');
  const { subject, object } = splitSuffixGloss(sufCat, suf[2], stemCat);

  const feats = {
    tense: 'other',
    voice: null,
    person: null,
    number: null,
    gender: null,
    mood: null,
    form: null,
    proclitics: parseProclitics(pre[0], preCat),
    attachedPronoun: attachedPronounFrom(suf[0], object),
  };

  // 1. Buckwalter reading
  if (stemCat.startsWith('PV')) feats.tense = 'past';
  else if (stemCat.startsWith('IV')) feats.tense = 'present';
  else if (stemCat.startsWith('CV')) feats.tense = 'imperative';
  else if (/^(?:N|Adj|Prop)/i.test(stemCat)) feats.tense = 'noun';

  if (/_Pass/i.test(stemCat)) feats.voice = 'passive';
  else if (feats.tense !== 'noun' && feats.tense !== 'other') feats.voice = 'active';

  if (feats.tense === 'present' && /IVPref-/i.test(preCat)) {
    if (/-hw-/.test(preCat)) Object.assign(feats, { person: 3, number: 'sg', gender: 'm' });
    else if (/-hy-/.test(preCat)) Object.assign(feats, { person: 3, number: 'sg', gender: 'f' });
    else if (/-hmA-/.test(preCat)) Object.assign(feats, { person: 3, number: 'dual', gender: /ت$/.test(stripDiac(pre[0])) ? 'f' : 'm' });
    else if (/-hm-/.test(preCat)) Object.assign(feats, { person: 3, number: 'pl', gender: 'm' });
    else if (/-hn-/.test(preCat)) Object.assign(feats, { person: 3, number: 'pl', gender: 'f' });
    else if (/-Anti-/.test(preCat)) Object.assign(feats, { person: 2, number: 'sg', gender: 'f' });
    else if (/-AntmA-/.test(preCat)) Object.assign(feats, { person: 2, number: 'dual' });
    else if (/-Antm-/.test(preCat)) Object.assign(feats, { person: 2, number: 'pl', gender: 'm' });
    else if (/-Antn-/.test(preCat)) Object.assign(feats, { person: 2, number: 'pl', gender: 'f' });
    else if (/-Anta?-/.test(preCat)) Object.assign(feats, { person: 2, number: 'sg', gender: 'm' });
    else if (/-AnA-/.test(preCat)) Object.assign(feats, { person: 1, number: 'sg' });
    else if (/-nHn-/.test(preCat)) Object.assign(feats, { person: 1, number: 'pl' });
    // 3rd dual: ـانِ with a تَ prefix is feminine (تَكْتُبَانِ "they both f."), but the same form is 2nd dual too.
  } else if (feats.tense === 'past') {
    const sj = subjectFromGloss(subject, sufCat, sufBare);
    if (sj) Object.assign(feats, sj);
  } else if (feats.tense === 'imperative') {
    feats.person = 2;
    const sj = subjectFromGloss(subject, sufCat, sufBare);
    if (sj && sj.person === 2) Object.assign(feats, sj);
    else if (!sufBare) Object.assign(feats, { number: 'sg', gender: 'm' });   // اُكْتُبْ
  }

  if (feats.tense !== 'noun' && feats.tense !== 'other') {
    feats.form = formFromLemma(stem[4] || (stemCat.startsWith('PV') ? stem[0] : ''), rawParse?.root || '');
  }

  // 2. Gemma's contextual analysis (anchored to a Buckwalter candidate by the Mac app)
  if (analysis && typeof analysis === 'object' && !analysis.error && !analysis.partial) {
    const posEnRaw = String(analysis.partOfSpeech || '');
    const posEn = posEnRaw.toLowerCase();
    const posAr = String(analysis.arabicTag || '');
    const roleAr = String(analysis.syntaxRole || '');
    const mods = (analysis.actingOnIt || []).map(m => `${m.particle || ''} ${m.role || ''} ${m.effect || ''}`).join(' ');
    const voc = String(analysis.vocalized || word || '');

    const isProper = /proper/.test(posEn) || /اسم\s*علم|عَلَم/.test(posAr);
    const isVerbLabel = !isProper && ((/\bverb\b/.test(posEn) && !/verbal noun/.test(posEn))
      || (/فعل/.test(posAr) && !/مصدر|اسم/.test(posAr)));
    const isNounLabel = isProper || /\bnoun\b|participle|adjective|maṣdar|masdar/.test(posEn) || /اسم|مصدر|صفة/.test(posAr);

    if (isVerbLabel) {
      const tenseBefore = feats.tense;
      if (/imperative/.test(posEn) || /فعل\s+أمر/.test(posAr)) feats.tense = 'imperative';
      else if (/\bpast\b|\bperfect\b/.test(posEn) && !/imperfect/.test(posEn) || /ماض/.test(posAr)) feats.tense = 'past';
      else if (/present|imperfect/.test(posEn) || /مضارع/.test(posAr)) feats.tense = 'present';

      if (/passive/.test(posEn) || /مبني للمجهول/.test(posAr)) feats.voice = 'passive';
      else if (/active/.test(posEn) || /مبني للمعلوم/.test(posAr)) feats.voice = 'active';
      // A different tense than the parse means the parse isn't this reading: drop what came from it.
      if (tenseBefore !== feats.tense) {
        Object.assign(feats, { person: null, number: null, gender: null, attachedPronoun: null, proclitics: [] });
      }
    } else if (isNounLabel) {
      if (feats.tense !== 'noun') Object.assign(feats, { proclitics: [], attachedPronoun: null });
      Object.assign(feats, { tense: 'noun', voice: null, person: null, mood: null, form: null });
      if (isProper) feats.proper = true;
    } else if (posEn || posAr) {
      // Adverb, particle, ẓarf…: no tense, person or voice to drill.
      Object.assign(feats, { tense: 'other', voice: null, person: null, number: null, gender: null, mood: null, form: null, attachedPronoun: null, proclitics: [] });
    }

    if (feats.tense === 'past' || feats.tense === 'present' || feats.tense === 'imperative') {
      feats.form = formFromLabel(`${posEnRaw} ${posAr}`) || formFromArabicTag(posAr) || feats.form;

      // Person / number / gender only from an explicit label (e.g. "Present Active (3rd m. sg.)").
      const tag = (posEn.match(/\(([^)]*(?:1st|2nd|3rd)[^)]*)\)/) || [])[1] || '';
      if (tag) {
        feats.person = /1st/.test(tag) ? 1 : /2nd/.test(tag) ? 2 : 3;
        feats.number = /dual/.test(tag) ? 'dual' : /\bpl/.test(tag) ? 'pl' : /\bsg/.test(tag) ? 'sg' : feats.number;
        feats.gender = /\bf\.|fem/.test(tag) ? 'f' : /\bm\.|masc/.test(tag) ? 'm' : feats.gender;
      }
    } else {
      feats.form = null;
    }

    // Mood: only for the imperfect, only from the verb's own tag, and only when the vowels don't contradict it.
    feats.mood = null;
    if (feats.tense === 'present') {
      const head = (roleAr.split(/[،,؛;]|\sو(?=\S)/)[0] || '');
      const m = posAr.match(/مرفوع|منصوب|مجزوم/) || head.match(/فعل\s+مضارع\s+(?:[^\s،,]+\s+)?(مرفوع|منصوب|مجزوم)/)
        || posEn.match(/\b(indicative|subjunctive|jussive)\b/);
      const cue = m ? (m[1] || m[0]) : '';
      let mood = /مجزوم|jussive/.test(cue) ? 'jussive' : /منصوب|subjunctive/.test(cue) ? 'subjunctive' : /مرفوع|indicative/.test(cue) ? 'indicative' : null;
      if (/لام\s*الأمر/.test(posAr + ' ' + roleAr + ' ' + mods) || /^[وف]?َ?لْ[يتنأ]/.test(voc)) mood = 'jussive';
      if (/ن[َّ]{2}$/.test(voc)) mood = null;       // لَيَقُولُنَّ: energetic nūn, mabnī, so no mood
      if (mood && !moodFitsVowels(mood, voc, feats)) mood = null;
      feats.mood = mood;
    }

    // لِ before an imperfect is lām al-amr when sukūn-ed (فَلْيَكْتُبْ), lām al-qasam before an energetic verb.
    if (feats.tense === 'present' && feats.proclitics.includes('لِ')) {
      if (/^[وف]?َ?لْ/.test(voc) || feats.mood === 'jussive') feats.proclitics = feats.proclitics.map(x => (x === 'لِ' ? 'لْ' : x));
      else if (/^[وف]?َ?لَ/.test(voc)) feats.proclitics = feats.proclitics.map(x => (x === 'لِ' ? 'لَ' : x));
    }
  } else if (feats.tense === 'present' && feats.proclitics.includes('لِ')) {
    // Without context the لِ could be "so that" (subjunctive), the command lām (jussive) or the oath lām.
    feats.mood = null;
  }

  // Energetic verbs show the subject in the vowel before نَّ: ـُنَّ masc. pl., ـِنَّ fem. sg., ـَنَّ the rest.
  if (feats.tense === 'present' || feats.tense === 'imperative') {
    const v = String(analysis?.vocalized || word || '');
    const m = v.match(/([\u064E\u064F\u0650])ن(?:\u0651\u064E|\u064E\u0651)$/);
    if (m && feats.number) {
      const mark = m[1];
      const ok = mark === '\u064F' ? (feats.number === 'pl' && feats.gender !== 'f')
        : mark === '\u0650' ? (feats.number === 'sg' && feats.gender === 'f' && feats.person === 2)
          : !(feats.number === 'pl' && feats.gender !== 'f') && !(feats.person === 2 && feats.gender === 'f' && feats.number === 'sg');
      if (!ok) Object.assign(feats, { person: null, number: null, gender: null });
    }
  }

  // 1st person and the 2nd dual have one form for both genders.
  if (feats.person === 1 || (feats.person === 2 && feats.number === 'dual')) feats.gender = null;
  return feats;
}

// Does the printed ending agree with the mood? (يَقُولُ is not subjunctive; يَكْتُبُونَ is not jussive.)
function moodFitsVowels(mood, voc, feats) {
  const v = String(voc || '').replace(/[ـ]/g, '');
  if (!/[ً-ْ]/.test(v)) return true;
  const bare = stripDiac(v);
  const last = v.slice(-1);
  const finalVowel = /[َُِْ]/.test(last) ? last : '';
  const fiveVerbs = /(?:ون|ين|ان)$/.test(bare) && !(feats.gender === 'f' && feats.number === 'pl');
  const fiveVerbsCut = /(?:وا|ي|ا)$/.test(bare) && (feats.number === 'pl' || feats.number === 'dual' || (feats.person === 2 && feats.gender === 'f'));
  if (mood === 'indicative') {
    if (fiveVerbsCut && !fiveVerbs) return false;
    return !finalVowel || finalVowel === 'ُ' || fiveVerbs || feats.attachedPronoun;
  }
  if (fiveVerbs) return false;                     // subjunctive / jussive drop the ن
  if (feats.attachedPronoun) return true;
  if (mood === 'subjunctive') return !finalVowel || finalVowel === 'َ' || fiveVerbsCut;
  // Jussive shortens a weak final (لَمْ يَدْعُ، لَمْ يَرْمِ، لَمْ يَخْشَ): a singular still ending in و/ي/ى isn't jussive.
  if (mood === 'jussive') return !(feats.number === 'sg' && !(feats.person === 2 && feats.gender === 'f') && /[ويى]$/.test(bare));
  return true;
}

const FINITE = new Set(['past', 'present', 'imperative']);
const isFinite = f => FINITE.has(f?.tense);

export const BUCKETS = [
  {
    id: 'fem-dual',
    title: 'Feminine & dual endings',
    arTitle: 'التَّأْنِيثُ وَالْمُثَنَّى',
    explanation: 'Dual -ā / -tā (كَتَبَا / كَتَبَتَا) and feminine plural -na (يَكْتُبْنَ / كَتَبْنَ) put the subject\'s number and gender on the end of the verb. The fem. pl. -na never drops; the dual -āni drops its ن after لَنْ / لَمْ (لَنْ يَكْتُبَا).',
    paradigm: [
      { ar: 'كَتَبَتْ', en: 'she wrote (3f.sg.)' },
      { ar: 'كَتَبَتَا', en: 'they both (f.) wrote (3f.dual)' },
      { ar: 'يَكْتُبَانِ', en: 'they both (m.) write (3m.dual)' },
      { ar: 'يَكْتُبْنَ', en: 'they (f.pl.) write (3f.pl.)' },
    ],
    match: f => isFinite(f) && (f.number === 'dual' || (f.gender === 'f' && f.number === 'pl')),
  },
  {
    id: 'fem-2sg',
    title: 'Addressing a woman',
    arTitle: 'يَاءُ الْمُخَاطَبَةِ',
    explanation: 'Speaking to one woman: past -ti (كَتَبْتِ), present -īna (تَكْتُبِينَ), imperative -ī (اُكْتُبِي). The ي is the subject, not an object pronoun. The ن of -īna drops after لَنْ / لَمْ (لَمْ تَكْتُبِي).',
    paradigm: [
      { ar: 'كَتَبْتِ', en: 'you (f.sg.) wrote' },
      { ar: 'تَكْتُبِينَ', en: 'you (f.sg.) write' },
      { ar: 'لَمْ تَكْتُبِي', en: 'you (f.sg.) did not write' },
      { ar: 'اُكْتُبِي', en: 'write! (f.sg.)' },
    ],
    match: f => isFinite(f) && f.person === 2 && f.gender === 'f' && f.number === 'sg',
  },
  {
    id: 'passive',
    title: 'Passive voice',
    arTitle: 'الْمَبْنِيُّ لِلْمَجْهُولِ',
    explanation: 'Past passive has u–i (فُعِلَ), present passive u–a (يُفْعَلُ). The doer is dropped and the object becomes the subject (نائب الفاعل).',
    paradigm: [
      { ar: 'كُتِبَ', en: 'it was written (past passive)' },
      { ar: 'يُكْتَبُ', en: 'it is written (pres. passive)' },
      { ar: 'قِيلَ', en: 'it was said (hollow passive)' },
      { ar: 'ابْتُلِيَ', en: 'he was tested (Form VIII passive)' },
    ],
    match: f => isFinite(f) && f.voice === 'passive',
  },
  {
    id: 'hollow',
    title: 'Hollow verbs',
    arTitle: 'الْأَجْوَفُ',
    explanation: 'In Form I (and IV, VII, VIII, X) a middle و or ي becomes a long vowel (قَالَ، يَقُولُ), shortens when the next letter has sukūn (قُلْتُ، لَمْ يَقُلْ), and becomes ī in the past passive (قِيلَ). In Forms II, III, V and VI it stays a normal consonant (قَوَّمَ).',
    paradigm: [
      { ar: 'قَالَ / قُلْتُ', en: 'he said / I said' },
      { ar: 'يَقُولُ / لَمْ يَقُلْ', en: 'he says / he did not say' },
      { ar: 'بَاعَ / يَبِيعُ', en: 'he sold / he sells' },
      { ar: 'قِيلَ / يُقَالُ', en: 'it was said / it is said' },
    ],
    match: (f, rt) => rt === 'hollow' && isFinite(f) && ['I', 'IV', 'VII', 'VIII', 'X'].includes(f.form),
  },
  {
    id: 'defective',
    title: 'Defective verbs',
    arTitle: 'النَّاقِصُ',
    explanation: 'A final و or ي shows up before vowels, is cut short in the jussive and imperative (ادْعُ، لَمْ يَدْعُ), and merges with the plural ending (يَدْعُونَ).',
    paradigm: [
      { ar: 'دَعَا / يَدْعُو', en: 'he called / calls' },
      { ar: 'لَمْ يَدْعُ', en: 'jussive drops final و' },
      { ar: 'رَمَى / يَرْمِي', en: 'he threw / throws' },
      { ar: 'دُعِيَ', en: 'he was called (passive)' },
    ],
    match: (f, rt) => (rt === 'defective' || rt === 'doubly-weak') && isFinite(f) && !!f.form,
  },
  {
    id: 'assimilated',
    title: 'Assimilated verbs',
    arTitle: 'الْمِثَالُ',
    explanation: 'In Form I, an initial و usually drops in the active present of the يَفْعِلُ type (وَجَدَ → يَجِدُ، وَعَدَ → يَعِدُ) but stays in verbs like وَجِلَ → يَوْجَلُ and in the passive (يُوجَدُ). Initial ي stays (يَسَرَ → يَيْسِرُ).',
    paradigm: [
      { ar: 'وَجَدَ / يَجِدُ', en: 'he found / finds' },
      { ar: 'وَصَلَ / يَصِلُ', en: 'he arrived / arrives' },
      { ar: 'يُوجَدُ', en: 'it is found (passive keeps و)' },
    ],
    match: (f, rt) => rt === 'assimilated' && isFinite(f) && f.form === 'I',
  },
  {
    id: 'doubled',
    title: 'Doubled (geminate) verbs',
    arTitle: 'الْمُضَاعَفُ',
    explanation: 'When the 2nd and 3rd radicals are the same, they merge with a shadda (مَرَّ) and come apart before a consonant suffix (مَرَرْتُ).',
    paradigm: [
      { ar: 'مَرَّ / مَرَرْتُ', en: 'he passed / I passed' },
      { ar: 'يَمُرُّ / لَمْ يَمُرَّ', en: 'he passes / jussive' },
      { ar: 'اسْتَمَرَّ', en: 'it persisted (Form X)' },
    ],
    match: (f, rt) => rt === 'doubled' && isFinite(f) && !!f.form && !['II', 'V'].includes(f.form),
  },
  {
    id: 'form-ii-iv',
    title: 'Forms II, III & IV',
    arTitle: 'فَعَّلَ · فَاعَلَ · أَفْعَلَ',
    explanation: 'All three take ḍamma on the present prefix (يُـ): Form II doubles the middle radical (يُسَلِّمُ), Form III lengthens after the first (يُقَاتِلُ), and Form IV drops its أَ in the present (أَكْرَمَ → يُكْرِمُ).',
    paradigm: [
      { ar: 'سَلَّمَ / يُسَلِّمُ', en: 'Form II (causative/intensive)' },
      { ar: 'قَاتَلَ / يُقَاتِلُ', en: 'Form III (doing it with/against someone)' },
      { ar: 'أَكْرَمَ / يُكْرِمُ', en: 'Form IV (causative)' },
    ],
    match: f => isFinite(f) && ['II', 'III', 'IV'].includes(f.form),
  },
  {
    id: 'form-v-x',
    title: 'Derived Forms V–X',
    arTitle: 'تَفَعَّلَ إِلَى اسْتَفْعَلَ',
    explanation: 'Reflexive, reciprocal and "seeking" patterns built with تَـ، انْـ، ـتَـ، اسْتَـ. In Form VIII the infixed ت assimilates after some letters (اتَّخَذَ، اصْطَبَرَ، ازْدَادَ، ادَّعَى).',
    paradigm: [
      { ar: 'تَقَدَّمَ', en: 'Form V (came forward)' },
      { ar: 'اجْتَهَدَ', en: 'Form VIII (strove hard)' },
      { ar: 'اسْتَمَرَّ', en: 'Form X (persisted)' },
    ],
    match: f => isFinite(f) && ['V', 'VI', 'VII', 'VIII', 'IX', 'X'].includes(f.form),
  },
  {
    id: 'imperative',
    title: 'Imperative commands',
    arTitle: 'فِعْلُ الْأَمْرِ',
    explanation: 'Take the jussive and drop the prefix. If what remains starts with sukūn, add a connecting hamza (همزة الوصل) with ḍamma or kasra: اُكْتُبْ، اِجْلِسْ، اِسْتَغْفِرْ. Form IV brings back its own أَ (أَكْرِمْ، أَفْتُونَا), and hollow verbs need no hamza (قُلْ).',
    paradigm: [
      { ar: 'اُكْتُبْ / اُكْتُبُوا', en: 'write! (m.sg. / m.pl.)' },
      { ar: 'قُلْ / قُولُوا', en: 'say! (m.sg. / m.pl.)' },
      { ar: 'أَفْتِنَا / أَفْتُونَا', en: 'give us a ruling! (Form IV: أَ is part of the verb)' },
    ],
    match: f => f.tense === 'imperative',
  },
  {
    id: 'jussive-subj',
    title: 'Jussive & subjunctive endings',
    arTitle: 'الْمَجْزُومُ وَالْمَنْصُوبُ',
    explanation: 'Jussive (after لَمْ، لَمَّا، the command لْـ، prohibitive لَا، conditional إِنْ): final ـُ becomes sukūn, the ن of ـونَ/ـانِ/ـينَ drops, and weak stems shorten (لَمْ يَقُلْ، لَمْ يَدْعُ). Subjunctive (after أَنْ، لَنْ، كَيْ، لِـ "so that"، حَتَّى): final ـُ becomes fatḥa and the ن drops, but weak stems stay long (لَنْ يَقُولَ، أَنْ يَدْعُوَ).',
    paradigm: [
      { ar: 'لِيَقْرَأَ', en: 'so that he reads (subjunctive)' },
      { ar: 'لَنْ يَقُولَ / لَمْ يَقُلْ', en: 'subjunctive keeps the long vowel; jussive shortens it' },
      { ar: 'فَلْيَكْتُبْ', en: 'so let him write (command lām + jussive)' },
      { ar: 'لَمْ يَدْعُوا', en: 'they did not call (dropped ن)' },
    ],
    match: f => f.tense === 'present' && (f.mood === 'jussive' || f.mood === 'subjunctive'),
  },
  {
    id: 'attached-pron',
    title: 'Attached pronouns',
    arTitle: 'الضَّمَائِرُ الْمُتَّصِلَةُ',
    explanation: 'Object pronouns on verbs (رَحِمَكُمْ "had mercy on you") and possessive pronouns on nouns (دَفْعِهَا "repelling it") hang off the end of a familiar stem. Subject endings like ـتُ، ـنَا "we", ـوا and the ي of تَكْتُبِينَ are not attached object pronouns.',
    paradigm: [
      { ar: 'دَفْعِهَا', en: 'repelling it/her (ـهَا)' },
      { ar: 'رَحِمَكُمْ', en: 'He had mercy on you (ـكُمْ)' },
      { ar: 'كَتَبْنَاهُ', en: 'we wrote it (ـنَا subject + ـهُ object)' },
    ],
    match: f => !!f.attachedPronoun && (isFinite(f) || f.tense === 'noun'),
  },
  {
    id: 'proclitics',
    title: 'Prefixed particles (لِ / بِ / كَ / فَ)',
    arTitle: 'السَّوَابِقُ',
    explanation: 'One-letter particles join the next word: بِـ by/with, كَـ like, سَـ will, فَـ / وَ so/and, لِـ for/belonging to (on nouns) or so that (before a subjunctive verb). After فَ / وَ a sukūn-ed لْـ is the command lām: "let him…" + jussive (فَلْيَكْتُبْ). لَـ with fatḥa is emphatic (لَقَدْ، لَيَقُولُنَّ).',
    paradigm: [
      { ar: 'لِيَقْرَأَ', en: 'لِ + يَقْرَأَ (so that he reads)' },
      { ar: 'فَلْيَكْتُبْ', en: 'فَ + لْ + يَكْتُبْ (so let him write)' },
      { ar: 'بِالْقِرَاءَةِ', en: 'بِ + الْقِرَاءَةِ (with recitation)' },
    ],
    match: f => (isFinite(f) || f.tense === 'noun') && (f.proclitics || []).some(p => ['لِ', 'لْ', 'لَ', 'بِ', 'كَ', 'سَ', 'ف'].includes(p)),
  },
];

export function bucketsFor(feats, rType = 'sound') {
  if (!feats || feats.proper) return [];
  return BUCKETS.filter(b => b.match(feats, rType)).map(b => b.id);
}

// How much a word actually exercises a bucket's rule, from 0 (the plainest form, e.g. قَالَ for "hollow") to 1.
// A click on a 0 form is never evidence of a ṣarf weakness: if it tripped you, it was the word, not the form.
const is3msg = f => f.person === 3 && f.gender === 'm' && f.number === 'sg';
const isPlainBase = f => f.voice !== 'passive' && is3msg(f) && (f.tense === 'past' || (f.tense === 'present' && (!f.mood || f.mood === 'indicative')));
const consonantSuffixPast = f => f.tense === 'past' && (f.person === 1 || f.person === 2 || (f.gender === 'f' && f.number === 'pl'));

export function bucketMarkedness(bucketId, f, rt = 'sound') {
  if (!f || f.proper) return 0;
  switch (bucketId) {
    case 'fem-dual':
    case 'fem-2sg':
    case 'passive':
      return 1;
    case 'hollow':
    case 'defective':
    case 'doubled':
      if (f.voice === 'passive' || f.mood === 'jussive' || f.tense === 'imperative' || consonantSuffixPast(f)) return 1;
      if (isPlainBase(f) && !f.attachedPronoun) return 0;
      return 0.5;
    case 'assimilated':
      // وَجَدَ is as plain as كَتَبَ; the dropped و of يَجِدُ is the rule.
      return f.tense === 'past' && !f.attachedPronoun ? 0 : 0.7;
    case 'form-ii-iv':
      if (f.form === 'IV' && f.tense !== 'past') return 0.8;
      return isPlainBase(f) && f.tense === 'past' ? 0.25 : 0.6;
    case 'form-v-x':
      return isPlainBase(f) && f.tense === 'past' ? 0.4 : 0.7;
    case 'imperative':
      return 0.7;
    case 'jussive-subj':
      return 0.8;
    case 'attached-pron': {
      const p = String(f.attachedPronoun || '');
      if (!p) return 0;
      // ـه / ـها on a noun is read at a glance; plural and dual objects on verbs are where readers slip.
      if (f.tense === 'noun' && /^(?:ه|ها|ي)$/.test(p)) return 0.25;
      return /^(?:هما|هم|هن|كما|كم|كن|نا)$/.test(p) ? 0.8 : 0.5;
    }
    case 'proclitics': {
      const pro = f.proclitics || [];
      if (pro.some(x => ['لِ', 'لْ', 'لَ', 'سَ', 'كَ'].includes(x))) return 0.6;
      return 0.2;
    }
    default:
      return 0.5;
  }
}

// 1st person (أنا / نحن) and the 2nd dual (أنتما) have one form for both genders.
const commonGender = f => f.person === 1 || (f.person === 2 && f.number === 'dual');

export function describeFeatures(feats) {
  if (!feats) return 'Word form';
  if (feats.proper) return 'Proper noun';
  if (feats.tense === 'noun') {
    const bits = ['Noun'];
    if (feats.proclitics?.length) bits.push(`with ${feats.proclitics.join('+')}`);
    if (feats.attachedPronoun) bits.push(`+ ـ${feats.attachedPronoun}`);
    return bits.join(' · ');
  }
  if (feats.tense === 'other') return '';
  const personLbl = feats.person === 1 ? '1st' : feats.person === 2 ? '2nd' : feats.person === 3 ? '3rd' : '';
  const genderLbl = commonGender(feats) ? '' : feats.gender === 'f' ? 'fem.' : feats.gender === 'm' ? 'masc.' : '';
  const numLbl = feats.number === 'dual' ? 'dual' : feats.number === 'pl' ? 'pl.' : feats.number === 'sg' ? 'sg.' : '';
  const subject = [personLbl, genderLbl, numLbl].filter(Boolean).join(' ');
  const tenseLbl = feats.tense === 'past' ? 'Past' : feats.tense === 'present' ? 'Present' : feats.tense === 'imperative' ? 'Imperative' : '';
  const voiceLbl = feats.tense === 'imperative' ? '' : feats.voice === 'passive' ? 'Passive' : feats.voice === 'active' ? 'Active' : '';
  const formLbl = feats.form ? `Form ${feats.form}` : '';
  const parts = [subject, formLbl, [tenseLbl, voiceLbl].filter(Boolean).join(' ')].filter(Boolean);
  if (feats.tense === 'present' && feats.mood === 'jussive') parts.push('Jussive');
  else if (feats.tense === 'present' && feats.mood === 'subjunctive') parts.push('Subjunctive');
  return parts.join(' · ') || 'Verb';
}

/** A verb's features are complete enough to quiz on: nothing in the answer is a guess or left blank. */
export function featuresComplete(f) {
  if (!f || f.proper) return false;
  if (f.tense === 'noun') return !!(f.attachedPronoun || f.proclitics?.length);
  if (!isFinite(f)) return false;
  if (!f.form || !f.person || !f.number) return false;
  if (f.tense !== 'imperative' && !f.voice) return false;
  if (!commonGender(f) && !f.gender) return false;
  return true;
}

/**
 * 3 wrong feature descriptions, each changing one thing the learner can see in the vowels or letters.
 * Never fills in a field the correct answer leaves blank, never flips gender where Arabic doesn't mark it, and
 * skips readings the same vocalized form also has (تَكْتُبُ is both "she writes" and "you (m.) write").
 */
export function makeSarfDistractors(feats, { homographs = [] } = {}) {
  if (!feats) return [];
  const correct = describeFeatures(feats);
  const banned = new Set([correct, ...homographs.map(h => describeFeatures({ ...feats, ...h }))]);
  const out = new Set();
  const tryAdd = patch => {
    const next = { ...feats, ...patch };
    if (next.person === 1 || (next.person === 2 && next.number === 'dual')) next.gender = null;
    else if (patch.person || patch.number) next.gender = next.gender || feats.gender || 'm';
    const lbl = describeFeatures(next);
    if (lbl && !banned.has(lbl)) out.add(lbl);
  };

  if (feats.tense === 'noun') {
    if (feats.attachedPronoun) {
      const swap = { ه: 'ها', ها: 'هم', هم: 'ه', ك: 'كم', كم: 'ك', ي: 'نا', نا: 'ي', هما: 'هم', هن: 'هم', كما: 'كم', كن: 'كم', ني: 'نا' };
      tryAdd({ attachedPronoun: swap[feats.attachedPronoun] || 'ه' });
      tryAdd({ attachedPronoun: null });
    }
    if (feats.proclitics?.length) {
      tryAdd({ proclitics: [] });
      const p0 = feats.proclitics[0];
      tryAdd({ proclitics: [p0 === 'بِ' ? 'كَ' : 'بِ', ...feats.proclitics.slice(1)] });
      tryAdd({ proclitics: [p0 === 'لِ' ? 'بِ' : 'لِ', ...feats.proclitics.slice(1)] });
    }
    return [...out].slice(0, 3);
  }

  if (feats.gender && !commonGender(feats)) tryAdd({ gender: feats.gender === 'f' ? 'm' : 'f' });
  if (feats.number) {
    for (const n of ['sg', 'dual', 'pl']) if (n !== feats.number) tryAdd({ number: n });
  }
  if (feats.person && feats.tense !== 'imperative') {
    for (const p of [3, 2, 1]) if (p !== feats.person) tryAdd({ person: p });
  }
  if (feats.tense === 'past' || feats.tense === 'present') {
    tryAdd({ tense: feats.tense === 'past' ? 'present' : 'past', mood: null });
    if (feats.voice) tryAdd({ voice: feats.voice === 'passive' ? 'active' : 'passive' });
  }
  if (feats.tense === 'present' && feats.mood) tryAdd({ mood: feats.mood === 'jussive' ? 'subjunctive' : 'jussive' });

  // Prefer a spread: one gender/number, one person, one tense/voice change.
  const all = [...out];
  const pick = [];
  const by = re => all.find(l => re(l) && !pick.includes(l));
  for (const l of [all[0], by(l => !l.startsWith(correct.split(' · ')[0])), by(l => /Past|Present|Passive|Active/.test(l) && l.split(' · ')[0] === correct.split(' · ')[0])]) {
    if (l && !pick.includes(l)) pick.push(l);
  }
  for (const l of all) { if (pick.length >= 3) break; if (!pick.includes(l)) pick.push(l); }
  return pick.slice(0, 3);
}

// Letters split into [base, marks] clusters; marks normalised so shadda comes first.
function clusters(s) {
  const out = [];
  for (const ch of String(s || '')) {
    if (/[ً-ْٰ]/.test(ch)) { if (out.length) out[out.length - 1][1] += ch; }
    else if (ch !== 'ـ') out.push([ch, '']);
  }
  return out.map(([b, m]) => [b, (m.includes('ّ') ? 'ّ' : '') + m.replace(/ّ/g, '')]);
}
const joinClusters = cs => cs.map(([b, m]) => b + m).join('');
const LONG_OR_SEAT = /[اىآ]/;

/** Generates up to 3 vocalized distractors for a Tashkīl-in-context quiz: each is real Arabic spelling with one change. */
export function makeTashkilDistractors(vocalized, altVocalized = [], feats = null) {
  const clean = String(vocalized || '').trim();
  if (!clean) return [];
  const out = new Set();
  const push = s => {
    const t = String(s || '').trim();
    // Same letters, allowing only the alif of ـًا to come or go.
    const sk = x => norm(x).replace(/ا$/, '');
    if (t && t !== clean && sk(t) === sk(clean)) out.add(t);
  };
  for (const alt of altVocalized || []) push(alt);

  const cs = clusters(clean);
  const isVerb = isFinite(feats);
  const setVowel = (i, v) => {
    const copy = cs.map(c => [...c]);
    copy[i][1] = (copy[i][1].includes('ّ') ? 'ّ' : '') + v;
    return joinClusters(copy);
  };

  // 1. Verbs: the prefix / first-radical vowel decides active vs passive and Form I vs II/IV (يَكْتُبُ / يُكْتَبُ).
  if (isVerb) {
    if (/^[يتأن]ُ/.test(clean)) push(clean.replace(/^([يتأن])ُ/, '$1َ'));
    else if (/^[يتأن]َ/.test(clean)) push(clean.replace(/^([يتأن])َ/, '$1ُ'));
    const fi = cs.findIndex(([b, m]) => !LONG_OR_SEAT.test(b) && /[َُِ]/.test(m));
    if (fi >= 0 && feats.tense === 'past' && !LONG_OR_SEAT.test(cs[fi + 1]?.[0] || '')) {
      const cur = cs[fi][1].replace('ّ', '');
      push(setVowel(fi, cur === 'ُ' ? 'َ' : 'ُ'));
    }
  }

  // 2. The iʿrāb vowel: on the last letter of the word, or the letter before an attached pronoun (يَرْزُقُكُمْ →
  // the ق). Only where an ending vowel carries the case/mood: singular imperfects and nouns not ending in ون/ين/ان,
  // never the energetic نَّ, never on ا / ى, never sukūn on a doubled letter, never two vowels on one letter.
  const bareW = stripDiac(clean);
  const pronLen = feats?.attachedPronoun ? [...feats.attachedPronoun].length : 0;
  const li = cs.length - 1 - pronLen;
  const moodEnding = feats?.tense === 'present' && feats.number === 'sg' && !(feats.person === 2 && feats.gender === 'f');
  const caseEnding = feats?.tense === 'noun' && !/(?:ون|ين|ان)$/.test(bareW.slice(0, bareW.length - pronLen));
  const energetic = /ن[\u064E\u0651]{2}$/.test(clean) || /ن\u0651[\u064E]?$/.test(clean);
  if (caseEnding && li >= 1) {
    // Indefinite accusative is written ـًا (alif after the tanwīn) except after ة / ء: rebuild the whole ending.
    const alifTanwin = cs[li][0] === 'ا' && /\u064B/.test(cs[li - 1]?.[1] || '') && !pronLen;
    const ci = alifTanwin ? li - 1 : li;
    const cur = cs[ci][1].replace('\u0651', '');
    const sh = cs[ci][1].includes('\u0651') ? '\u0651' : '';
    const head = joinClusters(cs.slice(0, ci)) + cs[ci][0] + sh;
    const tail = joinClusters(cs.slice(ci + 1 + (alifTanwin ? 1 : 0)));
    const takesAlif = !/[ةءى]/.test(cs[ci][0]);
    if (/[\u064B-\u064D]/.test(cur) && !pronLen) {
      for (const v of ['\u064B', '\u064C', '\u064D']) {
        if (v === cur) continue;
        push(head + v + (v === '\u064B' && takesAlif ? 'ا' : '') + tail);
      }
    } else if (cur && !LONG_OR_SEAT.test(cs[ci][0])) {
      for (const v of ['\u064E', '\u064F', '\u0650']) if (v !== cur) push(head + v + tail);
    }
  } else if (moodEnding && !energetic && li >= 1 && !LONG_OR_SEAT.test(cs[li][0])) {
    const cur = cs[li][1].replace('\u0651', '');
    const doubled = cs[li][1].includes('\u0651');
    const options = ['\u064E', '\u064F', ...(doubled ? [] : ['\u0652'])];
    if (cur) for (const v of options) if (v !== cur) push(setVowel(li, v));
  }

  return [...out].slice(0, 3);
}

/**
 * Buckwalter / Hans Wehr list geminate and some weak-final roots under two letters (دع, بن). Read the third
 * radical off the lemma: a shadda after the 2nd radical means doubled (دَعَّ → د ع ع), a following ي/ى/و/ا a
 * weak final (دَعَا → د ع و, بَنَى → ب ن ي).
 */
export function resolveRootLetters(letters, lemma = '') {
  const parts = normalizeRootLetters(letters).split(' ').filter(Boolean);
  if (parts.length !== 2) return parts.join(' ');
  const [a, b] = parts;
  const chars = [...String(lemma || '').replace(/ٱ/g, 'ا')];
  let i = chars.findIndex(c => c === a || norm(c) === norm(a));
  if (i < 0) return parts.join(' ');
  i = chars.findIndex((c, k) => k > i && (c === b || norm(c) === norm(b)));
  if (i < 0) return parts.join(' ');
  let j = i + 1;
  let shadda = false;
  while (j < chars.length && MARK_RE.test(chars[j])) { if (chars[j] === 'ّ') shadda = true; j++; }
  if (shadda || j >= chars.length) return `${a} ${b} ${b}`;
  const next = chars[j];
  if (next === 'ي' || next === 'ى') return `${a} ${b} ي`;
  if (next === 'و' || next === 'ا') return `${a} ${b} و`;
  return `${a} ${b} ${b}`;
}

/**
 * Root letters for a clicked word. The parse root writes hamza as ا and weak radicals as و/ي (ق و ل, س ا ل);
 * Gemma may write the hamza seat (س أ ل) or slip into ا for a hollow middle (ق ا ل). Agreeing letters keep the
 * clearer spelling; a hollow و/ي from the parse beats an ا from Gemma; a genuinely different root is Gemma's call.
 */
export function chooseRootLetters(parseRoot = '', gemmaRoot = '') {
  const P = normalizeRootLetters(parseRoot).split(' ').filter(Boolean);
  const G = normalizeRootLetters(gemmaRoot).split(' ').filter(Boolean);
  if (!P.length) return G.join(' ');
  if (!G.length) return P.join(' ');
  const fold = c => c.replace(/[أإآءؤئ]/g, 'ا').replace(/ى/g, 'ي');
  if (P.length === G.length) {
    let same = true;
    let hollowFix = false;
    for (let i = 0; i < P.length; i++) {
      const p = fold(P[i]);
      const g = fold(G[i]);
      if (p === g) continue;
      if (g === 'ا' && (p === 'و' || p === 'ي')) { hollowFix = true; continue; }
      same = false;
      break;
    }
    if (same) return hollowFix ? P.join(' ') : (HAMZATED_RE.test(G.join('')) ? G : P).join(' ');
  }
  return G.join(' ');
}
