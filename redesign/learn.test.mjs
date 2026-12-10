// Node checks for the Learn rework: fair attribution, probes, patterns, decode sessions and coverage.
// Run: node --test redesign/learn.test.mjs   (loads the real dictionary data from data/)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let eng, L, S, P;

const DAY = 86400000;
const cardsFor = roots => roots.map((r, i) => ({ id: `c${i}`, w: r, head: r, root: r, created: 0, reps: 3 }));

function resetDb() {
  Object.assign(L.learnDb, {
    words: {}, roots: {}, sessions: [], encounters: [], skills: {}, flaggedLog: [], probes: {}, attribV: 1,
    coverageLog: [], goalLog: [], decodeSeen: [], decodeLog: [], decodeStats: { byType: {}, byForm: {} },
    milestones: {}, seen: {}, readPages: {}, lastRead: null,
  });
  L.learnDb.settings = { scaffold: 'smart', studyMode: false, weeklyGoal: { on: true, size: 5 } };
}

// A verified, drill-ready encounter like the ones enrichEncounter produces.
function enc({ word, root, feats, at = Date.now(), pageKey = 'text:t1', trip, tripExplicit = false, attribV }) {
  const rootType = S.rootType([...root].join(' '));
  return {
    id: 'e' + Math.random().toString(36).slice(2), at, fv: 2, word, headword: word, root, rootLetters: [...root].join(' '),
    rootType, feats, buckets: S.bucketsFor(feats, rootType), sentence: `${word} في الجملة ${pageKey}`, pageKey,
    meaningHere: 'x', vocalized: word, analyzed: true, verified: true, trip: trip || 'word', tripExplicit, attribV,
  };
}

const PAST_3MS = { tense: 'past', voice: 'active', person: 3, number: 'sg', gender: 'm', mood: null, form: 'I', proclitics: [], attachedPronoun: null };
const PAST_1SG = { ...PAST_3MS, person: 1, gender: null };
const PASSIVE = { ...PAST_3MS, voice: 'passive' };

test.before(async () => {
  globalThis.fetch = async url => {
    const txt = fs.readFileSync(path.resolve(ROOT, String(url)), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(txt) };
  };
  globalThis.window = { requestIdleCallback: null, addEventListener() {} };
  globalThis.document = { addEventListener() {}, hidden: false };
  eng = await import('../engine.js');
  await eng.initEngine();
  await eng.loadAllHw();
  L = await import('./learn.js');
  S = await import('./sarf.js');
  P = await import('./patterns.js');
});

test('markedness: plain forms never count, marked ones do', () => {
  assert.equal(S.bucketMarkedness('hollow', PAST_3MS, 'hollow'), 0, 'قَالَ is plain');
  assert.equal(S.bucketMarkedness('hollow', PAST_1SG, 'hollow'), 1, 'قُلْتُ shortens');
  assert.equal(S.bucketMarkedness('hollow', PASSIVE, 'hollow'), 1, 'قِيلَ is passive');
  assert.equal(S.bucketMarkedness('assimilated', PAST_3MS, 'assimilated'), 0, 'وَجَدَ is plain');
  assert.ok(S.bucketMarkedness('assimilated', { ...PAST_3MS, tense: 'present' }, 'assimilated') > 0, 'يَجِدُ drops و');
});

test('a click on an unknown root is a vocabulary slip, never a ṣarf slip', () => {
  resetDb();
  L.setCardsProvider(() => []);
  for (let i = 0; i < 5; i++) L.learnDb.encounters.push(enc({ word: 'قِيلَ', root: 'قول', feats: PASSIVE, pageKey: `text:p${i}`, at: Date.now() - (10 - i) * 1000 }));
  // Fresh encounters from before this version get re-scored.
  for (const e of L.learnDb.encounters) e.trip = 'form';
  L.learnDb.attribV = 0;
  const { allSarfSpots } = L.rankWeakSpots({ cards: [] });
  // The first 3 clicks were on a root you didn't know; only clicks 4 and 5 (root met on 3 pages) can be form slips.
  const tripped = L.learnDb.encounters.map(e => e.trip);
  assert.deepEqual(tripped.slice(0, 3), ['word', 'word', 'word']);
  assert.deepEqual(tripped.slice(3), ['form', 'form']);
  const passive = allSarfSpots.find(s => s.id === 'passive');
  assert.ok(passive, 'two marked slips on a known root raise a suspicion');
  assert.equal(passive.status, 'suspected');
  assert.equal(passive.total, 2);
});

test('plain hollow verbs never raise a weak spot, even with a known root', () => {
  resetDb();
  const cards = cardsFor(['قول']);
  L.setCardsProvider(() => cards);
  for (let i = 0; i < 6; i++) L.learnDb.encounters.push(enc({ word: 'قَالَ', root: 'قول', feats: PAST_3MS, pageKey: `text:p${i}`, at: Date.now() - i * 1000, trip: 'form', tripExplicit: true }));
  const { allSarfSpots } = L.rankWeakSpots({ cards });
  assert.equal(allSarfSpots.find(s => s.id === 'hollow'), undefined);
});

test('probe: passing dismisses the suspicion, failing confirms it', () => {
  resetDb();
  const cards = cardsFor(['قول']);
  L.setCardsProvider(() => cards);
  const add = () => { for (let i = 0; i < 3; i++) L.learnDb.encounters.push(enc({ word: 'قِيلَ', root: 'قول', feats: PASSIVE, pageKey: `text:q${i}`, at: Date.now() - 5000 + i, trip: 'form', attribV: 1 })); };
  add();
  assert.equal(L.rankWeakSpots({ cards }).allSarfSpots.find(s => s.id === 'passive')?.status, 'suspected');
  L.recordProbeResult('passive', 2, 3);
  assert.equal(L.rankWeakSpots({ cards }).allSarfSpots.find(s => s.id === 'passive'), undefined, 'old slips are cleared');
  L.recordProbeResult('passive', 0, 3);
  L.learnDb.encounters = [];
  add();
  // A confirmed weakness only lists slips you've actually had.
  for (const e of L.learnDb.encounters) e.at = Date.now() + 10;
  assert.equal(L.rankWeakSpots({ cards }).allSarfSpots.find(s => s.id === 'passive')?.status, 'confirmed');
});

test('patterns: real words map to the right wazn', () => {
  assert.equal(P.patternOf('majlis', 'جلس'), 'mafil');
  assert.equal(P.patternOf('kātib', 'كتب'), 'faail');
  assert.equal(P.patternOf('maktūb', 'كتب'), 'mafuul');
  assert.equal(P.patternOf('istiḡfār', 'غفر'), 'istifaal');
  assert.equal(P.patternOf('qāla', 'قول'), null, 'weak roots are left out');
  assert.equal(P.vocalizeWithPattern('mafuul', 'عبد'), 'مَعْبُود', 'root letters equal to ع/ل are substituted once');
});

test('decode session: new words from known roots, worked example first, never a card', () => {
  resetDb();
  const cards = cardsFor(['كتب', 'علم', 'غفر', 'سلم', 'درس', 'عمل', 'قتل', 'نصر']);
  L.setCardsProvider(() => cards);
  const s = L.buildLearnSession({ cards, texts: [{ body: 'جلس الطالب في المكتبة يقرأ كتابا عن المغفرة.' }] });
  const decode = s.items.filter(it => it.type === 'decode');
  assert.ok(decode.length >= 3, `expected decode items, got ${s.items.map(i => i.type).join(',')}`);
  const cardWords = new Set(cards.map(c => eng.norm(c.w)));
  for (const it of decode) {
    assert.equal(it.stage, 'worked');
    assert.ok(!cardWords.has(eng.norm(it.bare)), `${it.bare} is a card`);
    assert.equal(it.meaningChoices.length >= 3, true);
    assert.ok(it.meaningChoices.includes(it.gloss));
    assert.ok(it.patternChoices.some(c => c.key === it.skillKey));
  }
  assert.ok(decode.length <= 3, 'at most 3 new patterns a day');
  // Grading a worked example opens the pattern; the next one is guided.
  L.gradeDecode(decode[0]);
  assert.equal(L.decodeStage(decode[0].skillKey), 'guided');
});

test('coverage: read-past words count, unknown roots are listed', () => {
  resetDb();
  L.setCardsProvider(() => []);
  const words = ['في', 'المسجد', 'كتب', 'الطالب', 'الدرس'];
  const before = L.estimateCoverage(words, { cards: [] });
  L.recordPageRead({ pageKey: 'text:a', words: words.map(w => eng.norm(w)), tapped: [], dwellMs: 60000 });
  L.learnDb.readPages = {};
  L.recordPageRead({ pageKey: 'text:b', words: words.map(w => eng.norm(w)), tapped: [], dwellMs: 60000 });
  const after = L.estimateCoverage(words, { cards: [] });
  assert.ok(after.pct > before.pct, `${before.pct} → ${after.pct}`);
  assert.equal(after.pct, 100);
  assert.ok(before.unknownRoots.size >= 2);
});

test('weekly goal can be turned off and counts this week only', () => {
  resetDb();
  L.setWeeklyGoal({ on: false, size: 3 });
  assert.deepEqual(L.getWeeklyGoal(), { on: false, size: 3 });
  L.learnDb.goalLog = [Date.now() - 30 * DAY];
  L.recordSessionDone();
  assert.equal(L.weeklyProgress().done, 1);
});

test('checkRootGuess & explainRootMiss handle doubled, hamza, and prefix traps', () => {
  assert.equal(L.checkRootGuess('ح ل ل', 'ح ل ل'), true);
  assert.equal(L.checkRootGuess('حلل', 'ح ل ل'), true);
  assert.equal(L.checkRootGuess('حل', 'ح ل ل'), true, 'geminate shorthand accepted');
  assert.equal(L.checkRootGuess('أمن', 'ء م ن'), true, 'hamza carrier equivalence');
  assert.equal(L.checkRootGuess('أحل', 'ح ل ل'), false, 'extra prefix أ rejected');
  assert.equal(L.checkRootGuess('', 'ح ل ل'), false);

  const prefixMsg = L.explainRootMiss('أحل', 'ح ل ل', 'أحلنا');
  assert.match(prefixMsg, /prefix/i);
  const hollowMsg = L.explainRootMiss('قال', 'ق و ل', 'قال');
  assert.match(hollowMsg, /و or ي/);
});

function modelFor(q) {
  const res = eng.resolveQuery(q);
  assert.ok(res && res.kind === 'roots', `expected roots for ${q}, got ${res?.kind}`);
  return {
    kind: 'roots',
    word: res.q || q,
    roots: (res.roots || []).map(id => {
      const r = eng.state.byId.get(id);
      return { id, letters: r ? [...r[1]].join(' ') : '' };
    }).filter(x => x.letters),
    parses: [],
    answers: [],
    sources: { particles: res.opt?.particles || [] },
  };
}

test('buildStudyChallenge handles أحلنا (Form IV doubled ح ل ل + هو + object ـنا trap)', () => {
  resetDb();
  const model = modelFor('أَحَلَّنَا');
  const analysis = { root: 'ح ل ل', partOfSpeech: 'Verb · Form IV · Past Active', vocalized: 'أَحَلَّنَا', meaningHere: 'He settled us' };
  const ch = L.buildStudyChallenge({ word: 'أَحَلَّنَا', model, analysis });
  assert.equal(ch.active, true);
  assert.equal(ch.root, 'حلل');
  assert.equal(ch.expectedForm, 'IV');
  assert.equal(ch.adaptiveRootMode, 'choices', 'non-sound root starts scaffolded with choices');
  assert.ok(ch.conjChallenge, 'detects ـنا object trap');
  assert.equal(ch.conjChallenge.kind, 'geminate-na');
  assert.match(ch.conjChallenge.correct, /ـنَا/);
  assert.match(ch.conjChallenge.trapNote, /أَحْلَلْنَا/);
});

test('recordDecodeAttempt flips adaptive mode to free typing & feeds homework/atlas', () => {
  resetDb();
  const cards = cardsFor(['كتب', 'علم']);
  L.setCardsProvider(() => cards);
  // 1) Missed decode appears in Homework feed missed list
  L.recordDecodeAttempt({ word: 'أحلّنا', headword: 'أحل', rootLetters: 'ح ل ل', rootType: 'doubled', rootOk: false, formOk: false, formExpected: 'IV', gloss: 'settled us' });
  let feed = L.buildHomeworkFeed({ cards });
  assert.equal(feed.missed.length, 1);
  assert.equal(feed.recent.length, 1);

  // 2) After 3 clean doubled-root decodes, adaptiveRootMode shifts from choices -> type
  L.recordDecodeAttempt({ word: 'أحلّنا', headword: 'أحل', rootLetters: 'ح ل ل', rootType: 'doubled', rootOk: true, formOk: true, formExpected: 'IV', gloss: 'settled us' });
  L.recordDecodeAttempt({ word: 'ردّ', headword: 'رد', rootLetters: 'ر د د', rootType: 'doubled', rootOk: true, formOk: true, formExpected: 'I', gloss: 'returned' });
  L.recordDecodeAttempt({ word: 'مرّ', headword: 'مر', rootLetters: 'م ر ر', rootType: 'doubled', rootOk: true, formOk: true, formExpected: 'I', gloss: 'passed' });

  feed = L.buildHomeworkFeed({ cards });
  assert.equal(feed.missed.length, 0, 'resolved retry clears missed decode');
  const model = modelFor('أَحَلَّنَا');
  const ch2 = L.buildStudyChallenge({ word: 'أَحَلَّنَا', model, analysis: { root: 'ح ل ل', vocalized: 'أَحَلَّنَا' } });
  assert.equal(ch2.adaptiveRootMode, 'type', '3+ successful doubled decodes earn free-typing mode');

  const atlasWeak = L.buildRootAtlas({ cards, filter: 'weak' });
  assert.ok(atlasWeak.items.some(x => x.root === 'حلل'));
  const atlasPartial = L.buildRootAtlas({ cards, filter: 'partial' });
  assert.ok(atlasPartial.items.some(x => x.root === 'كتب' || x.root === 'علم'));
});

test('selectDecodeGloss & buildDecodeItem avoid pattern-parrot traps on مَعْلَم and clean rootCore', () => {
  resetDb();
  const cards = cardsFor(['علم', 'كتب', 'سجد', 'دخل']);
  L.setCardsProvider(() => cards);

  // 1) selectDecodeGloss on مَعْلَم demotes generic "place, abode, locality"
  const rawMalam = 'ma‘lam pl. معالم ma‘ālim2 place, abode, locality, spot; track, trace; landmark, mark, distinguishing mark, characteristic; road sign, signpost';
  const sel = L.selectDecodeGloss(rawMalam, 'ma‘lam', 'mafal');
  assert.notEqual(sel.gloss, 'place, abode, locality');
  assert.match(sel.gloss, /landmark|mark|track/i);
  assert.match(sel.altSenses, /place/i);
  assert.equal(sel.isParrot, false);

  // 2) patternedFamily + buildDecodeItem give clean rootCore and homograph twin مُعَلِّم
  const fam = L.patternedFamily('علم');
  const malam = fam.find(d => d.patternId === 'mafal' && d.translit === 'ma‘lam');
  assert.ok(malam, 'expected ma‘lam in علم patternedFamily');
  assert.doesNotMatch(malam.gloss, /^place,\s*abode/i);
  assert.ok(malam.homographNote, 'expected homographNote for unvocalized معلم');
  assert.match(malam.homographNote.gloss, /teacher/i);

  const ctx = L.decodeCandidates({ cards });
  const item = L.buildDecodeItem({ ...malam, root: 'علم', sentence: '', inTexts: false }, ctx);
  assert.ok(item);
  assert.match(item.rootCore, /to know/i);
  assert.doesNotMatch(item.rootCore, /‘alima a \('ilm\)/i, 'Step 1 rootCore strips repeated transliteration/hints');

  // 3) Transparent non-parrot مَفْعَل / مَفْعِل words preserve concrete primary senses
  const maktab = L.patternedFamily('كتب').find(d => d.patternId === 'mafal' && d.translit === 'maktab');
  assert.ok(maktab && /office|desk/i.test(maktab.gloss), `expected office/desk for maktab, got ${maktab?.gloss}`);
  const masjid = L.patternedFamily('سجد').find(d => d.patternId === 'mafil');
  assert.ok(masjid && /mosque|prostration/i.test(masjid.gloss), `expected mosque for masjid, got ${masjid?.gloss}`);
});

test.after(() => setTimeout(() => process.exit(0), 50));
