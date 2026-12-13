import test from 'node:test';
import assert from 'node:assert/strict';
import { tidy, splitHead, cleanGloss, vowelFormI, roleEnglish, vowelWord, translit, firstSenses, wordKind, spellOut, vowelPhrase, vowelSmall, senseLine, sayPhrase, presentI } from './gloss.js';

test('splits the apparatus from the meaning', () => {
  assert.deepEqual(splitHead('kitāb pl. كتب kutub piece of writing, record', 'kitāb'), ['kitāb pl. كتب kutub', 'piece of writing, record']);
  assert.deepEqual(splitHead('kataba u (katb, كتبة kitba, كتابة kitāba) to write', 'kataba'), ['kataba u (katb, كتبة kitba, كتابة kitāba)', 'to write']);
  assert.deepEqual(splitHead('sābiḥ pl. -ūn, سباح subbāḥ, سبحاء subaḥā’2 swimmer; bather'), ['sābiḥ pl. -ūn, سباح subbāḥ, سبحاء subaḥā’2', 'swimmer; bather']);
  assert.deepEqual(splitHead('duwār, dawār vertigo, dizziness'), ['duwār, dawār', 'vertigo, dizziness']);
  assert.deepEqual(splitHead('jalāda and جلودة julūda endurance, patience'), ['jalāda and جلودة julūda', 'endurance, patience']);
  assert.equal(cleanGloss('kataba u to write, pen', 'kataba'), 'to write, pen');
});
test('leaves a plain meaning alone', () => {
  assert.deepEqual(splitHead('to send, dispatch'), ['', 'to send, dispatch']);
  assert.equal(cleanGloss('poor, needy'), 'poor, needy');
});
test('gives one short meaning', () => {
  assert.equal(cleanGloss('ḏahaba a (ذهاب ḏahāb, مذهب maḏhab) to go (الى to); to betake o.s.', 'ḏahaba'), 'to go');
  assert.equal(cleanGloss('to inform, notify (ه ب s.o. of s.th.), tell'), 'to inform, notify, tell');
  assert.equal(cleanGloss('faqīr spinal, vertebral │ السلسلة الفقارية (silsila) spine', 'faqīr'), 'spinal, vertebral');
  assert.equal(tidy('ahl a1-k. the people'), 'ahl al-k. the people');
});
test('vowels only verbs it can be sure of', () => {
  assert.equal(vowelFormI('كتب', 'kataba'), 'كَتَبَ');
  assert.equal(vowelFormI('شرب', 'šariba'), 'شَرِبَ');
  assert.equal(vowelFormI('قول', 'qāla'), '');
  assert.equal(vowelFormI('مدد', 'madda'), '');
});
test('names the role in English', () => {
  assert.equal(roleEnglish('فعل مضارع مجزوم جواب الشرط'), 'Answer to the condition');
  assert.equal(roleEnglish('مفعول به منصوب'), 'Object');
  assert.equal(roleEnglish('فعل مضارع مرفوع'), 'Present-tense verb');
  assert.equal(roleEnglish('something else'), '');
});

test('vowels come from the transliteration, or not at all', () => {
  assert.equal(vowelWord('كتاب', 'kitāb'), 'كِتَاب');
  assert.equal(vowelWord('كتاب', 'kuttāb').normalize('NFC'), 'كُتَّاب'.normalize('NFC'));
  assert.equal(vowelWord('صبر', 'ṣabr'), 'صَبْر');
  assert.equal(vowelWord('مدرسة', 'madrasa'), 'مَدْرَسَة');
  assert.equal(vowelWord('كتب', 'ḏahab'), '');
  assert.equal(translit('أَذْهَبَ'), 'aḏhaba');
  assert.equal(translit('كَتَّبَ'), 'kattaba');
});

test('short readings of an entry', () => {
  assert.equal(firstSenses('to write, pen, write down, put down in writing, note down', 46), 'to write, pen, write down');
  assert.equal(firstSenses('letter'), 'letter');
  assert.equal(wordKind({ source: 'hw', head: 'كتب', tr: 'kataba', html: 'kataba u (katb) to write' }), 'Verb, Form I');
  assert.equal(wordKind({ source: 'hw', head: 'مدرسة', tr: 'madrasa', html: 'madrasa school' }), 'Noun');
  assert.equal(wordKind({ source: 'form', label: 'Form IV' }), 'Verb, Form IV');
  assert.equal(spellOut('to write (هـ s.th.)'), 'to write <span class="obj">(something)</span>');
  assert.equal(spellOut('to prescribe (<span lang="ar">ل هـ</span> s.th. to s.o.)'), 'to prescribe <span class="obj">(something to someone, using <span class="ar" lang="ar">ل</span>)</span>');
  assert.equal(spellOut('to write (<span lang="ar">هـ</span> s.th.)'), 'to write <span class="obj">(something)</span>');
  assert.equal(wordKind({ source: 'hw', head: 'ربط', tr: 'rabaṭa', html: 'ربط على قلبه' }), 'Verb, Form I');
  assert.equal(spellOut('to take away (هـ s.th., عن from s.o.)'), 'to take away <span class="obj">(something from someone, using <span class="ar" lang="ar">عن</span>)</span>');
});

test('phrases and present tenses are only vowelled when they line up', () => {
  assert.equal(vowelPhrase(['كتاب', 'الطلاق'], ['kitāb', 'aṭ-ṭalāq']).normalize('NFC'), 'كِتَاب الطَّلَاق'.normalize('NFC'));
  assert.equal(vowelPhrase(['كتاب', 'الطلاق'], ['kitāb']), '');
  assert.deepEqual(presentI('كتب', 'kataba', 'u'), ['يَكْتُبُ', 'yaktubu']);
  assert.equal(presentI('قول', 'qāla', 'u'), null);
});

test('what a verb takes is said beside the thing it belongs to', () => {
  const plain = h => spellOut(h).replace(/<[^>]*>/g, '');
  assert.equal(plain('to foreordain (<b>ل</b> or <b>على هـ</b> s.th. to s.o.; of God)'), 'to foreordain (something to someone, using ل or على; of God)');
  assert.equal(plain('to begin (ب or هـ s.th.)'), 'to begin (something, with or without ب)');
  assert.equal(plain('to trace (الى هـ s.th. to an origin)'), 'to trace (something to an origin, using إلى)');
  assert.equal(plain('to go (الى to)'), 'to go (to someone or something, using إلى)');
  assert.equal(plain('to deal (ه with s.o.)'), 'to deal (with someone)');
  assert.equal(plain('to agree (ه with)'), 'to agree (with someone)');
  assert.equal(plain('to speak (هـ, ه of s.o., of s.th.)'), 'to speak (of someone, of something)');
  assert.equal(plain('to take (هـ s.th., عن from s.o.)'), 'to take (something from someone, using عن)');
});

test('endings that are heard but not written the usual way', () => {
  assert.equal(vowelWord('اناة', 'anāh'), 'أَنَاة');
  assert.equal(vowelWord('كتابه', 'kitābahū'), 'كِتَابَهُ');
});

test('one line for a word with several senses names each of them', () => {
  assert.equal(senseLine('kitāb pl. كتب kutub piece of writing, record, paper; letter, note, message; document, deed; contract (esp. marriage contract); book; الكتاب the Koran', 'kitāb', 44), 'letter, document, contract, book');
  assert.equal(senseLine('kataba u (katb) to write, pen, write down (هـ s.th.); to compose, draw up (هـ s.th.); to bequeath, make over by will (ل هـ s.th. to s.o.); to prescribe (على هـ s.th. to s.o.)', 'kataba', 44), 'to write, compose, bequeath, prescribe');
  assert.equal(senseLine('ṣabr patience, forbearance', 'ṣabr'), 'patience, forbearance');
  assert.equal(cleanGloss('to insert, put, stick, enter (في هـ s.th. in(to) or between); to penetrate'), 'to insert, put, stick, enter');
  assert.equal(cleanGloss('he/it + trade'), 'to trade');
});

test('small words in a phrase carry their only vowels', () => {
  assert.equal(vowelSmall(['كَتَبَ', 'على', 'نفسه', 'ان']).join(' '), 'كَتَبَ عَلَى نَفْسِهِ أَنْ');
});

test('a causative keeps the person it acts on', () => {
  assert.equal(cleanGloss('to make (ه s.o.) write'), 'to make someone write');
  assert.equal(cleanGloss('to inform (ه s.o., ب of s.th.), notify'), 'to inform, notify');
});

test('a fully vowelled phrase can be read out, anything less cannot', () => {
  assert.equal(sayPhrase(['كَتَبَ', 'كِتَابَهُ']), 'kataba kitābahū');
  assert.equal(sayPhrase(['كَتَبَ', 'عَلَى', 'نَفْسِهِ', 'أَنْ']), 'kataba ‘alā nafsihī an');
  assert.equal(sayPhrase(['كِتَاب', 'الطَّلَاق']), 'kitāb aṭ-ṭalāq');
  assert.equal(sayPhrase(['ذَهَبَ', 'وجاء']), '');
});
