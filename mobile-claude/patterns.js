// Qamus: noun, adjective and verb patterns (أوزان) for Learn's decode drills.
//
// A pattern only ever gives a tendency ("مَفْعَل is often a place"), never a rule: drills always use real dictionary
// words and their dictionary meanings, and say so when a word departs from its pattern.
//
// Nouns are matched on Hans Wehr's transliteration (maktab, kātib, istiġfār), which carries the vowels the
// unvocalized headword doesn't. Templates write the root consonants as 1, 2, 3; everything else is literal.

const AR_TO_TR = {
  'ب': 'b', 'ت': 't', 'ث': 'ṯ', 'ج': 'j', 'ح': 'ḥ', 'خ': 'ḵ', 'د': 'd', 'ذ': 'ḏ', 'ر': 'r', 'ز': 'z', 'س': 's',
  'ش': 'š', 'ص': 'ṣ', 'ض': 'ḍ', 'ط': 'ṭ', 'ظ': 'ẓ', 'ع': '‘', 'غ': 'ḡ', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l',
  'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w', 'ي': 'y',
};
const WEAK = new Set(['ا', 'أ', 'إ', 'آ', 'ء', 'ؤ', 'ئ', 'و', 'ي', 'ى']);

export const PATTERNS = [
  // ---- Participles: who does it, what it's done to ----
  { id: 'faail', wazn: 'فَاعِل', tr: '1ā2i3', group: 'doer', tendency: 'the one who does it (active participle)', examples: ['كَاتِب writer', 'عَالِم one who knows, scholar'] },
  { id: 'mafuul', wazn: 'مَفْعُول', tr: 'ma12ū3', group: 'done-to', tendency: 'the one or thing it is done to (passive participle)', examples: ['مَكْتُوب written', 'مَعْلُوم known'] },
  { id: 'mufaail-ii', wazn: 'مُفَعِّل', tr: 'mu1a22i3', group: 'doer', tendency: 'one who does the Form II action: often making others do it', examples: ['مُعَلِّم teacher (one who makes others know)'] },
  { id: 'mufaal-ii', wazn: 'مُفَعَّل', tr: 'mu1a22a3', group: 'done-to', tendency: 'what the Form II action is done to', examples: ['مُعَلَّم taught, marked'] },
  { id: 'mufaail-iii', wazn: 'مُفَاعِل', tr: 'mu1ā2i3', group: 'doer', tendency: 'one who does the Form III action with or against someone', examples: ['مُجَاهِد one who strives (against)'] },
  { id: 'mufil-iv', wazn: 'مُفْعِل', tr: 'mu12i3', group: 'doer', tendency: 'one who does the Form IV action', examples: ['مُسْلِم one who submits'] },
  { id: 'mufal-iv', wazn: 'مُفْعَل', tr: 'mu12a3', group: 'done-to', tendency: 'what the Form IV action is done to', examples: ['مُرْسَل one who is sent'] },
  { id: 'muftail-viii', wazn: 'مُفْتَعِل', tr: 'mu1ta2i3', group: 'doer', tendency: 'one who does the Form VIII action (often to or for oneself)', examples: ['مُجْتَهِد one who exerts himself'] },
  { id: 'mustafil-x', wazn: 'مُسْتَفْعِل', tr: 'musta12i3', group: 'doer', tendency: 'one who seeks or considers (Form X)', examples: ['مُسْتَغْفِر one who seeks forgiveness'] },

  // ---- Places, times and tools ----
  { id: 'mafal', wazn: 'مَفْعَل', tr: 'ma12a3', group: 'place', tendency: 'place or time of the action (sometimes the act itself)', examples: ['مَكْتَب desk, office', 'مَدْخَل entrance'] },
  { id: 'mafil', wazn: 'مَفْعِل', tr: 'ma12i3', group: 'place', tendency: 'place or time of the action', examples: ['مَجْلِس place of sitting, council', 'مَسْجِد place of prostration'] },
  { id: 'mafala', wazn: 'مَفْعَلَة', tr: 'ma12a3a', group: 'place', tendency: 'a place where the thing is found or done', examples: ['مَكْتَبَة library, bookshop', 'مَدْرَسَة school'] },
  { id: 'mafila', wazn: 'مَفْعِلَة', tr: 'ma12i3a', group: 'act', tendency: 'the act or state itself (a verbal noun), sometimes a place', examples: ['مَغْفِرَة forgiveness', 'مَعْرِفَة knowledge'] },
  { id: 'mifal', wazn: 'مِفْعَل', tr: 'mi12a3', group: 'tool', tendency: 'a tool or instrument for the action', examples: ['مِنْبَر pulpit (raised seat)', 'مِبْرَد file (tool)'] },
  { id: 'mifaal', wazn: 'مِفْعَال', tr: 'mi12ā3', group: 'tool', tendency: 'a tool, or someone who does it a great deal', examples: ['مِفْتَاح key (tool for opening)'] },
  { id: 'mifala', wazn: 'مِفْعَلَة', tr: 'mi12a3a', group: 'tool', tendency: 'a tool or instrument', examples: ['مِكْنَسَة broom', 'مِطْرَقَة hammer'] },

  // ---- Intensives, qualities, comparatives ----
  { id: 'faaal', wazn: 'فَعَّال', tr: '1a22ā3', group: 'intensive', tendency: 'does it a great deal, often a trade or profession', examples: ['غَفَّار ever-forgiving', 'نَجَّار carpenter'] },
  { id: 'fail', wazn: 'فَعِيل', tr: '1a2ī3', group: 'quality', tendency: 'a lasting quality (adjective); sometimes passive in sense', examples: ['كَبِير big', 'قَتِيل killed'] },
  { id: 'fauul', wazn: 'فَعُول', tr: '1a2ū3', group: 'intensive', tendency: 'has the quality intensely or habitually', examples: ['غَفُور most forgiving', 'صَبُور very patient'] },
  { id: 'afal', wazn: 'أَفْعَل', tr: 'a12a3', group: 'comparative', tendency: 'more / most (comparative); also colours and bodily traits', examples: ['أَكْبَر bigger, biggest', 'أَحْمَر red'] },

  // ---- Verbal nouns and nouns of instance ----
  { id: 'fiaala', wazn: 'فِعَالَة', tr: '1i2ā3a', group: 'craft', tendency: 'a craft, office or occupation', examples: ['كِتَابَة writing (the craft)', 'تِجَارَة trade', 'خِلَافَة caliphate'] },
  { id: 'faaala', wazn: 'فَعَالَة', tr: '1a2ā3a', group: 'act', tendency: 'a quality or state (verbal noun)', examples: ['سَلَامَة soundness, safety', 'بَلَاغَة eloquence'] },
  { id: 'fuuul', wazn: 'فُعُول', tr: '1u2ū3', group: 'act', tendency: 'the act itself (verbal noun), or a plural', examples: ['دُخُول entering', 'قُلُوب hearts (plural)'] },
  { id: 'fala', wazn: 'فَعْلَة', tr: '1a23a', group: 'instance', tendency: 'a single instance of the action ("one ...")', examples: ['جَلْسَة a sitting, session', 'ضَرْبَة a blow'] },
  { id: 'fila', wazn: 'فِعْلَة', tr: '1i23a', group: 'instance', tendency: 'the manner of doing it', examples: ['جِلْسَة way of sitting'] },
  { id: 'tafiil', wazn: 'تَفْعِيل', tr: 'ta12ī3', group: 'act', tendency: 'the act of the Form II verb: making someone do it, or doing it thoroughly', examples: ['تَعْلِيم teaching', 'تَسْلِيم handing over; the taslīm'] },
  { id: 'mufaala', wazn: 'مُفَاعَلَة', tr: 'mu1ā2a3a', group: 'act', tendency: 'the act of the Form III verb: doing it with or against someone', examples: ['مُكَاتَبَة correspondence'] },
  { id: 'ifaal', wazn: 'إِفْعَال', tr: 'i12ā3', group: 'act', tendency: 'the act of the Form IV verb', examples: ['إِسْلَام submission', 'إِعْلَام informing'] },
  { id: 'tafaul', wazn: 'تَفَعُّل', tr: 'ta1a22u3', group: 'act', tendency: 'the act of the Form V verb: doing it to or for oneself, step by step', examples: ['تَعَلُّم learning'] },
  { id: 'tafaaul', wazn: 'تَفَاعُل', tr: 'ta1ā2u3', group: 'act', tendency: 'the act of the Form VI verb: doing it mutually', examples: ['تَعَاوُن cooperation'] },
  { id: 'infiaal', wazn: 'اِنْفِعَال', tr: 'in12ā3', group: 'act', tendency: 'the act of the Form VII verb: undergoing it', examples: ['اِنْكِسَار being broken'] },
  { id: 'iftiaal', wazn: 'اِفْتِعَال', tr: 'i1ti2ā3', group: 'act', tendency: 'the act of the Form VIII verb', examples: ['اِجْتِمَاع gathering', 'اِسْتِلَام receiving'] },
  { id: 'istifaal', wazn: 'اِسْتِفْعَال', tr: 'isti12ā3', group: 'act', tendency: 'the act of the Form X verb: seeking it or deeming it so', examples: ['اِسْتِغْفَار seeking forgiveness', 'اِسْتِعْلَام inquiry'] },
];

// Verb forms: decoded from the root + the form's meaning tendency.
export const VERB_FORM_PATTERNS = {
  II: { id: 'form-ii', wazn: 'فَعَّلَ', group: 'verb', tendency: 'make someone do it, or do it intensively', examples: ['عَلَّمَ taught (made to know)'] },
  III: { id: 'form-iii', wazn: 'فَاعَلَ', group: 'verb', tendency: 'do it with or against someone', examples: ['قَاتَلَ fought (against)', 'كَاتَبَ corresponded with'] },
  IV: { id: 'form-iv', wazn: 'أَفْعَلَ', group: 'verb', tendency: 'cause it to happen; make something so', examples: ['أَدْخَلَ brought in', 'أَعْلَمَ informed'] },
  V: { id: 'form-v', wazn: 'تَفَعَّلَ', group: 'verb', tendency: 'Form II done to or for oneself', examples: ['تَعَلَّمَ learned'] },
  VI: { id: 'form-vi', wazn: 'تَفَاعَلَ', group: 'verb', tendency: 'do it mutually, or pretend to', examples: ['تَكَاتَبَ wrote to each other'] },
  VII: { id: 'form-vii', wazn: 'اِنْفَعَلَ', group: 'verb', tendency: 'undergo it (passive-like)', examples: ['اِنْكَسَرَ got broken'] },
  VIII: { id: 'form-viii', wazn: 'اِفْتَعَلَ', group: 'verb', tendency: 'do it for or to oneself', examples: ['اِجْتَمَعَ gathered together'] },
  X: { id: 'form-x', wazn: 'اِسْتَفْعَلَ', group: 'verb', tendency: 'seek it, or consider something to be so', examples: ['اِسْتَغْفَرَ sought forgiveness'] },
};

const ALL = [...PATTERNS, ...Object.entries(VERB_FORM_PATTERNS).map(([roman, p]) => ({ ...p, roman }))];
const BY_ID = new Map(ALL.map(p => [p.id, p]));
export const patternById = id => BY_ID.get(id) || null;
export const allPatterns = () => ALL;

const DIAC = /[ً-ْٰـ]/g;
export const rootLettersOf = root => [...String(root || '').replace(DIAC, '').replace(/\s+/g, '')];

/** Sound triliteral roots only: weak and hamzated letters change shape inside patterns. */
export function isSoundTriliteral(root) {
  const L = rootLettersOf(root);
  return L.length === 3 && L.every(c => AR_TO_TR[c] && !WEAK.has(c)) && L[1] !== L[2];
}

function cleanTranslit(tr) {
  return String(tr || '').toLowerCase().normalize('NFC')
    .replace(/[’ʼ']/g, '’').replace(/[ʿ`]/g, '‘')
    .replace(/ġ/g, 'ḡ').replace(/ẖ/g, 'ḵ')
    .replace(/^(?:al-|el-)/, '').replace(/-.*$/, '')
    .replace(/(?<![aeiouāīū])(?:un|in)$/, '').trim();
}

/** The noun pattern of a Hans Wehr entry, from its transliteration, or null. Sound triliteral roots only. */
export function patternOf(translit, root) {
  if (!isSoundTriliteral(root)) return null;
  const L = rootLettersOf(root).map(c => AR_TO_TR[c]);
  const t = cleanTranslit(translit);
  if (!t || /\s/.test(t)) return null;
  for (const p of PATTERNS) {
    const expect = p.tr.replace(/[123]/g, d => L[+d - 1]);
    if (t === expect) return p.id;
  }
  return null;
}

/** The word written out from a pattern's wazn: مَفْعَل + ج ل س → مَجْلَس. Sound triliteral roots only. */
export function vocalizeWithPattern(patternId, root) {
  const p = patternById(patternId);
  if (!p || !isSoundTriliteral(root)) return '';
  const [r1, r2, r3] = rootLettersOf(root);
  const map = { 'ف': r1, 'ع': r2, 'ل': r3 };
  return p.wazn.replace(/[فعل]/g, c => map[c]);
}

/** Patterns that look alike to a learner, for wrong answers that make you think about the pattern. */
export function similarPatterns(patternId, n = 3) {
  const p = patternById(patternId);
  if (!p) return [];
  const isVerb = x => x.group === 'verb';
  // Verb forms compete with each other; noun patterns with patterns of a different meaning group.
  const same = ALL.filter(x => x.id !== p.id && isVerb(x) === isVerb(p) && (isVerb(p) || x.group !== p.group));
  // Prefer patterns that share the first letter (مَفْعَل vs مَفْعُول vs مُفْعِل) so the choice turns on the vowels.
  const head = p.wazn[0];
  const near = same.filter(x => x.wazn[0] === head);
  const far = same.filter(x => x.wazn[0] !== head);
  return [...near, ...far].slice(0, n);
}
