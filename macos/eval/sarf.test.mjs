// Permanent golden regression tests for Qamus Learn morphology (redesign/sarf.js & redesign/learn.js).
// Run: node --test macos/eval/sarf.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

// In-memory localStorage mock before importing learn.js
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear(),
};

const {
  formFromLemma,
  formFromArabicTag,
  normalizeRootLetters,
  rootType,
  featuresFor,
  bucketsFor,
} = await import('../../redesign/sarf.js');

const {
  learnDb,
  recordEncounter,
  enrichEncounter,
  isDrillEligible,
  flagEncounter,
} = await import('../../redesign/learn.js');

test('formFromLemma: Forms I–X including geminate VII–X and IV', () => {
  const cases = [
    ['قَالَ', 'I'],
    ['كَتَبَ', 'I'],
    ['مَرَّ', 'I'],
    ['مَرّ', 'I'],
    ['سَلَّمَ', 'II'],
    ['زَوَّجَ', 'II'],
    ['قَاتَلَ', 'III'],
    ['أَكْرَمَ', 'IV'],
    ['أَفْسَدَ', 'IV'],
    ['أَحَبَّ', 'IV'],
    ['أَحَبّ', 'IV'],
    ['تَقَدَّمَ', 'V'],
    ['تَقَاتَلَ', 'VI'],
    ['انْكَسَرَ', 'VII'],
    ['ٱِنْضَمّ', 'VII'],
    ['اجْتَهَدَ', 'VIII'],
    ['ٱِقْتَدَى', 'VIII'],
    ['ٱِقْتَدّ', 'VIII'],
    ['ٱِهْتَمّ', 'VIII'],
    ['ٱِشْتَدّ', 'VIII'],
    ['ٱِتَّخَذَ', 'VIII'],
    ['احْمَرَّ', 'IX'],
    ['ٱِحْمَرّ', 'IX'],
    ['اسْتَغْفَرَ', 'X'],
    ['ٱِسْتَمَرّ', 'X'],
  ];
  for (const [lemma, want] of cases) {
    assert.equal(formFromLemma(lemma), want, `formFromLemma(${lemma})`);
  }
});

test('formFromArabicTag: extracts Forms I–X from classical wazn tags', () => {
  assert.equal(formFromArabicTag('فعل ماضٍ (فَعَلَ)'), 'I');
  assert.equal(formFromArabicTag('فعل مضارع (فَعَّلَ)'), 'II');
  assert.equal(formFromArabicTag('فعل مضارع (فَاعَلَ)'), 'III');
  assert.equal(formFromArabicTag('فعل مضارع (أَفْعَلَ)'), 'IV');
  assert.equal(formFromArabicTag('فعل ماضٍ (تَفَعَّلَ)'), 'V');
  assert.equal(formFromArabicTag('فعل ماضٍ (تَفَاعَلَ)'), 'VI');
  assert.equal(formFromArabicTag('فعل ماضٍ (انْفَعَلَ)'), 'VII');
  assert.equal(formFromArabicTag('فعل مضارع (افْتَعَلَ)'), 'VIII');
  assert.equal(formFromArabicTag('فعل ماضٍ (افْعَلَّ)'), 'IX');
  assert.equal(formFromArabicTag('فعل مضارع (اسْتَفْعَلَ)'), 'X');
});

test('normalizeRootLetters & rootType: sound, weak, hamzated, doubled, doubly-weak, quadriliteral', () => {
  assert.equal(normalizeRootLetters('ك ر ة'), 'ك ر ه');
  assert.equal(normalizeRootLetters('قَ دَ و'), 'ق د و');

  assert.equal(rootType('س ل م'), 'sound');
  assert.equal(rootType('ك ر ة'), 'sound');
  assert.equal(rootType('ف ر ت'), 'sound');
  assert.equal(rootType('ق و ل'), 'hollow');
  assert.equal(rootType('ق د و'), 'defective');
  assert.equal(rootType('و ج د'), 'assimilated');
  assert.equal(rootType('م ر ر'), 'doubled');
  assert.equal(rootType('ص ف'), 'doubled');
  assert.equal(rootType('س أ ل'), 'hamzated');
  assert.equal(rootType('ق ر ا'), 'hamzated');
  assert.equal(rootType('س و ي'), 'doubly-weak');
  assert.equal(rootType('و ق ي'), 'doubly-weak');
  assert.equal(rootType('ف ل ا ن'), 'quadriliteral');
  assert.equal(rootType('ت ر ج م'), 'quadriliteral');
});

test('featuresFor: Gemma disagreement isolates and discards wrong Buckwalter Form IV', () => {
  // Real bug case 1: وَيُكْرَهُ (Form I passive, root ك ر ه) vs Buckwalter #0 Form IV active أَكْرَهَ
  const bwWrongActive = {
    pre: ['وَيُ', 'IVPref-hw-yu', 'and + he/it'],
    stem: ['كْرِه', 'IV_V', 'force;compel', 1, 'أَكْرَه'],
    suf: ['', 'IVSuff-0', ''],
  };
  const gemmaPassive = {
    partOfSpeech: 'Verb · Present Passive (3rd m. sg.)',
    arabicTag: 'فعل مضارع مبني للمجهول (فَعَلَ)',
    root: 'ك ر ه',
    vocalized: 'وَيُكْرَهُ',
    selectedParseIndex: null,
    morphVerified: true,
    meaningHere: 'it is disliked (makrūh)',
  };
  const f1 = featuresFor(bwWrongActive, gemmaPassive, 'ويكره', null);
  assert.equal(f1.tense, 'present');
  assert.equal(f1.voice, 'passive');
  assert.equal(f1.form, 'I');
  assert.notEqual(f1.form, 'IV');
  assert.ok(bucketsFor(f1, 'sound').includes('passive'));
  assert.ok(!bucketsFor(f1, 'sound').includes('form-ii-iv'));

  // Passive without explicit form tag and rejected Buckwalter parse must NOT invent Form IV from يُـ
  const gemmaPassiveNoForm = {
    partOfSpeech: 'Verb · Present Passive (3rd m. sg.)',
    arabicTag: 'فعل مضارع مبني للمجهول',
    root: 'ك ر ه',
    vocalized: 'وَيُكْرَهُ',
    selectedParseIndex: null,
  };
  const f1b = featuresFor(bwWrongActive, gemmaPassiveNoForm, 'ويكره', null);
  assert.equal(f1b.voice, 'passive');
  assert.equal(f1b.form, null);
});

test('featuresFor: يقتدوا Form VIII, كتبتا fem-dual, ليقرأ proclitic + subjunctive', () => {
  const bwIqtadd = {
    pre: ['يَ', 'IVPref-hm-ya', 'they (people)'],
    stem: ['قْتَدّ', 'IV_V', 'cut into strips', 3344, 'ٱِقْتَدّ'],
    suf: ['ُوا', 'IVSuff-wA', '[masc.pl.]'],
  };
  const fQ = featuresFor(bwIqtadd, null, 'يقتدوا', null);
  assert.equal(fQ.form, 'VIII');
  assert.equal(fQ.person, 3);
  assert.equal(fQ.number, 'pl');
  assert.equal(fQ.gender, 'm');

  const gemmaQ = {
    partOfSpeech: 'Verb · Form VIII · Present Active (3rd m. pl.)',
    arabicTag: 'فعل مضارع منصوب (افْتَعَلَ)',
    syntaxRole: 'مضارع منصوب بأن',
    root: 'ق د و',
    vocalized: 'يَقْتَدُوا',
    selectedParseIndex: null,
    morphVerified: true,
  };
  const fQGemma = featuresFor(bwIqtadd, gemmaQ, 'يقتدوا', null);
  assert.equal(fQGemma.form, 'VIII');
  assert.equal(fQGemma.mood, 'subjunctive');
  assert.ok(bucketsFor(fQGemma, 'defective').includes('form-v-x'));

  const bwKatabta = {
    pre: ['', '', ''],
    stem: ['كَتَب', 'PV_V', 'write', 1, 'كَتَب'],
    suf: ['َتا', 'PVSuff-at', 'they (both)'],
  };
  const fK = featuresFor(bwKatabta, null, 'كتبتا', null);
  assert.equal(fK.tense, 'past');
  assert.equal(fK.number, 'dual');
  assert.equal(fK.gender, 'f');
  const bK = bucketsFor(fK, 'sound');
  assert.ok(bK.includes('fem-dual'));
  assert.ok(!bK.includes('proclitics'));

  const bwLiyaqra = {
    pre: ['لِيَ', 'IVPref-hw-liya', 'for + him/it to'],
    stem: ['قْرَأ', 'IV_V', 'read', 1, 'قَرَأ'],
    suf: ['', 'IVSuff-0', ''],
  };
  const fL = featuresFor(bwLiyaqra, null, 'ليقرأ', null);
  assert.ok(fL.proclitics.includes('لِ'));
  assert.equal(fL.mood, 'subjunctive');
  assert.ok(bucketsFor(fL, 'hamzated').includes('proclitics'));
});

test('isDrillEligible & flagEncounter: trust gate protects Learn drills', () => {
  learnDb.encounters = [];
  learnDb.flaggedLog = [];

  // 1. Ambiguous click before Gemma finishes is NOT eligible yet
  const idAmb = recordEncounter({
    word: 'ويكره',
    headword: 'أكره',
    rootLetters: 'ك ر ه',
    sentence: 'ويكره له أن يفعل ذلك',
    parseAmbiguous: true,
  });
  const encAmb = learnDb.encounters.find(e => e.id === idAmb);
  assert.equal(isDrillEligible(encAmb, 'sarf'), false);

  // 2. Once Gemma enriches with verified parse (and CAMeL didn't clash), it becomes eligible
  enrichEncounter(idAmb, {
    partOfSpeech: 'Verb · Present Passive (3rd m. sg.)',
    arabicTag: 'فعل مضارع مبني للمجهول (فَعَلَ)',
    root: 'ك ر ة',
    vocalized: 'وَيُكْرَهُ',
    meaningHere: 'it is disliked',
    selectedParseIndex: null,
    morphVerified: true,
    camelAgreement: 'agreed',
  });
  assert.equal(encAmb.rootLetters, 'ك ر ه');
  assert.equal(encAmb.root, 'كره');
  assert.equal(encAmb.feats.form, 'I');
  assert.equal(isDrillEligible(encAmb, 'sarf'), true);
  assert.equal(isDrillEligible(encAmb, 'tashkil'), true);

  // 3. CAMeL 'check' disagreement is rejected from drills
  const idSplit = recordEncounter({
    word: 'قال',
    headword: 'قال',
    rootLetters: 'ق و ل',
    sentence: 'قال الإمام',
  });
  enrichEncounter(idSplit, {
    partOfSpeech: 'Verb · Past Active',
    root: 'ق و ل',
    vocalized: 'قَالَ',
    meaningHere: 'said',
    camelAgreement: 'check',
    morphVerified: false,
  });
  assert.equal(isDrillEligible(learnDb.encounters.find(e => e.id === idSplit), 'sarf'), false);

  // 4. Quadriliteral non-triliteral nouns are excluded from Root Essence drills
  const idQuad = recordEncounter({
    word: 'فلانة',
    headword: 'فلانة',
    rootLetters: 'ف ل ا ن',
    sentence: 'فلانة بنت فلان',
  });
  assert.equal(isDrillEligible(learnDb.encounters.find(e => e.id === idQuad), 'root'), false);

  // 5. flagEncounter permanently excludes and logs
  assert.equal(flagEncounter(idAmb, 'bad-test'), true);
  assert.equal(encAmb.flagged, true);
  assert.equal(isDrillEligible(encAmb, 'sarf'), false);
  assert.equal(isDrillEligible(encAmb, 'root'), false);
  assert.equal(isDrillEligible(encAmb, 'tashkil'), false);
  assert.equal(learnDb.flaggedLog.length, 1);
  assert.equal(learnDb.flaggedLog[0].id, idAmb);
});
