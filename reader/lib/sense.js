// Choosing the meaning of a word in its sentence, without AI.
//
// Hans Wehr lists the senses of each entry in order of importance and marks, for verbs, what each
// sense governs: "(الى to)", "(هـ s.th.)", "with ب: to carry s.th. off". Once the parser knows which
// prepositions and objects hang on a verb, most verb senses can be picked from those marks alone.
// Nouns are harder: there the choice leans on Hans Wehr's set phrases (after "│"), a small table of
// context words, and the order of the senses. Every choice comes with the reason it was made.

import { state, norm, loadHw } from '../../engine.js';
import { stripMarks, stemFit } from './arabic.js';

const PREPS = ['الى', 'على', 'عن', 'في', 'من', 'ب', 'ل', 'ك', 'بين', 'مع', 'عند', 'حتى', 'نحو', 'بان', 'ان'];
const PREP_NORM = new Map(PREPS.map(p => [norm(p), p]));

export const cleanEntry = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Splits at a separator that is not inside parentheses. */
function splitTop(s, sep) {
  const out = [];
  let depth = 0, cur = '';
  for (const c of s) {
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    if (c === sep && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
}

const AR_WORD = /[ء-يٱ]+/g;
const REGIONAL = /\((?:[^)]*\b(?:Eg|Syr|Ir|Leb|Saudi Ar|Yemen|Tun|Alg|Mor|Magr|Sudan|Pal|Jord|Kuw|Bahr|Qatar|Oman|Libya|Hij|Nejd|dial)\.?[^)]*)\)/;
const TECH = /\((?:math|phys|chem|med|anat|bot|zool|el|radio|mil|tech|com|fin|jur|gram|boxing|sports?|naut|aeron|geol|astron|mus|typ|phot|film|rail|auto|pol|econ|philos|psych|biol)\.?\)/i;

/** One Hans Wehr entry (or Form) → its senses and set phrases. */
export function parseEntry(text, { headword = '' } = {}) {
  let t = cleanEntry(text);
  // Drop the header: Arabic headword(s) each followed by a transliteration, the imperfect vowel,
  // gender/plural labels, and a leading (verbal noun) note. Keep the plural for display.
  let plural = '', afterAr = false;
  for (let guard = 0; guard < 14; guard++) {
    const before = t;
    let m;
    if (afterAr) {
      afterAr = false;
      const tr0 = t.match(/^([^\s\u0621-\u064A(]+)\s+/);
      if (tr0 && /[^\x00-\x7F]/.test(tr0[1])) { t = t.slice(tr0[0].length); continue; }
    }
    if ((m = t.match(/^\(([^)]*)\)\s*/)) && /[\u0621-\u064A]/.test(m[1]) && !/[a-z]{3,}/.test(m[1].replace(/[^\x00-\x7F]+/g, ' ').replace(/\b[a-z]{1,2}\b/g, '')) && !/[\u0621-\u064A]\s+[a-zāīūḍṭẓṣḥ’‘]/.test(m[1])) { t = t.slice(m[0].length); afterAr = true; continue; }
    if ((m = t.match(/^[\u0621-\u064A\u0671\u064B-\u0652]+[,،]?\s+/))) {
      t = t.slice(m[0].length);
      const tr = t.match(/^([^\s\u0621-\u064A(]+)\s+/);
      if (tr && (/[^\x00-\x7F]/.test(tr[1]) || /^[a-z]+\d*[,;]?$/.test(tr[1])) && !/^(to|a|an|the|of|in|on|with|and|or|be|pl\.|f\.|m\.)$/i.test(tr[1].replace(/[,;]$/, ''))) t = t.slice(tr[0].length);
      continue;
    }
    if ((m = t.match(/^(?:[aiu](?:\/[aiu])?|f\.|m\.|coll\.|n\. un\.|pl\.|du\.|and|or|,|also|-[^\s,;]+)[,;]?\s+/))) {
      if (/^pl\./.test(m[0])) { const pm = t.slice(m[0].length).match(/^[\u0621-\u064A\u064B-\u0652]+/); if (pm && !plural) plural = pm[0]; }
      t = t.slice(m[0].length); continue;
    }
    if ((m = t.match(/^\(([^)]*)\)\s*/)) && /[\u0621-\u064A]/.test(m[1]) && !/\b(to|from|on|s\.th|s\.o)\b/.test(m[1])) { t = t.slice(m[0].length); continue; }
    if (t === before) break;
  }
  const [main, ...rest] = t.split('│');
  const idiomText = rest.join(' ; ');
  const senses = [];
  for (const block of main.split(/\s--\s|--/)) {
    for (const raw of splitTop(block, ';')) {
      let en = raw.replace(/^pl\.\s+[^a-z(]+/, '').replace(/^\((?:pl|f|m|coll)\.[^)]*\)\s*/, '').trim();
      if (!en) continue;
      const m = en.match(/^with\s+([ء-ي]+)\s*:\s*/);
      const withPrep = m ? (PREP_NORM.get(norm(m[1])) || m[1]) : null;
      if (m) en = en.slice(m[0].length);
      const preps = new Set();
      for (const par of en.match(/\([^)]*\)/g) || []) {
        for (const w of par.match(AR_WORD) || []) { const p = PREP_NORM.get(norm(w)); if (p) preps.add(p); }
      }
      const obj = /\((?:[^)]*\s)?(?:هـ|ه)(?:\s|[,)])/.test(en);
      senses.push({ en, withPrep, preps, obj, regional: REGIONAL.test(en), tech: TECH.test(en) });
    }
  }
  const idioms = [];
  for (const raw of splitTop(idiomText, ';')) {
    const ar = (raw.match(/^[ء-يٱ\s]+/) || [''])[0].trim();
    if (!ar) continue;
    const en = raw.slice(raw.indexOf(ar) + ar.length).replace(/^\([^)]*\)\s*/, '').trim();
    if (en) idioms.push({ ar, words: ar.split(/\s+/).map(norm), en });
  }
  return { senses, idioms, plural };
}

// Vowel skeletons, to tell apart entries spelled alike (رَجُل / رِجْل): from the vocalized lemma and
// from Hans Wehr's transliteration.
function vowelPattern(voc) {
  let out = '';
  const L = [...String(voc || '')];
  for (let k = 0; k < L.length; k++) {
    const c = L[k], nx = L[k + 1];
    if (c === '\u064E') out += nx === 'ا' || nx === 'ى' ? 'A' : 'a';
    else if (c === '\u0650') out += nx === 'ي' ? 'I' : 'i';
    else if (c === '\u064F') out += nx === 'و' ? 'U' : 'u';
  }
  return out;
}
const translitVowels = t => String(t).toLowerCase().replace(/[^aiuāīūeo]/g, '').replace(/ā/g, 'A').replace(/ī/g, 'I').replace(/ū/g, 'U').replace(/[eo]/g, '');
function patternMatch(a, b) {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let k = 0; k < n; k++) s += a[k] === b[k] ? 1 : a[k].toLowerCase() === b[k].toLowerCase() ? 0.5 : -1;
  return s - 0.5 * Math.abs(a.length - b.length);
}

/** The Hans Wehr entry (root Form I, a derived Form, or a derived noun) for one reading. */
export function entryFor(r) {
  let ids = r.hw || [];
  if (!state.byId || !state.hwNorm) return null;
  if (!ids.length && r.root) {
    // no dictionary link from Buckwalter: find the root entry by its letters
    const rk = norm(String(r.root).replace(/\s+/g, ''));
    const hit = (state.hwNorm.get(rk) || []).find(e => e[3]);
    if (hit) ids = [hit[0]];
  }
  if (!ids.length) return null;
  const root = state.byId.get(ids[0]);
  if (!root) return null;
  const rootId = root[4];
  const lemma = r.lemma || r.voc || '';
  const lemN = norm(stripMarks(lemma));
  if (r.pos === 'verb') {
    const cands = [{ form: 'I', voc: state.byId.get(rootId)?.[1] || '', text: state.byId.get(rootId)?.[2], head: state.byId.get(rootId)?.[1] }];
    for (const f of state.formsBy.get(rootId) || []) cands.push({ form: f[1], voc: f[2] || '', text: f[3], head: '' });
    let best = null;
    for (const c of cands) {
      if (!c.text || norm(stripMarks(c.voc)) !== lemN) continue;
      const s = stemFit(lemma, c.voc) + (c.form === 'I' ? 0.2 : 0);
      if (!best || s > best.s) best = { ...c, s };
    }
    if (!best) {
      const c = cands[0];
      if (!c.text) return null;
      best = c;
    }
    // Buckwalter sometimes links a verb to a noun entry spelled alike (شاء "to want" → شاء "sheep"):
    // an entry with no "to …" sense is not this verb's
    if (best.text && !/\bto\s/.test(cleanEntry(best.text).slice(0, 400))) return null;
    return { id: rootId, form: best.form, word: best.form === 'I' ? best.head : best.voc, text: best.text, head: best.head };
  }
  // nouns: the derived entry under the root whose headword matches the lemma
  const kids = [state.byId.get(rootId), ...(state.kids.get(rootId) || [])].filter(Boolean);
  const bare = lemN.replace(/^ال/, '');
  const alts = new Set([bare, bare.replace(/ه$/, ''), bare.replace(/[يى]$/, '')]);
  const vp = vowelPattern(lemma);
  let best = null;
  for (const k of kids) {
    const kn = norm(k[1]);
    let s = kn === bare ? 3 : alts.has(kn) || alts.has(kn.replace(/ه$/, '')) ? 2 : -1;
    if (s < 0) continue;
    if (k[0] === rootId && r.pos !== 'verb') s -= 0.5; // the root line is the verb
    if (vp && k[6]) s += 0.4 * patternMatch(vp, translitVowels(k[6])); // رَجُل rajul, not رِجْل rijl
    if (!best || s > best.s) best = { k, s };
  }
  if (!best) {
    // Buckwalter's root link can miss; look the headword up across the whole dictionary
    for (const k of state.hwNorm.get(bare) || state.hwNorm.get(bare.replace(/ه$/, 'ه')) || []) {
      const s = 1 + (vp && k[6] ? 0.4 * patternMatch(vp, translitVowels(k[6])) : 0);
      if (!best || s > best.s) best = { k, s };
    }
  }
  const k = best ? best.k : null;
  if (!k || k[2] == null) return k ? { id: k[0], root: k[4], word: k[1], text: null, head: k[1] } : null;
  return { id: k[0], form: null, word: k[1], text: k[2], head: k[1] };
}

// Context words → English words that a fitting sense would contain. Kept short and general.
const CUES = [
  [['الله', 'رب', 'اله', 'دين', 'صلاه', 'مسجد', 'ايمان', 'قدر', 'حكم'], /\b(God|divine|relig|decree|fate|destin|faith|pray)/i],
  [['علم', 'كتاب', 'درس', 'مدرسه', 'معلم', 'طالب', 'تعلم', 'حفظ', 'قرأ'], /\b(knowledge|learn|scien|study|school|book|teach|memor)/i],
  [['مال', 'دين', 'ثمن', 'دينار', 'درهم', 'دفع', 'سوق', 'بيع', 'شراء'], /\b(money|pay|debt|price|sale|sell|buy|financ|wealth)/i],
  [['محكمه', 'قاض', 'قاضي', 'قانون', 'شرع', 'حق'], /\b(court|judic|legal|law|judg|right)/i],
  [['ليل', 'يوم', 'زمن', 'زمان', 'ايام', 'دهر', 'ساعه', 'عام', 'وقت', 'ليالي'], /\b(time|day|night|period|age|fate)/i],
  [['حرب', 'عدو', 'جيش', 'قتال', 'سيف'], /\b(war|enemy|army|battle|fight|sword|mil)/i],
  [['نفس', 'قلب', 'روح', 'حزن', 'فرح', 'جزع', 'صبر'], /\b(soul|heart|spirit|sorrow|grief|joy|patien|mind)/i],
];
const CUE_INDEX = new Map();
CUES.forEach(([ws, re], k) => ws.forEach(w => CUE_INDEX.set(norm(w), k)));

const wordsOf = s => (s.toLowerCase().match(/[a-z]+/g) || []).filter(w => w.length > 2 && !/^(the|and|for|with|s\.th|from|into|one|his|her|its|that|this|who|which|have|has|was|were|be|been|o\.s)$/.test(w));
const lemmaKey = w => norm(stripMarks(w.reading?.lemma || w.reading?.voc || w.surface || '')).replace(/^(وال|فال|بال|لل|ال|و|ف)/, '');

/** What around word j bears on its meaning: prepositions and an object hanging on a verb, nearby words. */
export function contextOf(words, j) {
  const w = words[j], r = w.reading;
  const ctx = { preps: new Set(), prepWords: [], obj: false, passive: r?.voice === 'pass', near: [], gov: null, dep: null };
  if (r?.pos === 'verb') {
    if (r.pron) ctx.obj = true;
    for (let k = j + 1; k < words.length && k <= j + 7; k++) {
      const x = words[k];
      if (x.role === 'verb' && k > j + 1) break;
      if ((x.role === 'maful' || x.role === 'maful2') && x.gov === j) ctx.obj = true;
      const pk = x.role === 'particle' && x.part === 'prep' ? norm(stripMarks(x.reading?.lex?.key || x.surface)) : x.reading?.prep ? norm(x.reading.prep) : null;
      if (pk) {
        const p = PREP_NORM.get(pk) || PREP_NORM.get(pk.replace(/^ال/, ''));
        if (p && !ctx.preps.has(p)) { ctx.preps.add(p); ctx.prepWords.push(x.surface); }
      }
    }
  }
  for (let k = Math.max(0, j - 4); k < Math.min(words.length, j + 5); k++) if (k !== j && words[k].reading) ctx.near.push(lemmaKey(words[k]));
  if (w.gov != null && words[w.gov]) ctx.gov = lemmaKey(words[w.gov]);
  return ctx;
}

const ADJ_ROLES = new Set(['naat', 'hal', 'khabar', 'khabarKana', 'khabarInna', 'maful2']);
const NOUN_ROLES = new Set(['fail', 'naib', 'maful', 'mubtada', 'mubtadaM', 'majrur', 'mudafIlayh', 'ismInna', 'ismKana']);
const ADJ_RE = /^(?:[a-z-]+(?:ous|ful|ive|ical|able|ible|less|ish)|staunch|steadfast|strong|sturdy|firm|good|bad|big|small|great|new|old|long|short|high|low|full|free|true|right|wrong|sweet|bitter|patient|hard|soft|weak|rich|poor|pure|near|far|wide|narrow|clear|dark|bright|alive|dead|whole|safe|tough|hardy|brave|bold|kind|wise|noble)\b/i;
const looksAdjective = en => { const first = String(en).replace(/\([^)]*\)/g, '').trim().split(/[,;]/)[0].trim(); return !/^(a|an|the|to)\s/i.test(first) && ADJ_RE.test(first); };
const KANA_EN = { 'كان': 'to be', 'ليس': 'is not', 'اصبح': 'to become (in the morning)', 'امسي': 'to become (in the evening)', 'اضحي': 'to become', 'صار': 'to become', 'ظل': 'to remain, keep on', 'بات': 'to spend the night, come to be', 'زال': '(not) cease: still is', 'برح': '(not) cease: still is', 'فتئ': '(not) cease: still is', 'انفك': '(not) cease: still is', 'دام': 'as long as … is' };
const PREP_EN = { 'الى': 'إلى', 'على': 'على', 'عن': 'عن', 'في': 'في', 'من': 'من', 'ب': 'بـ', 'ل': 'لـ', 'ك': 'كـ', 'بين': 'بين', 'مع': 'مع' };

/**
 * Picks the sense of word j. Returns { entry, sense, why, others, idiom } or null when Hans Wehr
 * has nothing for the word (then the Buckwalter gloss stands).
 */
export function chooseSense(words, j) {
  const w = words[j], r = w.reading;
  if (!r || r.src === 'lex' || r.pos === 'part' || r.pos === 'pron' || r.pos === 'dem' || r.pos === 'rel') return null;
  const ent = entryFor(r);
  if (r.kana || r.laysa) return { entry: null, sense: { en: KANA_EN[norm(stripMarks(r.lemma || '')).replace(/^[وف]/, '')] || 'to be' }, why: 'a verb of being (كان and its sisters): it links its subject to its predicate', others: [] };
  if (!ent || !ent.text) return ent ? { entry: ent, sense: null, needs: ent.root ?? ent.id, why: 'Hans Wehr entry not loaded yet', others: [] } : null;
  const parsed = parseEntry(ent.text, { headword: ent.head || '' });
  const ctx = contextOf(words, j);
  // a set phrase wins outright when each of its words is a different word of the sentence, next to this one
  const keys = words.map(lemmaKey), surf = words.map(x => norm(stripMarks(x.surface || '')));
  for (const id of parsed.idioms) {
    const content = id.words.filter(x => x.length > 1 && !PREP_NORM.has(x));
    if (content.length < 2) continue;
    const used = new Set();
    const ok = content.every(x => {
      const xs = [x, x.replace(/^(ال|و|ب|ل)/, '')];
      for (let k = Math.max(0, j - 3); k <= Math.min(words.length - 1, j + 3); k++) {
        if (used.has(k)) continue;
        if (xs.includes(keys[k]) || xs.includes(surf[k])) { used.add(k); return true; }
      }
      return false;
    });
    if (ok && used.has(j)) {
      return { entry: ent, sense: { en: id.en }, idiom: id, why: `set phrase «${id.ar}» in Hans Wehr`, others: parsed.senses.slice(0, 3) };
    }
  }
  const cueRes = new Set(ctx.near.map(x => CUE_INDEX.get(x)).filter(x => x != null));
  const bwWords = new Set(wordsOf(r.gloss || ''));
  const n = parsed.senses.length;
  const scored = parsed.senses.map((s, k) => {
    let sc = 1.2 * (n - k) / n; // Hans Wehr's order
    const why = [];
    if (r.pos === 'verb') {
      if (s.withPrep) {
        if (ctx.preps.has(s.withPrep)) { sc += 4; why.push(`followed by ${PREP_EN[s.withPrep] || s.withPrep}`); } else sc -= 3;
      }
      for (const p of s.preps) if (ctx.preps.has(p)) { sc += 2.5; why.push(`takes ${PREP_EN[p] || p}`); }
      if (s.preps.size && ![...s.preps].some(p => ctx.preps.has(p)) && !s.obj) sc -= 0.6;
      if (s.obj && ctx.obj) { sc += 1.2; why.push('has a direct object'); }
      if (s.obj && !ctx.obj && !ctx.passive) sc -= 0.8;
      if (!s.obj && !s.preps.size && !ctx.obj && !ctx.preps.size) sc += 0.5;
    }
    let overlap = 0;
    for (const x of new Set(wordsOf(s.en.replace(/\([^)]*\)/g, '')))) if (bwWords.has(x)) overlap++;
    if (overlap) { sc += Math.min(overlap, 3) * 1.0; why.push('matches the dictionary gloss'); }
    for (const c of cueRes) if (CUES[c][1].test(s.en)) { sc += 2; why.push('fits nearby words'); break; }
    // "(usually only in imperf. and imp.) to let, leave": a sense tied to the tense in use
    if (r.pos === 'verb' && /\((?:usually )?only in (?:the )?imperf/.test(s.en)) { if (r.aspect !== 'perf') { sc += 2; why.push('the sense used in this tense'); } else sc -= 2; }
    if (/^[\u0621-\u064A]/.test(s.en)) sc -= 1.2; // a phrase with its own headword (سماحته His Eminence), not a plain sense
    if (ADJ_ROLES.has(w.role)) { if (looksAdjective(s.en)) { sc += 1.5; why.push('an adjective here'); } }
    else if (NOUN_ROLES.has(w.role) && looksAdjective(s.en) && !/\b(one|person|man|thing)\b/.test(s.en)) sc -= 0.4;
    if (s.regional) sc -= 1.5;
    if (s.tech) sc -= 0.8;
    return { s, sc, why };
  }).sort((a, b) => b.sc - a.sc);
  const top = scored[0];
  if (!top) return { entry: ent, sense: null, why: 'no senses found', others: [] };
  return {
    entry: ent,
    sense: top.s,
    why: top.why.length ? [...new Set(top.why)].join(', ') : 'first sense in Hans Wehr',
    others: scored.slice(1, 5).map(x => x.s),
    form: ent.form,
  };
}

/** chooseSense, loading the Hans Wehr chunks it needs first. */
export async function senseFor(words, j) {
  const r = words[j]?.reading;
  if (!r) return null;
  // entry texts arrive per chunk, so load the root's chunk before choosing an entry
  const first = (r.hw || []).map(id => state.byId?.get(id)?.[4] ?? id);
  if (first.length) await loadHw(first.slice(0, 2)).catch(() => {});
  const e0 = entryFor(r);
  if (e0) await loadHw([e0.root ?? state.byId.get(e0.id)?.[4] ?? e0.id]).catch(() => {});
  let c = chooseSense(words, j);
  if (c?.needs != null) { await loadHw([c.needs]).catch(() => {}); c = chooseSense(words, j); }
  return c;
}

/** A short English gloss from a sense: its first one or two phrases, notes in brackets removed. */
export function shortGloss(en, max = 2) {
  const plain = String(en || '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  return plain.split(/,\s*/).map(x => x.trim()).filter(Boolean).slice(0, max).join(', ').replace(/\s+([,.;])/g, '$1');
}

const PREP_GLOSS = { 'ب': 'with/by', 'ل': 'for/to', 'ك': 'like', 'بِ': 'with/by', 'لِ': 'for/to', 'كَ': 'like' };
const PGN_EN = (p, g, n) => p === 1 ? (n === 's' ? 'I' : 'we') : p === 2 ? (n === 's' ? 'you' : 'you all') : n === 's' ? (g === 'f' ? 'she' : 'he') : n === 'd' ? 'they two' : 'they';
const TENSE = { perf: 'past', impf: 'present', impv: 'command' };

/**
 * A word-for-word English gloss for the interlinear line: "go (he, past)", "the knowledge", "with the money".
 * It is a crib, not a translation: word order and idiom stay Arabic.
 */
export function wordGloss(w, c, words = []) {
  const r = w.reading || {};
  if (r.src === 'lex' || r.pos === 'part' || r.pos === 'pron' || r.pos === 'dem' || r.pos === 'rel') {
    const base = (r.lex?.en || r.gloss || '').split(/[;,]/)[0].trim();
    const pre = r.conj ? (r.conj === 'ف' ? 'so ' : 'and ') : '';
    const pron = r.pron && !r.pron.rel ? ' ' + (r.pron.obj || '').split(',')[0] : r.pron?.rel ? (r.pron.key === 'ما' ? ' what' : ' whom') : '';
    return pre + base + pron;
  }
  let base = c?.sense?.en ? shortGloss(c.sense.en, 1) : String(r.gloss || '').split(/[;/]/)[0].trim();
  const pre = r.conj ? (r.conj === 'ف' ? 'so ' : 'and ') : '';
  if (r.pos === 'verb') {
    base = base.replace(/^to\s+/, '').replace(/^be\s+or\s+become\s+/, 'become ');
    const govPart = w.gov != null ? words[w.gov]?.part : null;
    const mood = r.aspect === 'impf' && w.mood === 'jazm' ? (govPart === 'nahiya' ? 'prohibition' : govPart === 'jazm' ? 'past, negated' : 'jussive')
      : r.aspect === 'impf' && w.mood === 'nasb' ? (govPart === 'nasb' && /^لن$/.test(stripMarks(words[w.gov]?.surface || '')) ? 'future, negated' : 'subjunctive') : TENSE[r.aspect] || '';
    const who = r.aspect === 'impv' ? (r.nu === 's' ? (r.g === 'f' ? 'you (f.)' : 'you') : 'you all') : PGN_EN(r.p, r.g, r.nu);
    const obj = r.pron ? ', ' + (r.pron.obj || '').split(',')[0] : '';
    return `${pre}${base}${r.aspect === 'impv' ? '!' : ''} (${who}${mood && r.aspect !== 'impv' ? ', ' + (r.voice === 'pass' ? 'passive ' : '') + mood : ''}${obj})`;
  }
  // the dictionary gives the singular; for a plural, Buckwalter's own gloss is usually the plural
  if ((r.nu === 'p' || r.nu === 'd') && /s$/.test(String(r.gloss || '').split(/[;/]/)[0]) && (!c || /first sense|gloss/.test(c.why || ''))) base = String(r.gloss).split(/[;/]/)[0].trim();
  let g = base.replace(/^(a|an|the)\s+/i, '');
  if (r.art) g = 'the ' + g;
  if (r.pron && !r.pron.rel) g = `${g} (${(r.pron.poss || '').split(',')[0]})`;
  if (r.prep) g = `${PREP_GLOSS[r.prep] || r.prep} ${g}`;
  return pre + g;
}
