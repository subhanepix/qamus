#!/usr/bin/env node
// Offline/Live Harness Accuracy Evaluator & Smoke Tester for Qalam 34-Book Web Edition
// Usage:
//   node scripts/eval-qalam.mjs --dry-run
//   ANTHROPIC_API_KEY=sk-ant-... node scripts/eval-qalam.mjs [--preset haiku_fast|haiku_think|sonnet_deep] [--limit 15]

import assert from 'node:assert/strict';
import {
  DISCIPLINE_PROFILES, QALAM_BOOKS, PDF_ONLY_QALAM_TITLES, PARSER_VERSION,
  getQalamBookMeta, normalizeTurathBook, parseOpenITIBook, parseWikisourceBook, chapterHeadingForPage,
} from '../mobile-claude/qalam-books.js';
import {
  HARNESS_VERSION, SHARED_CACHE_URL,
  detectImmediateGovernor, detectGoverningPreposition, filterParsesWithPreposition,
  preservePrintedHarakat, anchorAnalysis, analyzeWordHeadless,
} from '../mobile-claude/claude-harness.js';

const args = process.argv.slice(2);
const hasFlag = f => args.includes(f);
const argVal = (f, dflt = '') => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};

const DRY_RUN = hasFlag('--dry-run');
const PRESET = argVal('--preset', 'haiku_fast');
const LIMIT = parseInt(argVal('--limit', '0'), 10) || 0;
const WARM_CACHE = hasFlag('--warm-cache');

// Starter 15-item Qalam curriculum benchmark covering subtle morphology, prepositional iʿrāb,
// fiqh idioms, tafsīr glosses, naḥw terminology, and anti-literalism checks.
export const BENCHMARK_CASES = [
  {
    id: 'quduri-wudu-1',
    bookId: 'quduri',
    page: 1,
    chapterHeading: 'كتاب الطهارة',
    word: 'المرافق',
    sentence: 'وغسل اليدين إلى المرافق ومسح الرأس وغسل الرجلين إلى الكعبين.',
    expectedMeaning: /elbow/i,
    expectedPos: /noun|اسم/i,
    expectedCase: /genitive|مجرور|جر/i,
    expectedEndingDiacritic: '\u0650',
    notes: 'Governed by إلى -> genitive plural المرافقِ; must mean elbows (fiqh).'
  },
  {
    id: 'quduri-tahara-2',
    bookId: 'quduri',
    page: 2,
    chapterHeading: 'باب المياه',
    word: 'وقعت',
    sentence: 'وإذا وقعت نجاسة في بئر نزحت.',
    expectedMeaning: /fell|drop|occur/i,
    expectedPos: /past|verb|ماض/i,
    antiTense: /present|imperfect|مضارع/i,
    notes: 'Feminine past tense وقَعَتْ must NEVER be mislabeled present tense.'
  },
  {
    id: 'quduri-salah-3',
    bookId: 'quduri',
    page: 5,
    chapterHeading: 'باب صفة الصلاة',
    word: 'الركوع',
    sentence: 'والطمأنينة في الركوع والسجود.',
    expectedMeaning: /bowing/i,
    expectedPos: /noun|verbal|مصدر|اسم/i,
    expectedCase: /genitive|مجرور|جر/i,
    expectedEndingDiacritic: '\u0650',
    notes: 'Governed by في -> genitive الركوعِ.'
  },
  {
    id: 'jalalayn-fatiha-1',
    bookId: 'jalalayn',
    page: 1,
    chapterHeading: 'سورة الفاتحة',
    word: 'العالمين',
    sentence: '﴿الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ﴾ أي جميع الخلق.',
    expectedMeaning: /worlds|creation|creatures|universe/i,
    expectedPos: /noun|اسم/i,
    expectedCase: /genitive|مجرور|مضاف إليه/i,
    notes: 'Muḍāf ilayh in ﴿رَبِّ الْعَالَمِينَ﴾ (genitive with yāʾ).'
  },
  {
    id: 'jalalayn-baqara-2',
    bookId: 'jalalayn',
    page: 2,
    chapterHeading: 'سورة البقرة',
    word: 'المتقين',
    sentence: '﴿هُدًى لِلْمُتَّقِينَ﴾ أي الصائرين إلى التقوى بامتثال الأوامر واجتناب النواهي.',
    expectedMeaning: /pious|god-conscious|righteous|mindful/i,
    expectedPos: /noun|participle|اسم/i,
    expectedCase: /genitive|مجرور|جر/i,
    notes: 'لِـ preposition requires genitive with yāʾ.'
  },
  {
    id: 'jalalayn-waqaf-3',
    bookId: 'jalalayn',
    page: 10,
    chapterHeading: 'سورة البقرة',
    word: 'أحلنا',
    sentence: 'قَالُوا يَا مُوسَىٰ لَن نَّصْبِرَ على طعام واحد حتى تحلنا من هذا.',
    wordOverride: 'أحلَّنا',
    sentenceOverride: 'فأحلَّنا اللهُ في هذه البلدة الطيبة.',
    useOverride: true,
    expectedMeaning: /allow|permit|lawful|settle|lodge/i,
    expectedPos: /past|verb|ماض/i,
    notes: 'Form IV past + 1pl object suffix.'
  },
  {
    id: 'ajurrumiyyah-kalam-1',
    bookId: 'ajurrumiyyah',
    page: 1,
    chapterHeading: 'أنواع الكلام',
    word: 'بالخفض',
    sentence: 'فالاسم يعرف بالخفض والتنوين ودخول الألف واللام.',
    expectedMeaning: /genitive|jarr|reduction|khafd/i,
    expectedPos: /preposition|noun|جر/i,
    expectedCase: /genitive|مجرور|جر/i,
    expectedEndingDiacritic: '\u0650',
    notes: 'Technical Kūfan naḥw term الخفض governed by بـ.'
  },
  {
    id: 'ajurrumiyyah-irab-2',
    bookId: 'ajurrumiyyah',
    page: 2,
    chapterHeading: 'باب الإعراب',
    word: 'العوامل',
    sentence: 'الإعراب هو تغيير أواخر الكلم لاختلاف العوامل الداخلة عليها لفظاً أو تقديراً.',
    expectedMeaning: /governor|regent|operator|factor/i,
    expectedPos: /noun|اسم/i,
    expectedCase: /genitive|مضاف إليه|مجرور/i,
    notes: 'In naḥw, العوامل means grammatical governors, not "workers".'
  },
  {
    id: 'tahawiyyah-1',
    bookId: 'tahawiyyah-matn',
    page: 1,
    chapterHeading: 'توحيد الله',
    word: 'بلا',
    sentence: 'إن الله واحد لا شريك له ولا شيء مثله ولا شيء يعجزه.',
    wordOverride: 'يعجزه',
    useOverride: true,
    expectedMeaning: /incapacitate|defeat|overpower|weaken/i,
    expectedPos: /present|imperfect|verb|مضارع/i,
    notes: 'Form IV present verb + 3ms object suffix.'
  },
  {
    id: 'riyad-1',
    bookId: 'riyad',
    page: 1,
    chapterHeading: 'باب الإخلاص وإحضار النية',
    word: 'بالنيات',
    sentence: 'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى.',
    expectedMeaning: /intention/i,
    expectedPos: /preposition|noun|جر/i,
    expectedCase: /genitive|مجرور|جر/i,
    expectedEndingDiacritic: '\u0650',
    notes: 'Sound feminine plural genitive ends in kasrah, not fathah.'
  },
  {
    id: 'manar-anwar-1',
    bookId: 'manar-anwar',
    page: 1,
    chapterHeading: 'أصول الفقه',
    word: 'الأحكام',
    sentence: 'أصول الفقه معرفة دلائل الفقه الإجمالية وكيفية استنباط الأحكام منها.',
    expectedMeaning: /ruling|legal|judg/i,
    expectedPos: /noun|اسم/i,
    expectedCase: /genitive|مضاف إليه|مجرور/i,
    notes: 'In Uṣūl al-Fiqh, الأحكام means legal rulings.'
  },
  {
    id: 'ayyuha-walad-1',
    bookId: 'ayyuha-walad',
    page: 1,
    chapterHeading: 'الموعظة',
    word: 'أضعت',
    sentence: 'أيها الولد كم من ليال أحييتها بتكرار العلم ومطالعة الكتب وحرمت على نفسك النوم لا أدري ما كان الباعث لك إن كان نية نيل عرض الدنيا وجذب حطامها.',
    wordOverride: 'الباعث',
    useOverride: true,
    expectedMeaning: /motive|driving|incentive|prompt/i,
    expectedPos: /noun|participle|اسم/i,
    notes: 'Noun meaning motive/impetus in Ghazālī’s counsel.'
  },
  {
    id: 'mishkat-malam',
    bookId: 'mishkat',
    page: 1,
    chapterHeading: 'باب',
    word: 'مَعْلَم',
    sentence: 'وترك فيه مَعْلَماً يَهْتَدي به السالكون.',
    expectedMeaning: /landmark|signpost|guidepost|beacon|mark/i,
    antiTranslation: /^\s*(?:place|location)\s+of\s+(?:the\s+)?action\s*$/i,
    notes: 'Never output raw pattern description ("place of action") instead of real English word.'
  },
  {
    id: 'hidayah-1',
    bookId: 'hidayah',
    page: 3,
    chapterHeading: 'كتاب الطهارة',
    word: 'للشارع',
    sentence: 'التيمم شُرِعَ تيسيراً من الشارع على العباد.',
    wordOverride: 'الشارع',
    sentenceOverride: 'ثبت ذلك بخطاب الشارع.',
    useOverride: true,
    expectedMeaning: /lawgiver|legislator/i,
    expectedPos: /noun|اسم/i,
    expectedCase: /genitive|مضاف إليه|مجرور/i,
    notes: 'In classical fiqh/uṣūl, الشارع means the Lawgiver (not "the street").'
  },
  {
    id: 'qatr-sharh-1',
    bookId: 'qatr-sharh',
    page: 2,
    chapterHeading: 'الكلام وما يتألف منه',
    word: 'الابتداء',
    sentence: 'والمبتدأ مرفوع بالابتداء وعلامة رفعه الضمة الظاهرة.',
    expectedMeaning: /incipience|inchoativeness|beginning|ibtid/i,
    expectedPos: /noun|verbal|مصدر|اسم/i,
    expectedCase: /genitive|مجرور|جر/i,
    expectedEndingDiacritic: '\u0650',
    notes: 'Governed by بـ in naḥw.'
  },
];

async function runStructuralChecks() {
  console.log(`\n[1/3] Checking Qalam 34-book registry & unit guards (${HARNESS_VERSION})...`);
  assert.equal(QALAM_BOOKS.length, 37, `Expected 37 interactive Qalam entries, got ${QALAM_BOOKS.length}`);
  assert.equal(PDF_ONLY_QALAM_TITLES.length, 9, `Expected 9 PDF-only titles`);

  const seenIds = new Set();
  for (const b of QALAM_BOOKS) {
    assert.ok(b.id && !seenIds.has(b.id), `Duplicate or missing id: ${b.id}`);
    seenIds.add(b.id);
    assert.ok(DISCIPLINE_PROFILES[b.discipline], `Unknown discipline ${b.discipline} on ${b.id}`);
    assert.ok(b.titleAr && b.titleEn && b.author, `Missing titles/author on ${b.id}`);
    if (b.source === 'turath') assert.ok(Number.isInteger(b.turathId), `Invalid turathId on ${b.id}`);
    else if (b.source === 'openiti') assert.ok(b.url?.startsWith('https://'), `Invalid OpenITI url on ${b.id}`);
    else if (b.source === 'wikisource') assert.ok(b.wikiTitle, `Invalid wikiTitle on ${b.id}`);
    else if (b.source === 'external') assert.ok(b.externalUrl?.startsWith('https://'), `Invalid externalUrl on ${b.id}`);
    else throw new Error(`Unknown source ${b.source} on ${b.id}`);
  }
  console.log(`  ✓ Registry OK: 34 books across ${Object.keys(DISCIPLINE_PROFILES).length} disciplines + 9 PDF-only titles.`);

  // Unit tests for harness linguistic & deterministic guards
  assert.equal(detectGoverningPreposition('إلى المرافق ومسح الرأس', 'المرافق', 1), 'إلى');
  assert.equal(detectGoverningPreposition('مِنْ كلامِ العرب', 'كلام', 1), 'من');
  assert.equal(detectGoverningPreposition('على سطح البيت', 'سطح', 1), 'على');

  // With preposition 'في', verbal stems (PV/IV/CV) are rejected while noun stems remain
  const filtered = filterParsesWithPreposition([
    { tag: 'PV', root: 'ف ع ل', segments: [{ role: 'stem', ar: 'وقعت', gloss: 'verb test' }] },
    { tag: 'NOUN', root: 'ف ع ل', segments: [{ role: 'stem', ar: 'وقعت', gloss: 'noun test' }] },
  ], 'في');
  assert.equal(filtered.parses.length, 1, 'Expected verbal parse rejected after preposition في');
  assert.equal(filtered.parses[0].tag, 'NOUN');

  // Feminine past tense -تْ guard + isGrammarOnlyNote + enforceGenitiveEnding
  const anchoredPast = anchorAnalysis({
    parseIndex: 0,
    vocalized: 'وَقَعَتْ',
    root: 'و ق ع',
    posEnglish: 'Present verb (imperfect)',
    posArabic: 'فعل مضارع',
    contextualMeaning: 'fell',
    contextualNote: 'Past tense passive verb in the sentence.',
    syntaxRole: 'verb',
  }, 'وقعت', { parsesLength: 1, presetId: 'haiku_fast' });
  assert.ok(/Past verb/i.test(anchoredPast.partOfSpeech), `Expected past verb correction, got ${anchoredPast.partOfSpeech}`);
  assert.ok(/ماضٍ/.test(anchoredPast.arabicTag), `Expected فعل ماضٍ correction, got ${anchoredPast.arabicTag}`);
  assert.equal(anchoredPast.contextNote, null, 'Expected grammar-only contextualNote nulled');
  assert.equal(anchoredPast.presetId, 'haiku_fast');

  // Genitive ending correction & printed harakat preservation
  const anchoredGen = anchorAnalysis({
    vocalized: 'المَرافِقُ',
    posEnglish: 'noun',
    posArabic: 'اسم',
    contextualMeaning: 'the elbows',
    syntaxRole: 'genitive noun',
  }, 'المرافق', { governingPreposition: 'إلى' });
  assert.equal(anchoredGen.vocalized, 'المَرافِقِ', 'Expected nominal nominative after إلى repaired to kasrah');
  assert.equal(preservePrintedHarakat('فَلَدَغَ', 'فلُدِغَ'), 'فَلُدِغَ');

  // qalam-v2.1: governor detection (inna sister, passive verb), cross-field reconciliation,
  // modifiers vs following preposition cleanup, deduplicated args, untranslated clauseTranslation guard
  const govInna = detectImmediateGovernor('اعلم أن منشور النصيحة يكتب', 'منشور', 1);
  assert.equal(govInna?.kind, 'inna_sister', 'Expected إن/أن sister detection before منشور');
  const govPassive = detectImmediateGovernor('ولا يتوهم تواطؤهم على الكذب', 'تواطؤهم', 1);
  assert.equal(govPassive?.kind, 'passive_verb', 'Expected passive verb cue before تواطؤهم');

  const anchoredV21 = anchorAnalysis({
    vocalized: 'مَنْشُورُ',
    vocalizedClause: 'أَنَّ مَنْشُورَ النَّصِيحَةِ يُكْتَبُ',
    clauseTranslation: 'نقول في توحيد الله معتقدين',
    posEnglish: 'Passive participle',
    posArabic: 'اسم مفعول',
    contextualMeaning: 'decree of counsel',
    syntaxRole: 'Topic (مبتدأ مرفوع)',
    modifiersActingOnIt: [
      { particle: 'على', role: 'Prepositional complement', effect: 'follows word' },
      { particle: 'ـه', role: 'None applicable', effect: 'hallucinated' },
      { particle: 'أنَّ', role: 'Accusative particle', effect: 'renders accusative' },
    ],
    syntaxArguments: [
      { relation: 'Mudaf ilayh', arabic: 'النصيحة', note: 'first' },
      { relation: 'Mudaf ilayh duplicate', arabic: 'النَّصِيحَةِ', note: 'dup' },
    ],
    uncertaintyNote: 'parseIndex left null because Buckwalter...',
  }, 'منشور', { sentence: 'أَنَّ منشور النصيحة يكتب على الورق', governor: govInna });
  assert.equal(anchoredV21.vocalized, 'مَنْشُورَ', 'Expected مَنْشُورُ reconciled to مَنْشُورَ via clause + governor');
  assert.ok(/اسم أن منصوب/i.test(anchoredV21.syntaxRole), `Expected اسم أن منصوب repair, got ${anchoredV21.syntaxRole}`);
  assert.equal(anchoredV21.clauseTranslation, '', 'Expected untranslated Arabic clauseTranslation cleared');
  assert.equal(anchoredV21.ambiguityNote, null, 'Expected parseIndex meta note cleared');
  assert.equal(anchoredV21.actingOnIt.length, 1, 'Expected placeholder and following prep removed from actingOnIt');
  assert.equal(anchoredV21.arguments.length, 2, 'Expected deduped النصيحة + promoted على');

  // Book parser artifact cleanup (OpenITI CHECK & Wikisource __NOEDITSECTION__) + PARSER_VERSION
  assert.equal(PARSER_VERSION, 3);
  const oitClean = parseOpenITIBook('#META#Header#End#\n### | CHECK [متن المنار1]\nأما الكتاب فالقرآن', getQalamBookMeta('manar-anwar'));
  assert.ok(!/CHECK/.test(oitClean.pages[0].text), 'OpenITI CHECK artifact should be stripped');
  assert.equal(oitClean.parserVersion, PARSER_VERSION);
  const wikiClean = parseWikisourceBook('__لاتحريرقسم__\nاعلم أيها الولد', getQalamBookMeta('ayyuha-walad'));
  assert.ok(!/__/.test(wikiClean.pages[0].text), 'Wikisource __NOEDITSECTION__ artifact should be stripped');

  // qalam-v2.2: double-tanwīn collapse, Five Verbs guard, non-governing modifier filter
  assert.equal(preservePrintedHarakat('مُفْلِسًا', 'مُفْلِساً'), 'مُفْلِسًا');
  const v5Anchored = anchorAnalysis({
    vocalized: 'يَدْخُلَانِ',
    posEnglish: 'present verb',
    posArabic: 'فعل مضارع',
    contextualMeaning: 'enter',
    syntaxRole: 'Predicate verb (مرفوع بالألف لأنه مثنى)',
    modifiersActingOnIt: [
      { particle: 'وَ', role: 'conjunction', effect: 'joins the clause without affecting form' },
    ],
  }, 'يدخلان', { sentence: 'الكعبان يدخلان في الغسل' });
  assert.ok(/ثبوت النون/.test(v5Anchored.syntaxRole), `Expected Five Verbs ثبوت النون repair, got ${v5Anchored.syntaxRole}`);
  assert.equal(v5Anchored.actingOnIt.length, 0, 'Expected non-governing conjunction stripped from actingOnIt');

  console.log('  ✓ Harness guards OK (qalam-v2.2): governors, cross-field iʿrāb, Five Verbs, double-tanwīn, actingOnIt/arg cleanup, OpenITI/Wikisource cleanup.');
}

async function runLiveSourceFetchChecks() {
  console.log('\n[2/3] Fetching & parsing sample live texts (Turath, OpenITI, Wikisource)...');
  const sampleIds = ['quduri', 'jalalayn', 'ajurrumiyyah', 'manar-anwar', 'ayyuha-walad'];
  for (const id of sampleIds) {
    const meta = getQalamBookMeta(id);
    assert.ok(meta, `Missing ${id}`);
    let bookData;
    if (meta.source === 'turath') {
      const r = await fetch(`https://files.turath.io/books-v3/${meta.turathId}.json`);
      assert.equal(r.status, 200, `Turath HTTP ${r.status} for ${id}`);
      bookData = normalizeTurathBook(await r.json(), meta);
    } else if (meta.source === 'openiti') {
      const r = await fetch(meta.url);
      assert.equal(r.status, 200, `OpenITI HTTP ${r.status} for ${id}`);
      bookData = parseOpenITIBook(await r.text(), meta);
    } else if (meta.source === 'wikisource') {
      const url = `https://ar.wikisource.org/w/api.php?action=query&titles=${encodeURIComponent(meta.wikiTitle)}&prop=revisions&rvprop=content&rvslots=main&format=json&origin=*`;
      const r = await fetch(url);
      assert.equal(r.status, 200, `Wikisource HTTP ${r.status} for ${id}`);
      const d = await r.json();
      const firstPage = Object.values(d?.query?.pages || {})[0];
      const txt = firstPage?.revisions?.[0]?.slots?.main?.['*'] || firstPage?.revisions?.[0]?.['*'] || '';
      bookData = parseWikisourceBook(txt, meta);
    }
    assert.ok(bookData.pageCount >= 1, `${id}: expected >= 1 page`);
    assert.ok(/[\u0621-\u064A]/.test(bookData.pages[0].text), `${id}: first page lacks Arabic letters`);
    const chap = chapterHeadingForPage(bookData, Math.min(2, bookData.pageCount));
    console.log(`  ✓ ${meta.titleEn} (${meta.source}): ${bookData.pageCount} pages, ${bookData.toc.length} TOC entries${chap ? `, sample heading="${chap.slice(0, 32)}"` : ''}`);
  }
}

async function runBenchmarkChecks() {
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  if (DRY_RUN || !apiKey) {
    console.log('\n[3/3] Benchmark suite schema validation (--dry-run)...');
    for (const c of BENCHMARK_CASES) {
      assert.ok(getQalamBookMeta(c.bookId), `Unknown bookId in benchmark: ${c.bookId}`);
      assert.ok((c.wordOverride || c.word) && (c.sentenceOverride || c.sentence), `Missing word/sentence in ${c.id}`);
      assert.ok(c.expectedMeaning instanceof RegExp, `Missing expectedMeaning regex in ${c.id}`);
    }
    console.log(`  ✓ ${BENCHMARK_CASES.length} benchmark cases verified cleanly (pass ANTHROPIC_API_KEY=sk-ant-... without --dry-run for live Claude evaluation).`);
    return;
  }

  const cases = LIMIT > 0 ? BENCHMARK_CASES.slice(0, LIMIT) : BENCHMARK_CASES;
  console.log(`\n[3/3] Running live Claude benchmark (${cases.length} cases · preset=${PRESET})...`);
  let passed = 0;
  let totalCost = 0;

  for (const c of cases) {
    const meta = getQalamBookMeta(c.bookId);
    const word = c.useOverride && c.wordOverride ? c.wordOverride : c.word;
    const sentence = c.useOverride && c.sentenceOverride ? c.sentenceOverride : c.sentence;
    try {
      const res = await analyzeWordHeadless({
        apiKey,
        word,
        sentence,
        surrounding: sentence,
        occurrence: 1,
        pageText: sentence,
        presetId: PRESET,
        bookContext: {
          bookId: meta.id,
          titleAr: meta.titleAr,
          titleEn: meta.titleEn,
          author: meta.author,
          discipline: meta.discipline,
          chapterHeading: c.chapterHeading,
          page: c.page,
        },
      });
      totalCost += res.estCostUsd || 0;
      const errs = [];
      if (!c.expectedMeaning.test(res.meaningHere || '')) errs.push(`meaningHere="${res.meaningHere}" did not match ${c.expectedMeaning}`);
      if (c.antiTranslation && c.antiTranslation.test(res.meaningHere || '')) errs.push(`meaningHere triggered antiTranslation "${res.meaningHere}"`);
      if (c.expectedPos && !c.expectedPos.test(`${res.partOfSpeech} ${res.arabicTag}`)) errs.push(`POS="${res.partOfSpeech} / ${res.arabicTag}" did not match ${c.expectedPos}`);
      if (c.antiTense && c.antiTense.test(`${res.partOfSpeech} ${res.arabicTag}`)) errs.push(`POS triggered antiTense "${res.partOfSpeech}"`);
      if (c.expectedCase && !c.expectedCase.test(`${res.syntaxRole} ${res.arabicTag}`)) errs.push(`syntaxRole="${res.syntaxRole}" did not match ${c.expectedCase}`);
      if (c.expectedEndingDiacritic && !(res.vocalized || '').endsWith(c.expectedEndingDiacritic)) errs.push(`vocalized="${res.vocalized}" missing ending diacritic`);

      if (!errs.length) {
        passed++;
        console.log(`  ✓ [${c.id}] ${word} -> "${res.meaningHere}" (${res.wallSec}s)`);
      } else {
        console.log(`  ✗ [${c.id}] ${word} FAILED: ${errs.join('; ')}`);
      }
    } catch (err) {
      console.log(`  ✗ [${c.id}] ERROR: ${err.message}`);
    }
  }
  const pct = Math.round((passed / cases.length) * 100);
  console.log(`\nScore: ${passed}/${cases.length} (${pct}%) · est. cost: $${totalCost.toFixed(4)} · shared cache URL: ${SHARED_CACHE_URL}`);
  if (WARM_CACHE) console.log('(--warm-cache requested: upload passing book entries when running per-page tokenizer)');
  if (pct < 85) process.exitCode = 1;
}

await runStructuralChecks();
await runLiveSourceFetchChecks();
await runBenchmarkChecks();
