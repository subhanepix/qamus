// Qāriʾ: the phone screen. Everything here is display; the reading, iʿrāb and meaning
// come from reader/lib, which runs the same way in Node tests.
import { loadReaderData } from './lib/data.js';
import { analyzeText } from './lib/analyze.js';
import { senseFor, wordGloss, shortGloss } from './lib/sense.js';
import { fixOcrText } from './lib/ocrfix.js';
import { ROLES } from './lib/syntax.js';
import { CASE_EN, MOOD_EN } from './lib/endings.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LS_TEXT = 'qari.text', LS_VOCAB = 'qari.vocab', LS_MODE = 'qari.mode';
// Storage can be missing or throw (private mode, sandboxed frames): the app works without it.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* not saved */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* nothing to remove */ } },
};

const SAMPLE = `دَعِ الأَيّامَ تَفعَلُ ما تَشاءُ   وَطِب نَفساً إِذا حَكَمَ القَضاءُ
وَلا تَجزَع لِحادِثَةِ اللَيالي   فَما لِحَوادِثِ الدُنيا بَقاءُ
وَكُن رَجُلاً عَلى الأَهوالِ جَلداً   وَشيمَتُكَ السَماحَةُ وَالوَفاءُ`;
const SAMPLE_CHECK = 'ذَهَبَ الطالِبُ إِلى المَدرَسَةِ. إِنَّ العِلمُ نورٌ. لَم يَكتُبُ الوَلَدُ الدَرسَ.';

let mode = store.get(LS_MODE) || 'read';
let result = null;          // last analyzeText result
let ready = null;
const senses = new Map();   // "s:j" → chooseSense result

// ---------- start-up ----------
function status(msg, err = false) { const el = $('#status'); el.textContent = msg; el.classList.toggle('err', err); }

function boot() {
  $('#text').value = store.get(LS_TEXT) || '';
  setMode(mode);
  status('Loading the dictionary…');
  ready = loadReaderData().then(() => { status(''); if ($('#text').value.trim()) run(); })
    .catch(e => status('Could not load the dictionary data: ' + e.message, true));
  try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('reader/sw.js').catch(() => {}); } catch { /* no service workers here */ }
}

function setMode(m) {
  mode = m;
  store.set(LS_MODE, m);
  document.querySelectorAll('.modes button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
  const vocab = m === 'vocab';
  $('#input').hidden = vocab; $('#out').hidden = vocab; $('#status').hidden = vocab; $('#vocab').hidden = !vocab;
  if (vocab) return renderVocab();
  $('#go').textContent = m === 'check' ? 'Check' : 'Read';
  $('#modeHint').textContent = m === 'check'
    ? 'Write a sentence with its vowels (at least the endings). Each ending is checked against the iʿrāb the sentence needs.'
    : 'Paste Arabic, use Live Text on a photo, or take a photo here. Tap any word to see its meaning in this sentence and its iʿrāb.';
  if (result) run();
}

// ---------- analysis ----------
async function run() {
  const text = $('#text').value;
  store.set(LS_TEXT, text);
  if (!text.trim()) { $('#out').innerHTML = ''; return; }
  status('Reading…');
  await ready;
  const t0 = performance.now();
  try {
    result = analyzeText(text, { check: mode === 'check' });
  } catch (e) {
    status('Something went wrong reading that text: ' + e.message, true);
    return;
  }
  senses.clear();
  render();
  status(`Read ${result.sentences.reduce((n, s) => n + s.words.length, 0)} words in ${Math.round(performance.now() - t0)} ms.`);
  fillGlosses();
}

const isUnknown = w => w.reading?.unknown || w.reading?.src === 'guess';
const isErr = w => w.check && w.check.ok === false;

function render() {
  const out = $('#out');
  const html = [];
  if (mode === 'check') html.push('<p class="legend">Red: the ending doesn\'t fit the iʿrāb. Dotted: a word the dictionary doesn\'t have (a name, or a misspelling).</p>');
  result.sentences.forEach((s, si) => {
    const words = s.words.map((w, j) => {
      const br = j && w.boundary === 'line' ? '<span style="flex-basis:100%;height:0"></span>' : '';
      const gap = j && w.boundary === 'hemistich' ? '<span style="width:18px"></span>' : '';
      const cls = ['w', mode === 'check' && isErr(w) ? 'err' : '', isUnknown(w) ? 'unk' : ''].join(' ');
      return `${br}${gap}<button class="${cls}" data-s="${si}" data-j="${j}"><span class="ar" lang="ar">${esc(w.surface)}</span><span class="gl" id="g${si}_${j}">&nbsp;</span></button>`;
    }).join('');
    let verdict = '';
    if (mode === 'check') {
      const bad = s.words.filter(isErr);
      const vowelled = s.words.some(w => w.check);
      verdict = bad.length
        ? `<div class="verdict bad">${bad.length === 1 ? 'One ending needs a look' : bad.length + ' endings need a look'}:<ul>${bad.map(w => `<li><span class="ar" lang="ar">${esc(w.surface)}</span>: ${esc(checkMsg(w))}</li>`).join('')}</ul></div>`
        : vowelled ? '<div class="verdict ok">Every written ending fits the iʿrāb.</div>'
          : '<div class="verdict">No endings are written, so there is nothing to check. Add the vowels on the last letters.</div>';
    }
    html.push(`<div class="sent"><div class="words">${words}</div>${verdict}</div>`);
  });
  out.innerHTML = html.join('');
}

function checkMsg(w) {
  const c = w.check;
  if (!c) return '';
  if (c.msg) return c.msg;
  const role = (ROLES[w.role] || [])[1];
  return `you wrote ${c.wrote || 'something else'}; ${role ? 'as ' + role + ' it' : 'it'} needs ${c.want}`;
}

async function fillGlosses() {
  const res = result;
  for (const [si, s] of res.sentences.entries()) {
    for (const [j, w] of s.words.entries()) {
      if (res !== result) return; // a newer run started
      let c = null;
      try { c = await senseFor(s.words, j); } catch { /* chunk failed to load: fall back to Buckwalter's gloss */ }
      senses.set(si + ':' + j, c);
      const el = document.getElementById(`g${si}_${j}`);
      if (el) el.textContent = wordGloss(w, c, s.words);
    }
  }
}

// ---------- word sheet ----------
const POS_EN = { noun: 'noun', verb: 'verb', part: 'particle', pron: 'pronoun', dem: 'demonstrative', rel: 'relative pronoun' };
const ASPECT_EN = { perf: 'past (perfect)', impf: 'present (imperfect)', impv: 'command (imperative)' };

function posLine(r) {
  if (!r) return '';
  const bits = [POS_EN[r.pos] || r.pos];
  if (r.pos === 'verb') {
    bits.push(ASPECT_EN[r.aspect]);
    if (r.voice === 'pass') bits.push('passive');
  }
  if (r.nu === 'p') bits.push('plural'); else if (r.nu === 'd') bits.push('dual');
  if (r.root) bits.push('root ' + r.root);
  return bits.filter(Boolean).join(' · ');
}

async function openSheet(si, j) {
  const s = result.sentences[si], w = s.words[j], r = w.reading || {};
  document.querySelectorAll('.w.sel').forEach(b => b.classList.remove('sel'));
  document.querySelector(`.w[data-s="${si}"][data-j="${j}"]`)?.classList.add('sel');
  let c = senses.get(si + ':' + j);
  if (c === undefined) { try { c = await senseFor(s.words, j); } catch { c = null; } senses.set(si + ':' + j, c); }

  const meaning = c?.sense?.en || (r.lex?.en) || String(r.gloss || '').replace(/;/g, ', ');
  const why = c?.why ? `Chosen because: ${c.why}.` : r.lex ? '' : 'From Buckwalter (Hans Wehr has no entry for this word).';
  const exp = w.expected;
  const caseLine = w.cas ? CASE_EN[w.cas] : w.mood ? MOOD_EN[w.mood] : w.mahall ? CASE_EN[w.mahall] + ' (by position; the word itself doesn\'t change)' : '';
  const endLine = exp ? `${exp.visible ? 'Ending: ' : ''}${exp.signEn}` : '';
  const checkHtml = mode === 'check' && w.check
    ? (w.check.ok ? `<div class="check-ok">The written ending fits.</div>` : `<div class="check-bad">${esc(checkMsg(w))}</div>`) : '';
  const others = c?.others?.length
    ? `<details><summary>Other meanings (${c.others.length})</summary><ol>${c.others.map(o => `<li>${esc(o.en)}</li>`).join('')}</ol></details>` : '';
  const idioms = c?.entry?.idioms?.length
    ? `<details><summary>Set phrases (${c.entry.idioms.length})</summary>${c.entry.idioms.slice(0, 12).map(i => `<div class="idiom"><span class="ar" lang="ar">${esc(i.ar)}</span> ${esc(i.en)}</div>`).join('')}</details>` : '';
  const alts = (w.readings || []).filter(x => x !== r && x.voc && x.voc !== r.voc).slice(0, 4);
  const altHtml = alts.length
    ? `<details><summary>Other ways to read this word</summary><div class="alts">${alts.map(a => `<div><span class="ar" lang="ar">${esc(a.voc)}</span> ${esc(posLine(a))}: ${esc(String(a.gloss || a.lex?.en || '').split(';')[0])}</div>`).join('')}</div></details>` : '';
  const head = r.voc || w.surface;

  $('#sheetBody').innerHTML = `
    <div class="hd"><div class="big" lang="ar">${esc(head)}</div><div class="sub">${esc(posLine(r))}${c?.form && c.form !== 'I' ? ' · Form ' + esc(c.form) : ''}</div></div>
    ${checkHtml}
    <div class="blk"><h3>Meaning here</h3><div class="mean">${esc(shortGloss(meaning, 4) || meaning || '(no meaning found)')}</div>
      ${c?.sense?.en && shortGloss(meaning, 4) !== meaning ? `<div class="why">${esc(meaning)}</div>` : ''}
      <div class="why">${esc(why)}</div>${others}${idioms}</div>
    <div class="blk"><h3>Iʿrāb</h3><div class="iarab" lang="ar">${esc(w.iarab)}</div>
      <div class="why">${esc(w.en)}${caseLine && !w.en.includes(caseLine) ? ' · ' + esc(caseLine) : ''}${endLine ? ' · ' + esc(endLine) : ''}</div></div>
    ${altHtml ? `<div class="blk">${altHtml}</div>` : ''}
    <div class="blk"><button class="btn" id="save">Save word with this sentence</button></div>`;
  $('#save').onclick = () => {
    saveVocab({ word: w.surface, voc: head, meaning: shortGloss(meaning, 3) || meaning, root: r.root || '',
      context: s.words.map(x => x.surface).join(' '), at: j, saved: Date.now() });
    $('#save').textContent = 'Saved'; $('#save').disabled = true;
  };
  $('#sheet').hidden = false;
}
function closeSheet() { $('#sheet').hidden = true; document.querySelectorAll('.w.sel').forEach(b => b.classList.remove('sel')); }

// ---------- vocab ----------
const getVocab = () => { try { return JSON.parse(store.get(LS_VOCAB) || '[]'); } catch { return []; } };
function saveVocab(item) {
  const v = getVocab().filter(x => !(x.voc === item.voc && x.context === item.context));
  v.unshift(item);
  store.set(LS_VOCAB, JSON.stringify(v));
}
function renderVocab() {
  const v = getVocab(), el = $('#vocab');
  if (!v.length) { el.innerHTML = '<p class="empty">Words you save from a sentence show up here, with the sentence they came from.</p>'; return; }
  el.innerHTML = v.map((x, k) => {
    const ctx = x.context.split(' ').map((t, i) => i === x.at ? `<b>${esc(t)}</b>` : esc(t)).join(' ');
    return `<div class="vitem"><button class="x" data-del="${k}" aria-label="Remove">×</button><div class="ar head" lang="ar" dir="rtl">${esc(x.voc)}</div><div>${esc(x.meaning)}${x.root ? ' · root ' + esc(x.root) : ''}</div><div class="ctx">${ctx}</div></div>`;
  }).join('');
}

// ---------- OCR ----------
async function onPhoto(file) {
  const box = $('#ocr');
  box.hidden = false;
  box.innerHTML = '<div>Reading the photo on this phone…</div><div class="bar"><i></i></div><div class="sub" id="ocrStep"></div>';
  const bar = box.querySelector('.bar i'), step = box.querySelector('#ocrStep');
  try {
    const { recognize } = await import('./lib/ocr.js');
    const r = await recognize(file, {
      onProgress: m => {
        if (m.status) step.textContent = m.status === 'recognizing text' ? 'Recognizing text' : 'Starting the text reader (first time takes longer)';
        if (m.status === 'recognizing text') bar.style.width = Math.round((m.progress || 0) * 100) + '%';
      },
    });
    await ready;
    const text = r.text.replace(/[ \t]+\n/g, '\n').trim();
    if (!text) { box.innerHTML = 'No Arabic text was found in that photo. A sharper, closer photo of printed text works best. On iPhone, Live Text (press and hold the text in the Photos app, then Copy) is often better.'; return; }
    const { changes } = fixOcrText(text);
    $('#text').value = text;
    box.innerHTML = `<div>Read with ${esc(r.engine)}, about ${Math.round(r.confidence)}% sure. Check the text above against the photo.</div>`
      + (changes.length ? `<div>These words aren't in the dictionary. Tap a suggestion to swap it in:</div><div class="chips">${changes.map((c, k) =>
        c.alts.map(a => `<button class="chip" data-from="${esc(c.from)}" data-to="${esc(a)}"><span class="ar" lang="ar">${esc(c.from)} ← ${esc(a)}</span></button>`).join('')).join('')}</div>` : '');
    run();
  } catch (e) {
    box.innerHTML = 'The photo could not be read: ' + esc(e.message);
  }
}

function applyChip(from, to) {
  const ta = $('#text');
  // replace whole-word occurrences only
  const re = new RegExp(`(^|[^\\u0600-\\u06FF])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\u0600-\\u06FF])`, 'g');
  ta.value = ta.value.replace(re, (m, p) => p + to);
  run();
}

// ---------- offline ----------
async function saveOffline() {
  const btn = $('#offline');
  btn.disabled = true;
  try {
    const idx = await (await fetch('data/hw/index.json')).json();
    const files = (idx.chunks || []).map((_, k) => `data/hw/c${String(k).padStart(3, '0')}.json`);
    const vendor = ['tesseract.min.js', 'worker.min.js', 'core/tesseract-core-simd-lstm.wasm.js', 'core/tesseract-core-lstm.wasm.js', 'lang/ara.traineddata'].map(f => 'reader/vendor/tesseract/' + f);
    const all = [...files, ...vendor];
    let n = 0;
    for (const u of all) { await fetch(u); btn.textContent = `Saving… ${++n}/${all.length}`; }
    btn.textContent = 'Saved for offline use';
  } catch (e) {
    btn.textContent = 'Saving failed, tap to retry'; btn.disabled = false;
  }
}

// ---------- events ----------
document.querySelector('.modes').addEventListener('click', e => { const b = e.target.closest('button[data-mode]'); if (b) setMode(b.dataset.mode); });
$('#go').onclick = run;
$('#clear').onclick = () => { $('#text').value = ''; $('#out').innerHTML = ''; $('#ocr').hidden = true; result = null; store.del(LS_TEXT); status(''); };
$('#sample').onclick = () => { $('#text').value = mode === 'check' ? SAMPLE_CHECK : SAMPLE; run(); };
$('#paste').onclick = async () => {
  try { $('#text').value = await navigator.clipboard.readText(); run(); }
  catch { status('This browser blocked reading the clipboard. Press and hold in the box and choose Paste.', true); }
};
$('#photo').onchange = e => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ''; };
$('#out').addEventListener('click', e => { const b = e.target.closest('.w'); if (b) openSheet(+b.dataset.s, +b.dataset.j); });
$('#ocr').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { applyChip(b.dataset.from, b.dataset.to); b.remove(); } });
$('#sheet').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
$('#vocab').addEventListener('click', e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const v = getVocab(); v.splice(+b.dataset.del, 1); store.set(LS_VOCAB, JSON.stringify(v)); renderVocab();
});
$('#offline').onclick = saveOffline;
$('#text').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run(); });

boot();
