// Expected case and mood endings, and what the writer actually wrote.
// Given a reading (morph.js) and the case or mood the parser assigned (syntax.js), says which ending is
// required, how a grammar book would describe it, and whether the written word has it.

import { letters, vowelOf } from './arabic.js';

export const CASE_AR = { raf: 'مرفوع', nasb: 'منصوب', jarr: 'مجرور', jazm: 'مجزوم' };
export const CASE_EN = { raf: 'nominative (marfūʿ)', nasb: 'accusative (manṣūb)', jarr: 'genitive (majrūr)', jazm: 'jussive (majzūm)' };
export const MOOD_AR = { raf: 'مرفوع', nasb: 'منصوب', jazm: 'مجزوم' };
export const MOOD_EN = { raf: 'indicative (marfūʿ)', nasb: 'subjunctive (manṣūb)', jazm: 'jussive (majzūm)' };

const SIGN = {
  u: ['الضمة', 'ḍamma'], a: ['الفتحة', 'fatḥa'], i: ['الكسرة', 'kasra'], o: ['السكون', 'sukūn'],
  U: ['تنوين الضم', 'tanwīn -un'], A: ['تنوين الفتح', 'tanwīn -an'], I: ['تنوين الكسر', 'tanwīn -in'],
};

/** The vowel written in the case/mood slot of a reading's surface word, or '' if none. */
export function writtenVowel(r) {
  const slot = r.pos === 'verb' ? r.moodSlot : r.caseSlot;
  if (slot == null || slot < 0) return '';
  const L = letters(r.surface);
  let v = L[slot] ? vowelOf(L[slot].marks) : '';
  // tanwīn fatḥ is often written on the alif after the letter (كتاباً / كتابًا)
  if (!v && r.lettersCase === 'acc' && L[slot + 1]) v = vowelOf(L[slot + 1].marks);
  if (r.lettersCase === 'acc' && (v === 'a' || !v)) v = v === 'a' ? 'A' : v;
  return v;
}

const isDef = (r, ctx) => !!(r.art || r.pron || r.def || ctx?.isMudaf || r.construct);

/**
 * What ending the assigned case needs on this reading.
 * Returns { visible: bool, ok: [vowel codes accepted], signAr, signEn, by: 'vowel'|'letter'|'estimated'|'mabni', note }.
 */
export function expectedNoun(r, cas, ctx = {}) {
  if (!cas) return null;
  const def = isDef(r, ctx);
  const cls = r.nclass || 'trip';
  const res = (ok, signKey, extra = {}) => ({ visible: true, by: 'vowel', ok, signAr: SIGN[signKey][0], signEn: SIGN[signKey][1], ...extra });
  if (r.pron?.key === 'ي' && r.pron && !r.construct && cls !== 'smp' && cls !== 'du') {
    return { visible: false, by: 'estimated', ok: [], signAr: 'مقدّرة على ما قبل ياء المتكلم', signEn: 'not shown (hidden by the -ī "my")' };
  }
  if (cls === 'smp') {
    const L = cas === 'raf' ? 'و' : 'ي';
    return { visible: true, by: 'letter', letter: L, ok: [], signAr: cas === 'raf' ? 'الواو' : 'الياء', signEn: cas === 'raf' ? 'the letter و (-ūna)' : 'the letter ي (-īna)', need: cas === 'raf' ? 'nom' : 'accgen', note: 'جمع مذكر سالم' };
  }
  if (cls === 'du') {
    return { visible: true, by: 'letter', letter: cas === 'raf' ? 'ا' : 'ي', ok: [], signAr: cas === 'raf' ? 'الألف' : 'الياء', signEn: cas === 'raf' ? 'the letter ا (-āni)' : 'the letter ي (-ayni)', need: cas === 'raf' ? 'nom' : 'accgen', note: 'مثنى' };
  }
  if (cls === 'five') {
    const L = { raf: 'و', nasb: 'ا', jarr: 'ي' }[cas];
    return { visible: true, by: 'letter', letter: L, ok: [], signAr: { raf: 'الواو', nasb: 'الألف', jarr: 'الياء' }[cas], signEn: `the letter ${L}`, note: 'من الأسماء الخمسة' };
  }
  if (cls === 'maqsur') {
    return { visible: false, by: 'estimated', ok: [], signAr: `${SIGN[{ raf: 'u', nasb: 'a', jarr: 'i' }[cas]][0]} المقدّرة على الألف للتعذّر`, signEn: 'not shown (word ends in a long ā)' };
  }
  if (cls === 'manqus') {
    if (cas === 'nasb') return res(def ? ['a'] : ['A'], def ? 'a' : 'A', { note: 'الفتحة ظاهرة على الياء' });
    return { visible: false, by: 'estimated', ok: def ? [] : ['I'], signAr: `${SIGN[cas === 'raf' ? 'u' : 'i'][0]} المقدّرة على الياء للثقل`, signEn: 'not shown (word ends in -ī)' };
  }
  if (cls === 'sfp') {
    if (cas === 'raf') return res(def ? ['u'] : ['U'], def ? 'u' : 'U');
    return res(def ? ['i'] : ['I'], def ? 'i' : 'I', cas === 'nasb' ? { signAr: 'الكسرة نيابةً عن الفتحة', note: 'جمع مؤنث سالم' } : {});
  }
  if (cls === 'dip' && !def) {
    if (cas === 'raf') return res(['u'], 'u');
    if (cas === 'nasb') return res(['a'], 'a');
    return res(['a'], 'a', { signAr: 'الفتحة نيابةً عن الكسرة', signEn: 'fatḥa in place of kasra', note: 'ممنوع من الصرف' });
  }
  const v = { raf: 'u', nasb: 'a', jarr: 'i' }[cas];
  const key = def ? v : v.toUpperCase();
  return res([key], key);
}

/** Expected mood ending for an imperfect verb reading. */
export function expectedVerb(r, mood) {
  if (r.aspect !== 'impf' || !mood) return null;
  if (r.femPl) return { visible: false, by: 'mabni', ok: [], signAr: 'مبني على السكون لاتصاله بنون النسوة', signEn: 'fixed (ends in -na, feminine plural)' };
  if (r.energetic) return { visible: false, by: 'mabni', ok: [], signAr: 'مبني على الفتح لاتصاله بنون التوكيد', signEn: 'fixed (energetic -anna)' };
  if (r.five) {
    const hasN = r.five.startsWith('n');
    if (mood === 'raf') return { visible: true, by: 'letter', needN: true, ok: [], signAr: 'ثبوت النون', signEn: 'keeps the final ن', hasN, note: 'من الأفعال الخمسة' };
    return { visible: true, by: 'letter', needN: false, ok: [], signAr: 'حذف النون', signEn: 'drops the final ن', hasN, note: 'من الأفعال الخمسة' };
  }
  const st = r.vstem;
  const weakEnd = /[ويى]$/.test(r.surface.replace(/[ً-ْٰ]/g, ''));
  if (mood === 'jazm') {
    if (st === 'def-short') return { visible: true, by: 'letter', ok: [], signAr: 'حذف حرف العلة', signEn: 'drops the final weak letter', shape: 'ok' };
    if (st === 'def' || (weakEnd && st !== 'C' && st !== 'V' && /ي$|و$|ى$/.test(r.stemVoc ? r.stemVoc.replace(/[ً-ْ]/g, '') : ''))) {
      return { visible: true, by: 'letter', ok: [], signAr: 'حذف حرف العلة', signEn: 'drops the final weak letter', shape: 'bad', fix: 'drop the final weak letter' };
    }
    if (st === 'V') return { visible: true, by: 'letter', ok: [], signAr: 'السكون (ويُحذف حرف العلة من الوسط لالتقاء الساكنين)', signEn: 'sukūn, and the middle long vowel drops (يَقُلْ not يَقُولْ)', shape: 'bad', fix: 'shorten the middle vowel' };
    return { visible: true, by: 'vowel', ok: st === 'C' && /ّ/.test(r.stemVoc || '') ? ['o', 'a', 'i'] : ['o'], signAr: SIGN.o[0], signEn: SIGN.o[1], shape: 'ok' };
  }
  if (st === 'C' || st === 'def-short') {
    return { visible: true, by: 'letter', ok: [], signAr: mood === 'raf' ? 'الضمة' : 'الفتحة', signEn: mood === 'raf' ? 'ḍamma on the full stem' : 'fatḥa on the full stem', shape: 'bad', fix: 'use the full stem (this short form is only for the jussive)' };
  }
  if (st === 'def') {
    if (mood === 'raf') return { visible: false, by: 'estimated', ok: [], signAr: 'الضمة المقدّرة على حرف العلة', signEn: 'not shown (ends in a weak letter)' };
    const alif = /[ىا]$/.test((r.stemVoc || '').replace(/[ً-ْ]/g, ''));
    return alif
      ? { visible: false, by: 'estimated', ok: [], signAr: 'الفتحة المقدّرة على الألف', signEn: 'not shown (ends in -ā)' }
      : { visible: true, by: 'vowel', ok: ['a'], signAr: 'الفتحة الظاهرة على حرف العلة', signEn: 'fatḥa on the final و / ي' };
  }
  const v = mood === 'raf' ? 'u' : 'a';
  return { visible: true, by: 'vowel', ok: [v], signAr: SIGN[v][0], signEn: SIGN[v][1] };
}

/**
 * Compares what is written with what is needed. Returns null when nothing can be checked,
 * or { ok: bool, wrote, want, msgAr, msgEn }.
 */
export function compare(r, exp, { pausal = false } = {}) {
  if (!exp || !exp.visible) return null;
  if (exp.by === 'letter') {
    if (exp.need && r.lettersCase) {
      const ok = exp.need === r.lettersCase || (exp.need === 'accgen' && r.lettersCase === 'acc');
      return { ok, want: exp.signEn, wrote: r.lettersCase === 'nom' ? 'the nominative form' : 'the accusative/genitive form' };
    }
    if (exp.letter && r.nclass === 'five') {
      const last = r.surface.replace(/[ً-ْٰ]/g, '').slice(-1 - (r.pron ? r.pron.key.length : 0)).slice(0, 1);
      if (!/[ايو]/.test(last)) return null;
      return { ok: last === exp.letter, want: exp.signEn, wrote: `the letter ${last}` };
    }
    if (exp.needN != null) return { ok: exp.needN === exp.hasN, want: exp.signEn, wrote: exp.hasN ? 'kept the ن' : 'dropped the ن' };
    if (exp.shape) return exp.shape === 'ok' ? { ok: true } : { ok: false, want: exp.fix, wrote: 'the wrong stem shape' };
    return null;
  }
  const w = writtenVowel(r);
  if (!w) return null;
  if (pausal && w === 'o') return { ok: true, pausal: true };
  // at the end of a line, verse drops tanwīn in the rhyme (بَقاءُ for بَقاءٌ): the case vowel is what counts
  if (pausal && exp.ok.some(x => x.toLowerCase() === w.toLowerCase())) return { ok: true, pausal: true };
  // a written tanwīn where none is allowed, or the reverse, is a definiteness slip, not a case slip
  const ok = exp.ok.includes(w);
  const sameCase = exp.ok.some(x => x.toLowerCase() === w.toLowerCase());
  return { ok, wrote: SIGN[w]?.[1] || w, want: exp.signEn, tanweenOnly: !ok && sameCase };
}
