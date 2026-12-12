// Closed-class words for the iʿrāb parser: particles, pronouns, demonstratives, relatives and the
// verbs that govern in special ways (kāna and its sisters, ẓanna and its sisters, kāda and its sisters).
// Buckwalter's lexicon has most of these words, but not what they do to the words after them,
// which is what case and mood depend on. Keys are unvowelled and hamza-folded (engine.norm).

import { norm } from '../../engine.js';

// t: type. gov: what it does to what follows.
//   prep        → the next noun is majrūr
//   inna        → next noun manṣūb (its ism), khabar marfūʿ
//   jazm        → next imperfect verb majzūm
//   jazm2       → conditional: two verbs majzūm (fiʿl al-sharṭ, jawāb)
//   nasb        → next imperfect verb manṣūb
//   neg         → no government (mā + perfect, lā + imperfect)
//   cond        → conditional with no government (idhā, law)
//   voc         → next noun is munādā
//   excep       → next noun is mustathnā
//   conj        → coordinating conjunction: next word takes the case of what it joins
//   q           → interrogative
//   verbOnly    → must be followed by a verb (qad, sawfa)
const W = [];
const add = (forms, e) => {
  for (const f of forms.split(' ')) W.push([f, e]);
};

// ---- Prepositions (ḥurūf al-jarr) ----
add('من', { t: 'prep', ar: 'مِنْ', en: 'from, of', alt: ['rel', 'cond', 'q'] });
add('الى', { t: 'prep', ar: 'إِلَى', en: 'to, toward' });
add('عن', { t: 'prep', ar: 'عَنْ', en: 'from, about' });
// a preposition merged with مَن / ما: عَمَّنْ = عن + مَن
add('عمن', { t: 'prep', ar: 'عَمَّنْ', en: 'from/about whom', relObj: 'مَن' });
add('عما', { t: 'prep', ar: 'عَمَّا', en: 'from/about what', relObj: 'ما' });
add('ممن', { t: 'prep', ar: 'مِمَّنْ', en: 'from/of whom', relObj: 'مَن' });
add('مما', { t: 'prep', ar: 'مِمَّا', en: 'from/of what', relObj: 'ما' });
// ذو / ذا / ذي "possessor of" (one of the five nouns)
add('ذو', { t: 'dhu', ar: 'ذُو', en: 'possessor of, having', caseL: 'nom' });
add('ذا', { t: 'dhu', ar: 'ذَا', en: 'possessor of, having', caseL: 'acc' });
add('ذي', { t: 'dhu', ar: 'ذِي', en: 'possessor of, having', caseL: 'gen' });
add('علي', { t: 'prep', ar: 'عَلَى', en: 'on, upon, against' });
add('في', { t: 'prep', ar: 'فِي', en: 'in' });
add('منذ مذ', { t: 'prep', ar: 'مُنْذُ', en: 'since' });
add('رب', { t: 'prep', ar: 'رُبَّ', en: 'many a' });
add('حتي', { t: 'prep', ar: 'حَتَّى', en: 'until, even', alt: ['nasb', 'conj'] });
add('لدي', { t: 'zarf', ar: 'لَدَى', en: 'with, at' });

// ---- Inna and her sisters ----
add('ان', { t: 'inna', ar: 'إِنَّ', en: 'indeed', alt: ['nasb', 'jazm2'] }); // إِنَّ / أَنَّ / أَنْ / إِنْ: decided by vowels and context
add('انما', { t: 'kaffa', ar: 'إِنَّمَا', en: 'only, rather' });
add('كان', { t: 'inna', ar: 'كَأَنَّ', en: 'as if', only: 'كأن', alt: [] });
add('كانما', { t: 'kaffa', ar: 'كَأَنَّمَا', en: 'as though' });
add('لكن', { t: 'inna', ar: 'لَكِنَّ', en: 'but', alt: ['conj'] });
add('ليت', { t: 'inna', ar: 'لَيْتَ', en: 'if only, would that' });
add('لعل', { t: 'inna', ar: 'لَعَلَّ', en: 'perhaps' });
add('لان', { t: 'inna', ar: 'لِأَنَّ', en: 'because' });

// ---- Particles that make the imperfect jussive ----
add('لم', { t: 'jazm', ar: 'لَمْ', en: 'did not', neg: true, past: true });
add('لما', { t: 'jazm', ar: 'لَمَّا', en: 'not yet', neg: true, alt: ['cond'] });
add('ان', { t: 'jazm2', ar: 'إِنْ', en: 'if' });
add('مهما', { t: 'jazm2', ar: 'مَهْمَا', en: 'whatever' });
add('متي', { t: 'jazm2', ar: 'مَتَى', en: 'whenever', alt: ['q'] });
add('اينما', { t: 'jazm2', ar: 'أَيْنَمَا', en: 'wherever' });
add('حيثما', { t: 'jazm2', ar: 'حَيْثُمَا', en: 'wherever' });
add('كيفما', { t: 'jazm2', ar: 'كَيْفَمَا', en: 'however' });
add('اذما', { t: 'jazm2', ar: 'إِذْمَا', en: 'if' });
add('اني', { t: 'jazm2', ar: 'أَنَّى', en: 'wherever, how', alt: ['q'] });

// ---- Particles that make the imperfect subjunctive ----
add('ان', { t: 'nasb', ar: 'أَنْ', en: 'to, that' });
add('لن', { t: 'nasb', ar: 'لَنْ', en: 'will not', neg: true, fut: true });
add('كي لكي', { t: 'nasb', ar: 'كَيْ', en: 'so that' });
add('اذن اذا', { t: 'nasb', ar: 'إِذَنْ', en: 'then, in that case', weak: true });
add('لئلا', { t: 'nasb', ar: 'لِئَلَّا', en: 'so that not', neg: true });
add('الا', { t: 'excep', ar: 'إِلَّا', en: 'except', alt: ['nasbNeg'] }); // أَلَّا = أن + لا

// ---- Negation, emphasis and time particles with no government ----
add('ما', { t: 'neg', ar: 'مَا', en: 'not', alt: ['rel', 'q', 'cond'] });
add('لا', { t: 'neg', ar: 'لَا', en: 'not, no', alt: ['jazm', 'nafiyaJins'] });
add('لات', { t: 'neg', ar: 'لَاتَ', en: 'not (the time)' });
add('قد', { t: 'verbOnly', ar: 'قَدْ', en: 'already; may' });
add('لقد', { t: 'verbOnly', ar: 'لَقَدْ', en: 'indeed already' });
add('سوف', { t: 'verbOnly', ar: 'سَوْفَ', en: 'will', fut: true });
add('اجل نعم بلي كلا', { t: 'answer', ar: '', en: 'yes / no' });
add('هل', { t: 'q', ar: 'هَلْ', en: 'is it that…?' });
add('ماذا', { t: 'q', ar: 'مَاذَا', en: 'what' });
add('لماذا', { t: 'q', ar: 'لِمَاذَا', en: 'why' });
add('كيف', { t: 'q', ar: 'كَيْفَ', en: 'how' });
add('اين', { t: 'q', ar: 'أَيْنَ', en: 'where' });
add('كم', { t: 'q', ar: 'كَمْ', en: 'how many' });

// ---- Conditionals with no government, and other sentence openers ----
add('اذا', { t: 'cond', ar: 'إِذَا', en: 'when, if', zarf: true });
add('لو', { t: 'cond', ar: 'لَوْ', en: 'if (counterfactual)' });
add('لولا', { t: 'lawla', ar: 'لَوْلَا', en: 'if not for' });
add('كلما', { t: 'cond', ar: 'كُلَّمَا', en: 'whenever', zarf: true });
add('اما', { t: 'amma', ar: 'أَمَّا', en: 'as for' });
add('اذ', { t: 'zarfMabni', ar: 'إِذْ', en: 'when, since' });
add('حيث', { t: 'zarfMabni', ar: 'حَيْثُ', en: 'where' });

// ---- Conjunctions (written apart) ----
add('ثم', { t: 'conj', ar: 'ثُمَّ', en: 'then' });
add('او', { t: 'conj', ar: 'أَوْ', en: 'or' });
add('ام', { t: 'conj', ar: 'أَمْ', en: 'or (in questions)' });
add('بل', { t: 'conj', ar: 'بَلْ', en: 'rather, but' });

// ---- Vocative ----
add('يا', { t: 'voc', ar: 'يَا', en: 'O' });
add('ايها', { t: 'vocAyy', ar: 'أَيُّهَا', en: 'O (you)' });
add('ايتها', { t: 'vocAyy', ar: 'أَيَّتُهَا', en: 'O (you, f.)' });

// ---- Exception words that are nouns ----
add('سوا', { t: 'excepNoun', ar: 'سِوَا', en: 'other than, except', withPron: true });
add('غير', { t: 'excepNoun', ar: 'غَيْر', en: 'other than, not' });
add('سوي', { t: 'excepNoun', ar: 'سِوَى', en: 'other than, except' });
add('عدا خلا حاشا', { t: 'excep', ar: 'عَدَا', en: 'except' });

// ---- Personal pronouns (detached): mabnī, in the place of raf' ----
const PRON = [
  ['انا', 'أَنَا', 1, 'm', 's', 'I'], ['نحن', 'نَحْنُ', 1, 'm', 'p', 'we'],
  ['انت', 'أَنْتَ', 2, 'm', 's', 'you'], ['انتما', 'أَنْتُمَا', 2, 'm', 'd', 'you two'],
  ['انتم', 'أَنْتُمْ', 2, 'm', 'p', 'you'], ['انتن', 'أَنْتُنَّ', 2, 'f', 'p', 'you (f.)'],
  ['هو', 'هُوَ', 3, 'm', 's', 'he, it'], ['هي', 'هِيَ', 3, 'f', 's', 'she, it'],
  ['هما', 'هُمَا', 3, 'm', 'd', 'they two'], ['هم', 'هُمْ', 3, 'm', 'p', 'they'], ['هن', 'هُنَّ', 3, 'f', 'p', 'they (f.)'],
];
for (const [k, ar, p, g, n, en] of PRON) add(k, { t: 'pron', ar, en, p, g, n });

// ---- Demonstratives: mabnī except the duals ----
const DEM = [
  ['هذا', 'هَذَا', 'm', 's', 'this'], ['هذه', 'هَذِهِ', 'f', 's', 'this'], ['ذلك', 'ذَلِكَ', 'm', 's', 'that'],
  ['تلك', 'تِلْكَ', 'f', 's', 'that'], ['هؤلاء', 'هَؤُلَاءِ', 'm', 'p', 'these'], ['أولاء', 'أُولَاءِ', 'm', 'p', 'these'],
  ['أولئك', 'أُولَئِكَ', 'm', 'p', 'those'], ['ذا', 'ذَا', 'm', 's', 'this'], ['ذاك', 'ذَاكَ', 'm', 's', 'that'],
  ['هذان', 'هَذَانِ', 'm', 'd', 'these two', 'nom'], ['هذين', 'هَذَيْنِ', 'm', 'd', 'these two', 'accgen'],
  ['هاتان', 'هَاتَانِ', 'f', 'd', 'these two', 'nom'], ['هاتين', 'هَاتَيْنِ', 'f', 'd', 'these two', 'accgen'],
  ['ذانك', 'ذَانِكَ', 'm', 'd', 'those two', 'nom'],
];
for (const [k, ar, g, n, en, caseForm] of DEM) add(k, { t: 'dem', ar, en, g, n, caseForm });
add('هنا', { t: 'zarfMabni', ar: 'هُنَا', en: 'here' });
add('هناك هنالك', { t: 'zarfMabni', ar: 'هُنَاكَ', en: 'there' });

// ---- Relative pronouns ----
const REL = [
  ['الذي', 'الَّذِي', 'm', 's', 'who, which'], ['التي', 'الَّتِي', 'f', 's', 'who, which'],
  ['الذين', 'الَّذِينَ', 'm', 'p', 'who'], ['اللاتي اللائي اللواتي', 'اللَّاتِي', 'f', 'p', 'who'],
  ['اللذان', 'اللَّذَانِ', 'm', 'd', 'who (two)', 'nom'], ['اللذين', 'اللَّذَيْنِ', 'm', 'd', 'who (two)', 'accgen'],
  ['اللتان', 'اللَّتَانِ', 'f', 'd', 'who (two)', 'nom'], ['اللتين', 'اللَّتَيْنِ', 'f', 'd', 'who (two)', 'accgen'],
];
for (const [k, ar, g, n, en, caseForm] of REL) add(k, { t: 'rel', ar, en, g, n, caseForm });

const nset = a => new Set(a.map(norm));

// ---- Verbs that govern specially, keyed by the perfect 3ms (the lemma, unvowelled) ----
// kāna and her sisters: ism marfūʿ, khabar manṣūb.
export const KANA = nset(['كان', 'اصبح', 'اضحي', 'امسي', 'ظل', 'بات', 'صار', 'ليس', 'زال', 'برح', 'فتئ', 'انفك', 'دام']);
// mā zāla etc. need a negation before them; they appear in KANA anyway.
// kāda and her sisters: the khabar is an imperfect verb.
export const KADA = nset(['كاد', 'اوشك', 'عسي', 'كرب', 'شرع', 'اخذ', 'بدا', 'طفق', 'جعل']);
// ẓanna and her sisters: two objects, originally mubtadaʾ and khabar.
export const ZANNA = nset(['ظن', 'حسب', 'خال', 'زعم', 'علم', 'راي', 'وجد', 'جعل', 'اتخذ', 'صير', 'عد', 'الفي']);
// Verbs that take two objects that were never mubtadaʾ and khabar (aʿṭā type).
export const ATA = nset(['اعطي', 'منح', 'سال', 'كسا', 'البس', 'علم', 'ارشد']);

// ---- Nouns that are ẓarf (adverbial) when manṣūb, or always take a muḍāf ilayhi ----
export const ZARF = nset([
  'بعد', 'قبل', 'عند', 'فوق', 'تحت', 'امام', 'خلف', 'وراء', 'بين', 'حين', 'يوم', 'مع', 'لدن', 'حول',
  'دون', 'قدام', 'ازاء', 'تلقاء', 'وسط', 'شمال', 'يمين', 'ليل', 'نهار', 'صباح', 'مساء', 'غدا', 'امس', 'الان',
  'ساعه', 'لحظه', 'وقت', 'زمن', 'عام', 'شهر', 'اسبوع', 'جانب', 'عقب', 'اثر', 'خلال', 'طوال', 'ابدا', 'دائما',
]);
// Nouns that are always followed by a muḍāf ilayhi (never stand alone in normal prose).
export const ALWAYS_MUDAF = nset(['كل', 'بعض', 'غير', 'سوي', 'مثل', 'عند', 'لدي', 'لدن', 'نحو', 'ذو', 'ذات', 'اولو', 'اولي', 'مع', 'كلا', 'كلتا', 'اي', 'سائر', 'جميع', 'عامه']);

export const LEX = new Map();
for (const [f, e] of W) {
  const k = norm(f);
  if (!LEX.has(k)) LEX.set(k, []);
  LEX.get(k).push({ ...e, key: k });
}

/** Closed-class readings for a bare (proclitic-free) unvowelled key. */
export const lexFor = key => LEX.get(key) || [];

// One-letter proclitics. Buckwalter covers و ف ب ل ك ال and the future س; these are the readings
// the parser cares about.
export const PROCLITIC = {
  'و': { t: 'conj', ar: 'وَ', en: 'and' },
  'ف': { t: 'conj', ar: 'فَ', en: 'so, then' },
  'ب': { t: 'prep', ar: 'بِ', en: 'with, by, in' },
  'ل': { t: 'prep', ar: 'لِ', en: 'for, to' },
  'ك': { t: 'prep', ar: 'كَ', en: 'like' },
  'س': { t: 'fut', ar: 'سَ', en: 'will' },
};
