// Hans Wehr prints an entry as one run: transliteration, plurals, verbal nouns, then the meanings, with scan
// errors in between. These helpers separate the meaning from the apparatus so the meaning can be read first.
// Display only: nothing here changes what is saved or looked up.

const AR = '[\\u0600-\\u06FF]+';
// A transliterated word: Latin letters including the long vowels and dotted consonants, perhaps a diptote "2".
const TR = "[a-zʾʿ‘’'\\-\\u0100-\\u017F\\u1E00-\\u1EFF]+2?";
const DIA = /[‘’ʾʿĀ-ſḀ-ỿ]/;

const FORMS = [
  new RegExp(`^\\s*,?\\s*(?:or\\s+)?(?:pl\\.|coll\\.|n\\. un\\.|f\\.|dual)\\s*(?:-${TR}|${AR}(?:\\s+${AR})*(?:\\s+${TR})?)`),
  new RegExp(`^\\s+and\\s+${AR}\\s+${TR}`),
  new RegExp(`^\\s*,\\s*(?:-${TR}(?=[\\s,;])|${AR}(?:\\s+${AR})*\\s+${TR})`),
];
const VARIANT = new RegExp(`^\\s*,\\s*(${TR})(?=[\\s,;])`);
const VOWEL = /^\s+[aiu](?:\s*,\s*[aiu])*(?=\s+(?:\(|to\s))/;
const MASDAR = /^\s*\(([^()]*)\)/;

export const tidy = s => String(s || '').replace(/\ba1-/g, 'al-').replace(/\s*[|│]\s*/g, ' │ ').replace(/^\s*-{1,2}\s+/, '');

// "kitāb pl. كتب kutub piece of writing" → ["kitāb pl. كتب kutub", "piece of writing"]
export function splitHead(text, tr = '') {
  const s = String(text || '');
  let at = s.length - s.trimStart().length;
  if (tr && s.startsWith(tr, at)) at += tr.length;
  else {
    const m = s.slice(at).match(new RegExp(`^(${TR})(?=[\\s,])`));
    if (!m || !DIA.test(m[1])) return ['', s.trim()];
    at += m[1].length;
  }
  const v = s.slice(at).match(VOWEL);
  if (v) {
    at += v[0].length;
    const m = s.slice(at).match(MASDAR);
    if (m) at += m[0].length;
  }
  for (let i = 0; i < 8; i++) {
    const rest = s.slice(at);
    let m = FORMS.map(re => rest.match(re)).find(Boolean);
    if (!m) { const x = rest.match(VARIANT); if (x && DIA.test(x[1])) m = x; }
    if (!m) break;
    at += m[0].length;
  }
  const rest = s.slice(at).replace(/^[\s,;]+/, '');
  return rest ? [s.slice(0, at).trim(), rest] : ['', s.trim()];
}

// One short meaning for a list row: no transliteration, object markers or idioms.
export function cleanGloss(text, tr = '') {
  const body = splitHead(tidy(text).trim(), tr)[1];
  const first = body.split(' │ ').map(x => x.trim()).find(Boolean) || '';
  const out = first.split(/;\s+/)[0]
    .replace(/\s*\((?=[^()]*(?:s\.th\.|s\.o\.|[؀-ۿ]))[^()]*\)?/g, '')
    .replace(/\s+([,;.])/g, '$1').replace(/[\s,;:]+$/, '').trim();
  return out || first;
}

// A sound three-letter verb can be vowelled safely from its transliteration: kataba → كَتَبَ.
export function vowelFormI(letters, tr) {
  const l = [...String(letters || '').replace(/\s/g, '')];
  const m = String(tr || '').trim().match(/^[^aiu]{1,2}a[^aiu]{1,2}([aiu])[^aiu]{1,2}a$/);
  if (l.length !== 3 || !m || l.some(c => /[اوىيءأإآؤئ]/.test(c)) || l[1] === l[2]) return '';
  return `${l[0]}َ${l[1]}${{ a: 'َ', i: 'ِ', u: 'ُ' }[m[1]]}${l[2]}َ`;
}

// Arabic grammar terms as the analyser writes them, in plain English. Longest match wins.
const ROLES = [
  ['نائب فاعل', 'Subject of a passive verb'], ['مفعول به', 'Object'], ['مفعول مطلق', 'Absolute object'], ['مفعول لأجله', 'Reason for the act'], ['مفعول فيه', 'Time or place'], ['مفعول معه', 'Object of accompaniment'],
  ['جواب الشرط', 'Answer to the condition'], ['فعل الشرط', 'Verb of the condition'], ['اسم إن', 'Subject of inna'], ['خبر إن', 'Predicate of inna'], ['اسم كان', 'Subject of kāna'], ['خبر كان', 'Predicate of kāna'],
  ['مضاف إليه', 'Second half of an iḍāfa'], ['اسم مجرور', 'Noun after a preposition'], ['جار ومجرور', 'Prepositional phrase'], ['حرف جر', 'Preposition'], ['حرف عطف', 'Joining word'], ['حرف نفي', 'Negation'],
  ['صلة الموصول', 'Relative clause'], ['ظرف زمان', 'Adverb of time'], ['ظرف مكان', 'Adverb of place'], ['ظرف', 'Adverb of time or place'], ['مبتدأ', 'Topic of the sentence'], ['خبر', 'Predicate'], ['فاعل', 'Subject of the verb'],
  ['معطوف', 'Joined to the word before'], ['نعت', 'Adjective'], ['صفة', 'Adjective'], ['حال', 'Circumstance'], ['تمييز', 'Specification'], ['بدل', 'Substitute'], ['منادى', 'Person called'], ['توكيد', 'Emphasis'], ['مستثنى', 'Exception'],
  ['فعل مضارع', 'Present-tense verb'], ['فعل ماض', 'Past-tense verb'], ['فعل أمر', 'Command'],
].sort((a, b) => b[0].length - a[0].length);
export function roleEnglish(ar) {
  const s = String(ar || '').replace(/[ً-ْ]/g, '');
  // A role says more than the tense, so tenses only count when nothing else matches.
  const hit = ROLES.filter(([k]) => new RegExp(`(^|[\\s(،و])${k}`).test(s));
  return (hit.find(([k]) => !k.startsWith('فعل ') || k === 'فعل الشرط') || hit[0])?.[1] || '';
}
