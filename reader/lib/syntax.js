// Rule-based iʿrāb: chooses one reading per word and gives each word its grammatical role, its governor,
// and the case or mood that role requires. A beam search walks the sentence left to right; each step
// tries every reading of the next word against the clause built so far, and keeps the best few partial
// parses. Scores come from grammar rules (what a governor needs, what a clause still lacks, agreement),
// from Buckwalter's ranking, and from any vowels the writer put on the words.

import { arabicTashkeelScore, norm } from '../../engine.js';
import { writtenVowel } from './endings.js';
import { stripMarks, stemFit } from './arabic.js';

export const ROLES = {
  fail: ['فاعل', 'subject (fāʿil)', 'raf'],
  naib: ['نائب فاعل', 'subject of a passive verb (nāʾib fāʿil)', 'raf'],
  maful: ['مفعول به', 'direct object (mafʿūl bihi)', 'nasb'],
  maful2: ['مفعول به ثانٍ', 'second object', 'nasb'],
  mutlaq: ['مفعول مطلق', 'cognate accusative (mafʿūl muṭlaq)', 'nasb'],
  hal: ['حال', 'circumstantial (ḥāl)', 'nasb'],
  tamyiz: ['تمييز', 'specification (tamyīz)', 'nasb'],
  zarf: ['ظرف (مفعول فيه)', 'adverb of time or place (ẓarf)', 'nasb'],
  mubtada: ['مبتدأ', 'subject of a nominal sentence (mubtadaʾ)', 'raf'],
  khabar: ['خبر', 'predicate (khabar)', 'raf'],
  mubtadaM: ['مبتدأ مؤخر', 'delayed subject (mubtadaʾ muʾakhkhar)', 'raf'],
  ismInna: ['اسم إنّ', 'subject of inna (ism inna)', 'nasb'],
  khabarInna: ['خبر إنّ', 'predicate of inna (khabar inna)', 'raf'],
  ismKana: ['اسم كان', 'subject of kāna (ism kāna)', 'raf'],
  khabarKana: ['خبر كان', 'predicate of kāna (khabar kāna)', 'nasb'],
  ismLa: ['اسم لا النافية للجنس', 'noun after the lā of absolute negation', 'nasb'],
  khabarLa: ['خبر لا النافية للجنس', 'predicate of absolute lā', 'raf'],
  majrur: ['اسم مجرور', 'object of a preposition (majrūr)', 'jarr'],
  mudafIlayh: ['مضاف إليه', 'second term of a construct (muḍāf ilayhi)', 'jarr'],
  naat: ['نعت', 'adjective (naʿt)', 'follow'],
  matuf: ['معطوف', 'joined by a conjunction (maʿṭūf)', 'follow'],
  badal: ['بدل', 'apposition (badal)', 'follow'],
  munada: ['منادى', 'addressee (munādā)', 'nasb'],
  mustathna: ['مستثنى', 'excepted noun (mustathnā)', 'nasb'],
  verb: ['فعل', 'verb', null],
  particle: ['حرف', 'particle', null],
  unknown: ['؟', 'role not found', null],
};

const PART_ROLE = {
  prep: ['حرف جر', 'preposition'], inna: ['حرف ناسخ (من أخوات إنّ)', 'inna-type particle'], kaffa: ['كافّة ومكفوفة', 'restrictive particle'],
  jazm: ['حرف جزم', 'particle that makes the verb jussive'], jazm2: ['اسم/حرف شرط جازم', 'conditional that makes two verbs jussive'],
  nasb: ['حرف نصب', 'particle that makes the verb subjunctive'], neg: ['حرف نفي', 'negation'], verbOnly: ['حرف (يختص بالفعل)', 'verbal particle'],
  cond: ['أداة شرط غير جازمة', 'conditional (no case effect)'], lawla: ['حرف امتناع لوجود', 'lawlā'], q: ['أداة استفهام', 'question word'],
  conj: ['حرف عطف', 'conjunction'], voc: ['حرف نداء', 'vocative particle'], vocAyy: ['منادى (أيّها)', 'vocative'], excep: ['أداة استثناء', 'exception particle'],
  answer: ['حرف جواب', 'answer particle'], amma: ['حرف شرط وتفصيل', 'as for'], zarfMabni: ['ظرف مبني', 'fixed adverb'], nahiya: ['لا الناهية (حرف جزم)', 'prohibitive lā (makes the verb jussive)'],
  nafiyaJins: ['لا النافية للجنس', 'lā of absolute negation'],
  qKhabar: ['اسم استفهام مبني في محل رفع خبر مقدم', 'question word as fronted predicate'],
};
export const partRole = t => PART_ROLE[t] || ['حرف', 'particle'];

const BEAM = 64;

const clone = st => ({
  ...st,
  nodes: st.nodes.slice(),
  f: { ...st.f, inna: st.f.inna && { ...st.f.inna }, kana: st.f.kana && { ...st.f.kana }, laJins: st.f.laJins && { ...st.f.laJins } },
  stack: st.stack.slice(),
  p: { ...st.p },
});

const newFrame = start => ({
  start, verb: null, failOpen: false, passive: false, objs: 0, maxObj: 0, inna: null, kana: null,
  mub: null, khabar: false, frontKhabar: false, laJins: null, neg: false, sila: false, cond: null, complete: false,
});

const isNominal = r => r.pos === 'noun' || r.pos === 'prop' || r.pos === 'pron' || r.pos === 'dem' || r.pos === 'rel' || (r.pos === 'part' && r.lex?.t === 'excepNoun');
const indefinite = r => !r.art && !r.pron && !r.def && r.pos !== 'pron' && r.pos !== 'dem' && r.pos !== 'rel' && r.pos !== 'prop';

function unary(r, opts) {
  let s = 0;
  if (r.src === 'bw') s -= 0.12 * Math.min(r.rank, 15) + 0.8 * (r.pen || 0);
  if (r.src === 'synth') s -= 1.0;
  if (r.pos === 'prop') s -= 1.8;
  if (r.pos === 'part' && r.fw) s -= 0.3;
  if (r.src === 'guess') s -= 1.0;
  if (r.src === 'lex' && /^(prep|inna|jazm|nasb|cond|neg|verbOnly|voc|excep|excepNoun)$/.test(r.lex?.t)) s += 0.8; // the common particle reading of a homograph (عَلى, not عَلِيّ)
  const ts = r.src === 'lex' ? arabicTashkeelScore(r.surface, lexVoc(r)).score : (r.src === 'synth' ? arabicTashkeelScore(r.surface, r.voc).score : (r.tScore || 0));
  s += 0.05 * ts * (opts.check ? 0.6 : 1);
  s += (opts.check ? 0.6 : 0.35) * stemFit(r.surface, r.src === 'lex' ? lexVoc(r) : r.voc);
  return s;
}

function lexVoc(r) {
  return r.voc || '';
}

/** Written-vowel agreement for a nominal given a case: + when it matches, − when it conflicts. */
function writtenFit(r, cas, opts, pausal) {
  if (!cas) return 0;
  const w = opts.check ? 0.35 : 2.2;
  if (r.lettersCase) {
    if (r.lettersCase === 'acc') return cas === 'nasb' ? 0.4 * w : -w;
    if (r.lettersCase === 'nom') return cas === 'raf' ? 0.3 * w : -w;
    if (r.lettersCase === 'accgen') return cas !== 'raf' ? 0.3 * w : -w;
  }
  const v = writtenVowel(r);
  if (!v) return 0;
  if (v === 'o') return pausal ? 0 : -0.3 * w;
  const lc = v.toLowerCase();
  const want = { raf: 'u', nasb: 'a', jarr: 'i', jazm: 'o' }[cas];
  if (lc === want) return 0.3 * w;
  if (cas === 'jarr' && lc === 'a' && (r.nclass === 'dip' || r.pos === 'prop') && !r.art && !r.pron) return 0.2 * w;
  if (cas === 'nasb' && lc === 'i' && r.nclass === 'sfp') return 0.2 * w;
  return -w;
}

function moodFit(r, mood, opts, pausal) {
  if (!mood || r.aspect !== 'impf') return 0;
  const w = opts.check ? 0.35 : 2.2;
  let s = 0;
  if (r.five) s += (r.five.startsWith('n') === (mood === 'raf')) ? 0.4 * w : -1.5 * w;
  if (r.vstem === 'C' || r.vstem === 'def-short') s += mood === 'jazm' ? 0.5 * w : -1.5 * w;
  if ((r.vstem === 'V' || r.vstem === 'def') && mood === 'jazm' && !r.five) s -= 1.5 * w;
  const v = writtenVowel(r);
  if (v && !r.five && !r.femPl && !r.energetic) {
    const want = { raf: 'u', nasb: 'a', jazm: 'o' }[mood];
    if (v === want) s += 0.3 * w;
    else if (v === 'o' && pausal) s += 0;
    else if (mood === 'jazm' && /ّ/.test(r.stemVoc || '') && (v === 'a' || v === 'i')) s += 0.1 * w;
    else s -= w;
  }
  return s;
}

function lastNominal(st, maxBack = 99) {
  for (let j = st.nodes.length - 1, k = 0; j >= 0 && k < maxBack; j--, k++) {
    const n = st.nodes[j];
    if (n.skip) continue;
    if (n.cas || n.mahall) return j;
    if (n.r.pos === 'verb' || n.r.pos === 'part') return -1;
  }
  return -1;
}

// The noun a following adjective or conjunct attaches to: the last nominal, its head when that is a muḍāf ilayhi of a kind that can't take the adjective, etc.
function caseOf(st, j) {
  const n = st.nodes[j];
  return n ? (n.cas || n.mahall || null) : null;
}

function defOf(st, j) {
  const n = st.nodes[j];
  if (!n) return false;
  if (!indefinite(n.r)) return true;
  // a muḍāf takes its definiteness from what follows
  const k = st.nodes.findIndex(x => x.role === 'mudafIlayh' && x.gov === j);
  return k >= 0 ? defOf(st, k) : false;
}

function agrees(a, b) {
  // adjective b with noun a
  if (!a || !b) return true;
  const ga = a.g || 'm', gb = b.g || 'm';
  const na = a.nu || 's', nb = b.nu || 's';
  // non-human broken plurals take feminine singular adjectives
  if (a.broken && gb === 'f' && nb === 's') return true;
  if (na === 'p' && a.broken && nb !== 'd') return true;
  if (na !== nb && !(b.broken && na === 'p')) return false;
  if (ga !== gb && na === 's') return false;
  return true;
}

// ---------- transitions ----------

function nominalOptions(st, i, r, opts) {
  const out = [];
  const f = st.f, p = st.p;
  const prev = st.nodes[i - 1];
  const mabni = r.pos === 'pron' || r.pos === 'dem' || r.pos === 'rel';
  const push = (role, cas, gov, delta, mut) => out.push({ role, cas, gov, delta, mut });

  // 1. governed by a preposition (attached or separate)
  if (r.prep) { push('majrur', 'jarr', i, 1, s => { if (r.pron) {} }); return out; }
  if (p.prep != null) { push('majrur', 'jarr', p.prep, 1.2, s => { s.p.prep = null; }); return out; }
  if (p.voc != null) {
    push('munada', 'nasb', p.voc, 1, s => { s.p.voc = null; });
    return out;
  }
  if (p.excep != null) {
    // complete clause → manṣūb; with a negated clause still missing a part → it fills that part (mufarragh)
    const missing = f.failOpen || (f.inna && !f.inna.khabar) || (f.mub != null && !f.khabar) || (f.kana && !f.kana.khabar);
    if (f.neg && missing) {
      const slot = slotOptions(st, i, r, opts);
      for (const o of slot) out.push({ ...o, delta: o.delta + 0.6, mut: s => { s.p.excep = null; o.mut?.(s); }, note: 'استثناء مفرّغ' });
    }
    push('mustathna', 'nasb', p.excep, f.neg ? 0.3 : 0.8, s => { s.p.excep = null; });
    if (f.neg && !missing) push('badal', 'follow', lastNominal(st), 0.4, s => { s.p.excep = null; });
    return out;
  }

  // غير / سوى: an adjective for the noun before (follows its case), or the excepted noun (manṣūb)
  if (r.lex?.t === 'excepNoun' || r.alwaysMudaf && /^(غير|سوي)$/.test(norm(r.lemma || ''))) {
    const tgt = lastNominal(st);
    if (tgt >= 0 && caseOf(st, tgt)) push('naat', 'follow', tgt, 1.0, null);
    if (f.complete) push('mustathna', 'nasb', null, f.neg ? 0.5 : 0.9, null);
  }

  // a demonstrative followed by a definite noun: the noun is its badal (هذا الكتابُ)
  if (prev && prev.r.pos === 'dem' && !prev.skip && (r.art || r.pos === 'prop') && !r.conj && p.conj == null) push('badal', 'follow', i - 1, 1.3, null);
  // a number from eleven up takes an indefinite accusative tamyīz (عشرون كتابًا)
  if (prev && isNumberWord(prev.r) && indefinite(r) && !r.conj) push('tamyiz', 'nasb', i - 1, 1.6, null);

  // 2. after the noun just before: construct, adjective, apposition
  if (prev && isNominal(prev.r) && !prev.skip && prev.r.pos !== 'pron' && prev.r.pos !== 'rel' && prev.r.pos !== 'dem' && !r.conj && p.conj == null) {
    const pr = prev.r;
    const canBeMudaf = !pr.art && !pr.pron && pr.pos !== 'prop' && pr.lettersCase !== 'acc' && !/^(smp|du)$/.test(pr.nclass) || pr.construct;
    const writtenTanween = /[UAI]/.test(writtenVowel(pr) || '');
    if (canBeMudaf && (!writtenTanween || opts.check) && r.pos !== 'pron') {
      let d = 0.6 - (writtenTanween ? 1.0 : 0);
      if (r.art || r.pos === 'prop' || r.pron || r.pos === 'dem') d += 1.0;
      if (pr.alwaysMudaf || pr.zarf) d += 1.2;
      if (r.adjLike && !r.art && indefinite(pr)) d -= 0.6;
      if (pr.construct) d += 1.5;
      if (mabni) d -= 0.2;
      push('mudafIlayh', 'jarr', i - 1, d, null);
    }
    if (r.adjLike || r.elative || mabni && r.pos === 'dem') {
      const tgt = i - 1;
      const dA = defOf(st, tgt), dB = !indefinite(r);
      if (dA === dB && r.pos !== 'dem') {
        let d = r.adjLike ? 1.1 : 0.3;
        if (!agrees(st.nodes[tgt].r, r)) d -= 1.5;
        const headOk = prev.role === 'mudafIlayh' && st.nodes[prev.gov] && agrees(st.nodes[prev.gov].r, r) && defOf(st, prev.gov) === dB;
        if (headOk) push('naat', 'follow', prev.gov, d - (agrees(pr, r) ? 0.15 : 0), null);
        if (!headOk || agrees(pr, r)) push('naat', 'follow', tgt, d, null);
      }
    }
    if (r.pos === 'dem' && !indefinite(pr)) push('badal', 'follow', i - 1, -0.3, null);
  }

  // 3. joined by a conjunction to an earlier noun, or a new sentence after the conjunction
  const conjIdx = r.conj ? i : p.conj;
  if (conjIdx != null) {
    const fresh = s => { s.stack = []; Object.assign(s.f, newFrame(i)); s.p.conj = null; };
    const tgt = lastNominal(st);
    if (tgt >= 0 && (caseOf(st, tgt))) {
      let d = 1.0;
      const tn = st.nodes[tgt];
      // a conjunct normally joins the head of a construct, not its second term, unless both are definite nouns
      if (st.lastBoundary != null && tgt < st.lastBoundary) d -= 0.8; // across a line or half-line break a wāw usually starts a new sentence
      if (r.pos === 'rel' && r.lex?.key === 'ما') d -= 0.8;
      push('matuf', 'follow', tgt, d, s => { s.p.conj = null; });
      if (tn.role === 'mudafIlayh' || tn.role === 'naat') {
        let h = tn.gov;
        while (h != null && st.nodes[h] && (st.nodes[h].role === 'mudafIlayh' || st.nodes[h].role === 'naat')) h = st.nodes[h].gov;
        if (h != null && h !== tgt && caseOf(st, h)) push('matuf', 'follow', h, 0.7, s => { s.p.conj = null; });
      }
    }
    // wāw al-istiʾnāf: a new nominal sentence (or a fronted ẓarf / khabar)
    const st2 = clone(st); fresh(st2);
    for (const o of slotOptions(st2, i, r, opts)) out.push({ ...o, delta: o.delta - (st.f.complete || i === st.f.start ? 0.2 : 1.0), mut: s => { fresh(s); o.mut?.(s); } });
    return out;
  }

  // 4. the slots of the current clause
  for (const o of slotOptions(st, i, r, opts)) out.push(o);
  return out;
}

function slotOptions(st, i, r, opts) {
  const out = [];
  const f = st.f;
  const push = (role, cas, gov, delta, mut) => out.push({ role, cas, gov, delta, mut });
  const clearConj = s => { s.p.conj = null; };
  if (f.laJins && !f.laJins.ism) {
    if (indefinite(r)) push('ismLa', 'nasb', f.laJins.idx, 1.2, s => { s.f.laJins.ism = true; clearConj(s); });
    else push('mubtada', 'raf', null, -0.5, s => { s.f.mub = i; s.f.laJins = null; clearConj(s); });
    return out;
  }
  if (f.laJins && f.laJins.ism && !f.laJins.khabar) {
    push('khabarLa', 'raf', f.laJins.idx, 0.8, s => { s.f.laJins.khabar = true; s.f.complete = true; clearConj(s); });
  }
  if (f.inna && !f.inna.ism) {
    push('ismInna', 'nasb', f.inna.idx, 1.2, s => { s.f.inna.ism = true; clearConj(s); if (s.f.inna.khabar) s.f.complete = true; });
    return out;
  }
  if (f.complete && f.verb == null) complementOptions(st, i, r, push, clearConj);
  if (f.inna && f.inna.ism && !f.inna.khabar) {
    push('khabarInna', 'raf', f.inna.idx, 1.0 + (indefinite(r) || r.adjLike ? 0.4 : 0), s => { s.f.inna.khabar = true; s.f.complete = true; clearConj(s); });
    return out;
  }
  if (f.kana && !f.kana.ism) {
    push('ismKana', 'raf', f.kana.idx, 1.2, s => { s.f.kana.ism = true; clearConj(s); });
    return out;
  }
  if (f.kana && f.kana.ism && !f.kana.khabar) {
    push('khabarKana', 'nasb', f.kana.idx, 1.0, s => { s.f.kana.khabar = true; s.f.complete = true; clearConj(s); });
    return out;
  }
  if (f.verb != null) {
    const v = st.nodes[f.verb].r;
    const across = st.lastBoundary != null && f.verb < st.lastBoundary ? -1.2 : 0;
    const zarfLike = (r.zarf && !r.art) || r.adverbial;
    const halLike = indefinite(r) && r.adjLike && st.nodes.some((n, k) => k > f.verb && (n.role === 'fail' || n.role === 'naib'));
    if (f.failOpen) {
      push(f.passive ? 'naib' : 'fail', 'raf', f.verb, 1.2 + across + (agreeVerbSubj(v, r) ? 0 : -1.2), s => { s.f.failOpen = false; s.f.complete = true; clearConj(s); });
      // the object may come before the subject (رأى زيدًا عمرٌو) only with clear vowels; small option
      if (f.objs < f.maxObj) push('maful', 'nasb', f.verb, -0.9, s => { s.f.objs++; clearConj(s); });
    } else if (f.objs < f.maxObj) {
      // an indefinite participle after a verb with its subject is more often a ḥāl (جاء زيدٌ ضاحكًا); a time/place word a ẓarf
      const objD = 0.9 + across - (zarfLike ? 0.5 : 0) - (halLike && f.objs === 0 && f.maxObj === 1 ? 0.7 : 0);
      push(f.objs === 1 && f.maxObj === 2 ? 'maful2' : 'maful', 'nasb', f.verb, objD, s => { s.f.objs++; s.f.complete = true; clearConj(s); });
    }
    if (!f.failOpen || true) {
      // accusative complements of a complete verbal clause
      const sameRoot = v.root && r.root && v.root === r.root && r.pos === 'noun';
      if (r.zarf || r.adverbial) push('zarf', 'nasb', f.verb, (r.zarf && !r.art) || r.adverbial ? 1.1 : 0.8, clearConj);
      if (sameRoot) push('mutlaq', 'nasb', f.verb, 1.0, clearConj);
      if (indefinite(r) && !f.failOpen) {
        push('tamyiz', 'nasb', f.verb, (v.intr || f.maxObj === 0 || f.objs >= f.maxObj) ? 0.2 + (TAMYIZ.has(norm(r.lemma || '')) ? 0.9 : 0) : -0.6, clearConj);
        push('hal', 'nasb', f.verb, r.adjLike ? (halLike ? 1.0 : 0.5) : -0.4, clearConj);
      }
      if (!f.failOpen && f.objs >= f.maxObj && f.maxObj > 0) push('maful', 'nasb', f.verb, -1.2, clearConj);
    }
    // a new nominal sentence starting after a complete verbal one (no conjunction): weak
    if (!f.failOpen) push('mubtada', 'raf', null, -1.8, s => { Object.assign(s.f, newFrame(i)); s.f.mub = i; clearConj(s); });
    return out;
  }
  if (f.mub == null) {
    if (f.frontKhabar) push('mubtadaM', 'raf', null, indefinite(r) ? 1.4 : 0.9, s => { s.f.mub = i; s.f.khabar = true; s.f.complete = true; clearConj(s); });
    // an indefinite noun rarely opens a nominal sentence (لا يُبتدأ بالنكرة) unless its khabar is fronted
    push('mubtada', 'raf', null, (f.frontKhabar ? -0.6 : 0.6) - (indefinite(r) && !r.pron ? 0.8 : 0), s => { s.f.mub = i; clearConj(s); });
    if (r.zarf || r.adverbial) push('zarf', 'nasb', null, r.zarf && !r.art && (r.pron || r.alwaysMudaf || r.construct) ? 1.0 : 0.2, s => { s.f.frontKhabar = true; clearConj(s); });
    return out;
  }
  if (!f.khabar) {
    const mubR = st.nodes[f.mub]?.r;
    let d = 0.9;
    if (indefinite(r) || r.adjLike) d += 0.5;
    if (mubR && !agrees(mubR, r) && r.adjLike) d -= 0.8;
    push('khabar', 'raf', f.mub, d, s => { s.f.khabar = true; s.f.complete = true; clearConj(s); });
    if (r.zarf) push('zarf', 'nasb', f.mub, 0.6, s => { s.f.khabar = true; s.f.complete = true; clearConj(s); });
    return out;
  }
  // nothing open: a ḥāl or a new sentence
  if (indefinite(r) && r.adjLike) push('hal', 'nasb', f.mub, -0.2, null);
  push('mubtada', 'raf', null, -1.0, s => { Object.assign(s.f, newFrame(i)); s.f.mub = i; clearConj(s); });
  return out;
}

// After a complete clause: a ḥāl, or an adjective for an earlier noun with a prepositional phrase in between.
function complementOptions(st, i, r, push, clearConj) {
  if (!indefinite(r)) return;
  push('hal', 'nasb', st.f.kana?.idx ?? st.f.mub ?? null, r.adjLike ? 0.6 : -0.3, clearConj);
  for (let j = i - 1, k = 0; j >= st.f.start && k < 6; j--, k++) {
    const n = st.nodes[j];
    if (!n || !isNominal(n.r) || n.role === 'majrur' || n.role === 'mudafIlayh') continue;
    if (!indefinite(n.r) || !agrees(n.r, r)) break;
    if (j < i - 1 && r.adjLike) push('naat', 'follow', j, 0.7, clearConj);
    break;
  }
}

const Q_KHABAR = new Set(['اين', 'متي', 'كيف'].map(norm));
const NUM_TAMYIZ = new Set(['عشرون', 'عشرين', 'ثلاثون', 'ثلاثين', 'اربعون', 'اربعين', 'خمسون', 'خمسين', 'ستون', 'ستين', 'سبعون', 'سبعين', 'ثمانون', 'ثمانين', 'تسعون', 'تسعين', 'عشر', 'عشره'].map(norm));
const isNumberWord = r => r.pos === 'noun' && (NUM_TAMYIZ.has(norm(stripMarks(r.voc || '')).replace(/^(و|ف)/, '')) || /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)/.test(r.gloss || ''));
const TAMYIZ = new Set(['نفس', 'عين', 'قلب', 'خاطر', 'علم', 'خلق', 'مال', 'عدد', 'شان', 'ادب', 'رطل', 'متر', 'كيلو', 'درهم', 'دينار'].map(norm));

function agreeVerbSubj(v, r) {
  if (!v || v.p !== 3) return true;
  const g = r.g || 'm';
  if (v.g === 'f' && g === 'm' && !r.broken && r.pos !== 'pron') return false;
  if (v.g === 'm' && g === 'f' && r.nu === 's' && r.pos !== 'prop' && /ة$/.test(stripMarks(r.surface)) && false) return false;
  return true;
}

function verbOptions(st, i, r, opts) {
  const out = [];
  const f = st.f, p = st.p;
  let mood = null, gov = null, note = null, delta = 0, mahall = null;
  if (r.aspect === 'impf') {
    if (p.mood) {
      mood = p.mood.m; gov = p.mood.idx;
      delta += 1.2;
      if (p.mood.nahiya) delta += r.p === 2 ? 0.7 : -0.4;
    } else if (r.lam === 'li') {
      // lām al-amr at the start of a clause or after wa/fa; otherwise lām al-taʿlīl (+ hidden an)
      const startish = r.conj || i === f.start;
      out.push({ mood: 'jazm', gov: i, note: 'لام الأمر', delta: startish ? 0.8 : -0.4 });
      out.push({ mood: 'nasb', gov: i, note: 'لام التعليل (أن مضمرة)', delta: startish ? -0.2 : 0.6 });
    } else if (p.jawab != null) {
      mood = 'jazm'; gov = p.jawab; note = 'جواب الشرط'; delta += 0.8;
    } else {
      mood = 'raf';
      // an imperfect right after an imperative, with no conjunction, answers it in the jussive (سافِرْ تَجِدْ)
      const pv = st.nodes[i - 1];
      if (pv && pv.role === 'verb' && pv.r.aspect === 'impv' && !r.conj && f.verb === i - 1) {
        out.push({ mood: 'jazm', gov: i - 1, note: 'جواب الطلب', delta: 0.5 });
        out.push({ mood: 'raf', gov: null, note: null, delta: 0 });
      }
    }
    if (r.fut && mood !== 'raf') delta -= 3;
  } else if (r.aspect === 'perf') {
    if (p.mood && p.mood.m === 'jazm' && !p.mood.cond) delta -= 4; // لم + perfect
    if (p.mood && p.mood.m === 'nasb') delta -= 3;
    if (p.mood?.cond) { mahall = 'jazm'; gov = p.mood.idx; note = 'فعل الشرط'; }
    else if (p.jawab != null) { mahall = 'jazm'; gov = p.jawab; note = 'جواب الشرط'; }
  } else if (r.aspect === 'impv') {
    if (p.mood) delta -= 3;
    if (i !== f.start && !r.conj && st.nodes.length && st.nodes[i - 1]?.r.pos !== 'part') delta -= 1.0;
    if (i === f.start || r.conj) delta += 0.5;
  }
  if (p.negMa && r.aspect === 'impf') delta -= 0.25;
  // a perfect verb opening a clause (ذهب الطالبُ) is far more common than a noun homograph there
  if (r.aspect === 'perf' && f.verb == null && f.mub == null && !f.inna && !f.kana && (i === f.start || r.conj)) delta += /[َُِْ]/.test(r.surface) ? 0.4 : 0.9;
  if (p.verbOnly != null) {
    delta += 0.8;
    if (st.nodes[p.verbOnly].r.lex?.key === 'سوف' && r.aspect !== 'impf') delta -= 3;
  }
  if (p.prep != null && !(st.nodes[p.prep].r.lex?.key === 'حتي')) delta -= 4;
  if (!out.length) out.push({ mood, gov, note, delta: 0, mahall });
  return out.map(o => ({ ...o, delta: o.delta + delta, mahall: o.mahall ?? mahall }));
}

function openObjectPenalty(f) {
  return f.verb != null && f.objs < f.maxObj ? -0.5 : 0;
}

function applyVerb(s, i, r, o) {
  const f = s.f;
  s.score += openObjectPenalty(f);
  // what this verbal clause is to the clause around it
  let clauseRole = null;
  if (f.inna && f.inna.ism && !f.inna.khabar) { clauseRole = 'في محل رفع خبر ' + 'إنّ'; f.inna.khabar = true; }
  else if (f.kana && f.kana.ism && !f.kana.khabar) { clauseRole = 'في محل نصب خبر كان'; f.kana.khabar = true; }
  else if (f.mub != null && !f.khabar) { clauseRole = 'في محل رفع خبر'; f.khabar = true; }
  else if (f.complete && !s.p.conj && !r.conj && !s.p.mood && !r.kana) {
    const ln = lastNominal(s);
    if (ln >= 0) clauseRole = defOf(s, ln) ? 'في محل نصب حال' : 'في محل ' + ({ raf: 'رفع', nasb: 'نصب', jarr: 'جر' }[caseOf(s, ln)] || 'رفع') + ' نعت';
  }
  const keepOuter = !!clauseRole;
  if (keepOuter) s.stack.push({ ...f });
  const nf = newFrame(i);
  nf.neg = f.neg && s.p.negPending;
  nf.verb = i;
  const pronSubj = r.p !== 3 || r.nu !== 's' || r.aspect === 'impv';
  const hasSubjSuffix = (r.aspect === 'perf' && (r.nu !== 's' || r.p !== 3)) || (r.aspect === 'impf' && (r.five || r.femPl)) || r.aspect === 'impv';
  nf.failOpen = !(pronSubj && hasSubjSuffix) && !(r.p !== 3);
  if (r.aspect === 'impf' && r.p === 3 && r.nu !== 's' && !r.five && !r.femPl) nf.failOpen = true;
  if (clauseRole && o.hidden) nf.failOpen = false; // the clause's subject is the pronoun pointing back to the noun it describes
  nf.passive = r.voice === 'pass';
  nf.maxObj = r.intr || nf.passive ? 0 : (r.zanna || r.ata ? 2 : 1);
  nf.objs = r.pron ? 1 : 0;
  if (r.kana) {
    nf.kana = { idx: i, ism: !nf.failOpen, khabar: false };
    nf.failOpen = false; nf.maxObj = 0; nf.verb = null; nf.kanaVerb = i;
  }
  nf.complete = !nf.failOpen && !nf.kana;
  if (s.p.condWait === 'shart') { s.p.condWait = 'jawab'; }
  s.f = nf;
  s.f.clauseRole = clauseRole;
  return clauseRole;
}

function particleOptions(st, i, r, opts, next) {
  const e = r.lex;
  const out = [];
  if (!e) return [{ t: 'fw', delta: 0 }];
  const t = e.t;
  const marks = r.surface;
  const hasShadda = /ّ/.test(marks), hasSukun = /ْ/.test(marks);
  const hamzaBelow = /إ/.test(marks), hamzaAbove = /أ/.test(marks);
  let d = 0;
  if (e.key === 'ان') {
    if (t === 'inna') d += hasShadda ? 1.5 : hasSukun ? -2 : 0;
    if (t === 'nasb') d += hasSukun ? 0.8 : hasShadda ? -2 : 0; if (t === 'nasb' && hamzaBelow) d -= 2;
    if (t === 'jazm2') d += hasSukun && hamzaBelow ? 1.2 : hasShadda ? -2 : -0.3; if (t === 'jazm2' && hamzaAbove) d -= 2;
    if (t === 'inna' && r.pron) d += 1.5;
  }
  if (t === 'neg' && e.key === 'لا') {
    out.push({ t: 'neg', delta: 0 });
    out.push({ t: 'nahiya', delta: 0 });
    out.push({ t: 'nafiyaJins', delta: -0.3 });
    return out;
  }
  if (t === 'neg' && e.key === 'ما') {
    out.push({ t: 'neg', delta: 0 });
    return out;
  }
  out.push({ t, delta: d });
  if (t === 'prep' && r.pron) out.push({ t: 'prepFree', delta: -0.3 });
  // أين / متى / كيف before a noun: a question noun standing as a fronted khabar (أين الكتابُ؟)
  if ((t === 'q' || e.alt?.includes('q')) && Q_KHABAR.has(e.key) && st.f.verb == null && st.f.mub == null) out.push({ t: 'qKhabar', delta: 0.4 });
  return out;
}

function applyParticle(s, i, r, t) {
  const f = s.f, p = s.p;
  const e = r.lex || {};
  switch (t) {
    case 'prep':
      if (r.pron) frontOrKhabarPPIfFree(s, i); // preposition + attached pronoun: a complete phrase
      else p.prep = i;
      break;
    case 'prepFree':
      break;
    case 'zarf':
      break;
    case 'inna': {
      const keep = f.complete || f.verb != null || f.mub != null;
      if (keep && !(r.conj && f.start === i)) { /* new clause */ }
      s.f = newFrame(i);
      s.f.inna = { idx: i, ism: !!r.pron, khabar: false };
      if (keep) s.f.clauseRole = null;
      break;
    }
    case 'kaffa': s.f = newFrame(i + 1); break;
    case 'jazm': p.mood = { idx: i, m: 'jazm' }; break;
    case 'nahiya': p.mood = { idx: i, m: 'jazm', nahiya: true }; break;
    case 'jazm2': p.mood = { idx: i, m: 'jazm', cond: true }; p.condWait = 'shart'; p.condIdx = i; break;
    case 'nasb': p.mood = { idx: i, m: 'nasb' }; break;
    case 'neg': f.neg = true; p.negPending = true; p.negMa = r.lex?.key === 'ما'; break;
    case 'nafiyaJins': s.f = newFrame(i); s.f.laJins = { idx: i, ism: false, khabar: false }; s.f.neg = true; break;
    case 'verbOnly': p.verbOnly = i; break;
    case 'cond': s.stack.push({ ...f }); s.f = newFrame(i + 1); p.condWait = 'shart'; p.condIdx = i; p.condNoJazm = true; p.shartNote = r.lex?.zarf ? 'في محل جر بالإضافة' : 'جملة الشرط لا محل لها'; break;
    case 'lawla': s.f = newFrame(i + 1); break;
    case 'q': break;
    case 'qKhabar': s.f.frontKhabar = true; break;
    case 'conj': p.conj = i; break;
    case 'voc': p.voc = i; break;
    case 'vocAyy': p.voc = i; break;
    case 'excep': p.excep = i; break;
    case 'excepNoun': break;
    case 'amma': s.f = newFrame(i + 1); break;
    case 'zarfMabni': frontOrKhabarPP(s, i); break;
    default: break;
  }
}

// A prepositional phrase or ẓarf: the khabar of a waiting mubtadaʾ or inna, or a fronted khabar.
function frontOrKhabarPP(s, i) {
  const f = s.f;
  if (f.inna && !f.inna.khabar) { f.inna.khabar = true; f.inna.ppKhabar = i; if (f.inna.ism) f.complete = true; return 'خبر'; }
  if (f.mub != null && !f.khabar && f.verb == null) { f.khabar = true; f.complete = true; f.ppKhabar = i; return 'خبر'; }
  if (f.mub == null && f.verb == null && !f.kana && !f.inna && !f.laJins) { f.frontKhabar = true; f.ppKhabar = i; return 'خبر مقدم'; }
  if (f.laJins && f.laJins.ism && !f.laJins.khabar) { f.laJins.khabar = true; return 'خبر'; }
  if (f.kana && f.kana.ism && !f.kana.khabar) { f.kana.khabar = true; return 'خبر'; }
  return null;
}

function endPenalty(s) {
  let pen = 0;
  const f = s.f;
  if (s.p.prep != null) pen -= 4;
  pen += openObjectPenalty(f);
  if (f.inna && !f.inna.khabar) pen -= 2.2;
  if (f.inna && !f.inna.ism) pen -= 2.2;
  if (f.kana && !f.kana.khabar) pen -= 2;
  if (f.laJins && !f.laJins.khabar) pen -= 0.3; // its khabar is often left out (لا بأس)
  if (f.mub != null && !f.khabar) pen -= 1.6;
  if (f.frontKhabar && f.mub == null) pen -= 1.4;
  if (s.p.mood) pen -= 1.5;
  if (s.p.verbOnly != null) pen -= 2;
  if (s.p.voc != null || s.p.excep != null) pen -= 2;
  for (const g of s.stack) {
    if (g.inna && !g.inna.khabar) pen -= 1.5;
    if (g.mub != null && !g.khabar) pen -= 1.0;
  }
  return pen;
}

/**
 * Parses one sentence segment.
 * words: [{ surface, readings: [...], pausal: bool, hardBreakBefore: bool }]
 * Returns the best parse: { nodes: [{ r, role, cas, mood, gov, note, mahall, clauseRole, part }], score, alternatives }
 */
export function parse(words, opts = {}) {
  let beam = [{ score: 0, nodes: [], f: newFrame(0), stack: [], p: { prep: null, mood: null, voc: null, excep: null, conj: null, verbOnly: null, jawab: null } }];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = [];
    for (const st0 of beam) {
      let st = st0;
      if (w.boundary) {
        // a line or sentence break: close the clause unless something is still owed
        st = clone(st0);
        st.score += w.boundary === 'line' ? endPenalty(st) * 0.5 : 0;
        const owed = st.p.prep != null || (st.f.inna && !st.f.inna.khabar) || (st.f.kana && !st.f.kana.khabar);
        st.lastBoundary = i;
        if (w.boundary === 'line' && !owed) {
          st.score += openObjectPenalty(st.f);
          if (st.p.condWait === 'jawab' || st.p.condWait === 'shart') { /* jawab may follow on the next line */ } else st.stack = [];
          st.f = newFrame(i);
          st.p.mood = null; st.p.conj = null; st.p.verbOnly = null; st.p.negPending = false;
        } else if (w.boundary === 'hemistich') {
          st.p.negPending = false;
        }
        if (w.boundary === 'punct') {
          st.score += endPenalty(st);
          st.f = newFrame(i); st.stack = []; st.p = { prep: null, mood: null, voc: null, excep: null, conj: null, verbOnly: null, jawab: null };
        }
      }
      const cands = w.readings.length ? w.readings : [{ surface: w.surface, n: norm(w.surface), pos: 'unknown', src: 'none', rank: 0, hw: [] }];
      for (const r of cands) {
        const u = unary(r, opts);
        // a conjunction before the word, at the start of a clause, starts a new sentence (wāw al-istiʾnāf) when what follows is a verb or the clause is complete
        if (r.pos === 'verb') {
          const vopts = verbOptions(st, i, r, opts);
          const nestedLikely = st.f.complete || (st.f.mub != null && !st.f.khabar) || (st.f.inna?.ism && !st.f.inna.khabar) || (st.f.kana?.ism && !st.f.kana.khabar);
          if (nestedLikely && r.p === 3 && r.nu === 's') for (const o of vopts.slice()) vopts.push({ ...o, hidden: true, delta: o.delta + 0.3 });
          for (const o of vopts) {
            const s = clone(st);
            if (s.p.condWait === 'jawab' && !s.p.condNoJazm) { /* jawab verb */ }
            if (s.p.condWait === 'jawab' && (r.conj === 'ف')) { s.p.jawab = null; }
            const conjNote = (r.conj || s.p.conj != null) ? 'معطوفة' : null;
            s.p.conj = null;
            const pm = s.p.mood;
            s.p.mood = null; s.p.verbOnly = null; s.p.prep = null; s.p.negMa = false;
            let clauseRole = applyVerb(s, i, r, o);
            if (s.p.shartNote && s.p.condWait === 'jawab') { clauseRole = clauseRole || s.p.shartNote; s.p.shartNote = null; }
            if (pm?.cond && !s.p.condNoJazm) s.p.jawab = pm.idx; else if (s.p.jawab != null && o.note === 'جواب الشرط') s.p.jawab = null;
            s.nodes.push({ r, role: 'verb', mood: o.mood, gov: o.gov, note: o.note, mahall: o.mahall || null, clauseRole, conjNote });
            s.score += u + o.delta + moodFit(r, o.mood, opts, w.pausal);
            next.push(s);
          }
        } else if (r.pos === 'part' || r.pos === 'unknown') {
          for (const o of particleOptions(st, i, r, opts)) {
            const s = clone(st);
            if (s.p.prep != null) s.score -= 3;
            if (s.p.verbOnly != null) s.score -= 3;
            if (s.p.mood && !['neg', 'nahiya'].includes(o.t)) s.score -= 2;
            // a separate preposition needs a nominal next; checked when the next word arrives
            let ppRole = null;
            if (o.t === 'prep' && r.pron) ppRole = null;
            if ((r.conj || s.p.conj != null) && !['prep', 'prepFree', 'conj', 'zarf'].includes(o.t) && (s.f.complete || s.f.verb != null)) {
              s.score += openObjectPenalty(s.f);
              s.stack = []; s.f = newFrame(i); s.p.conj = null;
            }
            applyParticle(s, i, r, o.t);
            if (o.t === 'prep' && r.pron) ppRole = s.f.ppKhabar === i || s.f.inna?.ppKhabar === i ? 'شبه الجملة في محل رفع خبر' : null;
            s.nodes.push({ r, role: 'particle', part: o.t === 'prepFree' ? 'prep' : o.t, gov: null, clauseRole: ppRole, pronRole: r.pron ? (o.t === 'prep' || o.t === 'prepFree' ? 'majrur' : o.t === 'inna' ? 'ismInna' : null) : null });
            s.score += u + o.delta;
            next.push(s);
            // فَ/وَ + a prepositional phrase after a complete clause may open a new nominal sentence
            // with the phrase as its fronted khabar (فَفِي الأسفارِ خمسُ فوائدَ)
            if (o.t === 'prep' && !r.pron && r.conj && (st.f.complete || st.f.verb != null)) {
              const s2 = clone(st);
              s2.score += openObjectPenalty(s2.f);
              s2.stack = []; s2.f = newFrame(i); s2.p.conj = null;
              applyParticle(s2, i, r, 'prep');
              s2.nodes.push({ r, role: 'particle', part: 'prep', gov: null, clauseRole: null, pronRole: null });
              s2.score += u + o.delta - (r.conj === 'ف' ? 0.1 : 0.5);
              next.push(s2);
            }
          }
        } else {
          for (const o of nominalOptions(st, i, r, opts)) {
            const s = clone(st);
            const mabni = r.pos === 'pron' || r.pos === 'dem' || r.pos === 'rel' || (r.pos === 'part' && r.lex);
            let cas = o.cas;
            if (cas === 'follow') cas = caseOf(s, o.gov);
            o.mut?.(s);
            // after a separate prep, check whether the phrase completes a khabar
            let clauseRole = null;
            if (o.role === 'majrur' && !o.noKhabar) {
              const head = r.prep ? i : o.gov;
              const probe = clone(s);
              const k = frontOrKhabarPPIfFree(probe, head);
              if (k) {
                // two branches: the phrase is the khabar, or it belongs to something else
                const alt = clone(s);
                const altNode = { r, role: o.role, cas, mahall: null, gov: o.gov, note: o.note || null, clauseRole: null };
                if (r.pron) altNode.pronRole = 'mudafIlayh';
                alt.nodes.push(altNode);
                alt.score += u + o.delta + writtenFit(r, cas, opts, w.pausal) - 0.3;
                next.push(alt);
                s.f = probe.f;
                clauseRole = 'شبه الجملة ' + k;
              }
            }
            // a construct's second term cannot be followed by tanwīn on the first (handled in check)
            const node = { r, role: o.role, cas: mabni ? null : cas, mahall: mabni ? cas : null, gov: o.gov, note: o.note || null, clauseRole };
            if (r.pron && !mabni) node.pronRole = 'mudafIlayh';
            if (o.role === 'mudafIlayh' && s.nodes[o.gov]) s.nodes[o.gov] = { ...s.nodes[o.gov], isMudaf: true };
            s.nodes.push(node);
            // rel pronoun opens a ṣila clause
            if (r.pos === 'rel' || (r.lex?.key === 'ما' && false)) { s.stack.push({ ...s.f }); s.f = newFrame(i + 1); s.f.sila = true; }
            s.score += u + o.delta + (mabni ? 0 : writtenFit(r, cas, opts, w.pausal));
            if (r.construct && o.role !== 'mudafIlayh') s.score += 0; // checked when the next word comes
            const pv = st.nodes[i - 1];
            if (pv?.r?.construct && o.role !== 'mudafIlayh') s.score -= 2.5;
            if (r.construct && w.pausal) s.score -= 2.5; // a construct form needs a word after it
            next.push(s);
          }
          // ما / من as a relative or interrogative nominal
        }
        // ما and من: also nominal readings (relative pronoun)
        if (r.src === 'lex' && r.lex && (r.lex.alt || []).includes('rel') && !r.prep) {
          const rr = { ...r, pos: 'rel', lex: { ...r.lex, t: 'rel', en: r.lex.key === 'ما' ? 'what, that which' : 'who, whoever' }, gloss: r.lex.key === 'ما' ? 'what, that which' : 'who, whoever', g: 'm', nu: 's' };
          for (const o of nominalOptions(st, i, rr, opts)) {
            const s = clone(st);
            o.mut?.(s);
            const cas = o.cas === 'follow' ? caseOf(s, o.gov) : o.cas;
            s.nodes.push({ r: rr, role: o.role, cas: null, mahall: cas, gov: o.gov, note: null });
            s.stack.push({ ...s.f }); s.f = newFrame(i + 1); s.f.sila = true;
            s.score += unary(rr, opts) + o.delta - 0.6 + (o.role === 'maful' || o.role === 'majrur' || o.role === 'mudafIlayh' ? 0.6 : 0);
            next.push(s);
          }
        }
      }
    }
    next.sort((a, b) => b.score - a.score);
    // keep diversity: at most 3 states per identical (role, reading) at this position
    const seen = new Map(), kept = [];
    for (const s of next) {
      const n = s.nodes[s.nodes.length - 1];
      const k = (n.r.voc || n.r.surface) + '|' + n.role + '|' + (n.part || '') + '|' + (n.mood || '') + '|' + (n.cas || n.mahall || '');
      const c = seen.get(k) || 0;
      if (c >= 4) continue;
      seen.set(k, c + 1);
      kept.push(s);
      if (kept.length >= BEAM) break;
    }
    beam = kept;
  }
  for (const s of beam) s.final = s.score + endPenalty(s);
  beam.sort((a, b) => b.final - a.final);
  const best = beam[0];
  // pop ṣila frames: their role notes
  return { nodes: best ? best.nodes : [], score: best ? best.final : 0, beam };
}

function frontOrKhabarPPIfFree(s, head) {
  const f = s.f;
  if (f.inna && !f.inna.khabar) { f.inna.khabar = true; f.inna.ppKhabar = head; if (f.inna.ism) { f.complete = true; return 'في محل رفع خبر إنّ'; } return 'في محل رفع خبر إنّ مقدّم'; }
  if (f.mub != null && !f.khabar && f.verb == null) { f.khabar = true; f.complete = true; f.ppKhabar = head; return 'في محل رفع خبر'; }
  if (f.mub == null && f.verb == null && !f.kana && !f.inna && !f.laJins && s.nodes.slice(f.start, head).every(n => n.role === 'particle' && /^(neg|conj|q|verbOnly)$/.test(n.part))) { f.frontKhabar = true; f.ppKhabar = head; return 'في محل رفع خبر مقدّم'; }
  if (f.laJins && f.laJins.ism && !f.laJins.khabar) { f.laJins.khabar = true; return 'في محل رفع خبر لا'; }
  if (f.kana && f.kana.ism && !f.kana.khabar) { f.kana.khabar = true; f.complete = true; return 'في محل نصب خبر كان'; }
  return null;
}
