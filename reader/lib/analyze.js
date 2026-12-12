// Orchestrates the reader: text → tokens → readings → iʿrāb parse → expected endings and checks.
// Pure (no DOM); the same code runs in the browser and in Node tests.

import { cleanInput, tokenize, hasAnyMark } from './arabic.js';
import { readingsFor } from './morph.js';
import { parse, ROLES, partRole } from './syntax.js';
import { expectedNoun, expectedVerb, compare, CASE_AR, CASE_EN, MOOD_AR, MOOD_EN } from './endings.js';

const NOUN_OF = { raf: 'رفعه', nasb: 'نصبه', jarr: 'جره', jazm: 'جزمه' };
const MAHALL_AR = { raf: 'في محل رفع', nasb: 'في محل نصب', jarr: 'في محل جر', jazm: 'في محل جزم' };
const HIDDEN = { '3ms': 'هو', '3fs': 'هي', '2ms': 'أنت', '2fs': 'أنتِ', '1ms': 'أنا', '1mp': 'نحن', '1fs': 'أنا', '1fp': 'نحن' };

/** Splits text into sentence chunks of words with their boundaries. */
export function prepare(text) {
  const clean = cleanInput(text);
  const toks = tokenize(clean);
  const chunks = [];
  let cur = [], pending = null;
  const flush = () => { if (cur.length) chunks.push(cur); cur = []; };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.type === 'word') {
      cur.push({ surface: t.text, start: t.start, end: t.end, boundary: cur.length ? pending : null, readings: null });
      pending = null;
    } else if (t.type === 'break') {
      if (cur.length) cur[cur.length - 1].pausal = true;
      if (t.kind === 'punct') { flush(); pending = null; } else pending = pending === 'line' ? 'line' : t.kind;
    } else if (t.type === 'comma') pending = pending || 'comma';
  }
  if (cur.length) cur[cur.length - 1].pausal = true;
  flush();
  return { clean, chunks };
}

function perfBuilt(r) {
  const v = r.voc || '';
  if (r.nu === 'p' && r.p === 3 && r.g === 'm') return 'على الضم لاتصاله بواو الجماعة';
  if (r.p !== 3 || (r.g === 'f' && r.nu === 'p')) return 'على السكون لاتصاله بضمير رفع متحرك';
  if (/[ىا]$/.test(v.replace(/[ً-ْ]/g, '')) && r.nu === 's' && r.g === 'm') return 'على الفتح المقدّر على الألف';
  return 'على الفتح';
}

function impvBuilt(r) {
  if (r.nu !== 's' || r.g === 'f') return r.g === 'f' && r.nu === 'p' ? 'على السكون لاتصاله بنون النسوة' : 'على حذف النون';
  if (r.vstem === 'def-short') return 'على حذف حرف العلة';
  return 'على السكون';
}

function subjectNote(nodes, j) {
  const n = nodes[j], r = n.r;
  if (r.kana) {
    if (nodes.some(x => x.role === 'ismKana' && x.gov === j)) return null;
    const h = HIDDEN[`${r.p}${r.g}${r.nu}`] || (r.p === 2 ? 'أنت' : 'هو');
    return r.aspect === 'perf' && (r.p !== 3 || r.nu !== 's') ? 'والضمير المتصل في محل رفع اسمه' : `واسمه ضمير مستتر تقديره «${h}»`;
  }
  if (nodes.some(x => (x.role === 'fail' || x.role === 'naib' || x.role === 'ismKana') && x.gov === j)) return null;
  const k = `${r.p}${r.g}${r.nu}`;
  const label = r.voice === 'pass' ? 'نائب الفاعل' : 'الفاعل';
  if (r.aspect === 'perf' && (r.p !== 3 || r.nu !== 's')) {
    const what = r.nu === 'p' && r.p === 3 && r.g === 'm' ? 'واو الجماعة' : r.nu === 'd' && r.p === 3 ? 'ألف الاثنين' : r.p === 3 && r.g === 'f' && r.nu === 'p' ? 'نون النسوة' : r.p === 1 && r.nu === 'p' ? '«نا»' : 'تاء الفاعل';
    return `و${what} ضمير متصل مبني في محل رفع ${label}`;
  }
  if ((r.aspect === 'impf' || r.aspect === 'impv') && r.five) {
    const what = r.nu === 'p' ? 'واو الجماعة' : r.nu === 'd' ? 'ألف الاثنين' : 'ياء المخاطبة';
    return `و${what} ضمير متصل مبني في محل رفع ${label}`;
  }
  if (r.femPl) return `ونون النسوة ضمير متصل مبني في محل رفع ${label}`;
  const h = HIDDEN[k] || (r.p === 2 ? 'أنت' : r.p === 1 ? 'أنا' : 'هو');
  return `و${label} ضمير مستتر تقديره «${h}»`;
}

function pronNote(n) {
  const p = n.r.pron;
  if (!p) return null;
  if (p.rel) return `و«${p.key}» اسم موصول مبني في محل جر بحرف الجر، والجملة بعده صلة الموصول لا محل لها`;
  const name = p.key === 'ي' ? 'الياء' : p.key === 'ه' ? 'الهاء' : p.key === 'ك' ? 'الكاف' : p.key === 'نا' ? '«نا»' : p.key === 'ني' ? 'الياء' : `«${p.key}»`;
  if (n.r.pos === 'verb') return `و${name} ضمير متصل مبني في محل نصب مفعول به`;
  if (n.part === 'prep') return `و${name} ضمير متصل مبني في محل جر بحرف الجر`;
  if (n.part === 'inna') return `و${name} ضمير متصل مبني في محل نصب اسم ${n.r.lex?.ar || 'إنّ'}`;
  return `و${name} ضمير متصل مبني في محل جر مضاف إليه`;
}

/** The full iʿrāb of one parsed word, in Arabic and English. */
export function describe(nodes, j, opts = {}) {
  const n = nodes[j], r = n.r;
  const parts = [];
  let en = '';
  let exp = null, cmp = null;
  if (r.conj) parts.push(r.conj === 'ف' ? 'الفاء حرف عطف/استئناف' : 'الواو حرف عطف/استئناف');
  if (r.prep && n.role !== 'particle') parts.push(`${r.prep === 'ب' ? 'الباء' : r.prep === 'ل' ? 'اللام' : 'الكاف'} حرف جر`);
  if (r.pos === 'verb') {
    if (r.aspect === 'perf') { parts.push(`فعل ماض${r.voice === 'pass' ? ' مبني للمجهول' : ''} مبني ${perfBuilt(r)}`); en = 'perfect verb (fixed ending)'; }
    else if (r.aspect === 'impv') { parts.push(`فعل أمر مبني ${impvBuilt(r)}`); en = 'imperative (fixed ending)'; }
    else {
      exp = expectedVerb(r, n.mood);
      const m = n.mood || 'raf';
      if (exp && exp.by === 'mabni') parts.push(`فعل مضارع ${exp.signAr}${n.mood !== 'raf' ? ' ' + MAHALL_AR[n.mood] : ''}`);
      else parts.push(`فعل مضارع${r.voice === 'pass' ? ' مبني للمجهول' : ''} ${MOOD_AR[m]}${n.note ? ' (' + n.note + ')' : ''} وعلامة ${NOUN_OF[m]} ${exp ? exp.signAr : ''}`.trim());
      en = `imperfect verb, ${MOOD_EN[m]}`;
      cmp = compare(r, exp, { pausal: n.pausal });
    }
    if (n.mahall && r.aspect === 'perf') parts.push(MAHALL_AR[n.mahall] + (n.note ? ' ' + n.note : ''));
    const sn = subjectNote(nodes, j);
    if (sn) parts.push(sn);
    if (r.pron) parts.push(pronNote(n));
    if (n.clauseRole) parts.push('والجملة ' + n.clauseRole);
  } else if (n.role === 'particle') {
    const t = n.part || r.lex?.t;
    const [ar, e] = partRole(t);
    parts.push(`${r.lex?.ar || r.voc || r.surface}: ${ar} مبني`);
    en = e;
    if (r.pron) parts.push(pronNote(n));
    if (n.clauseRole) parts.push(n.clauseRole);
  } else {
    let [roleAr, roleEn] = ROLES[n.role] || ROLES.unknown;
    if ((n.role === 'ismInna' || n.role === 'khabarInna') && nodes[n.gov]?.r?.lex?.ar) roleAr = roleAr.replace('إنّ', nodes[n.gov].r.lex.ar.replace(/^[بل]ِ/, ''));
    if ((n.role === 'ismKana' || n.role === 'khabarKana') && nodes[n.gov]?.r?.lemma) roleAr = roleAr.replace('كان', nodes[n.gov].r.lemma.replace(/[\u064B-\u0652]/g, ''));
    const cas = n.cas || n.mahall;
    if (n.mahall || r.pos === 'pron' || r.pos === 'dem' || r.pos === 'rel') {
      const kind = r.pos === 'pron' ? 'ضمير منفصل' : r.pos === 'dem' ? 'اسم إشارة' : r.pos === 'rel' ? 'اسم موصول' : 'اسم';
      parts.push(`${kind} مبني ${cas ? MAHALL_AR[cas] + ' ' : ''}${roleAr}`);
    } else if (cas) {
      exp = expectedNoun(r, cas, { isMudaf: n.isMudaf });
      const sign = exp ? (exp.visible ? exp.signAr + (exp.by === 'vowel' ? ' الظاهرة' : '') : exp.signAr) : '';
      parts.push(`${roleAr} ${CASE_AR[cas]} وعلامة ${NOUN_OF[cas]} ${sign}${exp?.note ? ' (' + exp.note + ')' : ''}`);
      cmp = compare(r, exp, { pausal: n.pausal });
      if (cmp && !cmp.ok && n.isMudaf && cmp.tanweenOnly) cmp.msg = 'a muḍāf takes no tanwīn';
      if (n.isMudaf && /[UAI]/.test(writtenTanween(r))) cmp = { ok: false, wrote: 'tanwīn', want: 'no tanwīn (the word is a muḍāf)' };
    } else parts.push(roleAr);
    if (n.isMudaf) parts.push('وهو مضاف');
    if (r.pron) parts.push(pronNote(n));
    if (n.clauseRole) parts.push(n.clauseRole);
    if (n.note) parts.push('(' + n.note + ')');
    en = `${roleEn}${cas ? ', ' + CASE_EN[cas] : ''}`;
  }
  return { ar: parts.filter(Boolean).join('، '), en, expected: exp, check: cmp };
}

function writtenTanween(r) {
  const m = r.surface.match(/[ً-ٍ]/);
  return m ? { 'ً': 'A', 'ٌ': 'U', 'ٍ': 'I' }[m[0]] : '';
}

/**
 * Analyzes text. opts.check: the writer's endings are to be checked, so they get little say in the parse.
 * Returns { clean, sentences: [{ words: [{ surface, reading, role, iarab, en, check, alternatives }] }] }.
 */
export function analyzeText(text, opts = {}) {
  const { clean, chunks } = prepare(text);
  const sentences = [];
  for (const ws of chunks) {
    for (const w of ws) w.readings = readingsFor(w.surface).slice(0, 14);
    const vowelled = ws.filter(w => hasAnyMark(w.surface)).length / ws.length;
    const res = parse(ws, { check: !!opts.check });
    const nodes = res.nodes.map((n, j) => ({ ...n, pausal: ws[j].pausal }));
    const words = nodes.map((n, j) => {
      const d = describe(nodes, j, opts);
      return {
        surface: ws[j].surface, start: ws[j].start, end: ws[j].end, reading: n.r, role: n.role, part: n.part, cas: n.cas, mood: n.mood,
        mahall: n.mahall, gov: n.gov, isMudaf: !!n.isMudaf, iarab: d.ar, en: d.en, expected: d.expected, check: d.check,
        readings: ws[j].readings,
      };
    });
    sentences.push({ words, score: res.score, vowelled });
  }
  return { clean, sentences };
}
