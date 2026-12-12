// The deterministic reader (reader/): word readings, iʿrāb and the sentence checker, scored against
// hand-written gold roles. Run with: node --test tests/reader.test.js
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.fetch = async url => {
  const full = path.resolve(ROOT, String(url));
  const txt = fs.readFileSync(full, 'utf8');
  return { ok: true, status: 200, json: async () => JSON.parse(txt) };
};
globalThis.window ??= {};

let analyzeText;
const { GOLD, ERRORS, CLEAN } = await import('./reader-gold.js');
const { HELDOUT, HELDOUT_ERRORS, HELDOUT_CLEAN } = await import('./reader-heldout.js');
const { BLIND } = await import('./reader-blind.js');

before(async () => {
  const { loadReaderData } = await import('../reader/lib/data.js');
  await loadReaderData();
  ({ analyzeText } = await import('../reader/lib/analyze.js'));
});

const roleKey = w => w.role === 'particle' ? 'p:' + w.part
  : w.role === 'verb' ? (w.reading.aspect === 'impf' ? 'v:' + (w.mood || 'raf') : 'v') : w.role;

function score(set) {
  let ok = 0, tot = 0;
  const wrong = [];
  for (const [, s, want] of set) {
    const got = analyzeText(s).sentences.flatMap(x => x.words).map(roleKey);
    let good = true;
    want.forEach((w, k) => { tot++; if (w.split('|').includes(got[k])) ok++; else good = false; });
    if (!good) wrong.push(`${s}\n  want ${want.join(' ')}\n  got  ${got.join(' ')}`);
  }
  return { ok, tot, wrong };
}

const flagged = s => analyzeText(s, { check: true }).sentences.flatMap(x => x.words)
  .map((w, k) => (w.check && !w.check.ok ? k : -1)).filter(k => k >= 0);

test('iʿrāb roles: tuning set', () => {
  const r = score(GOLD);
  assert.deepEqual(r.wrong, [], r.wrong.join('\n'));
});

test('iʿrāb roles: second set', () => {
  const r = score(HELDOUT);
  assert.deepEqual(r.wrong, [], r.wrong.join('\n'));
});

test('iʿrāb roles: blind classical verse stays at or above 95% of words', () => {
  const r = score(BLIND);
  assert.ok(r.ok / r.tot >= 0.95, `${r.ok}/${r.tot}\n${r.wrong.join('\n')}`);
});

test('checker flags each planted ending mistake', () => {
  for (const [s, idx] of [...ERRORS, ...HELDOUT_ERRORS]) assert.ok(flagged(s).includes(idx), `missed: ${s} (flagged ${flagged(s)})`);
});

test('checker leaves correct sentences alone', () => {
  for (const s of [...CLEAN, ...HELDOUT_CLEAN]) assert.deepEqual(flagged(s), [], `false flag in: ${s}`);
});

test('iʿrāb text for a verse names the hidden subject and the fronted khabar', () => {
  const words = analyzeText('فَمَا لِحَوَادِثِ الدُّنْيَا بَقَاءُ').sentences.flatMap(x => x.words);
  assert.match(words.at(-1).iarab, /مبتدأ مؤخر/);
  const dac = analyzeText('دَعِ الأَيَّامَ تَفْعَلُ مَا تَشَاءُ').sentences[0].words[0];
  assert.match(dac.iarab, /أنت/);
});

test('meaning follows the preposition and context', async () => {
  const { senseFor, shortGloss } = await import('../reader/lib/sense.js');
  const meaningOf = async (text, j) => {
    const words = analyzeText(text).sentences[0].words;
    return shortGloss((await senseFor(words, j))?.sense?.en || '', 3);
  };
  assert.match(await meaningOf('ذَهَبَ الرَجُلُ إِلى السوقِ', 0), /\bgo\b/);
  assert.match(await meaningOf('ذَهَبَ السَيلُ بِالبَيتِ', 0), /carry/);
  assert.match(await meaningOf('رَغِبَ في العِلمِ', 0), /desire|wish|crave/);
  assert.match(await meaningOf('رَغِبَ عَنِ الدُنيا', 0), /prefer|averse|dislike|without/);
});

test('OCR clean-up suggests dot-swapped words but changes nothing by itself', async () => {
  const { fixOcrText, fixWord } = await import('../reader/lib/ocrfix.js');
  assert.equal(fixWord('نفسا'), null);
  assert.equal(fixWord('تفساً')?.to, 'نفساً');
  const r = fixOcrText('وطب تفساً إذا حكم القضاء');
  assert.equal(r.text, 'وطب تفساً إذا حكم القضاء');
  assert.deepEqual(r.changes.map(c => c.to), ['نفساً']);
  assert.equal(fixOcrText('وطب تفساً', { apply: true }).text, 'وطب نفساً');
});
