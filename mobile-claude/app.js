// Qamus Desk — a reading-first front end over the existing engine.
// Reuses ../engine.js and ../data unchanged. Its own state lives in localStorage under KEY,
// separate from the main app's IndexedDB, so trying it never touches real vocab.
import {
  initEngine, onEngineUpdate, state, resolveQuery, suggestions, glossFor, loadHw,
  uniqParses, rootLabel, stripHead, defHtml, arHtml, esc, plain, norm, isAr,
  laneKey, loadLaneEntries, arKeysFor, arShard, arHead, ensureArRoots, AR_IDS, AR_DICTS, VERB_PATTERNS,
  searchEnglish, shortGloss, hasTashkeel, nearestMatches, hwHave,
} from '../engine.js';
import { scheduleReview, DEFAULT_RETENTION, formatInterval } from '../fsrs.js';
import {
  getScaffoldMode, setScaffoldMode,
  recordWordLookup, recordRecallOutcome, isStickyWord,
  classifyWordProfile, buildRootFamily, computeScaffoldPlan,
  computePageIndependence, recordPageTap, pageTapped, independenceSummary, selectPageRecallItems,
  attachNativeStore, markGateSeen, markProperNoun, isProperWord,
  recordEncounter, enrichEncounter, setEncounterTrip, getEncounter, flagEncounter, unflagEncounter,
  scheduleSkill, previewSkillInterval, rankWeakSpots, buildLearnSession, learnDueCount, compactRoot,
  getStudyMode, setStudyMode, getWeeklyGoal, setWeeklyGoal, setCardsProvider, isRootKnown,
  recordProbeResult, gradeDecode, learnRootIds, recordPageRead, estimateCoverage, previewNewRoots,
  logCoverage, coverageTrend, lastCoverage, noteFluentPage, takeMilestoneNote, recordSessionDone, weeklyProgress, learnDb,
  persistLearn, hwGloss,
  checkRootGuess, explainRootMiss, buildStudyChallenge, recordDecodeAttempt,
  buildHomeworkFeed, buildRootAtlas, getRootFormsSummary,
} from './learn.js';
import { ROOT_TYPE_META } from './sarf.js';
import { arrive, glideFrom } from './motion.js';
import { tidy, splitHead, cleanGloss, vowelFormI, roleEnglish, vowelWord, translit, firstSenses, wordKind, spellOut, vowelPhrase, vowelSmall, senseLine, presentI, sayPhrase } from './gloss.js';
import {
  MODEL_PRESETS, HARNESS_VERSION, sessionStats,
  getApiKey, setApiKey, clearApiKey, hasApiKey,
  getKeyStorageMode, setKeyStorageMode,
  getAiPrefs, saveAiPrefs, clearAnalysisCache,
  testApiKey, analyzeWordWithClaude, compressImageToJpeg, scanImageWithClaude,
  flagAnalysis,
} from './claude-harness.js';
import {
  DISCIPLINE_PROFILES, QALAM_BOOKS, PDF_ONLY_QALAM_TITLES,
  getQalamBookMeta, getDisciplineProfile, chapterHeadingForPage,
  isBookDownloaded, loadQalamBook, getAllQalamProgress,
  getQalamProgress, saveQalamProgress, listRecentQalam,
} from './qalam-books.js';
import {
  listBooks as listLocalPdfBooks, importPdfFile, deleteBook as deleteLocalPdfBook,
  updateBookProgress as updateLocalPdfProgress, getBookOutline as getLocalPdfOutline,
  renderPdfPageToCanvas, renderPdfPageToJpeg,
  getCachedPageText, saveCachedPageText,
} from './pdf-books.js';

// engine.js fetches `data/…` relative to the page. This page lives one folder down,
// so resolve those requests against engine.js's own folder instead.
const ENGINE_BASE = new URL('../', import.meta.url);
const nativeFetch = window.fetch.bind(window);
window.fetch = (u, o) => nativeFetch(typeof u === 'string' && u.startsWith('data/') ? new URL(u, ENGINE_BASE).href : u, o);

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view'), insp = $('#insp'), desk = $('#desk'), grammarTray = $('#grammar-tray');
const native = () => !!window.webkit?.messageHandlers?.qamusNative;
const post = msg => { try { window.webkit?.messageHandlers?.qamusNative?.postMessage(msg); } catch {} };

// ---------- Live Shared Store & Sync (reuses root ../merge.js & ../sync.js) ----------
const Store = window.QamusStore;
const Sync = window.QamusSync;
const QM = window.QamusMerge;
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const SYNC_URL = lsGet('qamus.syncUrl') ?? 'https://qamus-sync.subhansajid360.workers.dev';
const INBOX = 'f_inbox';
const VALID_SOURCES = new Set(['hw', 'wikt', 'lane', 'lexicon', 'mufradat', 'mukhtar', 'lisan', 'custom']);
const clip = (s, max = 2048) => String(s || '').trim().slice(0, max);
// Learn's coverage estimate for your next page (filled in by refreshCoverage).
let coverageState = { key: '', loading: false, pct: null, label: '', preview: [], at: 0 };

// Desk-only state (reading texts & Desk appearance) stays in localStorage;
// vocabulary cards, folders, SRS reviews, and lookup history live in shared QamusStore + QamusSync.
const KEY = 'qamus.desk.v1';
const SAMPLES = [
  {
    title: 'في المكتبة',
    note: 'Sample · Modern Standard Arabic',
    body: 'كانَ الطالبُ يقرأُ كتابًا قديمًا في المكتبةِ، فلمّا وجدَ كلمةً لا يعرفُها فتحَ القاموسَ وبحثَ عن جذرِها. ثمّ كتبَ معناها في دفترِه حتّى لا ينساها.\n\nوقالَ لصديقِه وهما يخرجانِ من المكتبةِ: إنّ معرفةَ الكلماتِ مفتاحُ الفهمِ، ومن صبرَ على القراءةِ وجدَ فيها كنوزًا لا تنتهي.',
  },
  {
    title: 'سورة الفاتحة',
    note: 'Sample · Qur’an 1',
    body: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ﴿١﴾ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ ﴿٢﴾ الرَّحْمَٰنِ الرَّحِيمِ ﴿٣﴾ مَالِكِ يَوْمِ الدِّينِ ﴿٤﴾ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ﴿٥﴾ اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ ﴿٦﴾ صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ ﴿٧﴾',
  },
];

const uid = (p = '') => (p ? p + '_' : '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function loadDb() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && Array.isArray(d.texts)) {
      d.settings ||= { theme: 'system', arFont: 'amiri', size: 'm' };
      if (d.settings.theme === 'jelly') d.settings.theme = 'system';
      return d;
    }
  } catch {}
  const now = Date.now();
  return {
    texts: SAMPLES.map((s, i) => ({ id: uid() + i, title: s.title, note: s.note, body: s.body, source: 'sample', created: now - i, opened: now - i, looked: [] })),
    cards: [],
    history: [],
    settings: { theme: 'system', arFont: 'amiri', size: 'm' },
  };
}
const db = loadDb();
try { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(db)); } catch {}
let saveTimer = 0;
function flush() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {}
}
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 150);
}
// Never lose a grade or a save to the debounce when the window closes or reloads.
window.addEventListener('pagehide', () => { if (saveTimer) flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flush(); });

// ---------- Shared QamusStore Helpers (100% compatible with alqamus.pages.dev & phone sync) ----------
function mapSource(src) {
  if (src === 'form') return 'hw';
  return VALID_SOURCES.has(src) ? src : 'custom';
}
function ensureInbox(d) {
  if (d.folders.some(f => f.id === INBOX && !f.deleted)) return;
  const now = Date.now();
  const rec = { id: INBOX, name: 'Inbox', parent: null, createdAt: now, updatedAt: now, deleted: false };
  const i = d.folders.findIndex(f => f.id === INBOX);
  if (i >= 0) d.folders[i] = rec;
  else d.folders.push(rec);
}
function liveFolders() {
  if (!Store) return [{ id: INBOX, name: 'Inbox', parent: null }];
  const fs = (Store.doc.folders || []).filter(f => !f.deleted);
  if (!fs.some(f => f.id === INBOX)) fs.unshift({ id: INBOX, name: 'Inbox', parent: null });
  return fs.sort((a, b) => (a.id === INBOX ? -1 : b.id === INBOX ? 1 : a.name.localeCompare(b.name, ['ar', 'en'])));
}
function folderName(id) {
  return liveFolders().find(f => f.id === id)?.name || 'Inbox';
}
function targetSaveFolder() {
  const saved = lsGet('qamus.lastFolder');
  return saved && liveFolders().some(f => f.id === saved) ? saved : INBOX;
}
setCardsProvider(() => liveCards());
function liveCards() {
  if (!Store) return db.cards || [];
  const revs = Store.doc.reviews || {};
  return (Store.doc.cards || [])
    .filter(c => !c.deleted)
    .map(c => {
      const r = revs[c.id] || null;
      return {
        id: c.id,
        folder: c.folder || INBOX,
        key: c.key || norm(c.word || ''),
        ref: c.ref || '',
        w: c.highlight || c.word || '',
        head: c.word || '',
        gloss: c.gloss || c.arGloss || '',
        tr: c.translit || '',
        root: c.root || '',
        ctx: c.context || '',
        src: c.source || 'custom',
        created: c.createdAt || c.updatedAt || 0,
        due: r ? (r.due || 0) : 0,
        ivl: r ? (r.interval || 0) : 0,
        ease: r ? (r.ease || 2.5) : 2.5,
        reps: r ? (r.reps || 0) : 0,
        lapses: r ? (r.lapses || 0) : 0,
        last: r ? (r.last || 0) : 0,
        stability: r?.stability,
        difficulty: r?.difficulty,
        state: r?.state,
      };
    })
    .sort((a, b) => b.created - a.created);
}

// ---------- Folders (same tree rules as alqamus.pages.dev: parents, inherited pause) ----------
function folderTree() {
  const list = liveFolders();
  const byId = new Map(list.map(f => [f.id, f]));
  const parent = f => (f.parent && f.parent !== f.id && byId.has(f.parent) ? f.parent : null);
  const rows = [], seen = new Set();
  const walk = (id, depth) => {
    for (const f of list) {
      if (parent(f) !== id || seen.has(f.id)) continue;
      seen.add(f.id);
      rows.push({ f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const f of list) if (!seen.has(f.id)) rows.push({ f, depth: 0 });   // anything caught in a parent loop
  const path = id => {
    const out = [], hop = new Set();
    let f = byId.get(id);
    while (f && !hop.has(f.id)) { hop.add(f.id); out.unshift(f); const p = parent(f); f = p ? byId.get(p) : null; }
    return out;
  };
  const deepIds = id => {
    const out = new Set([id]), stack = [id];
    while (stack.length) {
      const c = stack.pop();
      for (const f of list) if (parent(f) === c && !out.has(f.id)) { out.add(f.id); stack.push(f.id); }
    }
    return out;
  };
  const pausedSet = new Set(list.filter(f => path(f.id).some(x => x.paused)).map(f => f.id));
  const of = c => (byId.has(c.folder) ? c.folder : INBOX);
  return { list, byId, rows, parent, path, deepIds, of, paused: id => pausedSet.has(id) };
}
// new → never reviewed; due → due now; later → scheduled; paused → its folder (or a parent) is paused.
function cardState(c, T) {
  if (T.paused(T.of(c))) return { k: 'paused', label: 'Paused' };
  if (!c.last && !c.reps) return { k: 'new', label: 'New' };
  if (c.due <= Date.now()) return { k: 'due', label: 'Due' };
  return { k: 'later', label: dueLabel(c) };
}
const isDueNow = (c, T) => { const k = cardState(c, T).k; return k === 'new' || k === 'due'; };
function cardsInFolder(id, T, cards = liveCards()) {
  const ids = T.deepIds(id);
  return cards.filter(c => ids.has(T.of(c)));
}
function folderStats(cards, T) {
  let mastered = 0, due = 0, fresh = 0, ready = 0;
  for (const c of cards) {
    const k = cardState(c, T).k;
    if (k === 'new' || k === 'due') ready++;
    // The bar shows how well a folder is known, paused or not.
    if (!c.last && !c.reps) fresh++;
    else if (c.due <= Date.now()) due++;
    if ((c.reps || 0) >= 2) mastered++; // remembered at least twice, as the reading estimate counts it
  }
  return { total: cards.length, mastered, due, fresh, ready };
}
function createFolder(name) {
  name = clip(name, 100);
  if (!Store || !name) return null;
  const id = uid('f'), now = Date.now();
  Store.mutate(d => { d.folders.push({ id, name, parent: null, createdAt: now, updatedAt: now, deleted: false }); });
  return id;
}
function moveCards(ids, folder) {
  if (!Store || !ids.length) return;
  const set = new Set(ids);
  Store.mutate(d => {
    const now = Date.now();
    if (folder === INBOX) ensureInbox(d);
    for (const c of d.cards) if (set.has(c.id) && !c.deleted) { c.folder = folder; c.updatedAt = now; }
  });
}
function deleteCards(ids) {
  if (!Store || !ids.length) return;
  const set = new Set(ids);
  const snaps = Store.doc.cards.filter(c => set.has(c.id) && !c.deleted).map(c => ({ ...c }));
  const revs = Object.fromEntries(ids.filter(id => Store.doc.reviews[id]).map(id => [id, { ...Store.doc.reviews[id] }]));
  Store.mutate(d => {
    const now = Date.now();
    d.cards = d.cards.map(c => (set.has(c.id) && !c.deleted ? { id: c.id, folder: c.folder, word: '', updatedAt: now, deleted: true } : c));
    for (const id of set) delete d.reviews[id];
  });
  refreshKnown(); rerenderSaves();
  toast(`Deleted ${plural(snaps.length, 'card')}`, {
    label: 'Undo',
    run: () => {
      Store.mutate(d => {
        const now = Date.now();
        for (const s of snaps) {
          const restored = { ...s, deleted: false, updatedAt: now };
          const i = d.cards.findIndex(c => c.id === s.id);
          if (i >= 0) d.cards[i] = restored; else d.cards.push(restored);
          if (revs[s.id]) d.reviews[s.id] = { ...revs[s.id], updatedAt: now };
        }
      });
      refreshKnown(); rerenderSaves();
    },
  });
}
function liveHistory() {
  if (!Store) return db.history || [];
  return (Store.doc.history || [])
    .filter(h => !h.deleted)
    .sort((a, b) => b.t - a.t)
    .map(h => ({ q: h.q, g: '', t: h.t }));
}
function migrateLegacyDeskCards() {
  if (!Store || !Array.isArray(db.cards) || !db.cards.length) return;
  const existingKeys = new Set(liveCards().map(c => c.key));
  const toMove = db.cards.filter(c => {
    const k = norm(c.head || c.w || '');
    return k && !existingKeys.has(k);
  });
  if (toMove.length) {
    Store.mutate(d => {
      ensureInbox(d);
      const now = Date.now();
      for (const old of toMove) {
        const word = clip(old.head || old.w || '');
        if (!word) continue;
        const src = mapSource(old.src);
        const id = uid('c');
        d.cards.push({
          id,
          folder: INBOX,
          word,
          key: clip(norm(word)),
          root: clip(old.root || ''),
          source: src,
          ref: '',
          gloss: clip(old.gloss || ''),
          arGloss: '',
          translit: clip(old.tr || ''),
          context: clip(old.ctx || ''),
          highlight: clip(old.w || ''),
          note: '',
          tags: [],
          createdAt: old.created || now,
          updatedAt: now,
          deleted: false,
        });
        if (old.reps || old.lapses) {
          d.reviews[id] = {
            due: old.due || now,
            interval: old.ivl || 0,
            ease: old.ease || 2.5,
            reps: old.reps || 0,
            lapses: old.lapses || 0,
            last: now,
            updatedAt: now,
          };
        }
      }
    });
  }
  db.cards = [];
  flush();
}

// ---------- Helpers ----------
const WORD_RE = /[ء-غـ-ٰٟٱ]+/g;
const STOP_RE = /[.!؟?؛\n﴾﴿]/;
const EDGE_RE = /^[\s﴾﴿٠-٩]+|[\s﴾﴿٠-٩]+$/g;
const PREFIXES = ['وال', 'فال', 'بال', 'كال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل', 'ك'];
const plural = (n, w) => `${n.toLocaleString()} ${n === 1 ? w : /(?:s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's'}`;
const DAY = 864e5;
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function dueLabel(c) {
  const d = c.due - Date.now();
  if (d <= 0) return 'due now';
  if (d < DAY) return `in ${plural(Math.max(1, Math.round(d / 36e5)), 'hour')}`;
  return `in ${plural(Math.round(d / DAY), 'day')}`;
}
const markWord = (sentence, w) => {
  if (!sentence) return '';
  const i = w ? sentence.indexOf(w) : -1;
  return i < 0 ? esc(sentence) : esc(sentence.slice(0, i)) + `<mark>${esc(w)}</mark>` + esc(sentence.slice(i + w.length));
};
// Arabic inside an English sentence, in the reading face.
const mixAr = t => esc(t || '').replace(/[\u0600-\u06FF][\u0600-\u06FF\s]*[\u0600-\u06FF]|[\u0600-\u06FF]/g, m => `<span class="ar" lang="ar">${m}</span>`);
// Example sentences sometimes arrive with their verse number stuck on the end.
const tidySentence = t => String(t || '').replace(/[\s﴿﴾()]*[٠-٩0-9]+[\s﴿﴾()]*$/, '').trim();
// The grammar model writes words bare. Where the entry beside it has the vowels, use them.
const knownVowels = t => {
  const bareOf = w => w.replace(/[\u064B-\u0652\u0670]/g, '');
  const by = new Map((cur?.model?.answers || []).map(a => withVowels(a.head, a.tr)).filter(hasTashkeel).map(v => [bareOf(v), v]).reverse());
  return t.replace(/[\u0600-\u06FF]+/g, w => by.get(w) || w);
};
// A scrolling panel fades at the bottom while there is more below.
function fadeMore(el) {
  if (!el) return;
  const set = () => el.classList.toggle('more', el.scrollHeight - el.clientHeight - el.scrollTop > 6);
  if (!el.dataset.fades) { el.dataset.fades = '1'; el.addEventListener('scroll', set, { passive: true }); }
  set();
}
const spaced = w => [...norm(w)].join(' ');
// Straight quotes in explanations become curly ones, like the rest of the interface.
const smart = t => String(t || '').replace(/(^|[\s(\[])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s(\[])'/g, '$1‘').replace(/'/g, '’');
// The dictionary prints headwords bare; show them with the vowels its transliteration gives.
const withVowels = (ar, tr) => vowelWord(ar, tr) || ar;
// A word you looked up without its vowels, shown the way its own entry page shows it.
const shown = q => {
  if (!isAr(q) || hasTashkeel(q) || /\s/.test(q)) return q;
  const e = state.hwNorm?.get(norm(q))?.find(x => x[1] === q && !x[3]);
  return e ? withVowels(e[1], e[6]) : q;
};
// The next useful step on an empty screen depends on whether there is anything to read.
const readBtn = (label = 'Open a text') => (db.texts.length ? `<a class="btn primary" href="${curText ? `#/text/${curText.id}` : '#/texts'}">${label}</a>` : newTextBtn);
const sampleLink = '<p class="state-aside">No text ready? <button type="button" class="link" data-act="open-sample">Open a sample text</button></p>';
const newTextBtn = '<button type="button" class="btn primary" data-act="new-text">New text <kbd>⌘N</kbd></button>';
const importPdfBtn = () => `<button type="button" class="btn" data-act="import-book">Import PDF${native() ? ' <kbd>⌘O</kbd>' : ''}</button>`;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg).replace(/\bEsc\b/, '<kbd>esc</kbd>')}</span>${action ? `<button type="button"><span>${esc(action.label)}</span>${action.key ? `<kbd>${action.key}</kbd>` : ''}</button>` : ''}`;
  t.hidden = false;
  if (action) t.querySelector('button').onclick = () => { action.run(); t.hidden = true; };
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, action ? 7000 : 3200);
}

// One icon set: 20 px grid, round joins, weight set in CSS. Directional arrows describe the interface, not the script.
const svgIcon = d => `<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`;
const ICON = Object.fromEntries(Object.entries({
  arrowL: '<path d="M16 10H4M8.5 5.5 4 10l4.5 4.5"/>',
  arrowR: '<path d="M4 10h12M11.5 5.5 16 10l-4.5 4.5"/>',
  desk: '<path d="M3.5 9.2 10 3.8l6.5 5.4v6.3a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"/><path d="M8 16.5v-4.7h4v4.7"/>',
  text: '<path d="M5.5 3h6l3.5 3.5V16a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M11.5 3v3.5H15M7.5 10h5M7.5 13h5"/>',
  book: '<path d="M4.5 15.5V5A2 2 0 0 1 6.5 3h9v11h-9.5a1.5 1.5 0 0 0 0 3h9.5"/>',
  review: '<rect x="3" y="6.5" width="14" height="10" rx="1.5"/><path d="M5 4h10"/>',
  learn: '<path d="M10 4 18 7.8 10 11.6 2 7.8z"/><path d="M5.5 9.7v3.6c0 1.2 2 2.2 4.5 2.2s4.5-1 4.5-2.2V9.7"/>',
  tray: '<path d="M3 11.5 5.2 4.6a1 1 0 0 1 1-.6h7.6a1 1 0 0 1 1 .6L17 11.5V15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 11.5h3.8l1.2 2h4l1.2-2H17"/>',
  vocab: '<path d="M6 3h8a1 1 0 0 1 1 1v13l-5-3.4L5 17V4a1 1 0 0 1 1-1z"/>',
  save: '<path d="M6 3h8a1 1 0 0 1 1 1v13l-5-3.4L5 17V4a1 1 0 0 1 1-1z"/>',
  history: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.7 1.6"/>',
  saved: '<path fill="currentColor" d="M6 3h8a1 1 0 0 1 1 1v13l-5-3.4L5 17V4a1 1 0 0 1 1-1z"/>',
  expand: '<path d="M11.5 4h4.5v4.5M8.5 16H4v-4.5M16 4l-5 5M4 16l5-5"/>',
  copy: '<rect x="7" y="7" width="9.5" height="9.5" rx="1.5"/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v6.5A1.5 1.5 0 0 0 5 13h2"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
  half: '<circle cx="10" cy="10" r="6.5"/><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" stroke="none"/>',
  panel: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><path d="M7.5 4v12"/>',
  moon: '<path d="M16 12A6.5 6.5 0 0 1 8 4a6.5 6.5 0 1 0 8 8z"/>',
  search: '<circle cx="9" cy="9" r="5.5"/><path d="m13 13 3.5 3.5"/>',
  trash: '<path d="M4 6h12M8 6V4h4v2M5.5 6l.7 10.5h7.6L14.5 6"/>',
  back: '<path d="M12 5l-5 5 5 5"/>',
  next: '<path d="M8 5l5 5-5 5"/>',
  download: '<path d="M10 3.5v9M6.5 9.5 10 13l3.5-3.5M4 16.5h12"/>',
  edit: '<path d="M12.5 4.5l3 3L7.5 15.5h-3v-3z"/>',
  folder: '<path d="M3 6a1.5 1.5 0 0 1 1.5-1.5h3L9 6.5h6.5A1.5 1.5 0 0 1 17 8v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z"/>',
  sparkle: '<path d="M9.5 3.5 11 8l4.5 1.5L11 11l-1.5 4.5L8 11 3.5 9.5 8 8zM15.5 13.5v3M14 15h3"/>',
  check: '<path d="M4.5 10.5 8 14l7.5-8"/>',
  warn: '<path d="M10 3.5 17.5 16.5h-15z"/><path d="M10 8.5v3.5M10 14.2v.1"/>',
  close: '<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>',
  chevUp: '<path d="M5.5 12.5 10 8l4.5 4.5"/>',
  chevDown: '<path d="M5.5 8 10 12.5 14.5 8"/>',
  refresh: '<path d="M16 9.5A6 6 0 0 0 5 7M5 3.5V7h3.5M4 10.5A6 6 0 0 0 15 13M15 16.5V13h-3.5"/>',
  zoomIn: '<circle cx="9" cy="9" r="5.5"/><path d="M9 6.5v5M6.5 9h5M13 13l3.5 3.5"/>',
  zoomOut: '<circle cx="9" cy="9" r="5.5"/><path d="M6.5 9h5M13 13l3.5 3.5"/>',
  toc: '<path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9M3.6 5.5h.01M3.6 10h.01M3.6 14.5h.01"/>',
  flag: '<path d="M5 17V3.5M5 4.5h9.5l-2 3.25 2 3.25H5"/>',
  ret: '<path d="M15.5 5v4.2a2 2 0 0 1-2 2H4.8M8 8l-3.2 3.2L8 14.4"/>',
  filter: '<circle cx="10" cy="10" r="6.5"/><path d="M10 3.5v13" /><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" stroke="none"/>',
  sort: '<path d="M6.5 4v12M3.5 13l3 3 3-3M13.5 16V4M10.5 7l3-3 3 3"/>',
  settings: '<path d="M3 6.5h7.5M14.5 6.5H17M3 13.5h2.5M9.5 13.5H17"/><circle cx="12.5" cy="6.5" r="2"/><circle cx="7.5" cy="13.5" r="2"/>',
  side: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><path d="M7.5 4v12"/>',
  link: '<path d="M7.5 5H5a1.5 1.5 0 0 0-1.5 1.5V15A1.5 1.5 0 0 0 5 16.5h8.5A1.5 1.5 0 0 0 15 15v-2.5M11 3.5h5.5V9M16.5 3.5 9 11"/>',
  flag: '<path d="M5 17V4M5 4.5h9.5l-2 3.5 2 3.5H5"/>',
  share: '<path d="M10 12.5v-9M6.5 6.5 10 3l3.5 3.5M5.5 9.5H4.5v7h11v-7h-1"/>',
  contract: '<path d="M16 8.5h-4.5V4M4 11.5h4.5V16M11.5 8.5 16 4M8.5 11.5 4 16"/>',
  steps: '<path d="M3.5 15.5h4v-4h4v-4h4v-4"/>',
}).map(([k, d]) => [k, svgIcon(d)]));

// ---------- Settings ----------
function applySettings() {
  const s = db.settings, root = document.documentElement;
  if (s.theme === 'jelly') s.theme = 'system';
  if (s.theme === 'system') delete root.dataset.theme; else root.dataset.theme = s.theme;
  post({ type: 'theme', theme: s.theme }); // syncs Mac app native panels & Metal backdrop with Desk theme
  root.dataset.arFont = s.arFont;
  root.dataset.size = s.size;
  applyPdfSheetAppearance();
  desk.classList.toggle('focus-mode', !!s.focusMode);
  $$('[data-act="toggle-focus"][aria-pressed]').forEach(b => b.setAttribute('aria-pressed', String(!!s.focusMode)));
  $$('#settings .seg[data-setting]').forEach(seg => {
    const k = seg.dataset.setting;
    $$('button', seg).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === s[k])));
  });
  // One button steps through the three looks; Settings has them all, with Auto.
  const looks = ['light', 'dark', 'sepia'], name = { light: 'Light', dark: 'Dark', sepia: 'Sepia' };
  const now = looks.includes(s.theme) ? s.theme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const next = looks[(looks.indexOf(now) + 1) % 3];
  $$('[data-quick-theme]').forEach(b => {
    b.dataset.quickTheme = next;
    b.title = `${name[now]} theme. Click for ${name[next]}`;
    b.setAttribute('aria-label', `Switch to the ${name[next]} theme`);
  });
  const scMode = getScaffoldMode();
  $$('#settings .seg[data-learn-setting="scaffold"] button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.v === scMode));
  });
  const study = getStudyMode();
  $('#sw-study').setAttribute('aria-checked', String(study));
  const goal = getWeeklyGoal();
  $$('#settings .seg[data-learn-setting="goal"] button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.v === 'off' ? !goal.on : goal.on && +b.dataset.v === goal.size));
  });
  const st = $('#study-toggle');
  if (st) {
    st.setAttribute('aria-pressed', String(study));
    st.classList.toggle('on', study);
  }
  const srs = getSrsPrefs();
  $$('#settings .seg[data-srs-setting="algo"] button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.v === srs.algo));
  });
  $$('#settings .seg[data-srs-setting="retention"] button').forEach(b => {
    b.setAttribute('aria-pressed', String(Math.abs(+b.dataset.v - srs.retention) < 0.005));
  });
  const retRow = $('#srs-retention-row');
  if (retRow) retRow.hidden = srs.algo !== 'fsrs';
  const lisanOn = isArDictEnabled('lisan');
  $('#sw-lisan').setAttribute('aria-checked', String(lisanOn));
}

function getSrsPrefs() {
  const st = Store?.doc?.settings || {};
  const algo = st.srsAlgo || db.settings?.srsAlgo;
  const ret = Number(st.srsRetention ?? db.settings?.srsRetention);
  return {
    algo: algo === 'sm2' ? 'sm2' : 'fsrs',
    retention: Number.isFinite(ret) && ret >= 0.7 && ret <= 0.99 ? ret : DEFAULT_RETENTION,
  };
}

function setSrsPrefs({ algo, retention }) {
  if (algo !== undefined) db.settings.srsAlgo = algo === 'sm2' ? 'sm2' : 'fsrs';
  if (retention !== undefined) db.settings.srsRetention = Number(retention) || DEFAULT_RETENTION;
  persist();
  if (Store) {
    Store.mutate(d => {
      const next = { ...d.settings, updatedAt: Date.now() };
      if (algo !== undefined) next.srsAlgo = db.settings.srsAlgo;
      if (retention !== undefined) next.srsRetention = db.settings.srsRetention;
      d.settings = next;
    });
  }
}

function isArDictEnabled(id) {
  if (!AR_DICTS[id]?.defaultOff) return true;
  const raw = Store?.doc?.settings?.dictOn ?? db.settings?.dictOn ?? '';
  return String(raw).split(',').includes(id);
}

function setArDictEnabled(id, on) {
  const prev = String(Store?.doc?.settings?.dictOn ?? db.settings?.dictOn ?? '').split(',').filter(Boolean);
  const nextSet = new Set(prev);
  if (on) nextSet.add(id); else nextSet.delete(id);
  const joined = [...nextSet].join(',');
  db.settings.dictOn = joined;
  persist();
  if (Store) {
    Store.mutate(d => { d.settings = { ...d.settings, dictOn: joined, updatedAt: Date.now() }; });
  }
  if (on) {
    ensureArRoots(id).then(ok => {
      if (ok && cur?.q) lookup(cur.q, cur.ctx || {}, { quiet: true });
    });
  } else if (cur?.q) {
    lookup(cur.q, cur.ctx || {}, { quiet: true });
  }
}

function reviewRecord(next, now) {
  const rec = {
    due: next.due,
    interval: next.ivl ?? next.interval ?? 0,
    ease: next.ease,
    reps: next.reps,
    lapses: next.lapses,
    last: now,
    updatedAt: now,
  };
  if (Number.isFinite(next.stability)) rec.stability = next.stability;
  if (Number.isFinite(next.difficulty)) rec.difficulty = next.difficulty;
  if (Number.isFinite(next.state)) rec.state = next.state;
  return rec;
}

function toggleStudyMode() {
  const on = !getStudyMode();
  setStudyMode(on);
  applySettings();
  // The word on screen switches too: back to its root challenge in study mode, fully open without.
  if (cur?.model && !cur.scaffold?.gated && cur.model.kind === 'roots') {
    if (on) {
      const ch = buildStudyChallenge({
        word: cur.ctx?.word || cur.q,
        model: cur.model,
        rootFamily: cur.rootFamily,
        encounter: cur.encounterId ? getEncounter(cur.encounterId) : null,
        analysis: cur.analysis,
        ctx: cur.ctx,
        cards: liveCards(),
      });
      cur.studyChallenge = ch;
      cur.studyStep = ch?.active ? 1 : 0;
      cur.studyState = ch?.active ? freshStudyState(ch) : null;
    } else {
      cur.studyStep = 0;
    }
    renderInspector();
    renderGrammarTray();
  }
  // The question itself says the mode is on; only say so when there is none on screen.
  if (on && (studyLayered() || cur?.loading)) $('#toast').hidden = true;
  else toast(on ? 'Study mode on. Work out the root, then see the meaning' : 'Study mode off');
}

function toggleFocus() {
  db.settings.focusMode = !db.settings.focusMode;
  if (route().name === 'text') desk.classList.toggle('insp-off', db.settings.focusMode && selIndex < 0);
  persist();
  applySettings();
  if (db.settings.focusMode) toast('Move the pointer to the top for the toolbar', { label: 'Leave focus', key: 'esc', run: () => { if (db.settings.focusMode) toggleFocus(); } });
  if (route().name === 'desk') renderDesk();
}

// ---------- Engine readiness ----------
const ORDER = ['boot', 'index', 'hw', 'morph', 'full'];
const atLeast = s => ORDER.indexOf(state.readyStage) >= ORDER.indexOf(s);
function ready(stage) {
  return new Promise(res => {
    if (atLeast(stage)) return res();
    const off = onEngineUpdate(() => { if (atLeast(stage)) { off(); res(); } });
  });
}
const STAGE_LABEL = { boot: 'Starting', index: 'Loading Hans Wehr', hw: 'Loading morphology', morph: 'Loading Wiktionary', full: 'Dictionaries ready' };
onEngineUpdate(stage => {
  const el = $('#engine-status');
  el.classList.toggle('ready', stage === 'full');
  el.lastElementChild.textContent = STAGE_LABEL[stage] || stage;
  // A lookup made before Wiktionary arrived may be missing entries: refresh it quietly.
  if (stage === 'full' && cur?.stage && cur.stage !== 'full') lookup(cur.q, cur.ctx, { quiet: true, keepStack: true });
  // Opened before the dictionaries were in: work the estimate out again now there is more to go on.
  if (pageRead && atLeast('morph')) { pageRead.pct = estimateCoverage(pageRead.words).pct; showPageRead(); }
  // Learn needs Hans Wehr (decode words) and morphology (coverage): redraw it once each arrives.
  // Stages can be skipped (cached data jumps straight ahead), so redraw on any stage past the index.
  if (atLeast('hw')) updateLearnBadge();
  if (atLeast('hw') && !learnSession) {
    const rn = route().name;
    if (rn === 'learn') renderLearn();
    else if (rn === 'desk' && atLeast('morph')) { renderDesk(); refreshCoverage(true); }
    else if (rn === 'history' && atLeast('morph')) { const y = view.scrollTop; renderHistory(); view.scrollTop = y; }
  }
});

// ---------- Lookup model ----------
// One structured model feeds the inspector, the full entry view, and the native bridge (window.qamus.current()).
let cur = null;           // { q, ctx, model, stage, loading, analysis }
let lookSeq = 0;
let inspStack = [];       // for "back" after following a link inside a definition
const saveables = new Map();
let saveSeq = 0;

function formICut(e) {
  const s = stripHead(e);
  const cut = s.search(/<b>\s*(I{1,3}|IV|VI{0,3}|IX|X)\s*<\/b>/);
  return cut >= 0 ? s.slice(0, cut).trim() : s;
}

function detectDerivedVerbRoman(q, topParse) {
  if (topParse && topParse.stem?.[1] && !/^(?:PV|IV|CV)/.test(topParse.stem[1])) return null;
  const raw = String(q || '').trim().replace(/^[وف]?(?:[كبلس](?=[\u0621-\u064A\u064B-\u065F]))?/, '');
  if (/^(?:ال|لل)/.test(norm(raw))) return null;
  const stemRaw = String(topParse?.stem?.[0] || '');
  const hasShadda = /[\u064B-\u0650]*\u0651/.test(raw) || /[\u064B-\u0650]*\u0651/.test(stemRaw);
  const impDamma = /^[يتأن]\u064F/.test(raw);
  const stemNorm = norm(stemRaw);

  if (/^است|^ست/.test(stemNorm) && stemNorm.length >= 4) return 'X';
  if (stemNorm.startsWith('ت') && hasShadda && stemNorm.length >= 4) return 'V';
  if (/^ت.\u064E?ا/.test(norm(stemRaw)) && stemRaw.startsWith('ت') && stemNorm.length >= 4) return 'VI';
  if (hasShadda) return 'II';
  if (impDamma) {
    if (/^[يتأن]\u064F?.\u064E?ا/.test(raw)) return 'III';
    return 'IV';
  }
  if (/^أ/.test(stemRaw) && stemNorm.length >= 4) return 'IV';
  if (/^.\u064E?ا.$/.test(stemRaw.replace(/[\u064B-\u065F]/g, ''))) return 'III';
  if (/^(?:ان|ن)/.test(stemNorm) && stemNorm.length >= 4) return 'VII';
  if (stemRaw && /^.\u0652?ت/.test(stemRaw.replace(/[\u064B-\u0650]/g, ''))) return 'VIII';
  return null;
}

function buildModel(q, res) {
  const m = { query: q, kind: res.kind, word: q, tr: '', parses: [], roots: [], answers: [], sources: {}, retry: null };
  if (res.kind === 'english') {
    const r = searchEnglish(q);
    m.english = [...r.tr, ...r.scored.map(x => x[1]).filter(e => !r.tr.includes(e))].slice(0, 40);
    m.total = r.total || 0;
    return m;
  }
  if (res.kind === 'fallback') {
    m.near = nearestMatches(res.n).slice(0, 14);
    return m;
  }
  if (res.kind === 'passage') return m;

  const roots = res.roots || [];
  const o = res.opt || {};
  const particles = o.particles || [];
  // The engine marks و/ف + particle readings (فلمّا = فَ + لَمَّا) with `_prefix`.
  const particlePrefix = particles[0]?._prefix || '';
  const hits = o.exactHits?.size ? o.exactHits : (o.hits || new Set());
  m.retry = o.retry || null;

  // Parses (prefix + stem + suffix)
  m.parses = uniqParses(o.parses || []).slice(0, 3).map(a => ({
    tag: a.stem[1] || '',
    segments: [
      a.pre[0] && { role: 'prefix', ar: a.pre[0], gloss: a.pre[2] || 'prefix' },
      { role: 'stem', ar: a.stem[0], gloss: (a.stem[2] || '').split(';')[0] },
      a.suf[0] && { role: 'suffix', ar: a.suf[0], gloss: a.suf[2] || 'suffix' },
    ].filter(Boolean),
    root: rootLabel(a.stem),
    gloss: [a.pre[2], (a.stem[2] || '').replace(/;/g, '; '), a.suf[2]].filter(Boolean).join(' + '),
  }));

  const seenRootLetters = new Set();
  m.roots = roots.map(rid => {
    const r = state.byId.get(rid);
    if (!r) return null;
    const letters = [...r[1]].join(' ');
    if (seenRootLetters.has(letters)) return null;
    seenRootLetters.add(letters);
    return { id: rid, letters, quran: r[5] || 0, words: (state.kids.get(rid)?.length || 0) + 1, forms: state.formsBy.get(rid)?.length || 0 };
  }).filter(Boolean);

  // Lead answers: what the word means, before any wall of entries.
  for (const p of particles.slice(0, 2)) {
    m.answers.push({ source: 'particle', key: 'p:' + p.ar, head: p.ar, tr: p.tr, label: particlePrefix ? `${particlePrefix} + ${p.enCat}` : p.enCat, html: esc(p.meaning) + (p.effect ? `<div class="muted" style="margin-top:4px;font-size:12.5px">عمل · ${esc(p.effect)}</div>` : ''), gloss: `${p.enCat}: ${p.meaning}` });
  }
  // Elevate derived Verb Forms (II–X) when harakat/parse point to one (e.g. يُسلّم -> Form II سَلَّمَ above Form I سَلِمَ).
  const topParse = (o.parses || [])[0];
  const verbal = !!topParse && /^(PV|IV|CV)/.test(topParse.stem[1]);
  const derivedRoman = !particles.length ? detectDerivedVerbRoman(q, topParse) : null;
  if (derivedRoman && derivedRoman !== 'I') {
    const pool = [...(o.forms || []), ...roots.flatMap(rid => state.formsBy.get(rid) || [])];
    const matchedForm = pool.find(f => f && f[1] === derivedRoman && f[3]);
    if (matchedForm) {
      m.answers.push({ source: 'form', key: `form:${matchedForm[0]}:${matchedForm[1]}`, head: matchedForm[2] || '', tr: '', label: `Form ${matchedForm[1]}`, html: defHtml(matchedForm[3]), gloss: shortGloss(matchedForm[3], 140), root: rootLetters(matchedForm[0]) });
    }
  }
  // Keep the engine's hit order, except when explicit إ appears on the token (e.g. الإمام -> إِمَام before أَمَامَ).
  const rawNoAl = String(q || '').replace(/^(?:وال|فال|بال|كال|ال|و|ف|ب|ك)/, '');
  const hitEntries = [...hits].map(id => state.byId.get(id)).filter(Boolean);
  if (rawNoAl.startsWith('إ')) {
    hitEntries.sort((a, b) => {
      const score = e => ((String(e[1] || '').startsWith('إ') || /^[iī]/i.test(String(e[6] || ''))) ? 0 : 1);
      return score(a) - score(b);
    });
  }
  for (const e of hitEntries.slice(0, 3)) {
    const html = e[3] ? formICut(e) : stripHead(e);
    m.answers.push({ source: 'hw', key: 'hw:' + e[0], head: e[1], tr: e[6] || '', label: e[3] && verbal ? 'Form I' : 'Hans Wehr', html: defHtml(html), gloss: shortGloss(html, 140), root: rootLetters(e[4]) });
  }
  for (const f of (o.forms || []).slice(0, 2)) {
    if (!f[3]) continue;
    m.answers.push({ source: 'form', key: `form:${f[0]}:${f[1]}`, head: f[2] || '', tr: '', label: `Form ${f[1]}`, html: defHtml(f[3]), gloss: shortGloss(f[3], 140), root: rootLetters(f[0]) });
  }
  if (!m.answers.length && state.W) {
    for (const k of (o.wikt || []).slice(0, 2)) {
      const e = state.W.entries[k];
      m.answers.push({ source: 'wikt', key: 'wikt:' + k, head: e[0], tr: e[1] || '', label: 'Wiktionary', html: defHtml(e[2], ['i', 'br', 'ol', 'li']), gloss: shortGloss(e[2], 140) });
    }
  }
  if (!m.answers.length) {
    for (const a of uniqParses(o.bwOnly || []).slice(0, 2)) {
      const w = a.stem[4] || a.stem[0];
      m.answers.push({ source: 'lexicon', key: 'lex:' + w, head: w, tr: '', label: 'Lexicon', html: esc(a.stem[2].replace(/;/g, '; ')), gloss: a.stem[2].replace(/;/g, '; '), root: rootLabel(a.stem) });
    }
  }
  if (!m.answers.length && roots.length) {
    const r = state.byId.get(roots[0]);
    if (r) m.answers.push({ source: 'hw', key: 'hw:' + r[0], head: r[1], tr: r[6] || '', label: 'Hans Wehr', html: defHtml(formICut(r)), gloss: shortGloss(formICut(r), 140), root: rootLetters(r[0]) });
  }
  // Two roots can share one entry (قاموس under ق م س and ق ا م و س): show it once.
  const seenAnswers = new Set();
  m.answers = m.answers.filter(a => {
    const k = norm(a.head) + '|' + plain(a.html).slice(0, 120);
    if (seenAnswers.has(k)) return false;
    seenAnswers.add(k);
    return true;
  });

  // Harakat & compound-parse sanity check:
  // Prevent unvocalized collisions like إِنَّا (indeed we) ranking انا (ana = "I") at #1.
  if (hasTashkeel(q) && m.answers.length) {
    const scoreAnswer = a => {
      let pen = 0;
      const head = a.head || '';
      const tr = (a.tr || '').trim().toLowerCase();
      if (q.startsWith('إ') && (head.startsWith('أ') || head.startsWith('آ') || /^[aāuū]/.test(tr))) pen += 2;
      if (q.startsWith('أ') && (head.startsWith('إ') || /^[iī]/.test(tr))) pen += 2;
      if (/ّ/.test(q) && tr && !/(.)\1/.test(tr)) pen += 1;
      if (a.source === 'particle') pen -= 1;
      if (derivedRoman && a.source === 'form' && a.label === `Form ${derivedRoman}`) pen -= 3;
      return pen;
    };
    const p0 = m.parses[0];
    const isCompoundParse = p0 && p0.segments.length > 1 && p0.gloss;
    const leadPen = scoreAnswer(m.answers[0]);
    if (leadPen > 0) {
      m.answers = [...m.answers].sort((a, b) => scoreAnswer(a) - scoreAnswer(b));
      // If even the best remaining dictionary entry still clashes and Buckwalter parsed a compound (e.g. إنَّ + ا),
      // surface the parsed reading at the top so 1-click Save is right even before AI finishes.
      if (isCompoundParse && scoreAnswer(m.answers[0]) > 0) {
        m.answers.unshift({
          source: 'lexicon',
          key: 'parse:' + q,
          head: q,
          tr: '',
          label: 'Parsed',
          html: esc(p0.gloss),
          gloss: p0.gloss,
          root: p0.root || '',
        });
      }
    }
  }

  // Headword shown big: the dictionary form, unless the user typed harakat
  const lead = m.answers[0];
  m.word = particles[0] ? (particles[0]._exact || particlePrefix ? particles[0].ar : q) : hasTashkeel(q) ? q : (lead?.head || q);
  m.tr = lead?.tr || '';
  m.exactHarakat = hasTashkeel(q) && ((o.exactHits?.size || 0) > 0 || particles.some(p => p._exact));

  // Secondary sources, rendered lazily
  const laneKeys = [...new Set([...roots.map(rid => laneKey(norm(state.byId.get(rid)?.[1] || ''))), ...(o.laneOnly || []).map(lr => laneKey(lr))].filter(Boolean))];
  const arKeys = arKeysFor(roots, [...(o.laneOnly || []), o.arWord || '']);
  m.sources = { roots, hits: new Set([...hits, ...(o.hits || [])]), particles, wikt: o.wikt || [], laneKeys, laneWant: o.laneWord || norm(q), arKeys, arWant: norm(q).replace(/^ال/, '') };
  return m;
}
function rootLetters(rid) {
  const r = state.byId.get(rid);
  return r ? [...r[1]].join(' ') : '';
}

function resolveWithHamzaFallback(q) {
  let res = resolveQuery(q);
  if (res.kind !== 'fallback') return res;
  // Classical participles/plurals ending in hamza-on-ya (e.g. المتجرّئين, المستهزئين, المتبرّئين, القارئين)
  // often miss Buckwalter/index because final أ/ء becomes ئ before ين/ون/ات.
  const stripped = norm(q);
  const cands = new Set();
  const baseNoAl = stripped.replace(/^(?:وال|فال|بال|كال|لل|ال|و|ف|ب|ل|ك)/, '');
  const stems = [stripped, baseNoAl].filter(Boolean);
  for (const s of stems) {
    const noSuf = s.replace(/(?:ين|ون|ان|ات|هما|هم|هن|كم|كن|ها|ه|ة)$/, '');
    if (noSuf && noSuf !== s) {
      cands.add(noSuf);
      if (noSuf.endsWith('ئ')) {
        cands.add(noSuf.slice(0, -1) + 'أ');
        cands.add(noSuf.slice(0, -1) + 'ء');
      }
      if (noSuf.startsWith('م') && noSuf.length >= 4) {
        const verb = noSuf.slice(1);
        cands.add(verb);
        if (verb.endsWith('ئ')) {
          cands.add(verb.slice(0, -1) + 'أ');
          cands.add(verb.slice(0, -1) + 'ء');
        }
      }
    }
    if (s.includes('ئ')) {
      cands.add(s.replace(/ئ/g, 'أ'));
      cands.add(s.replace(/ئ/g, 'ء'));
    }
  }
  for (const cand of cands) {
    if (!cand || cand.length < 2) continue;
    const alt = resolveQuery(cand);
    if (alt.kind === 'roots' && alt.roots?.length) {
      return { ...alt, q };
    }
  }
  return res;
}

// ---------- Active Learning Per-Page State ----------
let pageTapLog = [];        // [{ word, head, gloss, root, sentence, tier, isSticky, lookups }]
let pageRecallState = null; // null | { active, items, idx, revealed, done, recalledCount }

function resetPageLearningState() {
  pageTapLog = [];
  pageRecallState = null;
}

function refreshStickyMarkers() {
  $$('.passage .w, .pdf-overlay .pdf-word').forEach(el => {
    const tk = tokens[+el.dataset.i];
    if (tk) el.classList.toggle('sticky', !isKnown(tk.w) && isStickyWord(tk.w));
  });
}

// A recall while reading counts as a review only when the card is actually due (or new), graded "Good" by the
// same scheduler as the Review screen. Forgetting a saved card resets it whether or not it was due.
// The gate fires at most once per word per day, so this can't run up a card's interval.
function gradeCardFromReading(cardId, remembered) {
  if (!Store || !cardId) return false;
  const card = liveCards().find(c => c.id === cardId);
  if (!card) return false;
  if (remembered && !isDueNow(card, folderTree())) return false;
  const next = { ...card };
  schedule(next, remembered ? 3 : 1);
  const now = Date.now();
  Store.mutate(d => {
    d.reviews[card.id] = reviewRecord(next, now);
  });
  refreshKnown();
  return true;
}

// Close the recall gate. Only "you should know this" is a test; working a new word out from its root is practice,
// so revealing it costs nothing (it just isn't asked again today).
function resolveGate(remembered) {
  const sc = cur?.scaffold;
  if (!sc?.gated) return;
  const word = cur.ctx?.word || cur.q;
  if (sc.kind === 'should_know') {
    recordRecallOutcome({ word, rootLetters: sc.rootLetters, remembered });
    const graded = sc.savedCardId ? gradeCardFromReading(sc.savedCardId, remembered) : false;
    if (remembered) toast(graded ? 'Nice. That counts as today’s review of this card.' : 'Nice, you remembered it.');
    else if (graded) toast('Card reset: it’s back in today’s review.');
  } else if (remembered) {
    recordRecallOutcome({ word, rootLetters: sc.rootLetters, remembered: true });
    toast('Nice, worked out from the root.');
  } else {
    markGateSeen(word);
  }
  sc.gated = false;
  if (cur.profile) cur.profile.isSticky = isStickyWord(word);
  refreshStickyMarkers();
  renderInspector();
  renderGrammarTray();
}

function curPageKey() {
  if (curQalam) return `qalam:${curQalam.meta.id}:${curQalam.page}`;
  if (curText) return `text:${curText.id}`;
  if (curBook) return `book:${curBook.book.id}:${curBook.page}`;
  return '';
}

function pageUniqueWords() {
  return new Set(tokens.map(t => norm(t.w)).filter(Boolean)).size;
}

// Reading a page past without clicking a word is what makes it "known" for the coverage estimate.
let pageRead = null;
function flushPageRead() {
  if (!pageRead) return;
  const { key, words, openedAt, pct, title } = pageRead;
  pageRead = null;
  const counted = recordPageRead({ pageKey: key, words, tapped: pageTapped(key), dwellMs: Date.now() - openedAt });
  if (counted && pct >= 98) noteFluentPage({ pageKey: key, title, pct });
}

function startPageRead() {
  const key = curPageKey();
  if (!key || !tokens.length || pageRead?.key === key) return;
  flushPageRead();
  const words = [...new Set(tokens.map(t => norm(t.w)).filter(Boolean))];
  const pct = atLeast('morph') ? estimateCoverage(words).pct : null;
  const title = curQalam ? `${curQalam.meta.titleEn} · p.${curQalam.page}` : (curText ? curText.title : (curBook ? `${curBook.book.title} · p.${curBook.page}` : ''));
  pageRead = { key, words, openedAt: Date.now(), pct, title };
  learnDb.lastRead = { pageKey: key, at: Date.now() };
  persistLearn();
  showPageRead();
  if (curBook) renderNextPagePreview();
}
function showPageRead() {
  const el = $('#page-cov-stat');
  if (!el || pageRead?.pct == null) return;
  el.parentElement.hidden = false;
  el.textContent = `${el.matches('dd') ? 'About ' : ''}${pageRead.pct}%`;
}
window.addEventListener('pagehide', flushPageRead);

// Under a book page: the few new roots waiting on the next one.
let nextPreviewKey = '';
function renderNextPagePreview() {
  const book = curBook;
  if (!book || book.page >= book.book.pageCount) return;
  const key = `${book.book.id}:${book.page + 1}`;
  if (nextPreviewKey === key) return;
  nextPreviewKey = key;
  fetch(`/api/books/${encodeURIComponent(book.book.id)}/page/${book.page + 1}/overlay`)
    .then(r => (r.ok ? r.json() : null))
    .then(ov => {
      if (!ov || curBook !== book) return;
      const words = (ov.tokens || []).map(t => t.w);
      if (words.length < 8) return;
      const { pct } = estimateCoverage(words);
      const roots = previewNewRoots(words, { texts: db.texts || [], n: 3 });
      const mount = $('#next-preview-mount');
      if (!mount || !roots.length) return;
      mount.innerHTML = `<section class="next-preview"><h3 class="block-title">New roots on the next page<span>you know about ${pct}% of it</span></h3>
        <div class="words">${roots.map(r => `<button type="button" class="word-btn" data-q="${esc(r.letters)}" lang="ar">${esc(r.letters)}${r.hint ? `<small lang="en" dir="ltr">${esc(r.hint)}</small>` : ''}</button>`).join('')}</div></section>`;
    })
    .catch(() => {});
}

function updatePageIndependenceUI(tappedNorm = '') {
  if (!tokens.length) return;
  const pageKey = curPageKey();
  const title = curText ? curText.title : (curBook ? `${curBook.book.title} · p.${curBook.page}` : '');
  const uniqueWords = pageUniqueWords();
  // Only a click records anything; opening or flipping to a page never enters it into the average.
  if (pageKey && tappedNorm) recordPageTap({ pageKey, title, uniqueWords, wordNorm: tappedNorm });
  const { pct } = computePageIndependence({ uniqueWords, tappedUniqueCount: pageTapped(pageKey).length });
  const el = $('#page-indep-stat');
  if (el) el.textContent = `${pct}%`;
  renderPageRecallStrip();
}

function renderPageRecallStrip() {
  const mount = $('#page-recall-mount');
  if (!mount) return;
  const items = selectPageRecallItems(pageTapLog, 3);
  // Never interrupt a word you are still decoding.
  if (!pageRecallState?.active && (items.length < 2 || studyLayered() || cur?.scaffold?.gated)) {
    mount.innerHTML = '';
    return;
  }
  const wrap = html => { mount.innerHTML = `<section class="recall">${html}</section>`; };
  if (!pageRecallState?.active) {
    return wrap(`<div><h3>Check yourself before you move on</h3>
      <p class="muted">${items.map(it => `<span class="ar" lang="ar">${esc(it.word)}</span>`).join('  ')}</p></div>
      <button type="button" class="btn" data-act="start-page-recall">Start</button>`);
  }
  if (pageRecallState.done) {
    const total = pageRecallState.items.length, hit = pageRecallState.recalledCount;
    return wrap(`<div><h3>${hit === total ? 'You remembered all of them' : `You remembered ${hit} of ${total}`}</h3>
      <p class="muted">${hit === total ? 'On to the next page.' : 'The ones you missed will be marked in your reading from now on.'}</p></div>
      <button type="button" class="btn" data-act="close-page-recall">Done</button>`);
  }
  const it = pageRecallState.items[pageRecallState.idx];
  const saved = liveCards().some(c => norm(c.head) === norm(it.head || it.word) || norm(c.w) === norm(it.word));
  mount.innerHTML = `<section class="recall open">
    <header><h3>What does it mean here?</h3><span class="muted num">${pageRecallState.idx + 1} of ${pageRecallState.items.length}</span>
      <button type="button" class="icon-btn sm" data-act="close-page-recall" aria-label="Stop the check" title="Stop">${ICON.close}</button></header>
    <p class="recall-q" lang="ar">${markWord(it.sentence || it.word, it.word)}</p>
    ${pageRecallState.revealed ? `<p class="recall-a"><span class="ar" lang="ar">${esc(it.head || it.word)}</span>${esc(it.gloss)}${it.root ? ` <span class="muted">root <span class="ar" lang="ar">${esc(it.root)}</span></span>` : ''}</p>
    <div class="gate-actions">
      <button type="button" class="btn primary" data-act="recall-grade" data-ok="1">Got it</button>
      <button type="button" class="btn" data-act="recall-grade" data-ok="0">Not yet</button>
      ${saved ? `<span class="tag known">${ICON.saved}<span>Saved</span></span>` : `<button type="button" class="btn ghost" data-act="recall-save">${ICON.save}<span>Save</span></button>`}
    </div>` : '<div class="gate-actions"><button type="button" class="btn primary" data-act="recall-reveal">Show the meaning</button></div>'}
  </section>`;
}

let activeCloudAbort = null;
function currentActivePageText() {
  if (curQalam?.pageText) return curQalam.pageText;
  if (curText?.body) return curText.body;
  if (curBook?.pageText) return curBook.pageText;
  return cur?.ctx?.surrounding || cur?.ctx?.sentence || '';
}

async function runCloudAnalysis({ presetOverride = null, force = false } = {}) {
  if (native() || !cur?.ctx?.sentence) return;
  const prefs = getAiPrefs();
  const canTrySharedOnly = !force && !!cur.ctx.bookContext && prefs.useSharedCache !== false;
  if (!hasApiKey() && !canTrySharedOnly) {
    openSettings('ai');
    toast('Add your Anthropic API key (stored only on this device)');
    return;
  }
  if (activeCloudAbort) { try { activeCloudAbort.abort(); } catch {} }
  const ctrl = new AbortController();
  activeCloudAbort = ctrl;
  const targetSeq = lookSeq;
  const snapCur = cur;
  const word = snapCur.ctx.word || snapCur.q;

  if (hasApiKey() || force) {
    window.qamus.showAnalysis('pending', word);
  }

  try {
    const res = await analyzeWordWithClaude({
      word,
      sentence: snapCur.ctx.sentence,
      surrounding: snapCur.ctx.surrounding || snapCur.ctx.sentence,
      occurrence: snapCur.ctx.occurrence || 1,
      pageText: currentActivePageText(),
      model: snapCur.model,
      loaders: { loadLaneEntries, arShard },
      bookContext: snapCur.ctx.bookContext || null,
      presetOverride,
      force,
      signal: ctrl.signal,
    });
    if (targetSeq !== lookSeq || !cur) return;
    window.qamus.showAnalysis(res, word);
  } catch (err) {
    if (err?.name === 'AbortError' || targetSeq !== lookSeq || !cur) return;
    if (err?.message === 'NO_KEY' && canTrySharedOnly) {
      window.qamus.showAnalysis(null, word);
    } else {
      window.qamus.showAnalysis({ error: err?.message === 'NO_KEY' ? 'No API key set.' : (err?.message || String(err)) }, word);
    }
  } finally {
    if (activeCloudAbort === ctrl) activeCloudAbort = null;
  }
}

async function handleWebImageScan(file) {
  if (!file) return;
  if (!hasApiKey()) {
    openSettings('ai');
    toast('Add your Anthropic API key first to scan Arabic pages');
    return;
  }
  toast('Scanning Arabic page with Haiku 5.5…');
  try {
    const { dataUrl, base64, mediaType } = await compressImageToJpeg(file);
    const body = await scanImageWithClaude({ base64, mediaType });
    const cleanTitle = (file.name || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const tx = addText(body, { title: cleanTitle, source: 'scan', note: 'Scanned page (Haiku 5.5)', imageUrl: dataUrl });
    if (tx) go('#/text/' + encodeURIComponent(tx.id));
  } catch (err) {
    toast('Scan failed: ' + (err?.message || err));
  }
}

async function lookup(q, ctx = {}, opts = {}) {
  q = String(q || '').trim();
  if (!q) return;
  if (!opts.keepStack && !opts.fromLink) inspStack = [];
  if (opts.fromLink && cur?.model) inspStack.push({ q: cur.q, ctx: cur.ctx });
  if (activeCloudAbort) { try { activeCloudAbort.abort(); } catch {} activeCloudAbort = null; }
  const seq = ++lookSeq;
  if (!opts.quiet) {
    cur = { q, ctx, loading: true };
    renderInspector();
  }
  await ready('morph');
  const res = resolveWithHamzaFallback(q);
  if (res.kind === 'roots' && res.roots.length) {
    try { await loadHw(res.roots); } catch {}
  }
  // An English search reads every definition, so all of the dictionary has to be in first.
  if (res.kind === 'english') try { await loadHw(state.HW.chunks); } catch {}
  if (seq !== lookSeq) return;
  const model = buildModel(res.q || q, res);
  const cards = liveCards();
  const profile = classifyWordProfile(model, q, cards);
  const rootFamily = buildRootFamily(model, cards, q);
  const scaffold = opts.quiet
    ? (cur?.scaffold || { gated: false })
    : computeScaffoldPlan({ model, word: q, ctx, cards, profile, rootFamily, pageKey: ctx?.sentence ? curPageKey() : '' });

  if (!opts.quiet && model.kind === 'roots') {
    // Stepping through words with the arrow keys is browsing, not looking up: it never counts.
    // Function words never count either: they're learned by exposure, not by flashcard.
    const counts = !ctx?.stepped && !profile?.isParticle && !isProperWord(ctx?.word || q);
    const pageKey = ctx?.sentence ? curPageKey() : '';
    const updatedStats = counts
      ? recordWordLookup({ word: q, headword: model.word, rootLetters: model.roots?.[0]?.letters || '', pageKey })
      : null;
    if (profile && updatedStats) {
      profile.lookups = updatedStats.lookups;
      profile.isSticky = !!updatedStats.sticky;
    }
    if (ctx?.sentence && !ctx?.stepped) {
      const lead = model.answers?.[0] || null;
      if (counts && lead?.gloss) {
        pageTapLog.push({
          word: ctx.word || q,
          head: model.word,
          gloss: shortGloss(plain(lead.gloss), 90),
          contextual: false,
          answer: lead,
          root: model.roots?.[0]?.letters || '',
          sentence: ctx.sentence,
          tier: profile?.tier || 'standard',
          isSticky: !!profile?.isSticky,
          lookups: profile?.lookups || 1,
        });
      }
      updatePageIndependenceUI(norm(ctx.word || q));
      refreshStickyMarkers();
    }
    pushHistory(q, model.answers[0]?.gloss || '');
  }

  let encounterId = opts.quiet ? cur?.encounterId || null : null;
  if (!opts.quiet && model.kind === 'roots' && ctx?.sentence && !ctx?.stepped && !profile?.isParticle && !isProperWord(ctx?.word || q)) {
    const rawParse0 = res?.opt?.parses?.[0] || null;
    const isKnownHw = cards.some(c => norm(c.head) === norm(model.word) || norm(c.w) === norm(q));
    encounterId = recordEncounter({
      word: ctx.word || q,
      headword: model.word,
      rootLetters: model.roots?.[0]?.letters || '',
      rawParse: rawParse0,
      model,
      sentence: ctx.sentence,
      pageKey: curPageKey(),
      gate: scaffold?.gated ? scaffold.kind : null,
      isKnownHeadword: isKnownHw,
      parseAmbiguous: (res?.opt?.parses?.length || 0) > 1,
    });
    updateLearnBadge();
  }

  const wantStudy = !opts.quiet && !opts.fromLink && !opts.studyResolved
    && getStudyMode() && !scaffold?.gated && model.kind === 'roots'
    && Boolean(encounterId || ctx?.sentence || route().name === 'text' || route().name === 'book');
  const nextAnalysis = (opts.quiet || (cur?.ctx?.word && norm(cur.ctx.word) === norm(q) && cur.ctx?.sentence === ctx?.sentence)) ? cur?.analysis : null;
  const studyChallenge = opts.quiet
    ? (cur?.studyChallenge || null)
    : (wantStudy ? buildStudyChallenge({
        word: ctx?.word || q,
        model,
        rootFamily,
        encounter: encounterId ? getEncounter(encounterId) : null,
        analysis: nextAnalysis,
        ctx,
        cards,
      }) : null);
  const studyStep = opts.quiet ? (cur?.studyStep || 0) : (studyChallenge?.active ? 1 : 0);
  const studyState = opts.quiet ? (cur?.studyState || null) : (studyChallenge?.active ? freshStudyState(studyChallenge) : null);
  cur = {
    q, ctx, model, stage: state.readyStage, loading: false,
    analysis: nextAnalysis,
    profile, rootFamily, scaffold, encounterId, studyStep, studyChallenge, studyState,
  };
  renderInspector();
  if (ctx?.sentence) renderPageRecallStrip();
  if (studyLayered() && !opts.quiet && !ctx?.stepped) $('#study-root-inp')?.focus({ preventScroll: true });
  if (route().name === 'entry' && route().arg === q) renderEntry(q);
  post({ type: 'lookup', lookup: window.qamus.current() });
  if (!native() && !opts.quiet && ctx?.sentence && !ctx?.stepped) {
    const prefs = getAiPrefs();
    if (prefs.autoAnalyze && (hasApiKey() || (ctx.bookContext && prefs.useSharedCache !== false))) {
      runCloudAnalysis({ force: false });
    }
  }
}

function pushHistory(q) {
  const clean = clip(q, 200);
  if (!clean) return;
  if (Store) {
    if (Store.doc.settings?.pauseHistory) return;
    if (liveHistory()[0]?.q === clean) return;
    Store.mutate(d => {
      const maxT = d.history.reduce((m, h) => (h.q === clean && h.t > m ? h.t : m), 0);
      const t = Math.max(Date.now(), (d.settings.historyClearedAt || 0) + 1, maxT + 1);
      d.history = [{ q: clean, t }, ...d.history.filter(h => h.q !== clean)];
      let live = 0;
      d.history = d.history.filter(h => h.deleted || ++live <= 500);
    }, { quiet: true });
    return;
  }
  const n = norm(clean);
  db.history = (db.history || []).filter(h => norm(h.q) !== n);
  db.history.unshift({ q: clean, g: '', t: Date.now() });
  db.history.length = Math.min(db.history.length, 300);
  persist();
}

// ---------- Cards / SRS (backed by live QamusStore + QamusSync) ----------
function primarySaveTarget() {
  if (!cur?.model) return null;
  const a = cur.analysis;
  const ctx = cur.ctx || {};
  const answers = cur.model.answers || [];
  // When Grammar-in-Context has analyzed this word in its sentence, 1-click Save uses
  // the exact contextual reading & meaning (preserving the sentence example) instead of blindly
  // grabbing dictionary row #1 (which breaks on homographs like إِنَّا vs أَنَا).
  if (a && typeof a === 'object' && !a.error && a.meaningHere) {
    const word = (a.vocalized && a.vocalized !== '—') ? a.vocalized : (ctx.word || cur.q || cur.model.word);
    const posEn = (a.partOfSpeech || '').toLowerCase();
    const posAr = a.arabicTag || '';
    const isParticle = /particle|conjunction|preposition|pronoun|interjection/.test(posEn) || /حرف|أداة|ضمير/.test(posAr);
    const aRoot = (a.root || '').trim();
    const aRootNorm = norm(aRoot);
    const matched = answers.find(x => {
      if (aRootNorm && x.root && norm(x.root) === aRootNorm) return true;
      if (isParticle && x.source === 'particle' && norm(x.head) === norm(word)) return true;
      return false;
    });
    return {
      _contextual: true,
      source: 'custom',
      key: '',
      head: word,
      tr: matched?.tr || '',
      gloss: a.meaningHere.trim(),
      root: isParticle ? '' : (aRoot || matched?.root || ''),
    };
  }
  const held = sentenceCard();
  return held ? { _contextual: true, source: 'custom', key: '', head: held.head, tr: '', gloss: held.gloss, root: held.root || '' } : answers[0] || null;
}
// The card this word already has from this very sentence. It is known from the first paint, with no need of the model.
const sentenceCard = (c = cur) => (c?.ctx?.sentence ? liveCards().find(x => x.ctx === c.ctx.sentence && norm(x.w || x.head) === norm(c.ctx.word || c.q)) : null);

function findSavedCard(a, asWritten) {
  const cards = liveCards();
  const headKey = norm(a?.head || '');
  const writKey = norm(asWritten || '');
  const ref = a?.key || '';
  if (a?._contextual) {
    const sent = cur?.ctx?.sentence || '';
    return cards.find(c =>
      (c.head === a.head && c.gloss === a.gloss) ||
      (sent && c.ctx === sent && norm(c.w || c.head) === (writKey || headKey))
    ) || null;
  }
  // A card that knows its entry matches only that entry: saving قرأ "to read" must not mark (or let
  // a second tap remove) قرء "menses" just because both came from the same written word يقرأ.
  // Cards without a ref (older or website-made) fall back to matching by word.
  return cards.find(c => (ref && c.ref)
    ? c.ref === ref
    : (headKey && c.key === headKey && (!hasTashkeel(a?.head || '') || !hasTashkeel(c.head || '') || c.head === a.head))
      || (writKey && c.key === writKey && (!hasTashkeel(asWritten || '') || !hasTashkeel(c.head || '') || c.head === asWritten))
  ) || null;
}
const isSaved = (a, asWritten) => !!findSavedCard(a, asWritten);
let knownSet = new Set();
function refreshKnown() {
  const cards = liveCards();
  knownSet = new Set(cards.flatMap(c => [norm(c.w), norm(c.head), c.key]).filter(Boolean));
  const T = folderTree();
  const due = cards.filter(c => isDueNow(c, T)).length;
  const dc = $('#due-count'), vc = $('#vocab-count');
  dc.hidden = !due; dc.textContent = due;
  vc.hidden = !cards.length; vc.textContent = cards.length;
  const td = $('#tab-due');
  if (td) { td.hidden = !due; td.textContent = due; }
  updateLearnBadge(cards);
}

function updateLearnBadge(cards = liveCards()) {
  const lc = $('#learn-count');
  if (!lc) return;
  const due = learnDueCount({ texts: db.texts || [], cards });
  if (atLeast('hw')) try { localStorage.setItem('qamus.learnDue', due); } catch {}
  lc.hidden = !due;
  lc.textContent = due;
}
function isKnown(tok) {
  const n = norm(tok);
  if (knownSet.has(n)) return true;
  return PREFIXES.some(p => n.length > p.length + 1 && n.startsWith(p) && knownSet.has(n.slice(p.length)));
}

function saveAnswer(a, ctx = cur?.ctx || {}) {
  if (!a) return;
  const asWritten = ctx.word || cur?.q || a.head;
  const existing = findSavedCard(a, asWritten);
  if (existing) {
    deleteCardById(existing.id, existing.head);
    return;
  }
  const word = clip(a.head || asWritten);
  const src = mapSource(a.source);
  const folder = targetSaveFolder();
  const gloss = clip(plain(a.gloss || ''), 2048);
  const now = Date.now();
  let newId = '';
  if (Store) {
    newId = uid('c');
    Store.mutate(d => {
      ensureInbox(d);
      d.cards.push({
        id: newId,
        folder,
        word,
        key: clip(norm(word)),
        root: clip(a.root || ''),
        source: src,
        ref: src === 'custom' ? '' : clip(a.key || '', 200),
        gloss,
        arGloss: '',
        translit: clip(a.tr || ''),
        context: clip(ctx.sentence || ''),
        highlight: clip(asWritten || ''),
        note: '',
        tags: [],
        createdAt: now,
        updatedAt: now,
        deleted: false,
      });
    });
    lsSet('qamus.lastFolder', folder);
  }
  refreshKnown(); rerenderSaves();
  const dest = folder !== INBOX ? ` → ${folderName(folder)}` : '';
  const shortG = gloss ? ` (“${gloss.length > 42 ? gloss.slice(0, 41) + '…' : gloss}”)` : '';
  toast(
    ctx.sentence ? `Saved ${word}${shortG} with sentence${dest}` : `Saved ${word}${shortG}${dest}`,
    newId ? { label: 'Undo', run: () => deleteCardById(newId, word) } : undefined
  );
}

function deleteCardById(id, label = '') {
  if (!Store) return;
  const snapCard = Store.doc.cards.find(c => c.id === id && !c.deleted);
  const snapRev = Store.doc.reviews[id] ? { ...Store.doc.reviews[id] } : null;
  if (!snapCard) return;
  const copyCard = { ...snapCard };
  Store.mutate(d => {
    const now = Date.now();
    d.cards = d.cards.map(c => (c.id === id && !c.deleted
      ? { id: c.id, folder: c.folder, word: '', updatedAt: now, deleted: true }
      : c));
    delete d.reviews[id];
  });
  refreshKnown(); rerenderSaves();
  toast(`Removed ${label || copyCard.word} from vocabulary`, {
    label: 'Undo',
    run: () => {
      Store.mutate(d => {
        const now = Date.now();
        const restored = { ...copyCard, deleted: false, updatedAt: now };
        const i = d.cards.findIndex(c => c.id === id);
        if (i >= 0) d.cards[i] = restored; else d.cards.push(restored);
        if (snapRev) d.reviews[id] = { ...snapRev, updatedAt: now };
      });
      refreshKnown(); rerenderSaves();
    },
  });
}

function syncPrimarySaveBtn() {
  const target = primarySaveTarget();
  $$('[data-act="save-primary"]').forEach(b => {
    const on = target ? isSaved(target, cur?.ctx?.word || cur?.q || target.head) : false;
    b.classList.toggle('saved', on);
    const lbl = b.querySelector('.lbl');
    if (lbl) lbl.textContent = on ? 'Saved' : 'Save';
    if (target) {
      const g = plain(target.gloss || '').slice(0, 60);
      b.title = g ? `Save ${target.head} (“${g}”) (S)` : 'Save to vocabulary (S)';
    }
  });
}

function rerenderSaves() {
  syncPrimarySaveBtn();
  $$('[data-save]').forEach(b => {
    const a = saveables.get(b.dataset.save);
    if (!a) return;
    const on = isSaved(a, cur?.ctx?.word || cur?.q || a.head);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Saved. Click to remove' : 'Save this meaning';
  });
  $$('.passage .w').forEach(w => w.classList.toggle('known', isKnown(w.textContent)));
  $$('.pdf-overlay .pdf-word').forEach(w => w.classList.toggle('known', isKnown(w.title || '')));
  if (route().name === 'vocab') renderVocab();
  if (route().name === 'desk') renderDesk();
}

function preview(c, g) {
  const x = { ...c };
  schedule(x, g, true);
  return formatInterval(x.ivl, g === 1);
}
function schedule(c, g, dry = false) {
  const res = scheduleReview(c, g, { ...getSrsPrefs(), dry });
  Object.assign(c, res, { ivl: res.interval });
  return res;
}

// ---------- Inspector ----------
function saveBtn(a) {
  if (saveables.size > 4000) saveables.clear();
  const k = 's' + (saveSeq++);
  saveables.set(k, a);
  const on = isSaved(a, cur?.ctx?.word || cur?.q || a.head);
  return `<button type="button" class="icon-btn sm save-mini${on ? ' on' : ''}" data-save="${k}" title="${on ? 'Saved. Click to remove' : 'Save this meaning'}" aria-pressed="${on}" aria-label="Save ${esc(a.head)}">${ICON.save}</button>`;
}

function renderInspector() {
  if (!cur) {
    insp.innerHTML = `<div class="insp-empty">
      <p class="insp-empty-lead">Click a word to look it up.</p>
      <dl class="keys">
        <div><dt><kbd>←</kbd><kbd>→</kbd></dt><dd>Next and previous word</dd></div>
        <div><dt><kbd>S</kbd></dt><dd>Save with its sentence</dd></div>
        <div><dt><kbd>↵</kbd></dt><dd>Open the full entry</dd></div>
        <div><dt><kbd>⌘K</kbd></dt><dd>Look up any word</dd></div>
      </dl>
    </div>`;
    return;
  }
  if (cur.loading) {
    insp.innerHTML = `<header class="hw-head"><h2 class="hw-word" lang="ar">${esc(cur.q)}</h2></header>
    <div class="state-loading" aria-busy="true" aria-label="${atLeast('morph') ? 'Looking up the word' : 'Loading dictionaries'}">
      <span class="skel skel-sm"></span><span class="skel skel-lg"></span><span class="skel skel-md"></span>
    </div>`;
    return;
  }
  insp.innerHTML = entryHtml(cur.model, { full: false });
  if (studyLayered() && /^Study mode on/.test($('#toast').textContent)) $('#toast').hidden = true; // the question says it better
  openDefaultSources(insp);
  renderGrammarTray();
}

let trayCollapsed = null; // null until you choose: open, except in a short window, where the page needs the room
const trayShut = () => trayCollapsed ?? (innerHeight < 800 || narrowInsp());
function analysisBadgeHtml(a) {
  if (!a || typeof a !== 'object') return '';
  const pct = typeof a.camelConfidence === 'number' ? ` (${Math.round(a.camelConfidence * 100)}%)` : '';
  if (a.sharedCacheHit) return `<span class="tag known" title="Loaded from the shared Qalam D1 cache ($0)">${ICON.check}<span>Shared cache</span></span>`;
  if (a.camelAgreement === 'agreed') return `<span class="tag" title="A second analyser, CAMeL, reads the word the same way${pct}">${ICON.check}<span>Two analysers agree</span></span>`;
  if (a.camelAgreement === 'check') return `<span class="tag due" title="The CAMeL morphology tagger reads this word differently">${ICON.warn}<span>Two readings differ</span></span>`;
  if (a.camelAgreement === 'split') return `<span class="tag due" title="The CAMeL morphology tagger is unsure${pct}">${ICON.warn}<span>Uncertain parse</span></span>`;
  if (a.presetLabel) return `<span class="tag" title="${esc(a.cachedPrompt ? 'Prompt cache hit' : 'Analyzed via Claude BYOK')}">${esc(a.presetLabel)}${a.wallSec ? ` · ${a.wallSec.toFixed(1)}s` : ''}</span>`;
  if (a.morphVerified) return `<span class="tag" title="Matches the morphology dictionary">${ICON.check}<span>Matches the dictionary</span></span>`;
  return '';
}

// The role in English first, with the Arabic term a student will meet in grammar books beside it.
const roleHtml = full => { const r = String(full).replace(/^فعل\s+(?:مضارع|ماض[يٍ]?|أمر)(?:\s+(?:مجزوم|مرفوع|منصوب|مبني))?[\s،,]+(?=\S)/, ''); const en = isAr(r) ? roleEnglish(r) : ''; return `<div class="gt-roles">${en ? `<p class="gt-role-en">${en}</p>` : ''}<p class="gt-role"${isAr(r) ? ' lang="ar"' : ''}>${esc(r)}</p></div>`; };
function renderGrammarTray() {
  if (!grammarTray) return;
  const shut = trayShut();
  const r = route();
  const inReader = r.name === 'text' || r.name === 'book' || (r.name === 'qalam' && !!r.arg);
  const ctx = cur?.ctx || {};
  if (!inReader || !ctx.sentence) {
    grammarTray.hidden = true;
    grammarTray.innerHTML = '';
    return;
  }
  const a = cur?.analysis;
  const done = a && typeof a === 'object' && !a.error && !a.partial;
  const busy = a === 'pending' || !!a?.partial;
  const word = (done && a.vocalized && a.vocalized !== '—' && a.vocalized) || ctx.word || cur?.q || '';
  grammarTray.hidden = false;
  grammarTray.classList.toggle('collapsed', shut);
  grammarTray.setAttribute('aria-busy', String(busy));

  const bar = ({ note = '', right = '', toggle = true } = {}) => `<header class="gt-bar">
    <h2 class="gt-title">Grammar</h2>
    <span class="gt-word" lang="ar">${esc(word)}</span>
    <span class="gt-note">${note}</span>
    ${right}
    ${toggle ? `<button type="button" class="icon-btn sm" data-act="toggle-tray" aria-expanded="${!shut}" aria-label="${shut ? 'Show' : 'Hide'} grammar" title="${shut ? 'Show' : 'Hide'} grammar">${shut ? ICON.chevUp : ICON.chevDown}</button>` : ''}
  </header>`;
  const show = (head, body = '') => {
    grammarTray.innerHTML = head + (shut || !body ? '' : `<div class="gt-body">${body}</div>`);
    fadeMore($('.gt-body', grammarTray));
    keepWordVisible();
  };

  const sec = (label, html, cls = '') => (html ? `<section class="gt-sec ${cls}"><h3>${label}</h3>${html}</section>` : '');
  // While you are still recalling or decoding the word, the tray must not give the answer away.
  if (cur?.scaffold?.gated || studyLayered()) { grammarTray.hidden = true; return; }
  clearTimeout(renderGrammarTray.slow);
  grammarTray.classList.toggle('settled', busy || done);

  if (a && a.error) {
    const off = /11434|ollama|econnrefused|could not connect|offline/i.test(a.error);
    return show(
      bar({ note: shut ? `<b class="off">${!off ? 'Grammar help couldn’t run' : /11434|ollama/i.test(a.error) ? 'Grammar help needs Ollama, and it isn’t running' : 'The grammar model isn’t answering'}</b>` : '', right: !shut ? '' : native() && /11434|ollama/i.test(a.error) ? '<button type="button" class="btn sm" data-act="open-ollama">Start Ollama</button>' : '<button type="button" class="btn sm" data-act="analyze">Try again</button>' }),
      `<div class="gt-error" role="alert"><p>${!off ? 'Grammar help couldn’t run this time.' : /11434|ollama/i.test(a.error) ? 'Grammar help needs Ollama, the app that runs the model on your Mac, and it isn’t running.' : 'Grammar help needs its model, and it isn’t answering. Wait a moment, then try again.'}</p><p>Dictionary lookups still work.</p><div class="toolbar">${native() && /11434|ollama/i.test(a.error) ? '<button type="button" class="btn sm" data-act="open-ollama">Start Ollama</button><button type="button" class="btn ghost sm" data-act="analyze">Try again</button>' : '<button type="button" class="btn sm" data-act="analyze">Try again</button>'}${native() ? '<button type="button" class="btn ghost sm" data-act="choose-engine">Choose another model</button>' : ''}</div><details><summary>${ICON.next}Details</summary><p class="muted small">${esc(a.error)}</p></details></div>`,
    );
  }

  if (a && typeof a === 'object') {
    // Every entry reads the same way: the word, what it is, what it does.
    const plainCase = t => String(t || '').replace(/(?<=\w )[A-Z](?=[a-z]+\b)/g, (c, at, s) => (/^(Form|God|Allah)\b/.test(s.slice(at)) ? c : c.toLowerCase()));
    // The model's textbook terms, said the way the rest of this panel says them.
    const terms = t => smart(t).replace(/\bapodosis\s*\/\s*protasis\b/gi, 'answer to the condition').replace(/\bapodosis\b/gi, 'answer to the condition').replace(/\bprotasis\b/gi, 'condition')
      .replace(/\b([123])(?:st|nd|rd) ?(m|f|c)?\.? ?(sg|pl|du)\.?(?=\s|$)/gi, (m, p, g, n) => ['', 'first', 'second', 'third'][p] + ' person ' + ({ m: 'masculine ', f: 'feminine ' }[(g || '').toLowerCase()] || '') + { sg: 'singular', pl: 'plural', du: 'dual' }[n.toLowerCase()]);
    // One pattern for a term: the English, then the Arabic beside it, quieter.
    const term = t => { const m = String(t).match(/^([^\u0600-\u06FF(]+)\s*\(([\u0600-\u06FF\s]+)\)$/); return m ? `<span class="gt-term">${esc(m[1].trim())} <span class="ar" lang="ar">${esc(m[2].trim())}</span></span>` : mixAr(t); };
    const rel = (ar, role, more) => { const what = plainCase(role); return `<li>${ar ? `<span class="ar" lang="ar">${esc(ar)}</span>` : ''}<span>${term(terms(what || more))}${what && more ? `<small class="muted">${mixAr(cap(terms(more)))}</small>` : ''}</span></li>`; };
    // Show the fully vocalized clause whenever source text differs from vocalizedClause and isn't already heavily vocalized (<75% harakat ratio).
    const baseLetters = (String(ctx.sentence || '').match(/[\u0621-\u064A\u0671]/g) || []).length;
    const harakatCount = (String(ctx.sentence || '').match(/[\u064B-\u065F\u0670]/g) || []).length;
    const quote = a.diacritizedLine && a.diacritizedLine.trim() !== String(ctx.sentence || '').trim() && (route().name === 'book' || (baseLetters ? (harakatCount / baseLetters) < 0.75 : true));
    const acting = (a.actingOnIt || []).map(g => rel(g.particle, g.role, g.effect)).join('');
    const args = (a.arguments || []).map(g => rel(g.arabic, g.relation, g.note)).join('');
    const wait = '<span class="skel skel-lg"></span><span class="skel skel-sm"></span>';
    const kind = String(a.partOfSpeech || '').split(/\s*·\s*/).filter(Boolean).map((x, n) => (n ? x.replace(/\b(?!Form\b|[IVX]+\b)[A-Z](?=[a-z])/g, c => c.toLowerCase()) : x)).join(', ')
      .replace(/\bactive\b/i, '').replace(/\b(?=(?:jussive|subjunctive|indicative)\b)/i, /مضارع/.test(a.arabicTag || '') && !/\b(?:present|imperfect)\b/i.test(a.partOfSpeech || '') ? 'present ' : '').replace(/\s+(?=,|$)/g, '').replace(/,\s*$/, '');
    const note = a.partial ? 'Working out the iʿrāb' : shut && a.syntaxRole ? `<b>${esc(plain(roleHtml(a.syntaxRole)).match(/^[^\u0600-\u06FF(]+/)?.[0].trim() || kind)}</b>${((plain(roleHtml(a.syntaxRole)).match(/[\u0600-\u06FF][\u0600-\u06FF\s]*/) || [''])[0].trim().replace(/^.{32,}$/, '')).replace(/^.+$/, m => `<span class="ar" lang="ar">${esc(m)}</span>`)}` : [kind && `<span>${esc(kind)}</span>`, a.arabicTag && `<span class="ar" lang="ar">${esc(a.arabicTag)}</span>`].filter(Boolean).join('');
    const cloudBtns = !native()
      ? `${!/sonnet/i.test(a.modelId || '') ? `<button type="button" class="btn sm ghost" data-act="analyze-sonnet" title="Re-analyze this word with Claude Sonnet">Deep</button>` : ''}<button type="button" class="btn sm ghost gt-flag-btn" data-act="flag-analysis" title="Report an inaccurate parse or meaning">Flag</button>`
      : '';
    return show(
      bar({ note, right: done ? `${analysisBadgeHtml(a)}${cloudBtns}<button type="button" class="icon-btn sm" data-act="analyze" title="Explain again" aria-label="Explain again">${ICON.refresh}</button>` : '' }),
      `${quote || a.clauseTranslation ? `<div class="gt-clause">
        ${a.clauseTranslation ? `<p>${mixAr(terms(a.clauseTranslation))}</p>` : ''}
        ${quote ? `<p class="gt-diac" lang="ar">${markWord(a.diacritizedLine, word)}</p>` : ''}
      </div>` : ''}
      <div class="gt-grid">
        ${sec('Role in the sentence', a.syntaxRole ? roleHtml(a.syntaxRole) : a.partial ? wait : '')}
        ${sec('Why this meaning', a.contextNote ? `<p>${mixAr(knownVowels(terms(a.contextNote)))}</p>` : '')}
        ${sec('Acting on it', acting && `<ul class="gt-rels">${acting}</ul>`)}
        ${sec('Goes with', args && `<ul class="gt-rels">${args}</ul>`)}
      </div>
      ${a.camelAlternative ? `<p class="gt-warn">${ICON.warn}<span>${mixAr(terms(a.camelAlternative))}</span></p>` : ''}
      ${a.ambiguityNote ? `<p class="muted small">${mixAr(terms(a.ambiguityNote))}</p>` : ''}`,
    );
  }

  if (a === 'pending') {
    renderGrammarTray.slow = setTimeout(() => { const n = $('.gt-note', grammarTray); if (n && cur?.analysis === 'pending') n.textContent = 'Still working. The dictionary meanings are ready beside the text'; }, 6000);
    const sk = (...w) => w.map(x => `<span class="skel skel-${x}"></span>`).join('');
    return show(bar({ note: '<span class="working">Reading the sentence…</span>' }), `<div class="gt-clause" aria-hidden="true"><p>${sk('lg')}</p></div><div class="gt-grid" aria-label="Working out the grammar">${sec('Role in the sentence', sk('lg', 'sm'))}${sec('Why this meaning', sk('lg', 'md'))}${sec('Acting on it', sk('sm', 'md'))}${sec('Goes with', sk('sm', 'md'))}</div>`);
  }
  if (native()) {
    show(bar({ toggle: false, note: '', right: '<button type="button" class="btn sm" data-act="analyze">Explain this word</button>' }));
  } else {
    show(bar({
      toggle: false,
      note: hasApiKey() ? '' : 'Paste your Claude API key for grammar & iʿrāb',
      right: hasApiKey()
        ? '<button type="button" class="btn sm" data-act="analyze">Explain this word</button>'
        : '<button type="button" class="btn primary sm" data-act="open-ai-settings">Set API Key</button>',
    }));
  }
}

// The tray takes space from the passage, so the word you clicked may end up under it. Bring it back.
function keepWordVisible() {
  const el = tokens[selIndex]?.el;
  if (!el?.isConnected || grammarTray.hidden) return;
  const tray = grammarTray.getBoundingClientRect(), box = el.getBoundingClientRect();
  if (box.bottom > tray.top - 12 || box.top < 60) el.scrollIntoView({ block: 'center', behavior: 'auto' });
}

// Hans Wehr runs its senses together with semicolons. One sense per line is far easier to scan.
function sensesHtml(html, { tr = '', head = '', full = false } = {}) {
  if (/<(?:ol|ul|li|table|p|div)\b/i.test(html)) return html;
  const parts = [];
  let depth = 0, tag = false, start = 0;
  for (let i = 0; i < html.length; i++) {
    const c = html[i];
    if (c === '<') tag = true;
    else if (c === '>') tag = false;
    else if (tag) continue;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === ';' && !depth && !/&[#\w]{1,8}$/.test(html.slice(Math.max(0, i - 9), i))) { parts.push(html.slice(start, i)); start = i + 1; }
    // Hans Wehr opens its idioms with a bar; each one reads as its own line.
    else if ((c === '│' || c === '|') && !depth) { parts.push(html.slice(start, i)); start = i + 1; }
  }
  parts.push(html.slice(start));
  const count = (t, re) => (t.match(re) || []).length;
  const out = [];
  for (const p of parts) {
    const last = out.at(-1);
    // A sense that leaves a tag open belongs with the next piece.
    if (last != null && count(last, /<[a-z][^>]*>/gi) - count(last, /<br\s*\/?>/gi) !== count(last, /<\//g)) out[out.length - 1] = `${last};${p}`;
    else out.push(p);
  }
  // ○ in print marks a technical term; the scan left a bare capital O.
  const senses = out.map(x => x.trim().replace(/^O\s+(?=<|[a-z(])/, '').trim().replace(/^passive <span class="tr">([^<]+)<\/span>/, (m, t) => { const v = vowelWord(head, t); return `<span class="obj">Passive ${v ? `<span class="ar" lang="ar">${v}</span> ` : ''}${t}:</span>`; })).filter(x => x && x !== 'O');
  senses.forEach((x, n) => { senses[n] = x.replace(/^\(([^()<>\u0600-\u06FF]{1,40})\)\s+(?=\S)/, (m, t) => `<span class="obj">(${t.replace(/\bm\. (and|or) f\./, 'masculine $1 feminine').replace(/^m\.$/, 'masculine').replace(/^f\.$/, 'feminine')})</span> `); }); // "(m. and f.) gold"
  if (senses.length < 2) return senses[0] || html;
  // Meanings of the word first, then the set phrases it appears in. "الكتاب the Koran; the Bible" stays one phrase.
  const plainOnes = [], phrases = [];
  const isPhrase = x => /^[\s\u0600-\u06FF]{2}/.test(plain(x).trim());
  for (const x of senses) {
    if (isPhrase(x)) phrases.push(phraseHtml(x, tr, head));
    else if (phrases.length && !/^to\s/.test(plain(x).trim())) phrases[phrases.length - 1][1] += `; ${x}`;
    else plainOnes.push(x);
  }
  phrases.forEach((p, n) => { phrases[n] = p[0] ? `<span class="ph-ar">${p[0]}</span> <span class="ph-en">${p[1]}</span>` : p[1]; });
  const ul = list => `<ul class="senses">${list.map(x => `<li>${x}</li>`).join('')}</ul>`;
  if (!plainOnes.length || phrases.length < 2) return ul([...plainOnes, ...phrases]);
  const top = full && phrases.length > 6 ? 4 : phrases.length;
  return `${ul(plainOnes)}<div class="phrases${phrases.some(p => plain(p.split('class="ph-en"')[0]).length > 34) ? ' stacked' : ''}"><h4>Phrases</h4>${ul(phrases.slice(0, top))}${top < phrases.length ? `<details><summary class="link">Show ${phrases.length - top} more ${ICON.chevDown}</summary>${ul(phrases.slice(top))}</details>` : ''}</div>`;
}
// "اهل الكتب ahl al-k. the people of the Book" → the Arabic with its vowels, the pronunciation spelled out, the meaning.
function phraseHtml(x, tr, head) {
  const cut = x.match(/^((?:<[^>]*>)*[\u0600-\u06FF][\u0600-\u06FF\s]*(?:<[^>]*>)*)\s*([\s\S]*)$/);
  if (!cut) return ['', x];
  let [, ar, rest] = cut;
  const words = rest.split(' ');
  let n = 0;
  // Marked letters, "al-…" and "k." can only be transliteration; a plain word counts only just before one of those.
  const marked = w => /[ʿ‘’\u0100-\u017F\u1E00-\u1EFF]|(^|-)a[^aiu\s]-/.test(w.replace(/’s\b.*/, '')) && !/[<(]/.test(w) || /^[a-zʿ‘\u0100-\u1EFF]\.$/.test(w);
  const inParens = rest.match(/^\(([^()<>,;]{3,48})\)\s*/), said = inParens?.[1].split(' ');
  if (said?.length > 1 && said.every(w => marked(w) || /^(fī|min|bi|li|wa|‘an|ma‘a)$/.test(w))) { n = said.length; words.splice(0, n, ...said); }
  else if (/^\([a-zʿ‘’\-\u0100-\u1EFF]*[ʿ‘’\u0100-\u1EFF][a-zʿ‘’\-\u0100-\u1EFF]*\)$/.test(words[0])) { n = 1; words[0] = words[0].slice(1, -1); }
  else for (let i = 0; i < Math.min(words.length, 7); i++) if (marked(words[i])) n = i + 1; else if (i > n) break;
  const bareHead = norm(head || ''), first = plain(ar).trim().split(/\s+/);
  const asHead = tr && bareHead && vowelWord(head, tr);
  if (!n) {
    // No reading printed. The entry's own word is still known, alone or behind the article.
    if (!asHead || /</.test(tr)) { const seen = vowelSmall(first), by = first.length > 1 ? sayPhrase(seen) : ''; return [first.length > 1 ? `<span class="ar" lang="ar">${seen.join(' ')}</span>${by ? ` <span class="tr">${by}</span>` : ''}` : ar.trim(), rest]; }
    if (first.length === 1 && first[0] === `ال${head}`) { const sun = /^[tṯdḏrzsšṣḍṭẓnl]/.test(tr), t = `a${sun ? tr[0] : 'l'}-${tr}`; return [`<span class="ar" lang="ar">${vowelPhrase(first, [t])}</span> <span class="tr">${t}</span>`, rest]; }
    if (first[0] === head) first[0] = asHead;
    const said = vowelSmall(first), tr2 = sayPhrase(said);
    return [`<span class="ar" lang="ar">${said.join(' ')}</span>${tr2 ? ` <span class="tr">${tr2}</span>` : ''}`, rest];
  }
  let own = false;
  const say = words.slice(0, n).map(w => { if (!tr || w.replace(/^al-/, '') !== `${tr[0]}.`) return w; own = true; return w.replace(/\S\.$/, tr); });
  {
    const list = plain(ar).trim().split(/\s+/);
    // The abbreviation stands for the headword, so a scan slip in it (الكتب for الكتاب) can be put right.
    if (own && head) say.forEach((w, i) => { if (w.replace(/^al-/, '') === tr && list.length === say.length) list[i] = (/^ال/.test(list[i]) ? 'ال' : '') + head; });
    // The dictionary often prints the reading of the last words only, leaving out the headword you already have.
    if (say.length === list.length - 1 && list[0] === head && asHead) say.unshift(tr);
    const tail = say.length < list.length ? vowelPhrase(list.slice(-say.length), say) : '';
    if (tail && list[0] === head && asHead) list[0] = asHead;
    ar = `<span class="ar" lang="ar">${vowelPhrase(list, say) || (tail ? [...vowelSmall(list.slice(0, -say.length)), tail].join(' ') : vowelSmall(list).join(' '))}</span>`;
    // A reading of the last words alone would be matched to the wrong ones; their vowels are on the Arabic now.
    if (say.length < list.length) return [ar, words.slice(n).join(' ')];
  }
  return [`${ar} <span class="tr">${say.join(' ')}</span>`, words.slice(n).join(' ')];
}
const SENSES_SHOWN = 4;
// Plurals and verbal nouns go on a quiet line of their own, so the first thing read is a meaning.
function splitAnswer(a) {
  const html = tidy(a.html);
  if (a.source !== 'hw' && a.source !== 'form') return ['', html];
  const text = plain(html);
  const [head] = splitHead(text, a.tr);
  if (!head) return ['', html];
  // Walk the markup to the same character.
  let n = text.indexOf(head) + head.length, i = 0;
  while (i < html.length && n > 0) {
    if (html[i] === '<') { i = html.indexOf('>', i) + 1; continue; }
    const ent = html.slice(i).match(/^&[#\w]+;/);
    i += ent ? ent[0].length : 1; n--;
  }
  while (html.startsWith('</', i)) i = html.indexOf('>', i) + 1;
  let h = html.slice(0, i).trim();
  if ((h.match(/<\w/g) || []).length !== (h.match(/<\//g) || []).length) return ['', html];
  if (a.tr && h.startsWith(a.tr)) h = h.slice(a.tr.length).trim();
  // "u (katb, kitba)" is the present-tense vowel, then the verbal nouns.
  const root = (a.root || '').replace(/\s/g, '');
  h = h.replace(/^([aiu])((?:\s*,\s*[aiu])*)(?:\s*\(([\s\S]*)\))?/, (_, v, more, nouns) => {
    const now = [v, ...more.match(/[aiu]/g) || []].map(x => presentI(root, a.tr, x)), n = nouns ? `<span class="af"><i>Verbal noun${/,/.test(nouns) ? 's' : ''}</i> ${nouns}</span>` : '';
    return (now.every(Boolean) ? `<span class="af"><i>Present</i> ${now.map(([w, t]) => `<span class="ar" lang="ar">${w}</span> ${t}`).join(' or ')}</span>` : `<span class="af">Present vowel ${v}${more}</span>`) + n;
  }).replace(/^pl\. ([\s\S]*)$/, '<span class="af"><i>Plural</i> $1</span>');
  // Every form as a pair: Arabic with its vowels, then the transliteration. A bare "katb" gets its Arabic from the root.
  h = h.replace(/(Verbal nouns?<\/i> |, )([a-zʿ‘’\u0100-\u017F\u1E00-\u1EFF]{3,})(?=,|<|$)/g, (m, pre, t) => { const v = vowelWord(root, t); return v ? `${pre}<span class="ar" lang="ar">${v}</span> ${t}` : m; })
    .replace(/([\u0600-\u06FF]+)((?:<[^>]*>)*\s+(?:<[^>]*>)*)([a-zʿ‘’\u0100-\u017F\u1E00-\u1EFF]+)(2?)/g, (m, w, gap, t) => `${withVowels(w, t)}${gap}${t}`)
    .replace(/([a-z\u0100-\u017F\u1E00-\u1EFF’])2(?=[\s,;)<]|$)/g, '$1')
    .replace(/,\s+(?=(?:<[^>]*>)*[\u0600-\u06FF])/g, ' ') // the gap between pairs separates them
    .replace(/(<(span|bdi) class="ar[^>]*>[^<]*<\/\2>) ([a-zʿ‘’\u0100-\u017F\u1E00-\u1EFF]+)/g, '<span class="pr">$1 $3</span>');
  return [h, html.slice(i).replace(/^[\s,;]+/, '')];
}
function answerHtml(a, { lead, full, sameHead, hasSave }) {
  const [forms, html] = splitAnswer(a);
  // "using عن" stays on one line: a preposition left alone at the end of a line says nothing.
  const body = sensesHtml(spellOut(html).replace(/\b(using|without) (?=(?:<[^>]*>)*[\u0600-\u06FF])/g, '$1\u00A0'), { tr: a.tr, head: a.head, full }).replace(/\bKoran(ic)?\b/g, 'Qur’an$1'); // one spelling throughout
  const n = (body.match(/<li>/g) || []).length;
  const tr = a.tr || (a.source === 'form' ? translit(a.head) : '');
  const long = !full && (n > SENSES_SHOWN || (!n && plain(a.html).length > 320));
  return `<article class="answer${lead ? ' lead' : ''}${full ? '' : ' clamp'}">
    ${lead && sameHead && (full || !a.label) ? '' : `<header class="answer-head">${lead && sameHead ? '' : `<span class="ar" lang="ar">${esc(withVowels(a.head, a.tr))}</span>${tr ? `<span class="tr">${esc(tr)}</span>` : ''}`}<span class="answer-src"${a.label ? ` title="${esc(a.label)}"` : ''}>${esc(wordKind(a) || a.label || '')}</span>${hasSave ? '' : saveBtn(a)}</header>`}
    ${forms ? `<p class="def answer-forms">${forms}</p>` : ''}
    <div class="def">${body}</div>
    ${long ? `<button type="button" class="link more-senses" data-act="more-senses">${n > SENSES_SHOWN ? `Show all ${n} senses` : 'Show all'} ${ICON.chevDown}</button>` : ''}
  </article>`;
}

function entryHtml(m, { full, highlightForm = '' }) {
  const ctx = cur?.q === m.query || cur?.model === m ? (cur.ctx || {}) : {};
  const back = !full && inspStack.length
    ? `<button type="button" class="btn ghost sm insp-back" data-act="insp-back">${ICON.back}<span class="ar" lang="ar">${esc(inspStack[inspStack.length - 1].q)}</span></button>` : '';
  const closeBtn = !full ? `<button type="button" class="icon-btn insp-close" data-act="close-inspector" title="Close (esc)" aria-label="Close">${ICON.close}</button>` : '';
  const plainHead = `${back}<header class="hw-head"><h2 class="hw-word"${isAr(m.query) ? ' lang="ar"' : ''}>${esc(m.query)}</h2><div class="hw-actions">${closeBtn}</div></header>`;

  if (m.kind === 'english') { if (full) desk.classList.add('no-study'); return back + englishHtml(m); }
  if (m.kind === 'fallback') {
    return `${plainHead}<div class="hw-none"><p>No dictionary has this spelling.</p>${m.near.length ? `<h3 class="sec-title">Closest words</h3><div class="words">${m.near.map(r => `<button type="button" class="word-btn" data-q="${esc(r[1])}" lang="ar">${esc(r[1])}</button>`).join('')}</div>` : '<p class="muted">Nothing close was found either. Check for a typo, or try the root letters.</p>'}</div>`;
  }
  if (m.kind === 'passage') {
    return `${back}<div class="hw-none"><p>That’s a passage. Open it as a text to read it word by word.</p>
      <p class="context-quote" lang="ar">${esc(m.query)}</p>
      <button type="button" class="btn primary" data-act="passage-to-text">Open as a text</button></div>`;
  }

  const primaryTarget = primarySaveTarget() || m.answers[0];
  const primarySaved = primaryTarget ? isSaved(primaryTarget, cur?.ctx?.word || cur?.q || primaryTarget.head) : false;
  const primaryTip = primaryTarget?.gloss ? `Save ${primaryTarget.head} (“${plain(primaryTarget.gloss).slice(0, 60)}”) (S)` : 'Save to vocabulary (S)';
  // The word is in your vocabulary already, but from another sentence or with another meaning.
  const elsewhere = !full && !primarySaved && !!ctx.word && isKnown(ctx.word);
  const asWritten = ctx.word && norm(ctx.word) !== norm(m.word) ? ctx.word : '';
  const parts = [], facts = [];
  const prof = cur?.model === m ? cur?.profile : null;
  const rf = cur?.model === m ? cur?.rootFamily : null;
  const scaf = !full && cur?.model === m ? cur?.scaffold : null;
  const isGated = !!scaf?.gated;
  // Study mode: root first, then the form, then the meaning. How far you open it says what tripped you.
  const studyStep = !full && !isGated && cur?.model === m ? (cur?.studyStep || 0) : 0;
  const layered = studyStep > 0 && studyStep < 3;
  const open = !isGated && !layered;

  // Looking up the root itself: the spaced letters are the headword, not a link back to this page.
  const isRoot = full && m.roots[0] && m.query.trim() === m.roots[0].letters;
  if (!layered) {
    const rank = isRoot && prof && { Core: 'Core root', Uncommon: 'Uncommon root' }[prof.badge];
    if (isRoot) facts.push(`<span${rank ? ` title="${esc(prof.guidance || '')}"` : ''}>${rank || 'Root'}</span>`);
    if (m.tr && !isRoot) facts.push(`<span class="hw-tr">${esc(m.tr)}</span>`);
    const lead0 = m.answers[0], leadKind = full && !isRoot && lead0?.head === m.word ? wordKind(lead0) || lead0.label : '';
    if (leadKind) facts.push(`<span${lead0.label ? ` title="${esc(lead0.label)}"` : ''}>${esc(leadKind)}</span>`);
    if (!isRoot) for (const r of m.roots) facts.push(`<button type="button" class="fact-root" data-q="${esc(r.letters)}" title="Open the root">Root <span class="ar" lang="ar">${esc(r.letters)}</span>${full ? ICON.next : ''}${r.quran ? `<span class="fact-n" title="Every word from this root, counted together">(${r.quran}× in the Qur’an)</span>` : ''}</button>`);
    // The first answer below already says "Verb, Form IV"; saying it twice costs the header a line.
    const formSaid = !full && rf?.formInfo && m.answers[0] && wordKind(m.answers[0]) === `Verb, Form ${rf.formInfo.roman}`;
    if (rf?.formInfo && !isGated && !formSaid) facts.push(`<span title="${esc(rf.formInfo.sense || '')}">Form ${esc(rf.formInfo.roman)} <span class="ar" lang="ar">${esc(rf.formInfo.wazn)}</span></span>`);
    if (isRoot && m.roots[0].quran) facts.push(`<span>${m.roots[0].quran}× in the Qur’an</span>`);
    if (m.sources.particles?.[0]) facts.push(`<span class="ar" lang="ar">${esc(m.sources.particles[0].arCat)}</span>`);
    if (prof?.badge && !rank && (full || !m.roots[0]?.quran) && prof.tone !== 'muted' && !/qur/i.test(prof.badge)) facts.push(`<span title="${esc(prof.guidance || '')}">${esc({ Core: `Core ${isRoot ? 'root' : 'word'}`, 'Multi-sense': 'Many senses', Uncommon: `Uncommon ${isRoot ? 'root' : 'word'}` }[prof.badge] || prof.badge)}</span>`);
    if (m.exactHarakat) facts.push('<span>Vowels match</span>');
    if (elsewhere) facts.push(`<span class="fact-saved" title="You have this word from another sentence">${ICON.saved}Saved before</span>`);
    else if (prof?.isSticky) facts.push(`<span title="You keep coming back to this word">Looked up ${prof.lookups}×</span>`);
  }

  parts.push(`${back}<header class="hw-head">
    <h2 class="hw-word" lang="ar">${esc(isRoot ? m.roots[0].letters : layered && ctx.word ? ctx.word : hasTashkeel(m.word) ? m.word : withVowels(m.word, m.tr))}</h2>
    <div class="hw-actions">
      ${layered ? closeBtn : `${primaryTarget ? `<button type="button" class="btn${primarySaved ? ' saved' : ''}" data-act="save-primary" title="${esc(elsewhere ? 'You have this word from another sentence. This adds the one you are reading (S)' : primaryTip)}">${ICON.save}<span class="lbl">${primarySaved ? 'Saved' : elsewhere ? 'Save here' : 'Save'}${isRoot ? ` <span class="ar" lang="ar">${esc(withVowels(primaryTarget.head, primaryTarget.tr))}</span>` : ''}</span></button>` : ''}
      ${full ? `<button type="button" class="icon-btn" data-copy="${esc(m.word)}" title="Copy the word" aria-label="Copy the word">${ICON.copy}</button>`
    : `<button type="button" class="icon-btn" data-act="open-entry" title="Full entry (↵)" aria-label="Open the full entry">${ICON.link}</button>${closeBtn}`}`}
    </div>
  </header>
  ${facts.length ? `<p class="hw-facts">${facts.join('')}</p>` : ''}
  ${asWritten && !layered ? `<p class="hw-note">Written here as <span class="ar" lang="ar">${esc(asWritten)}</span></p>` : ''}
  ${m.retry ? `<p class="hw-note">Nothing matches <span class="ar" lang="ar">${esc(m.retry.from)}</span> exactly. This is <span class="ar" lang="ar">${esc(m.retry.word)}</span>, ${m.retry.why === 'al' ? 'without the article' : 'without the emphatic ending'}.</p>` : ''}`);

  if (layered) parts.push(studyStepHtml(m, studyStep, rf));
  if (!full && studyStep >= 3 && cur?.studyChallenge?.active && !isGated) parts.push(studyBridgeBannerHtml(cur.studyChallenge, cur.studyState));
  if (isGated) parts.push(recallGateHtml(scaf));

  const a = cur?.model === m && cur?.analysis && typeof cur.analysis === 'object' && !cur.analysis.error ? cur.analysis : null;
  if (open && !full && cur?.model === m && ctx.sentence) {
    const raw = cur.analysis, waiting = raw === 'pending' || (raw?.partial && !raw.meaningHere);
    if (a?.meaningHere) {
      const cloudActs = !native()
        ? `<div class="hw-here-actions">${!/sonnet/i.test(a.modelId || '') ? '<button type="button" class="btn sm" data-act="analyze-sonnet">Deep (Sonnet)</button>' : ''}<button type="button" class="btn ghost sm" data-act="analyze">Re-run</button><button type="button" class="btn ghost sm gt-flag-btn" data-act="flag-analysis">Flag</button></div>`
        : '';
      parts.push(`<section class="hw-here"><h3>In this sentence</h3><p>${mixAr(smart(a.meaningHere))}</p>${a.syntaxRole && !native() ? `<p class="muted small" style="margin-top:4px">${esc(a.syntaxRole)}</p>` : ''}${cloudActs}</section>`);
    } else if (waiting) parts.push('<section class="hw-here wait" aria-busy="true"><h3>In this sentence</h3><p><span class="skel skel-md"></span></p></section>');
    else if (raw?.error) parts.push(`<section class="hw-here off"><h3>In this sentence</h3><p>${/11434|ollama/i.test(raw.error) ? 'Not available while Ollama is off' : esc(raw.error)}</p>${!native() ? '<div class="hw-here-actions"><button type="button" class="btn sm" data-act="analyze">Retry</button></div>' : ''}</section>`);
    else if (!native()) {
      parts.push(`<section class="hw-here"><h3>In this sentence</h3><div class="hw-here-actions" style="display:flex;margin-top:4px">${hasApiKey() ? '<button type="button" class="btn sm primary" data-act="analyze">Explain with Claude</button>' : '<button type="button" class="btn sm primary" data-act="open-ai-settings">Set API Key</button>'}</div></section>`);
    }
  }

  let built = '', builtShown = false;
  if (m.parses.length && (!isGated || scaf.hintLevel >= 1) && (!layered || studyStep >= 2)) {
    // The word is printed with its vowels, so they decide: each piece wears them, and readings they rule out are left off.
    const written = readMarks([ctx.word, m.word].find(w => w && hasTashkeel(w)) || ''), fits = m.parses.filter(p => !clashes(p, written));
    const [p0, ...rest] = (fits.length ? fits : m.parses).map(p => dress(p, written));
    const strip = p => p.segments.map(x => `<span class="mseg${x.role === 'stem' ? ' stem' : ''}"><span class="ar" lang="ar">${esc(x.ar)}</span><span class="gl" dir="ltr">${esc(open ? x.gloss : x.role)}</span></span>`).join('');
    if (p0.segments.length > 1 || rest.length) built = (`<section class="block"><h3 class="block-title">How it’s built</h3>
      <div class="parse" dir="rtl">${strip(p0)}</div>
      ${open && rest.length ? `<h4 class="parse-alt-h">Other readings of these letters</h4><ul class="parse-alt">${rest.map(p => `<li class="parse" dir="rtl">${strip(p)}</li>`).join('')}</ul>` : ''}
    </section>`);
  }

  if (m.answers.length && open) {
    parts.push(`<section class="hw-answers">${m.answers.map((x, i) => (i !== 1 ? '' : !full ? (builtShown = true, `${built}<h3 class="answers-more">Also from these letters</h3>`) : isRoot ? '' : '<h3 class="block-title answers-same">Same letters, another word</h3>') + answerHtml(x, { lead: i === 0, full, sameHead: !isRoot && x.head === m.word, hasSave: i === 0 && primaryTarget?.key === x.key })).join('')}</section>`);
  }
  if (open && prof?.saveNudge && !primarySaved) {
    parts.push(`<p class="hw-nudge"><span>${esc(prof.saveNudge)}</span><button type="button" class="btn sm" data-act="save-primary"><span class="lbl">Save</span></button></p>`);
  }

  if (built && !builtShown) parts.push(built);

  if (full && open) parts.push(entryFormsMapHtml(m, highlightForm));
  if (open && rf && rf.familyChips.length > 1) {
    const stat = [rf.knownCount ? `${rf.knownCount} saved` : '', plural(rf.totalDerivatives, 'derivative')].filter(Boolean).join(', ');
    parts.push(`<section class="block"><h3 class="block-title">Same root<span>${stat}</span></h3>
      <div class="words">${rf.familyChips.map(ch => `<button type="button" class="word-btn${ch.isKnown ? ' known' : ''}" data-q="${esc(ch.word)}"${ch.isCurrent ? ' aria-current="true"' : ''} title="${ch.isKnown ? 'In your vocabulary' : 'Look up'}" lang="ar">${esc(ch.word)}</button>`).join('')}</div>
    </section>`);
  }

  if (ctx.sentence) {
    let trip = '';
    if (open && cur?.model === m && cur?.encounterId) {
      const enc = getEncounter(cur.encounterId);
      const on = enc?.tripExplicit ? enc.trip : null;
      trip = `<div class="trip-row" role="group" aria-label="What was hard about it?"><span>What was hard?</span>${[['word', 'The word'], ['prefix', 'Prefix or suffix'], ['form', 'The form'], ['meaning', 'Its sense here']].map(([k, lbl]) => `<button type="button" class="chip${on === k ? ' on' : ''}" data-act="set-trip" data-trip="${k}" aria-pressed="${on === k}">${lbl}</button>`).join('')}</div>`;
    }
    // In the reader the sentence is already on screen, highlighted; only quote it elsewhere.
    const inReader = route().name === 'text' || route().name === 'book';
    if (!inReader || trip) parts.push(`<section class="block">${inReader ? '' : `<h3 class="block-title">Where you read it</h3><p class="context-quote" lang="ar">${markWord(ctx.sentence, ctx.word)}</p>`}${trip}</section>`);
  }

  if (open && (full || (route().name !== 'text' && route().name !== 'book'))) parts.push(aiBlock(ctx));
  if (open) parts.push(sourcesHtml(m, full));
  return parts.join('');
}

// A word as [letter, its marks] pairs.
const readMarks = w => [...String(w || '').normalize('NFC').matchAll(/([\u0621-\u063A\u0641-\u064A\u0671])([\u064B-\u0652\u0670]*)/g)].map(x => [x[1].replace(/[أإآٱ]/, 'ا'), x[2], x[1]]);
const sameLetters = (p, written) => { const own = readMarks(p.segments.map(x => x.ar).join('')); return own.length === written.length && own.every((x, i) => x[0] === written[i][0]) ? own : null; };
function clashes(p, written) {
  const own = sameLetters(p, written);
  const parts = m => [m.includes('\u0651'), m.replace(/[\u0651\u0670]/g, '')];
  return !!own && own.some(([, mine], i) => { const [s1, v1] = parts(mine), [s2, v2] = parts(written[i][1]); return v1 && v2 && i < own.length - 1 && (v1 !== v2 || s1 !== s2); });
}
function dress(p, written) {
  if (!sameLetters(p, written)) return p;
  let at = 0;
  return { ...p, segments: p.segments.map(x => { const own = readMarks(x.ar); return { ...x, ar: own.map(([, mine, letter]) => { const w = written[at++]; return w[1] ? w[2] + w[1] : letter + mine; }).join('') }; }) };
}

function recallGateHtml(scaf) {
  const clues = [];
  if (scaf.rootLetters) clues.push(['Root', `<span class="ar" lang="ar">${esc(scaf.rootLetters)}</span>`]);
  if (scaf.hintLevel >= 1) {
    if (scaf.formInfo) clues.push([`Form ${esc(scaf.formInfo.roman)}`, `<span class="ar" lang="ar">${esc(scaf.formInfo.wazn)}</span> ${esc(scaf.formInfo.sense)}`]);
    for (const x of (scaf.knownSibs || []).slice(0, 2)) clues.push(['You know', `<span class="ar" lang="ar">${esc(x.word)}</span>${x.gloss ? ` ${esc(x.gloss)}` : ''}`]);
  }
  return `<section class="gate">
    <h3>${esc(scaf.title)}</h3>
    <p class="muted">${esc(scaf.subtitle)}</p>
    ${clues.length ? `<dl class="pairs">${clues.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
    <div class="gate-actions">
      <button type="button" class="btn primary" data-act="knew-gate">I know it</button>
      <button type="button" class="btn" data-act="${scaf.kind === 'should_know' ? 'forgot-gate' : 'reveal-gate'}">Show me <kbd class="key-hint">Space</kbd></button>
      ${scaf.hintLevel < 1 ? `<button type="button" class="btn ghost" data-act="hint-gate">Hint</button>` : ''}
    </div>
    <button type="button" class="link" data-act="scaffold-off">Stop asking before showing meanings</button>
  </section>`;
}

// English search: lead with the sense that matched, not whatever the entry happens to open with.
function englishHtml(m) {
  const word = m.query.trim().toLowerCase();
  const re = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\w{0,3})\\b`, 'gi');
  const has = x => x.search(re) >= 0;
  const sense = e => {
    const body = splitHead(tidy(plain(stripHead(e))), e[6])[1];
    // One sense per semicolon, idiom bar or verb form: show the one that matched.
    const all = body.split(/;\s+|\s│\s|\s(?=(?:I{2,3}|IV|VI{0,3}|IX|X)\s+\()/).map(x => x.trim()).filter(Boolean);
    const hit = (all.find(has) || all[0] || '').replace(/^[-\s]*[\u0600-\u06FF]+ \S+ [aiu]\s*\(.*?\)(?:\s+and\s.*?\))?\s+(?=to\s)/, '').replace(new RegExp(`^([\\u0600-\\u06FF\\s]+)${(e[6] || ' ')[0]}\\. `), (x, ar) => `${ar}${e[6]} `).replace(/^(?:I{1,3}|IV|VI{0,3}|IX|X)\s*\([^)]*\)\s*/, '').replace(/^[^\s(]*\)\s*/, '').replace(/^[-\s]+|[\s,]+$/g, '');
    if (/^[\u0600-\u06FF]/.test(hit)) {
      const [ar, en] = phraseHtml(spellOut(hit), e[6], e[1]);
      if (ar) return `<span class="en-idiom">${ar}</span>${mixAr(en).replace(re, '<b>$1</b>')}`;
    }
    const at = hit.search(re);
    const cut = at > 90 ? '… ' + hit.slice(hit.lastIndexOf(',', at - 10) + 1).trim() : hit;
    return mixAr(spellOut(cut.length > 150 ? cut.slice(0, 147).replace(/[\s,]+\S*$/, '') + '…' : cut)).replace(re, '<b>$1</b>');
  };
  // A sense listed under "V (تَجَلَّدَ)" belongs to that verb. نَظَرَ is "to look"; only its Form X is "to have patience".
  const FORM_AT = /^(I{2,3}|IV|VI{0,3}|IX|X)\s*\(([\u0600-\u06FF]+)\)/;
  const formOf = e => {
    const all = splitHead(tidy(plain(stripHead(e))), e[6])[1].split(/;\s+|\s│\s|\s(?=(?:I{2,3}|IV|VI{0,3}|IX|X)\s+\()/).map(x => x.trim()).filter(Boolean);
    const at = all.findIndex(has), own = at < 0 ? null : all.slice(0, at + 1).map(x => x.match(FORM_AT)).filter(Boolean).pop();
    return own && !idiom(e) ? { roman: own[1], ar: own[2], tr: translit(own[2]) } : null;
  };
  // Every row says what it is; where the entry doesn't show it, the sense does: "to console oneself" is a verb.
  const kindOf = e => { const f = formOf(e); if (f) return `Verb, Form ${f.roman}`; const k = wordKind({ source: 'hw', head: e[1], tr: e[6], html: stripHead(e) }), verb = /^to\s/.test(plain(sense(e))); if (idiom(e)) return 'Phrase'; return /^[^aiuāīū]a[^aiuāīū]ā$/.test(e[6]) && verb ? 'Verb, Form I' : k === 'Noun' && verb || !k && verb ? 'Verb' : k || 'Noun'; };
  const idiom = e => /^[\u0600-\u06FF]/.test(plain(sense(e)));
  // The engine ranks by meaning. Among equals the plain three-letter word is the one you want, not اصطبار.
  // "patience" is only the third thing حلم means. Say what comes first too, so it isn't taken for صبر.
  const firstSense = e => {
    const all = splitHead(tidy(plain(stripHead(e))), e[6])[1].split(/;\s+|\s│\s|\s(?=(?:I{2,3}|IV|VI{0,3}|IX|X)\s+\()/).map(x => x.trim()).filter(Boolean);
    const at = all.findIndex(has);
    if (at < 1 || idiom(e) || all.slice(0, at + 1).some(x => /^(?:I{2,3}|IV|VI{0,3}|IX|X)\s*\(/.test(x))) return '';
    const first = all[0].replace(/^[-\s]+/, '').split(/,\s+/).slice(0, 3).join(', ');
    return /^[a-z][a-z ,'’-]{2,58}$/i.test(first) ? `<span class="en-main">; also ${esc(spellOut(first))}</span>` : '';
  };
  let list = m.english.map((e, i) => [i + 3 * Math.max(0, [...norm(e[1])].length - 4) + (idiom(e) ? 100 : 0), e]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  // The best answer's own family comes next: صَبْر, then صَبَرَ "to be patient".
  const kin = e => e !== list[0] && e[4] === list[0][4] && !idiom(e);
  list = [...list.slice(0, 1), ...list.filter(kin), ...list.slice(1).filter(e => !kin(e))];
  const rowOf = e => { const f = formOf(e); return { q: f ? f.ar : e[1], ar: f ? f.ar : withVowels(e[1], e[6]), tr: f ? f.tr : e[6] || '' }; };
  return `<header class="hw-head"><h2 class="hw-word">${esc(m.query)}</h2></header>
    <p class="hw-facts"><span>${m.total ? `${plural(m.total, 'match')} in Hans Wehr` : 'No matches in Hans Wehr'}</span></p>
    ${list.length ? `<div class="list">${list.map(e => [e, rowOf(e)]).map(([e, r]) => `<button type="button" class="row en-row" data-q="${esc(r.q)}"${idiom(e) ? ` title="A phrase in the entry for ${esc(withVowels(e[1], e[6]))}"` : ''}><span class="row-ar" lang="ar">${esc(r.ar)}</span><span class="tr">${esc(r.tr)}</span><span class="row-main"><span class="def">${sense(e)}${firstSense(e)}</span></span><span class="row-meta">${kindOf(e)}</span></button>`).join('')}</div>` : '<p class="muted">Try a simpler or broader word.</p>'}`;
}

function freshStudyState(ch) {
  return {
    rootInput: '',
    showChoices: ch?.adaptiveRootMode === 'choices',
    hintShown: false,
    rootOk: null,
    rootFeedback: '',
    misses: 0,
    formGuess: '',
    formOk: null,
    conjGuess: '',
    conjOk: null,
    logged: false,
    bypassed: false,
  };
}

function studyStep2Needed(ch) {
  return !!(ch && (ch.expectedForm || ch.expectedPatternId || ch.conjChallenge));
}

function studyStep2Done(ch, st) {
  if (!ch || !st) return true;
  const needForm = !!(ch.expectedForm || ch.expectedPatternId);
  const formDone = !needForm || st.formOk !== null;
  const conjDone = !ch.conjChallenge || st.conjOk !== null;
  return formDone && conjDone;
}

function finalizeStudyDecode(bypassed = false) {
  if (!cur?.studyChallenge?.active) return;
  const ch = cur.studyChallenge;
  const st = (cur.studyState ||= freshStudyState(ch));
  const enc = cur.encounterId ? getEncounter(cur.encounterId) : null;
  const matchedAns = (cur.model?.answers || []).find(a => a.root && checkRootGuess(ch.rootLetters, a.root)) || cur.model?.answers?.[0] || null;
  const rawHtmlGloss = matchedAns?.gloss ? String(matchedAns.gloss).replace(/<\/(?:li|p|div|dt)>/gi, '; ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
  const firstGloss = rawHtmlGloss ? shortGloss(rawHtmlGloss, 75) : (ch.rootCore || '');
  const contextualGloss = (cur.analysis && typeof cur.analysis === 'object' && cur.analysis.meaningHere) || firstGloss;

  if (!st.logged) {
    st.logged = true;
    st.bypassed = !!bypassed && !st.misses && st.rootOk === null && st.formOk === null && st.conjOk === null;
    recordDecodeAttempt({
      word: ch.word,
      headword: cur.model?.word || ch.word,
      rootLetters: ch.rootLetters,
      rootType: ch.rootType,
      rootOk: !!st.rootOk,
      form: st.formGuess || ch.expectedForm || ch.expectedPatternId || '',
      formExpected: ch.expectedForm || ch.expectedPatternId || '',
      formOk: st.formOk,
      conjOk: st.conjOk,
      bypassed: st.bypassed,
      sentence: cur.ctx?.sentence || '',
      gloss: contextualGloss,
    });
    if (enc) {
      let trip = 'word';
      if (st.rootOk && st.formOk === false) trip = 'form';
      else if (st.rootOk && st.conjOk === false) trip = 'prefix';
      setEncounterTrip(enc.id, trip, bypassed ? 'reveal' : 'decode');
    }
  }
  cur.studyStep = 3;
  renderInspector();
  renderGrammarTray();
  updateLearnBadge();
}

function submitStudyRoot(rawGuess) {
  const ch = cur?.studyChallenge;
  if (!ch?.active) return;
  const st = (cur.studyState ||= freshStudyState(ch));
  const guess = String(rawGuess || '').trim();
  st.rootInput = guess;
  const matchedValid = (ch.validRoots || [ch.root]).find(vr => checkRootGuess(guess, [...vr].join(' ')));
  if (matchedValid || checkRootGuess(guess, ch.rootLetters)) {
    const cleanGuess = String(guess || '').replace(/[\u064B-\u065F\u0670\u0640\s]+/g, '');
    const prefTarget = (matchedValid && matchedValid.length === 2 && cleanGuess.length === 3 && cleanGuess[1] === cleanGuess[2])
      ? cleanGuess
      : (matchedValid || '');
    if (prefTarget && prefTarget !== ch.root && cur?.model) {
      cur.studyChallenge = buildStudyChallenge({
        word: ch.word,
        model: cur.model,
        rootFamily: cur.rootFamily,
        encounter: cur.encounterId ? getEncounter(cur.encounterId) : null,
        analysis: cur.analysis,
        ctx: cur.ctx,
        cards: liveCards(),
        preferredRoot: [...prefTarget].join(' '),
      });
    }
    st.rootOk = true;
    st.rootFeedback = '';
    if (studyStep2Needed(cur.studyChallenge)) {
      cur.studyStep = 2;
      renderInspector();
    } else {
      finalizeStudyDecode(false);
    }
    return;
  }
  st.misses = (st.misses || 0) + 1;
  st.rootOk = false;
  st.rootFeedback = explainRootMiss(guess, ch.rootLetters, ch.word);
  if (st.misses >= 2) st.showChoices = true;
  renderInspector();
  if (!st.showChoices) setTimeout(() => $('#study-root-inp')?.focus(), 0);
}

function pickStudyForm(val) {
  const ch = cur?.studyChallenge;
  if (!ch?.active) return;
  const st = (cur.studyState ||= freshStudyState(ch));
  st.formGuess = val;
  if (ch.expectedForm) st.formOk = (val === ch.expectedForm);
  else if (ch.expectedPatternId) st.formOk = (val === ch.expectedPatternId);
  if (studyStep2Done(ch, st)) finalizeStudyDecode(false);
  else renderInspector();
}

function pickStudyConj(val) {
  const ch = cur?.studyChallenge;
  if (!ch?.active || !ch.conjChallenge) return;
  const st = (cur.studyState ||= freshStudyState(ch));
  st.conjGuess = val;
  st.conjOk = (val === ch.conjChallenge.correct);
  if (studyStep2Done(ch, st)) finalizeStudyDecode(false);
  else renderInspector();
}

function studyBridgeBannerHtml(ch, st) {
  if (!ch?.active) return '';
  const badges = [];
  if (st?.rootOk === true) badges.push(`<span class="tag known">${ICON.check}<span>Root</span></span>`);
  else if (st?.rootOk === false) badges.push('<span class="tag miss">Root missed</span>');
  if (ch.expectedForm && st?.formOk !== null) {
    badges.push(st.formOk
      ? `<span class="tag known">${ICON.check}<span>Form ${esc(ch.expectedForm)}</span></span>`
      : `<span class="tag miss">Form ${esc(ch.expectedForm)}${st.formGuess ? `, not ${esc(st.formGuess)}` : ''}</span>`);
  }
  if (ch.conjChallenge && st?.conjOk !== null) {
    badges.push(st.conjOk
      ? `<span class="tag known">${ICON.check}<span>Who it refers to</span></span>`
      : '<span class="tag miss">Who it refers to</span>');
  }
  const pattern = ch.formInfo ? `Form ${esc(ch.formInfo.roman)} <span class="ar" lang="ar">${esc(ch.formInfo.wazn)}</span>` : ch.expectedPat ? `<span class="ar" lang="ar">${esc(ch.expectedPat.wazn)}</span>` : '';
  return `<section class="bridge">
    <p class="bridge-eq"><span class="ar" lang="ar">${esc(ch.rootLetters)}</span>${pattern ? `<span class="muted">in</span><span>${pattern}</span>` : ''}</p>
    ${ch.bridgeSentence ? `<p>${esc(ch.bridgeSentence)}</p>` : ''}
    ${ch.trapNote ? `<p class="muted small">${esc(ch.trapNote)}</p>` : ''}
    ${badges.length ? `<p class="bridge-badges">${badges.join('')}</p>` : ''}
  </section>`;
}

// Active Decode Study card: Step 1 extracts the 3-letter root (adaptive choices vs typed input),
// Step 2 identifies verb form / pattern & catches attached-pronoun traps; Step 3 unlocks meaning + bridge.
function studyStepHtml(m, step, rf) {
  const ch = cur?.studyChallenge;
  const st = cur?.studyState || freshStudyState(ch);
  const key = i => `<kbd class="key-hint">${i + 1}</kbd>`;
  const choice = (act, attrs, html, i, cls = '') => `<button type="button" class="choice${cls}" data-act="${act}" ${attrs}>${key(i)}${html}</button>`;
  const head = (n, title) => `<header class="study-head"><h3>${title}</h3></header>`; const stepBar = n => `<ol class="steps" aria-label="Step ${n} of 3">${['Root', 'Form', 'Meaning'].map((l, i) => `<li${i === n - 1 ? ' aria-current="step"' : i < n - 1 ? ' class="past"' : ''}><i>${i < n - 1 ? ICON.check : ''}</i>${l}</li>`).join(ICON.next)}</ol>`;
  const actions = html => `<div class="gate-actions">${html}</div>`;
  const exits = html => `<div class="gate-actions exits">${html}</div>`;
  if (!ch?.active) {
    const r0 = m.roots?.[0];
    return `<section class="gate" data-step="${step}">${stepBar(3)}${head(1, r0 ? `It comes from <span class="ar" lang="ar">${esc(r0.letters)}</span>` : 'What does it mean?')}
      <p class="muted">Try to work out the meaning before you look.</p>
      ${actions('<button type="button" class="btn primary" data-act="study-meaning">Show the meaning <kbd class="key-hint">Space</kbd></button>')}</section>`;
  }

  if (step === 1) {
    return `<section class="gate" data-step="1">${stepBar(1)}${head(1, 'What is its root?')}
      ${st.showChoices
    ? `<div class="choices two" role="group" aria-label="Choose the root">${ch.rootChoices.map((c, i) => choice('study-root-pick', `data-root="${esc(c.key)}"`, `<span class="ar" lang="ar">${esc(c.label)}</span>`, i)).join('')}</div>`
    : `<form class="root-form" data-study-root><input id="study-root-inp" class="field root-inp" dir="rtl" lang="ar" type="text" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Root letters" value="${esc(st.rootInput || '')}" placeholder="مثل ك ت ب"><button type="button" class="btn primary" data-act="study-root-check" ${norm(st.rootInput || '').replace(/\s/g, '').length > 1 ? '' : 'disabled'}>Check</button></form>`}
      ${st.rootFeedback ? `<p class="fb miss" role="status">${esc(st.rootFeedback)}</p>` : ''}
      ${st.hintShown ? `<p class="fb"><span dir="auto">${esc(ch.peelHint)}</span>${ch.rtLabel ? ` <span class="muted">${esc(ch.rtLabel)}</span>` : ''}</p>` : ''}
      ${actions(`${st.hintShown ? '' : '<button type="button" class="btn sm help" data-act="study-peel">Hint</button>'}
        <button type="button" class="btn sm help" data-act="study-toggle-choices">${st.showChoices ? 'Type it instead' : 'Give me choices'}</button>`)}
      ${exits(`<button type="button" class="btn ghost sm" data-act="study-form">${st.misses >= 2 ? 'Show the root' : 'Skip to form'} <kbd class="key-hint">⇧↵</kbd></button>
        <button type="button" class="btn ghost sm" data-act="study-meaning">Show meaning <kbd class="key-hint">⌘↵</kbd></button>`)}
    </section>`;
  }

  // Step 2: Form I–X or pattern + optional conjugation/clitic trap check
  const asks = !!(ch.expectedForm || ch.expectedPatternId);
  const formPending = asks && st.formOk === null;
  let n = 0;
  const formHtml = formPending
    ? (ch.expectedForm
      ? `<h4>Which verb form is it?</h4><div class="forms-pick" role="group" aria-label="Verb form">${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'].map(f => `<button type="button" class="choice" data-act="study-form-pick" data-form="${f}"><span class="rom">${f}</span><span class="ar" lang="ar">${esc(VERB_PATTERNS[f]?.wazn || '')}</span></button>`).join('')}</div>`
      : `<h4>Which pattern is it on?</h4><div class="choices two">${ch.patternChoices.map(p => choice('study-form-pick', `data-form="${esc(p.id)}"`, `<span class="ar" lang="ar">${esc(p.wazn)}</span>`, n++)).join('')}</div>`)
    : asks ? `<p class="fb ${st.formOk ? 'known' : 'miss'}" role="status">${st.formOk ? 'Right: ' : 'It’s '}${ch.expectedForm ? `Form ${esc(ch.expectedForm)} ` : ''}<span class="ar" lang="ar">${esc(ch.formInfo?.wazn || ch.expectedPat?.wazn || '')}</span> ${esc(ch.formInfo?.sense || ch.expectedPat?.tendency || '')}</p>` : '';
  const conjHtml = ch.conjChallenge
    ? `<h4>${esc(ch.conjChallenge.prompt)}</h4><div class="choices">${ch.conjChallenge.choices.map(c => choice('study-conj-pick', `data-choice="${esc(c)}"`, `<span>${esc(c)}</span>`, n++, st.conjGuess === c ? ' on' : '')).join('')}</div>` : '';
  return `<section class="gate" data-step="2">${stepBar(2)}${head(2, `Root <span class="ar" lang="ar">${esc(ch.rootLetters)}</span>`)}
    ${ch.rootCore ? `<p class="muted">${esc(ch.rootCore)}</p>` : ''}
    ${formHtml}${conjHtml}
    ${exits('<button type="button" class="btn ghost sm" data-act="study-meaning">Show the meaning <kbd class="key-hint">Space</kbd></button>')}
  </section>`;
}

function studyAdvance(how) {
  if (!cur?.studyStep || cur.studyStep >= 3) return;
  if (how === 'form' && cur.studyStep === 1) {
    if (studyStep2Needed(cur.studyChallenge)) {
      cur.studyStep = 2;
      renderInspector();
      return;
    }
  }
  finalizeStudyDecode(true);
}

const studyLayered = () => !!(cur?.studyStep && cur.studyStep < 3);

function entryFormsMapHtml(m, highlightForm = '') {
  const rid = m.sources?.roots?.[0];
  const rows = rid ? getRootFormsSummary(rid, highlightForm) : [];
  if (!rows.length) return '';
  // Form I is the one every other form is measured against, so the table starts there.
  const r = state.byId.get(rid);
  if (r && !rows.some(f => f.roman === 'I')) rows.unshift({ roman: 'I', arabic: r[1], show: vowelFormI(r[1], r[6]), wazn: VERB_PATTERNS.I?.wazn || '', sense: VERB_PATTERNS.I?.sense || '', gloss: plain(formICut(r)), tr: r[6], active: highlightForm.toUpperCase() === 'I' });
  return `<section class="block"><h3 class="block-title">Verb forms</h3><div class="list forms-list">
    <div class="list-head form-row" aria-hidden="true"><span>Form</span><span>Verb</span><span>Meaning</span><span>Pattern</span></div>
    ${rows.map(f => `<button type="button" class="row form-row${f.active && highlightForm ? ' picked' : ''}" data-q="${esc(f.arabic || m.word)}">
      <span class="rom">${esc(f.roman)}</span><span class="row-ar" lang="ar">${esc(f.show || f.arabic)}</span><span class="row-main">${mixAr(senseLine(f.html ? plain(f.html) : f.gloss || '', f.tr || '', 46) || f.sense)}</span><span class="row-meta"><span class="ar" lang="ar">${esc(f.wazn)}</span></span>
    </button>`).join('')}</div></section>`;
}

function aiBlock(ctx) {
  const a = cur?.analysis;
  const wrap = (html, extra = '') => `<section class="block"><h3 class="block-title">Grammar in its sentence${extra}</h3>${html}</section>`;
  if (a === 'pending') return wrap('<div class="state-loading" aria-busy="true" aria-label="Working out the grammar"><span class="skel skel-lg"></span><span class="skel skel-md"></span></div>');
  if (a && a.error) return wrap(`<div class="state-error-banner" role="alert"><div class="err-body">${ICON.warn}<span>Grammar help couldn’t run. ${esc(a.error)}</span></div><button type="button" class="btn sm" data-act="analyze">Try again</button></div>`);
  if (a && typeof a === 'object') {
    const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
    const ar = t => `<span class="ar" lang="ar">${esc(t)}</span>`;
    return wrap(`<dl class="pairs">
      ${row('Meaning here', esc(a.meaningHere || ''))}
      ${row('Why this meaning', a.contextNote && esc(a.contextNote))}
      ${row('Read as', a.vocalized && ar(a.vocalized))}
      ${row('Type', [a.partOfSpeech && esc(a.partOfSpeech), a.arabicTag && ar(a.arabicTag)].filter(Boolean).join(' '))}
      ${row('Role', a.syntaxRole && (isAr(a.syntaxRole) ? ar(a.syntaxRole) : esc(a.syntaxRole)))}
      ${(a.arguments || []).map(g => row(esc(g.relation), `${ar(g.arabic)} ${esc(g.note || '')}`)).join('')}
      ${(a.actingOnIt || []).map(g => row(esc(g.role || 'Acting on it'), `${ar(g.particle)} ${esc(g.effect || '')}`)).join('')}
    </dl>
    ${a.diacritizedLine ? `<p class="context-quote" lang="ar">${esc(a.diacritizedLine)}</p>` : ''}
    ${a.clauseTranslation ? `<p>${esc(a.clauseTranslation)}</p>` : ''}
    ${a.camelAlternative ? `<p class="gt-warn">${ICON.warn}<span>${esc(a.camelAlternative)}</span></p>` : ''}
    ${a.ambiguityNote ? `<p class="muted small">${esc(a.ambiguityNote)}</p>` : ''}
    ${!native() ? `<div class="toolbar" style="margin-top:10px">${!/sonnet/i.test(a.modelId || '') ? '<button type="button" class="btn sm" data-act="analyze-sonnet">Deep (Sonnet)</button>' : ''}<button type="button" class="btn ghost sm" data-act="analyze">Re-run</button><button type="button" class="btn ghost sm gt-flag-btn" data-act="flag-analysis">Flag</button></div>` : ''}`, analysisBadgeHtml(a));
  }
  if (!ctx.sentence) return '';
  if (native()) return wrap('<button type="button" class="btn" data-act="analyze">Explain this word</button>');
  return wrap(hasApiKey()
    ? '<button type="button" class="btn" data-act="analyze">Explain this word</button>'
    : '<button type="button" class="btn primary" data-act="open-ai-settings">Set Claude API Key</button>');
}

function sourcesHtml(m, full) {
  const s = m.sources, out = [];
  const src = (attrs, name, letters, n) => out.push(`<details class="src" ${attrs}><summary>${ICON.next}<span>${name}</span>${letters ? `<span class="ar" lang="ar">${esc([...letters].join(' '))}</span>` : ''}${n ? `<span class="n">${n}</span>` : ''}</summary><div class="src-body"></div></details>`);
  if (s.particles?.length > 2 || (s.particles?.length && m.answers[0]?.source !== 'particle')) src('data-src="particles"', 'Particles', '', s.particles.length);
  for (const rid of s.roots) {
    const r = state.byId.get(rid);
    if (!r) continue;
    src(`data-src="hw" data-rid="${rid}"`, 'Hans Wehr', r[1], (state.kids.get(rid)?.length || 0) + 1);
    const nf = state.formsBy.get(rid)?.length || 0;
    if (nf) src(`data-src="forms" data-rid="${rid}"`, 'Verb forms', '', nf);
  }
  if (s.wikt.length && state.W) src('data-src="wikt"', 'Wiktionary', '', s.wikt.length);
  for (const k of s.laneKeys) src(`data-src="lane" data-k="${esc(k)}"`, 'Lane’s Lexicon', k);
  for (const id of AR_IDS) {
    if (!isArDictEnabled(id)) continue;
    for (const k of s.arKeys[id] || []) src(`data-src="ar" data-jump="ar-${esc(id)}" data-dict="${id}" data-k="${esc(k)}"`, esc(AR_DICTS[id].name), k);
  }
  return out.length ? `<section class="block srcs"><h3 class="block-title">Dictionaries</h3>${out.join('')}</section>` : '';
}

function openDefaultSources(root) {
  // Nothing opens by default in the compact inspector: the lead answers are the point.
  // The full entry view opens the first Hans Wehr root.
  $$('details.src', root).forEach(d => d.addEventListener('toggle', () => { if (d.open) fillSource(d); }, { once: false }));
}

async function fillSource(d) {
  if (d.dataset.filled) return;
  d.dataset.filled = '1';
  const body = $('.src-body', d);
  const m = cur?.model;
  const S = m?.sources;
  if (!S) return;
  const kind = d.dataset.src;
  try {
    if (kind === 'particles') {
      body.innerHTML = S.particles.map(p => `<div class="entry"><div class="entry-h"><span class="ar">${esc(p.ar)}</span><span class="tr">${esc(p.tr)}</span>${saveBtnInline({ source: 'particle', key: 'p:' + p.ar, head: p.ar, tr: p.tr, gloss: `${p.enCat}: ${p.meaning}` })}</div>
        <div class="def"><strong>${esc(p.enCat)}</strong> ${esc(p.meaning)}${p.effect ? `<br><span class="muted">عمل: ${esc(p.effect)}</span>` : ''}${p.example ? `<br>${defHtml(p.example)}` : ''}</div></div>`).join('');
    } else if (kind === 'hw') {
      const rid = +d.dataset.rid, r = state.byId.get(rid);
      const kids = state.kids.get(rid) || [];
      const rows = [r, ...kids];
      const hit = e => S.hits.has(e[0]);
      const ordered = [...rows.filter(hit), ...rows.filter(e => !hit(e))];
      const LIMIT = 14;
      const row = e => {
        const html = e === r ? formICut(e) : stripHead(e);
        const kind = wordKind({ source: 'hw', head: e[1], tr: e[6], html });
        return `<div class="entry${hit(e) ? ' hit' : ''}"><div class="entry-h"><span class="ar lk" lang="ar" role="link" tabindex="0" data-q="${esc(e[1])}">${esc(withVowels(e[1], e[6]))}</span>${e[6] ? `<span class="tr">${esc(e[6])}</span>` : ''}${kind && e !== r ? `<span class="answer-src">${kind}</span>` : ''}${e === r ? '<span class="answer-src">root</span>' : ''}
          ${saveBtnInline({ source: 'hw', key: 'hw:' + e[0], head: e[1], tr: e[6] || '', gloss: shortGloss(html, 140), root: [...r[1]].join(' ') })}</div>
          <div class="def">${sensesHtml(defHtml(html))}</div></div>`;
      };
      body.innerHTML = ordered.slice(0, LIMIT).map(row).join('') +
        (ordered.length > LIMIT ? `<button type="button" class="btn sm ghost more-btn" data-act="more">Show ${ordered.length - LIMIT} more</button>` : '');
      const more = $('[data-act="more"]', body);
      if (more) more.onclick = () => { more.insertAdjacentHTML('beforebegin', ordered.slice(LIMIT).map(row).join('')); more.remove(); rerenderSaves(); };
    } else if (kind === 'forms') {
      const rid = +d.dataset.rid;
      body.innerHTML = (state.formsBy.get(rid) || []).map(f => `<div class="entry"><div class="entry-h"><span class="rom">${esc(f[1])}</span>${f[2] ? `<span class="ar lk" lang="ar" role="link" tabindex="0" data-q="${esc(f[2])}">${esc(f[2])}</span>` : ''}<span class="tr"><span class="ar" lang="ar">${esc(VERB_PATTERNS[f[1]]?.wazn || '')}</span> ${esc(VERB_PATTERNS[f[1]]?.sense || '')}</span>
        ${f[3] ? saveBtnInline({ source: 'form', key: `form:${f[0]}:${f[1]}`, head: f[2] || '', gloss: shortGloss(f[3], 140), root: rootLetters(rid) }) : ''}</div>
        <div class="def">${f[3] ? defHtml(f[3]) : ''}</div></div>`).join('');
    } else if (kind === 'wikt') {
      body.innerHTML = S.wikt.map(k => {
        const e = state.W.entries[k];
        return `<div class="entry"><div class="entry-h"><span class="ar">${esc(e[0])}</span>${e[1] ? `<span class="tr">${esc(e[1])}</span>` : ''}${saveBtnInline({ source: 'wikt', key: 'wikt:' + k, head: e[0], tr: e[1] || '', gloss: shortGloss(e[2], 140) })}</div>
          <div class="def">${defHtml(e[2], ['i', 'br', 'ol', 'li'])}</div></div>`;
      }).join('');
    } else if (kind === 'lane') {
      body.innerHTML = '<div class="state-loading" aria-busy="true"><span class="skel skel-lg"></span><span class="skel skel-md"></span></div>';
      const k = d.dataset.k;
      const items = await loadLaneEntries(k);
      body.innerHTML = items.length ? items.map(([w, def], i) => {
        const hitRow = S.laneWant && norm(w) === S.laneWant;
        return `<div class="entry${hitRow ? ' hit' : ''}"><div class="entry-h"><span class="ar">${esc(w)}</span>${saveBtnInline({ source: 'lane', key: `lane:${k}:${i}`, head: w, gloss: shortGloss(def, 140) })}</div>
          <div class="def">${defHtml(def, ['i', 'br', 'table', 'tbody', 'tr', 'td', 'center'])}</div></div>`;
      }).join('') : '<p class="muted">No entries.</p>';
    } else if (kind === 'ar') {
      body.innerHTML = '<div class="state-loading" aria-busy="true"><span class="skel skel-lg"></span><span class="skel skel-md"></span></div>';
      const id = d.dataset.dict, k = d.dataset.k;
      const items = (await arShard(id, k))[k] || [];
      body.innerHTML = items.map((html, i) => {
        const rendered = arHtml(html, S.arWant);
        let textHtml = `<div class="ar-dict" lang="ar">${rendered}</div>`;
        if (html.length > 3600) {
          const cut = rendered.indexOf('<br>', 2200);
          const pre = cut > 0 && cut < rendered.length - 400 ? rendered.slice(0, cut) : rendered.slice(0, 2400);
          textHtml = `<div class="ar-dict" lang="ar" data-ar-preview>${pre}…</div>
            <div class="ar-dict" lang="ar" data-ar-full hidden>${rendered}</div>
            <button type="button" class="btn sm ghost more-btn" data-ar-expand>Show full entry</button>`;
        }
        return `<div class="entry"><div class="entry-h end">${saveBtnInline({ source: id, key: `${id}:${k}:${i}`, head: arHead(id, html, k), gloss: plain(html).slice(0, 140) })}</div>${textHtml}</div>`;
      }).join('') + `<p class="src-credit">${esc(AR_DICTS[id].full)}, from al-Maktaba al-Shāmila</p>`;
      $$('[data-ar-expand]', body).forEach(btn => {
        btn.onclick = () => {
          const entry = btn.closest('.entry');
          const pre = $('[data-ar-preview]', entry);
          const full = $('[data-ar-full]', entry);
          if (!pre || !full) return;
          const open = !full.hidden;
          pre.hidden = !open;
          full.hidden = open;
          btn.textContent = open ? 'Show full entry' : 'Collapse entry';
        };
      });
      rerenderSaves();
    }
  } catch {
    delete d.dataset.filled;
    body.innerHTML = `<div class="state-error-banner">${ICON.warn}<span class="err-body">This dictionary didn’t load. Close and reopen it to try again.</span></div>`;
  }
}
const saveBtnInline = saveBtn;

// ---------- Router ----------
function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const qIdx = raw.indexOf('?');
  const path = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const params = new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '');
  const [name, ...rest] = path.split('/');
  return { name: name || 'desk', arg: decodeURIComponent(rest.join('/')), params };
}
const go = h => { if (location.hash !== h) location.hash = h; else render(); };

function setBar(title, sub = '', actions = '', arTitle = false, lead = '') {
  $('#bar-lead').innerHTML = lead;
  $('#crumbs').innerHTML = `<h1${arTitle ? ' lang="ar"' : ''}>${title}</h1>${sub ? `<span class="sub">${sub}</span>` : ''}`;
  $('#stage-actions').innerHTML = actions;
}
const backBtn = `<button type="button" class="icon-btn" data-act="back" title="Back (esc)" aria-label="Back">${ICON.back}</button>`;

// The page carries its own title; the toolbar picks it up once it scrolls away.
const pageHead = (title, sub = '', { ar = false, extra = '' } = {}) => `<header class="page-head"><h2 class="page-title"${ar ? ' lang="ar"' : ''}>${title}</h2>${sub ? `<p class="page-sub">${sub}</p>` : ''}${extra}</header>`;

function render() {
  const r = route();
  // Browsing starts from the first card each time you come in from somewhere else.
  if (r.name === 'browse' && render.last !== 'browse') browse = null;
  const moved = render.at !== location.hash;
  render.last = r.name;
  render.at = location.hash;
  desk.dataset.route = r.name;
  desk.classList.remove('no-study'); // the switch hides where it would change nothing
  const navName = { browse: 'vocab', book: 'books', new: 'texts' }[r.name] || r.name;
  $$('.nav-item, .tab-item[data-route]').forEach(a => { if (a.dataset.route === navName) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  // Three panes only while reading a text, a Qalam book, or (on demand) inside a PDF book; elsewhere the full entry lives in the centre.
  const isReading = r.name === 'text' || r.name === 'book' || (r.name === 'qalam' && !!r.arg);
  if (!isReading) flushPageRead();
  if (r.name !== 'qalam' || !r.arg) curQalam = null;
  desk.classList.toggle('reading', isReading);
  desk.classList.toggle('book-mode', r.name === 'book');
  if (!isReading || r.name !== 'book') desk.classList.remove('book-insp-open');
  if (!isReading || narrowInsp()) closeInspector();
  renderTextList();
  renderAiStatusChrome();
  desk.classList.remove('side-open');
  syncScrim();
  view.scrollTop = 0;
  markScroll();
  if (moved) queueMicrotask(() => arrive(view.firstElementChild));
  if (r.name === 'text') { renderReader(r.arg); renderGrammarTray(); return; }
  if (r.name === 'book') { renderBookReader(r.arg); renderGrammarTray(); return; }
  if (r.name === 'qalam') {
    if (r.arg) { renderQalamReader(r.arg); renderGrammarTray(); }
    else { renderQalamLibrary(); renderGrammarTray(); }
    return;
  }
  renderGrammarTray();
  if (r.name === 'books') return renderBooks();
  if (r.name === 'new') return renderComposer();
  if (r.name === 'entry') return renderEntry(r.arg);
  if (r.name === 'vocab') return renderVocab();
  if (r.name === 'review') return renderReview();
  if (r.name === 'learn') return renderLearn();
  if (r.name === 'browse') return renderBrowse();
  if (r.name === 'texts') return renderTexts();
  if (r.name === 'history') return renderHistory();
  if (r.name === 'styleguide') return renderStyleguide();
  return renderDesk();
}

// ---------- Texts: labels ----------
const RECENT_TEXTS = 5;
function fmtStamp(t) {
  const d = new Date(t);
  const opts = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleString(undefined, opts);
}
const textKind = t => (t.source === 'scan' ? 'scan' : t.source === 'sample' ? 'sample' : 'paste');
const KIND_LABEL = { scan: 'Scan', paste: 'Pasted', sample: 'Sample' };
// "Scan · 24 Nov, 3:12 pm". A note you wrote yourself wins; older scans saved "Scanned page" as their note.
function textStamp(t) {
  if (t.note && t.note !== 'Scanned page') return t.note;
  return `${KIND_LABEL[textKind(t)]} · ${fmtStamp(t.created)}`;
}
const textsByOpened = () => [...db.texts].sort((a, b) => b.opened - a.opened);

function renderTextList() {
  const r = route();
  const all = textsByOpened();
  const shown = all.slice(0, RECENT_TEXTS);
  // Reading an older text keeps it visible in the sidebar while it's open.
  const open = r.name === 'text' && all.find(t => t.id === r.arg);
  if (open && !shown.includes(open)) shown.push(open);
  $('#text-list').innerHTML = shown.map(t => `<li><a dir="auto" href="#/text/${t.id}"${isAr(t.title) ? ' lang="ar"' : ''} title="${esc(t.title)} (${esc(textStamp(t))})"${r.name === 'text' && r.arg === t.id ? ' aria-current="page"' : ''}>${esc(t.title)}</a></li>`).join('')
    || '<li class="t-none">No texts yet</li>';
  const tc = $('#texts-count');
  if (tc) { tc.hidden = !all.length; tc.textContent = all.length; }
}

// ---------- Hidden Styleguide (#/styleguide) ----------
function renderStyleguide() {
  setBar('Style guide');
  const roles = [
    ['Surfaces', [['--bg', 'Page'], ['--bg-side', 'Sidebar'], ['--bg-panel', 'Inspector'], ['--bg-raised', 'Dialogs']]],
    ['Ink', [['--ink-1', 'Text'], ['--ink-2', 'Secondary text'], ['--ink-3', 'Labels'], ['--ink-4', 'Disabled']]],
    ['Fills and lines', [['--fill-1', 'Button fill'], ['--fill-2', 'Selected'], ['--fill-3', 'Pressed'], ['--line', 'Dividers'], ['--line-2', 'Field edges']]],
    ['Meaning', [['--mark', 'Current word'], ['--mark-soft', 'Its meaning'], ['--known', 'Known'], ['--due', 'Due'], ['--miss', 'Wrong']]],
    ['Controls', [['--solid', 'Main button'], ['--focus', 'Focus ring']]],
  ];
  const latin = [['--text-xl', 'Page title', 600], ['--text-lg', 'Answer on a card', 600], ['--text-md', 'Definitions', 400], ['--text-base', 'Interface', 400], ['--text-sm', 'Labels', 400], ['--text-xs', 'Keys, counts', 400]];
  const arabic = [['--ar-hero', 'Headword'], ['--ar-read', 'Reading'], ['--ar-head', 'Title'], ['--ar-row', 'List row'], ['--ar-ui', 'Inline']];
  const size = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const shade = v => { const m = v.match(/^rgba\((\d+), \d+, \d+, ([\d.]+)\)$/); return m ? `${m[1] === '0' ? 'Black' : m[1] === '255' ? 'White' : 'Ink'} ${+(m[2] * 100).toFixed(1)}%` : v.startsWith('-apple') ? 'Your Mac’s accent' : v; };
  const states = ['', 'hover', 'active', 'focus', 'disabled'];
  const demo = (name, html) => `<tr><th scope="row">${name}</th>${states.map(st => `<td>${html(st === 'disabled' ? 'disabled' : st ? `data-force="${st}"` : '')}</td>`).join('')}</tr>`;
  const sec = (title, note, body) => `<section class="sec"><h3 class="sec-title">${title}</h3>${note ? `<p class="sec-note">${note}</p>` : ''}${body}</section>`;
  const seg = (label, attr, cur, opts) => `<div class="sg-pick"><span class="sg-note">${label}</span><div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" aria-pressed="${cur === v}" data-sg="${attr}" data-v="${v}">${l}</button>`).join('')}</div></div>`;

  view.innerHTML = `<div class="col sg">
    ${pageHead('Style guide', 'The main tokens and components, in the theme you are using.')}
    <div class="toolbar">
      ${seg('Theme', 'theme', db.settings.theme || 'system', [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark'], ['sepia', 'Sepia']])}
      ${seg('Arabic typeface', 'arFont', db.settings.arFont || 'amiri', [['amiri', 'Classical'], ['naskh', 'Clean'], ['system', 'System']])}
      ${seg('Reading size', 'size', db.settings.size || 'm', [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']])}
    </div>
    ${sec('Colour', 'Surfaces and controls are neutral. Colour only ever says something about a word: the one you are on, the ones you know, the ones that are due, the ones you missed. Three things outside the text borrow it: the due counts in the sidebar, the dot that shows sync, and the keyboard focus ring.',
      roles.map(([t, list]) => `<h4 class="sg-sub">${t}</h4><div class="sg-grid">${list.map(([v, l]) => `<div class="sg-swatch"><i style="background:var(${v})"></i><span>${l}</span><small>${v}</small><small>${shade(size(v))}</small></div>`).join('')}</div>`).join(''))}
    ${sec('Type', 'Latin and Arabic have their own scales, paired so that Arabic always reads larger. Vowelled Arabic gets a line height of about two, so no mark is ever cut off.',
      `<div class="sg-type">${latin.map(([v, l, w]) => `<span class="sg-note">${l}<br>${v} ${size(v)}</span><span style="font-size:var(${v});font-weight:${w}">Click a word to see its root</span>`).join('')}
      ${arabic.map(([v, l]) => `<span class="sg-note">${l}<br>${v} ${size(v)}</span><span lang="ar" style="font-size:var(${v});line-height:var(--ar-lh)">وَلَا يُنَبِّئُكَ مِثْلُ خَبِيرٍ</span>`).join('')}</div>`)}
    ${sec('Space, corners, depth', 'Everything sits on a 4-point grid. Only things that float have a shadow.', `
      <div class="sg-demo">${[1, 2, 3, 4, 5, 6, 8, 10, 12, 16].map(n => `<span><span class="sg-bar" style="width:var(--sp-${n})"></span><small class="sg-note">${size(`--sp-${n}`)}</small></span>`).join('')}</div>
      <div class="sg-demo">${['xs', 'sm', 'md', 'lg'].map(r => `<span class="sg-box" style="border-radius:var(--r-${r})">${size(`--r-${r}`)}</span>`).join('')}${['sheet', 'pop'].map(x => `<span class="sg-box" style="background:var(--bg-raised);border-radius:var(--r-md);box-shadow:var(--shadow-${x})">${x}</span>`).join('')}</div>`)}
    ${sec('Controls', '', `<div class="sg-scroll"><table class="sg-states"><thead><tr><th></th><th>Rest</th><th>Hover</th><th>Pressed</th><th>Focus</th><th>Disabled</th></tr></thead><tbody>
      ${demo('Main button', a => `<button type="button" class="btn primary" ${a}>Review 12</button>`)}
      ${demo('Button', a => `<button type="button" class="btn" ${a}>Select all</button>`)}
      ${demo('Quiet button', a => `<button type="button" class="btn ghost" ${a}>Cancel</button>`)}
      ${demo('Delete', a => `<button type="button" class="btn danger" ${a}>Delete</button>`)}
      ${demo('Icon button', a => `<button type="button" class="icon-btn" aria-label="Edit" ${a}>${ICON.edit}</button>`)}
      ${demo('Field', a => `<input type="text" class="field" aria-label="Field" placeholder="Folder name" style="width:130px" ${a}>`)}
      ${demo('Answer', a => `<button type="button" class="choice" ${a}><kbd>1</kbd><span>to send</span></button>`)}
      ${demo('Word', a => (a === 'disabled' ? '' : `<button type="button" class="word-btn" lang="ar" ${a}>كِتَاب</button>`))}
    </tbody></table></div>
    <div class="sg-demo sg-pad">
      <button type="button" class="btn" aria-busy="true">Checking</button>
      <button type="button" class="switch" role="switch" aria-checked="true" aria-label="On"></button><button type="button" class="switch" role="switch" aria-checked="false" aria-label="Off"></button>
      <button type="button" class="btn saved">${ICON.saved}<span>Saved</span></button>
      <span class="tag known">${ICON.check}<span>Right</span></span><span class="tag due">Due</span><span class="tag miss">Missed</span><span class="tag">in 4d</span>
      <kbd>⌘K</kbd>
      <span class="track" style="width:120px"><i style="width:62%"></i></span>
    </div>
    <div class="choices two" style="max-width:520px"><button type="button" class="choice right" disabled><kbd>1</kbd><span class="ar" lang="ar">يُذْهِبْكُمْ</span>${ICON.check}</button><button type="button" class="choice wrong" disabled><kbd>2</kbd><span class="ar" lang="ar">يَذْهَبْكُمْ</span>${ICON.close}</button></div>`)}
    ${sec('Rows', 'One list pattern everywhere: Arabic, meaning, metadata. Actions appear on hover or keyboard focus.', `<div class="list">
      ${[['', 'Rest'], ['data-force="hover"', 'Hover'], ['data-force="focus"', 'Focus']].map(([a, l]) => `<button type="button" class="row h-row" ${a}><span class="row-ar" lang="ar">يَسْتَقِرُّ</span><span class="row-main">to settle, become established</span><span class="tag known">${ICON.saved}</span><span class="row-meta">${l}</span></button>`).join('')}
      <div class="row h-row picked"><span class="row-ar" lang="ar">نَبَّأَ</span><span class="row-main">to inform, notify</span><span></span><span class="row-meta">Selected</span></div></div>`)}
    ${sec('Words in a passage', '', `<p class="passage sg-passage" lang="ar" dir="rtl"><span class="w">إِن</span> <span class="w">يَشَأْ</span> <span class="w on">يُذْهِبْكُمْ</span> <span class="w known">وَيَأْتِ</span> <span class="w sticky">بِخَلْقٍ</span> <span class="w">جَدِيدٍ</span></p><p class="sg-note">Selected, saved, and looked up often.</p>`)}
    ${sec('Empty, loading, error', '', `<div class="sg-trio">
      <div class="state-empty"><div class="state-icon">${ICON.vocab}</div><h3>No saved words yet</h3><p>While you read, click a word, then press <kbd>S</kbd> to save it.</p><div class="state-actions"><button type="button" class="btn primary">Open a text</button></div></div>
      <div class="state-loading" aria-hidden="true"><span class="skel skel-lg"></span><span class="skel skel-md"></span><span class="skel skel-sm"></span></div>
      <div class="state-error-banner">${ICON.warn}<div class="err-body">Grammar help couldn’t run. Dictionary lookups still work.</div></div></div>`)}
    ${sec('Icons', 'One set, 20-point grid, 1.5-point line.', `<div class="sg-icons">${Object.entries(ICON).map(([k, v]) => `<span>${v}${k}</span>`).join('')}</div>`)}
    ${sec('Motion', 'Panels slide for 300 ms, pages settle in 180 ms, hovers answer in 100 ms. Only position and opacity move, and nothing moves if your Mac is set to reduce motion.', '')}
  </div>`;
  forceStates(view);
  $$('[data-sg]', view).forEach(b => { b.onclick = () => { db.settings[b.dataset.sg] = b.dataset.v; persist(); applySettings(); const y = view.scrollTop; renderStyleguide(); view.scrollTop = y; }; });
}
// Show hover, pressed and focus without a mouse: copy those rules onto [data-force] elements. Style guide only.
function forceStates() {
  if ($('#sg-forced')) return;
  const out = [];
  for (const sheet of document.styleSheets) for (const r of sheet.cssRules) {
    if (!/:(hover|active|focus(-visible)?)\b/.test(r.selectorText || '')) continue;
    const sel = r.selectorText.replace(/:hover/g, '[data-force="hover"]').replace(/:active/g, '[data-force="active"]').replace(/:focus(-visible)?/g, '[data-force="focus"]');
    out.push(`${sel}{${r.style.cssText}}`);
  }
  const st = document.createElement('style');
  st.id = 'sg-forced';
  st.textContent = out.join('\n');
  document.head.append(st);
}

// ---------- Desk (Workspace) ----------
function renderDesk() {
  const texts = textsByOpened();
  setBar('Desk', '', texts.length || pdfBooks.length ? `<button type="button" class="btn ghost" data-act="new-text">${ICON.plus}<span class="lbl">New text</span></button>` : '');
  const book = [...pdfBooks].sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0))[0];
  const last = texts[0];
  const bookFirst = !!book?.lastOpenedAt && book.lastOpenedAt > (last?.opened || 0);
  const cards = liveCards();
  const T = folderTree();
  const due = cards.filter(c => isDueNow(c, T)).length;
  const toLearn = atLeast('hw') ? learnDueCount({ texts: db.texts || [], cards }) : +localStorage.getItem('qamus.learnDue') || 0;
  const known = coverageNow();
  const indep = independenceSummary(cards);
  const weekly = weeklyProgress();
  refreshCoverage();

  const title = (tag, t, cls) => `<${tag} class="${cls}"${isAr(t) ? ' lang="ar"' : ''}>${esc(t)}</${tag}>`;
  const resume = bookFirst ? `<a class="desk-resume is-book" href="#/book/${encodeURIComponent(book.id)}/${book.lastPage || 1}">
      ${bookCoverHtml(book)}
      <span class="desk-book"><span class="desk-kicker"><span>Continue reading</span><span>${ago(book.lastOpenedAt)}</span></span>
      ${title('h2', book.title, 'desk-title')}
      <span class="track" aria-hidden="true"><i style="width:${Math.max(1, Math.round((book.lastPage || 1) / Math.max(1, book.pageCount) * 100))}%"></i></span>
      <span class="desk-resume-foot"><span class="btn primary lg">Continue</span><span class="muted small">Page ${book.lastPage || 1} of ${book.pageCount}</span></span></span>
    </a>` : last ? `<a class="desk-resume" href="#/text/${last.id}">
      <span class="desk-kicker${isAr(last.title) ? ' by-ar' : ''}"><span>Continue reading</span><span>${ago(last.opened || last.created)}</span></span>
      ${title('h2', last.title, 'desk-title')}
      <p class="desk-excerpt" lang="ar" dir="rtl">${esc(stripMarks(last.body))}</p>
      <span class="desk-resume-foot"><span class="btn primary lg">Continue</span><span class="muted small">${plural((last.body.match(WORD_RE) || []).length, 'word')}${(last.looked || []).length ? `, ${last.looked.length} looked up` : ''}</span></span>
    </a>` : `${emptyState(ICON.text, 'Start with something to read', 'Paste an Arabic passage or open a PDF. Click any word for its root, its form and what it means in that sentence.', `${newTextBtn}${importPdfBtn()}`)}${sampleLink}`;

  // What's waiting: one line each, only the ones with something in them.
  const today = [
    cards.length ? `<a class="row today" href="#/review">${ICON.review}<span class="row-main">${due ? `${plural(due, 'card')} to review` : 'Reviews are done for now'}</span>${due ? '<span class="btn sm">Review</span>' : `<span class="row-meta">${plural(cards.length, 'saved word')}</span>`}</a>` : '',
    toLearn ? `<a class="row today has-mid" href="#/learn">${ICON.learn}<span class="row-main">${toLearn === 1 ? '1 root or form to practise' : `${toLearn} roots and forms to practise`}</span>${weekly.on ? `<span class="row-meta">${weekly.met ? 'Weekly goal met' : `${weekly.done} of ${weekly.size} sessions this week`}</span>` : '<span></span>'}<span class="btn sm">Practise</span></a>` : '',
    known ? `<a class="row today" href="#/learn">${ICON.learn}<span class="row-main">You know about ${known.pct}% of ${known.label && !/^book:/.test(known.key) ? `<bdi${isAr(known.label) ? ' class="ar" lang="ar"' : ''}>${esc(known.label)}</bdi>` : 'your next page'}. Reading feels easy at 98%.</span><span class="row-meta">See what to learn${ICON.next}</span></a>` : '',
  ].filter(Boolean).join('');

  const savedGloss = new Map(cards.flatMap(c => [[norm(c.w), c.gloss], [norm(c.head), c.gloss]]));
  const times = new Map(indep.stickyWords.map(x => [norm(x.w), x.lookups]));
  const sticky = indep.stickyWords.slice(0, 5);
  const seen = new Set();
  const recent = liveHistory().filter(h => { const k = norm(h.q); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
  const wordRow = (w, g, meta, n = 0) => `<button type="button" class="row wd" data-q="${esc(w)}" data-full="1"><span class="row-ar" lang="ar">${esc(shown(w))}</span><span class="row-main">${mixAr(g)}${n > 1 ? `<span class="times">${n} times</span>` : ''}</span><span class="row-meta">${meta}</span></button>`;
  const block = (head, href, rows) => `<section class="sec"><div class="sec-head"><h3 class="sec-title">${head}</h3>${href ? `<a class="link more" href="${href}">Show all ${ICON.next}</a>` : ''}</div><div class="list">${rows}</div></section>`;
  // The sidebar already lists recent texts, so they appear here only while it is hidden.
  const noSide = !!db.settings.focusMode || matchMedia('(max-width: 760px)').matches;
  const older = noSide ? texts.slice(bookFirst ? 0 : 1, bookFirst ? 5 : 6) : [];
  const many = sticky.length > 2;
  const recentQ = listRecentQalam(4);
  const deskQalam = recentQ.length
    ? recentQ.map(r => ({ meta: getQalamBookMeta(r.bookId), prog: r })).filter(x => x.meta)
    : QALAM_BOOKS.filter(b => b.featured && b.source !== 'external').slice(0, 4).map(meta => ({ meta, prog: getQalamProgress(meta.id) }));
  const qalamRows = deskQalam.map(({ meta, prog }) => {
    const disc = getDisciplineProfile(meta.discipline);
    const href = `#/qalam/${encodeURIComponent(meta.id)}${prog ? `/${prog.page}` : ''}`;
    const right = prog ? `p. ${prog.page} of ${prog.pageCount}` : meta.titleEn;
    return `<a class="row tx-mini" href="${href}"><span class="row-ar" lang="ar">${esc(meta.titleAr)}</span><span class="row-main">${esc(disc.label)}</span><span class="row-meta">${esc(right)}</span></a>`;
  }).join('');

  view.innerHTML = `<div class="col desk-page">
    ${pageHead('Desk')}
    ${!native() && !hasApiKey() ? `<div class="state-error-banner" style="margin-bottom:var(--sp-5)" role="note"><div class="err-body">Paste your Anthropic API key (stored only on this device) for live Claude grammar &amp; page OCR. Shared Qalam cache hits still load free.</div><button type="button" class="btn primary sm" data-act="open-ai-settings">Set API Key</button></div>` : ''}
    ${resume}
    ${today ? `<section class="sec"><div class="sec-head"><h3 class="sec-title">Today</h3></div><div class="list">${today}</div></section>` : ''}
    ${block('Qalam curriculum', '#/qalam', qalamRows)}
    ${older.length || recent.length || many ? `<div class="desk-cols">
      ${older.length ? block('Recent texts', '#/texts', older.map(t => `<a class="row tx-mini" href="#/text/${t.id}"><span class="${isAr(t.title) ? 'row-ar" lang="ar' : 'row-main'}">${esc(t.title)}</span><span class="row-meta">${t.opened ? ago(t.opened) : ''}</span></a>`).join('')) : ''}
      ${recent.length ? block('Recent lookups', '#/history', recent.map(h => { return wordRow(h.q, rowGloss(h, savedGloss), ago(h.t), many ? 0 : times.get(norm(h.q))); }).join('')) : ''}
      ${many ? block('Words you keep looking up', '', sticky.map(x => wordRow(x.w, rowGloss({ q: x.w, g: x.gloss }, savedGloss), `${x.lookups}×`)).join('')) : ''}
    </div>` : ''}
  </div>`;
  $$('.desk-excerpt', view).forEach(fitWords);
}
// Markdown marks and verse brackets are noise in a one-line excerpt.
const stripMarks = t => String(t || '').split(/\n\s*-{3,}/)[0].replace(/[*_#>`]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);

// ---------- Reader ----------
let tokens = [];          // [{ i, w, sentence, el }]
let selIndex = -1;
let curText = null;

function surroundingWindow(paras, pIdx, s, e) {
  const p = paras[pIdx];
  const MAX_LEN = 480;
  // Short paragraph or OCR-split line: join immediate neighboring lines so wrapped clauses stay intact.
  if (p.length < 150) {
    const parts = [];
    if (pIdx > 0) parts.push(paras[pIdx - 1]);
    parts.push(p);
    if (pIdx + 1 < paras.length) parts.push(paras[pIdx + 1]);
    const joined = parts.join('\n');
    if (joined.length <= MAX_LEN) return joined;
    // Keep current paragraph + nearest neighbor that fits.
    if (pIdx > 0 && (paras[pIdx - 1].length + p.length + 1) <= MAX_LEN) return `${paras[pIdx - 1]}\n${p}`;
    if (pIdx + 1 < paras.length && (p.length + paras[pIdx + 1].length + 1) <= MAX_LEN) return `${p}\n${paras[pIdx + 1]}`;
    return p;
  }
  if (p.length <= MAX_LEN) return p;

  // Long paragraph: expand one sentence backward and one sentence forward around [s, e].
  let winStart = s;
  let prev = s - 1;
  while (prev > 0 && (STOP_RE.test(p[prev]) || /\s/.test(p[prev]))) prev--;
  while (prev > 0 && !STOP_RE.test(p[prev - 1])) prev--;
  if (prev < s) winStart = prev;

  let winEnd = Math.min(p.length, e + 1);
  let next = winEnd;
  while (next < p.length && (STOP_RE.test(p[next]) || /\s/.test(p[next]))) next++;
  while (next < p.length && !STOP_RE.test(p[next])) next++;
  if (next > winEnd) winEnd = Math.min(p.length, next + 1);

  let snippet = p.slice(winStart, winEnd).replace(EDGE_RE, '');
  if (snippet.length > MAX_LEN) {
    // Fall back to current sentence + half-window padding around it so we never exceed MAX_LEN.
    const center = Math.floor((s + e) / 2);
    let lo = Math.max(0, center - Math.floor(MAX_LEN / 2));
    let hi = Math.min(p.length, lo + MAX_LEN);
    if (lo > 0) { const sp = p.indexOf(' ', lo); if (sp > 0 && sp < s) lo = sp + 1; }
    if (hi < p.length) { const sp = p.lastIndexOf(' ', hi); if (sp > e) hi = sp; }
    snippet = p.slice(lo, hi).replace(EDGE_RE, '');
  }
  return snippet;
}

function stripRichMarkup(s) {
  return String(s || '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/\$?\s*\^\s*\{?\s*\(?([0-9\u0660-\u0669]+)\)?\s*\}?\s*\$?/g, '')
    .replace(/<\/?sup[^>]*>/gi, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|[\s،؛:.«(])\*([^*\n]+?)\*(?=[\s،؛:.»)]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderNonWordRich(chunk, inFootnote) {
  if (!chunk) return '';
  // Render LaTeX superscripts ($^{(1)}$, $^1$), HTML <sup>(١)</sup>, markdown bold/italic delimiters, and inline footnote numbers cleanly
  let h = '';
  const RICH_RE = /(\$\s*\^\s*\{?\s*\(?([0-9\u0660-\u0669]+)\)?\s*\}?\s*\$|<sup[^>]*>\s*\(?([0-9\u0660-\u0669]+)\)?\s*<\/sup>|([﴿﴾])|(\*\*|\*)|(\(([0-9\u0660-\u0669]{1,3})\)))/gi;
  let last = 0, m;
  while ((m = RICH_RE.exec(chunk))) {
    if (m.index > last) h += esc(chunk.slice(last, m.index));
    const supDigits = m[2] || m[3];
    const qBracket = m[4];
    const mdStar = m[5];
    const inlineParen = m[6];
    const inlineDigits = m[7];
    if (supDigits) {
      h += `<sup class="fn-ref">(${esc(supDigits)})</sup>`;
    } else if (qBracket) {
      h += `<span class="q-bracket">${esc(qBracket)}</span>`;
    } else if (mdStar) {
      // Handled at segment level; suppress stray unclosed markdown stars
    } else if (inlineParen && !inFootnote) {
      h += `<sup class="fn-ref">(${esc(inlineDigits)})</sup>`;
    } else {
      h += esc(m[0]);
    }
    last = m.index + m[0].length;
  }
  if (last < chunk.length) h += esc(chunk.slice(last));
  return h;
}

function tokenize(body) {
  const rawLines = body.split(/\n/).map(s => s.trim()).filter(Boolean);
  const cleanParas = rawLines.map(ln => (/^[-_─━═=]{3,}$/.test(ln) ? '' : stripRichMarkup(ln)));
  const out = [];
  let inFootnotes = false;
  let openedFnWrap = false;

  const renderInlineSegment = (seg, cleanPara, pIdx, inFn, cursorRef) => {
    let last = 0, h = '';
    // Map each Arabic word to clickable <span class="w">, tracking running cleanPara offset so repeated words resolve to their exact occurrence!
    const marks = [];
    seg.replace(WORD_RE, (w, at) => { marks.push([w, at]); return w; });
    for (const [w, at] of marks) {
      if (at > last) h += renderNonWordRich(seg.slice(last, at), inFn);
      let cleanAt = cleanPara.indexOf(w, cursorRef.pos);
      if (cleanAt < 0) cleanAt = cleanPara.indexOf(w);
      if (cleanAt >= 0) cursorRef.pos = cleanAt + w.length;
      let s = cleanAt >= 0 ? cleanAt : 0;
      let e = cleanAt >= 0 ? cleanAt + w.length : cleanPara.length;
      while (s > 0 && !STOP_RE.test(cleanPara[s - 1])) s--;
      while (e < cleanPara.length && !STOP_RE.test(cleanPara[e])) e++;
      const sentence = cleanPara.slice(s, Math.min(cleanPara.length, e + 1)).replace(EDGE_RE, '') || cleanPara;
      const surrounding = surroundingWindow(cleanParas.filter(Boolean), Math.max(0, cleanParas.slice(0, pIdx).filter(Boolean).length), s, e) || sentence;
      // Count which 1-based occurrence of this normalized word this click is inside `sentence`
      const wNorm = norm(w);
      const beforeInSent = cleanAt >= s ? cleanPara.slice(s, cleanAt) : '';
      const priorMatches = (beforeInSent.match(WORD_RE) || []).filter(pw => norm(pw) === wNorm).length;
      const occurrence = priorMatches + 1;
      h += `<span class="w" data-i="${out.length}">${esc(w)}</span>`;
      out.push({ i: out.length, w, sentence, surrounding, occurrence });
      last = at + w.length;
    }
    if (last < seg.length) h += renderNonWordRich(seg.slice(last), inFn);
    return h;
  };

  const renderRichLine = (line, cleanPara, pIdx, inFn) => {
    // Handle **bold**, *italic*, and ﴿...﴾ Qur'anic spans while keeping every Arabic word clickable
    let h = '';
    const cursorRef = { pos: 0 };
    const SPAN_RE = /(\*\*([^*\n]+?)\*\*|﴿([^﴾]+)﴾)/g;
    let last = 0, m;
    while ((m = SPAN_RE.exec(line))) {
      if (m.index > last) h += renderInlineSegment(line.slice(last, m.index), cleanPara, pIdx, inFn, cursorRef);
      if (m[2] != null) {
        h += `<strong>${renderInlineSegment(m[2], cleanPara, pIdx, inFn, cursorRef)}</strong>`;
      } else if (m[3] != null) {
        h += `<span class="quran-verse"><span class="q-bracket">﴿</span>${renderInlineSegment(m[3], cleanPara, pIdx, inFn, cursorRef)}<span class="q-bracket">﴾</span></span>`;
      }
      last = m.index + m[0].length;
    }
    if (last < line.length) h += renderInlineSegment(line.slice(last), cleanPara, pIdx, inFn, cursorRef);
    return h;
  };

  const parts = [];
  rawLines.forEach((p, pIdx) => {
    if (/^[-_─━═=]{3,}$/.test(p)) {
      if (!inFootnotes) {
        inFootnotes = true;
        openedFnWrap = true;
        parts.push('<hr class="fn-rule"><div class="fn-block">');
      }
      return;
    }
    // Markdown heading (e.g. ### فصل)
    const headMatch = p.match(/^#{1,6}\s+(.+)$/);
    if (headMatch) {
      parts.push(`<h3 class="passage-h">${renderRichLine(headMatch[1], cleanParas[pIdx], pIdx, inFootnotes)}</h3>`);
      return;
    }
    // Standalone classic Arabic chapter heading like "فصل" or "باب"
    if (!inFootnotes && /^(?:\*\*)?(?:فصل|فصلٌ|باب|بابٌ|مسألة|تتمة|تنبيه|فائدة)(?:\*\*)?$/.test(p)) {
      parts.push(`<h3 class="passage-h">${renderRichLine(p.replace(/\*\*/g, ''), cleanParas[pIdx], pIdx, false)}</h3>`);
      return;
    }
    parts.push(`<p>${renderRichLine(p, cleanParas[pIdx], pIdx, inFootnotes)}</p>`);
  });
  if (openedFnWrap) parts.push('</div>');
  return { html: parts.join(''), toks: out };
}

const GENRE_LABELS = {
  'fiqh-ḥanafī': 'Ḥanafī fiqh',
  'fiqh': 'Fiqh',
  'hadith': 'Ḥadīth',
  'tafsir': 'Tafsīr',
  'ʿaqīda': 'ʿAqīda',
  'sīra': 'Sīra',
  'naḥw-ṣarf': 'Naḥw & Ṣarf',
  'adab-poetry': 'Adab & poetry',
  'other': 'Other',
};
const readingContexts = new Map();
let readingCtxEditing = false;

function activeContextKey() {
  if (curQalam) return `qalam:${curQalam.meta.id}:${curQalam.page}`;
  return curText ? curText.id : (curBook ? `book:${curBook.book.id}:${curBook.page}` : '');
}

function renderReadingContextBar(pageKey = activeContextKey()) {
  const host = $('#reading-ctx-bar');
  if (!host || !pageKey || host.dataset.pageKey !== pageKey) return;
  const ctx = readingContexts.get(pageKey) || null;

  if (readingCtxEditing) {
    const curWork = ctx?.work || '';
    const curGenre = ctx?.genre || 'other';
    const curTopic = ctx?.topic || '';
    const opts = Object.entries(GENRE_LABELS)
      .map(([k, lbl]) => `<option value="${esc(k)}"${k === curGenre ? ' selected' : ''}>${esc(lbl)}</option>`)
      .join('');
    host.innerHTML = `<form class="rc-editor" id="rc-editor-form">
      <label class="rc-wide">Book<input type="text" class="field" id="rc-work" placeholder="Mukhtaṣar al-Qudūrī" value="${esc(curWork)}"></label>
      <label>Subject<select class="field" id="rc-genre">${opts}</select></label>
      <label>Topic<input type="text" class="field" id="rc-topic" placeholder="Ending the prayer" value="${esc(curTopic)}"></label>
      <div class="rc-wide gate-actions"><button type="submit" class="btn primary">Save</button><button type="button" class="btn ghost" data-act="cancel-reading-ctx">Cancel</button></div>
    </form>`;
    const form = $('#rc-editor-form', host);
    if (form) {
      form.onsubmit = e => {
        e.preventDefault();
        const work = ($('#rc-work', form)?.value || '').trim();
        const genre = $('#rc-genre', form)?.value || 'other';
        const topic = ($('#rc-topic', form)?.value || '').trim();
        const prevTerms = ctx?.terms || [];
        const updated = { work, genre, topic, terms: prevTerms, userEdited: true };
        readingContexts.set(pageKey, updated);
        readingCtxEditing = false;
        renderReadingContextBar(pageKey);
        post({ type: 'setReadingContext', textId: pageKey, work, genre, topic, terms: prevTerms });
        toast('Saved');
      };
    }
    $('#rc-work', host)?.focus();
    return;
  }

  const parts = [];
  if (ctx?.work) parts.push(ctx.work);
  if (ctx?.genre && ctx.genre !== 'other') parts.push(GENRE_LABELS[ctx.genre] || ctx.genre);
  if (ctx?.topic) parts.push(ctx.topic);

  host.innerHTML = `<button type="button" class="link rc-link" data-act="edit-reading-ctx" title="The grammar helper uses this to pick the right sense">${parts.length ? `<span>${esc(parts.join(', '))}</span>` : 'Add the book and topic'}${ICON.edit}</button>`;
}

async function loadReadingContext(pageKey) {
  if (!pageKey || !native()) return;
  try {
    const res = await fetch('/api/context?id=' + encodeURIComponent(pageKey), { cache: 'no-store' });
    if (!res.ok) return;
    const ctx = await res.json();
    if (ctx && typeof ctx === 'object') {
      readingContexts.set(pageKey, ctx);
      if (activeContextKey() === pageKey && !readingCtxEditing) renderReadingContextBar(pageKey);
    }
  } catch {}
}

function renderReader(id) {
  const t = db.texts.find(x => x.id === id);
  if (!t) return go('#/desk');
  if (curText?.id !== t.id) resetPageLearningState();
  // A word from another text doesn't belong beside this one.
  if (cur && cur.ctx?.textId !== t.id) { cur = null; inspStack = []; renderInspector(); }
  // With no word chosen, a small window gives its whole width to the text.
  desk.classList.toggle('insp-off', !cur && (!!db.settings.focusMode || matchMedia('(max-width: 1240px)').matches));
  curText = t;
  readingCtxEditing = false;
  t.opened = Date.now();
  t.looked ||= [];
  persist();
  const { html, toks } = tokenize(t.body);
  tokens = toks;
  setTimeout(startPageRead, 0);
  selIndex = -1;
  const uniq = new Set(toks.map(x => norm(x.w)));
  const hasImg = !!t.imageUrl;
  const showImg = hasImg && db.settings.showScanImage !== false;
  const arT = isAr(t.title);
  setBar(esc(t.title), '',
    `<span class="bar-group joined"><button type="button" class="icon-btn" data-act="step-next" title="Next word (←)" aria-label="Next word">${ICON.arrowL}</button><button type="button" class="icon-btn" data-act="step-prev" title="Previous word (→)" aria-label="Previous word">${ICON.arrowR}</button></span>
     ${hasImg ? `<button type="button" class="btn ghost${showImg ? ' on' : ''}" data-act="toggle-scan-img" aria-pressed="${showImg}" title="${showImg ? 'Hide' : 'Show'} the original page">Original</button>` : ''}
     <button type="button" class="icon-btn" data-act="toggle-focus" aria-pressed="${!!db.settings.focusMode}" title="Focus on the text (⌘\\)" aria-label="Focus on the text">${ICON.expand}${ICON.contract}</button>
     <button type="button" class="icon-btn quiet-focus" data-act="edit-text" title="Edit the text" aria-label="Edit the text">${ICON.edit}</button>
     <button type="button" class="icon-btn danger quiet-focus" data-act="delete-text" title="Delete the text" aria-label="Delete the text">${ICON.trash}</button>`, arT);
  view.innerHTML = `<div class="col narrow reader">
    ${pageHead(esc(t.title), '', { ar: arT, extra: `<div class="reading-ctx-bar" id="reading-ctx-bar" data-page-key="${esc(t.id)}"></div>${t.looked.length ? '' : '<p class="read-hint">Click a word to look it up, or step through with <kbd>←</kbd> <kbd>→</kbd></p>'}` })}
    ${showImg ? `<figure class="source-scan"><img src="${esc(t.imageUrl)}" alt="The original page" data-act="zoom-scan-img" title="Enlarge"></figure>` : ''}
    <article class="passage" lang="ar" dir="rtl">${html}</article>
    <div id="page-recall-mount"></div>
    <footer class="page-foot">
      <p class="facts"><span>${plural(toks.length, 'word')}</span><span id="looked-stat"></span><span hidden title="An estimate, from the roots and words you know">About <span id="page-cov-stat"></span> known</span></p>
      <p class="legend" id="legend"></p>
    </footer>
  </div>`;
  $$('.passage .w', view).forEach(el => {
    const tk = tokens[+el.dataset.i];
    tk.el = el;
    if (isKnown(tk.w)) el.classList.add('known');
    else if (isStickyWord(tk.w)) el.classList.add('sticky'); // once saved, the amber line has done its job
  });
  lookedStat(uniq.size);
  // The key explains only marks that are on this page.
  const seen = k => !!$(`.passage .w.${k}`, view);
  $('#legend').innerHTML = [seen('known') && '<span><i class="key known"></i>Saved word</span>', seen('sticky') && '<span><i class="key sticky"></i>Looked up often</span>'].filter(Boolean).join('');
  renderPageRecallStrip();
  renderReadingContextBar(t.id);
  loadReadingContext(t.id);
  // Keep the inspector if the current lookup came from this text.
  if (cur?.ctx?.textId === t.id && cur.ctx.index != null && tokens[cur.ctx.index]) {
    selIndex = cur.ctx.index;
    tokens[selIndex].el.classList.add('on');
  }
  // Notify the native Mac app which page is open so ReadingContextService runs immediately.
  post({ type: 'pageOpened', textId: t.id, body: t.body });
}

let pageUniq = 0; // counted once per page, not per click
function lookedStat(uniq = pageUniq) {
  pageUniq = uniq;
  const el = $('#looked-stat'), n = curText?.looked?.length || 0;
  if (el) el.textContent = n ? `${plural(Math.min(n, uniq), 'word')} looked up` : 'None looked up yet';
  if (n) $('.read-hint', view)?.remove();
}
function selectToken(i, { scroll = false, stepped = false } = {}) {
  if (studyLayered()) $('#toast').hidden = true;
  const tk = tokens[i];
  if (!tk) return;
  if (tokens[selIndex]?.el) tokens[selIndex].el.classList.remove('on');
  selIndex = i;
  tk.el.classList.add('on');
  if (scroll) tk.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (curText) {
    const n = norm(tk.w);
    if (!curText.looked.includes(n)) { curText.looked.push(n); persist(); }
    lookedStat();
  }
  openInspector();
  const bookContext = curQalam ? {
    bookId: curQalam.meta.id,
    titleAr: curQalam.meta.titleAr,
    titleEn: curQalam.meta.titleEn,
    author: curQalam.meta.author,
    discipline: curQalam.meta.discipline,
    chapterHeading: chapterHeadingForPage(curQalam.data, curQalam.page),
    page: curQalam.page,
    tokenIdx: i,
  } : null;
  lookup(tk.w, {
    word: tk.w,
    sentence: tk.sentence,
    surrounding: tk.surrounding,
    occurrence: tk.occurrence || 1,
    textId: curQalam
      ? `qalam:${curQalam.meta.id}:${curQalam.page}`
      : (curText ? curText.id : (curBook ? `book:${curBook.book.id}:${curBook.page}` : undefined)),
    index: i,
    stepped,
    bookContext,
  });
}

// ---------- Qalam Curriculum Library & Reader ----------
let curQalam = null; // { meta, data, page, pageText, tocOpen }
let qalamRenderToken = 0;
let qalamCatFilter = 'all';
let qalamQuery = '';

function renderQalamLibrary() {
  curText = null; curBook = null; curQalam = null;
  setBar('Qalam curriculum', `${QALAM_BOOKS.length} texts`);
  const progressMap = getAllQalamProgress();
  const discList = Object.values(DISCIPLINE_PROFILES);

  const qLower = qalamQuery.trim().toLowerCase();
  const qNorm = norm(qalamQuery.trim());
  const filtered = QALAM_BOOKS.filter(b => {
    if (qalamCatFilter !== 'all' && b.discipline !== qalamCatFilter) return false;
    if (!qLower) return true;
    return b.titleEn.toLowerCase().includes(qLower)
      || b.author.toLowerCase().includes(qLower)
      || norm(b.titleAr).includes(qNorm)
      || b.id.includes(qLower);
  });

  const catsHtml = `<button type="button" class="qalam-cat-btn" data-act="qalam-cat" data-cat="all" aria-pressed="${qalamCatFilter === 'all'}">All (${QALAM_BOOKS.length})</button>` +
    discList.map(d => {
      const cnt = QALAM_BOOKS.filter(b => b.discipline === d.id).length;
      return `<button type="button" class="qalam-cat-btn" data-act="qalam-cat" data-cat="${esc(d.id)}" aria-pressed="${qalamCatFilter === d.id}">${esc(d.label)} (${cnt})</button>`;
    }).join('');

  const cardsHtml = filtered.map(b => {
    const disc = getDisciplineProfile(b.discipline);
    const prog = progressMap[b.id];
    const pct = prog ? Math.max(2, Math.min(100, Math.round((prog.page / Math.max(1, prog.pageCount)) * 100))) : 0;
    const isExt = b.source === 'external';
    const sharhLinks = (b.sharhIds || [])
      .map(sid => getQalamBookMeta(sid))
      .filter(Boolean)
      .map(sb => `<a class="qalam-sharh-chip" href="#/qalam/${encodeURIComponent(sb.id)}" title="Open companion text: ${esc(sb.titleEn)}">${esc(sb.titleEn)}</a>`)
      .join('');
    const cardAttrs = isExt
      ? `data-ext-url="${esc(b.externalUrl)}"`
      : `data-go="#/qalam/${encodeURIComponent(b.id)}${prog ? `/${prog.page}` : ''}"`;
    return `<article class="qalam-card" ${cardAttrs} tabindex="0" data-qalam-id="${esc(b.id)}">
      <div class="qalam-card-top">
        <span class="qalam-disc-badge">${esc(disc.label)} · <span lang="ar">${esc(disc.ar)}</span></span>
        <span class="qalam-src-badge" data-dl-badge="${esc(b.id)}">${isExt ? 'External ↗' : esc(b.source)}</span>
      </div>
      <h3 class="qalam-ar-title" lang="ar" dir="rtl">${esc(b.titleAr)}</h3>
      <div class="qalam-en-title">${esc(b.titleEn)}</div>
      <div class="qalam-author">${esc(b.author)}</div>
      ${prog ? `<div class="qalam-prog-row"><span>Page ${prog.page} of ${prog.pageCount}</span><span class="track"><i style="width:${pct}%"></i></span></div>` : ''}
      ${sharhLinks ? `<div class="qalam-sharh-row"><span class="muted">Companion:</span>${sharhLinks}</div>` : ''}
      <div class="qalam-card-foot">
        ${isExt
          ? `<a class="btn sm" href="${esc(b.externalUrl)}" target="_blank" rel="noopener noreferrer">Open on Ketabonline ↗</a>`
          : `<a class="btn sm primary" href="#/qalam/${encodeURIComponent(b.id)}${prog ? `/${prog.page}` : ''}">${prog ? `Continue (p. ${prog.page})` : 'Open'}</a>`}
      </div>
    </article>`;
  }).join('');

  view.innerHTML = `<div class="col">
    ${pageHead('Qalam curriculum', `${QALAM_BOOKS.length} classical texts cached offline on first open`)}
    <div class="qalam-controls">
      <div class="qalam-search-row">${searchHtml('qalam-search', 'Filter by Arabic title, English title, or author', qalamQuery)}</div>
      <div class="qalam-cats">${catsHtml}</div>
    </div>
    ${filtered.length ? `<div class="qalam-grid">${cardsHtml}</div>` : `<p class="none">No Qalam text matches “${esc(qalamQuery)}”.</p>`}
    <details class="qalam-pdf-note">
      <summary>PDF-only &amp; Urdu-print texts (${PDF_ONLY_QALAM_TITLES.length} titles · import in Books)</summary>
      <p style="margin-top:6px">These curriculum editions are print PDFs without an open text transcript yet. Import your PDF in <a class="link" href="#/books">Books</a> and scan pages on demand:</p>
      <ul>${PDF_ONLY_QALAM_TITLES.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
    </details>
  </div>`;

  const sInp = $('#qalam-search');
  if (sInp) {
    sInp.oninput = () => {
      qalamQuery = sInp.value;
      const pos = sInp.selectionStart;
      renderQalamLibrary();
      const again = $('#qalam-search');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} }
    };
  }
  $$('.qalam-card[data-ext-url]', view).forEach(el => {
    el.addEventListener('click', e => {
      if (e.target.closest('a')) return;
      window.open(el.dataset.extUrl, '_blank', 'noopener,noreferrer');
    });
  });
  filtered.forEach(b => {
    if (b.source === 'external') return;
    isBookDownloaded(b.id).then(dl => {
      if (!dl) return;
      const badge = view.querySelector(`[data-dl-badge="${CSS.escape(b.id)}"]`);
      if (badge) { badge.textContent = 'Offline ✓'; badge.classList.add('dl'); }
    }).catch(() => {});
  });
}

async function renderQalamReader(arg) {
  const myTok = ++qalamRenderToken;
  curText = null; curBook = null;
  const parts = String(arg || '').split('/');
  const bookId = parts[0];
  const reqPage = parseInt(parts[1] || '0', 10);
  const meta = getQalamBookMeta(bookId);
  if (!meta) return go('#/qalam');

  if (meta.source === 'external') {
    setBar(esc(meta.titleAr), esc(meta.titleEn), `<button type="button" class="btn ghost sm" data-go="#/qalam">${ICON.back}<span class="lbl">Qalam</span></button>`, true);
    view.innerHTML = `<div class="col">${emptyState(ICON.book, meta.titleEn, `${meta.author} — hosted externally on Ketabonline.`, `<a class="btn primary" href="${esc(meta.externalUrl)}" target="_blank" rel="noopener noreferrer">Open on Ketabonline ↗</a><a class="btn" href="#/qalam">Back to Qalam</a>`)}</div>`;
    return;
  }

  const prevSame = curQalam && curQalam.meta.id === meta.id;
  if (!prevSame) {
    resetPageLearningState();
    cur = null; inspStack = []; renderInspector(); renderGrammarTray();
  }
  setBar(esc(meta.titleAr), esc(meta.titleEn), `<button type="button" class="btn ghost sm" data-go="#/qalam">${ICON.back}<span class="lbl">Qalam</span></button>`, true);

  let bookData = prevSame ? curQalam.data : null;
  if (!bookData) {
    view.innerHTML = `<div class="col"><div class="qalam-loading">
      <div class="big-ar" lang="ar">${esc(meta.titleAr)}</div>
      <h2 class="page-title">${esc(meta.titleEn)}</h2>
      <p class="muted" id="qalam-load-msg">Loading ${esc(meta.titleEn)}…</p>
    </div></div>`;
    try {
      bookData = await loadQalamBook(meta.id, msg => {
        if (myTok !== qalamRenderToken) return;
        const mEl = $('#qalam-load-msg');
        if (mEl) mEl.textContent = msg;
      });
    } catch (err) {
      if (myTok !== qalamRenderToken) return;
      view.innerHTML = `<div class="col">${emptyState(ICON.warn, `Couldn’t load ${meta.titleEn}`, String(err?.message || err), `<button type="button" class="btn primary" onclick="location.reload()">Try again</button><a class="btn" href="#/qalam">Back to Qalam</a>`)}</div>`;
      return;
    }
  }
  if (myTok !== qalamRenderToken) return;

  const saved = getQalamProgress(meta.id);
  const page = Math.max(1, Math.min(bookData.pageCount, reqPage || saved?.page || 1));
  if (prevSame && curQalam.page !== page) {
    resetPageLearningState();
    cur = null; inspStack = []; renderInspector(); renderGrammarTray();
  }
  const pageObj = bookData.pages[page - 1] || { idx: page, vol: 1, printPage: page, text: '' };
  const pageText = pageObj.text || '';
  const chapter = chapterHeadingForPage(bookData, page);

  curQalam = {
    meta,
    data: bookData,
    page,
    pageText,
    tocOpen: prevSame ? curQalam.tocOpen : false,
  };
  saveQalamProgress(meta.id, page, bookData.pageCount);
  view.scrollTop = 0;

  const disc = getDisciplineProfile(meta.discipline);
  const volTag = (pageObj.vol && bookData.volumes > 1) ? `Vol. ${pageObj.vol} · p. ${pageObj.printPage}` : `Page ${page} of ${bookData.pageCount}`;
  setBar(esc(meta.titleAr), `${esc(disc.label)} · ${volTag}`, `<button type="button" class="btn ghost sm" data-go="#/qalam">${ICON.back}<span class="lbl">Qalam</span></button>`, true);

  const sharhBar = (meta.sharhIds || []).map(sid => getQalamBookMeta(sid)).filter(Boolean);
  const toc = bookData.toc || [];
  const { html, toks } = tokenize(pageText || '(Blank page in edition)');
  tokens = toks;
  selIndex = -1;

  const topNav = `<div class="qalam-reader-bar">
    <div class="qalam-pager-grp">
      <button type="button" class="icon-btn sm" data-act="qalam-next" ${page >= bookData.pageCount ? 'disabled' : ''} title="Next page (])" aria-label="Next page">${ICON.back}</button>
      <input type="number" inputmode="numeric" id="qalam-page-input" class="qalam-page-inp" min="1" max="${bookData.pageCount}" value="${page}" aria-label="Page number">
      <span class="muted small">of ${bookData.pageCount}</span>
      <button type="button" class="icon-btn sm" data-act="qalam-prev" ${page <= 1 ? 'disabled' : ''} title="Previous page ([)" aria-label="Previous page">${ICON.next}</button>
    </div>
    <div class="qalam-tools-grp">
      ${toc.length ? `<button type="button" class="btn sm ghost" data-act="toggle-qalam-toc" aria-pressed="${curQalam.tocOpen}">${ICON.toc}<span>${curQalam.tocOpen ? 'Close contents' : 'Contents'}</span></button>` : ''}
      ${sharhBar.map(sb => `<a class="btn sm ghost" href="#/qalam/${encodeURIComponent(sb.id)}" title="Open companion: ${esc(sb.titleEn)}">${esc(sb.titleEn)}</a>`).join('')}
      <button type="button" class="icon-btn sm" data-act="toggle-focus" aria-pressed="${!!db.settings.focusMode}" title="Focus on the page (⌘\\)" aria-label="Focus on the page">${ICON.expand}${ICON.contract}</button>
    </div>
  </div>
  ${curQalam.tocOpen && toc.length ? `<div class="qalam-toc-panel">
    <ul class="pdf-toc-list">${toc.map(it => `<li style="--d:${Math.min(3, it.depth || 0)}"><a href="#/qalam/${encodeURIComponent(meta.id)}/${it.page}"${it.page === page ? ' aria-current="page"' : ''}${isAr(it.title) ? ' lang="ar" dir="rtl"' : ''}><span class="toc-t">${esc(it.title)}</span><span class="toc-p">${it.page}</span></a></li>`).join('')}</ul>
  </div>` : ''}`;

  const footNav = `<div class="qalam-foot-pager">
    <button type="button" class="btn" data-act="qalam-next" ${page >= bookData.pageCount ? 'disabled' : ''}>${ICON.back}<span>Next page</span></button>
    <span class="muted small">${page} / ${bookData.pageCount}</span>
    <button type="button" class="btn" data-act="qalam-prev" ${page <= 1 ? 'disabled' : ''}><span>Previous page</span>${ICON.next}</button>
  </div>`;

  view.innerHTML = `${topNav}<div class="col narrow reader">
    ${chapter ? `<div class="qalam-chap-bar" lang="ar" dir="rtl">${esc(chapter)}</div>` : ''}
    <div class="passage" lang="ar" dir="rtl">${html}</div>
    <footer class="page-foot">
      <dl class="facts">
        <div><dt>Words</dt><dd>${tokens.length}</dd></div>
        <div title="Share of words here you read without clicking"><dt>Read without help</dt><dd id="page-indep-stat">100%</dd></div>
        <div hidden title="Estimate of words here you already know"><dt>Already known</dt><dd id="page-cov-stat"></dd></div>
      </dl>
      <p class="legend" id="legend"></p>
    </footer>
    ${footNav}
  </div>`;

  const pageInp = $('#qalam-page-input');
  if (pageInp) {
    pageInp.onchange = () => {
      const target = Math.max(1, Math.min(bookData.pageCount, parseInt(pageInp.value || '1', 10) || 1));
      if (target !== page) go(`#/qalam/${encodeURIComponent(meta.id)}/${target}`);
    };
    pageInp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pageInp.blur(); pageInp.onchange(); } };
  }

  $$('.passage .w', view).forEach(el => {
    const tk = tokens[+el.dataset.i];
    if (!tk) return;
    tk.el = el;
    if (isKnown(tk.w)) el.classList.add('known');
    else if (isStickyWord(tk.w)) el.classList.add('sticky');
  });
  const seen = k => !!$(`.passage .w.${k}`, view);
  const leg = $('#legend');
  if (leg) leg.innerHTML = [seen('known') && '<span><i class="key known"></i>Saved word</span>', seen('sticky') && '<span><i class="key sticky"></i>Looked up often</span>'].filter(Boolean).join('');
  updatePageIndependenceUI();
  setTimeout(startPageRead, 0);
}

// ---------- PDF Books Library & Interactive Clickable-Overlay Reader ----------
let pdfBooks = [];
let curBook = null;   // { book, page, overlay, outline, tocOpen, verifying, zoom }
let bookRenderToken = 0;

async function refreshBooks() {
  if (!native()) {
    try { pdfBooks = await listLocalPdfBooks(); } catch { pdfBooks = []; }
    const bc = $('#books-count');
    if (bc) { bc.hidden = !pdfBooks.length; bc.textContent = pdfBooks.length; }
    return pdfBooks;
  }
  try {
    const res = await fetch('/api/books', { cache: 'no-store' });
    if (res.ok) pdfBooks = await res.json();
  } catch { /* non-native web preview */ }
  const bc = $('#books-count');
  if (bc) { bc.hidden = !pdfBooks.length; bc.textContent = pdfBooks.length; }
  return pdfBooks;
}

const PDF_FILTERS = [
  { id: 'original', label: 'Scan' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'night', label: 'Night' },
];
function currentPdfFilter() {
  // Until you pick a page colour, the page follows the app: a white scan is glaring in the dark.
  const t = document.documentElement.dataset.theme;
  const dark = t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches);
  const f = db.settings.pdfFilter || (dark ? 'night' : t === 'sepia' ? 'sepia' : 'original');
  return PDF_FILTERS.some(x => x.id === f) ? f : 'original';
}
const PDF_W = 760;
// "Page" shows the whole sheet, "Width" fills the window; both follow the window as it changes.
function fitZoom() {
  const fit = db.settings.pdfFit, stage = $('.pdf-stage', view), img = $('.pdf-img', view);
  if (!fit || !stage || !img?.naturalWidth) return 0;
  const edge = [...$$('.pdf-edge-btn', stage)].reduce((n, b) => n + (b.offsetWidth ? b.offsetWidth + 8 : 0), 0);
  const w = stage.clientWidth - 24 - edge, h = (stage.clientHeight - 48) * (img.naturalWidth / img.naturalHeight);
  return Math.max(40, Math.min(240, Math.floor((fit === 'width' ? w : Math.min(w, h)) / PDF_W * 100)));
}
function currentPdfZoom() {
  const fit = fitZoom();
  if (fit) return fit;
  const z = Number(db.settings.pdfZoom);
  return (z >= 60 && z <= 240) ? z : 100;
}
function applyPdfSheetAppearance() {
  const sheet = $('.pdf-sheet', view);
  if (!sheet) return;
  const f = currentPdfFilter();
  sheet.classList.remove('pdf-filter-sepia', 'pdf-filter-night');
  if (f === 'sepia') sheet.classList.add('pdf-filter-sepia');
  else if (f === 'night') sheet.classList.add('pdf-filter-night');
  const z = currentPdfZoom();
  const px = Math.round(PDF_W * z / 100);
  const stage = $('.pdf-stage', view);
  const fromRight = stage ? stage.scrollWidth - stage.clientWidth - stage.scrollLeft : 0;
  if (stage) stage.classList.toggle('pdf-zoomed', z > 100);
  if (z > 100) {
    sheet.style.width = `${px}px`;
    sheet.style.maxWidth = 'none';
    sheet.style.flex = 'none';
  } else {
    sheet.style.width = '100%';
    sheet.style.maxWidth = `min(100%, ${px}px)`;
    sheet.style.flex = `0 1 ${px}px`;
  }
  if (stage) stage.scrollLeft = stage.scrollWidth - stage.clientWidth - fromRight; // Arabic lines begin at the right, so that edge holds still
  const foot = $('.pdf-foot-bar', view);
  $$('[data-act="pdf-fit"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === (db.settings.pdfFit || ''))));
  $$('[data-act="pdf-filter"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === f)));
  const zl = $('#pdf-zoom-lbl');
  if (zl) zl.textContent = `${z}%`;
}

// A page wider than the window opens at its right edge, where Arabic lines begin.
const toLineStart = () => { const st = $('.pdf-stage', view); if (st) st.scrollLeft = st.scrollWidth; };

const booksUi = { renaming: '' };

function commitBookRename(bookId, newTitle) {
  const trimmed = String(newTitle || '').trim().slice(0, 140);
  const b = pdfBooks.find(x => x.id === bookId);
  if (!b || !trimmed || trimmed === b.title) return false;
  b.title = trimmed;
  if (curBook && curBook.book.id === bookId) {
    curBook.book.title = trimmed;
  }
  post({ type: 'renameBook', bookId, title: trimmed });
  toast('Book renamed');
  return true;
}

function renderBookBarCrumbs() {
  if (!curBook) return;
  const book = curBook.book;
  const crumbs = $('#crumbs');
  if (!crumbs) return;
  if (curBook.renaming) {
    crumbs.innerHTML = `<input type="text" class="field book-bar-rename" id="book-bar-rename" value="${esc(book.title)}" dir="auto" maxlength="140" aria-label="Rename book">`;
    const rn = $('#book-bar-rename');
    if (rn) {
      rn.focus();
      rn.select();
      let handled = false;
      const done = save => {
        if (handled || !curBook || !curBook.renaming) return;
        handled = true;
        curBook.renaming = false;
        if (save) commitBookRename(book.id, rn.value);
        renderBookBarCrumbs();
      };
      rn.onkeydown = e => {
        if (e.key === 'Enter') { e.preventDefault(); done(true); }
        else if (e.key === 'Escape') { e.preventDefault(); done(false); }
      };
      rn.onblur = () => done(true);
    }
    return;
  }
  const ar = isAr(book.title);
  crumbs.innerHTML = `<h1${ar ? ' lang="ar"' : ''}>${esc(book.title)}</h1><button type="button" class="icon-btn sm book-bar-edit" data-act="rename-cur-book" title="Rename book" aria-label="Rename ${esc(book.title)}">${ICON.edit}</button>`;
}

// A stand-in cover carries the short name, since the whole title is printed right beside it: "مختصر القدوري في الفقه…" → "مختصر القدوري".
const shortTitle = t => { const s = String(t || '').split(/\s+(?:في|على|من|إلى|شرح)\s+|\s*[:(—–-]\s+|\s*[(:]/)[0].trim(); return s.split(/\s+/).length > 1 ? s.split(/\s+/).slice(0, 4).join(' ') : t; };
const bookCoverHtml = b => `<span class="book-cover">${b.coverDataUrl ? `<img src="${esc(b.coverDataUrl)}" alt="" loading="lazy">` : (b.hasCover ? `<img src="/api/books/${encodeURIComponent(b.id)}/cover" alt="" loading="lazy">` : `<span class="book-blank"><span${isAr(b.title) ? ' lang="ar"' : ''}>${esc(shortTitle(b.title))}</span></span>`)}</span>`;

async function renderBooks() {
  curText = null;
  curBook = null;
  const importBtn = `<button type="button" class="btn primary" data-act="import-book" title="Import a PDF (⌘O)">${ICON.plus}<span class="lbl">Import PDF</span></button>`;
  setBar('Books', '', importBtn);
  await refreshBooks();
  if (route().name !== 'books') return;
  if (!pdfBooks.length) {
    setBar('Books');
    view.innerHTML = `<div class="col">${pageHead('Books')}${emptyState(ICON.book, 'No books yet', 'Import an Arabic PDF and every word on its pages becomes clickable. You can also drop one anywhere on this window.', `<button type="button" class="btn primary" data-act="import-book">Import PDF <kbd>⌘O</kbd></button>`)}</div>`;
    return;
  }
  view.innerHTML = `<div class="col">${pageHead('Books', plural(pdfBooks.length, 'book'))}<div class="book-grid">${pdfBooks.map(b => {
    const page = b.lastPage || 1, pct = Math.min(100, Math.round((page / Math.max(1, b.pageCount)) * 100));
    const v = (b.verifiedPages || []).length, ar = isAr(b.title);
    return `<article class="book-card" data-go="#/book/${encodeURIComponent(b.id)}/${page}" tabindex="0" role="link" aria-label="${esc(b.title)}, page ${page} of ${b.pageCount}">
      <div class="book-top">${bookCoverHtml(b)}
      <div class="row-acts book-actions">
        <button type="button" class="icon-btn sm" data-act="rename-book" data-id="${esc(b.id)}" title="Rename${v ? ` (${plural(v, 'page')} verified)` : ''}" aria-label="Rename ${esc(b.title)}">${ICON.edit}</button>
        <button type="button" class="icon-btn sm danger" data-act="delete-book" data-id="${esc(b.id)}" title="Remove from library" aria-label="Remove ${esc(b.title)}">${ICON.trash}</button>
      </div></div>
      <span class="track" aria-hidden="true"><i style="width:${page > 1 ? Math.max(2, pct) : 0}%"></i></span>
      <p class="book-meta">${page > 1 ? `Page ${page} of ${b.pageCount}` : plural(b.pageCount, 'page')}${b.lastOpenedAt ? `, ${ago(b.lastOpenedAt)}` : ''}</p>
      ${booksUi.renaming === b.id
    ? `<input type="text" class="field book-rename-input" id="bk-rename" value="${esc(b.title)}" dir="auto" maxlength="140" aria-label="Book title">`
    : `<h3 class="book-title"${ar ? ' lang="ar"' : ''} title="${esc(b.title)}">${esc(b.title)}</h3>`}
    </article>`;
  }).join('')}</div></div>`;

  const rn = $('#bk-rename');
  if (rn) {
    rn.focus();
    rn.select();
    let handled = false;
    const done = save => {
      if (handled || !booksUi.renaming) return;
      handled = true;
      const bid = booksUi.renaming;
      booksUi.renaming = '';
      if (save) commitBookRename(bid, rn.value);
      renderBooks();
    };
    rn.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); done(true); }
      else if (e.key === 'Escape') { e.preventDefault(); done(false); }
    };
    rn.onblur = () => done(true);
  }
}

async function renderBookReader(arg) {
  const myToken = ++bookRenderToken;
  curText = null;
  const parts = String(arg || '').split('/');
  const bookId = parts[0];
  let reqPage = parseInt(parts[1] || '0', 10);

  if (!pdfBooks.length) await refreshBooks();
  const book = pdfBooks.find(b => b.id === bookId);
  if (!book) return go('#/books');
  if (!reqPage || reqPage < 1) reqPage = book.lastPage || 1;
  reqPage = Math.max(1, Math.min(book.pageCount, reqPage));

  const prevSameBook = curBook && curBook.book.id === book.id;
  if (!prevSameBook || curBook.page !== reqPage) resetPageLearningState();
  const outline = prevSameBook ? curBook.outline : null;
  const tocOpen = prevSameBook ? curBook.tocOpen : false;

  curBook = { book, page: reqPage, overlay: null, outline, tocOpen, verifying: false, renaming: false };
  book.lastPage = reqPage;
  book.lastOpenedAt = Date.now();
  post({ type: 'bookProgress', bookId: book.id, page: reqPage });

  // Open each book page as a calm reading canvas until the user taps a word
  desk.classList.remove('book-insp-open');
  cur = null;
  if (grammarTray) { grammarTray.hidden = true; grammarTray.innerHTML = ''; }
  tokens = [];
  selIndex = -1;

  const isVerifiedAlready = (book.verifiedPages || []).includes(reqPage);
  const readPct = Math.max(1, Math.min(100, Math.round((reqPage / Math.max(1, book.pageCount)) * 100)));
  // These are Arabic books: the next page is to the left.
  const nextBtn = cls => `<button type="button" class="${cls}" data-act="pdf-next" ${reqPage >= book.pageCount ? 'disabled' : ''} title="Next page (])" aria-label="Next page">${ICON.back}</button>`;
  const prevBtn = cls => `<button type="button" class="${cls}" data-act="pdf-prev" ${reqPage <= 1 ? 'disabled' : ''} title="Previous page ([)" aria-label="Previous page">${ICON.next}</button>`;

  setBar(
    esc(book.title),
    '',
    `<span class="bar-group pager">${nextBtn('icon-btn')}
       <input type="number" id="pdf-page-input" class="field pdf-page-inp" min="1" max="${book.pageCount}" value="${reqPage}" aria-label="Page number"><span class="muted num">of ${book.pageCount}</span>
       ${prevBtn('icon-btn')}</span>
     <button type="button" class="icon-btn" id="pdf-toc-btn" data-act="toggle-pdf-toc" title="Contents" aria-label="Contents" aria-pressed="${!!tocOpen}" ${outline && outline.length ? '' : 'hidden'}>${ICON.toc}</button>
     <span class="menu-wrap"><button type="button" class="btn ghost" data-act="pdf-view" aria-haspopup="true" aria-expanded="false" title="Size, page colour and word check">View ${ICON.chevDown}</button>
       <div class="menu" id="pdf-view-menu" hidden role="group" aria-label="Page view">
         <div class="menu-row"><span>Size</span><span class="bar-group">
           <button type="button" class="icon-btn sm" data-act="pdf-zoom-out" title="Smaller page" aria-label="Smaller page">${ICON.zoomOut}</button>
           <button type="button" id="pdf-zoom-lbl" class="pdf-zoom-lbl num" data-act="pdf-zoom-reset" title="Back to 100%">${currentPdfZoom()}%</button>
           <button type="button" class="icon-btn sm" data-act="pdf-zoom-in" title="Larger page" aria-label="Larger page">${ICON.zoomIn}</button></span></div>
         <div class="menu-row"><span>Fit</span><div class="seg" role="group" aria-label="Fit the page to the window"><button type="button" data-act="pdf-fit" data-v="page">Whole page</button><button type="button" data-act="pdf-fit" data-v="width">Width</button></div></div>
         <div class="menu-row"><span>Page colour</span><div class="seg" role="group" aria-label="Page colour">${PDF_FILTERS.map(f => `<button type="button" data-act="pdf-filter" data-v="${f.id}">${f.label}</button>`).join('')}</div></div>
         <div class="menu-row"><span>Lines under words</span><span class="legend"><span><i class="key known"></i>Saved word</span><span><i class="key sticky"></i>Looked up often</span></span></div>
         <div class="menu-row menu-foot"><span>Misread words<small>Reads the page again with the on-device model</small></span>${verifyBtnHtml(isVerifiedAlready)}</div>
       </div></span>
     <button type="button" class="icon-btn" data-act="toggle-focus" aria-pressed="${!!db.settings.focusMode}" title="Focus on the page (⌘\\)" aria-label="Focus on the page">${ICON.expand}${ICON.contract}</button>`,
    isAr(book.title)
  );
  renderBookBarCrumbs();

  const bookCtxKey = `book:${book.id}:${reqPage}`;
  readingCtxEditing = false;

  if (!native()) {
    updateLocalPdfProgress(book.id, reqPage).catch(() => {});
    const cached = await getCachedPageText(book.id, reqPage).catch(() => null);
    if (myToken !== bookRenderToken) return;
    curBook.pageText = cached?.text || '';
    const hasText = !!curBook.pageText;

    view.innerHTML = `<div class="pdf-reader-shell${tocOpen ? ' toc-open' : ''}">
      <aside class="pdf-toc" id="pdf-toc" aria-label="Contents" ${tocOpen ? '' : 'hidden'}></aside>
      <div class="pdf-stage">
        <div class="web-pdf-box">
          <div class="toolbar">
            <button type="button" class="btn primary sm" id="web-scan-page-btn" data-act="verify-book-page">${hasText ? 'Re-scan page' : 'Scan page with Haiku 5.5 (~3s)'}</button>
          </div>
          ${hasText ? `<article class="col narrow" style="width:100%"><div class="passage" lang="ar" dir="rtl">${tokenize(curBook.pageText).html}</div></article>` : '<div class="pdf-sheet"><canvas id="web-pdf-canvas" class="web-pdf-canvas"></canvas></div>'}
        </div>
        <div class="pdf-foot-bar">
          <div id="page-recall-mount"></div>
          <footer class="page-foot">
            <dl class="facts"><div><dt>Through the book</dt><dd>${readPct}%</dd></div></dl>
            <p class="legend" id="pdf-legend"></p>
          </footer>
        </div>
      </div>
    </div>`;

    const pageInp = $('#pdf-page-input');
    if (pageInp) {
      pageInp.onchange = () => {
        const target = Math.max(1, Math.min(book.pageCount, parseInt(pageInp.value || '1', 10) || 1));
        if (target !== reqPage) go(`#/book/${encodeURIComponent(book.id)}/${target}`);
      };
      pageInp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pageInp.blur(); pageInp.onchange(); } };
    }
    applyPdfSheetAppearance();
    if (hasText) {
      const tokRes = tokenize(curBook.pageText);
      tokens = tokRes.toks;
      $$('.passage .w', view).forEach(el => {
        const tk = tokens[+el.dataset.i];
        if (!tk) return;
        tk.el = el;
        if (isKnown(tk.w)) el.classList.add('known');
      });
    } else {
      const canvas = $('#web-pdf-canvas');
      if (canvas) renderPdfPageToCanvas(book.id, reqPage, canvas).catch(err => toast('PDF render error: ' + (err?.message || err)));
    }
    if (!outline) {
      getLocalPdfOutline(book.id).then(list => {
        if (myToken !== bookRenderToken || !curBook || curBook.book.id !== book.id) return;
        curBook.outline = list;
        const btn = $('#pdf-toc-btn');
        if (btn) btn.hidden = !list.length;
        renderPdfToc();
      }).catch(() => {});
    } else {
      renderPdfToc();
    }
    return;
  }

  const imgSrc = `/api/books/${encodeURIComponent(book.id)}/page/${reqPage}/image`;
  view.innerHTML = `<div class="pdf-reader-shell${tocOpen ? ' toc-open' : ''}">
    <aside class="pdf-toc" id="pdf-toc" aria-label="Contents" ${tocOpen ? '' : 'hidden'}></aside>
    <div class="pdf-stage">
      ${localStorage.getItem('qamus.bookHint') ? '' : '<p class="pdf-hint">Click a word to look it up</p>'}
      <div class="pdf-sheet-row">
        ${nextBtn('pdf-edge-btn')}
        <div class="pdf-sheet">
          <img class="pdf-img" src="${imgSrc}" alt="Page ${reqPage}">
          <div class="pdf-overlay" id="pdf-overlay"><div class="pdf-overlay-loading" role="status">Finding the words on this page</div></div>
        </div>
        ${prevBtn('pdf-edge-btn')}
      </div>
      <div class="pdf-foot-bar">
        <div id="page-recall-mount"></div>
        <footer class="page-foot">
          <dl class="facts">
            <div><dt>Through the book</dt><dd>${readPct}%</dd></div>
            <div title="Share of the different words here you read without clicking"><dt>Read without help</dt><dd id="page-indep-stat">100%</dd></div>
            <div hidden title="Estimate of the words here you already know"><dt>Already known</dt><dd id="page-cov-stat"></dd></div>
          </dl>
          <div class="reading-ctx-bar" id="reading-ctx-bar" data-page-key="${esc(bookCtxKey)}"></div>
          <p class="legend" id="pdf-legend"></p>
        </footer>
        <div id="next-preview-mount"></div>
      </div>
    </div>
  </div>`;

  // Page jump
  const pageInp = $('#pdf-page-input');
  if (pageInp) {
    pageInp.onchange = () => {
      const target = Math.max(1, Math.min(book.pageCount, parseInt(pageInp.value || '1', 10) || 1));
      if (target !== reqPage) go(`#/book/${encodeURIComponent(book.id)}/${target}`);
    };
    pageInp.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); pageInp.blur(); pageInp.onchange(); }
    };
  }
  applyPdfSheetAppearance();
  $('.pdf-img', view).onload = () => { if (db.settings.pdfFit) applyPdfSheetAppearance(); toLineStart(); };
  toLineStart();
  renderReadingContextBar(bookCtxKey);
  loadReadingContext(bookCtxKey);

  // Fetch outline once per book
  if (!outline) {
    fetch(`/api/books/${encodeURIComponent(book.id)}/outline`)
      .then(r => (r.ok ? r.json() : []))
      .then(list => {
        if (myToken !== bookRenderToken || !curBook || curBook.book.id !== book.id) return;
        curBook.outline = list;
        const btn = $('#pdf-toc-btn');
        if (btn) btn.hidden = !list.length;
        renderPdfToc();
      })
      .catch(() => {});
  } else {
    renderPdfToc();
  }

  // Fetch instant Tier 1 (0.16s Apple Vision) or cached Tier 2 (Gemma 4) word overlay
  try {
    const res = await fetch(`/api/books/${encodeURIComponent(book.id)}/page/${reqPage}/overlay`, { cache: 'no-store' });
    if (myToken !== bookRenderToken || !curBook || curBook.book.id !== book.id || curBook.page !== reqPage) return;
    if (!res.ok) throw new Error('Overlay unavailable');
    const overlay = await res.json();
    applyBookOverlay(overlay);
  } catch {
    if (myToken !== bookRenderToken) return;
    const ov = $('#pdf-overlay');
    if (ov) ov.innerHTML = '';
  }
}

const verifyBtnHtml = done => `<button type="button" class="btn sm" id="pdf-verify-btn" data-act="verify-book-page" title="${done ? 'The words on this page were double-checked. Click to check again (V)' : 'Read this page again with the on-device model to fix misread words (V)'}">${done ? ICON.check : ''}<span class="lbl">${done ? 'Checked' : 'Check words'}</span></button>`;

function renderPdfToc() {
  const el = $('#pdf-toc');
  if (!el || !curBook) return;
  const list = curBook.outline || [];
  if (!list.length) { el.innerHTML = '<p class="muted small pdf-toc-none">This PDF has no table of contents.</p>'; return; }
  el.innerHTML = `<div class="pdf-toc-head"><span>Contents</span><button type="button" class="icon-btn sm" data-act="toggle-pdf-toc" aria-label="Close contents">${ICON.close}</button></div>
    <ul class="pdf-toc-list">${list.map(it => {
      const active = it.page === curBook.page ? ' aria-current="page"' : '';
      return `<li style="--d:${Math.min(3, it.depth || 0)}"><a href="#/book/${encodeURIComponent(curBook.book.id)}/${it.page}"${active}${isAr(it.title) ? ' lang="ar" dir="rtl"' : ''}>
        <span class="toc-t">${esc(it.title)}</span><span class="toc-p">${it.page}</span>
      </a></li>`;
    }).join('')}</ul>`;
}

function applyBookOverlay(overlay, { fromVerify = false } = {}) {
  if (!curBook || overlay.bookId !== curBook.book.id || overlay.page !== curBook.page) return;
  curBook.overlay = overlay;
  curBook.verifying = false;

  const vBtn = $('#pdf-verify-btn');
  if (vBtn) {
    vBtn.outerHTML = verifyBtnHtml(!!overlay.verified);
  }

  const ovEl = $('#pdf-overlay');
  if (!ovEl) return;

  const prevIdx = selIndex;
  const prevTok = (prevIdx >= 0 && tokens[prevIdx]) ? tokens[prevIdx] : null;
  tokens = (overlay.tokens || []).map(t => ({ ...t }));
  setTimeout(startPageRead, 0);
  ovEl.innerHTML = tokens.map(t => {
    const cls = ['pdf-word', isKnown(t.w) ? 'known' : isStickyWord(t.w) ? 'sticky' : ''].filter(Boolean).join(' ');
    const st = `left:${(t.x * 100).toFixed(3)}%;top:${(t.y * 100).toFixed(3)}%;width:${(t.width * 100).toFixed(3)}%;height:${(t.height * 100).toFixed(3)}%`;
    return `<button type="button" class="${cls}" data-i="${t.i}" style="${st}" title="${esc(t.w)}" aria-label="${esc(t.w)}"></button>`;
  }).join('');
  updatePageIndependenceUI();

  $('#pdf-legend').innerHTML = $('.pdf-word.known', ovEl) ? '<span><i class="key known"></i>Saved word</span>' : '';
  $$('.pdf-word', ovEl).forEach(el => {
    const idx = +el.dataset.i;
    if (tokens[idx]) tokens[idx].el = el;
  });

  let nextIdx = -1;
  if (prevTok) {
    const px = prevTok.x + (prevTok.width || 0) * 0.5;
    const py = prevTok.y + (prevTok.height || 0) * 0.5;
    let bestDist = Infinity;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const tx = t.x + (t.width || 0) * 0.5;
      const ty = t.y + (t.height || 0) * 0.5;
      const dist = Math.hypot(tx - px, ty - py);
      if (dist < bestDist) { bestDist = dist; nextIdx = i; }
    }
    if (bestDist >= 0.035) {
      if (prevIdx >= 0 && tokens[prevIdx]) {
        const t = tokens[prevIdx];
        const fbDist = Math.hypot((t.x + (t.width || 0) * 0.5) - px, (t.y + (t.height || 0) * 0.5) - py);
        nextIdx = fbDist < 0.05 ? prevIdx : -1;
      } else {
        nextIdx = -1;
      }
    }
  }

  if (nextIdx >= 0 && tokens[nextIdx]?.el) {
    selIndex = nextIdx;
    tokens[nextIdx].el.classList.add('on');
    if (fromVerify && (tokens[nextIdx].w !== prevTok.w || tokens[nextIdx].sentence !== prevTok.sentence)) {
      selectToken(nextIdx);
    }
  } else {
    selIndex = -1;
  }

  if (overlay.fullText) {
    post({ type: 'pageOpened', textId: `book:${overlay.bookId}:${overlay.page}`, body: overlay.fullText });
  }
}

// ---------- Composer ----------
const DRAFT_KEY = 'qamus.desk.draft';
function renderComposer(editing = null) {
  const draft = editing ? null : (() => { try { return JSON.parse(lsGet(DRAFT_KEY) || 'null'); } catch { return null; } })();
  const val = editing || draft || {};
  setBar(editing ? 'Edit text' : 'New text', '', `<button type="button" class="btn ghost" data-act="cancel-compose">Cancel</button>
    <button type="button" class="btn primary" id="c-submit" data-act="${editing ? 'save-edit' : 'create-text'}" ${editing ? `data-id="${editing.id}"` : ''} title="${editing ? 'Save' : 'Start reading'} (⌘↵)">${editing ? 'Save' : 'Start reading'} <kbd>⌘↵</kbd></button>`);
  view.innerHTML = `<div class="col narrow composer">
    <input type="text" id="c-title" aria-label="Title" placeholder="العنوان (اختياري)" title="Title (optional)" value="${esc(val.title || '')}" dir="${val.title ? 'auto' : 'rtl'}">
    <div class="paste"><textarea id="c-body" rows="1" aria-label="Arabic text" placeholder="الصق النص العربي هنا" lang="ar" dir="rtl" spellcheck="false">${esc(val.body || '')}</textarea>
    </div>
    <p class="paste-tip">Paste or type Arabic text. Every word becomes clickable.</p>
    <div class="composer-tips" id="c-tips">${native() ? '<p><span>Have a picture of the page? Copy it, and Qamus reads the text from it.</span><button type="button" class="btn sm" data-act="paste-scan">Paste picture <kbd>⇧⌘V</kbd></button></p><p><span>Have the whole book as a PDF? Import it and read it page by page.</span><button type="button" class="btn sm" data-act="import-book">Import PDF <kbd>⌘O</kbd></button></p>' : ''}</div>
    <p class="composer-note" id="c-count"></p>
  </div>`;
  const body = $('#c-body'), title = $('#c-title'), btn = $('#c-submit');
  // The whole blank page takes the cursor, like paper.
  view.firstElementChild.onclick = e => { if (e.target === e.currentTarget || e.target.closest('.paste')) body.focus(); };
  const sync = () => {
    const n = (body.value.match(WORD_RE) || []).length;
    $('#c-count').textContent = n ? plural(n, 'Arabic word') : '';
    btn.disabled = !body.value.trim();
    btn.title = btn.disabled ? 'Paste some Arabic first' : `${editing ? 'Save' : 'Start reading'} (⌘↵)`;
    $('#c-tips').hidden = !!body.value || !!editing;
    view.firstElementChild.classList.toggle('blank', !body.value);
    body.style.height = 'auto';
    body.style.height = `${body.scrollHeight}px`;
  };
  const changed = () => {
    sync();
    // Leaving the page keeps what you pasted.
    if (!editing) lsSet(DRAFT_KEY, body.value.trim() || title.value.trim() ? JSON.stringify({ title: title.value, body: body.value }) : '');
  };
  body.oninput = changed;
  title.oninput = () => { title.dir = title.value ? 'auto' : 'rtl'; changed(); };
  title.onkeydown = e => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); body.focus(); } };
  sync();
  body.focus();
}
function addText(body, meta = {}) {
  body = String(body || '').trim();
  if (!body) return null;
  const words = body.match(WORD_RE) || [];
  const t = {
    id: uid(), title: (meta.title || '').trim() || words.slice(0, 4).join(' ') || 'Untitled', note: meta.note || '',
    body, source: meta.source || 'paste', imageUrl: meta.imageUrl || '', created: Date.now(), opened: Date.now(), looked: [],
  };
  db.texts.unshift(t);
  persist();
  return t;
}

// ---------- Full entry ----------
function renderEntry(q) {
  const hlForm = route().params?.get('form') || '';
  setBar(esc(q), hlForm ? `Form ${esc(hlForm)}` : '', '', isAr(q), backBtn);
  if (!cur || cur.q !== q || cur.loading) {
    view.innerHTML = `<div class="col narrow entry-view"><header class="hw-head"><h2 class="hw-word"${isAr(q) ? ' lang="ar"' : ''}>${esc(q)}</h2></header><div class="state-loading" aria-busy="true" aria-label="Looking up the word"><span class="skel skel-sm"></span><span class="skel skel-lg"></span><span class="skel skel-md"></span></div></div>`;
    if (!cur || cur.q !== q) lookup(q);
    return;
  }
  view.innerHTML = `<div class="col narrow entry-view">${entryHtml(cur.model, { full: true, highlightForm: hlForm })}</div>`;
  openDefaultSources(view);
  const pref = hlForm ? $('details.src[data-src="forms"]', view) : null;
  const first = pref || $('details.src[data-src="hw"]', view) || $('details.src', view);
  if (first) first.open = true;
  const lane = route().params?.get('src') === 'lane' && $('details.src[data-src="lane"]', view);
  if (lane) { lane.open = true; fillSource(lane); requestAnimationFrame(() => lane.scrollIntoView({ block: 'start' })); }
}

// ---------- Vocab: folders, like alqamus.pages.dev (synced with live QamusStore) ----------
// #/vocab is the folder grid; #/vocab/<folder> is one folder's cards.
const vocabUi = { at: null, filter: '', select: false, picked: new Set(), newFolder: false };
function matchCard(c, q) {
  if (!q) return true;
  const n = norm(q), l = q.toLowerCase();
  return !!(n && (norm(c.w).includes(n) || norm(c.head).includes(n))) || c.gloss.toLowerCase().includes(l);
}
const pathName = (id, T) => T.path(id).map(x => x.name).join(' / ');
function renderVocab() {
  const id = route().arg;
  if (vocabUi.at !== id) { vocabUi.at = id; vocabUi.filter = ''; vocabUi.select = false; vocabUi.picked.clear(); vocabUi.newFolder = false; }
  // Sync can re-render while you type: keep the caret and a half-typed folder name.
  const was = document.activeElement?.id, caret = document.activeElement?.selectionStart;
  const nfVal = $('#nf-name')?.value;
  if (id) renderFolder(id); else renderFolders();
  const fi = $('#v-filter');
  if (fi) fi.oninput = () => { vocabUi.filter = fi.value; renderVocab(); };
  const nf = $('#nf-form');
  if (nf) {
    const inp = $('#nf-name');
    if (nfVal != null) inp.value = nfVal;
    nf.onsubmit = e => {
      e.preventDefault();
      const name = inp.value.trim();
      if (!name) return inp.focus();
      if (liveFolders().some(f => f.name.toLowerCase() === name.toLowerCase())) { toast(`There’s already a folder called ${name}`); return inp.focus(); }
      const fid = createFolder(name);
      vocabUi.newFolder = false;
      toast(`Created ${name}`, fid ? { label: 'Open', run: () => go('#/vocab/' + encodeURIComponent(fid)) } : undefined);
      renderVocab();
    };
    inp.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); vocabUi.newFolder = false; renderVocab(); } };
  }
  const el = (was === 'v-filter' || was === 'nf-name') && $('#' + was);
  if (el) { el.focus(); el.setSelectionRange(caret, caret); }
}

function folderCardHtml(f, T, cards, depth = 0) {
  const st = folderStats(cardsInFolder(f.id, T, cards), T);
  // Counts include the folders inside, as the folder's own page and its Review button do.
  const own = st, nested = T.rows.some(r => T.parent(r.f) === f.id);
  const paused = T.paused(f.id);
  const enc = encodeURIComponent(f.id);
  const ar = isAr(f.name);
  return `<div class="row folder-row" data-go="#/vocab/${enc}" role="link" tabindex="0" style="--depth:${depth}">
    ${f.id === INBOX ? ICON.tray : ICON.folder}
    <span class="${ar ? 'row-ar" lang="ar' : 'row-main'}" dir="auto">${esc(f.name)}${nested ? `<span class="times">with ${plural(T.rows.filter(r => T.parent(r.f) === f.id).length, 'folder')} inside</span>` : ''}</span>
    <span class="row-meta" title="Known means you remembered it at least twice${nested ? '. Includes the folders inside' : ''}">${own.total ? `${own.mastered} of ${own.total} known` : st.total ? '' : 'Empty'}</span>
    <span class="folder-known">${own.total ? `<span class="track" aria-hidden="true"><i style="width:${Math.round((own.mastered / own.total) * 100)}%"></i></span>` : ''}</span>
    <span class="tag folder-state ${paused ? '' : own.ready ? 'due' : ''}">${paused ? 'Paused' : own.ready ? `${own.ready} to review` : own.total ? 'All reviewed' : ''}</span>
    ${!paused && st.ready ? `<span class="row-acts"><a class="btn sm" href="#/review/${enc}">Review ${st.ready}</a></span>` : ''}
  </div>`;
}

// A few words either side of the one you saved, so it stays in sight on a single line.
// A verse bracket whose other half was cut away only looks broken.
const wholeVerses = (t, stop = false) => {
  // A preview that would stop inside a verse stops before it instead, so the verse is never taken for prose.
  if (stop && t.lastIndexOf('﴿') > 24 && t.lastIndexOf('﴿') > t.lastIndexOf('﴾')) return t.slice(0, t.lastIndexOf('﴿')).trim();
  if (stop) return t;
  if (t.lastIndexOf('﴿') > t.lastIndexOf('﴾')) t = t.replace(/﴿(?=[^﴿]*$)/, '');
  if (t.includes('﴾') && (t.indexOf('﴿') < 0 || t.indexOf('﴾') < t.indexOf('﴿'))) t = t.replace('﴾', '');
  return t;
};
const ctxFull = new WeakMap();
let ctxInk = null;
function fitSentences() {
  const els = $$('.v-ctx', view);
  if (!els.length) return;
  ctxInk ||= document.createElement('canvas').getContext('2d');
  ctxInk.font = getComputedStyle(els[0]).font;
  const room = els.map(el => el.clientWidth - 8), wide = t => ctxInk.measureText(t).width;
  els.forEach((el, n) => {
    if (!ctxFull.has(el)) ctxFull.set(el, { text: el.textContent, w: $('mark', el)?.textContent || '' });
    const { text, w } = ctxFull.get(el), words = text.split(/\s+/).filter(Boolean);
    const at = Math.max(0, words.findIndex(x => x.includes(w)));
    const line = (from, to) => {
      let t = words.slice(from, to).join(' ');
      if (to < words.length) t = t.replace(/[\s،؛:.]+$/, '');
      return `${from ? '… ' : ''}${wholeVerses(t).trim()}${to < words.length ? '…' : ''}`;
    };
    const fits = (from, to) => wide(line(from, to)) <= room[n];
    let from = 0, to = words.length;
    while (to > at + 2 && !fits(from, to)) to--;
    while (from < at && !fits(from, to)) from++;
    while (to > at + 1 && !fits(from, to)) to--;
    while (to < words.length && fits(from, to + 1)) to++;
    const html = markWord(line(from, to), w);
    if (el.innerHTML !== html) el.innerHTML = html;
  });
}

function cardListHtml(list, T, { showFolder = false, select = false } = {}) {
  queueMicrotask(fitSentences); // once the list is on the page
  return `<div class="list vocab-list${showFolder ? ' paths' : ''}">${list.map(c => {
    const st = cardState(c, T), from = c.ctx ? { text: c.ctx, w: c.w } : sentenceFor(c);
    const picked = select && vocabUi.picked.has(c.id);
    return `<div class="row v-row${select ? ' selecting' : ''}${picked ? ' picked' : ''}" ${select ? `data-pick="${esc(c.id)}" role="checkbox" aria-checked="${picked}"` : `data-go="#/entry/${encodeURIComponent(c.head)}" role="link"`} tabindex="0">
      ${select ? `<input type="checkbox" tabindex="-1" aria-hidden="true" ${picked ? 'checked' : ''}>` : ''}
      <span class="row-ar" lang="ar">${esc(clearOfKaf(openPair(c.head)))}</span>
      <span class="v-main"><span class="v-gloss">${mixAr(c.gloss || 'No meaning saved')}</span>${from ? `<span class="v-ctx" lang="ar">${openMark(markWord(from.text, from.w))}</span>` : ''}</span>
      <span class="row-meta">${showFolder ? `${esc(pathName(T.of(c), T))}` : c.root ? `<span class="ar" lang="ar">${esc(c.root)}</span>` : ''}</span>
      <span class="tag ${st.k === 'due' || st.k === 'new' ? 'due' : ''}"${st.k === 'later' ? ` title="Next review ${esc(st.label)}"` : ''}>${(c.reps || 0) >= 2 && st.k !== 'paused' ? `<span class="v-known" title="Known: remembered at least twice">${ICON.check}</span>` : ''}${esc(st.label)}</span>
      ${select ? '' : `<span class="row-acts"><button type="button" class="icon-btn sm danger" data-act="del-card" data-id="${esc(c.id)}" title="Delete" aria-label="Delete ${esc(c.head)}">${ICON.trash}</button></span>`}
    </div>`;
  }).join('')}</div>`;
}

const newFolderFormHtml = () => `<form class="nf-form" id="nf-form">
  <input type="text" class="field grow" id="nf-name" placeholder="Folder name" aria-label="Folder name" maxlength="100" dir="auto" autocomplete="off" spellcheck="false">
  <button type="submit" class="btn primary">Create</button>
  <button type="button" class="btn ghost" data-act="cancel-folder">Cancel</button>
</form>`;
const searchHtml = (id, label, val) => `<label class="search">${ICON.search}<input type="search" class="field" id="${id}" placeholder="${label}" aria-label="${label}" value="${esc(val)}" dir="auto"></label>`;

function renderFolders() {
  const T = folderTree();
  const cards = liveCards();
  const due = cards.filter(c => isDueNow(c, T)).length;
  setBar('Vocabulary', '',
    `${cards.length ? `<button type="button" class="icon-btn" data-act="export" title="Export as CSV" aria-label="Export as CSV">${ICON.share}</button>` : ''}
     ${Store ? `<button type="button" class="btn ghost" data-act="new-folder">New folder</button>` : ''}
     ${due ? `<a class="btn primary" href="#/review">Review ${due}</a>` : ''}`);
  const q = vocabUi.filter.trim();
  const inInbox = cards.some(c => T.of(c) === INBOX);
  // Inbox always exists behind the scenes: show it once it holds something, or when it's the only folder.
  const rows = T.rows.filter(({ f }) => f.id !== INBOX || inInbox || T.rows.length === 1);
  const hits = q ? cards.filter(c => matchCard(c, q)) : [];
  if (!cards.length && rows.length <= 1 && !vocabUi.newFolder) {
    view.innerHTML = `<div class="col">${pageHead('Vocabulary')}${emptyState(ICON.vocab, 'No saved words yet', `${db.texts.length ? 'While you read, click' : 'Add a text, click'} a word, then press <kbd>S</kbd> to save it with its sentence. Saved words come back as review cards.`, readBtn())}
      <p class="state-aside">Already saving words on the Qamus website? <button type="button" class="link" data-act="open-settings" data-tab="data">Sync them</button></p></div>`;
    return;
  }
  view.innerHTML = `<div class="col">
    ${pageHead('Vocabulary', `${plural(cards.length, 'word')}${due ? `, ${due} to review` : ', all reviewed'}`)}
    ${cards.length ? `<div class="toolbar">${searchHtml('v-filter', 'Search words and meanings', vocabUi.filter)}</div>` : ''}
    ${vocabUi.newFolder ? newFolderFormHtml() : ''}
    ${q ? (hits.length ? `<p class="muted small list-note">${plural(hits.length, 'match')}</p>${cardListHtml(hits, T, { showFolder: true })}`
      : `<p class="none">No saved word matches “${esc(q)}”. <button type="button" class="link" data-q="${esc(q)}" data-full="1">Look it up instead</button></p>`)
      : `<div class="list folder-list">${rows.map(({ f, depth }) => folderCardHtml(f, T, cards, depth)).join('')}</div>`}
  </div>`;
}

function renderFolder(id) {
  const T = folderTree();
  const f = T.byId.get(id);
  if (!f) return go('#/vocab');
  const all = liveCards();
  const deep = cardsInFolder(id, T, all);
  const direct = deep.filter(c => T.of(c) === id);
  const paused = T.paused(id);
  const due = paused ? 0 : deep.filter(c => isDueNow(c, T)).length;
  const fresh = paused ? 0 : deep.filter(c => cardState(c, T).k === 'new').length;
  const waiting = `${due} to review`;
  const subs = T.rows.filter(r => T.parent(r.f) === id);
  const q = vocabUi.filter.trim();
  const shown = direct.filter(c => matchCard(c, q));
  const enc = encodeURIComponent(id);
  const others = T.rows.filter(r => r.f.id !== id);
  const n = vocabUi.picked.size;
  const where = T.path(id).slice(0, -1);
  setBar(esc(f.name), '',
    vocabUi.select ? `<button type="button" class="btn" data-act="select-cards" aria-pressed="true">Done</button>`
      : `${deep.length ? `<button type="button" class="icon-btn" data-act="export-folder" data-id="${esc(id)}" title="Export as CSV" aria-label="Export as CSV">${ICON.share}</button>
      ${direct.length && Store ? `<button type="button" class="btn ghost" data-act="select-cards" aria-pressed="false">Select</button>` : ''}
      <a class="btn ${due ? 'ghost' : 'primary'}" href="#/browse/${enc}" title="Flip through the words without grading">Flashcards</a>` : ''}
     ${due ? `<a class="btn primary" href="#/review/${enc}">Review ${due}</a>` : ''}`, isAr(f.name));
  const parentLink = `<a class="link back-link" href="#/vocab${where.length ? '/' + encodeURIComponent(where.at(-1).id) : ''}">${ICON.back}<span dir="auto">${where.length ? esc(where.at(-1).name) : 'Vocabulary'}</span></a>`;
  view.innerHTML = `<div class="col">
    ${parentLink}
    ${pageHead(esc(f.name), deep.length ? paused ? `${plural(deep.length, 'word')}, reviews paused` : `${folderStats(deep, T).mastered} of ${plural(deep.length, 'word')} known, ${due ? waiting : 'all reviewed'}` : '', { ar: isAr(f.name) })}
    ${paused ? `<p class="note-bar">Reviews for this folder are paused on the Qamus website. You can still browse it.</p>` : ''}
    ${subs.length ? `<div class="list folder-list">${subs.map(r => folderCardHtml(r.f, T, all)).join('')}</div>` : ''}
    ${direct.length ? `${subs.length ? '<h3 class="sec-title sub-title">In this folder</h3>' : ''}
      ${direct.length > 8 || q ? `<div class="toolbar">${searchHtml('v-filter', 'Search this folder', vocabUi.filter)}</div>` : ''}
      ${shown.length ? cardListHtml(shown, T, { select: vocabUi.select }) : `<p class="none">Nothing here matches “${esc(q)}”.</p>`}`
      : subs.length ? '' : emptyState(id === INBOX ? ICON.tray : ICON.folder, id === INBOX ? 'Your inbox is empty' : 'No words in here yet', `${id === INBOX ? 'New words wait here until you move them to a folder.<br>' : ''}${db.texts.length ? 'While you read, click' : 'Add a text, click'} a word, then press <kbd>S</kbd> to save it. ${id === INBOX ? '' : all.length ? 'Or select words in another folder and move them here.' : 'Then move it here.'}`,
        readBtn())}
    ${vocabUi.select ? `<div class="select-dock" role="toolbar" aria-label="Selected words">
      <span class="sd-count">${n ? `${plural(n, 'word')} selected` : 'Click words to select, shift-click for a range'}</span>
      ${shown.length ? `<button type="button" class="btn" data-act="select-all">${shown.every(c => vocabUi.picked.has(c.id)) ? 'Select none' : 'Select all'}</button>` : ''}
      ${others.length ? `<select class="field" id="v-move" ${n ? '' : 'disabled'} aria-label="Move selected words"><option value="">Move to…</option>${others.map(r => `<option value="${esc(r.f.id)}">${esc(pathName(r.f.id, T))}</option>`).join('')}</select>` : ''}
      <button type="button" class="btn danger" data-act="bulk-del" ${n ? '' : 'disabled'}>Delete</button>
    </div>` : ''}
  </div>`;
  const mv = $('#v-move');
  if (mv) mv.onchange = () => {
    const to = mv.value;
    if (!to) return;
    const ids = [...vocabUi.picked];
    vocabUi.picked.clear();
    vocabUi.select = false;
    // Cards here all sit directly in this folder, so undo is one move back.
    moveCards(ids, to);
    toast(`Moved ${plural(ids.length, 'word')} to ${folderName(to)}`, { label: 'Undo', run: () => { moveCards(ids, id); renderVocab(); } });
    renderVocab();
  };
}

// ---------- Review (synced with live QamusStore; #/review/<folder> reviews just that folder) ----------
let session = null;
// The answer keeps its space while hidden, so the word never moves when you turn the card.
function cardFaceHtml(card, flipped) {
  const sameHead = norm(card.head) === norm(card.w);
  const ctx = card.ctx ? { text: card.ctx, w: card.w } : sentenceFor(card);
  return `<div class="card" data-act="flip">
      <p class="c-word" lang="ar">${esc(openPair(card.w || card.head))}</p>
      ${ctx ? `<p class="c-ctx" lang="ar">${openMark(markWord(tidySentence(ctx.text), ctx.w))}</p>` : ''}
      <div class="c-back${flipped ? ' shown' : ''}" aria-live="polite" ${flipped ? '' : 'aria-hidden="true"'}>
        <p class="c-gloss">${mixAr(card.gloss || 'No meaning saved')}</p>
        <p class="c-facts">${sameHead ? '' : `<span class="ar" lang="ar">${esc(card.head)}</span>`}${card.tr ? `<span>${esc(card.tr)}</span>` : ''}${card.root ? `<span>Root&ensp;<span class="ar" lang="ar">${esc(card.root)}</span></span>` : ''}</p>
        <button type="button" class="link more" data-q="${esc(card.head)}" data-full="1" ${flipped ? '' : 'tabindex="-1"'}>Open entry ${ICON.next}</button>
      </div>
    </div>`;
}
// A word saved without its sentence: show the first place it appears in your own texts.
const sentenceCache = new Map();
// "وَحَرْفٌ" holds حَرْف. One attached و ف ب ك ل comes off; a three-letter word must also agree in its vowels, so رِقَّة
// is never found inside وَرَقَة.
const bareEnd = w => stripMarks(w).normalize('NFC').replace(/[\u064B-\u0650]+$/, '');
function holdsWord(token, key, word) {
  const t = token.normalize('NFC').replace(/^([وف][\u064B-\u0652]?)(?=[\u0621-\u064A])|^([بك][\u064B-\u0652]?)(?=ا)/, '').replace(/^لِ?ل(?=[\u0621-\u064A])/, 'ال');
  return t !== token.normalize('NFC') && norm(t) === key && (key.length > 3 || bareEnd(t) === bareEnd(word));
}
function sentenceFor(card) {
  const key = norm(card.w || card.head);
  if (!key || key.length < 3) return null;
  if (!sentenceCache.has(card.id)) {
    let hit = null;
    for (const t of db.texts) {
      const n = norm(t.body);
      if (!n.includes(key) && !(key.startsWith('ال') && n.includes(`لل${key.slice(2)}`))) continue;
      const lines = t.body.split(/(?<=[.!؟۔\n])/), find = same => { for (const x of lines) { const w = (x.match(WORD_RE) || []).find(same); if (w) return [x, w]; } return []; };
      let [sn, w] = find(x => norm(x) === key);
      if (!w) [sn, w] = find(x => holdsWord(x, key, card.w || card.head));
      if (w && sn.length < 260) { hit = { text: stripMarks(sn), w }; break; }
    }
    sentenceCache.set(card.id, hit);
  }
  return sentenceCache.get(card.id);
}
// "3d" on a grade button reads better as "in 3 days".
const whenLabel = v => { const m = String(v).match(/^(<?)(\d+(?:\.\d+)?)(m|h|d|w|mo|y)$/); if (!m) return esc(v); const n = +m[2], u = { m: 'min', h: 'hour', d: 'day', w: 'week', mo: 'month', y: 'year' }[m[3]]; return m[3] === 'd' && n === 1 ? 'tomorrow' : `in ${n} ${u}${n === 1 || u === 'min' ? '' : 's'}`; };
const flipBtn = `<button type="button" class="btn primary lg" data-act="flip">Show meaning <kbd>Space</kbd></button>`;
function renderReview() {
  const allCards = liveCards();
  const T = folderTree();
  const scope = route().arg || '';
  const folder = scope ? T.byId.get(scope) : null;
  if (scope && !folder) return go('#/review');
  const pool = scope ? cardsInFolder(scope, T, allCards) : allCards;
  if (!session || session.done || session.scope !== scope) {
    const due = pool.filter(c => isDueNow(c, T)).sort((a, b) => a.due - b.due);
    session = { scope, queue: due.map(c => c.id), total: due.length, flipped: false, done: false, reviewed: 0 };
  }
  const back = `<a class="btn ghost" href="${folder ? `#/vocab/${encodeURIComponent(scope)}` : '#/desk'}" title="What you graded is kept">End session</a>`;
  const working = session.queue.length || session.reviewed;
  setBar('Review', folder ? `<bdi>${esc(folder.name)}</bdi>` : '', working ? back : '');
  const card = allCards.find(c => c.id === session.queue[0]);
  if (!card) {
    session.done = true;
    const next = pool.filter(c => cardState(c, T).k === 'later').sort((a, b) => a.due - b.due)[0];
    const [head, body] = session.reviewed ? ['Done for now', `You reviewed ${plural(session.reviewed, 'card')}.`]
      : folder && T.paused(scope) ? ['Reviews are paused', 'You paused this folder on the Qamus website.']
      : pool.length ? ['Nothing to review', 'Every card is scheduled for later.']
      : folder ? ['This folder is empty', 'Move words here, or save new ones while you read.']
      : ['No cards yet', `${db.texts.length ? 'Save words as you read.' : 'Add a text and save words as you read.'} Each one comes back here, just before you would forget it.`];
    // After a session this is a full stop in the middle of the page. Otherwise it is an ordinary page with nothing on it.
    const ended = !!session.reviewed || !!folder;
    view.innerHTML = `<div class="col${ended ? ' narrow' : ''}">${ended ? '' : pageHead('Review')}${emptyState(session.reviewed ? ICON.check : ICON.review, head, `${body}${next ? ` The next one is due ${dueLabel(next)}.` : ''}`,
      folder ? `<a class="btn primary" href="#/vocab/${encodeURIComponent(scope)}">Back to <bdi>${esc(folder.name)}</bdi></a>${pool.length ? `<a class="btn" href="#/browse/${encodeURIComponent(scope)}">Open flashcards</a>` : ''}`
        : `${readBtn('Go and read')}${pool.length ? '<a class="btn" href="#/browse">Open flashcards</a>' : db.texts.length ? '' : importPdfBtn()}`, { centered: ended })}</div>`;
    return;
  }
  const pct = session.total ? Math.min(1, (session.reviewed + 1) / session.total) * 100 : 0;
  view.innerHTML = `<div class="col narrow drill">
    ${drillTop(pct, `${Math.min(session.reviewed + 1, session.total)} of ${session.total}`)}
    ${cardFaceHtml(card, session.flipped)}
    <div class="drill-foot">${session.flipped ? `<div class="grades">${[[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']].map(([g, l]) =>
      `<button type="button" class="grade${g === 3 ? ' primary' : ''}" data-grade="${g}"><b>${l}</b><span>${whenLabel(preview(card, g))}</span><kbd>${g}${g === 3 ? ` ${ICON.ret}` : ''}</kbd></button>`).join('')}</div>` : flipBtn}</div>
  </div>`;
}
const drillTop = (pct, note, extra = '') => `<div class="drill-top"><span class="track" aria-hidden="true"><i style="width:${pct}%"></i></span><span class="muted small num" >${note}</span>${extra}</div>`;

// ---------- Learn (Weak-Spot Training: Root Essence, Ṣarf Patterns, Tashkīl in Context) ----------
let learnUi = { mode: 'mixed', atlasFilter: 'all' };
let learnSession = null;
const rootEssences = new Map();
const rootEssenceRequested = new Set();
const decodeBridges = new Map();
const decodeBridgeRequested = new Set();

function decodeBridgeKey(it) {
  const rk = compactRoot(it?.root || it?.letters || '');
  const wk = norm(it?.bare || it?.word || '').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640\s]/g, '');
  const pk = String(it?.skillKey || '').toLowerCase();
  return rk && wk ? `${rk}|${pk}|${wk}` : '';
}

function requestDecodeBridge(it) {
  if (!it || it.type !== 'decode') return;
  const key = decodeBridgeKey(it);
  if (!key || decodeBridges.has(key) || decodeBridgeRequested.has(key)) return;
  decodeBridgeRequested.add(key);
  if (!native()) return;
  const msg = {
    type: 'decodeBridge',
    key,
    word: it.word || '',
    root: compactRoot(it.root || it.letters || ''),
    letters: it.letters || it.root || '',
    patternId: it.skillKey || '',
    patternWazn: it.pattern?.wazn || '',
    patternTendency: it.pattern?.tendency || '',
    rootHint: it.hwHint || it.rootCore || '',
    entryDef: it.rawDef || it.gloss || '',
  };
  fetch('/api/decode-bridge?key=' + encodeURIComponent(key), { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      if (data && data.bridge) {
        decodeBridges.set(key, data);
        if (route().name === 'learn') renderLearn();
        return;
      }
      post(msg);
    })
    .catch(() => {
      post(msg);
    });
}

function requestRootEssence(root, letters, hwHint = '') {
  const rk = compactRoot(root || letters);
  if (!rk || rootEssences.has(rk) || rootEssenceRequested.has(rk)) return;
  rootEssenceRequested.add(rk);
  if (!native()) return;
  fetch('/api/root-essence?root=' + encodeURIComponent(rk), { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      if (data && data.core) {
        rootEssences.set(rk, data);
        if (route().name === 'learn') renderLearn();
        return;
      }
      post({ type: 'rootEssence', root: rk, letters: letters || rk, hwHint });
    })
    .catch(() => {
      post({ type: 'rootEssence', root: rk, letters: letters || rk, hwHint });
    });
}

function prefetchRootEssences(items = []) {
  for (const it of items) {
    if ((it.type === 'root' || it.type === 'decode') && it.root) {
      requestRootEssence(it.root, it.letters, it.hwHint || it.rootCore || '');
    }
    if (it.type === 'decode') {
      requestDecodeBridge(it);
    }
  }
}

function gradeBarHtml(skillId, kind, key, suggestedGrade = 3) {
  return `<p class="muted small grade-ask">How well did you know it?</p><div class="grades">
    ${[[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']].map(([g, l]) => `<button type="button" class="grade${g === suggestedGrade ? ' primary' : ''}" data-act="drill-grade" data-skill="${esc(skillId)}" data-kind="${esc(kind)}" data-key="${esc(key)}" data-g="${g}"><b>${l}</b><span>${whenLabel(previewSkillInterval(skillId, kind, key, g))}</span><kbd>${g}</kbd></button>`).join('')}
  </div>`;
}

let learnHwLoading = false;
function ensureLearnHw(cards) {
  if (!state.HW || learnHwLoading) return;
  const ids = learnRootIds(cards);
  if (!ids.length || hwHave(ids)) return;
  learnHwLoading = true;
  loadHw(ids).catch(() => {}).then(() => {
    learnHwLoading = false;
    if (route().name === 'learn' && !learnSession) renderLearn();
  });
}

// Mark a word in a sentence by its normalized form (ignoring ال and one-letter prefixes).
const bareKey = w => norm(w).replace(/^(?:وال|فال|بال|كال|لل|ال)/, '');
function markNorm(sentence, key) {
  if (!sentence) return '';
  let out = '';
  let last = 0;
  let done = false;
  String(sentence).replace(WORD_RE, (w, at) => {
    if (!done && (bareKey(w) === key || norm(w) === key)) {
      out += esc(sentence.slice(last, at)) + `<mark>${esc(w)}</mark>`;
      last = at + w.length;
      done = true;
    }
    return w;
  });
  return out + esc(sentence.slice(last));
}

function finishLearnItem() {
  learnSession.graded = (learnSession.graded || 0) + 1;
  learnSession.idx += 1;
  learnSession.subIdx = 0;
  learnSession.step = 0;
  learnSession.answers = {};
  learnSession.probeRight = 0;
  learnSession.picked = null;
  learnSession.revealed = false;
  if (learnSession.idx >= learnSession.items.length) learnSession.done = true;
  if (learnSession.done && !learnSession.logged && learnSession.graded >= 3) {
    learnSession.logged = true;
    recordSessionDone();
  }
  updateLearnBadge();
  renderLearn();
}

// One answer button for every quiz. Once answered, the right one and your pick stay marked.
const openMark = html => html.replace(/(<mark[^>]*>)([^<]+)/g, (m, a, w) => a + clearOfKaf(openPair(w)));
const openUu = w => String(w).replace(/([بتثنيئسشصضطظعغفقلمهحجخك]ُ)(?=[\u0621-\u064A]ُ)/g, '$1ـ'); // فُعُول: two dammas in a row need a little room
const openPair = w => openUu(w).replace(/^([يتنب]ُ)(?=[يتنبث]َ)/, '$1ـ').replace(/([بتثنيفق]َ)(?=[بتثنيفقسشعغحجخ](?:َّ|ِّ|ُّ|ّ))/g, '$1ـ'); // damma then fatha, or fatha then shadda, on two short letters print on top of each other
const clearOfKaf = t => String(t).replace(/([بتثنيئسشصضطظعغفقلمهحجخ][\u064B-\u0652]+)(?=ك)/g, '$1ــ'); // a short join, so the kaf's stroke doesn't cover the vowel you are asked about
const choiceBtn = (i, label, attrs, { ar = false, state: st = '', off = false } = {}) =>
  `<button type="button" class="choice${st ? ' ' + st : ''}" ${attrs} ${off ? 'disabled' : ''}><kbd>${i + 1}</kbd><span${ar ? ' class="ar" lang="ar"' : ''}>${esc(ar ? clearOfKaf(label) : label)}</span>${st === 'right' ? ICON.check : st === 'wrong' ? ICON.close : ''}</button>`;
const pickList = (choices, correct, { ar = false } = {}) => {
  const { picked, revealed } = learnSession;
  return `<div class="choices${ar ? ' two big' : ''}">${choices.map((c, i) => choiceBtn(i, c, `data-act="drill-pick" data-choice="${esc(c)}"`, { ar, off: revealed, state: !revealed ? '' : c === correct ? 'right' : c === picked ? 'wrong' : '' })).join('')}</div>`;
};
const cap = t => String(t || '').replace(/^\p{Ll}/u, c => c.toUpperCase()).replace(/\.$/, '');
// Guessing teaches the scheduler the wrong thing, so there is always a way to say "I don't know".
const unsureBtn = '<button type="button" class="btn lg" data-act="drill-pick" data-choice="" data-unsure>Not sure, show me <kbd>0</kbd></button>';
const flagBtn = enc => (enc ? `<button type="button" class="btn ghost sm" data-act="drill-flag" data-enc="${esc(enc)}" title="The app got this example wrong. Leave it out of Learn">${ICON.close}Remove example</button>` : '');
const arSpan = w => `<span class="ar" lang="ar">${esc(openUu(w))}</span>`;

const cleanEssence = raw => {
  let t = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (!/[.!?؟»”")]\s*$/.test(t)) {
    const ends = [...t.matchAll(/[.!?؟](?:\s|$)/g)];
    if (ends.length) {
      const last = ends[ends.length - 1];
      const cut = t.slice(0, last.index + 1).trim();
      if (cut.length >= 20) t = cut;
    } else {
      return '';
    }
  }
  return t;
};

function decodeBody(it) {
  if (it.root) requestRootEssence(it.root, it.letters, it.hwHint || it.rootCore || '');
  requestDecodeBridge(it);
  const bKey = decodeBridgeKey(it);
  const rawEss = it.root ? rootEssences.get(compactRoot(it.root))?.core : '';
  const ess = cleanEssence(rawEss);
  const coreHint = it.rootCore || ess;
  const bridge = bKey ? decodeBridges.get(bKey) : null;

  const ans = learnSession.answers || {};
  const steps = it.stage === 'solo' ? ['root', 'pattern', 'meaning'] : it.stage === 'guided' ? ['pattern', 'meaning'] : [];
  const curStep = steps.find(k => ans[k] === undefined) || null;
  const finished = it.stage === 'worked' || !curStep;
  const right = { root: ans.root === it.root, pattern: ans.pattern === it.skillKey, meaning: ans.meaning === it.gloss };
  const mark = k => (ans[k] === undefined ? '' : right[k] ? `<span class="tag known">${ICON.check}<span>Right</span></span>` : ans[k] === '' ? '<span class="tag">Shown</span>' : `<span class="tag miss">${ICON.close}<span>You picked ${k === 'meaning' ? esc(ans.meaning) : arSpan(k === 'root' ? (it.rootChoices.find(c => c.key === ans.root)?.label || '') : (it.patternChoices.find(c => c.key === ans.pattern)?.label || ''))}</span></span>`);
  const pick = (step, list, ar) => `<div class="choices${ar ? ' two big' : ''}">${list.map((c, i) => choiceBtn(i, c.label ?? c, `data-act="decode-pick" data-step="${step}" data-choice="${esc(c.key ?? c)}"`, { ar })).join('')}</div>`;

  const part = (k, label, shown, value, ask) => `<li class="${curStep === k ? 'now' : shown ? '' : 'later'}"><h3>${curStep === k ? ask : label}</h3>${shown ? `<div class="dc-val">${value}${mark(k)}</div>` : curStep !== k ? '' : k === 'root' ? pick('root', it.rootChoices, true) : k === 'pattern' ? pick('pattern', it.patternChoices, true) : pick('meaning', it.meaningChoices, false)}</li>`;
  const examples = (it.pattern.examples || []).filter(x => norm(x.split(' ')[0]) !== norm(it.word));

  return { label: it.stage === 'worked' ? 'A new word, worked through' : 'A new word from a root you know', flag: '', body: `
    <p class="d-word" lang="ar">${esc(it.word)}</p>
    <p class="d-sub">${[it.translit ? `<span>${esc(it.translit)}</span>` : '', finished ? '' : `<span>${it.kind === 'verb' ? 'Verb' : 'Noun or adjective'}</span>`, it.inTexts ? '<span>In your texts</span>' : ''].filter(Boolean).join('')}</p>
    <ol class="dc-steps">
      ${part('root', 'Root', it.stage !== 'solo' || ans.root !== undefined, `${arSpan(it.letters)}${coreHint ? `<span class="muted">${mixAr(coreHint)}</span>` : ''}`, 'What is its root?')}
      ${part('pattern', 'Pattern', it.stage === 'worked' || ans.pattern !== undefined, `${arSpan(it.pattern.wazn)}<span class="muted">often ${esc(it.pattern.tendency)}</span>`, 'Which pattern is it built on?')}
      ${part('meaning', 'Meaning', finished, `<strong class="dc-mean">${esc(it.gloss)}</strong>`, 'So what does it mean?')}
    </ol>
    ${finished ? `<div class="d-after">
      ${bridge?.bridge ? `<p>${mixAr(bridge.bridge)}${bridge.bestSense ? ` <strong>${esc(bridge.bestSense)}</strong>` : ''}</p>` : ''}
      ${it.sentence ? `<p class="d-sentence" lang="ar">${markNorm(tidySentence(it.sentence), bareKey(it.bare || it.word))}</p>` : ''}
      <dl class="pairs">
        ${ess && ess !== coreHint ? `<div><dt>Root idea</dt><dd>${mixAr(ess).replace(/\*([^*\n]+)\*/g, '<em>$1</em>')}</dd></div>` : ''}
        ${it.altSenses ? `<div><dt>Other senses</dt><dd>${esc(it.altSenses)}</dd></div>` : ''}
        ${it.homographNote ? `<div><dt>Looks the same</dt><dd>Without vowels, ${arSpan(it.bare || it.word)} is also ${arSpan(it.homographNote.word)}, ${esc(it.homographNote.gloss)}</dd></div>` : ''}
        ${examples.length ? `<div><dt>Same pattern</dt><dd class="eg">${examples.map(x => `<span>${mixAr(openUu(x))}</span>`).join('')}</dd></div>` : ''}
      </dl></div>` : ''}`,
  foot: finished ? `<button type="button" class="btn primary lg" data-act="decode-done">Continue <kbd aria-label="Return">${ICON.ret}</kbd></button>` : `<button type="button" class="btn lg" data-act="decode-pick" data-step="${curStep}" data-choice="" data-unsure>Not sure, show me <kbd>0</kbd></button>` };
}

const cleanPick = g => String(g).replace(/^al-[^\s,]+ /, ''); // a leftover reading from the dictionary line
function contrastBody(it) {
  const { picked, revealed } = learnSession;
  const hidden = it.rows.find(r => r.hidden);
  const ok = picked === it.correct;
  return { label: 'One root, different patterns', body: `
    <p class="d-word" lang="ar">${esc(it.letters)}</p>
    <table class="contrast"><tbody>${it.rows.map(r => `<tr${r.hidden ? ' class="now"' : ''}>
      <td class="ar" lang="ar">${r.hidden && !revealed ? '؟' : esc(r.word)}</td>
      <td>${esc(cleanPick(r.gloss))}</td>
      <td class="ar" lang="ar">${esc(r.wazn)}</td>
    </tr>`).join('')}</tbody></table>
    <h3 class="d-ask">Which word means “${esc(cleanPick(hidden?.gloss || ''))}”?</h3>
    ${pickList(it.choices, it.correct, { ar: true })}
    ${revealed ? `<p class="d-note">${ok ? 'Right. ' : `It is ${arSpan(it.correct)}. `}${arSpan(hidden?.wazn || '')}: ${esc(hidden?.tendency || '')}.</p>` : ''}`,
  foot: revealed ? `<button type="button" class="btn primary lg" data-act="contrast-done" data-g="${ok ? 3 : 1}">Continue <kbd aria-label="Return">${ICON.ret}</kbd></button>` : unsureBtn };
}

function readBody(it) {
  const { revealed } = learnSession;
  return { label: 'Now read it in your own text', body: `
    <p class="d-sentence big" lang="ar">${markNorm(tidySentence(it.sentence), it.bare)}</p>
    ${revealed ? `<div class="d-after"><p><strong>${esc(it.gloss || it.word)}</strong></p>
      <p class="d-sub"><span class="ar" lang="ar">${esc(it.word)}</span><span>root ${arSpan(it.letters)}</span><span>pattern ${arSpan(it.pattern.wazn)}, ${esc(it.pattern.tendency)}</span></p></div>`
    : `<p class="d-note">You just practised ${arSpan(it.pattern.wazn)}. Read the sentence and work out the marked word.</p>`}`,
  foot: revealed ? `<button type="button" class="btn primary lg" data-act="read-done">Continue <kbd aria-label="Return">${ICON.ret}</kbd></button>` : `<button type="button" class="btn primary lg" data-act="read-reveal">Show meaning <kbd aria-label="Return">${ICON.ret}</kbd></button>` };
}

// The dictionary's first line, without its grammar shorthand: "زول (zāla): زال … to go away (عن s.o.)" is "to go away, withdraw".
const hintLine = h => { const m = String(h).match(/^\S+ (?:\(([^)]*)\))?:\s*([\s\S]*)$/), from = m ? m[2].search(/\bto [a-z]/) : -1; return (m && senseLine(from > 0 ? m[2].slice(from) : m[2], m[1] || '', 80)) || h; };
function rootBody(it) {
  requestRootEssence(it.root, it.letters, it.hwHint || '');
  const core = cleanEssence(rootEssences.get(compactRoot(it.root))?.core);
  const q = it.quiz, { picked, revealed } = learnSession;
  const ok = q && picked === q.correct;
  const coreHtml = core ? esc(core).replace(/\*([^*\n]+)\*/g, '<em>$1</em>') : it.hwHint ? mixAr(hintLine(it.hwHint)) : '<span class="skel skel-md"></span>';
  // Words that would give the answer away wait until you have answered.
  const met = it.sightings.filter(x => revealed || !q || (x.word !== q.promptWord && !(x.gloss && q.correct && norm(x.gloss) === norm(q.correct))));
  return { label: 'A root you keep meeting', flag: flagBtn(q?.encounterId || it.sightings?.[0]?.encounterId), body: `
    <p class="d-word" lang="ar">${esc(it.letters)}</p>
    <p class="d-core">${coreHtml}</p>
    <p class="d-sub"><span>${esc(it.rtMeta.label)}</span><span>${mixAr(it.evidence)}</span></p>
    ${q ? `${q.sentence ? `<p class="d-sentence" lang="ar">${markWord(tidySentence(q.sentence), q.promptWord)}</p>` : ''}
      <h3 class="d-ask">What does ${arSpan(q.promptWord)} mean here?</h3>
      ${pickList(q.choices, q.correct)}
      ${revealed && q.dictSense ? `<p class="d-note">In the dictionary: ${esc(q.dictSense)}</p>` : ''}` : ''}
    ${met.length && (revealed || !q) ? `<section class="block"><h3 class="block-title">Where you met it</h3><ul class="met">${met.map(x => `<li>${arSpan(x.word)}<span>${esc(x.gloss || '')}</span></li>`).join('')}</ul></section>` : ''}`,
  foot: !q || revealed ? gradeBarHtml(it.skillId, 'root', it.skillKey, !q || ok ? 3 : 1) : unsureBtn };
}

function formBody(it) {
  const probe = it.type === 'probe';
  const q = it.questions[learnSession.subIdx] || it.questions[0];
  const { picked, revealed } = learnSession;
  const ok = q && picked === q.correct;
  const lastSub = learnSession.subIdx >= it.questions.length - 1;
  const explain = `<p>${esc(it.bucket.explanation)}</p><div class="paradigm">${it.bucket.paradigm.map(p => `<div><span class="ar" lang="ar">${esc(p.ar)}</span><span>${esc(p.en)}</span></div>`).join('')}</div>`;
  return { label: probe ? 'A quick check' : it.bucket.title, flag: flagBtn(q?.encounterId), body: `
    ${q ? `<p class="d-sentence big" lang="ar">${markWord(tidySentence(q.sentence), q.word)}</p>
      <h3 class="d-ask">Which form is ${arSpan(q.word)}?${q.meaningHere ? ` <span class="muted">It means “${esc(q.meaningHere)}” here.</span>` : ''}</h3>
      ${pickList(q.choices, q.correct)}` : ''}
    ${!q || revealed ? `<div class="d-after">${probe && !lastSub ? '' : explain}${probe && lastSub ? probeResultHtml(it) : ''}</div>`
      : `<p class="d-note">${probe ? 'You know this word’s root. Get these right and the form stops counting as a weak spot.' : esc(it.evidence)}${it.questions.length > 1 ? ` Example ${learnSession.subIdx + 1} of ${it.questions.length}.` : ''}</p>`}`,
  foot: q && !revealed ? unsureBtn : q && !lastSub ? `<button type="button" class="btn primary lg" data-act="drill-next-q">Next example <kbd aria-label="Return">${ICON.ret}</kbd></button>`
    : probe ? `<button type="button" class="btn primary lg" data-act="probe-done">Continue <kbd aria-label="Return">${ICON.ret}</kbd></button>` : gradeBarHtml(it.skillId, 'sarf', it.skillKey, !q || ok ? 3 : 1) };
}

function tashkilBody(it) {
  const { picked, revealed } = learnSession;
  const bare = plain(it.word).replace(/[ؐ-ًؚ-ٰٟـ]/g, '');
  return { label: 'Work out the vowels', flag: flagBtn(it.encounterId), body: `
    <p class="d-sentence big${revealed ? '' : ' bare'}" lang="ar">${revealed ? markWord(tidySentence(it.sentence || it.unvoweledSentence), it.word) : markNorm(tidySentence(it.unvoweledSentence), bareKey(it.word))}</p>
    <h3 class="d-ask">How is the marked word read?</h3>
    ${pickList(it.choices, it.vocalized, { ar: true })}
    ${revealed ? `<div class="d-after">${it.meaningHere ? `<p><strong>${esc(it.meaningHere)}</strong></p>` : ''}<p class="muted">${esc(it.contextNote || it.featLabel || '')}</p></div>` : ''}`,
  foot: revealed ? gradeBarHtml(it.skillId, 'tashkil', it.skillKey, picked === it.vocalized ? 3 : 1) : unsureBtn };
}

// ---- Coverage: "you know about N% of your next page" ----

async function nextPageWords() {
  const key = learnDb.lastRead?.pageKey || (curText ? `text:${curText.id}` : curBook ? `book:${curBook.book.id}:${curBook.page}` : '');
  if (!key) return null;
  if (key.startsWith('text:')) {
    const t = (db.texts || []).find(x => x.id === key.slice(5));
    if (!t) return null;
    return { key, label: clip(t.title || 'your text', 40), words: String(t.body || '').match(WORD_RE) || [] };
  }
  if (key.startsWith('book:')) {
    const cut = key.lastIndexOf(':');
    const id = key.slice(5, cut);
    const page = (parseInt(key.slice(cut + 1), 10) || 0) + 1;
    if (!pdfBooks.length) { try { await refreshBooks(); } catch {} }
    const book = pdfBooks.find(b => b.id === id);
    if (!book || page > book.pageCount) return null;
    try {
      const r = await fetch(`/api/books/${encodeURIComponent(id)}/page/${page}/overlay`);
      if (!r.ok) return null;
      const ov = await r.json();
      return { key: `book:${id}:${page}`, label: `page ${page} of ${clip(book.title || 'your book', 40)}`, words: (ov.tokens || []).map(t => t.w) };
    } catch { return null; }
  }
  return null;
}

// Until today's estimate is ready, the last one stands in, so the page doesn't move when it arrives.
function coverageNow() {
  if (coverageState.pct != null) return coverageState;
  const key = learnDb.lastRead?.pageKey || '', pct = lastCoverage(key), t = key.startsWith('text:') && (db.texts || []).find(x => x.id === key.slice(5));
  return pct != null && (t || key.startsWith('book:')) ? { key, pct, label: t ? clip(t.title || 'your text', 40) : '' } : null;
}
function refreshCoverage(force = false) {
  if (coverageState.loading || !state.M) return;
  if (!force && Date.now() - coverageState.at < 60000) return;
  coverageState.loading = true;
  nextPageWords().then(pg => {
    const cards = liveCards();
    if (pg && pg.words.length >= 8) {
      const { pct } = estimateCoverage(pg.words, { cards });
      coverageState = { key: pg.key, loading: false, pct, label: pg.label, preview: previewNewRoots(pg.words, { cards, texts: db.texts || [], n: 3 }), at: Date.now() };
      logCoverage(pct, pg.key);
    } else {
      coverageState = { ...coverageState, loading: false, at: Date.now() };
    }
    if (route().name === 'learn' && !learnSession) renderLearn();
    if (route().name === 'desk') renderDesk();
  }).catch(() => { coverageState.loading = false; });
}

function sparkline(points, w = 132, h = 32) {
  if (points.length < 4) return ''; // two or three days make a dash, not a trend
  const lo = Math.min(...points, 90) - 2, y = v => (h - 2) - ((v - lo) / (100 - lo)) * (h - 4);
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * w).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="How this estimate has moved over 30 days; the dashed line is 98%"><line x1="0" x2="${w}" y1="${y(98).toFixed(1)}" y2="${y(98).toFixed(1)}"/><path d="${d}"/><text class="spark-98" x="-5" y="${(y(98) + 3.5).toFixed(1)}" text-anchor="end">98%</text><circle cx="${w - 2.5}" cy="${y(points.at(-1)).toFixed(1)}" r="2.5"/></svg><span class="spark-note"><span>30 days ago</span><span>Now</span></span>`;
}

function coverageHeroHtml() {
  const pct = coverageState.pct;
  return `<header class="page-head learn-head">
    <div><h2 class="page-title">${pct == null ? 'Learn' : `You know about ${pct}% of ${/^text:/.test(coverageState.key || '') ? 'this text' : 'your next page'}`}</h2>
      <p class="page-sub">${pct == null
        ? (coverageState.loading ? 'Working out how much of your next page you can read.' : (db.texts || []).length ? 'Practise the roots and forms that stop you, in words from your own reading.' : 'Practise the roots of words you saved. Add a text and the examples come from your own reading.')
        : `An estimate for <bdi${isAr(coverageState.label) ? ' class="ar" lang="ar"' : ''}>${esc(coverageState.label)}</bdi>. At 98% a page reads without help. Practising here raises it.`}</p></div>
    <div class="learn-side">${sparkline(coverageTrend(30, coverageState.key).map(x => x.pct))}</div>
  </header>`;
}
function renderLearn() {
  const cards = liveCards();
  const texts = db.texts || [];
  ensureLearnHw(cards);

  if (learnSession && !learnSession.done && learnSession.items.length) {
    desk.classList.add('no-study');
    const it = learnSession.items[learnSession.idx];
    if (!it) {
      learnSession.done = true;
      return renderLearn();
    }
    const total = learnSession.items.length;
    const d = { root: rootBody, decode: decodeBody, contrast: contrastBody, read: readBody, sarf: formBody, probe: formBody, tashkil: tashkilBody }[it.type](it);
    setBar('Learn', '', '<button type="button" class="btn ghost" data-act="learn-exit" title="What you answered is kept (esc)">End session</button>');
    const y = view.scrollTop;
    view.innerHTML = `<div class="col narrow drill learn-page ${it.type === 'decode' ? 'is-decode' : ''}">
      ${drillTop(Math.round(((learnSession.idx + 1) / total) * 100), `${learnSession.idx + 1} of ${total}`)}
      <div class="d-head"><span>${esc(d.label)}</span>${d.flag || ''}</div>
      <div class="d-body">${d.body}</div>
      <div class="drill-foot">${d.foot || ''}</div>
    </div>`;
    const at = `${learnSession.idx}.${learnSession.subIdx}`;
    view.scrollTop = renderLearn.at === at ? y : 0;
    renderLearn.at = at;
    return;
  }

  if (learnSession && learnSession.done) {
    const doneN = learnSession.graded || 0;
    const goal = weeklyProgress();
    setBar('Learn');
    view.innerHTML = `<div class="col narrow">${emptyState(doneN ? ICON.check : ICON.learn, doneN ? 'Session done' : 'Nothing left to practise',
      doneN ? `You worked through ${plural(doneN, 'item')}.${goal.on ? ` ${goal.met ? 'That meets your weekly goal.' : `That is ${goal.done} of ${goal.size} sessions this week.`}` : ''}` : 'Keep reading. New items come from the words you look up.',
      `${readBtn('Go and read')}<button type="button" class="btn" data-act="learn-exit">Back to Learn</button>`, { centered: true })}</div>`;
    refreshCoverage(true);
    return;
  }

  refreshCoverage();
  const { allSarfSpots, rootSpots } = rankWeakSpots({ texts, cards, limit: 4 });
  const confirmed = allSarfSpots.filter(s => s.status === 'confirmed').slice(0, 4);
  const checking = allSarfSpots.filter(s => s.status === 'suspected').slice(0, 4);
  const unknownRootSpots = rootSpots.filter(r => !isRootKnown(r.root, cards));
  const previewSess = buildLearnSession({ texts, cards, mode: learnUi.mode, maxItems: 12 });
  prefetchRootEssences(previewSess.items);
  const dueN = learnDueCount({ texts, cards });
  updateLearnBadge(cards);
  const milestone = takeMilestoneNote();

  const feed = buildHomeworkFeed({ texts, cards });
  const atlas = buildRootAtlas({ cards, texts, filter: learnUi.atlasFilter });
  const bare = atlas.items.slice(0, learnUi.atlasAll ? 200 : 10).filter(x => !x.core).map(x => x.rid).filter(x => x != null);
  if (bare.length && !hwHave(bare)) loadHw(bare).then(glossArrived, () => {});

  setBar('Learn');
  desk.classList.add('no-study'); // it changes what a click does in a text, nothing here
  const modes = [['mixed', 'Mixed'], ['decode', 'New words'], ['root', 'Roots'], ['sarf', 'Forms'], ['tashkil', 'Vowels']];
  if (feed.missed.length) modes.push(['missed', 'Missed']);
  const n = previewSess.items.length;
  const goal = weeklyProgress();
  const start = `<section class="learn-start">
    <div class="seg" role="group" aria-label="What to practise">${modes.map(([m, l]) => `<button type="button" aria-pressed="${learnUi.mode === m}" data-act="learn-mode" data-mode="${m}">${l}</button>`).join('')}</div>
    <div class="learn-go">${n ? `<button type="button" class="btn primary lg" data-act="learn-start">Start <kbd aria-label="Return">${ICON.ret}</kbd></button><span class="muted small">${plural(n, 'item')}${dueN && learnUi.mode === 'mixed' ? `<span class="wide">, ${Math.min(dueN, n)} due</span>` : ''}</span>${goal.on ? `<span class="muted small learn-goal" title="Practice sessions this week. Resets on Monday. Missing a day costs nothing">${goal.met ? 'Weekly goal met' : `${Math.min(goal.done, goal.size)} of ${goal.size} <span class="wide">sessions </span>this week`}</span>` : ''}` : `<span class="muted">${learnUi.mode === 'mixed' ? 'Nothing to practise yet. Look up a few more words as you read.' : 'Nothing of this kind yet. Try Mixed.'}</span>`}</div>
  </section>`;

  const sec = (title, note, body, extra = '') => `<section class="sec"><div class="sec-head"><h3 class="sec-title">${title}</h3>${extra}</div>${note ? `<p class="sec-note">${note}</p>` : ''}<div class="list">${body}</div></section>`;
  // "he/it + trade" is how the analyser glues a word's parts together; the root's own meaning reads better than that.
  const eqGloss = d => cleanGloss((/ \+ /.test(d.gloss || '') && d.rootCore?.replace(/^[IVX]+ /, '')) || d.gloss || d.rootCore || '').replace(/\bo\.s\./g, 'oneself').replace(/…$|\.{3}$/, '');
  const eqRow = (d, tag, cls) => `<button type="button" class="row spot-row" data-q="${esc(d.headword || d.word)}" data-full="1">
      <span class="row-ar" lang="ar">${esc(openPair(d.word))}</span>
      <span class="row-main">${mixAr(eqGloss(d))}<span class="spot-ev">Root&ensp;${arSpan(d.rootLetters)}${d.form ? `<span class="spot-form">Form ${esc(d.form)}</span>` : ''}</span></span>
      <span class="tag ${cls}">${tag}${ICON.next}</span></button>`;
  const slip = d => (!d.rootOk ? 'root' : d.formOk === false ? 'form' : d.conjOk === false ? 'pronoun' : '');
  const missedWords = new Set(feed.missed.map(m => norm(m.word)));
  const decoded = feed.recent.filter(d => !missedWords.has(norm(d.word))).slice(0, 6);

  const oneWazn = feed.unlocks.length > 1 && feed.unlocks.every(u => u.wazn === feed.unlocks[0].wazn) ? feed.unlocks[0].wazn : '';
  const homework = [
    feed.missed.length ? sec('Words that caught you out', '', feed.missed.map(m => eqRow(m, `Missed the ${slip(m)}`, 'miss')).join(''), `<button type="button" class="btn sm" data-act="learn-missed">Practise ${feed.missed.length === 1 ? 'it' : 'these'}</button>`) : '',
    decoded.length ? sec('Words you tried while reading', '', decoded.map(d => eqRow(d, d.bypassed ? 'Skipped to the answer' : slip(d) ? `Missed the ${slip(d)}` : 'Got it', d.bypassed ? '' : slip(d) ? 'miss' : 'known')).join('')) : '',
    feed.unlocks.length ? sec('Words you nearly know', `You already know their roots${oneWazn ? `. All are on the pattern ${arSpan(oneWazn)}` : ''}.`, feed.unlocks.map(u => `<button type="button" class="row spot-row" data-q="${esc(u.word)}" data-full="1">
      <span class="row-ar" lang="ar">${esc(u.word)}</span><span class="row-main">${mixAr(u.gloss)}<span class="spot-ev">${u.knownSib ? `Same root as ${arSpan(clearOfKaf(u.knownSib))}` : `Root&ensp;${arSpan(u.letters)}`}</span></span>
      <span class="tag">${oneWazn ? '' : `Pattern ${arSpan(u.wazn)}`}${ICON.next}</span></button>`).join('')) : '',
  ].join('');

  const preview2 = coverageState.preview?.length ? sec('New roots on your next page', '', coverageState.preview.map(r => `<button type="button" class="row spot-row one" data-q="${esc(r.letters)}" data-full="1">
      <span class="row-ar" lang="ar">${esc(r.letters)}</span><span class="row-main">${mixAr(cleanGloss(r.hint || ''))}</span><span class="row-meta">${r.onPage > 1 ? `${r.onPage} times` : 'Once'}${r.inTexts > 1 ? `, and in ${r.inTexts} texts` : ''}</span></button>`).join('')) : '';

  const practise = (kind, key, ar, title, ev, label = 'Practise') => `<button type="button" class="row spot-row" data-act="learn-focus" data-kind="${kind}" data-key="${esc(key)}">
      <span class="row-ar" lang="ar">${esc(ar)}</span><span class="row-main">${title}<span class="spot-ev">${mixAr(ev)}</span></span><span class="btn sm">${label}</span></button>`;
  // The words themselves say more than a count of slips.
  const slipWords = x => [...new Set((x.encounters || []).map(e => e.word).filter(Boolean))].slice(0, 3).join('، ');
  // When every row comes from the same word, say the word once above and let each row show what it tests.
  const oneSlip = checking.length > 1 && new Set(checking.map(slipWords)).size === 1 ? slipWords(checking[0]) : '';
  const slips = (x, shared) => { const w = slipWords(x); return shared ? `Such as ${x.bucket.paradigm.slice(0, 2).map(p => p.ar).join('، ')}` : w ? `You looked up ${w}` : x.evidence; };
  const spots = [
    confirmed.length ? sec('Forms that slow you down', '', confirmed.map(x => practise('sarf', x.id, x.bucket.arTitle, esc(x.bucket.title), slips(x))).join('')) : '',
    checking.length ? sec('Worth checking', `You knew the root but still looked ${oneSlip ? `${arSpan(oneSlip)} up` : 'these up'}. A few questions show which part is the problem.`, checking.map(x => practise('sarf', x.id, x.bucket.arTitle, esc(x.bucket.title), slips(x, !!oneSlip), 'Check')).join('')) : '',
    unknownRootSpots.length ? sec('Roots you keep meeting', '', unknownRootSpots.map(r => practise('root', r.root, r.letters, mixAr(r.hwHint ? hintLine(r.hwHint) : 'Learn its core meaning'), cap(r.evidence.replace(/ · /g, ', ')))).join('')) : '',
  ].join('');

  const filters = [['all', 'All'], ['partial', 'Started'], ['weak', 'Weak letters'], ['freq', 'Common in the Qur’an']]
    .filter(([k]) => k === 'all' || k === learnUi.atlasFilter || (atlas.counts[k] && atlas.counts[k] < atlas.counts.all));
  const FORMS = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const atlasHtml = atlas.counts.all ? `<section class="sec"><div class="sec-head"><h3 class="sec-title">Your roots</h3>
      <div class="seg" role="group" aria-label="Show">${filters.map(([k, l]) => `<button type="button" aria-pressed="${learnUi.atlasFilter === k}" data-act="atlas-filter" data-filter="${k}">${l} <span class="n">${atlas.counts[k]}</span></button>`).join('')}</div></div>
      <p class="sec-note">Verb forms each root has. <b class="f-known">Bold</b> ones you know, <b class="f-weak">amber</b> ones trip you up.</p>
      ${atlas.items.length ? `<div class="list"><div class="list-head root-row" aria-hidden="true"><span>Root</span><span>Core meaning</span><span class="root-forms">Verb forms</span><span class="row-meta">In the Qur’an</span></div>
        ${atlas.items.slice(0, learnUi.atlasAll ? 200 : 10).map(x => { const by = new Map(x.dictForms.map(f => [f.roman, f])); return `<div class="row root-row" data-go="#/entry/${encodeURIComponent(x.letters)}" role="link" tabindex="0">
        <span class="row-ar" lang="ar">${esc(x.letters)}</span>
        <span class="row-main">${mixAr(cap(cleanGloss(x.core || '')))}</span>
        <span class="root-forms">${FORMS.map(r => { const f = by.get(r); return f ? `<i class="${esc(f.status)}" title="Form ${esc(r)}${f.word ? ` ${esc(f.word)}` : ''}${f.sense ? `, ${esc(f.sense)}` : ''}">${r}</i>` : '<i aria-hidden="true"></i>'; }).join('')}</span>
        <span class="row-meta">${x.quran ? `${x.quran}×` : ''}</span>
        <span class="row-acts"><button type="button" class="btn sm" data-act="learn-focus" data-kind="atlas-root" data-key="${esc(x.root)}">Practise</button></span>
      </div>`; }).join('')}</div>${!learnUi.atlasAll && atlas.items.length > 10 ? `<button type="button" class="btn ghost atlas-more" data-act="atlas-all">Show all ${atlas.items.length}</button>` : ''}`
      : '<p class="none">No roots of this kind yet.</p>'}</section>` : '';

  const hasAnything = n || homework || spots || atlas.counts.all;
  view.innerHTML = `<div class="col learn-page">
    ${!hasAnything ? pageHead('Learn') + emptyState(ICON.learn, 'Nothing to practise yet', `${db.texts.length ? 'Look' : 'Add a text and look'} up words as you read. Once a root is familiar, its other words show up here for you to work out.`, `${readBtn()}${db.texts.length ? '<button type="button" class="btn" data-act="new-text">New text</button>' : importPdfBtn()}`)
    : `${coverageHeroHtml()}
    ${milestone ? `<p class="note-bar">You can now read <bdi>${esc(milestone.title || 'a page')}</bdi> almost entirely on your own.</p>` : ''}
    ${start}${homework}${spots}${preview2}${atlasHtml}`}
  </div>`;
}

function probeResultHtml(it) {
  const total = it.questions.length, right = learnSession.probeRight || 0;
  const pass = right >= Math.ceil((total * 2) / 3);
  return `<p><strong>${right} of ${total}.</strong> ${pass ? 'This form is fine. It was the words you didn’t know, not the form.' : `Worth practising: ${esc(it.bucket.title)} joins your weak spots.`}</p>`;
}

// ---------- Browse: flip through a folder without grading ----------
let browse = null;
function renderBrowse() {
  const all = liveCards();
  const T = folderTree();
  const scope = route().arg || '';
  const folder = scope ? T.byId.get(scope) : null;
  if (scope && !folder) return go('#/vocab');
  const pool = scope ? cardsInFolder(scope, T, all) : all;
  if (!browse || browse.scope !== scope) browse = { scope, i: 0, flipped: false };
  browse.i = Math.max(0, Math.min(browse.i, pool.length - 1));
  const backHref = folder ? `#/vocab/${encodeURIComponent(scope)}` : '#/vocab';
  setBar('Flashcards', `${folder ? `<bdi>${esc(folder.name)}</bdi>` : ''}<span class="bar-note" title="Flashcards don’t change your reviews">Practice only</span>`, `<a class="btn ghost" href="${backHref}">Done</a>`);
  if (!pool.length) {
    view.innerHTML = `<div class="col narrow">${emptyState(ICON.vocab, 'Nothing to browse yet', 'Words you save while reading can be leafed through here, without grading.', `${readBtn()}<a class="btn" href="${backHref}">Back</a>`, { centered: true })}</div>`;
    return;
  }
  const card = pool[browse.i];
  view.innerHTML = `<div class="col narrow drill">
    ${drillTop(((browse.i + 1) / pool.length) * 100, `${browse.i + 1} of ${pool.length}`)}
    ${cardFaceHtml(card, browse.flipped)}
    <div class="drill-foot"><div class="browse-nav">
      <button type="button" class="btn lg" data-act="browse-prev" ${browse.i ? '' : 'disabled'}><kbd>←</kbd> Previous</button>
      ${browse.flipped ? '<button type="button" class="btn lg" data-act="flip">Hide meaning <kbd>Space</kbd></button>' : flipBtn}
      <button type="button" class="btn lg" data-act="browse-next" ${browse.i < pool.length - 1 ? '' : 'disabled'}>Next <kbd>→</kbd></button>
    </div></div>
  </div>`;
}
function stepBrowse(d) {
  if (!browse) return;
  browse.i += d;
  browse.flipped = false;
  renderBrowse();
}

// ---------- Texts library ----------
const textsUi = { q: '', kind: 'all', sort: 'added', renaming: '' };
const KIND_TABS = { all: 'All', scan: 'Scans', paste: 'Pasted', sample: 'Samples' };
function dateGroup(t) {
  const d0 = new Date();
  d0.setHours(0, 0, 0, 0);
  const s = d0.getTime();
  if (t >= s) return 'Today';
  if (t >= s - DAY) return 'Yesterday';
  const now = new Date();
  if (new Date(t).getMonth() === now.getMonth() && new Date(t).getFullYear() === now.getFullYear()) return `Earlier in ${now.toLocaleDateString(undefined, { month: 'long' })}`;
  return new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}
function textSnippet(body, q) {
  const flat = String(body).replace(/[*_#>`]+/g, '').replace(/\s+/g, ' ').trim();
  const i = q ? flat.indexOf(q) : -1;
  if (i < 0) return esc(flat.length > 220 ? `${flat.slice(0, 220).replace(/\s+\S*$/, '')}…` : flat);
  const s = Math.max(0, flat.lastIndexOf(' ', Math.max(0, i - 40)));
  return (s ? '…' : '') + esc(flat.slice(s, i)) + `<mark>${esc(flat.slice(i, i + q.length))}</mark>` + esc(flat.slice(i + q.length, i + q.length + 160));
}
// Shorten to whole words. Cutting a joined Arabic word leaves a stump that reads as a different word.
function fitWords(el) {
  const over = () => el.scrollWidth > el.clientWidth + 1 || (el.matches('.desk-excerpt') && el.scrollHeight > el.clientHeight + 4);
  if (el.firstElementChild || !over()) return;
  const words = el.textContent.replace(/…$/, '').split(' ');
  let lo = 1, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    el.textContent = `${wholeVerses(words.slice(0, mid).join(' '), true)}…`;
    if (over()) hi = mid - 1; else lo = mid;
  }
  el.textContent = `${wholeVerses(words.slice(0, lo).join(' '), true).replace(/[\s،؛:.]+$/, '')}…`;
}
function textRowHtml(t, q) {
  const words = (t.body.match(WORD_RE) || []).length;
  const ar = isAr(t.title);
  const at = textsUi.sort === 'opened' ? t.opened || t.created : t.created, near = /^(Today|Yesterday)$/.test(dateGroup(at));
  const when = near ? new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `<div class="row tx-row" data-go="#/text/${t.id}" role="link" tabindex="0">
    <div class="tx-main">
      ${textsUi.renaming === t.id
        ? `<input type="text" class="field tx-rename" id="tx-rename" value="${esc(t.title)}" dir="auto" maxlength="120" aria-label="Title">`
        : `<span class="tx-title ${ar ? 'row-ar" lang="ar' : ''}" dir="auto">${esc(t.title)}</span>`}
      <span class="tx-snippet" lang="ar" dir="rtl">${textSnippet(t.body, q)}</span>
    </div>
    <span class="row-meta"><span title="${textsUi.sort === 'opened' ? 'Opened' : 'Added'}">${when}</span><span class="tx-kind">${KIND_LABEL[textKind(t)]}, ${plural(words, 'word')}</span></span>
    <span class="row-acts">
      <button type="button" class="icon-btn sm" data-act="rename-text" data-id="${t.id}" title="Rename" aria-label="Rename ${esc(t.title)}">${ICON.edit}</button>
      <button type="button" class="icon-btn sm danger" data-act="del-text" data-id="${t.id}" title="Delete" aria-label="Delete ${esc(t.title)}">${ICON.trash}</button>
    </span>
  </div>`;
}
function renderTexts() {
  const all = db.texts;
  const kinds = { all: all.length, scan: 0, paste: 0, sample: 0 };
  for (const t of all) kinds[textKind(t)]++;
  if (!kinds[textsUi.kind]) textsUi.kind = 'all';
  const q = textsUi.q.trim(), nq = norm(q), lq = q.toLowerCase();
  const key = textsUi.sort === 'opened' ? 'opened' : 'created';
  const list = all
    .filter(t => (textsUi.kind === 'all' || textKind(t) === textsUi.kind)
      && (!q || t.title.toLowerCase().includes(lq) || !!(nq && (norm(t.title).includes(nq) || norm(t.body).includes(nq)))))
    .sort((a, b) => b[key] - a[key]);
  const was = document.activeElement?.id, caret = document.activeElement?.selectionStart;
  setBar('Texts', '', all.length ? `<span class="toolbar">${!native() ? '<button type="button" class="btn" data-act="scan-image">Scan picture</button>' : ''}<button type="button" class="btn primary" data-act="new-text">${ICON.plus}<span class="lbl">New text</span></button></span>` : '');
  if (!all.length) {
    view.innerHTML = `<div class="col">${pageHead('Texts')}${emptyState(ICON.text, 'Add your first text', 'Paste an Arabic passage, or a picture of one, and every word becomes clickable. PDFs open in Books.', `${newTextBtn}${importPdfBtn()}`)}${sampleLink}</div>`;
    return;
  }
  const groups = [];
  for (const t of list) {
    const g = dateGroup(t[key]);
    if (groups.at(-1)?.g !== g) groups.push({ g, items: [] });
    groups.at(-1).items.push(t);
  }
  const shownKinds = Object.keys(KIND_TABS).filter(k => k === 'all' || kinds[k]);
  view.innerHTML = `<div class="col">
    ${pageHead('Texts', `${plural(all.length, 'text')}, ${plural(all.reduce((n, t) => n + (t.body.match(WORD_RE) || []).length, 0), 'word')}`)}
    <div class="toolbar">
      ${searchHtml('t-filter', 'Search titles and passages', textsUi.q)}
      ${shownKinds.length > 2 ? `<div class="seg" role="group" aria-label="Show">${shownKinds.map(k =>
        `<button type="button" data-tkind="${k}" aria-pressed="${textsUi.kind === k}">${KIND_TABS[k]}</button>`).join('')}</div>` : ''}
      <select class="field" id="t-sort" aria-label="Sort by">
        <option value="added" ${key === 'created' ? 'selected' : ''}>Recently added</option>
        <option value="opened" ${key === 'opened' ? 'selected' : ''}>Last opened</option>
      </select>
    </div>
    ${groups.length ? groups.map(({ g, items }) => `<section class="sec tx-group"><h3 class="sec-title">${esc(g)}</h3><div class="list">${items.map(t => textRowHtml(t, q)).join('')}</div></section>`).join('')
      : `<p class="none">No text matches “${esc(q)}”.</p>`}
  </div>`;
  $$('.tx-snippet', view).slice(0, 60).forEach(fitWords);
  const fi = $('#t-filter');
  if (fi) {
    fi.oninput = () => { textsUi.q = fi.value; renderTexts(); };
    if (was === 't-filter') { fi.focus(); fi.setSelectionRange(caret, caret); }
  }
  const so = $('#t-sort');
  if (so) so.onchange = () => { textsUi.sort = so.value; renderTexts(); };
  $$('[data-tkind]', view).forEach(b => { b.onclick = () => { textsUi.kind = b.dataset.tkind; renderTexts(); }; });
  const rn = $('#tx-rename');
  if (rn) {
    rn.focus();
    rn.select();
    const done = save => {
      if (!textsUi.renaming) return;
      const tx = db.texts.find(x => x.id === textsUi.renaming);
      textsUi.renaming = '';
      const v = rn.value.trim().slice(0, 120);
      if (save && tx && v && v !== tx.title) { tx.title = v; persist(); toast('Renamed'); }
      renderTexts();
      renderTextList();
    };
    rn.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); done(true); }
      else if (e.key === 'Escape') { e.preventDefault(); done(false); }
    };
    rn.onblur = () => done(true);
  }
}
function deleteText(tx, after, undo) {
  const idx = db.texts.indexOf(tx);
  if (idx < 0) return;
  db.texts.splice(idx, 1);
  persist();
  if (curText === tx) curText = null;
  after();
  toast(`Deleted “${tx.title}”`, { label: 'Undo', run: () => { db.texts.splice(Math.min(idx, db.texts.length), 0, tx); persist(); undo(); } });
}
function grade(g) {
  const card = liveCards().find(c => c.id === session?.queue[0]);
  if (!card || !session.flipped) return;
  const next = { ...card };
  schedule(next, g);
  const now = Date.now();
  if (Store) {
    Store.mutate(d => {
      d.reviews[card.id] = reviewRecord(next, now);
    });
  }
  session.queue.shift();
  if (g === 1) session.queue.push(card.id);
  else session.reviewed++;
  session.flipped = false;
  refreshKnown(); renderReview();
}

// ---------- History (synced with live QamusStore) ----------
const historyUi = { q: '', unsaved: false };
function renderHistory() {
  const hist = liveHistory();
  const byWord = new Map(liveCards().flatMap(c => [[norm(c.w), c], [norm(c.head), c]]));
  const times = new Map(independenceSummary().stickyWords.map(x => [norm(x.w), x.lookups]));
  setBar('History');
  if (!hist.length) {
    view.innerHTML = `<div class="col history-page">${pageHead('History')}${emptyState(ICON.history, 'No lookups yet', 'Every word you look up is kept here, so you can find it again or save it later.', `<button type="button" class="btn primary" data-act="palette">Look up a word <kbd>⌘K</kbd></button>`)}</div>`;
    return;
  }
  const q = historyUi.q.trim(), nq = norm(q), lq = q.toLowerCase();
  const rows = hist.map(h => {
    const card = byWord.get(norm(h.q)), root = /^\S(?: \S){1,4}$/.test(h.q);
    return { h, card, root, gl: card?.gloss || h.g || wordGloss(h.q) };
  }).filter(x => (!historyUi.unsaved || !x.card) && (!q || (nq && norm(x.h.q).replace(/ /g, '').includes(nq.replace(/ /g, ''))) || (x.gl || '').toLowerCase().includes(lq) || x.h.q.toLowerCase().includes(lq)));
  const groups = [];
  for (const x of rows) {
    const g = dateGroup(x.h.t || Date.now());
    if (groups.at(-1)?.g !== g) groups.push({ g, items: [] });
    groups.at(-1).items.push(x);
  }
  const was = document.activeElement?.id, caret = document.activeElement?.selectionStart;
  view.innerHTML = `<div class="col history-page">${pageHead('History', `${plural(hist.length, 'word')} looked up`)}
    <div class="toolbar">${searchHtml('h-filter', 'Search words and meanings', historyUi.q)}
      <div class="seg" role="group" aria-label="Show"><button type="button" data-hist="all" aria-pressed="${!historyUi.unsaved}">All</button><button type="button" data-hist="unsaved" aria-pressed="${historyUi.unsaved}">Not saved</button></div></div>
    ${groups.map(({ g, items }) => `<section class="sec date-group"><h2 class="sec-title">${esc(g)}</h2><div class="list">${items.map(({ h, card, root, gl }) =>
    `<div class="row h-row" data-go="#/entry/${encodeURIComponent(h.q)}" role="link" tabindex="0"><span class="${isAr(h.q) ? 'row-ar" lang="ar' : 'h-en'}">${esc(shown(h.q))}</span><span class="row-main">${gl ? mixAr(card?.gloss ? card.gloss : cleanGloss(gl)) + (times.get(norm(h.q)) > 1 ? `<span class="times">${times.get(norm(h.q))} times</span>` : '') : gl === '' && atLeast('morph') ? `<span class="muted">${isAr(h.q) ? 'Not in the dictionaries' : 'English search'}</span>` : ''}</span>${card ? `<span class="tag" title="Saved" role="img" aria-label="Saved">${ICON.saved}</span>` : gl ? `<button type="button" class="icon-btn sm h-save" data-act="save-hist" data-w="${esc(h.q)}" title="Save to vocabulary" aria-label="Save ${esc(h.q)}">${ICON.save}</button>` : '<span></span>'}<span class="row-meta">${clock(h.t)}</span></div>`).join('')}</div></section>`).join('') || '<p class="none">Nothing matches.</p>'}
    <button type="button" class="btn ghost clear-hist" data-act="clear-history">Clear history</button></div>`;
  const fi = $('#h-filter');
  fi.oninput = () => { historyUi.q = fi.value; renderHistory(); };
  if (was === 'h-filter') { fi.focus(); fi.setSelectionRange(caret, caret); }
  $$('[data-hist]', view).forEach(b => { b.onclick = () => { historyUi.unsaved = b.dataset.hist === 'unsaved'; renderHistory(); }; });
}
// The meaning you saved, then the one you saw, then the dictionary's: cut to whole senses for a one-line row.
const rowGloss = (h, saved) => { const mine = saved.get(norm(h.q)); return firstSenses(mine || cleanGloss(h.g || '') || wordGloss(h.q) || '', mine ? 60 : 48); };
// A short meaning for a word you never saved, from whatever dictionary data is already loaded.
const glossCache = new Map();
function wordGloss(q) {
  if (!atLeast('morph')) return '';
  const k = norm(q);
  if (!glossCache.has(k)) {
    let g = '', pending = '';
    try {
      const res = resolveWithHamzaFallback(q);
      if (res.kind === 'roots') {
        const m = buildModel(res.q || q, res), a = m.answers[0], need = m.sources?.roots || [];
        if (need.length && !hwHave(need)) { pending = null; loadHw(need).then(glossArrived, () => {}); }
        // The parse knows this exact form (الفقراء "poor"); the dictionary line may open with a different word spelled alike.
        const stem = m.parses[0]?.segments.find(x => x.role === 'stem')?.gloss || '';
        const same = a && norm(a.head) === norm(q).replace(/^ال/, '');
        const verb = /^(PV|IV|CV)/.test(res.opt?.parses?.[0]?.stem?.[1] || '');
        g = (!same && /^[a-z]/i.test(stem) ? stem.split(/;/)[0].trim().replace(/^(?!to )/, verb ? 'to ' : '') : '') || (a?.source === 'particle' ? [...String(a.gloss || '').matchAll(/["“]([^"”]+)["”]/g)].slice(0, 4).map(x => x[1]).join(', ') || cleanGloss(a.gloss) : senseLine(plain(a?.html || a?.gloss || ''), a?.tr));
      }
    } catch {}
    if (g) glossCache.set(k, g);
    return g || pending;
  }
  return glossCache.get(k);
}
// Meanings arrive in batches, so redraw once for all of them.
function glossArrived() {
  clearTimeout(glossArrived.t);
  glossArrived.t = setTimeout(() => {
    const r = route().name, y = view.scrollTop;
    if (r === 'history') renderHistory(); else if (r === 'desk') renderDesk(); else if (r === 'learn' && !learnSession) renderLearn(); else return;
    view.scrollTop = y;
  }, 60);
}
const clock = t => (dateGroup(t) === 'Today' || dateGroup(t) === 'Yesterday'
  ? new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }));
const emptyState = (icon, title, body, actions = '', { centered = false } = {}) => `<div class="state-empty${centered ? ' centered' : ''}"><div class="state-icon">${icon}</div><h3>${title}</h3><p>${body}</p>${actions ? `<div class="state-actions">${actions}</div>` : ''}</div>`;

// ---------- Palette ----------
const COMMANDS = [
  { id: 'new-text', label: 'New text', key: '⌘N', icon: ICON.plus },
  { id: 'import-book', label: 'Import PDF', key: '⌘O', icon: ICON.download, native: true },
  { id: 'study', label: 'Study mode', key: '⇧⌘S', icon: ICON.steps },
  { id: 'focus', label: 'Focus mode', key: '⌘\\', icon: ICON.expand },
  { id: 'toggle-theme', label: 'Switch between light and dark', icon: ICON.half },
  { id: 'go-desk', label: 'Desk', icon: ICON.desk },
  { id: 'go-texts', label: 'Texts', icon: ICON.text },
  { id: 'go-books', label: 'Books', icon: ICON.book },
  { id: 'go-review', label: 'Review', icon: ICON.review },
  { id: 'go-learn', label: 'Learn', icon: ICON.learn },
  { id: 'go-vocab', label: 'Vocabulary', icon: ICON.vocab },
  { id: 'go-history', label: 'History', icon: ICON.history },
  { id: 'settings', label: 'Settings', icon: ICON.settings },
];
// A switch says what choosing it will do now.
const cmdLabel = c => (c.id === 'study' ? `Turn ${getStudyMode() ? 'off' : 'on'} study mode`
  : c.id !== 'focus' ? c.label
  : /^(text|book)$/.test(route().name) ? (db.settings.focusMode ? 'Leave focus mode' : 'Enter focus mode') : db.settings.focusMode ? 'Show sidebar' : 'Hide sidebar');
const cmdIcon = c => (c.id === 'focus' && !/^(text|book)$/.test(route().name) ? ICON.panel : c.icon);
const cmdSec = c => (/^(new-text|import-book|study|focus|toggle-theme)$/.test(c.id) ? 'Actions' : 'Go to');
let palItems = [], palSel = 0;
let palStudyBypass = '';
let palStudyState = { q: '', input: '', feedback: '', misses: 0, challenge: null };

function parseRootFormQuery(q) {
  const m = String(q || '').trim().match(/^([\u0621-\u064A\s]{2,9})\s+(?:form\s+)?(10|[1-9]|x|ix|viii|vii|vi|v|iv|iii|ii|i)$/i);
  if (!m) return null;
  const rk = m[1].replace(/\s+/g, '');
  if (rk.length < 2 || rk.length > 4) return null;
  const numMap = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI', 7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X' };
  const rawForm = m[2].toUpperCase();
  const roman = numMap[rawForm] || rawForm;
  if (!VERB_PATTERNS[roman]) return null;
  const spaced = [...rk].join(' ');
  return { root: rk, letters: spaced, roman, wazn: VERB_PATTERNS[roman].wazn, sense: VERB_PATTERNS[roman].sense };
}

function submitPaletteRoot(guess) {
  const ch = palStudyState.challenge;
  const q = palStudyState.q;
  if (!ch || !q) return;
  palStudyState.input = String(guess || '').trim();
  if (checkRootGuess(palStudyState.input, ch.rootLetters)) {
    recordDecodeAttempt({
      word: q,
      headword: q,
      rootLetters: ch.rootLetters,
      rootType: ch.rootType,
      rootOk: true,
      bypassed: false,
      gloss: ch.rootCore || '',
    });
    palStudyBypass = '';
    palStudyState = { q: '', input: '', feedback: '', misses: 0, challenge: null };
    closePalette();
    openWord(q, false, { studyResolved: true });
    toast(`Root ${ch.rootLetters} ✓`);
    return;
  }
  palStudyState.misses += 1;
  palStudyState.feedback = explainRootMiss(palStudyState.input, ch.rootLetters, q);
  updatePalette();
  setTimeout(() => $('#pal-root-inp')?.focus(), 0);
}

function openPalette(prefill = '') {
  $('#palette').hidden = false;
  palStudyBypass = '';
  palStudyState = { q: '', input: '', feedback: '', misses: 0, challenge: null };
  const inp = $('#palette-q');
  inp.value = prefill;
  inp.focus();
  updatePalette();
}
function closePalette() { $('#palette').hidden = true; }
function updatePalette() {
  const q = $('#palette-q').value.trim();
  $('#palette-q').toggleAttribute('data-ar', isAr(q));
  const items = [];
  if (!q) {
    palStudyState = { q: '', input: '', feedback: '', misses: 0, challenge: null };
    const seen = new Set(), saved = new Map(liveCards().flatMap(c => [[norm(c.w), c.gloss], [norm(c.head), c.gloss]]));
    liveHistory().filter(h => !seen.has(norm(h.q)) && seen.add(norm(h.q))).slice(0, 3)
      .forEach(h => items.push({ type: 'word', sec: 'Recent', q: h.q, ar: shown(h.q), g: rowGloss(h, saved), k: ago(h.t) }));
    const here = { ...route() }.name;
    COMMANDS.filter(c => (!c.native || native()) && c.id !== `go-${here}` && c.id !== here).forEach(c => items.push({ type: 'cmd', sec: cmdSec(c), ...c, label: cmdLabel(c), icon: cmdIcon(c) }));
  } else {
    const rfQuery = parseRootFormQuery(q);
    // Study mode search interception: ask for the 3-letter root when searching an inflected surface form
    if (!rfQuery && getStudyMode() && isAr(q) && !/\s/.test(q) && palStudyBypass !== q && atLeast('morph')) {
      const bareNorm = norm(q);
      const isDirectRoot = !!(state.hwNorm?.get(bareNorm)?.some(e => e[3]));
      if (!isDirectRoot) {
        let ch = null;
        try {
          const res = resolveWithHamzaFallback(q);
          if (res?.kind === 'roots') {
            const m = buildModel(res.q || q, res);
            ch = buildStudyChallenge({ word: q, model: m });
          }
        } catch {}
        if (ch?.active && norm(ch.root) !== bareNorm) {
          if (palStudyState.q !== q) {
            palStudyState = { q, input: '', feedback: '', misses: 0, challenge: ch };
          } else {
            palStudyState.challenge = ch;
          }
          palItems = [];
          palSel = 0;
          $('#palette-list').innerHTML = `<li class="pal-study-gate" role="region" aria-label="Study mode root check">
            <div class="psg-head"><span>Study mode</span><span><kbd>⇧↵</kbd> skip</span></div>
            <p class="psg-ask">What is the root of ${arSpan(q)}?</p>
            <div class="root-form">
              <input id="pal-root-inp" class="field root-inp" dir="rtl" lang="ar" type="text" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Root" value="${esc(palStudyState.input || '')}" placeholder="ك ت ب">
              <button type="button" class="btn primary" data-act="pal-root-check">Check</button>
              <button type="button" class="btn ghost" data-act="pal-bypass">Skip</button>
            </div>
            ${palStudyState.feedback ? `<p class="fb miss">${esc(palStudyState.feedback)}</p>` : ''}
          </li>`;
          return;
        }
      }
    }

    if (rfQuery) {
      items.push({
        type: 'root-form',
        q: rfQuery.letters,
        form: rfQuery.roman,
        ar: rfQuery.letters,
        g: `Form ${rfQuery.roman}, ${rfQuery.wazn}: ${rfQuery.sense}`,
        k: 'Hans Wehr',
      });
    }
    const rows = atLeast('index') ? suggestions(rfQuery ? rfQuery.letters : q) : [];
    const K = { p: 'Particle', h: 'Hans Wehr', f: 'Hans Wehr', b: 'Lexicon', w: 'Wiktionary', l: 'Lane' };
    const families = new Set();
    rows.forEach(r => {
      const raw = glossFor(r, () => { if (!$('#palette').hidden) updatePalette(); });
      const it = { type: 'word', q: r[1], ar: r[1], tr: '', g: raw, k: K[r[2]] || '' };
      if (r[2] === 'h') {
        const e = state.byId.get(+r[3]);
        Object.assign(it, { ar: withVowels(e[1], e[6]), tr: e[6] || '', g: senseLine(plain(stripHead(e)), e[6], 44), k: wordKind({ source: 'hw', head: e[1], tr: e[6], html: stripHead(e) }) || 'Noun' });
        families.add(e[4]);
      } else if (r[2] === 'f') {
        const f = state.HW.forms[+r[3]];
        Object.assign(it, { tr: translit(f[2] || ''), g: senseLine(plain(f[3] || ''), '', 44), k: `Verb, Form ${f[1]}` });
      } else if (r[2] === 'l') Object.assign(it, { sec: 'Lane’s Lexicon', ar: [...r[3]].join(' '), g: 'Lane’s full article on this root', k: 'Root', lane: true });
      items.push(it);
    });
    // Three letters that make a root: say so, under the words.
    let rootItem = null;
    const rootRow = isAr(q) && !rfQuery && resolveQuery(q), rootId = rootRow?.kind === 'roots' && rootRow.roots?.[0], rootE = rootId != null && rootId !== false && state.byId.get(rootId);
    if (rootE && [...norm(q)].length === 3 && norm(rootE[1]) === norm(q)) { const spaced = [...rootE[1]].join(' '); rootItem = { type: 'word', q: spaced, ar: spaced, tr: '', g: 'Every verb form and word from this root', k: 'Root' }; }
    // كتب is also the plural of كتاب, which no headword says.
    if (isAr(q) && !/\s/.test(q)) {
      const bare = norm(q), re = /pl\. ([\u0600-\u06FF]+) ([^\s,;<(]+)/;
      for (const rid of families) for (const e of state.kids.get(rid) || []) {
        const pl = plain(stripHead(e)).slice(0, 90).match(re);
        if (!pl || norm(pl[1]) !== bare || norm(e[1]) === bare) continue;
        const at = items.findIndex(x => x.tr && norm(x.q) === bare) + 1;
        items.splice(at || 1, 0, { type: 'word', q: e[1], ar: withVowels(pl[1], pl[2]), tr: pl[2], g: senseLine(plain(stripHead(e)), e[6], 40), k: `Plural of ${withVowels(e[1], e[6])}` });
        break;
      }
    }
    if (rootItem) items.push(rootItem);
    items.sort((x, y) => !!x.sec - !!y.sec); // Lane's own section goes last
    if (!isAr(q)) items.push({ type: 'word', q, ar: '', g: `Find Arabic words for “${q}”`, k: '', icon: ICON.search });
    else if (!items.length) items.push({ type: 'word', q, ar: q, g: 'Look up', k: '' });
    if (/\s/.test(q) && isAr(q) && !rfQuery) items.push({ type: 'cmd', id: 'paste-as-text', label: 'Open as a text', icon: ICON.text, payload: q });
    const ql = q.toLowerCase(), nq = norm(q);
    (db.texts || []).filter(t => t.title.toLowerCase().includes(ql) || (nq.length > 1 && norm(t.title).includes(nq))).slice(0, 3)
      .forEach(t => items.push({ type: 'go', sec: 'Texts', label: t.title, href: `#/text/${t.id}`, icon: ICON.text, when: t.opened ? ago(t.opened) : '' }));
    pdfBooks.filter(b => b.title.toLowerCase().includes(ql) || (nq.length > 1 && norm(b.title).includes(nq))).slice(0, 3)
      .forEach(b => items.push({ type: 'go', sec: 'Texts', label: b.title, href: `#/book/${encodeURIComponent(b.id)}/${b.lastPage || 1}`, icon: ICON.book, when: `Page ${b.lastPage || 1}` }));
    COMMANDS.filter(c => (!c.native || native()) && `${c.label} ${cmdLabel(c)}`.toLowerCase().includes(ql)).forEach(c => items.push({ type: 'cmd', sec: cmdSec(c), ...c, label: cmdLabel(c), icon: cmdIcon(c) }));
  }
  palItems = items;
  palSel = 0;
  let sec = '';
  $('#palette-list').classList.toggle('has-tr', items.some(it => it.tr));
  $('#palette-list').innerHTML = items.map((it, i) => {
    const s = it.sec || (items.some(x => x.tr) ? 'Hans Wehr' : 'Dictionary'), head = s !== sec && (sec = s) ? `<li class="p-head" role="presentation">${s}</li>` : '';
    const attrs = `role="option" id="pal-${i}" data-pi="${i}" aria-selected="${i === palSel}"`;
    return head + (it.type === 'cmd' || it.type === 'go'
      ? `<li class="is-cmd" ${attrs}><span class="p-icon">${it.icon}</span><span class="p-main"${it.type === 'go' && isAr(it.label) ? ' lang="ar"' : ''}>${esc(it.label)}</span>${it.key ? `<kbd>${it.key}</kbd>` : `<span class="p-k">${esc(it.when || '')}</span>`}</li>`
      : `<li ${it.ar ? '' : 'class="is-cmd" '}${attrs}>${it.ar ? `<span class="p-ar" lang="ar">${esc(it.ar)}</span>` : `<span class="p-icon">${it.icon || ICON.search}</span>`}${it.tr ? `<span class="p-tr">${esc(it.tr)}</span>` : ''}<span class="p-main p-g">${mixAr(it.tr ? it.g : cleanGloss(it.g || '') || it.g)}</span><span class="p-k">${mixAr(esc(it.k || ''))}</span></li>`);
  }).join('') || `<li class="p-head">${atLeast('index') ? 'Nothing found' : 'Loading the dictionaries'}</li>`;
  $('#palette-q').setAttribute('aria-activedescendant', items.length ? 'pal-0' : '');
  $('#palette-list').scrollTop = 0;
  // End partway through a row, so it is plain there are more below.
  const box = $('#palette-list');
  box.style.maxHeight = '';
  let cut = box.scrollHeight > box.clientHeight + 6 && [...box.children].find(li => li.offsetTop + li.offsetHeight > box.clientHeight - 14);
  while (cut && (cut.matches('.p-head') || cut.previousElementSibling?.matches('.p-head')) && cut.previousElementSibling) cut = cut.previousElementSibling; // a heading with nothing under it looks like an empty section
  if (cut) box.style.maxHeight = `${cut.offsetTop + Math.round(cut.offsetHeight * 0.55)}px`;
  fadeMore(box);
}
function movePal(d) {
  if (!palItems.length) return;
  palSel = (palSel + d + palItems.length) % palItems.length;
  $$('#palette-list li[data-pi]').forEach(li => li.setAttribute('aria-selected', String(+li.dataset.pi === palSel)));
  $('#palette-q').setAttribute('aria-activedescendant', `pal-${palSel}`);
  $(`#palette-list li[data-pi="${palSel}"]`)?.scrollIntoView({ block: 'nearest' });
}
function runPal(i) {
  const it = palItems[i];
  if (!it) return;
  closePalette();
  if (it.type === 'go') return go(it.href);
  if (it.type === 'cmd') return command(it.id, it.payload);
  if (it.lane) { go(`#/entry/${encodeURIComponent(it.q)}?src=lane`); return; }
  if (it.type === 'root-form') { go(`#/entry/${encodeURIComponent(it.q)}?form=${encodeURIComponent(it.form)}`); return; }
  openWord(it.q);
}
function command(id, payload) {
  if (id === 'new-text') go('#/new');
  if (id === 'go-learn') { learnSession = null; go('#/learn'); }
  if (id === 'go-review') { session = null; go('#/review'); }
  if (id === 'go-vocab') go('#/vocab');
  if (id === 'go-texts') go('#/texts');
  if (id === 'go-desk') go('#/desk');
  if (id === 'go-books') go('#/books');
  if (id === 'go-history') go('#/history');
  if (id === 'import-book') post({ type: 'importBook' });
  if (id === 'study') toggleStudyMode();
  if (id === 'focus') toggleFocus();
  if (id === 'settings') openSettings();
  if (id === 'toggle-theme') {
    const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    db.settings.theme = dark ? 'light' : 'dark';
    applySettings(); persist();
  }
  if (id === 'paste-as-text') { const t = addText(payload); if (t) go('#/text/' + t.id); }
}
// In the reader, lookups go to the inspector; elsewhere they open the full entry.
function openWord(q, full = false, opts = {}) {
  if (!full && (route().name === 'text' || route().name === 'book')) { openInspector(); lookup(q, {}, opts); }
  else go('#/entry/' + encodeURIComponent(q));
}

// ---------- Panels (narrow & on-demand book inspector) ----------
const narrowInsp = () => matchMedia('(max-width: 900px)').matches;
function openInspector() {
  desk.classList.remove('insp-off');
  if (desk.classList.contains('book-mode') && !desk.classList.contains('book-insp-open')) {
    glideFrom($('.pdf-sheet', view), () => { desk.classList.add('book-insp-open'); applyPdfSheetAppearance(); });
  }
  if (narrowInsp() && !desk.classList.contains('insp-open')) {
    desk.classList.add('insp-open');
    requestAnimationFrame(() => tokens[selIndex]?.el?.scrollIntoView({ block: 'center' }));
  }
}
function closeInspector() {
  desk.classList.remove('insp-open');
  if (desk.classList.contains('book-insp-open')) {
    glideFrom($('.pdf-sheet', view), () => { desk.classList.remove('book-insp-open'); applyPdfSheetAppearance(); });
    if (tokens[selIndex]?.el) tokens[selIndex].el.classList.remove('on');
    selIndex = -1;
    cur = null;
    if (grammarTray) { grammarTray.hidden = true; grammarTray.innerHTML = ''; }
  }
  syncScrim();
}
function syncScrim() { $('#scrim').hidden = !desk.classList.contains('side-open'); }

let fitQueued = 0;
let ctxQueued = 0;
addEventListener('resize', () => { if (!ctxQueued && $('.v-ctx', view)) ctxQueued = requestAnimationFrame(() => { ctxQueued = 0; fitSentences(); }); });
addEventListener('resize', () => { if (db.settings.pdfFit && curBook && !fitQueued) fitQueued = requestAnimationFrame(() => { fitQueued = 0; applyPdfSheetAppearance(); }); });

// Focus hides the toolbar; moving the pointer brings it back for a moment, as full-screen video does.
let peekT = 0;
document.addEventListener('pointermove', e => {
  if (!db.settings.focusMode || e.pointerType === 'touch' || (!e.movementX && !e.movementY)) return;
  if (!peekT) desk.classList.add('peek');
  clearTimeout(peekT);
  peekT = setTimeout(() => { peekT = 0; desk.classList.remove('peek'); }, 1800);
}, { passive: true });

function closeMenu() {
  const m = $('#pdf-view-menu');
  if (!m || m.hidden) return false;
  m.hidden = true;
  $('[data-act="pdf-view"]')?.setAttribute('aria-expanded', 'false');
  return true;
}

// ---------- Events ----------
document.addEventListener('click', e => {
  const t = e.target;
  if (!$('#settings').hidden && !t.closest('#settings, #open-settings, #sync-status, [data-act="open-settings"]')) { closeSettings(); e.preventDefault(); return; }

  const menu = $('#pdf-view-menu');
  if (menu && !menu.hidden && !t.closest('.menu-wrap')) closeMenu();

  const w = t.closest('.passage .w, .pdf-overlay .pdf-word');
  if (w?.matches('.pdf-word') && $('.pdf-hint:not(.gone)', view)) { $('.pdf-hint', view).classList.add('gone'); try { localStorage.setItem('qamus.bookHint', '1'); } catch {} }
  if (w) return selectToken(+w.dataset.i);

  const cl = t.closest('.answer.clamp .def');
  if (cl && !t.closest('[data-q]') && !getSelection()?.toString()) { cl.parentElement.classList.toggle('open'); return; }

  const sv = t.closest('[data-save]');
  if (sv) return saveAnswer(saveables.get(sv.dataset.save));

  const cp = t.closest('[data-copy]');
  if (cp) { navigator.clipboard?.writeText(cp.dataset.copy).then(() => toast('Copied')); return; }

  const pi = t.closest('#palette-list li[data-pi]');
  if (pi) return runPal(+pi.dataset.pi);
  if (t.id === 'palette') return closePalette();

  const gr = t.closest('[data-grade]');
  if (gr) return grade(+gr.dataset.grade);

  // Selecting cards in a folder: the whole row toggles.
  const pk = t.closest('[data-pick]');
  if (pk) {
    const id = pk.dataset.pick;
    const rows = $$('[data-pick]', view).map(x => x.dataset.pick);
    const from = rows.indexOf(vocabUi.anchor), to = rows.indexOf(id);
    if (e.shiftKey && from >= 0) rows.slice(Math.min(from, to), Math.max(from, to) + 1).forEach(x => vocabUi.picked.add(x));
    else if (vocabUi.picked.has(id)) vocabUi.picked.delete(id); else vocabUi.picked.add(id);
    vocabUi.anchor = id;
    const kb = document.activeElement === pk;
    renderVocab();
    if (kb) $$('[data-pick]', view).find(x => x.dataset.pick === id)?.focus();
    return;
  }

  const q = t.closest('[data-q]');
  if (q) {
    e.preventDefault();
    const inInsp = !!q.closest('#inspector');
    if (inInsp) { lookup(q.dataset.q, {}, { fromLink: true }); return; }
    if (q.closest('.entry-view')) { go('#/entry/' + encodeURIComponent(q.dataset.q)); return; }
    return openWord(q.dataset.q, !!q.dataset.full);
  }

  const qt = t.closest('[data-quick-theme]');
  if (qt) {
    db.settings.theme = qt.dataset.quickTheme;
    persist();
    applySettings();
    return;
  }

  const a = t.closest('[data-act]');
  // Folder cards and text rows open on a click anywhere that isn't one of their own controls.
  const dg = !a && t.closest('[data-go]');
  if (dg && !t.closest('a, button, input, select, textarea')) { go(dg.dataset.go); return; }
  if (!a) {
    if (desk.classList.contains('book-insp-open') && t.closest('.pdf-stage')
      && !t.closest('.pdf-sheet, .pdf-edge-btn, .pdf-foot-bar, #page-recall-mount, button, a, input, select')) {
      closeInspector();
    }
    return;
  }
  const act = a.dataset.act;
  if (act === 'more-senses') a.closest('.answer')?.classList.add('open');
  else if (act === 'palette') openPalette();
  else if (act === 'toggle-focus') toggleFocus();
  else if (act === 'show-side') { if (db.settings.focusMode) toggleFocus(); else { desk.classList.toggle('side-open'); syncScrim(); } }
  else if (act === 'close-inspector') {
    if (route().name === 'text') {
      desk.classList.add('insp-off');
      tokens[selIndex]?.el?.classList.remove('on');
      selIndex = -1; cur = null;
      renderInspector(); renderGrammarTray();
    }
    closeInspector();
  }
  else if (act === 'step-next' && tokens.length) selectToken(Math.min(tokens.length - 1, selIndex + 1), { scroll: true, stepped: true });
  else if (act === 'step-prev' && tokens.length) selectToken(Math.max(0, selIndex < 0 ? 0 : selIndex - 1), { scroll: true, stepped: true });
  else if (act === 'jump-src' && a.dataset.src) {
    const key = a.dataset.src;
    const scope = key.startsWith('ar-') ? $(`details.src[data-jump="${key}"]`) : $(`details.src[data-src="${key}"]`);
    if (scope) {
      scope.open = true;
      fillSource(scope);
      scope.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  else if (act === 'new-text') go('#/new');
  else if (act === 'cancel-compose') {
    // Editing happens in place, so cancelling returns to the text itself.
    if (route().name === 'text') { const id = curText.id; render.at = ''; renderReader(id); }
    else {
      const had = lsGet(DRAFT_KEY);
      lsSet(DRAFT_KEY, '');
      if (had) toast('Draft discarded', { label: 'Undo', run: () => { lsSet(DRAFT_KEY, had); go('#/new'); } });
      history.length > 1 ? history.back() : go('#/desk');
    }
  }
  else if (act === 'create-text') {
    const t2 = addText($('#c-body').value, { title: $('#c-title').value });
    if (t2) { lsSet(DRAFT_KEY, ''); go('#/text/' + t2.id); } else $('#c-body').focus();
  } else if (act === 'toggle-scan-img' && curText) {
    db.settings.showScanImage = db.settings.showScanImage === false;
    persist();
    renderReader(curText.id);
  } else if (act === 'zoom-scan-img' && curText?.imageUrl) {
    openScanLightbox(curText.imageUrl);
  } else if (act === 'close-lightbox') {
    $('#scan-lightbox')?.remove();
  } else if (act === 'paste-scan') {
    if (native()) post({ type: 'pasteScan' });
    else $('#scan-img-input')?.click();
  } else if (act === 'scan-image') {
    $('#scan-img-input')?.click();
  } else if (act === 'import-book') {
    if (native()) post({ type: 'importBook' });
    else $('#pdf-input')?.click();
  } else if (act === 'delete-book') {
    const bid = a.dataset.id;
    const b = pdfBooks.find(x => x.id === bid);
    if (b && confirm(`Remove “${b.title}” from your Qamus library?`)) {
      if (native()) post({ type: 'deleteBook', bookId: bid });
      else deleteLocalPdfBook(bid).then(() => refreshBooks().then(() => { renderBooks(); toast('Book removed'); }));
    }
  } else if (act === 'rename-book') {
    booksUi.renaming = a.dataset.id || '';
    renderBooks();
  } else if (act === 'rename-cur-book' && curBook) {
    curBook.renaming = true;
    renderBookBarCrumbs();
  } else if (act === 'pdf-prev' && curBook && curBook.page > 1) {
    go(`#/book/${encodeURIComponent(curBook.book.id)}/${curBook.page - 1}`);
  } else if (act === 'pdf-next' && curBook && curBook.page < curBook.book.pageCount) {
    go(`#/book/${encodeURIComponent(curBook.book.id)}/${curBook.page + 1}`);
  } else if (act === 'qalam-prev' && curQalam && curQalam.page > 1) {
    go(`#/qalam/${encodeURIComponent(curQalam.meta.id)}/${curQalam.page - 1}`);
  } else if (act === 'qalam-next' && curQalam && curQalam.page < curQalam.data.pageCount) {
    go(`#/qalam/${encodeURIComponent(curQalam.meta.id)}/${curQalam.page + 1}`);
  } else if (act === 'toggle-qalam-toc' && curQalam) {
    curQalam.tocOpen = !curQalam.tocOpen;
    renderQalamReader(`${curQalam.meta.id}/${curQalam.page}`);
  } else if (act === 'qalam-cat') {
    qalamCatFilter = a.dataset.cat || 'all';
    renderQalamLibrary();
  } else if (act === 'open-ai-settings') {
    openSettings('ai');
  } else if (act === 'flag-analysis' && cur?.analysis && cur?.ctx) {
    const note = window.prompt('What was inaccurate in this parse or meaning? (Optional note)', '');
    if (note === null) return;
    flagAnalysis({
      bookId: cur.ctx.bookContext?.bookId || (curBook ? `pdf:${curBook.book.id}` : 'text'),
      page: cur.ctx.bookContext?.page || curBook?.page || 1,
      tokenIdx: cur.ctx.index ?? 0,
      word: cur.ctx.word || cur.q,
      sentence: cur.ctx.sentence || '',
      preset: cur.analysis.presetId || getAiPrefs().preset,
      analysis: cur.analysis,
      note,
    }).then(() => toast('Flagged for review — thank you!')).catch(() => toast('Could not reach flag endpoint'));
  } else if (act === 'toggle-pdf-toc' && curBook) {
    curBook.tocOpen = !curBook.tocOpen;
    const shell = $('.pdf-reader-shell', view);
    const toc = $('#pdf-toc');
    if (shell) shell.classList.toggle('toc-open', curBook.tocOpen);
    if (toc) toc.hidden = !curBook.tocOpen;
    $('#pdf-toc-btn')?.setAttribute('aria-pressed', String(curBook.tocOpen));
  } else if (act === 'pdf-view') {
    const m = $('#pdf-view-menu');
    m.hidden = !m.hidden;
    a.setAttribute('aria-expanded', String(!m.hidden));
  } else if (act === 'pdf-filter' && a.dataset.v) {
    db.settings.pdfFilter = a.dataset.v;
    persist(); applyPdfSheetAppearance();
  } else if (act === 'pdf-fit') {
    db.settings.pdfFit = db.settings.pdfFit === a.dataset.v ? '' : a.dataset.v;
    persist(); applyPdfSheetAppearance();
  } else if (act === 'pdf-zoom-in') {
    db.settings.pdfZoom = Math.min(240, currentPdfZoom() + 15); db.settings.pdfFit = '';
    persist(); applyPdfSheetAppearance();
  } else if (act === 'pdf-zoom-out') {
    db.settings.pdfZoom = Math.max(60, currentPdfZoom() - 15); db.settings.pdfFit = '';
    persist(); applyPdfSheetAppearance();
  } else if (act === 'pdf-zoom-reset') {
    db.settings.pdfZoom = 100; db.settings.pdfFit = '';
    persist(); applyPdfSheetAppearance();
  } else if (act === 'verify-book-page' && curBook && !curBook.verifying) {
    if (!native()) {
      if (!hasApiKey()) { openSettings('ai'); toast('Add your Anthropic API key first to scan pages'); return; }
      curBook.verifying = true;
      toast('Scanning page with Haiku 5.5…');
      renderPdfPageToJpeg(curBook.book.id, curBook.page)
        .then(jpeg => scanImageWithClaude({ base64: jpeg.base64, mediaType: jpeg.mediaType }))
        .then(text => saveCachedPageText(curBook.book.id, curBook.page, text))
        .then(() => { if (curBook) { curBook.verifying = false; renderBookReader(`${curBook.book.id}/${curBook.page}`); } })
        .catch(err => { if (curBook) curBook.verifying = false; toast('Scan failed: ' + (err?.message || err)); });
      return;
    }
    curBook.verifying = true;
    const vBtn = $('#pdf-verify-btn');
    if (vBtn) { vBtn.disabled = true; vBtn.setAttribute('aria-busy', 'true'); vBtn.querySelector('.lbl').textContent = 'Checking'; }
    if ($('#pdf-view-menu')?.hidden) toast('Checking the words on this page');
    post({ type: 'verifyBookPage', bookId: curBook.book.id, page: curBook.page });
  } else if (act === 'edit-text' && curText) renderComposer(curText);
  else if (act === 'save-edit') {
    const tx = db.texts.find(x => x.id === a.dataset.id);
    if (tx) { tx.body = $('#c-body').value.trim() || tx.body; tx.title = $('#c-title').value.trim() || tx.title; persist(); renderReader(tx.id); renderTextList(); }
  } else if (act === 'delete-text' && curText) {
    const tx = curText;
    deleteText(tx, () => go('#/texts'), () => go('#/text/' + tx.id));
  } else if (act === 'del-text') {
    const tx = db.texts.find(x => x.id === a.dataset.id);
    const redraw = () => { renderTexts(); renderTextList(); };
    if (tx) deleteText(tx, redraw, redraw);
  } else if (act === 'rename-text') {
    textsUi.renaming = a.dataset.id;
    renderTexts();
  } else if (act === 'open-settings') {
    openSettings(a.dataset.tab);
  } else if (act === 'new-folder') {
    vocabUi.newFolder = true;
    renderVocab();
    $('#nf-name')?.focus();
  } else if (act === 'cancel-folder') {
    vocabUi.newFolder = false;
    renderVocab();
  } else if (act === 'select-cards') {
    vocabUi.select = !vocabUi.select;
    vocabUi.picked.clear();
    renderVocab();
  } else if (act === 'select-all') {
    const T = folderTree();
    const shown = liveCards().filter(c => T.of(c) === vocabUi.at && matchCard(c, vocabUi.filter.trim()));
    const allOn = shown.every(c => vocabUi.picked.has(c.id));
    shown.forEach(c => (allOn ? vocabUi.picked.delete(c.id) : vocabUi.picked.add(c.id)));
    renderVocab();
  } else if (act === 'bulk-del') {
    const ids = [...vocabUi.picked];
    vocabUi.picked.clear();
    vocabUi.select = false;
    deleteCards(ids);
    renderVocab();
  } else if (act === 'export-folder') {
    const T = folderTree();
    const f = T.byId.get(a.dataset.id);
    if (f) exportCsv(cardsInFolder(f.id, T), 'qamus-' + f.name);
  } else if (act === 'browse-prev') stepBrowse(-1);
  else if (act === 'browse-next') stepBrowse(1);
  else if (act === 'open-entry' && cur) go('#/entry/' + encodeURIComponent(cur.q));
  else if (act === 'insp-back') { const p = inspStack.pop(); if (p) lookup(p.q, p.ctx, { keepStack: true }); }
  else if (act === 'back') history.length > 1 ? history.back() : go('#/desk');
  else if (act === 'passage-to-text' && cur) { const t2 = addText(cur.q); if (t2) go('#/text/' + t2.id); }
  else if (act === 'flip') {
    if (route().name === 'browse') { if (browse) { browse.flipped = !browse.flipped; renderBrowse(); } }
    else if (session) { session.flipped = !session.flipped; renderReview(); }
  }
  else if (act === 'del-card') {
    deleteCardById(a.dataset.id);
  } else if (act === 'export') exportCsv();
  else if (act === 'save-hist') {
    const w = a.dataset.w, res = resolveWithHamzaFallback(w), ans = res?.kind === 'roots' ? buildModel(res.q || w, res).answers[0] : null;
    if (ans) { saveAnswer(ans, { word: w }); renderHistory(); } else openWord(w, true);
  } else if (act === 'open-sample') {
    const s = SAMPLES[0], now = Date.now();
    const t = db.texts.find(x => x.source === 'sample' && x.title === s.title) || { id: uid(), title: s.title, note: s.note, body: s.body, source: 'sample', created: now, opened: now, looked: [] };
    if (!db.texts.includes(t)) { db.texts.unshift(t); persist(); }
    go(`#/text/${t.id}`);
  } else if (act === 'clear-history') {
    if (Store) {
      // A synced clear can't be taken back, so it takes two clicks.
      if (!a.dataset.sure) {
        a.dataset.sure = '1';
        a.classList.replace('ghost', 'danger');
        a.textContent = 'Clear everything?';
        setTimeout(() => { if (a.isConnected) renderHistory(); }, 4000);
        return;
      }
      Store.mutate(d => {
        const now = Math.max(Date.now(), ...d.history.map(h => h.t + 1));
        d.history = [];
        d.settings = { ...d.settings, historyClearedAt: now, updatedAt: now };
      });
      renderHistory();
      toast('History cleared');
    }
  } else if (act === 'save-primary') {
    const target = primarySaveTarget();
    if (target) saveAnswer(target);
  } else if (act === 'edit-reading-ctx') {
    readingCtxEditing = true;
    renderReadingContextBar();
  } else if (act === 'cancel-reading-ctx') {
    readingCtxEditing = false;
    renderReadingContextBar();
  } else if (act === 'choose-engine') {
    post({ type: 'chooseEngine' });
  } else if (act === 'open-ollama') {
    // Opens it, gives its server a moment to answer, then asks again if you are still on this word.
    const at = cur;
    post({ type: 'openOllama' });
    toast('Starting Ollama. Trying again in a moment.');
    setTimeout(() => { if (cur === at && at?.analysis?.error) $('[data-act="analyze"]')?.click(); }, 5000);
  } else if (act === 'toggle-tray') {
    trayCollapsed = !trayShut();
    renderGrammarTray();
    if (!trayCollapsed) keepWordVisible();
  } else if (act === 'analyze' && cur?.ctx?.sentence) {
    trayCollapsed = false;
    if (!native()) { runCloudAnalysis({ force: true }); return; }
    cur.analysis = 'pending'; renderGrammarTray(); renderInspector();
    post({
      type: 'analyze',
      word: cur.ctx.word,
      sentence: cur.ctx.sentence,
      surrounding: cur.ctx.surrounding || cur.ctx.sentence,
      force: true,
      lookup: window.qamus.current(),
    });
  } else if (act === 'analyze-sonnet' && cur?.ctx?.sentence && !native()) {
    trayCollapsed = false;
    runCloudAnalysis({ presetOverride: 'sonnet_deep', force: true });
  } else if (act === 'sync-now' && Sync) {
    Sync.syncNow().then(() => toast('Synced with cloud'));
  } else if (act === 'sync-signout' && Sync) {
    Sync.signOut({ keepData: true }).then(() => { renderSyncUI(); toast('Signed out (local words kept)'); });
  } else if (act === 'study-got') {
    studyAdvance('got');
  } else if (act === 'study-form') {
    studyAdvance('form');
  } else if (act === 'study-meaning') {
    studyAdvance('meaning');
  } else if (act === 'study-root-check') {
    submitStudyRoot($('#study-root-inp')?.value || '');
  } else if (act === 'study-root-pick' && a.dataset.root) {
    submitStudyRoot(a.dataset.root);
  } else if (act === 'study-peel' && cur?.studyState) {
    cur.studyState.hintShown = true;
    renderInspector();
    if (!cur.studyState.showChoices) setTimeout(() => $('#study-root-inp')?.focus(), 0);
  } else if (act === 'study-toggle-choices' && cur?.studyState) {
    cur.studyState.showChoices = !cur.studyState.showChoices;
    renderInspector();
    if (!cur.studyState.showChoices) setTimeout(() => $('#study-root-inp')?.focus(), 0);
  } else if (act === 'study-form-pick' && a.dataset.form) {
    pickStudyForm(a.dataset.form);
  } else if (act === 'study-conj-pick' && a.dataset.choice) {
    pickStudyConj(a.dataset.choice);
  } else if (act === 'toggle-study') {
    toggleStudyMode();
  } else if (act === 'learn-missed') {
    learnSession = buildLearnSession({ texts: db.texts || [], cards: liveCards(), mode: 'missed', maxItems: 12 });
    if (!learnSession.items.length) {
      learnSession = null;
      toast('You’ve cleared all of these');
    }
    prefetchRootEssences(learnSession?.items || []);
    renderLearn();
  } else if (act === 'atlas-filter' && a.dataset.filter) {
    learnUi.atlasFilter = a.dataset.filter;
    renderLearn();
  } else if (act === 'atlas-all') {
    learnUi.atlasAll = true;
    renderLearn();
  } else if (act === 'pal-root-check') {
    submitPaletteRoot($('#pal-root-inp')?.value || '');
  } else if (act === 'pal-bypass') {
    const qVal = $('#palette-q').value.trim();
    if (palStudyState.challenge) {
      recordDecodeAttempt({
        word: qVal,
        headword: qVal,
        rootLetters: palStudyState.challenge.rootLetters,
        rootType: palStudyState.challenge.rootType,
        rootOk: false,
        bypassed: palStudyState.misses === 0,
        gloss: palStudyState.challenge.rootCore || '',
      });
    }
    palStudyBypass = qVal;
    updatePalette();
  } else if (act === 'hint-gate' && cur?.scaffold?.gated) {
    cur.scaffold.hintLevel = 1;
    renderInspector();
  } else if (act === 'knew-gate' && cur?.scaffold?.gated) {
    resolveGate(true);
  } else if ((act === 'forgot-gate' || act === 'reveal-gate') && cur?.scaffold?.gated) {
    resolveGate(false);
  } else if (act === 'scaffold-off') {
    setScaffoldMode('off');
    applySettings();
    if (cur?.scaffold) cur.scaffold.gated = false;
    renderInspector();
    renderGrammarTray();
    toast('Learning hints paused (re-enable in Settings)');
  } else if (act === 'start-page-recall') {
    const items = selectPageRecallItems(pageTapLog, 3);
    if (items.length) {
      pageRecallState = { active: true, items, idx: 0, revealed: false, done: false, recalledCount: 0 };
      renderPageRecallStrip();
    }
  } else if (act === 'close-page-recall') {
    pageRecallState = null;
    renderPageRecallStrip();
  } else if (act === 'recall-reveal' && pageRecallState?.active && !pageRecallState.done) {
    pageRecallState.revealed = true;
    renderPageRecallStrip();
  } else if (act === 'recall-grade' && pageRecallState?.active && !pageRecallState.done) {
    const ok = a.dataset.ok === '1';
    const it = pageRecallState.items[pageRecallState.idx];
    if (it) {
      recordRecallOutcome({ word: it.word, rootLetters: it.root, remembered: ok });
      if (ok) pageRecallState.recalledCount += 1;
      refreshStickyMarkers();
    }
    pageRecallState.idx += 1;
    pageRecallState.revealed = false;
    if (pageRecallState.idx >= pageRecallState.items.length) pageRecallState.done = true;
    renderPageRecallStrip();
  } else if (act === 'recall-save' && pageRecallState?.active && !pageRecallState.done) {
    const it = pageRecallState.items[pageRecallState.idx];
    if (it) {
      const ans = it.answer || { source: 'hw', key: norm(it.head || it.word), head: it.head || it.word, tr: '', gloss: it.gloss, root: it.root || '' };
      saveAnswer(ans, { word: it.word, sentence: it.sentence, textId: curText?.id });
      renderPageRecallStrip();
    }
  } else if (act === 'set-trip' && cur?.encounterId && a.dataset.trip) {
    setEncounterTrip(cur.encounterId, a.dataset.trip);
    renderInspector();
    updateLearnBadge();
  } else if (act === 'learn-mode' && a.dataset.mode) {
    learnUi.mode = a.dataset.mode;
    renderLearn();
  } else if (act === 'learn-start') {
    learnSession = buildLearnSession({ texts: db.texts || [], cards: liveCards(), mode: learnUi.mode, maxItems: 12 });
    prefetchRootEssences(learnSession.items);
    renderLearn();
  } else if (act === 'learn-focus' && a.dataset.kind && a.dataset.key) {
    learnSession = buildLearnSession({ texts: db.texts || [], cards: liveCards(), focus: { kind: a.dataset.kind, key: a.dataset.key } });
    if (!learnSession.items.length) {
      learnSession = null;
      toast('Not enough examples yet. Keep reading and they’ll build up');
    }
    prefetchRootEssences(learnSession?.items || []);
    renderLearn();
  } else if (act === 'learn-exit') {
    learnSession = null;
    renderLearn();
  } else if (act === 'drill-pick' && learnSession && !learnSession.revealed) {
    learnSession.picked = a.dataset.choice ?? null;
    learnSession.revealed = true;
    const pit = learnSession.items[learnSession.idx];
    if (pit?.type === 'probe') {
      const q = pit.questions[learnSession.subIdx];
      if (q && learnSession.picked === q.correct) learnSession.probeRight = (learnSession.probeRight || 0) + 1;
    }
    renderLearn();
  } else if (act === 'decode-pick' && learnSession && a.dataset.step) {
    learnSession.answers = { ...(learnSession.answers || {}), [a.dataset.step]: a.dataset.choice ?? '' };
    renderLearn();
  } else if (act === 'decode-done' && learnSession) {
    const it = learnSession.items[learnSession.idx];
    if (it?.type === 'decode') {
      const ans = learnSession.answers || {};
      gradeDecode(it, {
        rootRight: ans.root === undefined || ans.root === it.root,
        patternRight: ans.pattern === undefined || ans.pattern === it.skillKey,
        meaningRight: ans.meaning === undefined || ans.meaning === it.gloss,
      });
    }
    finishLearnItem();
  } else if (act === 'contrast-done' && learnSession) {
    const it = learnSession.items[learnSession.idx];
    if (it) scheduleSkill(it.skillId, 'root', it.root, parseInt(a.dataset.g || '3', 10) || 3);
    finishLearnItem();
  } else if (act === 'probe-done' && learnSession) {
    const it = learnSession.items[learnSession.idx];
    if (it) recordProbeResult(it.skillKey, learnSession.probeRight || 0, it.questions.length);
    finishLearnItem();
  } else if (act === 'read-reveal' && learnSession) {
    learnSession.revealed = true;
    renderLearn();
  } else if (act === 'read-done' && learnSession) {
    finishLearnItem();
  } else if (act === 'drill-next-q' && learnSession) {
    learnSession.subIdx += 1;
    learnSession.picked = null;
    learnSession.revealed = false;
    renderLearn();
  } else if (act === 'drill-grade' && learnSession && a.dataset.skill) {
    const g = Math.max(1, Math.min(4, parseInt(a.dataset.g || '3', 10) || 3));
    scheduleSkill(a.dataset.skill, a.dataset.kind || 'root', a.dataset.key || '', g);
    finishLearnItem();
  } else if (act === 'drill-flag' && learnSession && a.dataset.enc) {
    const enc = a.dataset.enc, was = { idx: learnSession.idx, subIdx: learnSession.subIdx, picked: learnSession.picked, revealed: learnSession.revealed, done: false }, sess = learnSession;
    flagEncounter(enc, 'user-flagged');
    const curItem = learnSession.items[learnSession.idx];
    if (curItem?.type === 'sarf' && learnSession.subIdx + 1 < (curItem.questions?.length || 0)) {
      learnSession.subIdx += 1;
    } else {
      learnSession.idx += 1;
      learnSession.subIdx = 0;
    }
    learnSession.picked = null;
    learnSession.revealed = false;
    if (learnSession.idx >= learnSession.items.length) learnSession.done = true;
    updateLearnBadge();
    renderLearn();
    toast('Left out of Learn', { label: 'Undo', run: () => { unflagEncounter(enc); if (learnSession === sess) Object.assign(learnSession, was); updateLearnBadge(); if (route().name === 'learn') renderLearn(); } });
  }
});

$('#sync-status').onclick = () => {
  openSettings('data');
  const box = $('#sync-settings-box');
  ($('#sync-user-input') || $('button', box))?.focus();
};
function showSettingsTab(tab) {
  $$('#settings [data-tab-for]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tabFor === tab)));
  $$('#settings .pop-group').forEach(g => { g.hidden = g.dataset.tab !== tab; });
  fadeMore($('#settings .pop-body'));
}
$$('#settings [data-tab-for]').forEach(b => { b.onclick = () => showSettingsTab(b.dataset.tabFor); });
$('#settings .pop-tabs').addEventListener('keydown', e => {
  const tabs = $$('#settings [data-tab-for]'), at = tabs.indexOf(document.activeElement);
  const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : -1;
  if (at < 0 || !tabs[to]) return;
  e.preventDefault(); tabs[to].focus(); tabs[to].click();
});
function renderAiStatusChrome() {
  const ok = hasApiKey();
  const prefs = getAiPrefs();
  const preset = MODEL_PRESETS[prefs.preset] || MODEL_PRESETS.haiku_fast;
  const sideBtn = $('#ai-status-side');
  if (sideBtn) {
    sideBtn.classList.toggle('ready', ok);
    sideBtn.querySelector('.ai-lbl').textContent = ok ? `Claude · ${preset.short}` : 'Set API Key';
  }
  const topBtn = $('#ai-status-top');
  if (topBtn) {
    topBtn.classList.toggle('ready', ok);
    topBtn.querySelector('.ai-top-lbl').textContent = ok ? preset.short : 'API Key';
  }
}

function renderAiSettingsUI() {
  const ok = hasApiKey();
  const mode = getKeyStorageMode();
  const prefs = getAiPrefs();

  const badge = $('#key-state-badge');
  if (badge) {
    badge.textContent = ok ? (mode === 'session' ? 'Active (Tab only)' : 'Active (Device)') : 'Not set';
    badge.className = ok ? 'tag known' : 'tag';
  }
  const inp = $('#claude-key-input');
  if (inp) {
    inp.value = getApiKey();
    inp.type = 'password';
    const vis = $('#toggle-key-vis');
    if (vis) vis.textContent = 'Show';
  }
  $$('#key-mode-seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));

  const plist = $('#preset-list');
  if (plist) {
    plist.innerHTML = Object.values(MODEL_PRESETS).map(p => {
      const active = p.id === prefs.preset;
      return `<button type="button" class="ai-preset-btn" data-preset="${esc(p.id)}" aria-pressed="${active}">
        <span class="ai-preset-top"><span>${esc(p.label)}</span>${active ? '<span class="tag known">Active</span>' : ''}</span>
        <span class="ai-preset-sub">${esc(p.desc)}</span>
      </button>`;
    }).join('');
    $$('.ai-preset-btn', plist).forEach(btn => {
      btn.onclick = () => {
        saveAiPrefs({ preset: btn.dataset.preset });
        renderAiSettingsUI();
        renderAiStatusChrome();
        toast(`Switched to ${MODEL_PRESETS[btn.dataset.preset]?.label}`);
      };
    });
  }

  const ver = $('#harness-ver-badge');
  if (ver) ver.textContent = `${HARNESS_VERSION} · OCR uses Haiku 5.5`;

  const swAuto = $('#sw-auto-analyze');
  if (swAuto) swAuto.setAttribute('aria-checked', String(prefs.autoAnalyze !== false));
  const swShared = $('#sw-shared-cache');
  if (swShared) swShared.setAttribute('aria-checked', String(prefs.useSharedCache !== false));

  const usageEl = $('#usage-strip');
  if (usageEl) {
    const costStr = sessionStats.estCostUsd < 0.0001 && sessionStats.taps + sessionStats.scans === 0
      ? '$0.0000'
      : `$${sessionStats.estCostUsd.toFixed(4)}`;
    usageEl.textContent = `Session: ${sessionStats.taps} grammar taps (${sessionStats.cacheHits} prompt-cache hits) · ${sessionStats.scans} page scans · est. ${costStr}`;
  }
}

function openSettings(tab) {
  openSettings.from = document.activeElement;
  $('#settings').hidden = false;
  renderSyncUI();
  renderAiSettingsUI();
  if (typeof tab === 'string') showSettingsTab(tab);
  fadeMore($('#settings .pop-body'));
  $('#close-settings').focus({ focusVisible: false });
}
function closeSettings() {
  if ($('#settings').hidden) return;
  $('#settings').hidden = true;
  openSettings.from?.focus?.({ focusVisible: false });
}
// Keep Tab inside an open dialog.
for (const id of ['settings', 'palette']) {
  $('#' + id).addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const els = $$('button, input, select, a[href]', e.currentTarget).filter(x => x.offsetParent && !x.disabled);
    const i = els.indexOf(document.activeElement), last = els.length - 1;
    if (e.shiftKey ? i <= 0 : i === last) { e.preventDefault(); els[e.shiftKey ? last : 0]?.focus(); }
  });
}

function renderSyncUI() {
  const st = Sync ? Sync.state : { enabled: false, user: null, status: 'local', error: '' };
  const pill = $('#sync-status');
  if (pill) {
    pill.className = 'sync-pill ' + (st.user ? st.status : 'local');
    const lbl = pill.querySelector('.sync-lbl');
    pill.title = st.user ? `Syncing as ${st.user}` : 'Sync saved words with your phone';
    if (st.user) {
      if (st.status === 'syncing') lbl.textContent = 'Syncing';
      else if (st.status === 'synced') lbl.textContent = 'Synced';
      else if (st.status === 'offline') lbl.textContent = 'Offline';
      else if (st.status === 'error') lbl.textContent = 'Sync problem';
      else lbl.textContent = st.user;
    } else {
      lbl.textContent = 'Sync off';
    }
  }
  const box = $('#sync-settings-box');
  if (!box) return;
  if (!Sync) {
    box.innerHTML = `<span class="pop-label">Phone sync</span><p class="sync-meta">The sync script didn’t load.</p>`;
    return;
  }
  if (st.user) {
    const folders = liveFolders();
    const saveF = targetSaveFolder();
    const when = st.lastSync ? `Last synced ${ago(st.lastSync)}` : 'Connected to alqamus.pages.dev';
    box.innerHTML = `<div class="pop-row"><span class="pop-label">Synced as ${esc(st.user)}<span class="pop-hint">${esc(st.error || when)}. ${plural(liveCards().length, 'saved word')}.</span></span>
        <span class="toolbar"><button type="button" class="btn sm" data-act="sync-now">Sync now</button><button type="button" class="btn sm ghost" data-act="sync-signout">Sign out</button></span></div>
      ${folders.length > 1 ? `<div class="pop-row"><label class="pop-label" for="sync-save-folder">Save new words to</label>
        <select id="sync-save-folder" class="field sm">${folders.map(f => `<option value="${esc(f.id)}" ${f.id === saveF ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>` : ''}`;
    const sf = $('#sync-save-folder');
    if (sf) sf.onchange = e => { lsSet('qamus.lastFolder', e.target.value); toast(`Saving new words to ${folderName(e.target.value)}`); };
  } else {
    box.innerHTML = `<label class="pop-label" for="sync-user-input">Share words with your phone<span class="pop-hint">Use the same username as on alqamus.pages.dev</span></label>
      <form class="sync-form" id="sync-form">
        <input type="text" id="sync-user-input" placeholder="Username" autocomplete="off" spellcheck="false">
        <button type="submit" class="btn" disabled>Connect</button>
      </form>`;
    const form = $('#sync-form');
    $('#sync-user-input').oninput = e => { $('button', form).disabled = !e.target.value.trim(); };
    if (form) form.onsubmit = async e => {
      e.preventDefault();
      const raw = $('#sync-user-input')?.value || '';
      const normU = QM?.normUsername(raw);
      if (!normU) { toast('Username must be 3–32 letters, numbers, _ or -'); return; }
      try {
        await Sync.signIn(normU);
        renderSyncUI();
        toast(`Synced with @${normU}`);
      } catch (err) {
        toast('Sync failed: ' + (err?.message || err));
      }
    };
  }
}

$('#open-palette').onclick = () => openPalette();
// The logo is the home button. go() re-renders even when you're already on the Desk, which also closes the phone drawer.
$('#home-link').onclick = e => { e.preventDefault(); closePalette(); go('#/desk'); };
$('#new-text').onclick = () => go('#/new');
$('#toggle-side').onclick = () => { desk.classList.toggle('side-open'); syncScrim(); };
$('#scrim').onclick = () => { desk.classList.remove('side-open'); closeInspector(); };
$('#open-settings').onclick = () => openSettings();
$('#close-settings').onclick = closeSettings;
const markScroll = () => {
  const y = view.scrollTop, st = $('#stage').classList;
  st.toggle('scrolled', y > 4);
  st.toggle('titled', y > 44);
};
view.addEventListener('scroll', markScroll, { passive: true });
$$('#settings .seg[data-setting] button').forEach(b => b.onclick = () => {
  db.settings[b.closest('.seg').dataset.setting] = b.dataset.v;
  applySettings(); persist();
});
$('#sw-study').onclick = toggleStudyMode;
$$('#settings .seg[data-learn-setting="goal"] button').forEach(b => b.onclick = () => {
  if (b.dataset.v === 'off') setWeeklyGoal({ on: false });
  else setWeeklyGoal({ on: true, size: +b.dataset.v });
  applySettings();
  if (route().name === 'learn') renderLearn();
  toast(b.dataset.v === 'off' ? 'Weekly goal off' : `Weekly goal: ${b.dataset.v} sessions`);
});
$$('#settings .seg[data-learn-setting="scaffold"] button').forEach(b => b.onclick = () => {
  setScaffoldMode(b.dataset.v);
  applySettings();
  if (b.dataset.v === 'off' && cur?.scaffold?.gated) {
    cur.scaffold.gated = false;
    renderInspector();
    renderGrammarTray();
  }
  toast(`Learning hints: ${b.textContent}`);
});
$$('#settings .seg[data-srs-setting="algo"] button').forEach(b => b.onclick = () => {
  setSrsPrefs({ algo: b.dataset.v });
  applySettings();
  if (route().name === 'review') renderReview();
  toast(b.dataset.v === 'fsrs' ? 'Adaptive scheduling' : 'Classic scheduling');
});
$$('#settings .seg[data-srs-setting="retention"] button').forEach(b => b.onclick = () => {
  setSrsPrefs({ retention: +b.dataset.v });
  applySettings();
  if (route().name === 'review') renderReview();
  toast(`Target retention: ${Math.round(+b.dataset.v * 100)}%`);
});
$('#sw-lisan').onclick = () => {
  const on = !isArDictEnabled('lisan');
  setArDictEnabled('lisan', on);
  applySettings();
  toast(on ? 'Lisān al-ʿArab turned on' : 'Lisān al-ʿArab turned off');
};
$('#toggle-key-vis')?.addEventListener('click', () => {
  const inp = $('#claude-key-input');
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  $('#toggle-key-vis').textContent = show ? 'Hide' : 'Show';
});
$('#save-key-btn')?.addEventListener('click', () => {
  const val = ($('#claude-key-input')?.value || '').trim();
  if (!val) { toast('Paste your sk-ant-… key first'); return; }
  setApiKey(val, getKeyStorageMode());
  renderAiSettingsUI();
  renderAiStatusChrome();
  renderInspector();
  renderGrammarTray();
  toast('API key saved on this device only');
});
$('#clear-key-btn')?.addEventListener('click', () => {
  clearApiKey();
  renderAiSettingsUI();
  renderAiStatusChrome();
  renderInspector();
  renderGrammarTray();
  toast('API key removed from this device');
});
$('#test-key-btn')?.addEventListener('click', async () => {
  const st = $('#key-test-status');
  const raw = ($('#claude-key-input')?.value || '').trim() || getApiKey();
  if (!st) return;
  st.hidden = false;
  st.className = 'ai-status';
  st.textContent = 'Testing connection directly to api.anthropic.com…';
  try {
    const info = await testApiKey(raw);
    if (raw && raw !== getApiKey()) setApiKey(raw, getKeyStorageMode());
    st.className = 'ai-status ok';
    st.textContent = `Connected! Haiku 5.5 ${info.hasHaiku55 ? 'available' : 'checked'} · Sonnet set to ${info.latestSonnet}.`;
    renderAiSettingsUI();
    renderAiStatusChrome();
  } catch (err) {
    st.className = 'ai-status err';
    st.textContent = `Connection failed: ${err?.message || err}`;
  }
});
$$('#key-mode-seg button').forEach(b => {
  b.onclick = () => {
    setKeyStorageMode(b.dataset.mode);
    renderAiSettingsUI();
    toast(b.dataset.mode === 'session' ? 'Key will clear when this tab closes' : 'Key saved only on this device');
  };
});
$('#sw-auto-analyze')?.addEventListener('click', () => {
  const next = getAiPrefs().autoAnalyze === false;
  saveAiPrefs({ autoAnalyze: next });
  renderAiSettingsUI();
});
$('#sw-shared-cache')?.addEventListener('click', () => {
  const next = getAiPrefs().useSharedCache === false;
  saveAiPrefs({ useSharedCache: next });
  renderAiSettingsUI();
});
$('#clear-ai-cache-btn')?.addEventListener('click', () => {
  clearAnalysisCache();
  toast('Cleared cached grammar analyses');
});
$('#pdf-input')?.addEventListener('change', async e => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  toast(`Importing ${f.name}…`);
  try {
    const meta = await importPdfFile(f);
    await refreshBooks();
    toast(`Imported “${meta.title}” (${meta.pageCount} pages)`);
    go(`#/book/${encodeURIComponent(meta.id)}/1`);
  } catch (err) {
    toast('PDF import failed: ' + (err?.message || err));
  }
});
$('#scan-img-input')?.addEventListener('change', e => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (f) handleWebImageScan(f);
});
$('#palette-q').addEventListener('input', updatePalette);
$('#palette-q').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); movePal(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); movePal(-1); }
  else if (e.key === 'Enter' && e.shiftKey && $('#palette-list .pal-study-gate')) {
    e.preventDefault();
    const qVal = $('#palette-q').value.trim();
    palStudyBypass = qVal;
    updatePalette();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const gateInp = $('#pal-root-inp');
    if (gateInp) { gateInp.focus(); return; }
    runPal(palSel);
  }
  else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
});
$('#palette').addEventListener('keydown', e => {
  if (e.target?.id === 'pal-root-inp') {
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      palStudyBypass = $('#palette-q').value.trim();
      updatePalette();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submitPaletteRoot(e.target.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePalette();
    }
  }
});
$('#insp').addEventListener('input', e => {
  if (e.target?.id === 'study-root-inp' && cur?.studyState) {
    cur.studyState.rootInput = e.target.value;
    $('[data-act="study-root-check"]', insp).disabled = norm(e.target.value).replace(/\s/g, '').length < 2;
  }
});
$('#insp').addEventListener('keydown', e => {
  if (e.target?.id === 'study-root-inp') {
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      studyAdvance('form');
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      studyAdvance('meaning');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      submitStudyRoot(e.target.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.target.blur();
    }
  }
});

document.addEventListener('keydown', e => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key === '\\') { e.preventDefault(); toggleFocus(); return; }
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); toggleStudyMode(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n' && !e.shiftKey) { e.preventDefault(); go('#/new'); return; }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && route().name === 'new') { e.preventDefault(); $('[data-act="create-text"], [data-act="save-edit"]')?.click(); return; }
  if (e.key === 'Escape' && !$('#settings').hidden) { closeSettings(); return; }
  if (typing || !$('#palette').hidden || !$('#settings').hidden) return;
  if (e.key === 'Enter' && e.target.matches?.('[data-go]')) { e.preventDefault(); go(e.target.dataset.go); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-pick]')) { e.preventDefault(); e.target.click(); return; }
  if (e.key === 'Escape') {
    if (closeMenu()) { $('[data-act="pdf-view"]')?.focus(); return; }
    if ($('#scan-lightbox')) { $('#scan-lightbox').remove(); return; }
    if (desk.classList.contains('insp-open') || desk.classList.contains('side-open') || desk.classList.contains('book-insp-open')) { desk.classList.remove('side-open'); closeInspector(); return; }
    if (route().name === 'text' && cur) { $('[data-act="close-inspector"]', insp)?.click(); return; }
    if (route().name === 'entry') { history.back(); return; }
    if (db.settings.focusMode && ['text', 'book'].includes(route().name)) { toggleFocus(); return; }
  }
  if (e.key === '/') { e.preventDefault(); openPalette(); return; }
  const r = route().name;
  // A control you tabbed to keeps its own Space and Enter.
  if ((e.key === ' ' || e.key === 'Enter') && e.target.matches?.('button, a, summary, [role="button"], [role="link"]') && e.target.matches(':focus-visible')) {
    if (e.target.matches('[role="button"], [role="link"]')) { e.preventDefault(); e.target.click(); }
    return;
  }
  const plainKey = !e.metaKey && !e.ctrlKey && !e.altKey;
  if (plainKey && /^[1-9]$/.test(e.key)) {
    const pick = $$('.choice', studyLayered() && (r === 'text' || r === 'book') ? insp : r === 'learn' ? view : null || document.createElement('i')).filter(b => !b.disabled && $('kbd', b))[+e.key - 1];
    if (pick) { e.preventDefault(); pick.click(); return; }
  }
  if ((r === 'text' || r === 'book' || r === 'qalam') && (e.metaKey || e.ctrlKey) && e.key === 'Enter' && studyLayered()) { e.preventDefault(); studyAdvance('meaning'); return; }
  if ((r === 'text' || r === 'book' || r === 'qalam') && tokens.length && !e.metaKey && !e.ctrlKey && !e.altKey) {
    // RTL: left moves forward through the text, right moves back
    if (e.key === ' ' && cur?.scaffold?.gated) {
      e.preventDefault();
      resolveGate(false);
    } else if ((e.key === ' ' || (e.key === 'Enter' && e.shiftKey)) && studyLayered()) {
      e.preventDefault();
      studyAdvance(cur.studyStep === 1 ? 'form' : 'meaning');
    } else if (e.key === 'ArrowLeft') { e.preventDefault(); selectToken(Math.min(tokens.length - 1, selIndex + 1), { scroll: true, stepped: true }); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); selectToken(Math.max(0, selIndex < 0 ? 0 : selIndex - 1), { scroll: true, stepped: true }); }
    else if (e.key === 'Enter' && cur && !cur.loading) { e.preventDefault(); go('#/entry/' + encodeURIComponent(cur.q)); }
    else if (e.key.toLowerCase() === 's') { const target = primarySaveTarget(); if (target) { e.preventDefault(); saveAnswer(target); } }
  }
  if (r === 'qalam' && curQalam && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.key === ']' && curQalam.page < curQalam.data.pageCount) {
      e.preventDefault(); go(`#/qalam/${encodeURIComponent(curQalam.meta.id)}/${curQalam.page + 1}`);
    } else if (e.key === '[' && curQalam.page > 1) {
      e.preventDefault(); go(`#/qalam/${encodeURIComponent(curQalam.meta.id)}/${curQalam.page - 1}`);
    }
  }
  if (r === 'book' && curBook && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const sheet = $('.pdf-stage', view);
    if (e.key === 'PageDown' && sheet && sheet.scrollTop + sheet.clientHeight < sheet.scrollHeight - 8) { e.preventDefault(); sheet.scrollBy({ top: sheet.clientHeight * 0.85 }); return; }
    if (e.key === 'PageUp' && sheet && sheet.scrollTop > 8) { e.preventDefault(); sheet.scrollBy({ top: -sheet.clientHeight * 0.85 }); return; }
    if ((e.key === ']' || e.key === 'PageDown') && curBook.page < curBook.book.pageCount) {
      e.preventDefault(); go(`#/book/${encodeURIComponent(curBook.book.id)}/${curBook.page + 1}`);
    } else if ((e.key === '[' || e.key === 'PageUp') && curBook.page > 1) {
      e.preventDefault(); go(`#/book/${encodeURIComponent(curBook.book.id)}/${curBook.page - 1}`);
    } else if (e.key.toLowerCase() === 'v' && !curBook.verifying) {
      e.preventDefault(); $('#pdf-verify-btn')?.click();
    }
  }
  if (r === 'review' && session && !session.done) {
    if (e.key === ' ') { e.preventDefault(); session.flipped = !session.flipped; renderReview(); }
    else if (plainKey && /^[1-4]$/.test(e.key)) grade(+e.key);
    else if (plainKey && e.key === 'Enter') { e.preventDefault(); if (session.flipped) grade(3); else { session.flipped = true; renderReview(); } }
  }
  if (r === 'learn' && plainKey) {
    if (e.key === '0') $('[data-unsure]', view)?.click();
    else if (/^[1-4]$/.test(e.key) && learnSession) $(`[data-act="drill-grade"][data-g="${e.key}"]`, view)?.click();
    else if (e.key === 'Enter') { const b = $('.drill-foot .btn.primary, .drill-foot .grade.primary, [data-act="learn-start"]', view); if (b) { e.preventDefault(); b.click(); } }
    else if (e.key === 'Escape' && learnSession) { e.preventDefault(); learnSession = null; renderLearn(); }
  }
  if (r === 'browse' && browse && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.key === ' ') { e.preventDefault(); browse.flipped = !browse.flipped; renderBrowse(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepBrowse(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepBrowse(-1); }
    else if (e.key === 'Escape') { e.preventDefault(); go(browse.scope ? '#/vocab/' + encodeURIComponent(browse.scope) : '#/vocab'); }
  }
  if (e.key === 'Escape' && r === 'vocab' && vocabUi.select) { vocabUi.select = false; vocabUi.picked.clear(); renderVocab(); }
});

function exportCsv(cards = liveCards(), name = 'qamus-vocabulary') {
  const q = s => `"${String(s || '').replace(/"/g, '""')}"`;
  const rows = [['word', 'headword', 'meaning', 'root', 'transliteration', 'sentence'], ...cards.map(c => [c.w, c.head, c.gloss, c.root, c.tr, c.ctx])];
  const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, '-') + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Native bridge ----------
// The Mac shell can drop OCR text straight into the reader and render AI analysis here,
// instead of scraping the DOM and keeping a second SwiftUI inspector.
window.qamus = {
  openPassage(text, meta = {}) { const t = addText(text, meta); if (t) go('#/text/' + t.id); return t?.id || null; },
  lookup(q, sentence = '') { openInspector(); lookup(q, sentence ? { word: q, sentence } : {}); },
  toggleFocus,
  current() {
    const m = cur?.model;
    if (!m) return null;
    const { sources, ...rest } = m;
    return {
      ...rest,
      context: cur.ctx || {},
      answers: (m.answers || []).map(a => ({ ...a, html: undefined, text: plain(a.html) })),
      sources: sources ? { roots: sources.roots || [], wiktionary: sources.wikt?.length || 0, lane: sources.laneKeys || [], arabic: sources.arKeys || {} } : {},
    };
  },
  // p: a PartialWordAnalysis streamed while Ollama finishes iʿrāb.
  showPartialAnalysis(p, word = '') {
    if (!cur || !p || typeof p !== 'object') return;
    if (word && norm(word) !== norm(cur.ctx?.word || cur.q)) return;
    // Never overwrite a completed non-partial analysis.
    if (cur.analysis && typeof cur.analysis === 'object' && !cur.analysis.partial) return;
    cur.analysis = p;
    renderGrammarTray();
  },
  onReadingContext(textId, ctx) {
    if (!textId || !ctx || typeof ctx !== 'object') return;
    readingContexts.set(textId, ctx);
    if (activeContextKey() === textId && !readingCtxEditing) renderReadingContextBar(textId);
  },
  onRootEssence(rootKey, essence) {
    if (!essence || !essence.core) return;
    const rk = compactRoot(essence.root || rootKey);
    if (rk) rootEssences.set(rk, essence);
    if (route().name === 'learn') renderLearn();
  },
  onDecodeBridge(bridgeKey, bridge) {
    if (!bridge || !bridge.bridge) return;
    const key = String(bridge.key || bridgeKey || '');
    if (key) decodeBridges.set(key, bridge);
    if (route().name === 'learn') renderLearn();
  },
  // a: a ContextualWordAnalysis, 'pending', { error }, or null. `word` drops results for a word you've moved past.
  showAnalysis(a, word = '') {
    if (!cur) return;
    if (word && norm(word) !== norm(cur.ctx?.word || cur.q)) return;
    cur.analysis = a || null;
    if (a && typeof a === 'object' && !a.error && a.meaningHere) {
      if (cur.encounterId) {
        enrichEncounter(cur.encounterId, a);
        updateLearnBadge();
      }
      if (cur.studyChallenge?.active && cur.studyStep > 0 && cur.studyStep < 3) {
        const refreshed = buildStudyChallenge({
          word: cur.ctx?.word || cur.q,
          model: cur.model,
          rootFamily: cur.rootFamily,
          encounter: cur.encounterId ? getEncounter(cur.encounterId) : null,
          analysis: a,
          ctx: cur.ctx,
          cards: liveCards(),
        });
        if (refreshed?.active) cur.studyChallenge = refreshed;
      }
      const w = norm(cur.ctx?.word || cur.q);
      const item = [...pageTapLog].reverse().find(x => norm(x.word) === w);
      if (item) { item.gloss = String(a.meaningHere).slice(0, 120); item.contextual = true; }
      // Names (narrators, places) aren't vocabulary: once the model says it's a proper noun, step aside.
      if (/proper/i.test(String(a.partOfSpeech || '')) || /عَلَم|اسم علم/.test(String(a.arabicTag || ''))) {
        markProperNoun(cur.ctx?.word || cur.q);
        if (item) pageTapLog.splice(pageTapLog.indexOf(item), 1);
        if (cur.scaffold?.gated) { cur.scaffold.gated = false; renderInspector(); }
        refreshStickyMarkers();
      }
    }
    renderGrammarTray();
    syncPrimarySaveBtn();
    if (route().name !== 'text' && route().name !== 'book') renderInspector();
    else renderInspector();

    // Auto-heal the dictionary inspector when an unverified OCR typo (e.g. ددتُ -> وَدِدْتُ)
    // or rare inflection returned "No entry found", using Gemma 4's verified vocalized word or root!
    if (a && typeof a === 'object' && !a.error && cur.model?.kind === 'fallback') {
      const cands = [];
      if (a.vocalized && a.vocalized !== '—' && norm(a.vocalized) !== norm(cur.q)) cands.push(a.vocalized);
      if (a.root) {
        const compactRoot = a.root.replace(/\s+/g, '');
        if (compactRoot.length >= 2) cands.push(compactRoot);
        // Hans Wehr files geminate roots under two letters (مرر -> مر).
        if (/^(.)(.)\2$/u.test(compactRoot)) cands.push(compactRoot.slice(0, 2));
      }
      for (const cand of cands) {
        const res = resolveWithHamzaFallback(cand);
        if (res.kind === 'roots' && res.roots?.length) {
          const targetSeq = lookSeq;
          const savedCtx = cur.ctx;
          const savedAnalysis = cur.analysis;
          loadHw(res.roots).then(() => {
            if (targetSeq !== lookSeq || !cur) return;
            const healed = buildModel(cand, res);
            cur = { ...cur, model: healed, ctx: savedCtx, analysis: savedAnalysis };
            renderInspector();
            syncPrimarySaveBtn();
          }).catch(() => {});
          break;
        }
      }
    }
  },
  openBook(bookId, page = 1) {
    refreshBooks().then(() => go(`#/book/${encodeURIComponent(bookId)}/${page || 1}`));
  },
  onBooksChanged() {
    refreshBooks().then(() => {
      if (route().name === 'books') renderBooks();
      else if (route().name === 'book' && curBook) {
        const updated = pdfBooks.find(b => b.id === curBook.book.id);
        if (updated) {
          curBook.book = updated;
          if (!curBook.renaming) renderBookBarCrumbs();
        }
      }
    });
  },
  onBookPageVerified(bookId, page, overlay) {
    refreshBooks();
    if (curBook && curBook.book.id === bookId && curBook.page === page) {
      applyBookOverlay(overlay, { fromVerify: true });
      toast('Page verified');
    }
  },
  onBookPageVerifyError(bookId, page, msg) {
    if (curBook && curBook.book.id === bookId && curBook.page === page) {
      curBook.verifying = false;
      const vBtn = $('#pdf-verify-btn');
      if (vBtn) vBtn.outerHTML = verifyBtnHtml(false);
    }
    toast(`Couldn’t verify this page. ${msg || ''}`.trim());
  },
};

function openScanLightbox(src) {
  $('#scan-lightbox')?.remove();
  const ov = document.createElement('div');
  ov.id = 'scan-lightbox';
  ov.className = 'scan-lightbox';
  ov.dataset.act = 'close-lightbox';
  ov.innerHTML = `<div class="scan-lightbox-inner" data-act="close-lightbox"><img src="${esc(src)}" alt="Original scanned page"><span class="scan-lightbox-hint">Click anywhere or press Esc to close</span></div>`;
  document.body.appendChild(ov);
}

// ---------- Boot ----------
applySettings();
// Startup GC: tell the native Mac shell which scan images are still referenced so orphaned files are swept safely.
if (native()) {
  const activeScanUrls = (db.texts || []).map(t => t.imageUrl).filter(Boolean);
  post({ type: 'sweepScans', imageUrls: activeScanUrls });
}
if (Store && Sync) {
  Store.on('change', () => {
    refreshKnown();
    rerenderSaves();
    applySettings();
    if (isArDictEnabled('lisan')) ensureArRoots('lisan');
    const r = route().name;
    if (r === 'history') renderHistory();
    else if (r === 'review' && (!session || session.done)) renderReview();
    renderSyncUI();
  });
  Sync.on('status', () => renderSyncUI());
  Store.init().then(() => {
    migrateLegacyDeskCards();
    Sync.init({ url: SYNC_URL });
    applySettings();
    if (isArDictEnabled('lisan')) ensureArRoots('lisan');
    refreshKnown();
    rerenderSaves();
    renderSyncUI();
  });
}
refreshKnown();
refreshBooks();
renderSyncUI();
renderAiStatusChrome();
// Learning progress lives in a file in the Mac app (local storage is per server port, so it could vanish).
if (native()) {
  attachNativeStore({
    fetchJson: () => nativeFetch('/api/learn', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)),
    save: json => post({ type: 'learnSave', data: json }),
  }).then(loaded => {
    if (!loaded) return;
    applySettings();
    updateLearnBadge();
    const r = route().name;
    if (r === 'desk') renderDesk();
    else if (r === 'learn') renderLearn();
    else if (r === 'text' || r === 'book') { refreshStickyMarkers(); updatePageIndependenceUI(); }
  });
}
window.addEventListener('hashchange', render);
render();
renderInspector();
initEngine().catch(err => {
  console.error(err);
  $('#engine-status').lastElementChild.textContent = 'Couldn’t load the dictionary data';
});
post({ type: 'ready', ui: 'desk' });
