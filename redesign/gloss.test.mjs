import test from 'node:test';
import assert from 'node:assert/strict';
import { tidy, splitHead, cleanGloss, vowelFormI, roleEnglish } from './gloss.js';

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
