// Readings of one written word, with the features iʿrāb needs: part of speech, proclitics, the attached
// pronoun, verb person/number/gender, aspect, voice and stem type, and noun inflection class.
// Readings come from three places: Buckwalter's analyzer (engine.analyze), the closed-class lexicon
// (lexicon.js), and forms Buckwalter lacks that rules can build (imperatives).

import { state, analyze, norm, rootLabel } from '../../engine.js';
import { lexFor, PROCLITIC, KANA, KADA, ZANNA, ATA, ZARF, ALWAYS_MUDAF } from './lexicon.js';
import { stripMarks, letters, vowelOf } from './arabic.js';

const PRON_FEAT = {
  'ه': [3, 'm', 's', 'him, it', 'his, its'], 'ها': [3, 'f', 's', 'her, it', 'her, its'], 'هما': [3, 'm', 'd', 'them two', 'their'],
  'هم': [3, 'm', 'p', 'them', 'their'], 'هن': [3, 'f', 'p', 'them', 'their'], 'ك': [2, 'm', 's', 'you', 'your'],
  'كما': [2, 'm', 'd', 'you two', 'your'], 'كم': [2, 'm', 'p', 'you', 'your'], 'كن': [2, 'f', 'p', 'you', 'your'],
  'ي': [1, 'm', 's', 'me', 'my'], 'ني': [1, 'm', 's', 'me', 'my'], 'نا': [1, 'm', 'p', 'us', 'our'],
};
const PRON_VOC = { 'ه': 'هُ', 'ها': 'هَا', 'هما': 'هُمَا', 'هم': 'هُمْ', 'هن': 'هُنَّ', 'ك': 'كَ', 'كما': 'كُمَا', 'كم': 'كُمْ', 'كن': 'كُنَّ', 'ي': 'ي', 'ني': 'نِي', 'نا': 'نَا' };
const PRON_KEYS = Object.keys(PRON_FEAT).sort((a, b) => b.length - a.length);
export const pronInfo = k => {
  const f = PRON_FEAT[k];
  return f ? { key: k, p: f[0], g: f[1], n: f[2], obj: f[3], poss: f[4] } : null;
};

// Imperfect prefix tag → person, gender, number.
const IV_PGN = {
  hw: [3, 'm', 's'], hy: [3, 'f', 's'], hmA: [3, 'm', 'd'], hm: [3, 'm', 'p'], hn: [3, 'f', 'p'],
  Anta: [2, 'm', 's'], Anti: [2, 'f', 's'], AntmA: [2, 'm', 'd'], Antm: [2, 'm', 'p'], Antn: [2, 'f', 'p'],
  AnA: [1, 'm', 's'], nHn: [1, 'm', 'p'],
};

// Noun suffix tag → [gender, number, case shown by letters, marker (unvowelled) before any pronoun].
const NSUF = {
  'NSuff-ap': ['f', 's', null, 'ه'], 'NSuff-ath': ['f', 's', null, 'ت'],
  'NSuff-At': ['f', 'p', null, 'ات', 'sfp'], 'NSuff-|t': ['f', 'p', null, 'ات', 'sfp'],
  'NSuff-Ath': ['f', 'p', null, 'ات', 'sfp'], 'NSuff-|th': ['f', 'p', null, 'ات', 'sfp'],
  'NSuff-wn': ['m', 'p', 'nom', 'ون', 'smp'], 'NSuff-iyna': ['m', 'p', 'accgen', 'ين', 'smp'],
  'NSuff-wh': ['m', 'p', 'nom', 'و', 'smp'], 'NSuff-iyh': ['m', 'p', 'accgen', 'ي', 'smp'],
  'NSuff-An': ['m', 'd', 'nom', 'ان', 'du'], 'NSuff-ayn': ['m', 'd', 'accgen', 'ين', 'du'],
  'NSuff-Ah': ['m', 'd', 'nom', 'ا', 'du'], 'NSuff-ayh': ['m', 'd', 'accgen', 'ي', 'du'],
  'NSuff-|-ni': ['m', 'd', 'nom', 'ن', 'du'],
  'NSuff-atAn': ['f', 'd', 'nom', 'تان', 'du'], 'NSuff-tayn': ['f', 'd', 'accgen', 'تين', 'du'],
  'NSuff-atAh': ['f', 'd', 'nom', 'تا', 'du'], 'NSuff-tay': ['f', 'd', 'accgen', 'تي', 'du'],
  'NSuff-h': [null, null, null, ''], 'NSuff-|h': [null, null, null, ''],
  'NSuff-iy': [null, null, null, ''], 'NSuff-AF': [null, null, 'acc', 'ا'],
};

// فَعِيل (شَدِيد، جَدِيد، كَرِيم) is mostly an adjective
const isFaeel = v => { const L = letters(v); return L.length === 4 && /َ/.test(L[0].marks) && /ِ/.test(L[1].marks) && L[2].ch === 'ي' && !L[3].marks.includes('ّ'); };
const LAYSA = { '': [3, 'm', 's'], 'ت': [1, 'm', 's'], 'تما': [2, 'm', 'd'], 'تم': [2, 'm', 'p'], 'تن': [2, 'f', 'p'], 'نا': [1, 'm', 'p'], 'ا': [3, 'm', 'd'], 'وا': [3, 'm', 'p'], 'ن': [3, 'f', 'p'] };
const ADJ_GLOSS = /(al|ic|ous|ive|ful|less|able|ible|ent|ant|ary|ory|ed|ing|ish|ian|ese|est|er)\b|^(good|bad|big|small|great|new|old|long|short|high|low|full|free|true|right|wrong|sweet|bitter|patient|steadfast|firm|hard|soft|strong|weak|rich|poor|pure|beautiful|ugly|near|far|wide|narrow|clear|dark|bright|alive|dead|whole|sound|safe)\b/i;

function pronFromRest(rest, voc) {
  if (!rest) return null;
  if (rest === 'ي' && /ّ/.test(voc)) return pronInfo('ي');
  return pronInfo(rest);
}

function splitPron(normSuf, marker) {
  if (!normSuf.startsWith(marker)) return null;
  return normSuf.slice(marker.length);
}

// ----- verb suffix analysis -----
function pvSuffix(tag, voc) {
  const n = norm(voc), t = tag.replace('PVSuff-', '');
  const r = { pgn: [3, 'm', 's'], pron: null };
  const after = m => {
    const rest = n.slice(m.length);
    r.pron = rest ? pronInfo(rest) : null;
  };
  if (/^(a|0a|\||0ah|ah|\|h)$/.test(t)) after('');
  else if (t === 'at' || t === 'ath') {
    if (n.startsWith('تا') && (t === 'at' || n.length > 2 && /^تاه/.test(n))) { r.pgn = [3, 'f', 'd']; after('تا'); } else { r.pgn = [3, 'f', 's']; after('ت'); }
  } else if (t === 'A' || t === 'Ah') { r.pgn = [3, 'm', 'd']; after('ا'); }
  else if (t === 'uwA' || t === 'awA') { r.pgn = [3, 'm', 'p']; after('وا'); }
  else if (t === 'uwh' || t === 'awh') { r.pgn = [3, 'm', 'p']; after('و'); }
  else if (t === 'n' || t === '~n') { if (n.endsWith('نا') || n === 'ا') { r.pgn = [1, 'm', 'p']; } else r.pgn = [3, 'f', 'p']; }
  else if (t === 'nh' || t === '~nh') { r.pgn = [3, 'f', 'p']; after(n.startsWith('ن') ? 'ن' : ''); }
  else if (t === 't' || t === '~t' || t === 'th' || t === '~th') {
    const L = letters(voc);
    const tv = L.find(l => l.ch === 'ت');
    const v = tv ? vowelOf(tv.marks) : '';
    const rest = n.slice(n.indexOf('ت') + 1);
    if (/^ما/.test(rest) && t.length < 3) r.pgn = [2, 'm', 'd'];
    else if (rest === 'م') r.pgn = [2, 'm', 'p'];
    else if (rest === 'ن') r.pgn = [2, 'f', 'p'];
    else r.pgn = v === 'u' ? [1, 'm', 's'] : v === 'i' ? [2, 'f', 's'] : v === 'a' ? [2, 'm', 's'] : [1, 'm', 's'];
    if (t.endsWith('h')) { r.pron = pronInfo(rest) || null; if (r.pron) r.pgn = v === 'i' ? [2, 'f', 's'] : v === 'a' ? [2, 'm', 's'] : [1, 'm', 's']; }
  }
  return r;
}

function ivSuffix(tag, voc) {
  const n = norm(voc), t = tag.replace(/^(IV|CV)Suff-/, '');
  const r = { five: '', fem: false, energetic: false, pron: null, sukun: false };
  const pr = rest => { r.pron = rest ? pronInfo(rest) : null; };
  if (t === 'o') r.sukun = true;
  else if (t === 'oh') { r.sukun = true; pr(n); }
  else if (/^(h|\|h|k|\|k|ny-nA)$/.test(t)) pr(n);
  else if (/^~n/.test(t)) { r.energetic = true; pr(n.replace(/^ن?/, '')); }
  else if (t === 'wn' || t === 'awn') r.five = 'n:mp';
  else if (t === 'An' || t === '|n') r.five = 'n:d';
  else if (t === 'yn') r.five = 'n:fs';
  else if (t === 'wA' || t === 'awA') r.five = '0:mp';
  else if (t === 'A') r.five = '0:d';
  else if (t === 'y') r.five = '0:fs';
  else if (t === 'n') r.fem = true;
  else if (/^(wnh|wnk|awnh|awnk)$/.test(t)) { r.five = 'n:mp'; pr(n.slice(2)); }
  else if (/^(wh|wk|awh|awk)$/.test(t)) { r.five = '0:mp'; pr(n.slice(1)); }
  else if (/^(Anh|Ank)$/.test(t)) { r.five = 'n:d'; pr(n.slice(2)); }
  else if (/^(Ah|Ak)$/.test(t)) { r.five = '0:d'; pr(n.slice(1)); }
  else if (t === 'ynh') { r.five = 'n:fs'; pr(n.slice(2)); }
  else if (t === 'yh') { r.five = '0:fs'; pr(n.slice(1)); }
  else if (/^(nh|\|nh|nk|\|nk)$/.test(t)) { r.fem = /^ْ?ن/.test(voc) && !/^نِ/.test(voc); if (!r.fem) r.five = 'n:d'; pr(n.slice(1)); }
  return r;
}

const isPass = cat => /Pass/.test(cat);

function vstemType(cat) {
  if (/_C/.test(cat)) return 'C'; // shortened stem (hollow / doubled): jussive, imperative, or before -na
  if (/_V/.test(cat)) return 'V'; // long hollow / doubled stem
  if (/_0hwnyn|_0hAnn|_Ann|_0(?:_|$)|_h(?:_|$)|_0Pass|_0_/.test(cat)) return /hwnyn/.test(cat) ? 'def-short' : 'def';
  return '';
}

// Inflection class of a noun reading.
function nounClass(stemVoc, cat, sufTag, lemma) {
  const sufInfo = NSUF[sufTag];
  if (sufInfo && sufInfo[4]) return sufInfo[4];
  const s = norm(stemVoc);
  if (/^N0_Nh|^Nh/.test(cat) && /(و|ا|ي)$/.test(s) && /^(اب|اخ|حم|ذو|فو)/.test(norm(lemma || stemVoc))) return 'five';
  if (cat === 'NK' || /^Nuwn/.test(cat) && /[^ا]$/.test(s) && /ِ?$/.test(stemVoc) && cat === 'NK') return 'manqus';
  if (cat === 'NK') return 'manqus';
  if (/[ىا]$/.test(stripMarks(stemVoc)) && !/اء$/.test(stripMarks(stemVoc)) && s.length > 2) return 'maqsur';
  if (/ي$/.test(stripMarks(stemVoc)) && /ِي$/.test(stemVoc) && !/يّ$/.test(stemVoc) && /^N0F|^NAn/.test(cat)) return 'manqus';
  if (/ِي$/.test(stemVoc) && !/يّ$/.test(stripMarks(stemVoc)) && s.length > 2) return 'manqus'; // اللَّيالِي، المَعاصِي، القاضِي
  if (/dip/.test(cat)) return 'dip';
  return 'trip';
}

function isProperCat(cat, gloss) {
  return (cat === 'N0' || cat === 'Nprop' || cat === 'N0F') && /^[A-Z]/.test(gloss || '');
}

// Index (in the word's letters) where the case or mood vowel is written: last letter of the stem,
// or the tāʾ marbūṭa / the tāʾ of -āt.
function caseSlot(preLen, stemLen, sufTag, sufNorm) {
  const stemEnd = preLen + stemLen - 1;
  if (!sufTag || /Suff-0$/.test(sufTag) || /^(NSuff-h|NSuff-\|h|IVSuff-h|IVSuff-\|h|IVSuff-k|IVSuff-\|k|IVSuff-ny-nA|NSuff-iy)$/.test(sufTag)) return stemEnd;
  if (sufTag === 'NSuff-ap' || sufTag === 'NSuff-ath') return stemEnd + 1;
  if (/NSuff-(At|\|t|Ath|\|th)$/.test(sufTag)) return stemEnd + 2;
  if (sufTag === 'NSuff-AF') return stemEnd; // tanwīn fatḥ sits on the letter before the alif (or on the alif)
  return -1; // case shown by letters, or a verb ending in a long vowel
}

function baseReading(word, extra) {
  return { surface: word, n: norm(word), conj: null, prep: null, art: false, fut: false, lam: null, pron: null, ...extra };
}

/** Builds readings from Buckwalter parses. */
function fromBuckwalter(word) {
  const out = [];
  const parses = analyze(word);
  const seen = new Set();
  for (const a of parses) {
    const [pVoc, pTag] = a.pre, [sVoc, sCat, sGloss, , sLemma, hwIds] = a.stem, [xVoc, xTag] = a.suf;
    const key = pVoc + '|' + sVoc + '|' + xVoc + '|' + sCat + '|' + xTag + '|' + pTag;
    if (seen.has(key)) continue;
    seen.add(key);
    const preN = norm(pVoc), sufN = norm(xVoc), stemN = norm(sVoc);
    const r = baseReading(word, {
      src: 'bw', bw: a, stemVoc: sVoc, cat: sCat, gloss: sGloss, lemma: sLemma || sVoc, hw: hwIds || [],
      root: rootLabel(a.stem), voc: pVoc + sVoc + xVoc, preLen: preN.length, stemLen: stemN.length, sufLen: sufN.length,
      rank: out.length, tScore: a.tScore || 0, pen: a.pen || 0,
    });
    // proclitics
    if (/^[وف]/.test(preN) && !/^IVPref|^NPref|^PVPref|^Pref-Wa/.test('') ) {
      if (pTag === 'Pref-Wa' || preN.length > 1 && /^[وف]/.test(preN) && !/^IVPref-.*-(ya|yu|ta|tu|na|nu|>a|>u|\|)$/.test(pTag) || /^[وف]/.test(preN) && preN.length > (pTag.startsWith('IVPref') ? 1 : 0)) {
        r.conj = preN[0] === 'ف' ? 'ف' : 'و';
      }
    }
    if (pTag.startsWith('IVPref') && /^[وف]/.test(preN) && preN.length >= 2) r.conj = preN[0];
    if (pTag.startsWith('IVPref') && preN.length === 1) r.conj = null;
    if (/NPref-(Bi|BiAl)/.test(pTag)) r.prep = preN.replace(/^[وف]/, '')[0];
    if (/NPref-(Li|LiAl|Lil)/.test(pTag)) r.prep = 'ل';
    if (/NPref-La/.test(pTag)) r.lam = 'emph';
    if (/PVPref-La/.test(pTag)) r.lam = 'emph';
    if (/Al$|LiAl|Lil|BiAl/.test(pTag)) r.art = true;
    if (/IVPref-.*-li/.test(pTag)) r.lam = 'li';
    if (pTag.startsWith('IVPref') && /س/.test(preN)) r.fut = true;

    if (/^PV/.test(sCat)) {
      r.pos = 'verb'; r.aspect = 'perf'; r.voice = isPass(sCat) ? 'pass' : 'act';
      const s = pvSuffix(xTag, xVoc);
      [r.p, r.g, r.nu] = s.pgn; r.pron = s.pron; r.intr = /intr/.test(sCat);
    } else if (/^IV/.test(sCat)) {
      r.pos = 'verb'; r.aspect = 'impf'; r.voice = isPass(sCat) ? 'pass' : 'act';
      const m = pTag.match(/^IVPref-(\w+)-/);
      [r.p, r.g, r.nu] = IV_PGN[m ? m[1] : 'hw'] || [3, 'm', 's'];
      const s = ivSuffix(xTag, xVoc);
      Object.assign(r, { five: s.five, femPl: s.fem, energetic: s.energetic, pron: s.pron });
      if (s.five) { const [, who] = s.five.split(':'); if (who === 'mp') r.nu = 'p'; else if (who === 'd') r.nu = 'd'; else if (who === 'fs') r.g = 'f'; }
      if (s.fem) { r.g = 'f'; r.nu = 'p'; }
      r.vstem = vstemType(sCat); r.intr = /intr/.test(sCat);
      r.moodSlot = caseSlot(r.preLen, r.stemLen, xTag, sufN);
    } else if (/^CV/.test(sCat)) {
      r.pos = 'verb'; r.aspect = 'impv'; r.voice = 'act'; r.p = 2; r.g = 'm'; r.nu = 's';
      const s = ivSuffix(xTag, xVoc);
      r.pron = s.pron; if (s.five) { const who = s.five.split(':')[1]; if (who === 'mp') r.nu = 'p'; if (who === 'd') r.nu = 'd'; if (who === 'fs') r.g = 'f'; }
      r.vstem = vstemType(sCat);
    } else if (/^FW/.test(sCat) && norm(sLemma || '') === 'الله') {
      Object.assign(r, { pos: 'prop', nclass: 'trip', def: true, g: 'm', nu: 's', caseSlot: r.preLen + r.stemLen - 1 });
      if (/^لِ|^بِ/.test(sVoc)) { r.prep = sVoc[0]; r.art = true; }
    } else if (/^FW/.test(sCat) && /^(ليس|لس)/.test(stemN)) {
      // لَيْسَ is a defective verb, a sister of كان
      const pgn = LAYSA[stripMarks(sVoc).replace(/^لي?س/, '')] || [3, 'm', 's'];
      const fem3 = stripMarks(sVoc) === 'ليست';
      Object.assign(r, { pos: 'verb', aspect: 'perf', voice: 'act', p: pgn[0], g: fem3 ? 'f' : pgn[1], nu: pgn[2], kana: true, laysa: true, gloss: 'is not' });
      if (/تَ$/.test(sVoc)) Object.assign(r, { p: 2, g: 'm', nu: 's' }); else if (/تِ$/.test(sVoc)) Object.assign(r, { p: 2, g: 'f', nu: 's' });
    } else if (/^FW/.test(sCat) && /^(ذو|ذا|ذي)$/.test(stemN)) {
      // ذو / ذا / ذي "possessor of": one of the five nouns, case shown by its last letter
      Object.assign(r, { pos: 'noun', nclass: 'five', alwaysMudaf: true, construct: true, g: 'm', nu: 's', gloss: 'possessor of, having' });
      r.caseSlot = r.preLen + r.stemLen - 1;
    } else if (/^FW/.test(sCat)) {
      r.pos = 'part'; r.fw = true;
      const k = norm(sLemma || sVoc);
      if (ZARF.has(stemN) || ZARF.has(k)) { r.pos = 'noun'; r.zarf = true; r.nclass = 'trip'; r.caseSlot = caseSlot(r.preLen, r.stemLen, 'Suff-0', ''); }
      const fwPron = pronFromRest(sufN, xVoc);
      if (fwPron && xTag.startsWith('FWSuff')) r.pron = fwPron;
    } else {
      // nouns, adjectives, proper nouns, numbers
      const proper = isProperCat(sCat, sGloss);
      r.pos = proper ? 'prop' : 'noun';
      const si = NSUF[xTag] || [null, null, null, ''];
      r.g = si[0] || (/ة$/.test(sVoc) || /^ة/.test(stripMarks(xVoc)) ? 'f' : 'm');
      r.nu = si[1] || (/;/.test(sGloss) && /\b\w+s\b/.test(sGloss.split(';')[0]) && !/ss\b|us\b|is\b|ness\b/.test(sGloss.split(';')[0]) ? 'p' : 's');
      if (!si[1] && r.nu === 'p') r.broken = true;
      r.lettersCase = si[2];
      if (si[2] === 'acc') r.tanween = 'A';
      const rest = splitPron(sufN, si[3] || '');
      if (rest && xTag !== 'NSuff-AF') r.pron = pronFromRest(rest, xVoc);
      if (xTag === 'NSuff-iy') r.pron = pronInfo('ي');
      if (/NSuff-(wh|iyh|Ah|ayh|atAh|tay)$/.test(xTag)) r.construct = true;
      r.nclass = nounClass(sVoc, sCat, xTag, sLemma);
      if (proper) r.def = true;
      r.adjLike = /يّ$/.test(stripMarks(sVoc, true) + '') || /ّ$/.test(sVoc) && /ي/.test(sVoc.slice(-3)) || sCat === 'Nel'
        || ADJ_GLOSS.test((sGloss || '').split(';')[0]) || /^مُ/.test(sVoc) || isFaeel(sVoc);
      if (sCat === 'Nel') r.elative = true;
      if (ZARF.has(stemN) || ZARF.has(norm(sLemma || ''))) r.zarf = true;
      if (ALWAYS_MUDAF.has(stemN)) r.alwaysMudaf = true;
      if (sCat === 'NF') r.adverbial = true; // Buckwalter's adverbial accusatives (أبدًا، أخيرًا)
      r.caseSlot = caseSlot(r.preLen, r.stemLen, xTag, sufN);
    }
    if (r.pos === 'verb') {
      const lem = norm(sLemma || '');
      if (KANA.has(lem)) r.kana = true;
      if (KADA.has(lem)) r.kada = true;
      if (ZANNA.has(lem)) r.zanna = true;
      if (ATA.has(lem)) r.ata = true;
    }
    out.push(r);
  }
  return out;
}

// Proclitic splits for closed-class words: (conj)(prep) + core (+ pronoun).
function procliticSplits(n) {
  const out = [{ conj: null, prep: null, core: n }];
  const c0 = n[0];
  if ((c0 === 'و' || c0 === 'ف') && n.length > 2) out.push({ conj: c0, prep: null, core: n.slice(1) });
  for (const s of [...out]) {
    const c = s.core[0];
    if ((c === 'ب' || c === 'ل' || c === 'ك') && s.core.length > 2) out.push({ conj: s.conj, prep: c, core: s.core.slice(1) });
  }
  return out;
}

/** Readings from the closed-class lexicon, including prepositions and inna-sisters with an attached pronoun. */
function fromLexicon(word) {
  const n = norm(word), out = [];
  for (const sp of procliticSplits(n)) {
    const tries = [[sp.core, null]];
    for (const pk of PRON_KEYS) {
      if (sp.core.length > pk.length && sp.core.endsWith(pk)) {
        let core = sp.core.slice(0, -pk.length);
        tries.push([core, pk]);
        // منّي/عنّي/إنّني: the nūn of the particle merges with the pronoun's nūn
        if (pk === 'ي' && /ن$/.test(core) === false) tries.push([core + 'ن', 'ي']);
        if (pk === 'ني' && /^(ان|لكن|كان)$/.test(core + 'ن')) tries.push([core + 'ن', 'ي']);
      }
    }
    for (const [core, pk] of tries) {
      for (const e of lexFor(core)) {
        if (pk && !/^(prep|inna|zarf|excepNoun|kaffa)$/.test(e.t) && !(e.t === 'neg' && false)) continue;
        if (pk && e.key === 'من' && pk === 'ي') continue; // handled by the merged-nūn try
        if (sp.prep && !/^(dem|rel|pron|q|excepNoun|neg|dhu)$/.test(e.t) && !(sp.prep === 'ل' && e.t === 'inna') && !(sp.prep === 'ب' && (e.t === 'inna' || e.t === 'nasb') && e.key === 'ان')) continue;
        if (e.only && e.only !== stripMarks(word).replace(/^[وف]/, '')) continue;
        if (e.t === 'excepNoun' && /[ءأ]/.test(word)) continue; // سُوء "evil" is not سِوى
        let ar = e.ar;
        if (e.key === 'ان' && e.t === 'inna' && (sp.prep || /أ/.test(word))) ar = 'أَنَّ';
        if (e.key === 'ان' && e.t === 'jazm2' && /أ/.test(word)) continue;
        if (e.key === 'ان' && e.t === 'nasb' && /إ/.test(word)) continue;
        const voc = (sp.conj === 'ف' ? 'فَ' : sp.conj === 'و' ? 'وَ' : '') + (sp.prep ? { 'ب': 'بِ', 'ل': 'لِ', 'ك': 'كَ' }[sp.prep] : '') + ar + (pk ? PRON_VOC[pk] : '');
        const r = baseReading(word, {
          src: 'lex', lex: ar !== e.ar ? { ...e, ar } : e, pos: { pron: 'pron', dem: 'dem', rel: 'rel' }[e.t] || 'part', gloss: e.en, voc, lemma: ar,
          conj: sp.conj, prep: sp.prep, pron: pk ? pronInfo(pk) : null, rank: 0, hw: [],
        });
        if (e.t === 'pron') Object.assign(r, { p: e.p, g: e.g, nu: e.n });
        if (e.t === 'dem' || e.t === 'rel') Object.assign(r, { g: e.g, nu: e.n, lettersCase: e.caseForm || null });
        if (e.t === 'excepNoun') Object.assign(r, { pos: 'noun', nclass: /^سو/.test(e.key) ? 'maqsur' : 'trip', alwaysMudaf: true, caseSlot: (sp.conj ? 1 : 0) + (sp.prep ? 1 : 0) + core.length - 1 });
        if (e.t === 'zarf') Object.assign(r, { pos: 'noun', zarf: true, nclass: 'maqsur', alwaysMudaf: true });
        if (e.t === 'dhu') Object.assign(r, { pos: 'noun', nclass: 'five', alwaysMudaf: true, construct: true, g: 'm', nu: 's', caseSlot: (sp.conj ? 1 : 0) + (sp.prep ? 1 : 0) + core.length - 1 });
        if (e.relObj && !pk) r.pron = { key: e.relObj, rel: true, p: 3, g: 'm', n: 's' };
        out.push(r);
      }
    }
  }
  return out;
}

/**
 * Imperatives Buckwalter's lexicon lacks (it lists only a few): built from the imperfect stem.
 * اِصْبِرْ from صْبِر, أَكْرِمْ from كْرِم (yu- stem), عَلِّمْ, تَعَلَّمْ, قُمْ / طِبْ (short hollow stem), اِرْمِ (short defective stem).
 */
function synthImperatives(word) {
  const M = state.M;
  if (!M) return [];
  const n = norm(word), out = [];
  const conjs = [[null, n]];
  if (/^[وف]/.test(n) && n.length > 2) conjs.push([n[0], n.slice(1)]);
  const SUF = [['', ''], ['وا', 'ُوا'], ['ي', 'ِي'], ['ا', 'َا'], ['ن', 'ْنَ']];
  for (const [conj, rest] of conjs) {
    for (const [sk, sv] of SUF) {
      if (sk && !rest.endsWith(sk)) continue;
      const body = sk ? rest.slice(0, -sk.length) : rest;
      for (const hamza of [false, true]) {
        if (hamza && body[0] !== 'ا') continue;
        const key = hamza ? body.slice(1) : body;
        if (key.length < 2) continue;
        for (const s of M.stems[key] || []) {
          const [voc, cat, gloss, , lemma] = s;
          if (!/^IV/.test(cat) || isPass(cat)) continue;
          const m0 = letters(voc)[0]?.marks || '';
          const startsSukun = m0.includes('\u0652') || m0.includes('\u0651'); // a doubled first consonant also needs hamzat al-waṣl
          if (startsSukun !== hamza) continue;
          const vt = vstemType(cat);
          if (!sk && (vt === 'V' || vt === 'def')) continue; // قُول / يَرْمِي need a suffix or are not imperatives
          if (sk && vt === 'C' && sk !== 'ن') continue;
          if (vt === 'def-short' && sk && sk !== 'ي' && sk !== 'وا') continue;
          const yu = /_yu|yu$/.test(cat) || /Pref-A_yu/.test(cat);
          const ok = state.AB.has('IVPref-Anta-' + (yu ? 'tu' : 'ta') + ' ' + cat) || state.AB.has('IVPref-Anta-ta ' + cat) || state.AB.has('IVPref-Anta-tu ' + cat);
          if (!ok) continue;
          let pre = '';
          let stemV = voc;
          if (!hamza && /^[ؤئ]/.test(voc)) stemV = 'أ' + voc.slice(1); // أَرِّمُوا: the imperfect's seat of hamza is not the imperative's
          if (hamza) {
            if (yu) pre = 'أَ';
            else {
              const L = letters(voc);
              pre = L[1] && vowelOf(L[1].marks) === 'u' ? 'اُ' : 'اِ';
            }
          }
          const end = sk ? sv : (vt === 'def-short' ? '' : 'ْ');
          const r = baseReading(word, {
            src: 'synth', pos: 'verb', aspect: 'impv', voice: 'act', p: 2, g: sk === 'ي' || sk === 'ن' ? 'f' : 'm',
            nu: sk === 'وا' || sk === 'ن' ? 'p' : sk === 'ا' ? 'd' : 's', vstem: vt, stemVoc: voc, cat, gloss, lemma: lemma || voc,
            hw: s[5] || [], root: rootLabel(s), voc: (conj ? (conj === 'ف' ? 'فَ' : 'وَ') : '') + pre + stemV + end, conj,
            rank: 50, synth: 'imperative', intr: /intr/.test(cat),
          });
          const lem = norm(lemma || '');
          if (KANA.has(lem)) r.kana = true;
          if (ZANNA.has(lem)) r.zanna = true;
          out.push(r);
        }
      }
    }
  }
  return out;
}

// Manqūṣ nouns written with their yāʾ where prose drops it (لِعاصي for لِعاصٍ, common in verse).
function synthManqus(word) {
  const M = state.M;
  if (!M) return [];
  const out = [];
  const n = norm(word);
  for (const [pre, prep] of [['', null], ['ل', 'ل'], ['ب', 'ب'], ['ك', 'ك'], ['و', null], ['ف', null]]) {
    if (!n.startsWith(pre) || !n.endsWith('ي')) continue;
    const key = n.slice(pre.length, -1);
    for (const s of M.stems[key] || []) {
      if (s[1] !== 'NK') continue;
      out.push(baseReading(word, {
        src: 'synth', pos: 'noun', nclass: 'manqus', stemVoc: s[0] + 'ِي', cat: 'NK', gloss: s[2], lemma: s[4] || s[0], hw: s[5] || [],
        root: rootLabel(s), voc: (prep ? { 'ل': 'لِ', 'ب': 'بِ', 'ك': 'كَ' }[prep] : pre ? pre + 'َ' : '') + s[0] + 'ِي', prep, conj: !prep && pre ? pre : null,
        g: 'm', nu: 's', adjLike: true, rank: 20, caseSlot: -1, synth: 'manqus',
      }));
    }
  }
  return out;
}

// A word no lexicon knows (a name, a rare word, an OCR slip): treated as an indefinite noun so the parse can go on.
function guessNoun(word) {
  const n = norm(word);
  const r = baseReading(word, { src: 'guess', pos: 'noun', nclass: 'trip', voc: word, gloss: '(not in the dictionary)', lemma: word, hw: [], g: 'm', nu: 's', rank: 30, unknown: true });
  const out = [];
  for (const k of /^[وف]/.test(n) && n.length > 3 ? [0, 1] : [0]) {
    const g = { ...r, conj: k ? n[0] : null, rank: 30 + k * 3 };
    const stemOnly = n.slice(k).replace(/^(ال|بال|لل|كال)/, '');
    if (/^م/.test(stemOnly) && stemOnly.length >= 4 || /^.ا..[اه]?$/.test(stemOnly)) g.adjLike = true; // مُفْعِل / فاعِل look like participles
    if (/^ال/.test(n.slice(k)) && n.length > k + 3) g.art = true;
    else if (/^(ب|ل|ك)ال/.test(n.slice(k))) { g.prep = n[k]; g.art = true; }
    g.caseSlot = n.length - 1;
    if (/ًا?$/.test(word.replace(/[^ًا]/g, m => m)) && /ًا$|اً$/.test(word) && n.endsWith('ا')) g.caseSlot = n.length - 2;
    out.push(g);
  }
  return out;
}

/** All readings of one word, Buckwalter first, then closed-class, then synthesized. */
export function readingsFor(word) {
  const lex = fromLexicon(word);
  const bw = fromBuckwalter(word);
  const syn = [...synthImperatives(word), ...synthManqus(word)];
  if (!lex.length && !bw.length && !syn.length) return guessNoun(word);
  const syn2 = syn.filter(r => !bw.some(b => b.pos === 'verb' && b.aspect === 'impv' && norm(b.voc) === norm(r.voc) && b.lemma === r.lemma));
  let all = [...lex, ...bw, ...syn2];
  // A written tanwīn marks a noun: drop verb readings, and guess a noun (a name like زَيْدًا) if none is left.
  if (/[ًٌٍ]/.test(word)) {
    all = all.filter(r => r.pos !== 'verb');
    if (!all.some(r => r.pos === 'noun' || r.pos === 'prop')) all.push(...guessNoun(word));
  }
  // تَفْعَل is both "she does" and "you do"; the analyzer may give only one of them
  for (const r of [...all]) {
    if (r.pos !== 'verb' || r.aspect !== 'impf' || r.src !== 'bw' || r.five || r.femPl || r.nu !== 's') continue;
    const is3f = r.p === 3 && r.g === 'f', is2m = r.p === 2 && r.g === 'm';
    if (!is3f && !is2m) continue;
    const twin = is3f ? { p: 2, g: 'm' } : { p: 3, g: 'f' };
    if (!all.some(x => x.voc === r.voc && x.cat === r.cat && x.p === twin.p && x.g === twin.g)) all.push({ ...r, ...twin, rank: r.rank + 0.5 });
  }
  // A whole word that starts with و/ف (وَشِيمَة "malice") is rarer than wa-/fa- + a word (وَ+شِيمَة "trait").
  if (all.some(r => r.conj && r.src !== 'guess' && (r.pos === 'noun' || r.pos === 'verb'))) {
    for (const r of all) if (!r.conj && r.src === 'bw' && /^[وف]/.test(stripMarks(r.voc || ''))) r.pen = (r.pen || 0) + 0.6;
  }
  // Drop Buckwalter function-word readings the lexicon covers better.
  const lexKeys = new Set(lex.map(r => (r.conj || '') + (r.prep || '') + r.lex.key + (r.pron?.key || '')));
  return all.filter(r => !(r.src === 'bw' && r.pos === 'part' && lexKeys.size && lex.some(l => l.conj === r.conj)));
}

export const ENGLISH_PGN = (p, g, n) => {
  if (p === 1) return n === 's' ? 'I' : 'we';
  if (p === 2) return n === 's' ? 'you' : 'you (pl.)';
  if (n === 's') return g === 'f' ? 'she' : 'he';
  return n === 'd' ? 'they (two)' : 'they';
};
