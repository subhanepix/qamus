// Unit tests for the Qamus lexicographic engine: SPEC §8 regression lookups,
// curated Particles & Harf Jarr distinction, and soft tashkeel prioritization.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
let eng;

test.before(async () => {
  globalThis.fetch = async url => {
    const full = path.resolve(ROOT, String(url));
    const txt = fs.readFileSync(full, 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(txt) };
  };
  globalThis.window = { requestIdleCallback: null };
  eng = await import('../engine.js');
  await eng.initEngine();
});

test('SPEC §8 regression lookups resolve to expected roots', () => {
  const cases = [
    ['كتاب', 'ك ت ب'],
    ['ءكل', 'ا ك ل'],
    ['مسءلة', 'س ا ل'],
    ['سءال', 'س ا ل'],
    ['وسيكتبونها', 'ك ت ب'],
    ['بالكتاب', 'ك ت ب'],
    ['فقالوا', 'ق و ل'],
    ['يستغفرون', 'غ ف ر'],
    ['علمتموهن', 'ع ل م'],
    ['اخذتموه', 'ا خ ذ'],
    ['مدرسة', 'د ر س'],
    ['ك ت ب', 'ك ت ب'],
  ];
  for (const [q, expected] of cases) {
    const res = eng.resolveQuery(q);
    assert.equal(res.kind, 'roots', `${q} should resolve as roots`);
    const got = res.roots.map(id => [...eng.norm(eng.state.byId.get(id)[1])].join(' '));
    assert.ok(got.includes(expected), `${q} -> got [${got.join(', ')}], expected ${expected}`);
  }
  const kt = eng.resolveQuery('كتاتيب');
  assert.ok(kt.opt?.wikt?.length > 0, 'كتاتيب should match Wiktionary');
  const tn = eng.resolveQuery('التناوش');
  assert.equal(tn.opt?.retry?.word, 'تناوش', 'التناوش should retry without ال');
});

test('Curated particles & harf jarr distinguish function words from roots', () => {
  const cases = [
    ['إِنَّ', 'إِنَّ'],
    ['إنّ', 'إِنَّ'],
    ['أَنَّ', 'أَنَّ'],
    ['أَنْ', 'أَنْ'],
    ['إِنْ', 'إِنْ'],
    ['لِ', 'لِ'],
    ['لَ', 'لَ'],
    ['مِنْ', 'مِنْ'],
    ['مَنْ', 'مَنْ'],
    ['بِ', 'بِ'],
    ['ثُمَّ', 'ثُمَّ'],
    ['ثَمَّ', 'ثَمَّ'],
  ];
  for (const [q, expectedTop] of cases) {
    const res = eng.resolveQuery(q);
    assert.equal(res.opt?.particles?.[0]?.ar, expectedTop, `${q} should pin ${expectedTop} first`);
  }
  const unvoweled = eng.resolveQuery('ان');
  assert.ok(unvoweled.opt.particles.length >= 4, 'unvoweled ان returns all 4 particles');
  const sug = eng.suggestions('إِنَّ');
  assert.equal(sug[0][2], 'p');
  assert.equal(sug[0][1], 'إِنَّ');
});

test('Soft tashkeel prioritization promotes exact matches without breaking wrong tashkeel', () => {
  const trs = q => [...(eng.resolveQuery(q).opt?.exactHits || [])].map(id => eng.state.byId.get(id)?.[6]);

  assert.deepEqual(trs('عَلِمَ'), ['‘alima']);
  assert.deepEqual(trs('عِلْم'), ['‘ilm']);
  assert.deepEqual(trs('عَلَم'), ['‘alam']);
  // Partial tashkeel works
  assert.deepEqual(trs('عِلم'), ['‘ilm']);

  // Wrong tashkeel still returns full root results gracefully
  const wrong = eng.resolveQuery('عُلْم');
  assert.equal(wrong.kind, 'roots');
  assert.ok(wrong.roots.length > 0);
  assert.equal(wrong.opt.exactHits.size, 0);

  // Autocomplete puts exact tashkeel match #1
  const sug = eng.suggestions('عِلْم');
  assert.equal(sug[0][2], 'h');
  assert.equal(eng.state.byId.get(+sug[0][3])[6], '‘ilm');
});

test('A hamza typed with a prefix or ending keeps the headword with that hamza (مؤمن, not مأمن)', () => {
  const hits = q => [...(eng.resolveQuery(q).opt?.hits || [])].map(id => eng.state.byId.get(id)?.[6]);
  assert.deepEqual(hits('المؤمنين'), ['mu’min']);
  assert.deepEqual(hits('بالمؤمن'), ['mu’min']);
  assert.ok(hits('المكتبة').includes('maktaba'));              // no hamza typed: nothing is dropped
  assert.ok(hits('يؤمنون').length > 1);                         // the hamza moves in conjugation: nothing is dropped
  assert.equal(eng.hamzaFit('المؤمنين', 'مامن'), 'clash');
  assert.equal(eng.hamzaFit('المؤمنين', 'مؤمن'), 'same');
  assert.equal(eng.hamzaFit('المأمن', 'مامن'), '');
});

// Guard: the hit order already puts the verbal root entry first; keep it that way.
test('A verbal reading leads with the Form I root entry, not a noun with the same letters', () => {
  const lead = q => {
    const res = eng.resolveQuery(q);
    return eng.state.byId.get([...res.opt.hits][0])?.[6];
  };
  assert.equal(lead('يقرأ'), 'qara’a');        // "he reads", not qur’ "menses"
  assert.equal(lead('يقرأُ'), 'qara’a');
  assert.equal(lead('يعرفها'), '‘arafa');      // "he knows it", not ‘arf "fragrance"
  assert.equal(lead('كتاب'), 'kitāb');          // a direct spelling still comes first
  // Reordering never changes which roots a word resolves to
  const roots = q => eng.resolveQuery(q).roots.map(id => eng.norm(eng.state.byId.get(id)[1]));
  assert.ok(roots('يقرأ').includes('قرا'));
});

test('و or ف glued to a particle reads as that particle (فلمّا is فَ + لَمَّا, not فلم "film")', () => {
  const ps = q => (eng.resolveQuery(q).opt?.particles || []).map(p => [p.ar, p._prefix]);
  assert.deepEqual(ps('فلمّا')[0], ['لَمَّا', 'ف']);
  assert.deepEqual(ps('فلما')[0], ['لَمَّا', 'ف']);
  assert.ok(ps('ولكن').some(([ar, pre]) => eng.norm(ar) === 'لكن' && pre === 'و'));
  assert.ok(ps('وإن').some(([, pre]) => pre === 'و'));
  // Words that only look like و/ف + something keep their normal reading
  assert.deepEqual(ps('فيه'), []);
  assert.deepEqual(ps('وجد'), []);
  // A particle found directly carries no prefix
  assert.equal(ps('في')[0]?.[1], undefined);
});

test('laneHtml cleans verses, tables, separators, and presentation-form aorist vowels', () => {
  const sample = 'كَتَبَهُ 1 , aor. \uFE79, [inf. n. === as a subst.,] <center><h3>وَلَيْلَةٍ</h3></center> ___ <table><tbody><tr><td rowspan="2">A</td></tr></tbody></table>';
  const out = eng.laneHtml(sample);
  assert.ok(!/<h3>|===|___|\uFE79/.test(out), 'no raw h3, ===, ___, or presentation glyphs remain');
  assert.ok(out.includes('<div class="lane-quote"><div class="lane-verse" dir="rtl" lang="ar">'));
  assert.ok(out.includes('<span class="lane-vowel" dir="rtl">ـُ</span>'));
  assert.ok(out.includes('<hr class="lane-rule">'));
  assert.ok(out.includes(' — '), '=== inside [...] becomes em-dash separator');
  assert.ok(out.includes('<td rowspan="2">A</td>'));

  const lane643 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lane/0643.json'), 'utf8'));
  for (const [, def] of lane643['كتب'] || []) {
    const html = eng.laneHtml(def);
    assert.ok(!/<h3>|===|___|[\uFE77\uFE79\uFE7B]/.test(html), 'real Lane كتب entries must have zero raw artifacts');
  }
});

test('searchEnglish ranks core words #1, guards translit, and englishSnippet truncates cleanly', async () => {
  await eng.loadAllHw();
  const top1 = {
    book: 'كتاب',
    write: 'كتب',
    'to write': 'كتب',
    pen: 'قلم',
    read: 'قرا',
    day: 'يوم',
    water: 'ماء',
    knowledge: 'علم',
    heart: 'قلب',
    light: 'نور',
    king: 'ملك',
    library: 'مكتبة',
  };
  for (const [q, expected] of Object.entries(top1)) {
    const r = eng.searchEnglish(q);
    assert.equal(r.scored[0]?.[1][1], expected, `"${q}" top result should be ${expected}, got ${r.scored[0]?.[1][1]}`);
  }
  assert.ok(eng.searchEnglish('house').scored.slice(0, 2).some(([, e]) => e[1] === 'بيت'), 'house top 2 includes بيت');
  assert.ok(eng.searchEnglish('school').scored.slice(0, 3).some(([, e]) => e[1] === 'مدرسة'), 'school top 3 includes مدرسة');

  const dayTop20 = eng.searchEnglish('day').scored.slice(0, 20).map(([, e]) => e[1]);
  assert.ok(!dayTop20.includes('ديوث'), 'day top 20 must not match substring in dayyūt');

  assert.ok(!eng.searchEnglish('booklet').tr.some(e => e[1] === 'كتيب'), 'corrupted e[6] booklet does not match Exact Transliteration');
  assert.ok(eng.searchEnglish('kitab').tr.some(e => e[1] === 'كتاب'), 'kitab still matches Exact Transliteration');

  const snip = eng.englishSnippet('one two three four five six seven', ['two'], 17);
  assert.equal(snip, 'one two three…');
  const late = eng.englishSnippet('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu', ['lambda'], 28);
  assert.ok(late.startsWith('…') && late.includes('lambda'), 'late match centers snippet cleanly');
});

test('Lisān al-ʿArab defaults off and loads cleanly on demand via 2-letter shards', async () => {
  const meta = eng.DICTS.find(d => d.id === 'lisan');
  assert.ok(meta && meta.defaultOff === true, 'lisan marked defaultOff');
  assert.equal(eng.state.arRoots.lisan.size, 0, 'lisan roots are not eager-fetched when off');

  const ok = await eng.ensureArRoots('lisan');
  assert.equal(ok, true, 'ensureArRoots loads data/lisan/roots.json');
  assert.ok(eng.state.arRoots.lisan.size > 5000, `expected >5000 roots, got ${eng.state.arRoots.lisan.size}`);

  for (const w of ['كتب', 'علم']) {
    const res = eng.resolveQuery(w);
    const ks = eng.arKeysFor(res.roots).lisan;
    assert.ok(ks.includes(w), `${w} should match in lisan arKeysFor`);
    const shard = await eng.arShard('lisan', ks[0]);
    assert.ok((shard[ks[0]] || []).length >= 1, `${w} shard must return entries`);
    assert.ok(shard[ks[0]][0].includes('<b>'), 'entry renders heading tag');
  }
});
