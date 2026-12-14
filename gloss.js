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

// "to make (هـ s.o.) write": without the person it is not English.
const CAUSES = /\b(make|have|cause|let|enable|allow)\s*\([^()]*\bs\.o\.[^()]*\)\s+(?=[a-z])/g;
// One short meaning for a list row: no transliteration, object markers or idioms.
export function cleanGloss(text, tr = '') {
  // "he/it + trade" is the analyser gluing a word's parts together.
  const body = splitHead(tidy(text).trim(), tr)[1].replace(/^(?:he|she|they|you|we|it|I)(?:\/(?:he|she|they|it))*\s\+\s/, 'to ').replace(/\bo\.s\.(?=\W|$)/g, 'oneself');
  const first = body.split(' │ ').map(x => x.trim()).find(Boolean) || '';
  const out = first.split(/;\s+/)[0].replace(/^[\s,;]+/, '')
    .replace(CAUSES, '$1 someone ')
    .replace(/\s*\((?=(?:[^()]|\([^()]*\))*(?:s\.th\.|s\.o\.|[؀-ۿ]))(?:[^()]|\([^()]*\))*\)?/g, '')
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

// ---------- Vowels from transliteration, and back ----------
// Hans Wehr prints headwords without vowels but always gives the transliteration, so كتاب (kitāb) and
// كتاب (kuttāb) can be told apart by reading one against the other. If the two don't line up exactly
// the word is left as printed: a missing vowel is better than a wrong one.
const CONS = {
  ب: 'b', ت: 't', ث: 'ṯ', ج: 'j', ح: 'ḥ', خ: 'ḵ', د: 'd', ذ: 'ḏ', ر: 'r', ز: 'z', س: 's', ش: 'š', ص: 'ṣ', ض: 'ḍ', ط: 'ṭ', ظ: 'ẓ',
  ع: '‘', غ: 'ḡ', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y', ء: '’', أ: '’', إ: '’', ؤ: '’', ئ: '’',
};
const SHORT = { a: 'َ', i: 'ِ', u: 'ُ' };
const SHADDA = 'ّ', SUKUN = 'ْ';
const squash = s => String(s || '').normalize('NFC').toLowerCase().replace(/[ʿ‘`]/g, '‘').replace(/[ʾ’']/g, '’').replace(/2$/, '');

export function vowelWord(letters, tr) {
  const L = [...String(letters || '').replace(/[ً-ْـ]/g, '')], T = [...squash(tr)];
  if (L.length < 2 || !T.length || L.some(c => c === ' ') || T.some(c => /[\s,\-]/.test(c))) return '';
  const fail = Symbol('fail');
  // i: position in the Arabic, j: in the transliteration, started: a consonant is waiting for its vowel
  const walk = (i, j) => {
    if (i === L.length) return j === T.length ? '' : fail;
    const c = L[i], first = i === 0;
    const vowelled = (base, k, next = i + 1) => {
      // After a consonant: a long vowel (takes the next letter), a diphthong, a short vowel, or nothing.
      const t = T[k], l = L[next];
      if (t === 'ā') {
        if (l === 'ا' || l === 'ى') { const r = walk(next + 1, k + 1); if (r !== fail) return base + SHORT.a + l + r; }
        return fail;
      }
      if (t === 'ī' && l === 'ي') { const r = walk(next + 1, k + 1); if (r !== fail) return base + SHORT.i + l + r; }
      if (t === 'ū' && l === 'و') { const r = walk(next + 1, k + 1); if (r !== fail) return base + SHORT.u + l + r; }
      if (t === 'a' && (T[k + 1] === 'i' && l === 'ي' || T[k + 1] === 'u' && l === 'و')) { const r = walk(next + 1, k + 2); if (r !== fail) return base + SHORT.a + l + SUKUN + r; }
      if (t === 'a' && l === 'ة' && next === L.length - 1 && k === T.length - 1) return base + SHORT.a + l;
      if (t === 'a' && l === 'ى' && next === L.length - 1 && k === T.length - 1) return base + SHORT.a + l;
      // kitābahū, bihī: the pronoun's long vowel is heard but not written.
      if (base === 'ه' && next === L.length && k === T.length - 1 && (t === 'ū' || t === 'ī')) return base + SHORT[t === 'ū' ? 'u' : 'i'];
      if (SHORT[t]) { const r = walk(next, k + 1); if (r !== fail) return base + SHORT[t] + r; }
      if (k === T.length) return next === L.length ? base : fail;
      const r = walk(next, k);
      return r === fail ? fail : base + SUKUN + r;
    };
    if (first && 'اأإآ'.includes(c)) {
      const t = T[0];
      if (t === 'ā' && (c === 'آ' || c === 'ا')) { const r = walk(1, 1); return r === fail ? fail : `آ${r}`; }
      if (t === 'ī' && L[1] === 'ي') { const r = walk(2, 1); return r === fail ? fail : `إِي${r}`; }
      if (t === 'a' && T[1] === 'u' && L[1] === 'و') { const r = walk(2, 2); return r === fail ? fail : `أَوْ${r}`; }
      if (t === 'a' && T[1] === 'i' && L[1] === 'ي') { const r = walk(2, 2); return r === fail ? fail : `أَيْ${r}`; }
      if (!SHORT[t]) return fail;
      const r = walk(1, 1);
      // Hamza on the alif is only certain for a; i and u may be a joining alif, so those stay as printed.
      return r === fail ? fail : (t === 'a' ? 'أ' : c) + SHORT[t] + r;
    }
    if (c === 'ة' && i === L.length - 1 && T[j] === 'h' && j === T.length - 1) return c; // anāh, ṣalāh
    const want = CONS[c];
    if (!want || T[j] !== want) return fail;
    if (T[j + 1] === want) { const r = vowelled(c + SHADDA, j + 2); if (r !== fail) return r; }
    return vowelled(c, j + 1);
  };
  const out = walk(0, 0);
  return out === fail ? '' : out;
}

// Vowels for a whole phrase, word by word against its transliteration; '' if any word fails to line up.
export function vowelPhrase(list, say) {
  if (list.length !== say.length) return '';
  const out = list.map((w, i) => {
    const m = say[i].match(/^a[^aiu\s]-(.+)$/);
    if (/^ال/.test(w) !== !!m) return '';
    const v = vowelWord(m ? w.slice(2) : w, m ? m[1] : say[i]);
    // aṭ-ṭalāq: before a sun letter the l of the article is swallowed and the letter doubles, so it carries a shadda.
    return v && (!m ? v : `ال${say[i][1] === 'l' ? v : v[0] + SHADDA + v.slice(1)}`);
  });
  return out.every(Boolean) ? out.join(' ') : '';
}

// The small words that only have one reading, so a phrase can carry its vowels even where the dictionary prints none.
const SMALL = { على: 'عَلَى', الى: 'إِلَى', إلى: 'إِلَى', في: 'فِي', عن: 'عَنْ', مع: 'مَعَ', لا: 'لَا', ما: 'مَا', هو: 'هُوَ', بين: 'بَيْنَ', به: 'بِهِ', له: 'لَهُ', فيه: 'فِيهِ', عنه: 'عَنْهُ', منه: 'مِنْهُ', عليه: 'عَلَيْهِ', اليه: 'إِلَيْهِ', إليه: 'إِلَيْهِ', لديه: 'لَدَيْهِ' };
export function vowelSmall(list) {
  return list.map((w, i) => {
    if (SMALL[w]) return SMALL[w];
    if (w === 'نفسه' && /^(على|في|الى|إلى|عن|من|ب)$/.test(list[i - 1] || '')) return 'نَفْسِهِ';
    return w === 'ان' && i && i === list.length - 1 ? 'أَنْ' : w; // "… على نفسه ان": to make it one's duty to
  });
}

// The present tense of a sound Form I verb, from the vowel the dictionary gives: كتب + u → يَكْتُبُ yaktubu.
export function presentI(letters, tr, v) {
  if (!vowelFormI(letters, tr)) return null;
  const l = [...letters.replace(/\s/g, '')], c = l.map(x => CONS[x]);
  return c.every(Boolean) ? [`يَ${l[0]}ْ${l[1]}${SHORT[v]}${l[2]}ُ`, `ya${c[0]}${c[1]}${v}${c[2]}u`] : null;
}

// أَذْهَبَ → aḏhaba, for the derived forms, which the dictionary lists in Arabic only.
export function translit(word) {
  const s = [...String(word || '').normalize('NFC')];
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], prev = s[i - 1];
    if (c === SHADDA) { const k = Object.values(SHORT).includes(prev) ? out.at(-2) : out.at(-1); out = Object.values(SHORT).includes(prev) ? out.slice(0, -1) + k + out.at(-1) : out + k; }
    else if (c === SHORT.a) out += 'a'; else if (c === SHORT.i) out += 'i'; else if (c === SHORT.u) out += 'u';
    else if (c === SUKUN) continue;
    else if (c === 'آ') out += out ? '’ā' : 'ā';
    else if (c === 'ا' || c === 'ى') { if (out.endsWith('a')) out = `${out.slice(0, -1)}ā`; }
    else if (c === 'ة') continue;
    else if (c === 'و' && out.endsWith('a') && s[i + 1] === SUKUN) out += 'u';
    else if (c === 'ي' && out.endsWith('a') && s[i + 1] === SUKUN) out += 'i';
    else if (c === 'و' && out.endsWith('u') && !/[َ-ْ]/.test(s[i + 1] || '')) out = `${out.slice(0, -1)}ū`;
    else if (c === 'ي' && out.endsWith('i') && !/[َ-ْ]/.test(s[i + 1] || '')) out = `${out.slice(0, -1)}ī`;
    else if ('أإ'.includes(c) && !out) continue;
    else if (CONS[c]) out += CONS[c];
    else return '';
  }
  return out;
}

// كَتَبَ كِتَابَهُ → kataba kitābahū, only when every letter has its vowel; '' rather than a guess.
export function sayPhrase(words) {
  const out = words.map(w => {
    const art = w.match(/^ال([ء-ي])([ً-ْ]*)(.*)$/), rest = art ? art[1] + art[2].replace('ّ', '') + art[3] : w;
    if (/[^ًٌٍَُِّْاويىةآ][ء-ي]/.test(rest) || /[ًٌٍ]/.test(rest)) return '';
    const t = translit(rest).replace(/([aiu])h([ui])$/, (m, a, b) => `${a}h${b === 'u' ? 'ū' : 'ī'}`);
    if (!t) return '';
    return art ? `a${art[2].includes('ّ') ? t[0] : 'l'}-${t}` : t;
  });
  return out.every(Boolean) ? out.join(' ') : '';
}

// ---------- Small readings of an entry ----------
const bare = html => String(html || '').replace(/<[^>]*>/g, '').trim();

// As many whole senses as fit: "to write, pen, write down" rather than "to write, pen, write down, put do…".
// One line for a word with several senses: the first word of each, so كتاب says "letter, document, contract, book" and not
// four ways of saying "piece of writing". A word with a single sense keeps its synonyms.
export function senseLine(text, tr = '', max = 48) {
  const plainLine = firstSenses(cleanGloss(text, tr), max);
  const body = splitHead(tidy(text).trim(), tr)[1].split(' │ ').map(x => x.trim()).find(Boolean) || '';
  const senses = body.replace(CAUSES, '$1 someone ').replace(/\s*\((?:[^()]|\([^()]*\))*\)?/g, '').split(/;\s+/);
  const leads = [];
  for (const s of senses) {
    const lead = s.split(/,\s+/)[0].replace(/[.,;:]+$/, '').trim();
    if (!/^[a-z][a-z' -]{1,26}$/i.test(lead) || /^(?:I{1,3}|IV|VI{0,3}|IX|X)\b/.test(lead)) break; // an idiom or the next verb form begins
    if (!leads.includes(lead)) leads.push(lead);
  }
  if (leads.length < 3) return plainLine;
  const verb = leads.every(x => /^to /.test(x)), bare = verb ? leads.map(x => x.slice(3)) : leads;
  const fit = list => { const out = []; for (const x of list) { if ([...out, x].join(', ').length > max - (verb ? 3 : 0)) break; out.push(x); } return out; };
  let out = fit(bare);
  if (!verb && out.length < bare.length) { const short = fit(bare.filter(x => !/ /.test(x))); if (short.length > 2) out = short; }
  return out.length < 2 ? plainLine : (verb ? 'to ' : '') + out.join(', ');
}

export function firstSenses(text, max = 60) {
  const s = String(text || '').trim();
  if (s.length <= max) return s;
  let cut = '';
  for (const part of s.split(/(?<=[,;])\s+(?![^(]*\))/)) {
    if (cut && (cut + ' ' + part).length > max) break;
    cut = cut ? `${cut} ${part}` : part;
  }
  cut = cut.replace(/[\s,;:]+$/, '');
  return cut.length <= max * 1.3 ? cut : `${cut.slice(0, max).replace(/[\s,;]+\S*$/, '')}…`;
}

// What sort of word an answer is, said only when the entry itself shows it.
const NOT_NOUNS = /^(faqaṭ|ams|hunā|hunāka|kaifa|aina|matā|iḏā|iḏan|lākin|lākinna|ba‘da|qabla|‘inda|na‘am|kallā|lammā|law|lau)$/;
export function wordKind({ source, label = '', head = '', tr = '', html = '' }) {
  if (source === 'form') return `Verb, ${label}`;
  if (source !== 'hw') return '';
  let t = bare(html);
  if (tr && t.startsWith(tr)) t = t.slice(tr.length);
  if (!/ة$/.test(head) && /^[^aiuāīū]a[^aiuāīū][aiu][^aiuāīū]a$/.test(tr)) return 'Verb, Form I'; // kataba: nothing else has this shape
  if (label === 'Form I' || VOWEL.test(t) || (/a$/.test(tr) && !/ة$/.test(head) && /^\s*(?:\([^)]*\)\s*)?to\s/.test(t))) return /^[^aiuāīū](?:a[^aiuāīū][aiu][^aiuāīū]a|ā[^aiuāīū]a|a([^aiuāīū])\1a|a[^aiuāīū](?:ā|iya))$/.test(tr) ? 'Verb, Form I' : 'Verb';
  if (/ة$/.test(head)) return 'Noun';
  if (tr.length < 4 || /[aiu]$/.test(tr) || /\s/.test(tr) || NOT_NOUNS.test(tr)) return '';
  return 'Noun'; // in the Arabic sense, ism, which takes in adjectives
}

// Hans Wehr prints "(ل هـ s.th. to s.o.)": هـ and ه stand for the thing and the person, ل is the preposition the verb
// takes. Say it in English first and name the preposition last: "(something to someone, using ل)".
const TAKES_WORD = /^(?:من|عن|على|في|فى|ب|ل|إلى|مع|بين|ان|أن|هـ|ه)$/, IS_OBJ = /^(?:هـ|ه)$/;
const PREP = 'to|with|from|on|in|for|at|by|of|about|against|into|over|upon|toward|between|after|before|through';
function takesPart(part) {
  const words = [], ar = part.match(/[\u0600-\u06FF]+/g) || [];
  if (!ar.length) return part.trim();
  if (!ar.every(w => TAKES_WORD.test(w))) return null;
  const either = /[\u0600-\u06FF]\s+or\s+[\u0600-\u06FF]/.test(part);
  const en = part.replace(/([\u0600-\u06FF])\s+or\s+(?=[\u0600-\u06FF])/g, '$1 ').replace(/[\u0600-\u06FF]+/g, ' ')
    .replace(/\s+/g, ' ').replace(/(?:\s*,)+/g, ',').replace(/^[\s,]+|[\s,]+$/g, '')
    .replace(/\b(something|someone) (something|someone)\b/, '$1, $2');
  if (!/^[a-z][a-z ,.’'-]*$/i.test(en) || /\b(?:or|and|also|rarely|frequently)$/.test(en) || /^(?:or|and|also)\b/.test(en)) return null;
  for (const w of ar) if (!IS_OBJ.test(w) && !words.includes(w)) words.push(w);
  const bare = new RegExp(`^(?:${PREP})$`).test(en), obj = ar.some(w => w === 'ه') ? 'someone' : 'something';
  // "someone, from something" is one thing after another; "with someone, with something" is a choice.
  const said = bare ? `${en} ${words.length && !ar.some(w => IS_OBJ.test(w)) ? 'someone or something' : obj}` : en.replace(new RegExp(`^(something|someone), (?=(?:${PREP}) )`), '$1 ');
  if (!words.length) return said;
  const names = words.map(w => `<span class="ar" lang="ar">${w === 'فى' ? 'في' : w === 'ان' ? 'أن' : w}</span>`);
  return either && ar.some(w => IS_OBJ.test(w)) && words.length === 1 ? `${said}, with or without ${names[0]}` : `${said}, using ${names.join(either ? ' or ' : ' and ')}`;
}
function takesNote(m, inner) {
  const t = inner.replace(/<[^>]*>/g, '');
  if (!/[\u0600-\u06FF]/.test(t)) return m;
  const out = t.split(';').map(takesPart);
  return out.includes(null) ? m : `<span class="obj">(${out.join('; ')})</span>`;
}

// "(هـ s.th.)" tells you what the verb takes. Spelled out, and quieter than the meaning beside it.
export const spellOut = html => String(html || '')
  .replace(/\benduranos\b/g, 'endurance') // a scanning slip
  .replace(/\bs\.th\./g, 'something').replace(/\bs\.o\./g, 'someone').replace(/\bo\.s\./g, 'oneself')
  .replace(/\bpass\. (?=[a-z\u0100-\u1EFF])/g, 'passive ').replace(/\bi\.e\., /g, 'that is, ').replace(/\besp\. /g, 'especially ')
  .replace(/(^|[^\u0600-\u06FF])الى(?![\u0600-\u06FF])/g, '$1إلى')
  .replace(/([(,\s])A (?=something|someone)/g, '$1هـ ') // a scan slip for هـ
  .replace(/\bin\(to\)/g, 'into').replace(/\(((?:[^()<>]|<[^>]*>){1,240})\)/g, takesNote)
  .replace(/\bpassive ([a-z‘’\u0100-\u1EFF]+[aā])(?= )/g, 'passive <span class="tr">$1</span>')
  .replace(/(\b(?:for|marry) someone )((?:<span class="obj">)?)\((?:to )?someone(?: or something)?, (using [^()]+)\)/g, '$1$2($3)') // the meaning already names the person
  .replace(/(?<!<span class="obj">)\((?=(?:[^()<>]|<[^>]*>)*(?:something|someone|oneself))(?:[^()<>]|<[^>]*>){1,240}\)/g, m => `<span class="obj">${m}</span>`);
