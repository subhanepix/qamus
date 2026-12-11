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
  recordEncounter, enrichEncounter, setEncounterTrip, getEncounter, flagEncounter,
  scheduleSkill, previewSkillInterval, rankWeakSpots, buildLearnSession, learnDueCount, compactRoot,
  getStudyMode, setStudyMode, getWeeklyGoal, setWeeklyGoal, setCardsProvider, isRootKnown,
  recordProbeResult, gradeDecode, learnRootIds, recordPageRead, estimateCoverage, previewNewRoots,
  logCoverage, coverageTrend, noteFluentPage, takeMilestoneNote, recordSessionDone, weeklyProgress, learnDb,
  persistLearn, hwGloss,
  checkRootGuess, explainRootMiss, buildStudyChallenge, recordDecodeAttempt,
  buildHomeworkFeed, buildRootAtlas, getRootFormsSummary,
} from './learn.js';
import { ROOT_TYPE_META } from './sarf.js';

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
    else mastered++;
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
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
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
  if (d < DAY) return `in ${Math.max(1, Math.round(d / 36e5))}h`;
  return `in ${Math.round(d / DAY)}d`;
}
const markWord = (sentence, w) => {
  if (!sentence) return '';
  const i = w ? sentence.indexOf(w) : -1;
  return i < 0 ? esc(sentence) : esc(sentence.slice(0, i)) + `<mark>${esc(w)}</mark>` + esc(sentence.slice(i + w.length));
};
const spaced = w => [...norm(w)].join(' ');
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  t.hidden = false;
  if (action) t.querySelector('button').onclick = () => { action.run(); t.hidden = true; };
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, 3800);
}

const ICON = {
  save: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 3h9a.5.5 0 0 1 .5.5v13.3a.3.3 0 0 1-.47.25L10 14l-4.53 3.05a.3.3 0 0 1-.47-.25V3.5a.5.5 0 0 1 .5-.5z"/></svg>',
  expand: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11.5 3.5h5v5M8.5 16.5h-5v-5M16.5 3.5 11 9M3.5 16.5 9 11"/></svg>',
  copy: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="1.5"/><path d="M13 7V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13H7"/></svg>',
  plus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11"/></svg>',
  text: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5h7l3 3v10H5z"/><path d="M8 9.5h5M8 12.5h5"/></svg>',
  book: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 4.5A2 2 0 0 1 6.5 3H16v13.5H6.5a2 2 0 0 0-2 1.5z"/><path d="M4.5 16a2 2 0 0 1 2-1.5H16"/></svg>',
  review: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="5" width="13" height="10" rx="1.5"/><path d="M6.5 3h7"/></svg>',
  learn: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5 17 7l-7 3.5L3 7z"/><path d="M5.5 8.5v4.5c0 1.4 2 2.5 4.5 2.5s4.5-1.1 4.5-2.5V8.5"/></svg>',
  vocab: ICON_VOCAB(),
  history: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="M10 6.5V10l2.5 1.5"/></svg>',
  moon: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15.5 12.5A6 6 0 0 1 7.5 4.5a6 6 0 1 0 8 8z"/></svg>',
  search: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg>',
  trash: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 10h6.6L14 6"/></svg>',
  back: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4.5 6.5 10l5.5 5.5"/></svg>',
  next: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4.5 13.5 10 8 15.5"/></svg>',
  download: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v9M6.5 9 10 12.5 13.5 9M4 16h12"/></svg>',
  edit: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5l3 3L8 15H5v-3z"/></svg>',
  folder: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H8l1.5 1.5h6A1.5 1.5 0 0 1 17 8v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z"/></svg>',
  sparkle: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 11.7 7.3 16.5 9 11.7 10.7 10 15.5 8.3 10.7 3.5 9 8.3 7.3z"/><path d="M15.5 13.5v3M14 15h3"/></svg>',
  check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5 8.2 14.2 15.5 6.5"/></svg>',
  warn: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5 17.2 16H2.8z"/><path d="M10 8.5v3.5"/><circle cx="10" cy="14" r=".6" fill="currentColor" stroke="none"/></svg>',
  close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/></svg>',
  chevUp: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 12.5 10 8l4.5 4.5"/></svg>',
  chevDown: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 7.5 10 12l4.5-4.5"/></svg>',
  refresh: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15.5 8A6 6 0 0 0 4.8 6.5M4.5 4v3h3M4.5 12A6 6 0 0 0 15.2 13.5M15.5 16v-3h-3"/></svg>',
  zoomIn: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="M9 6.5v5M6.5 9h5M13 13l4 4"/></svg>',
  zoomOut: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="M6.5 9h5M13 13l4 4"/></svg>',
  toc: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13M3.5 10h9M3.5 14.5h11"/></svg>',
  filter: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.5"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2"/></svg>',
  settings: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2.5"/><path d="M10 2.5v2m0 11v2m7.5-7.5h-2m-11 0h-2m12.8-5.3-1.4 1.4m-7.8 7.8-1.4 1.4m10.6 0-1.4-1.4M6.1 6.1 4.7 4.7"/></svg>',
};
function ICON_VOCAB() { return '<svg viewBox="0 0 20 20"><path d="M5.5 3h9a.5.5 0 0 1 .5.5v13.3a.3.3 0 0 1-.47.25L10 14l-4.53 3.05a.3.3 0 0 1-.47-.25V3.5a.5.5 0 0 1 .5-.5z"/></svg>'; }

// ---------- Settings ----------
function applySettings() {
  const s = db.settings, root = document.documentElement;
  if (s.theme === 'jelly') s.theme = 'system';
  if (s.theme === 'system') delete root.dataset.theme; else root.dataset.theme = s.theme;
  post({ type: 'theme', theme: s.theme }); // syncs Mac app native panels & Metal backdrop with Desk theme
  root.dataset.arFont = s.arFont;
  root.dataset.size = s.size;
  desk.classList.toggle('focus-mode', !!s.focusMode);
  $$('#settings .seg[data-setting]').forEach(seg => {
    const k = seg.dataset.setting;
    $$('button', seg).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === s[k])));
  });
  $$('[data-quick-theme]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.quickTheme === s.theme));
  });
  const scMode = getScaffoldMode();
  $$('#settings .seg[data-learn-setting="scaffold"] button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.v === scMode));
  });
  const study = getStudyMode();
  $$('#settings .seg[data-learn-setting="study"] button').forEach(b => {
    b.setAttribute('aria-pressed', String((b.dataset.v === 'on') === study));
  });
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
  $$('#settings .seg[data-dict-setting="lisan"] button').forEach(b => {
    b.setAttribute('aria-pressed', String((b.dataset.v === 'on') === lisanOn));
  });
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
  toast(on ? 'Study mode on: extract root & form first' : 'Study mode off');
}

function toggleFocus() {
  db.settings.focusMode = !db.settings.focusMode;
  persist();
  applySettings();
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
const STAGE_LABEL = { boot: 'Starting…', index: 'Loading Hans Wehr…', hw: 'Loading morphology…', morph: 'Loading Wiktionary…', full: 'All lexicons ready' };
onEngineUpdate(stage => {
  const el = $('#engine-status');
  el.classList.toggle('ready', stage === 'full');
  el.lastElementChild.textContent = STAGE_LABEL[stage] || stage;
  // A lookup made before Wiktionary arrived may be missing entries: refresh it quietly.
  if (stage === 'full' && cur?.stage && cur.stage !== 'full') lookup(cur.q, cur.ctx, { quiet: true, keepStack: true });
  // Learn needs Hans Wehr (decode words) and morphology (coverage): redraw it once each arrives.
  // Stages can be skipped (cached data jumps straight ahead), so redraw on any stage past the index.
  if (atLeast('hw') && !learnSession) {
    const rn = route().name;
    if (rn === 'learn') renderLearn();
    else if (rn === 'desk' && atLeast('morph')) refreshCoverage(true);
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
    segments: [
      a.pre[0] && { role: 'prefix', ar: a.pre[0], gloss: a.pre[2] || 'prefix' },
      { role: 'stem', ar: a.stem[0], gloss: (a.stem[2] || '').split(';')[0] },
      a.suf[0] && { role: 'suffix', ar: a.suf[0], gloss: a.suf[2] || 'suffix' },
    ].filter(Boolean),
    root: rootLabel(a.stem),
    gloss: [a.pre[2], (a.stem[2] || '').replace(/;/g, '; '), a.suf[2]].filter(Boolean).join(' + '),
  }));

  m.roots = roots.map(rid => {
    const r = state.byId.get(rid);
    return r && { id: rid, letters: [...r[1]].join(' '), quran: r[5] || 0, words: (state.kids.get(rid)?.length || 0) + 1, forms: state.formsBy.get(rid)?.length || 0 };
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
  // Keep the engine's hit order: it already leads with the reading the parse supports.
  const hitEntries = [...hits].map(id => state.byId.get(id)).filter(Boolean);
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
    if (r) m.answers.push({ source: 'hw', key: 'hw:' + r[0], head: r[1], tr: r[6] || '', label: 'Root', html: defHtml(formICut(r)), gloss: shortGloss(formICut(r), 140), root: rootLetters(r[0]) });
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
    if (tk) el.classList.toggle('sticky', isStickyWord(tk.w));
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
  const pct = state.M ? estimateCoverage(words).pct : null;
  const title = curText ? curText.title : (curBook ? `${curBook.book.title} · p.${curBook.page}` : '');
  pageRead = { key, words, openedAt: Date.now(), pct, title };
  learnDb.lastRead = { pageKey: key, at: Date.now() };
  persistLearn();
  const el = $('#page-cov-stat');
  if (el && pct != null) {
    el.hidden = false;
    el.textContent = `≈${pct}% known`;
    el.title = 'Estimated share of this page’s words you can read on your own (goal 98%)';
  }
  if (curBook) renderNextPagePreview();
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
      mount.innerHTML = `<div class="next-preview">
        <span class="np-lbl">Next page ≈${pct}% · new roots</span>
        ${roots.map(r => `<button type="button" class="np-root" data-q="${esc(r.letters)}" title="${esc(r.hint || '')}"><span class="ar" lang="ar">${esc(r.letters)}</span></button>`).join('')}
      </div>`;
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
  if (el) { el.textContent = `${pct}% unassisted`; el.title = 'Share of this page’s distinct words you read without clicking'; }
  renderPageRecallStrip();
}

function renderPageRecallStrip() {
  const mount = $('#page-recall-mount');
  if (!mount) return;
  const items = selectPageRecallItems(pageTapLog, 3);
  if (items.length < 2 && !pageRecallState?.active) {
    mount.innerHTML = '';
    return;
  }
  if (!pageRecallState?.active) {
    const previewWords = items.map(it => `<span class="ar" lang="ar" style="font-size:17px">${esc(it.word)}</span>`).join(' · ');
    mount.innerHTML = `<div class="page-recall">
      <div class="pr-bar">
        <div>
          <div class="pr-title">Quick page check</div>
          <div class="pr-sub">Lock in ${items.length} key words from this page before moving on: ${previewWords}</div>
        </div>
        <button type="button" class="btn sm primary" data-act="start-page-recall">Start</button>
      </div>
    </div>`;
    return;
  }
  if (pageRecallState.done) {
    const total = pageRecallState.items.length;
    const hit = pageRecallState.recalledCount;
    mount.innerHTML = `<div class="page-recall">
      <div class="pr-bar">
        <div>
          <div class="pr-title">Page locked in · ${hit}/${total} recalled</div>
          <div class="pr-sub">${hit === total ? 'Solid retention — you’re needing Qamus less on these.' : 'Missed words were marked sticky so Qamus watches for them next time.'}</div>
        </div>
        <button type="button" class="btn sm ghost" data-act="close-page-recall">Done</button>
      </div>
    </div>`;
    return;
  }
  const it = pageRecallState.items[pageRecallState.idx];
  const stepNum = pageRecallState.idx + 1;
  const total = pageRecallState.items.length;
  const saved = liveCards().some(c => norm(c.head) === norm(it.head || it.word) || norm(c.w) === norm(it.word));
  mount.innerHTML = `<div class="page-recall">
    <div class="pr-bar">
      <div class="pr-title">Quick page check (${stepNum} of ${total})</div>
      <button type="button" class="btn sm ghost" data-act="close-page-recall">Dismiss</button>
    </div>
    <div class="pr-card">
      <div class="pr-step-meta">
        <span>${it.isSticky ? 'Sticky word' : it.tier === 'dynamic' ? 'Multi-sense word' : it.tier === 'core' ? 'Core word' : 'From this page'}</span>
        ${it.root ? `<span>root <span class="ar" lang="ar" style="font-size:15px">${esc(it.root)}</span></span>` : ''}
      </div>
      <p class="pr-sentence" lang="ar">${markWord(it.sentence || it.word, it.word)}</p>
      ${pageRecallState.revealed ? `<div class="pr-answer">
        <span class="pr-word" lang="ar">${esc(it.head || it.word)}</span>
        <span class="pr-gloss">${esc(it.gloss)}</span>
        <div class="pr-btns">
          <button type="button" class="btn sm primary" data-act="recall-grade" data-ok="1">Got it</button>
          <button type="button" class="btn sm" data-act="recall-grade" data-ok="0">Still shaky</button>
          ${!saved ? `<button type="button" class="btn sm ghost" data-act="recall-save">${ICON.save}<span>Save word</span></button>` : `<span class="pill good" style="height:24px">Saved</span>`}
        </div>
      </div>` : `<div class="pr-btns">
        <button type="button" class="btn sm primary" data-act="recall-reveal">Reveal meaning</button>
      </div>`}
    </div>
  </div>`;
}

async function lookup(q, ctx = {}, opts = {}) {
  q = String(q || '').trim();
  if (!q) return;
  if (!opts.keepStack && !opts.fromLink) inspStack = [];
  if (opts.fromLink && cur?.model) inspStack.push({ q: cur.q, ctx: cur.ctx });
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
  if (route().name === 'entry' && route().arg === q) renderEntry(q);
  post({ type: 'lookup', lookup: window.qamus.current() });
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
  return answers[0] || null;
}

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
    b.classList.toggle('on', on);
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
    b.classList.toggle('saved', on && b.classList.contains('btn'));
    if (b.classList.contains('btn')) b.querySelector('.lbl').textContent = on ? 'Saved' : 'Save';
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
function saveBtn(a, big = false) {
  if (saveables.size > 4000) saveables.clear();
  const k = 's' + (saveSeq++);
  saveables.set(k, a);
  const on = isSaved(a, cur?.ctx?.word || cur?.q || a.head);
  return big
    ? `<button type="button" class="btn sm${on ? ' saved' : ''}" data-save="${k}" title="Save to vocabulary (S)">${ICON.save}<span class="lbl">${on ? 'Saved' : 'Save'}</span></button>`
    : `<button type="button" class="save-mini${on ? ' on' : ''}" data-save="${k}" title="Save to vocabulary" aria-label="Save ${esc(a.head)}">${ICON.save}</button>`;
}

function renderInspector() {
  if (!cur) {
    insp.innerHTML = `<div class="insp-empty">
      <div class="big-ar" lang="ar">قاموس</div>
      <p><strong>Click any word</strong> in a text to look it up.</p>
      <p>Or press <kbd>⌘K</kbd> to search.</p>
      <div class="keys">
        <span>Next / previous word <span><kbd>←</kbd> <kbd>→</kbd></span></span>
        <span>Save with sentence <kbd>S</kbd></span>
        <span>Open full entry <kbd>↵</kbd></span>
      </div>
    </div>`;
    return;
  }
  if (cur.loading) {
    insp.innerHTML = `<div class="hw-hero-card">
      <div class="hw-head"><h2 class="hw-word" lang="ar">${esc(cur.q)}</h2></div>
    </div>
    <div class="state-loading" aria-busy="true" aria-label="${atLeast('morph') ? 'Looking up word' : 'Loading lexicons'}">
      <span class="skel skel-lg"></span>
      <span class="skel skel-md"></span>
      <span class="skel skel-sm"></span>
    </div>`;
    return;
  }
  insp.innerHTML = entryHtml(cur.model, { full: false });
  openDefaultSources(insp);
  renderGrammarTray();
}

let trayCollapsed = false;
function analysisBadgeHtml(a) {
  if (!a || typeof a !== 'object') return '';
  const pct = typeof a.camelConfidence === 'number' ? Math.round(a.camelConfidence * 100) : null;
  if (a.camelAgreement === 'agreed') {
    return `<span class="pill good" style="height:20px">CAMeL verified${pct != null ? ` ${pct}%` : ''}</span>`;
  }
  if (a.camelAgreement === 'check') {
    return `<span class="pill" style="height:20px;border-color:var(--accent);color:var(--accent)">check parse · CAMeL vs AI</span>`;
  }
  if (a.camelAgreement === 'split') {
    return `<span class="pill" style="height:20px;border-color:var(--accent);color:var(--accent)">CAMeL split${pct != null ? ` ${pct}%` : ''}</span>`;
  }
  if (a.morphVerified) {
    return `<span class="pill good" style="height:20px">morphology verified</span>`;
  }
  return '';
}

function renderGrammarTray() {
  if (!grammarTray) return;
  const inReader = route().name === 'text' || route().name === 'book';
  const ctx = cur?.ctx || {};
  if (!inReader || !ctx.sentence) {
    grammarTray.hidden = true;
    grammarTray.innerHTML = '';
    return;
  }

  grammarTray.hidden = false;
  grammarTray.classList.toggle('collapsed', trayCollapsed);
  const a = cur?.analysis;
  const word = ctx.word || cur?.q || '';
  const chev = trayCollapsed ? ICON.chevUp : ICON.chevDown;

  // Respect the anti-crutch Recall Gate & Active Study Decode: never spoil meaning in bottom Grammar tray while decoding!
  if (cur?.scaffold?.gated || studyLayered()) {
    const isStudyOnly = studyLayered() && !cur?.scaffold?.gated;
    const readyLbl = isStudyOnly
      ? (a && typeof a === 'object' && !a.error && !a.partial
          ? 'Grammar ready · decode above to unlock'
          : a === 'pending' || a?.partial
            ? 'Preparing grammar in background…'
            : 'Study mode · decode before peeking')
      : (a && typeof a === 'object' && !a.error && !a.partial
          ? 'Grammar ready · waiting for recall'
          : a === 'pending' || a?.partial
            ? 'Preparing grammar in background…'
            : 'Try recalling before peeking');
    grammarTray.innerHTML = `<div class="gt-inner">
      <div class="gt-bar">
        <span class="gt-title">Grammar</span>
        <span class="gt-word" lang="ar">${esc(word)}</span>
        <span class="gt-pos muted">${esc(readyLbl)}</span>
        <div class="gt-bar-right">
          <button type="button" class="btn sm primary" data-act="${isStudyOnly ? 'study-meaning' : 'reveal-gate'}">${isStudyOnly ? 'Skip to meaning (Space)' : 'Reveal (Space)'}</button>
        </div>
      </div>
    </div>`;
    return;
  }

  if (a && typeof a === 'object' && a.partial) {
    grammarTray.innerHTML = `<div class="gt-inner">
      <div class="gt-bar" data-act="toggle-tray">
        <span class="gt-title">Grammar</span>
        <span class="gt-word" lang="ar">${esc(word)}</span>
        <span class="gt-pos muted">Finishing iʿrāb…</span>
        <div class="gt-bar-right"><span class="gt-chev">${chev}</span></div>
      </div>
      ${trayCollapsed ? '' : `<div class="gt-body">
        ${a.clauseTranslation ? `<div class="gt-band">
          <p class="gt-clause">“${esc(a.clauseTranslation)}”</p>
        </div>` : ''}
        <div class="gt-grid">
          <div class="gt-col">
            <div>
              <p class="gt-sec-lbl">Meaning here</p>
              <p class="gt-meaning">${esc(a.meaningHere || '…')}</p>
            </div>
            ${a.contextNote ? `<div class="gt-why"><p class="gt-sec-lbl">Why here</p><p class="gt-why-txt">${esc(a.contextNote)}</p></div>` : ''}
          </div>
          <div class="gt-col">
            <div>
              <p class="gt-sec-lbl">Iʿrāb &amp; role · الإعراب</p>
              <p class="gt-streaming-note">Analyzing morphology &amp; iʿrāb…</p>
            </div>
          </div>
        </div>
      </div>`}
    </div>`;
    return;
  }

  if (a === 'pending') {
    grammarTray.innerHTML = `<div class="gt-inner">
      <div class="gt-bar" data-act="toggle-tray">
        <span class="gt-title">Grammar in context</span>
        <span class="gt-word" lang="ar">${esc(word)}</span>
        <span class="gt-pos muted">Analyzing with local AI…</span>
        <div class="gt-bar-right"><span class="gt-chev">${chev}</span></div>
      </div>
    </div>`;
    return;
  }

  if (a && a.error) {
    grammarTray.innerHTML = `<div class="gt-inner">
      <div class="gt-bar" data-act="toggle-tray">
        <span class="gt-title">Grammar in context</span>
        <span class="gt-word" lang="ar">${esc(word)}</span>
        <div class="gt-bar-right">
          <button type="button" class="btn sm" data-act="analyze">${ICON.refresh}<span>Retry</span></button>
          <span class="gt-chev">${chev}</span>
        </div>
      </div>
      ${trayCollapsed ? '' : `<div class="gt-body"><div class="state-error-banner">${ICON.warn}<span>Couldn’t analyze: ${esc(a.error)}</span></div></div>`}
    </div>`;
    return;
  }

  if (a && typeof a === 'object') {
    const posLine = [a.partOfSpeech && esc(a.partOfSpeech), a.arabicTag && `<span class="ar" style="font-size:15px">${esc(a.arabicTag)}</span>`].filter(Boolean).join(' · ');
    const mods = (a.actingOnIt || []).map(g => `<div class="gt-item">
      ${g.particle ? `<span class="gt-ar" lang="ar">${esc(g.particle)}</span>` : ''}
      ${g.effect ? `<span class="gt-eff">→ ${esc(g.effect)}</span>` : ''}
      ${g.role ? `<span class="gt-rel-sub">${esc(g.role)}</span>` : ''}
    </div>`).join('');
    const args = (a.arguments || []).map(g => `<div class="gt-item">
      <span class="gt-rel">${esc(g.relation || '')}</span>
      <span class="gt-ar" lang="ar">${esc(g.arabic || '')}</span>
      ${g.note ? `<span class="gt-eff">${esc(g.note)}</span>` : ''}
    </div>`).join('');

    grammarTray.innerHTML = `<div class="gt-inner">
      <div class="gt-bar" data-act="toggle-tray">
        <span class="gt-title">Grammar</span>
        <span class="gt-word" lang="ar">${esc(a.vocalized || word)}</span>
        ${posLine ? `<span class="gt-pos">${posLine}</span>` : ''}
        ${analysisBadgeHtml(a)}
        <div class="gt-bar-right">
          <button type="button" class="btn ghost sm" data-act="analyze" title="Re-analyze this word">${ICON.refresh}<span>Re-run</span></button>
          <span class="gt-chev">${chev}</span>
        </div>
      </div>
      ${trayCollapsed ? '' : `<div class="gt-body">
        ${(a.diacritizedLine || a.clauseTranslation) ? `<div class="gt-band">
          ${a.diacritizedLine ? `<p class="gt-diac" lang="ar">${esc(a.diacritizedLine)}</p>` : ''}
          ${a.clauseTranslation ? `<p class="gt-clause">“${esc(a.clauseTranslation)}”</p>` : ''}
        </div>` : ''}
        <div class="gt-grid">
          <div class="gt-col">
            <div>
              <p class="gt-sec-lbl">Meaning here</p>
              <p class="gt-meaning">${esc(a.meaningHere || '—')}</p>
            </div>
            ${a.contextNote ? `<div class="gt-why"><p class="gt-sec-lbl">Why here</p><p class="gt-why-txt">${esc(a.contextNote)}</p></div>` : ''}
            ${mods ? `<div><p class="gt-sec-lbl">Acting on it · العوامل</p><div class="gt-chips">${mods}</div></div>` : ''}
          </div>
          <div class="gt-col">
            <div>
              <p class="gt-sec-lbl">Iʿrāb &amp; role · الإعراب</p>
              ${a.syntaxRole ? `<p class="gt-role">${esc(a.syntaxRole)}</p>` : ''}
              ${args ? `<div class="gt-chips">${args}</div>` : ''}
            </div>
          </div>
        </div>
        ${a.camelAlternative ? `<p class="gt-warn">${ICON.warn}<span>${esc(a.camelAlternative)}</span></p>` : ''}
        ${a.ambiguityNote ? `<p class="gt-note">${esc(a.ambiguityNote)}</p>` : ''}
      </div>`}
    </div>`;
    return;
  }

  grammarTray.innerHTML = `<div class="gt-inner">
    <div class="gt-bar" data-act="toggle-tray">
      <span class="gt-title">Grammar in context</span>
      <span class="gt-word" lang="ar">${esc(word)}</span>
      <div class="gt-bar-right">
        ${native() ? `<button type="button" class="btn sm primary" data-act="analyze">Explain</button>` : ''}
        <span class="gt-chev">${chev}</span>
      </div>
    </div>
  </div>`;
}

function entryHtml(m, { full, highlightForm = '' }) {
  const ctx = cur?.q === m.query || cur?.model === m ? (cur.ctx || {}) : {};
  const back = !full && inspStack.length
    ? `<button type="button" class="btn ghost sm" data-act="insp-back" style="margin:-4px 0 8px -8px">${ICON.back}<span>${esc(inspStack[inspStack.length - 1].q)}</span></button>` : '';

  if (m.kind === 'english') {
    return `${back}<p class="kicker">English · ${plural(m.total, 'match')}</p>
      <h2 style="margin:0 0 14px;font-size:22px">“${esc(m.query)}”</h2>
      ${m.english.length ? `<div>${m.english.map(e => `<div class="entry">
        <div class="entry-h"><span class="ar lk" data-q="${esc(e[1])}">${esc(e[1])}</span>${e[6] ? `<span class="tr">${esc(e[6])}</span>` : ''}</div>
        <div class="def">${esc(shortGloss(stripHead(e), 160))}</div></div>`).join('')}</div>` : `<p class="empty">No Hans Wehr definitions mention that.</p>`}`;
  }
  if (m.kind === 'fallback') {
    return `${back}<div class="hw-head"><h2 class="hw-word" lang="ar">${esc(m.query)}</h2></div>
      <p class="muted">No entry found. Closest spellings:</p>
      <div class="chips">${m.near.map(r => `<button type="button" class="chip" data-q="${esc(r[1])}"><span class="ar">${esc(r[1])}</span></button>`).join('') || '<span class="muted">None</span>'}</div>`;
  }
  if (m.kind === 'passage') {
    return `${back}<p class="kicker">That’s a passage</p>
      <p class="context-quote">${esc(m.query)}</p>
      <div class="insp-foot"><button type="button" class="btn primary" data-act="passage-to-text">${ICON.text}<span>Open as a text</span></button></div>`;
  }

  const primaryTarget = primarySaveTarget() || m.answers[0];
  const primarySaved = primaryTarget ? isSaved(primaryTarget, cur?.ctx?.word || cur?.q || primaryTarget.head) : false;
  const primaryTip = primaryTarget?.gloss ? `Save ${primaryTarget.head} (“${plain(primaryTarget.gloss).slice(0, 60)}”) (S)` : 'Save to vocabulary (S)';
  const asWritten = ctx.word && norm(ctx.word) !== norm(m.word) ? ctx.word : '';
  const parts = [];
  const pills = [];
  const prof = cur?.model === m ? cur?.profile : null;
  const rf = cur?.model === m ? cur?.rootFamily : null;
  const scaf = !full && cur?.model === m ? cur?.scaffold : null;
  const isGated = !!scaf?.gated;
  // Study mode: root first, then the form, then the meaning. How far you open it says what tripped you.
  const studyStep = !full && !isGated && cur?.model === m ? (cur?.studyStep || 0) : 0;
  const layered = studyStep > 0 && studyStep < 3;

  if (asWritten) pills.push(`<span class="pill">as written <span class="ar">${esc(asWritten)}</span></span>`);
  if (!layered) {
    for (const r of m.roots) pills.push(`<button type="button" class="pill accent" data-q="${esc(r.letters)}" title="Open root">root <span class="ar">${esc(r.letters)}</span></button>`);
    if (m.roots[0]?.quran) pills.push(`<span class="pill gold">Qur’an ${m.roots[0].quran}×</span>`);
    if (prof?.badge && prof.tone !== 'muted') pills.push(`<span class="pill ${esc(prof.tone)}" title="${esc(prof.guidance || '')}">${esc(prof.badge)}</span>`);
    if (prof?.isSticky) pills.push(`<span class="pill sticky" title="Looked up repeatedly — extra focus recommended">Sticky · ${prof.lookups}×</span>`);
    if (m.exactHarakat) pills.push(`<span class="pill good">exact harakat</span>`);
    if (m.sources.particles?.[0]) pills.push(`<span class="pill gold"><span class="ar">${esc(m.sources.particles[0].arCat)}</span></span>`);
  }

  const headDisplayWord = layered && ctx.word ? ctx.word : m.word;
  // Card 1: Sculpted Hero Calligraphic Stage + Docked Morphology Parse
  const heroHeadHtml = `<div class="hw-head">
    <div>
      <h2 class="hw-word" lang="ar">${esc(headDisplayWord)}</h2>
      ${!layered && m.tr ? `<div class="hw-tr">${esc(m.tr)}</div>` : ''}
    </div>
    <div class="hw-actions">
      ${primaryTarget ? `<button type="button" class="btn sm${primarySaved ? ' saved on' : ''}" data-act="save-primary" title="${esc(primaryTip)}">${ICON.save}<span class="lbl">${primarySaved ? 'Saved' : 'Save'}</span></button>` : ''}
      ${!full ? `<button type="button" class="btn sm ghost" data-act="open-entry" title="Open full entry (↵)" aria-label="Open full entry">${ICON.expand}</button>${route().name === 'book' ? `<button type="button" class="btn sm ghost" data-act="close-inspector" title="Close inspector (Esc)" aria-label="Close inspector">${ICON.close}</button>` : ''}` : `<button type="button" class="btn sm ghost" data-copy="${esc(m.word)}" title="Copy">${ICON.copy}</button>`}
    </div>
  </div>${pills.length ? `<div class="hw-meta">${pills.join('')}</div>` : ''}`;

  let parseDockHtml = '';
  if (m.parses.length && (!isGated || scaf.hintLevel >= 1) && (!layered || studyStep >= 2)) {
    const [p0, ...rest] = m.parses;
    parseDockHtml = `<div class="hw-parse-dock">
      <div class="parse">
        <div class="parse-row">${p0.segments.map(s => `<span class="mseg${s.role === 'stem' ? ' stem' : ''}"><span class="ar">${esc(s.ar)}</span><span class="gl">${isGated || layered ? esc(s.role) : esc(s.gloss)}</span></span>`).join('')}</div>
        ${!isGated && !layered && rest.length ? `<div class="parse-alt">Also: ${rest.map(p => `<span class="ar" style="font-size:15px">${esc(p.segments.map(s => s.ar).join('+'))}</span> <span>${esc(p.gloss.slice(0, 60))}</span>`).join(' · ')}</div>` : ''}
      </div>
    </div>`;
  }

  parts.push(`${back}<div class="hw-hero-card">${heroHeadHtml}${parseDockHtml}</div>`);

  if (layered) parts.push(studyStepHtml(m, studyStep, rf));
  if (!full && studyStep >= 3 && cur?.studyChallenge?.active && !isGated) {
    parts.push(studyBridgeBannerHtml(cur.studyChallenge, cur.studyState));
  }

  if (!isGated && !layered && (prof?.guidance || prof?.saveNudge)) {
    parts.push(`<div class="learn-guidance">
      ${prof.guidance ? `<span>${esc(prof.guidance)}</span>` : ''}
      ${prof.saveNudge && !primarySaved ? `<div class="learn-nudge-row"><span>${esc(prof.saveNudge)}</span><button type="button" class="btn sm" data-act="save-primary">${ICON.save}<span>Save</span></button></div>` : ''}
    </div>`);
  }

  if (isGated) {
    const clues = [];
    if (scaf.rootLetters) clues.push(`<span class="rg-clue-chip">root <span class="ar" lang="ar">${esc(scaf.rootLetters)}</span></span>`);
    if (scaf.formInfo && scaf.hintLevel >= 1) clues.push(`<span class="rg-clue-chip">Form ${esc(scaf.formInfo.roman)} <span class="ar" lang="ar">${esc(scaf.formInfo.wazn)}</span> · ${esc(scaf.formInfo.sense)}</span>`);
    if (scaf.hintLevel >= 1 && scaf.knownSibs?.length) {
      for (const s of scaf.knownSibs.slice(0, 2)) {
        clues.push(`<span class="rg-clue-chip">known kin: <span class="ar" lang="ar">${esc(s.word)}</span>${s.gloss ? ` (${esc(s.gloss)})` : ''}</span>`);
      }
    }
    if (scaf.hintLevel >= 1 && scaf.parse0?.segments?.length > 1) {
      clues.push(`<span class="rg-clue-chip">${scaf.parse0.segments.map(s => `<span class="ar" lang="ar">${esc(s.ar)}</span>`).join(' + ')}</span>`);
    }
    parts.push(`<div class="recall-gate${scaf.kind === 'should_know' ? ' should-know' : ''}">
      <div class="rg-head">
        <span class="rg-title">${esc(scaf.title)}</span>
        <button type="button" class="btn sm ghost" data-act="scaffold-off" title="Turn off learning hints" style="height:22px;font-size:11px;padding:0 6px">Pause hints</button>
      </div>
      <p class="rg-sub">${esc(scaf.subtitle)}</p>
      ${clues.length ? `<div class="rg-clues">${clues.join('')}</div>` : ''}
      <div class="rg-actions">
        <button type="button" class="btn sm primary" data-act="knew-gate">I knew it</button>
        ${scaf.hintLevel < 1 ? `<button type="button" class="btn sm" data-act="hint-gate">Show clue</button>` : ''}
        <button type="button" class="btn sm" data-act="forgot-gate">${scaf.kind === 'should_know' ? 'Forgot · Reveal' : 'Reveal'}</button>
        <span class="rg-kbd key-hint"><kbd>Space</kbd> reveal</span>
      </div>
    </div>`);
  }

  if (m.retry) parts.push(`<p class="muted" style="font-size:12.5px;margin:8px 0 0">No direct match for <span class="ar">${esc(m.retry.from)}</span>; showing <span class="ar">${esc(m.retry.word)}</span> ${m.retry.why === 'al' ? 'without the leading ال' : 'without the emphatic نّ'}.</p>`);

  // Card 2: Lead Meaning IMMEDIATELY above the fold
  if (m.answers.length && !layered) {
    const ansHtml = m.answers.map((a, i) => `<div class="answer${i === 0 ? ' lead' : ''}${full ? '' : ' clamp'}">
      <div class="answer-head"><span class="ar">${esc(a.head)}</span>${a.tr ? `<span class="tr">${esc(a.tr)}</span>` : ''}<span class="pill" style="height:20px;font-size:11px">${esc(a.label)}</span><span style="margin-left:auto">${saveBtn(a)}</span></div>
      <div class="def">${a.html}</div></div>`).join('');
    parts.push(isGated
      ? `<div class="block"><p class="block-title">Meaning</p><div class="gated-answers" data-act="reveal-gate"><div class="gated-blur">${ansHtml}</div><div class="gated-veil"><span>Click or press Space to reveal</span></div></div></div>`
      : `<div class="block"><p class="block-title">Meaning</p>${ansHtml}</div>`);
  }

  // Quick Lexicon Jump Bar
  if (!isGated && !layered && m.sources) {
    const srcChips = [];
    if (m.sources.roots?.length) srcChips.push(['hw', 'Hans Wehr']);
    if (m.sources.laneKeys?.length) srcChips.push(['lane', 'Lane']);
    for (const id of AR_IDS) {
      if (isArDictEnabled(id) && m.sources.arKeys?.[id]?.length) srcChips.push([`ar-${id}`, AR_DICTS[id].name]);
    }
    if (m.sources.wikt?.length && state.W) srcChips.push(['wikt', 'Wiktionary']);
    if (srcChips.length > 1) {
      parts.push(`<div class="lex-bar">${srcChips.map(([k, lbl]) => `<button type="button" class="lex-pill" data-act="jump-src" data-src="${esc(k)}">${esc(lbl)}</button>`).join('')}</div>`);
    }
  }

  // Pillar 3: Root-Family Mastery Map
  if (!isGated && !layered && rf && rf.familyChips.length > 1) {
    parts.push(`<div class="block"><div class="root-map">
      <div class="rm-head">
        <span class="rm-title">Root family <span class="ar" lang="ar">${esc(rf.letters)}</span></span>
        <span class="rm-stat">${rf.knownCount ? `${rf.knownCount} saved · ` : ''}${rf.totalDerivatives} derivatives${rf.totalForms ? ` · ${rf.totalForms} forms` : ''}</span>
      </div>
      ${rf.formInfo ? `<div class="rm-form">Pattern: <strong>Form ${esc(rf.formInfo.roman)}</strong> <span class="ar" lang="ar">${esc(rf.formInfo.wazn)}</span> · ${esc(rf.formInfo.sense)}</div>` : ''}
      <div class="rm-chips">${rf.familyChips.map(ch => `<button type="button" class="rm-chip${ch.isKnown ? ' known' : ''}${ch.isCurrent ? ' current' : ''}" data-q="${esc(ch.word)}" title="${ch.isKnown ? 'In your vocabulary' : 'Open derivative'}"><span class="ar" lang="ar">${esc(ch.word)}</span>${ch.isKnown ? ICON.check : ''}</button>`).join('')}</div>
    </div></div>`);
  }

  // Quiet Study Context Footer (sentence quote + trip reflection tucked cleanly below lead meaning)
  if (ctx.sentence) {
    let tripChipsHtml = '';
    if (!isGated && !layered && cur?.model === m && cur?.encounterId) {
      const enc = getEncounter(cur.encounterId);
      const activeTrip = enc?.tripExplicit ? enc.trip : null;
      const chips = [
        ['word', 'The word'],
        ['prefix', 'Prefix / suffix'],
        ['form', 'The form'],
        ['meaning', 'Meaning here'],
      ];
      tripChipsHtml = `<div class="trip-row">
        <span class="trip-lbl">What tripped you?</span>
        <div class="trip-chips">${chips.map(([k, lbl]) => `<button type="button" class="trip-chip${activeTrip === k ? ' on' : ''}" data-act="set-trip" data-trip="${k}">${esc(lbl)}</button>`).join('')}</div>
      </div>`;
    }
    parts.push(`<div class="block study-footer">
      <p class="block-title">In this sentence</p><p class="context-quote" lang="ar">${markWord(ctx.sentence, ctx.word)}</p>
      ${tripChipsHtml}
    </div>`);
  }

  if (!isGated && !layered && (full || (route().name !== 'text' && route().name !== 'book'))) {
    parts.push(aiBlock(ctx));
  }

  parts.push(`<div class="block">${isGated || layered ? '' : ((full ? entryFormsMapHtml(m, highlightForm) : '') + sourcesHtml(m, full))}</div>`);
  return full ? `<div class="entry-view">${parts.join('')}</div>` : parts.join('');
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
  if (st?.rootOk === true) badges.push('<span class="study-badge ok">Root ✓</span>');
  else if (st?.rootOk === false) badges.push(`<span class="study-badge miss">Root: ${esc(ch.rootLetters)}</span>`);
  if (ch.expectedForm && st?.formOk !== null) {
    badges.push(st.formOk
      ? `<span class="study-badge ok">Form ${esc(ch.expectedForm)} ✓</span>`
      : `<span class="study-badge miss">Form ${esc(ch.expectedForm)}${st.formGuess ? ` (you picked ${esc(st.formGuess)})` : ''}</span>`);
  }
  if (ch.conjChallenge && st?.conjOk !== null) {
    badges.push(st.conjOk
      ? '<span class="study-badge ok">Pronoun / subject ✓</span>'
      : '<span class="study-badge miss">Pronoun trap</span>');
  }
  return `<div class="study-bridge-banner">
    <div class="study-bridge-head">
      <span class="study-kicker">Root × Form bridge</span>
      <div class="study-bridge-badges">${badges.join('')}</div>
    </div>
    <p class="study-bridge-eq"><span class="ar" lang="ar">${esc(ch.rootLetters)}</span>${ch.formInfo ? ` <span>× Form ${esc(ch.formInfo.roman)}</span> <span class="ar" lang="ar">${esc(ch.formInfo.wazn)}</span>` : ch.expectedPat ? ` <span>×</span> <span class="ar" lang="ar">${esc(ch.expectedPat.wazn)}</span>` : ''}</p>
    ${ch.bridgeSentence ? `<p class="study-bridge-txt">${esc(ch.bridgeSentence)}</p>` : ''}
    ${ch.trapNote ? `<p class="study-trap-note">${esc(ch.trapNote)}</p>` : ''}
  </div>`;
}

// Active Decode Study card: Step 1 extracts the 3-letter root (adaptive choices vs typed input),
// Step 2 identifies verb form / pattern & catches attached-pronoun traps; Step 3 unlocks meaning + bridge.
function studyStepHtml(m, step, rf) {
  const ch = cur?.studyChallenge;
  const st = cur?.studyState || freshStudyState(ch);
  if (!ch?.active) {
    const r0 = m.roots?.[0];
    return `<div class="study-card" data-step="${step}">
      <div class="study-head">
        <span class="study-kicker">Study mode</span>
        <span class="study-steps" aria-label="Step 1 of 2"><i class="on"></i><i></i></span>
      </div>
      ${r0 ? `<p class="study-root"><span class="ar" lang="ar">${esc(r0.letters)}</span></p>` : ''}
      <div class="study-actions">
        <button type="button" class="btn sm primary" data-act="study-meaning">Show meaning</button>
        <span class="key-hint"><kbd>Space</kbd> reveal</span>
      </div>
    </div>`;
  }

  if (step === 1) {
    const rtBadge = st.hintShown ? `<span class="pill" style="height:20px;font-size:11px">${esc(ch.rtLabel)}</span>` : '';
    const inputArea = st.showChoices
      ? `<div class="study-choices-grid" role="group" aria-label="Choose the 3-letter root">${ch.rootChoices.map(c =>
          `<button type="button" class="study-choice ar" lang="ar" data-act="study-root-pick" data-root="${esc(c.key)}">${esc(c.label)}</button>`).join('')}</div>`
      : `<div class="study-input-row">
          <input id="study-root-inp" class="study-root-input" dir="rtl" lang="ar" type="text" autocomplete="off" autocorrect="off" spellcheck="false" value="${esc(st.rootInput || '')}" placeholder="ف ع ل">
          <button type="button" class="btn sm primary" data-act="study-root-check">Check</button>
        </div>`;

    return `<div class="study-card" data-step="1">
      <div class="study-head">
        <span class="study-kicker">Study mode · 1. Extract the root</span>
        <span class="study-steps" aria-label="Step 1 of 3"><i class="on"></i><i></i><i></i></span>
      </div>
      <div class="study-prompt-row">
        <p class="study-ask">What 3 consonants is <span class="ar" lang="ar">${esc(ch.word)}</span> built on?</p>
        ${rtBadge}
      </div>
      ${inputArea}
      ${st.hintShown ? `<p class="study-hint-box"><strong>Affix peel:</strong> <span dir="auto">${esc(ch.peelHint)}</span></p>` : ''}
      ${st.rootFeedback ? `<p class="study-fb bad">${esc(st.rootFeedback)}</p>` : ''}
      <div class="study-actions">
        ${!st.hintShown ? `<button type="button" class="btn sm" data-act="study-peel">Peel affixes</button>` : ''}
        <button type="button" class="btn sm" data-act="study-toggle-choices">${st.showChoices ? 'Type root instead' : 'Show choices'}</button>
        <button type="button" class="btn sm ghost" data-act="study-meaning">${st.misses >= 2 ? 'Reveal answer' : 'Skip →'}</button>
      </div>
    </div>`;
  }

  // Step 2: Form I–X or pattern + optional conjugation/clitic trap check
  const formPending = !!(ch.expectedForm || ch.expectedPatternId) && st.formOk === null;
  const formResolvedHtml = !formPending && (ch.expectedForm || ch.expectedPatternId)
    ? `<p class="study-fb ${st.formOk ? 'ok' : 'bad'}">${st.formOk
        ? `✓ Form ${esc(ch.expectedForm || ch.expectedPat?.wazn)} (${esc(ch.formInfo?.wazn || ch.expectedPat?.tendency || '')})`
        : `It’s Form ${esc(ch.expectedForm || ch.expectedPat?.wazn)} · ${esc(ch.formInfo?.sense || ch.expectedPat?.tendency || '')}`}</p>`
    : '';

  const formPickerHtml = formPending
    ? (ch.expectedForm
        ? `<div class="study-subsec">
            <p class="study-ask">Which verb form is it?</p>
            <div class="study-form-grid" role="group" aria-label="Verb form I to X">${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'].map(f =>
              `<button type="button" class="study-form-btn" data-act="study-form-pick" data-form="${f}">
                <span class="sf-rom">${f}</span>
                <span class="sf-wazn ar" lang="ar">${esc(VERB_PATTERNS[f]?.wazn || '')}</span>
              </button>`).join('')}</div>
          </div>`
        : `<div class="study-subsec">
            <p class="study-ask">Which noun pattern fits best?</p>
            <div class="study-choices-grid">${ch.patternChoices.map(p =>
              `<button type="button" class="study-choice ar" lang="ar" data-act="study-form-pick" data-form="${esc(p.id)}">${esc(p.wazn)}</button>`).join('')}</div>
          </div>`)
    : formResolvedHtml;

  const conjHtml = ch.conjChallenge
    ? `<div class="study-subsec">
        <p class="study-ask">${esc(ch.conjChallenge.prompt)}</p>
        <div class="study-conj-list">${ch.conjChallenge.choices.map(c =>
          `<button type="button" class="study-conj-btn${st.conjGuess === c ? ' on' : ''}" data-act="study-conj-pick" data-choice="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      </div>`
    : '';

  return `<div class="study-card" data-step="2">
    <div class="study-head">
      <span class="study-kicker">Study mode · 2. Form &amp; structure</span>
      <span class="study-steps" aria-label="Step 2 of 3"><i class="on"></i><i class="on"></i><i></i></span>
    </div>
    <p class="study-root"><span class="pill good" style="height:22px;font-size:11px">Root ✓</span> <span class="ar" lang="ar">${esc(ch.rootLetters)}</span>${ch.rootCore ? ` <span class="study-core">${esc(ch.rootCore)}</span>` : ''}</p>
    ${formPickerHtml}
    ${conjHtml}
    <div class="study-actions">
      <button type="button" class="btn sm ghost" data-act="study-meaning">Show meaning →</button>
      <span class="key-hint"><kbd>Space</kbd> unlock</span>
    </div>
  </div>`;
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
  if (!rid) return '';
  const rows = getRootFormsSummary(rid, highlightForm);
  if (!rows.length) return '';
  return `<div class="entry-forms-map">
    <div class="efm-head">
      <span class="block-title" style="margin:0">Verb forms across this root</span>
      <span class="muted" style="font-size:11.5px">Click a form to inspect derivatives</span>
    </div>
    <div class="efm-grid">${rows.map(f => `<button type="button" class="efm-cell${f.active ? ' active' : ''}" data-q="${esc(f.arabic || m.word)}" title="${esc(f.sense)}">
      <div class="efm-top"><span class="efm-rom">${esc(f.roman)}</span><span class="ar efm-ar" lang="ar">${esc(f.arabic)}</span></div>
      ${f.wazn ? `<div class="efm-wazn muted">${esc(f.wazn)} · ${esc(f.sense)}</div>` : ''}
      ${f.gloss ? `<div class="efm-gloss">${esc(f.gloss)}</div>` : ''}
    </button>`).join('')}</div>
  </div>`;
}

function aiBlock(ctx) {
  const a = cur?.analysis;
  if (a === 'pending') return `<div class="block"><p class="block-title">Grammar in context</p><div class="state-loading" aria-busy="true" aria-label="Analyzing on-device"><span class="skel skel-lg"></span><span class="skel skel-md"></span></div></div>`;
  if (a && a.error) return `<div class="block"><p class="block-title">Grammar in context</p><div class="state-error-banner" role="alert"><div class="err-body">${ICON.warn}<span>Couldn’t analyze: ${esc(a.error)}</span></div><button type="button" class="btn sm" data-act="analyze">Retry</button></div></div>`;
  if (a && typeof a === 'object') {
    const row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : '';
    const pct = typeof a.camelConfidence === 'number' ? Math.round(a.camelConfidence * 100) : null;
    let badge = '';
    if (a.camelAgreement === 'agreed') {
      badge = ` <span class="pill good" style="height:18px">CAMeL verified${pct != null ? ` ${pct}%` : ''}</span>`;
    } else if (a.camelAgreement === 'check') {
      badge = ` <span class="pill" style="height:18px;border-color:var(--accent);color:var(--accent)">check parse · CAMeL vs AI</span>`;
    } else if (a.camelAgreement === 'split') {
      badge = ` <span class="pill" style="height:18px;border-color:var(--accent);color:var(--accent)">CAMeL split${pct != null ? ` ${pct}%` : ''}</span>`;
    } else if (a.morphVerified) {
      badge = ' <span class="pill good" style="height:18px">morphology verified</span>';
    }
    return `<div class="block"><p class="block-title">Grammar in context${badge}</p><div class="ai-result"><dl>
      ${row('Reading', a.vocalized && `<span class="ar" style="font-size:19px">${esc(a.vocalized)}</span>`)}
      ${row('Form', [a.partOfSpeech && esc(a.partOfSpeech), a.arabicTag && `<span class="ar">${esc(a.arabicTag)}</span>`].filter(Boolean).join(' · '))}
      ${row('Here', esc(a.meaningHere || ''))}
      ${row('Iʿrāb', esc(a.syntaxRole || ''))}
      ${(a.arguments || []).map(g => row(esc(g.relation), `<span class="ar">${esc(g.arabic)}</span>${g.note ? ` — ${esc(g.note)}` : ''}`)).join('')}
      ${(a.actingOnIt || []).map(g => row(esc(g.role), `<span class="ar">${esc(g.particle)}</span> ${esc(g.effect)}`)).join('')}
      ${row('Vocalized', a.diacritizedLine && `<span class="ar" style="font-size:16px">${esc(a.diacritizedLine)}</span>`)}
    </dl>${a.clauseTranslation ? `<p class="clause">“${esc(a.clauseTranslation)}”</p>` : ''}${a.camelAlternative ? `<p class="gt-warn" style="margin-top:8px">${ICON.warn}<span>${esc(a.camelAlternative)}</span></p>` : ''}${a.ambiguityNote ? `<p class="muted" style="font-size:12px;margin:6px 0 0">${esc(a.ambiguityNote)}</p>` : ''}</div></div>`;
  }
  if (!ctx.sentence) return '';
  return native()
    ? `<div class="block"><div class="ai-card"><p>Explain this word’s grammar in its sentence.</p><button type="button" class="btn sm" data-act="analyze">Explain</button></div></div>`
    : `<div class="block"><div class="ai-card"><p><strong>Grammar in context</strong> runs on-device in the Mac app, grounded in these entries.</p></div></div>`;
}

function sourcesHtml(m, full) {
  const s = m.sources, out = [];
  if (s.particles?.length > 2 || (s.particles?.length && m.answers[0]?.source !== 'particle')) {
    out.push(`<details class="src" data-src="particles"><summary>Particles <span class="n">${s.particles.length}</span></summary><div class="src-body"></div></details>`);
  }
  for (const rid of s.roots) {
    const r = state.byId.get(rid);
    if (!r) continue;
    out.push(`<details class="src" data-src="hw" data-rid="${rid}"><summary>Hans Wehr · <span class="ar" style="font-size:18px;font-weight:400">${esc([...r[1]].join(' '))}</span><span class="n">${(state.kids.get(rid)?.length || 0) + 1}</span></summary><div class="src-body"></div></details>`);
    const nf = state.formsBy.get(rid)?.length || 0;
    if (nf) out.push(`<details class="src" data-src="forms" data-rid="${rid}"><summary>Verb forms<span class="n">${nf}</span></summary><div class="src-body"></div></details>`);
  }
  if (s.wikt.length && state.W) out.push(`<details class="src" data-src="wikt"><summary>Wiktionary<span class="n">${s.wikt.length}</span></summary><div class="src-body"></div></details>`);
  for (const k of s.laneKeys) out.push(`<details class="src" data-src="lane" data-k="${esc(k)}"><summary>Lane’s Lexicon · <span class="ar" style="font-size:18px;font-weight:400">${esc([...k].join(' '))}</span></summary><div class="src-body"></div></details>`);
  for (const id of AR_IDS) {
    if (!isArDictEnabled(id)) continue;
    for (const k of s.arKeys[id] || []) out.push(`<details class="src" data-src="ar" data-jump="ar-${esc(id)}" data-dict="${id}" data-k="${esc(k)}"><summary>${esc(AR_DICTS[id].name)} · <span class="ar" style="font-size:18px;font-weight:400">${esc([...k].join(' '))}</span></summary><div class="src-body"></div></details>`);
  }
  return out.length ? `<p class="block-title">Dictionaries</p>${out.join('')}` : '';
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
        <div class="def"><strong>${esc(p.enCat)}</strong> · ${esc(p.meaning)}${p.effect ? `<br><span class="muted">عمل: ${esc(p.effect)}</span>` : ''}${p.example ? `<br>${defHtml(p.example)}` : ''}</div></div>`).join('');
    } else if (kind === 'hw') {
      const rid = +d.dataset.rid, r = state.byId.get(rid);
      const kids = state.kids.get(rid) || [];
      const rows = [r, ...kids];
      const hit = e => S.hits.has(e[0]);
      const ordered = [...rows.filter(hit), ...rows.filter(e => !hit(e))];
      const LIMIT = 14;
      const row = e => {
        const html = e === r ? formICut(e) : stripHead(e);
        return `<div class="entry${hit(e) ? ' hit' : ''}"><div class="entry-h"><span class="ar lk" data-q="${esc(e[1])}">${esc(e[1])}</span>${e[6] ? `<span class="tr">${esc(e[6])}</span>` : ''}${e === r ? '<span class="pill" style="height:18px;font-size:10.5px">root · form I</span>' : ''}
          ${saveBtnInline({ source: 'hw', key: 'hw:' + e[0], head: e[1], tr: e[6] || '', gloss: shortGloss(html, 140), root: [...r[1]].join(' ') })}</div>
          <div class="def">${defHtml(html)}</div></div>`;
      };
      body.innerHTML = ordered.slice(0, LIMIT).map(row).join('') +
        (ordered.length > LIMIT ? `<button type="button" class="btn sm more-btn" data-act="more">Show ${ordered.length - LIMIT} more</button>` : '');
      const more = $('[data-act="more"]', body);
      if (more) more.onclick = () => { more.insertAdjacentHTML('beforebegin', ordered.slice(LIMIT).map(row).join('')); more.remove(); rerenderSaves(); };
    } else if (kind === 'forms') {
      const rid = +d.dataset.rid;
      body.innerHTML = (state.formsBy.get(rid) || []).map(f => `<div class="entry"><div class="entry-h"><span class="form-num">${esc(f[1])}</span>${f[2] ? `<span class="ar lk" data-q="${esc(f[2])}">${esc(f[2])}</span>` : ''}<span class="tr">${esc(VERB_PATTERNS[f[1]]?.wazn || '')} · ${esc(VERB_PATTERNS[f[1]]?.sense || '')}</span>
        ${f[3] ? saveBtnInline({ source: 'form', key: `form:${f[0]}:${f[1]}`, head: f[2] || '', gloss: shortGloss(f[3], 140), root: rootLetters(rid) }) : ''}</div>
        <div class="def">${f[3] ? defHtml(f[3]) : ''}</div></div>`).join('');
    } else if (kind === 'wikt') {
      body.innerHTML = S.wikt.map(k => {
        const e = state.W.entries[k];
        return `<div class="entry"><div class="entry-h"><span class="ar">${esc(e[0])}</span>${e[1] ? `<span class="tr">${esc(e[1])}</span>` : ''}${saveBtnInline({ source: 'wikt', key: 'wikt:' + k, head: e[0], tr: e[1] || '', gloss: shortGloss(e[2], 140) })}</div>
          <div class="def">${defHtml(e[2], ['i', 'br', 'ol', 'li'])}</div></div>`;
      }).join('');
    } else if (kind === 'lane') {
      body.innerHTML = '<p class="muted">Loading…</p>';
      const k = d.dataset.k;
      const items = await loadLaneEntries(k);
      body.innerHTML = items.length ? items.map(([w, def], i) => {
        const hitRow = S.laneWant && norm(w) === S.laneWant;
        return `<div class="entry${hitRow ? ' hit' : ''}"><div class="entry-h"><span class="ar">${esc(w)}</span>${saveBtnInline({ source: 'lane', key: `lane:${k}:${i}`, head: w, gloss: shortGloss(def, 140) })}</div>
          <div class="def">${defHtml(def, ['i', 'br', 'table', 'tbody', 'tr', 'td', 'center'])}</div></div>`;
      }).join('') : '<p class="muted">No entries.</p>';
    } else if (kind === 'ar') {
      body.innerHTML = '<p class="muted">Loading…</p>';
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
            <button type="button" class="btn sm more-btn" data-ar-expand>Show full entry</button>`;
        }
        return `<div class="entry"><div class="entry-h" style="justify-content:flex-end">${saveBtnInline({ source: id, key: `${id}:${k}:${i}`, head: arHead(id, html, k), gloss: plain(html).slice(0, 140) })}</div>${textHtml}</div>`;
      }).join('') + `<p class="muted" style="font-size:11.5px;margin:8px 0 0">${esc(AR_DICTS[id].full)} · via al-Maktaba al-Shāmila</p>`;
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
    body.innerHTML = '<p class="muted">Couldn’t load this dictionary. Check your connection.</p>';
  }
}
function saveBtnInline(a) { return `<span class="save-mini-wrap" style="margin-left:auto">${saveBtn(a)}</span>`; }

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

function setBar(title, sub = '', actions = '', arTitle = false) {
  $('#crumbs').innerHTML = `<h1${arTitle ? ' lang="ar"' : ''}>${title}</h1>${sub ? `<span class="sub">${sub}</span>` : ''}`;
  $('#stage-actions').innerHTML = actions;
}

function render() {
  const r = route();
  // Browsing starts from the first card each time you come in from somewhere else.
  if (r.name === 'browse' && render.last !== 'browse') browse = null;
  render.last = r.name;
  const navName = { browse: 'vocab', book: 'books' }[r.name] || r.name;
  $$('.nav-item, .tab-item[data-route]').forEach(a => { if (a.dataset.route === navName) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  // Three panes only while reading a text or (on demand) inside a PDF book; elsewhere the full entry lives in the centre.
  const isReading = r.name === 'text' || r.name === 'book';
  if (!isReading) flushPageRead();
  desk.classList.toggle('reading', isReading);
  desk.classList.toggle('book-mode', r.name === 'book');
  if (!isReading || r.name !== 'book') desk.classList.remove('book-insp-open');
  if (!isReading) closeInspector();
  renderTextList();
  desk.classList.remove('side-open');
  syncScrim();
  view.scrollTop = 0;
  if (r.name === 'text') { renderReader(r.arg); renderGrammarTray(); return; }
  if (r.name === 'book') { renderBookReader(r.arg); renderGrammarTray(); return; }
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
  $('#text-list').innerHTML = shown.map(t => {
    const ar = isAr(t.title);
    return `<li><a href="#/text/${t.id}" ${r.name === 'text' && r.arg === t.id ? 'aria-current="page"' : ''}>
      <span class="t-title"${ar ? ' lang="ar"' : ''}>${esc(t.title)}</span>
      <span class="t-meta">${esc(textStamp(t))}</span></a></li>`;
  }).join('') + (all.length > RECENT_TEXTS ? `<li><a class="t-all" href="#/texts" ${r.name === 'texts' ? 'aria-current="page"' : ''}>All texts (${all.length}) →</a></li>` : '')
    || `<li class="muted" style="padding:6px 9px;font-size:12.5px">No texts yet</li>`;
  const tc = $('#texts-count');
  if (tc) { tc.hidden = !all.length; tc.textContent = all.length; }
}

// ---------- Hidden Styleguide (#/styleguide) ----------
function renderStyleguide() {
  setBar('Design System', 'Crisp Paper & Ink · Tokens & Components', `<a class="btn ghost sm" href="#/desk">${ICON.back}<span class="lbl">Back to Desk</span></a>`);
  const curTheme = db.settings.theme || 'system';
  const curFont = db.settings.arFont || 'amiri';
  const swatches = [
    ['Canvas', '--bg-canvas', 'Primary window stage'],
    ['Surface', '--bg-surface', 'Opaque reading & cards'],
    ['Subtle', '--bg-subtle', 'Tonal wells & inputs'],
    ['Sidebar', '--bg-sidebar', 'Native vibrancy fallback'],
    ['Ink 1', '--ink-1', 'Primary reading ink'],
    ['Ink 2', '--ink-2', 'Body & definitions'],
    ['Ink 3', '--ink-3', 'Muted metadata (AA+)'],
    ['Accent', '--accent', 'Cobalt-Lapis interactive'],
    ['Known', '--status-known', 'Saved & mastery state'],
    ['Warn', '--status-warn', 'Selected / sticky word'],
    ['Danger', '--status-danger', 'Destructive & errors'],
  ];
  const iconEntries = Object.entries(ICON);
  view.innerHTML = `<div class="wrap sg-page">
    <div class="sg-head">
      <div>
        <p class="kicker">Crisp Paper &amp; Ink · Design System</p>
        <h2 class="sg-title">Typography, Color Roles &amp; Component States</h2>
      </div>
      <div class="sg-switchers">
        <div class="seg" id="sg-theme-seg">
          ${[['system','Auto'],['light','Light'],['dark','Dark'],['sepia','Sepia']].map(([k,l]) => `<button type="button" class="${curTheme===k?'on':''}" data-quick-theme="${k}">${l}</button>`).join('')}
        </div>
        <div class="seg" id="sg-font-seg">
          ${[['amiri','Classical Amiri'],['naskh','Clean Noto Naskh']].map(([k,l]) => `<button type="button" class="${curFont===k?'on':''}" data-sg-font="${k}">${l}</button>`).join('')}
        </div>
      </div>
    </div>

    <section class="sg-sec">
      <p class="kicker">Color Roles</p>
      <div class="sg-swatches">${swatches.map(([name, varName, note]) => `<div class="sg-swatch">
        <span class="sg-chip" style="background:var(${varName})"></span>
        <div><strong>${name}</strong><span class="sg-meta">${varName} · ${note}</span></div>
      </div>`).join('')}</div>
    </section>

    <section class="sg-sec">
      <p class="kicker">Arabic Naskh &amp; Latin Type Scale</p>
      <div class="sg-type-box">
        <div class="sg-ar-stress">
          <span class="sg-meta">Harakat Fidelity Stress Test (--ar-lh: 2.05 · Amiri / Noto Naskh)</span>
          <p class="ar" lang="ar" style="font-size:var(--ar-read);line-height:var(--ar-lh)">﴿يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ وَاللَّهُ هُوَ الْغَنِيُّ الْحَمِيدُ ۝ إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦﴾</p>
        </div>
        <div class="sg-scale-rows">
          <div><span class="sg-meta">Hero 26px</span><p style="font-size:var(--text-2xl);font-weight:600;letter-spacing:-0.02em">Continue Classical Study</p></div>
          <div><span class="sg-meta">Title 18px</span><p style="font-size:var(--text-lg);font-weight:600">Tafsīr al-Jalālayn · Sūrat Fāṭir</p></div>
          <div><span class="sg-meta">Base 13.5px</span><p style="font-size:var(--text-base);color:var(--ink-2)">Crisp tabular metadata: 635 pages · 40.3 ms click latency · 97% unassisted</p></div>
          <div><span class="sg-meta">Arabic Head 32px</span><p class="ar" lang="ar" style="font-size:var(--ar-head);line-height:var(--ar-lh-head)">يُذْهِبْكُمْ · يُنَبِّئُكَ</p></div>
        </div>
      </div>
    </section>

    <section class="sg-sec">
      <p class="kicker">4/8 px Spacing &amp; Radius Tokens</p>
      <div class="sg-tokens-grid">
        <div class="sg-card-panel">
          ${[4,8,12,16,24,32].map(px => `<div class="sg-space-row"><span class="sg-meta">--sp-${px/4} (${px}px)</span><span class="sg-bar" style="width:${px * 3}px"></span></div>`).join('')}
        </div>
        <div class="sg-card-panel sg-radii-row">
          ${[['xs','4px'],['sm','6px'],['md','8px'],['lg','10px'],['xl','14px']].map(([n,v]) => `<div class="sg-rad-box" style="border-radius:var(--r-${n})"><span>--r-${n}</span><small>${v}</small></div>`).join('')}
        </div>
      </div>
    </section>

    <section class="sg-sec">
      <p class="kicker">Unified 1.5px Stroke SVG Icons (${iconEntries.length} glyphs · Zero Emojis)</p>
      <div class="sg-icons">${iconEntries.map(([name, svg]) => `<div class="sg-icon-cell">${svg}<span>${name}</span></div>`).join('')}</div>
    </section>

    <section class="sg-sec">
      <p class="kicker">Component Matrix &amp; States</p>
      <div class="sg-matrix">
        <div class="sg-row">
          <button type="button" class="btn primary">${ICON.plus}<span>Primary</span></button>
          <button type="button" class="btn">${ICON.edit}<span>Secondary</span></button>
          <button type="button" class="btn ghost">${ICON.copy}<span>Ghost</span></button>
          <button type="button" class="btn verified-pill">${ICON.check}<span>Verified</span></button>
          <button type="button" class="btn danger">${ICON.trash}<span>Danger</span></button>
          <button type="button" class="btn primary" disabled>Disabled</button>
          <input type="text" class="sg-input" value="ذ ه ب · Search sample" aria-label="Sample input">
        </div>
        <div class="sg-state-cards">
          <div class="state-empty"><div class="state-icon">${ICON.vocab}</div><h3>No saved words yet</h3><p>Click any Arabic word while reading and press S to build your deck.</p><a class="btn sm primary" href="#/texts">Browse texts</a></div>
          <div class="state-loading"><div class="skel skel-lg"></div><div class="skel skel-md"></div><div class="skel skel-sm"></div><span class="muted">Analyzing morphology &amp; iʿrāb…</span></div>
          <div class="state-error-banner">${ICON.warn}<span>Ollama is offline at http://127.0.0.1:11434. Start Ollama or switch engines.</span></div>
        </div>
      </div>
    </section>
  </div>`;
  $$('[data-sg-font]', view).forEach(b => {
    b.onclick = () => { db.settings.arFont = b.dataset.sgFont; persist(); applySettings(); renderStyleguide(); };
  });
}

// ---------- Desk (Workspace) ----------
function renderDesk() {
  setBar('Desk', '', '');
  const hour = new Date().getHours();
  const greet = hour < 5 ? 'Late night study' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const byOpened = textsByOpened();
  const last = byOpened[0];
  const cards = liveCards();
  const T = folderTree();
  const due = cards.filter(c => isDueNow(c, T)).length;
  const known = cards.filter(c => c.reps >= 2 && !isDueNow(c, T)).length;
  const newCards = Math.max(0, cards.length - known - due);
  const recent = liveHistory().slice(0, 12);
  const indep = independenceSummary(cards);
  const weekly = weeklyProgress();
  refreshCoverage();

  const ringPct = indep.avgPct != null ? indep.avgPct : 100;
  const ringR = 20;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC - (ringPct / 100) * ringC;

  const summaryParts = [];
  if (due) summaryParts.push(`${plural(due, 'card')} due`);
  if (indep.avgPct != null) summaryParts.push(`${indep.avgPct}% unassisted reading`);
  if (byOpened.length) summaryParts.push(plural(byOpened.length, 'passage'));
  const summaryLine = summaryParts.join(' · ') || 'Classical Arabic reader & study workspace';

  view.innerHTML = `<div class="desk-page">
    <header class="desk-head">
      <div class="desk-title-wrap">
        <span class="desk-eyebrow">Workspace</span>
        <h2 class="desk-title">${greet}</h2>
        <p class="desk-sub">${esc(summaryLine)}</p>
      </div>
      <div class="desk-actions">
        <button type="button" class="btn" data-act="palette">${ICON.search}<span>Look up <kbd>⌘K</kbd></span></button>
        ${native() ? `<button type="button" class="btn" data-act="import-book">${ICON.book}<span>Import PDF</span></button>` : ''}
        <button type="button" class="btn primary" data-act="new-text">${ICON.plus}<span>Paste text</span></button>
      </div>
    </header>

    ${last ? `<a class="desk-resume" href="#/text/${last.id}">
      <div class="desk-resume-meta">
        <span class="desk-resume-kind">Continue reading · ${KIND_LABEL[textKind(last)]}</span>
        <h3 class="desk-resume-title"${isAr(last.title) ? ' lang="ar"' : ''}>${esc(last.title)}</h3>
        <p class="desk-resume-excerpt" lang="ar" dir="rtl">${esc(last.body.slice(0, 190))}</p>
        <div class="desk-resume-foot">
          <span>${esc(textStamp(last))}</span>
          <span>·</span>
          <span>${plural((last.looked || []).length, 'word')} looked up</span>
        </div>
      </div>
      <div class="desk-resume-side">
        <div class="br-ring-wrap" title="Reading independence">
          <svg class="br-ring" viewBox="0 0 48 48" aria-hidden="true">
            <circle class="br-ring-bg" cx="24" cy="24" r="${ringR}"/>
            <circle class="br-ring-fg" cx="24" cy="24" r="${ringR}" stroke-dasharray="${ringC.toFixed(1)}" stroke-dashoffset="${ringOffset.toFixed(1)}"/>
          </svg>
          <span class="br-ring-val">${ringPct}%</span>
        </div>
        <span class="sp-more">Open passage →</span>
      </div>
    </a>` : `<div class="state-empty">
      <div class="state-icon">${ICON.text}</div>
      <h3>No passage opened yet</h3>
      <p>Paste a classical Arabic passage or import a PDF book to begin reading.</p>
      <div class="state-actions">
        <button type="button" class="btn primary" data-act="new-text">${ICON.plus}<span>Paste a text</span></button>
        ${native() ? `<button type="button" class="btn" data-act="import-book">${ICON.book}<span>Import PDF</span></button>` : ''}
      </div>
    </div>`}

    <section class="desk-metrics" aria-label="Study summary">
      <a class="desk-metric" href="#/review">
        <div class="dm-top">
          <span class="dm-lbl">Review</span>
          ${due ? `<span class="st st-due">${due} due</span>` : `<span class="st st-later">Clear</span>`}
        </div>
        <div class="dm-num">${due}</div>
        <div class="dm-sub">${due ? 'Ready for recall' : 'Queue caught up'}</div>
      </a>
      <a class="desk-metric" href="#/vocab">
        <div class="dm-top">
          <span class="dm-lbl">Vocabulary</span>
          <span class="pill">${plural(indep.unlockedRoots, 'root')}</span>
        </div>
        <div class="dm-num">${cards.length}</div>
        <div class="dm-sub">${known} scheduled · ${due} due · ${newCards} new</div>
      </a>
      <a class="desk-metric" href="#/learn">
        <div class="dm-top">
          <span class="dm-lbl">Reading on your own</span>
          ${weekly.on ? `<span class="pill${weekly.met ? ' good' : ' accent'}">${weekly.met ? 'Goal met' : `${weekly.done}/${weekly.size} this week`}</span>` : `<span class="pill accent">Learn</span>`}
        </div>
        <div class="dm-num">${coverageState.pct != null ? `≈${coverageState.pct}%` : '—'}</div>
        <div class="dm-sub">${coverageState.pct != null ? `of ${esc(coverageState.label)} · goal 98%` : 'Share of your next page you can read'}</div>
      </a>
      <a class="desk-metric" href="#/texts">
        <div class="dm-top">
          <span class="dm-lbl">Library</span>
          <span class="pill">${plural(pdfBooks.length, 'book')}</span>
        </div>
        <div class="dm-num">${byOpened.length}</div>
        <div class="dm-sub">${byOpened.length ? `${plural(byOpened.length, 'saved text')}` : 'Texts & PDF scans'}</div>
      </a>
    </section>

    <section class="desk-cols">
      <div class="desk-panel">
        <div class="sp-head">
          <p class="kicker">Recent shelf</p>
          <a class="sp-more" href="#/texts">All (${byOpened.length})</a>
        </div>
        <div class="sp-texts">
          ${byOpened.slice(0, 5).map(t => `<a class="sp-text-row" href="#/text/${t.id}">
            <div class="sp-tr-main">
              <span class="sp-tr-title"${isAr(t.title) ? ' lang="ar"' : ''}>${esc(t.title)}</span>
              <span class="sp-tr-meta">${esc(textStamp(t))} · ${plural((t.looked || []).length, 'lookup')}</span>
            </div>
            <span class="tx-kind k-${textKind(t)}">${KIND_LABEL[textKind(t)]}</span>
          </a>`).join('') || `<p class="muted" style="margin:4px 0">No saved texts yet.</p>`}
        </div>
      </div>

      <div class="desk-panel">
        <div class="sp-head">
          <p class="kicker">${indep.stickyWords.length ? 'Sticky words & recent lookups' : 'Recent lookups'}</p>
          <a class="sp-more" href="#/history">History</a>
        </div>
        ${indep.stickyWords.length ? `<div class="chips">${indep.stickyWords.slice(0, 6).map(sw => `<button type="button" class="chip sticky-chip" data-q="${esc(sw.w)}" data-full="1"><span class="ar">${esc(sw.w)}</span><span class="g">${sw.lookups}×</span></button>`).join('')}</div>` : ''}
        ${recent.length ? `<div class="chips">${recent.slice(0, 10).map(h => `<button type="button" class="chip" data-q="${esc(h.q)}" data-full="1"><span class="ar">${esc(h.q)}</span>${h.g ? `<span class="g">${esc(h.g)}</span>` : ''}</button>`).join('')}</div>`
          : `<p class="muted" style="margin:4px 0">Click any word while reading to trace its root and iʿrāb here.</p>`}
      </div>
    </section>
  </div>`;
}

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
      <input type="text" id="rc-work" placeholder="Book / work (e.g. Mukhtaṣar al-Qudūrī)" value="${esc(curWork)}" aria-label="Work title">
      <select id="rc-genre" aria-label="Genre">${opts}</select>
      <input type="text" id="rc-topic" placeholder="Passage topic (e.g. ending the prayer: taslīm)" value="${esc(curTopic)}" aria-label="Topic">
      <button type="submit" class="btn sm primary">Save</button>
      <button type="button" class="btn sm ghost" data-act="cancel-reading-ctx">Cancel</button>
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
        toast('Reading context updated');
      };
    }
    $('#rc-work', host)?.focus();
    return;
  }

  const parts = [];
  if (ctx?.work) parts.push(ctx.work);
  if (ctx?.genre && ctx.genre !== 'other') parts.push(GENRE_LABELS[ctx.genre] || ctx.genre);
  if (ctx?.topic) parts.push(ctx.topic);

  if (parts.length) {
    host.innerHTML = `<button type="button" class="rc-pill" data-act="edit-reading-ctx" title="Click to set or correct reading context">
      <span class="rc-lbl">Reading:</span>
      <span class="rc-val">${esc(parts.join(' · '))}</span>
      <span class="rc-edit">Edit</span>
    </button>`;
  } else {
    host.innerHTML = `<button type="button" class="rc-pill empty" data-act="edit-reading-ctx" title="Tell Qamus which book/topic this passage is from">
      <span class="rc-lbl">Reading context</span>
      <span class="rc-val">click to set book &amp; topic</span>
    </button>`;
  }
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
  const known = [...uniq].filter(n => isKnown(n)).length;
  const { pct: initPct } = computePageIndependence({ uniqueWords: uniq.size, tappedUniqueCount: pageTapped(`text:${t.id}`).length });
  const hasImg = !!t.imageUrl;
  const showImg = hasImg && db.settings.showScanImage !== false;
  setBar(esc(t.title), esc(textStamp(t)),
    `${hasImg ? `<button type="button" class="btn ghost${showImg ? ' on' : ''}" data-act="toggle-scan-img" title="${showImg ? 'Hide original image' : 'Show original image'}"><span class="lbl">${showImg ? 'Hide Original' : 'Original'}</span></button>` : ''}
     <button type="button" class="btn ghost" data-act="toggle-focus" title="Zen Focus Mode (⌘\\)"><span class="lbl">Focus</span></button>
     <button type="button" class="btn ghost" data-act="edit-text" title="Edit text">${ICON.edit}<span class="lbl">Edit</span></button>
     <button type="button" class="btn ghost" data-act="delete-text" title="Delete text">${ICON.trash}</button>`, isAr(t.title));
  const scanFigure = showImg
    ? `<figure class="source-scan"><img src="${esc(t.imageUrl)}" alt="Original scanned page" data-act="zoom-scan-img" title="Click to enlarge"><figcaption>Original scan · click to zoom</figcaption></figure>`
    : '';
  view.innerHTML = `<div class="reader-wrap">
    <article class="page">
      <div class="page-meta"><span class="stats"><span>${plural(toks.length, 'word')}</span><span>${uniq.size} unique</span><span id="looked-stat">${t.looked.length} looked up</span><span>${known} saved</span><span class="indep-pill" id="page-indep-stat">${initPct}% unassisted</span><span class="indep-pill cov-pill" id="page-cov-stat" hidden></span></span><span>${ago(t.created)}</span></div>
      <div class="reading-ctx-bar" id="reading-ctx-bar" data-page-key="${esc(t.id)}"></div>
      ${scanFigure}
      <div class="passage" lang="ar" dir="rtl">${html}</div>
    </article>
    <div id="page-recall-mount"></div>
    <div class="reader-dock">
      <div class="rd-nav">
        <button type="button" class="btn sm ghost" data-act="step-next" title="Next word (←)">← Next</button>
        <button type="button" class="btn sm ghost" data-act="step-prev" title="Previous word (→)">Prev →</button>
        <button type="button" class="btn sm" data-act="save-primary" title="Save word (S)">${ICON.save}<span>Save</span></button>
      </div>
      <div class="rd-legend">
        <span><span class="sw on"></span>selected</span>
        <span><span class="sw known"></span>saved</span>
        <span><span class="sw sticky"></span>sticky</span>
        <span class="key-hint"><kbd>Space</kbd> hint</span>
      </div>
    </div>
  </div>`;
  const looked = new Set(t.looked);
  $$('.passage .w', view).forEach(el => {
    const tk = tokens[+el.dataset.i];
    tk.el = el;
    if (isKnown(tk.w)) el.classList.add('known');
    if (isStickyWord(tk.w)) el.classList.add('sticky');
    if (looked.has(norm(tk.w))) el.classList.add('seen');
  });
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

function selectToken(i, { scroll = false, stepped = false } = {}) {
  const tk = tokens[i];
  if (!tk) return;
  if (tokens[selIndex]?.el) tokens[selIndex].el.classList.remove('on');
  selIndex = i;
  tk.el.classList.add('on', 'seen');
  if (scroll) tk.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (curText) {
    const n = norm(tk.w);
    if (!curText.looked.includes(n)) { curText.looked.push(n); persist(); }
    const ls = $('#looked-stat'); if (ls) ls.textContent = `${curText.looked.length} looked up`;
  }
  openInspector();
  lookup(tk.w, {
    word: tk.w,
    sentence: tk.sentence,
    surrounding: tk.surrounding,
    occurrence: tk.occurrence || 1,
    textId: curText ? curText.id : (curBook ? `book:${curBook.book.id}:${curBook.page}` : undefined),
    index: i,
    stepped,
  });
}

// ---------- PDF Books Library & Interactive Clickable-Overlay Reader ----------
let pdfBooks = [];
let curBook = null;   // { book, page, overlay, outline, tocOpen, verifying, zoom }
let bookRenderToken = 0;

async function refreshBooks() {
  // The Books library is served by the Mac app's local server; a plain browser preview has none.
  if (!native()) return pdfBooks;
  try {
    const res = await fetch('/api/books', { cache: 'no-store' });
    if (res.ok) pdfBooks = await res.json();
  } catch { /* non-native web preview */ }
  const bc = $('#books-count');
  if (bc) { bc.hidden = !pdfBooks.length; bc.textContent = pdfBooks.length; }
  return pdfBooks;
}

const PDF_FILTERS = [
  { id: 'original', label: 'Original' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'night', label: 'Night' },
];
function currentPdfFilter() {
  const f = db.settings.pdfFilter || 'original';
  return PDF_FILTERS.some(x => x.id === f) ? f : 'original';
}
function cyclePdfFilter() {
  const curId = currentPdfFilter();
  const idx = PDF_FILTERS.findIndex(x => x.id === curId);
  db.settings.pdfFilter = PDF_FILTERS[(idx + 1) % PDF_FILTERS.length].id;
  persist();
  applyPdfSheetAppearance();
}
function currentPdfZoom() {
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
  const baseW = desk.classList.contains('book-insp-open') ? 680 : 740;
  const px = Math.round(baseW * z / 100);
  const stage = $('.pdf-stage', view);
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
  const foot = $('.pdf-foot-bar', view);
  if (foot) foot.style.maxWidth = `min(100%, ${Math.min(740, px)}px)`;
  const btn = $('[data-act="cycle-pdf-filter"]');
  if (btn) btn.querySelector('.lbl').textContent = PDF_FILTERS.find(x => x.id === f)?.label || 'Original';
  const zl = $('#pdf-zoom-lbl');
  if (zl) zl.textContent = `${z}%`;
}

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

async function renderBooks() {
  curText = null;
  curBook = null;
  setBar('Books', '', `<button type="button" class="btn primary" data-act="import-book">${ICON.plus}<span class="lbl">Import PDF…</span></button>`);
  await refreshBooks();
  if (route().name !== 'books') return;
  setBar('Books', pdfBooks.length ? plural(pdfBooks.length, 'book') : '', `<button type="button" class="btn primary" data-act="import-book">${ICON.plus}<span class="lbl">Import PDF…</span></button>`);

  if (!pdfBooks.length) {
    view.innerHTML = `<div class="lib-page"><div class="state-empty centered">
      <div class="state-icon">${ICON.book}</div>
      <h3>No PDF books yet</h3>
      <p>Import a classical or modern Arabic PDF. Pages become clickable with Apple Vision OCR and can be verified on-device with Gemma 4.</p>
      <div class="state-actions">
        <button type="button" class="btn primary" data-act="import-book">${ICON.plus}<span>Import PDF Book…</span></button>
      </div>
      <p class="muted" style="font-size:12px;margin-top:4px">Tip: press <kbd>⌘O</kbd> or drag a <code>.pdf</code> file onto this window.</p>
    </div></div>`;
    return;
  }

  view.innerHTML = `<div class="lib-page"><div class="book-grid">${pdfBooks.map(b => {
    const pct = Math.max(1, Math.min(100, Math.round((b.lastPage / Math.max(1, b.pageCount)) * 100)));
    const ar = isAr(b.title);
    const vCount = (b.verifiedPages || []).length;
    const isRenaming = booksUi.renaming === b.id;
    return `<article class="book-card" data-go="#/book/${encodeURIComponent(b.id)}/${b.lastPage || 1}" tabindex="0">
      <div class="book-cover">${b.hasCover ? `<img src="/api/books/${encodeURIComponent(b.id)}/cover" alt="" loading="lazy">` : `<span class="ar" lang="ar" style="font-size:20px;line-height:1.7;padding:0 16px;text-align:center;color:var(--ink-2)">${esc(b.title)}</span>`}</div>
      <div class="book-info">
        ${isRenaming
          ? `<input type="text" class="field book-rename-input" id="bk-rename" value="${esc(b.title)}" dir="auto" maxlength="140" aria-label="Rename book">`
          : `<h3 class="book-title"${ar ? ' lang="ar"' : ''}>${esc(b.title)}</h3>`}
        <div class="book-meta">Page ${b.lastPage || 1} of ${b.pageCount}${vCount ? ` · ${vCount} verified` : ''}</div>
        <div class="book-prog"><i style="width:${pct}%"></i></div>
        <div class="book-foot">
          <span class="muted">${ago(b.lastOpenedAt || b.addedAt)}</span>
          <span class="book-actions">
            <button type="button" class="icon-btn sm" data-act="rename-book" data-id="${esc(b.id)}" title="Rename book" aria-label="Rename ${esc(b.title)}">${ICON.edit}</button>
            <button type="button" class="icon-btn sm danger" data-act="delete-book" data-id="${esc(b.id)}" title="Remove book from library" aria-label="Remove ${esc(b.title)}">${ICON.trash}</button>
          </span>
        </div>
      </div>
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
  const filterLabel = PDF_FILTERS.find(x => x.id === currentPdfFilter())?.label || 'Original';
  const zoomPct = currentPdfZoom();
  const readPct = Math.max(1, Math.min(100, Math.round((reqPage / Math.max(1, book.pageCount)) * 100)));

  setBar(
    esc(book.title),
    '',
    `<button type="button" class="btn ghost sm" id="pdf-toc-btn" data-act="toggle-pdf-toc" title="Table of Contents" ${outline && outline.length ? '' : 'hidden'}>${ICON.toc}<span class="lbl">Contents</span></button>
     <button type="button" class="btn ghost sm" data-act="cycle-pdf-filter" title="Eye-comfort page filter (Original / Sepia / Night)">${ICON.filter}<span class="lbl">${filterLabel}</span></button>
     <span class="pdf-zoom-grp">
       <button type="button" class="icon-btn sm" data-act="pdf-zoom-out" title="Zoom out" aria-label="Zoom out">${ICON.zoomOut}</button>
       <span id="pdf-zoom-lbl" class="pdf-zoom-lbl" data-act="pdf-zoom-reset" title="Reset zoom to 100%">${zoomPct}%</span>
       <button type="button" class="icon-btn sm" data-act="pdf-zoom-in" title="Zoom in" aria-label="Zoom in">${ICON.zoomIn}</button>
     </span>
     <button type="button" class="btn ghost sm${isVerifiedAlready ? ' verified-pill' : ''}" id="pdf-verify-btn" data-act="verify-book-page" title="Run Gemma 4 Hybrid Visual OCR on this page for 99.8% accuracy (cached forever) (V)">
       ${isVerifiedAlready ? ICON.check : ICON.sparkle}<span class="lbl">${isVerifiedAlready ? 'Gemma 4' : 'Verify Page'}</span>
     </button>
     <button type="button" class="btn ghost sm" data-act="toggle-focus" title="Focus Mode (⌘\\)">${ICON.expand}<span class="lbl">Focus</span></button>`,
    isAr(book.title)
  );
  renderBookBarCrumbs();

  const bookCtxKey = `book:${book.id}:${reqPage}`;
  readingCtxEditing = false;
  const imgSrc = `/api/books/${encodeURIComponent(book.id)}/page/${reqPage}/image`;
  view.innerHTML = `<div class="pdf-reader-shell${tocOpen ? ' toc-open' : ''}">
    <aside class="pdf-toc" id="pdf-toc" ${tocOpen ? '' : 'hidden'}></aside>
    <div class="pdf-stage">
      <div class="pdf-sheet-row">
        <button type="button" class="pdf-edge-btn" data-act="pdf-prev" ${reqPage <= 1 ? 'disabled' : ''} title="Previous page ([)" aria-label="Previous page">${ICON.back}</button>
        <div class="pdf-sheet" style="max-width:min(100%, ${Math.round(740 * zoomPct / 100)}px)">
          <img class="pdf-img" src="${imgSrc}" alt="Page ${reqPage}">
          <div class="pdf-overlay" id="pdf-overlay"><div class="pdf-overlay-loading">Detecting words…</div></div>
        </div>
        <button type="button" class="pdf-edge-btn" data-act="pdf-next" ${reqPage >= book.pageCount ? 'disabled' : ''} title="Next page (])" aria-label="Next page">${ICON.next}</button>
      </div>
      <div class="pdf-foot-bar">
        <div class="pdf-progress-track" aria-hidden="true"><i style="width:${readPct}%"></i></div>
        <div class="pdf-foot-meta">
          <div class="pdf-foot-pager">
            <button type="button" class="icon-btn sm" data-act="pdf-prev" ${reqPage <= 1 ? 'disabled' : ''} title="Previous page ([)" aria-label="Previous page">${ICON.back}</button>
            <span>Page</span>
            <input type="number" id="pdf-page-input" class="pdf-page-inp" min="1" max="${book.pageCount}" value="${reqPage}" aria-label="Page number">
            <span>of ${book.pageCount}</span>
            <button type="button" class="icon-btn sm" data-act="pdf-next" ${reqPage >= book.pageCount ? 'disabled' : ''} title="Next page (])" aria-label="Next page">${ICON.next}</button>
          </div>
          <div class="pdf-foot-sub">
            <span>${readPct}% read</span>
            <span class="indep-pill" id="page-indep-stat">100% unassisted</span>
            <span class="indep-pill cov-pill" id="page-cov-stat" hidden></span>
          </div>
        </div>
        <div class="reading-ctx-bar pdf-ctx-bar" id="reading-ctx-bar" data-page-key="${esc(bookCtxKey)}"></div>
      </div>
      <div id="page-recall-mount"></div>
      <div id="next-preview-mount"></div>
    </div>
  </div>`;

  // Wire page-jump input inside the book footer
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

function renderPdfToc() {
  const el = $('#pdf-toc');
  if (!el || !curBook) return;
  const list = curBook.outline || [];
  if (!list.length) { el.innerHTML = '<p class="muted" style="padding:14px;font-size:12.5px">No PDF table of contents.</p>'; return; }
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
    vBtn.disabled = false;
    vBtn.className = `btn ghost sm${overlay.verified ? ' verified-pill' : ''}`;
    vBtn.innerHTML = `${overlay.verified ? ICON.check : ICON.sparkle}<span class="lbl">${overlay.verified ? 'Gemma 4' : 'Verify Page'}</span>`;
  }

  const ovEl = $('#pdf-overlay');
  if (!ovEl) return;

  const prevIdx = selIndex;
  const prevTok = (prevIdx >= 0 && tokens[prevIdx]) ? tokens[prevIdx] : null;
  tokens = (overlay.tokens || []).map(t => ({ ...t }));
  setTimeout(startPageRead, 0);
  ovEl.innerHTML = tokens.map(t => {
    const cls = ['pdf-word', isKnown(t.w) ? 'known' : '', isStickyWord(t.w) ? 'sticky' : ''].filter(Boolean).join(' ');
    const st = `left:${(t.x * 100).toFixed(3)}%;top:${(t.y * 100).toFixed(3)}%;width:${(t.width * 100).toFixed(3)}%;height:${(t.height * 100).toFixed(3)}%`;
    return `<button type="button" class="${cls}" data-i="${t.i}" style="${st}" title="${esc(t.w)}" aria-label="${esc(t.w)}"></button>`;
  }).join('');
  updatePageIndependenceUI();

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
function renderComposer(editing = null) {
  setBar(editing ? 'Edit text' : 'New text');
  view.innerHTML = `<div class="composer-page"><div class="composer">
    <p class="kicker">${editing ? 'Edit passage' : 'Paste a passage'}</p>
    <input type="text" id="c-title" placeholder="Title (optional)" value="${esc(editing?.title || '')}" dir="auto">
    <textarea id="c-body" placeholder="الصق النص العربي هنا…" lang="ar" dir="rtl">${esc(editing?.body || '')}</textarea>
    <div class="composer-actions">
      <span class="drop-note">In the Mac app, <kbd>⌘⇧V</kbd> scans a screenshot straight into a new text.</span>
      <span style="display:flex;gap:8px">
        <button type="button" class="btn ghost" data-act="cancel-compose">Cancel</button>
        <button type="button" class="btn primary" data-act="${editing ? 'save-edit' : 'create-text'}" ${editing ? `data-id="${editing.id}"` : ''}>${editing ? 'Save' : 'Open in reader'}</button>
      </span>
    </div>
  </div></div>`;
  $('#c-body').focus();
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
  setBar(esc(q), hlForm ? `Entry · Form ${esc(hlForm)}` : 'Entry', `<button type="button" class="btn ghost" data-act="back">${ICON.back}<span class="lbl">Back</span></button>`, isAr(q));
  if (!cur || cur.q !== q || cur.loading) {
    view.innerHTML = `<div class="wrap entry-view"><div class="hw-hero-card"><div class="hw-head"><h2 class="hw-word" lang="ar">${esc(q)}</h2></div></div><div class="state-loading" aria-busy="true" aria-label="Looking up entry"><span class="skel skel-lg"></span><span class="skel skel-md"></span><span class="skel skel-sm"></span></div></div>`;
    if (!cur || cur.q !== q) lookup(q);
    return;
  }
  view.innerHTML = `<div class="wrap entry-view">${entryHtml(cur.model, { full: true, highlightForm: hlForm })}</div>`;
  openDefaultSources(view);
  const pref = hlForm ? $('details.src[data-src="forms"]', view) : null;
  const first = pref || $('details.src[data-src="hw"]', view) || $('details.src', view);
  if (first) first.open = true;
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
  const was = document.activeElement?.id;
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
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

function folderCardHtml(f, T, cards, depth = 0) {
  const cs = cardsInFolder(f.id, T, cards);
  const st = folderStats(cs, T);
  const paused = T.paused(f.id);
  const pct = n => (st.total ? (n / st.total) * 100 : 0).toFixed(1);
  const pre = depth ? T.path(f.id).slice(0, -1).map(x => x.name).join(' / ') : '';
  const enc = encodeURIComponent(f.id);
  const badge = paused ? `<span class="pill">Paused</span>`
    : st.ready ? `<span class="pill accent">${st.ready} due</span>`
    : st.total ? `<span class="pill good">Done</span>` : '';
  const study = !st.total ? ''
    : st.ready && !paused ? `<a class="btn sm fc-study" href="#/review/${enc}">Review →</a>`
    : `<a class="btn sm ghost fc-study" href="#/browse/${enc}">Browse →</a>`;
  return `<div class="folder-card" data-go="#/vocab/${enc}" role="link" tabindex="0">
    <div class="fc-top">${pre ? `<span class="fc-path" dir="auto">${esc(pre)} /</span>` : ''}<span class="fc-name" dir="auto">${esc(f.name)}</span></div>
    <div class="mastery" title="${st.mastered} scheduled · ${st.due} due again · ${st.fresh} new"><i class="m-known" style="width:${pct(st.mastered)}%"></i><i class="m-due" style="width:${pct(st.due)}%"></i><i class="m-new" style="width:${pct(st.fresh)}%"></i></div>
    <div class="fc-stats"><span>${plural(st.total, 'card')}</span>${badge}${study}</div>
  </div>`;
}

function cardListHtml(list, T, { showFolder = false, select = false } = {}) {
  return `<div class="vocab-list">${list.map(c => {
    const st = cardState(c, T);
    const picked = select && vocabUi.picked.has(c.id);
    return `<div class="v-row${select ? ' selecting' : ''}${picked ? ' picked' : ''}"${select ? ` data-pick="${esc(c.id)}"` : ''}>
      ${select ? `<input type="checkbox" class="v-check" tabindex="-1" ${picked ? 'checked' : ''} aria-label="Select ${esc(c.head)}">` : ''}
      <div class="v-word" lang="ar"${select ? '' : ` data-q="${esc(c.head)}" data-full="1"`}>${esc(c.head)}</div>
      <div class="v-main"><div class="v-gloss">${esc(c.gloss || '(no meaning)')}${showFolder ? ` <span class="pill v-folder">${esc(pathName(T.of(c), T))}</span>` : ''}</div>${c.ctx ? `<div class="v-ctx" lang="ar">${markWord(c.ctx, c.w)}</div>` : ''}</div>
      <div class="v-side"><span class="st st-${st.k}">${esc(st.label)}</span>${select ? '' : `<button type="button" class="icon-btn" data-act="del-card" data-id="${esc(c.id)}" aria-label="Delete ${esc(c.head)}">${ICON.trash}</button>`}</div>
    </div>`;
  }).join('')}</div>`;
}

const newFolderFormHtml = () => `<form class="nf-form" id="nf-form">
  <span class="nf-icon">${ICON.folder}</span>
  <input type="text" class="field grow" id="nf-name" placeholder="New folder name" maxlength="100" dir="auto" autocomplete="off" spellcheck="false">
  <button type="submit" class="btn primary sm">Create</button>
  <button type="button" class="btn ghost sm" data-act="cancel-folder">Cancel</button>
</form>`;

function renderFolders() {
  const T = folderTree();
  const cards = liveCards();
  const due = cards.filter(c => isDueNow(c, T)).length;
  setBar('Vocabulary', `${plural(cards.length, 'word')} · ${due ? `${due} due` : 'all caught up'}`,
    `${Store ? `<button type="button" class="btn ghost" data-act="new-folder">${ICON.folder}<span class="lbl">New folder</span></button>` : ''}
     <button type="button" class="btn ghost" data-act="export" ${cards.length ? '' : 'disabled'}>${ICON.download}<span class="lbl">Export CSV</span></button>
     <a class="btn primary" href="#/review">${ICON.review}<span class="lbl">Review${due ? ` (${due})` : ''}</span></a>`);
  const q = vocabUi.filter.trim();
  const inInbox = cards.some(c => T.of(c) === INBOX);
  // Inbox always exists behind the scenes: show it once it holds something, or when it's the only folder.
  const rows = T.rows.filter(({ f }) => f.id !== INBOX || inInbox || T.rows.length === 1);
  const hits = q ? cards.filter(c => matchCard(c, q)) : [];
  view.innerHTML = `<div class="lib-page">
    ${cards.length ? `<div class="toolbar">
      <input type="search" class="field grow" id="v-filter" placeholder="Search every saved word or meaning" value="${esc(vocabUi.filter)}" dir="auto">
    </div>` : ''}
    ${vocabUi.newFolder ? newFolderFormHtml() : ''}
    ${q ? (hits.length ? `<p class="kicker">${hits.length} ${hits.length === 1 ? 'match' : 'matches'} across your folders</p>${cardListHtml(hits, T, { showFolder: true })}`
      : `<div class="state-empty centered">
          <div class="state-icon">${ICON.search}</div>
          <h3>No matching words</h3>
          <p>No saved vocabulary matched “${esc(q)}”.</p>
        </div>`)
      : cards.length || rows.length > 1 ? `<div class="folder-grid">${rows.map(({ f, depth }) => folderCardHtml(f, T, cards, depth)).join('')}</div>
        <p class="mastery-key"><span><i class="m-known"></i>scheduled</span><span><i class="m-due"></i>due again</span><span><i class="m-new"></i>new</span></p>`
      : `<div class="state-empty centered">
          <div class="state-icon">${ICON.vocab}</div>
          <h3>No saved vocabulary yet</h3>
          <p>Click any word while reading and press <kbd>S</kbd> to save it, or connect Sync in Settings to pull your vocabulary.</p>
          <div class="state-actions"><a class="btn primary" href="#/texts">Browse texts</a></div>
        </div>`}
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
  const subs = T.rows.filter(r => T.parent(r.f) === id);
  const q = vocabUi.filter.trim();
  const shown = direct.filter(c => matchCard(c, q));
  const enc = encodeURIComponent(id);
  const others = T.rows.filter(r => r.f.id !== id);
  const n = vocabUi.picked.size;
  setBar(esc(f.name), `${plural(deep.length, 'card')} · ${paused ? 'reviews paused' : due ? `${due} due` : 'all caught up'}`,
    `${deep.length ? `<button type="button" class="btn ghost" data-act="export-folder" data-id="${esc(id)}">${ICON.download}<span class="lbl">Export</span></button>
      <a class="btn" href="#/browse/${enc}">${ICON.vocab}<span class="lbl">Browse</span></a>` : ''}
     ${deep.length && !paused ? `<a class="btn primary" href="#/review/${enc}">${ICON.review}<span class="lbl">Review${due ? ` (${due})` : ''}</span></a>` : ''}`, isAr(f.name));
  view.innerHTML = `<div class="lib-page">
    <a class="back-link" href="#/vocab">${ICON.back}<span>All folders</span></a>
    ${T.path(id).length > 1 ? `<p class="fc-crumb" dir="auto">in ${esc(T.path(id).slice(0, -1).map(x => x.name).join(' / '))}</p>` : ''}
    ${paused ? `<p class="note-bar">Reviews for this folder are paused (set on alqamus.pages.dev). You can still browse it.</p>` : ''}
    ${subs.length ? `<p class="kicker">Sub-folders</p><div class="folder-grid sub">${subs.map(r => folderCardHtml(r.f, T, all)).join('')}</div>` : ''}
    ${direct.length ? `${subs.length ? '<p class="kicker">Cards</p>' : ''}<div class="toolbar">
        <input type="search" class="field grow" id="v-filter" placeholder="Filter this folder" value="${esc(vocabUi.filter)}" dir="auto">
        ${Store ? `<button type="button" class="btn${vocabUi.select ? ' primary' : ''}" data-act="select-cards">${vocabUi.select ? 'Done' : 'Select'}</button>` : ''}
      </div>
      ${shown.length ? cardListHtml(shown, T, { select: vocabUi.select }) : `<div class="state-empty centered">
        <div class="state-icon">${ICON.search}</div>
        <h3>No matching cards</h3>
        <p>No cards in this folder matched “${esc(q)}”.</p>
      </div>`}`
      : `<div class="state-empty centered">
        <div class="state-icon">${ICON.folder}</div>
        <h3>${subs.length ? 'Cards live in sub-folders' : 'This folder is empty'}</h3>
        <p>${subs.length ? 'Select a sub-folder above to inspect its cards.' : 'Save words while reading and assign them to this folder.'}</p>
      </div>`}
    ${vocabUi.select ? `<div class="select-dock" role="toolbar" aria-label="Selected cards">
      <span class="sd-count">${n ? plural(n, 'card') + ' selected' : 'Click cards to select them'}</span>
      ${shown.length ? `<button type="button" class="btn sm ghost" data-act="select-all">${shown.every(c => vocabUi.picked.has(c.id)) ? 'Select none' : 'Select all'}</button>` : ''}
      ${others.length ? `<select class="field sm" id="v-move" ${n ? '' : 'disabled'} aria-label="Move selected cards"><option value="">Move to…</option>${others.map(r => `<option value="${esc(r.f.id)}">${esc(pathName(r.f.id, T))}</option>`).join('')}</select>` : ''}
      <button type="button" class="btn sm danger" data-act="bulk-del" ${n ? '' : 'disabled'}>${ICON.trash}<span>Delete</span></button>
    </div>` : ''}
  </div>`;
  const mv = $('#v-move');
  if (mv) mv.onchange = () => {
    const to = mv.value;
    if (!to) return;
    const ids = [...vocabUi.picked];
    vocabUi.picked.clear();
    vocabUi.select = false;
    moveCards(ids, to);
    toast(`Moved ${plural(ids.length, 'card')} to ${folderName(to)}`, { label: 'Open', run: () => go('#/vocab/' + encodeURIComponent(to)) });
    renderVocab();
  };
}

// ---------- Review (synced with live QamusStore; #/review/<folder> reviews just that folder) ----------
let session = null;
function cardFaceHtml(card, flipped, hint) {
  return `<div class="card" data-act="flip" role="button" tabindex="0" aria-label="Flip card">
      <div class="c-word" lang="ar">${esc(card.w || card.head)}</div>
      ${card.ctx ? `<div class="c-ctx" lang="ar">${markWord(card.ctx, card.w)}</div>` : ''}
      ${flipped ? `<div class="c-back">
        ${norm(card.head) !== norm(card.w) ? `<div class="ar" style="font-size:24px;line-height:1.65">${esc(card.head)}</div>` : ''}
        <div class="c-gloss">${esc(card.gloss)}</div>
        <div class="c-root">${[card.root ? `root <span class="ar" style="font-size:17px">${esc(card.root)}</span>` : '', card.tr ? `<em>${esc(card.tr)}</em>` : ''].filter(Boolean).join(' · ')}</div>
      </div>` : `<div class="c-hint">${hint}</div>`}
    </div>`;
}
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
  const title = folder ? `Review · <bdi>${esc(folder.name)}</bdi>` : 'Review';
  const back = folder ? `<a class="btn ghost" href="#/vocab/${encodeURIComponent(scope)}">${ICON.back}<span class="lbl">Folder</span></a>` : '';
  setBar(title, session.total ? `${Math.min(session.reviewed + 1, session.total)} of ${session.total}` : '', back);
  const card = allCards.find(c => c.id === session.queue[0]);
  if (!card) {
    session.done = true;
    const next = pool.filter(c => cardState(c, T).k === 'later').sort((a, b) => a.due - b.due)[0];
    const msg = session.reviewed ? `Reviewed ${plural(session.reviewed, 'card')}.`
      : folder && T.paused(scope) ? 'Reviews for this folder are paused.'
      : pool.length ? 'Nothing due right now.' : folder ? 'This folder has no cards yet.' : 'Save words from a text to start reviewing.';
    view.innerHTML = `<div class="review"><div class="done-card">
      <div class="done-icon">${session.reviewed ? ICON.check : ICON.review}</div>
      <p>${msg}</p>
      ${next ? `<p class="muted">Next card ${dueLabel(next)}.</p>` : ''}
      <div class="done-actions">${folder ? `<a class="btn" href="#/vocab/${encodeURIComponent(scope)}">Back to <bdi>${esc(folder.name)}</bdi></a>${pool.length ? `<a class="btn ghost" href="#/browse/${encodeURIComponent(scope)}">Browse the folder</a>` : ''}` : `<a class="btn" href="#/desk">Back to desk</a>`}</div>
    </div></div>`;
    return;
  }
  const pct = session.total ? (session.reviewed / session.total) * 100 : 0;
  view.innerHTML = `<div class="review">
    <div class="progress"><i style="width:${pct}%"></i></div>
    ${cardFaceHtml(card, session.flipped, 'Press Space to show the meaning')}
    ${session.flipped ? `<div class="grades">
      <button type="button" class="btn grade again" data-grade="1">Again <small>1 · ${preview(card, 1)}</small></button>
      <button type="button" class="btn grade hard" data-grade="2">Hard <small>2 · ${preview(card, 2)}</small></button>
      <button type="button" class="btn grade good" data-grade="3">Good <small>3 · ${preview(card, 3)}</small></button>
      <button type="button" class="btn grade easy" data-grade="4">Easy <small>4 · ${preview(card, 4)}</small></button>
    </div>` : ''}
  </div>`;
}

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
  const btns = [
    [1, 'Again', 'again'],
    [2, 'Hard', ''],
    [3, 'Good', 'good'],
    [4, 'Easy', ''],
  ];
  return `<div class="grades learn-grades">
    ${btns.map(([g, lbl, cls]) => `<button type="button" class="btn grade ${cls}${g === suggestedGrade ? ' suggested' : ''}" data-act="drill-grade" data-skill="${esc(skillId)}" data-kind="${esc(kind)}" data-key="${esc(key)}" data-g="${g}">${lbl} <small>${g} · ${previewSkillInterval(skillId, kind, key, g)}</small></button>`).join('')}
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

const pickBtn = (act, step, key, label, cls = '', ar = false) =>
  `<button type="button" class="drill-choice${ar ? ' ar-choice' : ''}${cls}" ${ar ? 'lang="ar"' : ''} data-act="${act}" data-step="${esc(step)}" data-choice="${esc(key)}">${esc(label)}</button>`;

function decodeBody(it) {
  if (it.root) requestRootEssence(it.root, it.letters, it.hwHint || it.rootCore || '');
  requestDecodeBridge(it);
  const bKey = decodeBridgeKey(it);
  const cachedEss = it.root ? rootEssences.get(compactRoot(it.root)) : null;
  const rootCoreTxt = cachedEss?.core || it.rootCore || '';
  const cachedBridge = bKey ? decodeBridges.get(bKey) : null;
  const bridgePending = Boolean(native() && bKey && !cachedBridge && decodeBridgeRequested.has(bKey));

  const ans = learnSession.answers || {};
  const steps = it.stage === 'solo' ? ['root', 'pattern', 'meaning'] : it.stage === 'guided' ? ['pattern', 'meaning'] : [];
  const curStep = steps.find(k => ans[k] === undefined) || null;
  const finished = it.stage === 'worked' || !curStep;
  const right = { root: ans.root === it.root, pattern: ans.pattern === it.skillKey, meaning: ans.meaning === it.gloss };
  const mark = k => (ans[k] === undefined ? '' : right[k] ? '<span class="dc-ok">✓</span>' : '<span class="dc-bad">✗</span>');
  const stageLbl = it.stage === 'worked' ? 'New pattern · worked example' : it.stage === 'guided' ? 'Decode · root given' : 'Decode it yourself';

  const rootRow = (it.stage !== 'solo' || ans.root !== undefined)
    ? `<div class="dc-val"><span class="ar" lang="ar">${esc(it.letters)}</span> ${mark('root')}${rootCoreTxt ? `<span class="dc-core">${esc(rootCoreTxt.slice(0, 140))}</span>` : ''}</div>`
    : `<div class="drill-choices ar-choices">${it.rootChoices.map(c => pickBtn('decode-pick', 'root', c.key, c.label, '', true)).join('')}</div>`;
  const patternShown = it.stage === 'worked' || ans.pattern !== undefined;
  const patternRow = patternShown
    ? `<div class="dc-val"><span class="ar" lang="ar">${esc(it.pattern.wazn)}</span> ${mark('pattern')}<span class="dc-core">${esc(it.pattern.tendency)}</span></div>`
    : curStep === 'pattern'
      ? `<div class="drill-choices ar-choices">${it.patternChoices.map(c => pickBtn('decode-pick', 'pattern', c.key, c.label, '', true)).join('')}</div>`
      : '<div class="dc-val muted">…</div>';
  const meaningRow = finished
    ? `<div class="dc-val"><strong>${esc(it.gloss)}</strong> ${mark('meaning')}${ans.meaning !== undefined && !right.meaning ? `<span class="dc-core">you picked: ${esc(ans.meaning)}</span>` : ''}</div>`
    : curStep === 'meaning'
      ? `<div class="drill-choices">${it.meaningChoices.map(c => pickBtn('decode-pick', 'meaning', c, c)).join('')}</div>`
      : '<div class="dc-val muted">…</div>';
  const wrongPattern = ans.pattern !== undefined && !right.pattern
    ? `<p class="muted dc-note">You picked <span class="ar" lang="ar">${esc(it.patternChoices.find(c => c.key === ans.pattern)?.label || '')}</span>; the word is built on <span class="ar" lang="ar">${esc(it.pattern.wazn)}</span>.</p>` : '';

  const bridgeHtml = cachedBridge?.bridge
    ? `<div class="dc-bridge-box">
        <p class="dc-why dc-bridge">${esc(cachedBridge.bridge)}${cachedBridge.bestSense ? ` <strong>→ ${esc(cachedBridge.bestSense)}</strong>` : ''}</p>
        <span class="dc-bridge-tag">Semantic bridge · Gemma</span>
      </div>`
    : `<p class="dc-why"><span class="ar" lang="ar">${esc(it.letters)}</span>${rootCoreTxt ? ` (${esc(rootCoreTxt.slice(0, 80))})` : ''} + <span class="ar" lang="ar">${esc(it.pattern.wazn)}</span> (<em>${esc(it.pattern.tendency)}</em>) → <strong>${esc(it.gloss)}</strong>. Patterns give a direction, not a rule: check how close it lands.</p>
      ${bridgePending ? `<p class="muted" style="font-size:11.5px;margin:2px 0 0">Synthesizing deeper semantic bridge in background…</p>` : ''}`;

  return `<div class="learn-card decode-card">
    <div class="lc-head">
      <div>
        <span class="kicker">${esc(stageLbl)}</span>
        <h2 class="dc-word" lang="ar">${esc(it.word)}</h2>
        ${it.translit ? `<span class="muted dc-tr">${esc(it.translit)}</span>` : ''}
      </div>
      <div class="lc-pills">
        ${it.inTexts ? '<span class="pill gold">in your texts</span>' : ''}
        <span class="pill">${it.kind === 'verb' ? 'verb' : 'noun / adjective'}</span>
      </div>
    </div>
    <p class="muted dc-lead">${it.stage === 'worked'
      ? 'You haven’t met this word yet. Here is how to read it from parts you already know.'
      : 'A word you haven’t met, from a root you know. Work it out before you see it.'}</p>
    <div class="dc-steps">
      <div class="dc-step${curStep === 'root' ? ' active' : ''}"><span class="dc-n">1</span><span class="dc-lbl">Root</span>${rootRow}</div>
      <div class="dc-step${curStep === 'pattern' ? ' active' : ''}"><span class="dc-n">2</span><span class="dc-lbl">Pattern</span>${patternRow}</div>
      <div class="dc-step${curStep === 'meaning' ? ' active' : ''}"><span class="dc-n">3</span><span class="dc-lbl">Meaning</span>${meaningRow}</div>
    </div>
    ${finished ? `<div class="drill-feedback">
      ${wrongPattern}
      ${bridgeHtml}
      ${it.altSenses ? `<p class="muted dc-ex">Other dictionary senses: ${esc(it.altSenses)}</p>` : ''}
      ${it.homographNote ? `<p class="muted dc-homograph">Unvocalized twin: without harakat, <span class="ar" lang="ar">${esc(it.bare || it.word)}</span> is also <span class="ar" lang="ar">${esc(it.homographNote.word)}</span> (${esc(it.homographNote.gloss)}).</p>` : ''}
      ${(() => { const ex = (it.pattern.examples || []).filter(x => norm(x.split(' ')[0]) !== norm(it.word)); return ex.length ? `<p class="muted dc-ex">Also: ${ex.map(x => esc(x)).join(' · ')}</p>` : ''; })()}
      ${it.sentence ? `<p class="drill-sentence" lang="ar">${markNorm(it.sentence, bareKey(it.bare || it.word))}</p>` : ''}
      <button type="button" class="btn primary" data-act="decode-done">${it.stage === 'worked' ? 'Got it' : 'Continue'} →</button>
    </div>` : ''}
  </div>`;
}

function contrastBody(it) {
  const picked = learnSession.picked;
  const revealed = learnSession.revealed;
  const hidden = it.rows.find(r => r.hidden);
  const isRight = picked === it.correct;
  return `<div class="learn-card contrast-card">
    <div class="lc-head">
      <div>
        <span class="kicker">One root, many patterns</span>
        <h2 class="lc-root" lang="ar">${esc(it.letters)}</h2>
      </div>
    </div>
    <table class="contrast-grid"><tbody>${it.rows.map(r => `<tr class="${r.hidden ? 'hidden-row' : ''}">
      <td class="ar" lang="ar">${esc(r.wazn)}</td>
      <td class="ar cg-word" lang="ar">${r.hidden && !revealed ? '؟' : esc(r.word)}</td>
      <td>${esc(r.gloss)}</td>
    </tr>`).join('')}</tbody></table>
    <p class="drill-prompt">Which word means <strong>${esc(hidden?.gloss || '')}</strong>?</p>
    <div class="drill-choices ar-choices">${it.choices.map(c => {
      const cls = revealed ? (c === it.correct ? ' correct' : c === picked ? ' wrong' : '') : '';
      return `<button type="button" class="drill-choice ar-choice${cls}" lang="ar" data-act="drill-pick" data-choice="${esc(c)}" ${revealed ? 'disabled' : ''}>${esc(c)}</button>`;
    }).join('')}</div>
    ${revealed ? `<div class="drill-feedback">
      <p class="${isRight ? 'fb-good' : 'fb-bad'}">${isRight ? '✓ Right pattern.' : `It’s <span class="ar" lang="ar">${esc(it.correct)}</span>.`}</p>
      <p class="muted"><span class="ar" lang="ar">${esc(hidden?.wazn || '')}</span>: ${esc(hidden?.tendency || '')}.</p>
      <button type="button" class="btn primary" data-act="contrast-done" data-g="${isRight ? 3 : 1}">Continue →</button>
    </div>` : ''}
  </div>`;
}

function readBody(it) {
  const revealed = learnSession.revealed;
  return `<div class="learn-card read-card">
    <div class="lc-head"><div>
      <span class="kicker">Now read it for real</span>
      <h2 class="lc-title">A sentence from your texts</h2>
    </div></div>
    <p class="drill-sentence read-sentence" lang="ar">${markNorm(it.sentence, it.bare)}</p>
    <p class="drill-prompt">You just practised <span class="ar" lang="ar">${esc(it.pattern.wazn)}</span>. Read the sentence and work out the marked word before checking.</p>
    ${revealed ? `<div class="drill-feedback">
      <p><span class="ar" lang="ar" style="font-size:20px">${esc(it.word)}</span> · root <span class="ar" lang="ar">${esc(it.letters)}</span> · <span class="ar" lang="ar">${esc(it.pattern.wazn)}</span> (${esc(it.pattern.tendency)})</p>
      ${it.gloss ? `<p class="muted">Dictionary: ${esc(it.gloss)}. The sentence may narrow it.</p>` : ''}
      <button type="button" class="btn primary" data-act="read-done">Finish →</button>
    </div>` : `<button type="button" class="btn" data-act="read-reveal">Check</button>`}
  </div>`;
}

// ---- Coverage: "you know about N% of your next page" ----

async function nextPageWords() {
  const key = learnDb.lastRead?.pageKey || (curText ? `text:${curText.id}` : curBook ? `book:${curBook.book.id}:${curBook.page}` : '');
  if (!key) return null;
  if (key.startsWith('text:')) {
    const t = (db.texts || []).find(x => x.id === key.slice(5));
    if (!t) return null;
    return { key, label: `your text “${clip(t.title || 'Untitled', 40)}”`, words: String(t.body || '').match(WORD_RE) || [] };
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
      return { key: `book:${id}:${page}`, label: `p. ${page} of ${clip(book.title || 'your book', 40)}`, words: (ov.tokens || []).map(t => t.w) };
    } catch { return null; }
  }
  return null;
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
      logCoverage(pct);
    } else {
      coverageState = { ...coverageState, loading: false, at: Date.now() };
    }
    if (route().name === 'learn' && !learnSession) renderLearn();
    if (route().name === 'desk') renderDesk();
  }).catch(() => { coverageState.loading = false; });
}

function sparkline(points, w = 120, h = 28) {
  if (points.length < 2) return '';
  const xs = points.map((_, i) => (i / (points.length - 1)) * w);
  const lo = Math.min(...points, 90) - 2;
  const hi = 100;
  const ys = points.map(v => h - ((v - lo) / (hi - lo)) * h);
  const d = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');
  const goalY = h - ((98 - lo) / (hi - lo)) * h;
  return `<svg class="cov-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
    <line x1="0" x2="${w}" y1="${goalY.toFixed(1)}" y2="${goalY.toFixed(1)}" class="cov-goal"/>
    <path d="${d}" class="cov-line"/>
  </svg>`;
}

function coverageHeroHtml() {
  const trend = coverageTrend(30).map(x => x.pct);
  const goal = weeklyProgress();
  const pct = coverageState.pct;
  const cov = pct == null
    ? `<p class="cov-num muted">${coverageState.loading ? 'Estimating your next page…' : 'Open a text or book page to see how much of the next one you can read.'}</p>`
    : `<p class="cov-num">≈ <b>${pct}%</b> <span>of ${esc(coverageState.label)}</span></p>`;
  const goalHtml = goal.on
    ? `<div class="goal-box${goal.met ? ' met' : ''}" title="Learn sessions this week (resets Monday; missing a day costs nothing)">
        <div class="goal-dots">${Array.from({ length: goal.size }, (_, i) => `<i class="${i < goal.done ? 'on' : ''}"></i>`).join('')}</div>
        <span>${goal.met ? 'Weekly goal met' : `${Math.min(goal.done, goal.size)} of ${goal.size} sessions this week`}</span>
      </div>` : '';
  return `<div class="cov-hero">
    <div class="cov-main">
      <p class="kicker">Reading on your own</p>
      ${cov}
      <p class="muted cov-sub">An estimate. 98% is where a page reads without help. It rises as you read past words, review cards, and learn roots and patterns here.</p>
    </div>
    <div class="cov-side">${sparkline(trend)}${goalHtml}</div>
  </div>`;
}
function renderLearn() {
  const cards = liveCards();
  const texts = db.texts || [];
  ensureLearnHw(cards);

  if (learnSession && !learnSession.done && learnSession.items.length) {
    const it = learnSession.items[learnSession.idx];
    if (!it) {
      learnSession.done = true;
      return renderLearn();
    }
    const total = learnSession.items.length;
    const pct = Math.round((learnSession.idx / total) * 100);
    const labelMap = { root: 'Root Essence', sarf: 'Ṣarf Patterns', tashkil: 'Tashkīl in Context', decode: 'Roots & Patterns', contrast: 'Roots & Patterns', probe: 'Quick check', read: 'Read it' };
    setBar(`Learn · ${labelMap[it.type] || 'Drill'}`, `${learnSession.idx + 1} of ${total}`, `<button type="button" class="btn ghost sm" data-act="learn-exit">Exit session</button>`);

    let bodyHtml = '';
    if (it.type === 'root') {
      requestRootEssence(it.root, it.letters, it.hwHint || '');
      const cachedEss = rootEssences.get(compactRoot(it.root));
      const coreHtml = cachedEss?.core
        ? `<p class="root-core-txt">${esc(cachedEss.core).replace(/\*([^*\n]+)\*/g, '<em>$1</em>')}</p>`
        : it.hwHint
          ? `<p class="root-core-txt">${esc(it.hwHint)}</p>${native() ? `<p class="muted" style="font-size:11.5px;margin:4px 0 0">Synthesizing classical root essence in background…</p>` : ''}`
          : `<p class="muted">Synthesizing core essence from lexicons…</p>`;

      const q = it.quiz;
      const picked = learnSession.picked;
      const revealed = learnSession.revealed;
      const isRight = q && picked === q.correct;

      bodyHtml = `<div class="learn-card">
        <div class="lc-head">
          <div>
            <span class="kicker">Root essence</span>
            <h2 class="lc-root" lang="ar">${esc(it.letters)}</h2>
          </div>
          <div class="lc-pills">
            <span class="pill accent">${esc(it.rtMeta.label)} · <span class="ar" style="font-size:13px">${esc(it.rtMeta.ar)}</span></span>
            <span class="pill">${esc(it.evidence)}</span>
            ${(q?.encounterId || it.sightings?.[0]?.encounterId) ? `<button type="button" class="btn ghost sm drill-flag-btn" data-act="drill-flag" data-enc="${esc(q?.encounterId || it.sightings?.[0]?.encounterId)}" title="Exclude this example if its form or root looks wrong">Flag mistake</button>` : ''}
          </div>
        </div>
        <div class="root-core-box">
          <p class="gt-sec-lbl">Core idea · المعنى المحوري</p>
          ${coreHtml}
        </div>
        ${it.sightings.filter(s => revealed || !q || s.word !== q.promptWord).length ? `<div class="lc-sec">
          <p class="gt-sec-lbl">Words you’ve met from this root</p>
          <div class="sightings-list">${it.sightings.filter(s => revealed || !q || s.word !== q.promptWord).map(s => `<div class="sighting-row">
            <span class="ar sighting-w" lang="ar">${esc(s.word)}</span>
            ${s.gloss ? `<span class="sighting-g">${esc(s.gloss)}</span>` : ''}
            ${s.sentence ? `<span class="ar sighting-s" lang="ar">${esc(s.sentence)}</span>` : ''}
          </div>`).join('')}</div>
        </div>` : ''}
        ${q ? `<div class="lc-quiz">
          <p class="gt-sec-lbl">Connect the derivative back to the root essence</p>
          ${q.sentence ? `<p class="drill-sentence" lang="ar">${markWord(q.sentence, q.promptWord)}</p>` : ''}
          <p class="drill-prompt">What does <span class="ar" lang="ar" style="font-size:22px">${esc(q.promptWord)}</span> mean here?</p>
          <div class="drill-choices">${q.choices.map(c => {
            const cls = revealed ? (c === q.correct ? ' correct' : c === picked ? ' wrong' : '') : '';
            return `<button type="button" class="drill-choice${cls}" data-act="drill-pick" data-choice="${esc(c)}" ${revealed ? 'disabled' : ''}>${esc(c)}</button>`;
          }).join('')}</div>
          ${revealed ? `<div class="drill-feedback">
            <p class="${isRight ? 'fb-good' : 'fb-bad'}">${isRight ? `${ICON.check}<span>That’s the meaning here.</span>` : `Meaning here: ${esc(q.correct)}`}</p>
            ${q.dictSense ? `<p class="muted" style="margin:4px 0 0">Dictionary entry for this form: ${esc(q.dictSense)}</p>` : ''}
            ${gradeBarHtml(it.skillId, 'root', it.skillKey, isRight ? 3 : 1)}
          </div>` : ''}
        </div>` : `<div class="drill-feedback">${gradeBarHtml(it.skillId, 'root', it.skillKey, 3)}</div>`}
      </div>`;
    } else if (it.type === 'decode') {
      bodyHtml = decodeBody(it);
    } else if (it.type === 'contrast') {
      bodyHtml = contrastBody(it);
    } else if (it.type === 'read') {
      bodyHtml = readBody(it);
    } else if (it.type === 'sarf' || it.type === 'probe') {
      const isProbe = it.type === 'probe';
      const q = it.questions[learnSession.subIdx] || it.questions[0];
      const qCount = it.questions.length;
      const picked = learnSession.picked;
      const revealed = learnSession.revealed;
      const isRight = q && picked === q.correct;
      const isLastSub = learnSession.subIdx >= qCount - 1;

      bodyHtml = `<div class="learn-card">
        <div class="lc-head">
          <div>
            <span class="kicker">${isProbe ? 'Quick check · is this a real weak spot?' : 'Ṣarf pattern clinic'}</span>
            <h2 class="lc-title">${esc(it.bucket.title)} <span class="ar muted" lang="ar" style="font-size:20px">${esc(it.bucket.arTitle)}</span></h2>
          </div>
          <div class="lc-pills">
            <span class="pill">${esc(isProbe ? 'Words whose root you already know' : it.evidence)}</span>
            ${q?.encounterId ? `<button type="button" class="btn ghost sm drill-flag-btn" data-act="drill-flag" data-enc="${esc(q.encounterId)}" title="Exclude this example if its form or root looks wrong">Flag mistake</button>` : ''}
          </div>
        </div>
        ${isProbe && !(revealed && isLastSub) ? `<p class="muted lc-explain">A few words from your reading whose root you know. Get them right and this stops showing up as a weak spot.</p>` : `<p class="lc-explain">${esc(it.bucket.explanation)}</p>
        <div class="paradigm-grid">${it.bucket.paradigm.map(p => `<div class="para-cell">
          <span class="ar" lang="ar">${esc(p.ar)}</span>
          <span class="para-en">${esc(p.en)}</span>
        </div>`).join('')}</div>`}
        ${q ? `<div class="lc-quiz">
          <div class="lc-qmeta"><span class="gt-sec-lbl">Who / when / pattern? (Question ${learnSession.subIdx + 1} of ${qCount})</span></div>
          <p class="drill-sentence" lang="ar">${markWord(q.sentence, q.word)}</p>
          <p class="drill-prompt">Identify <span class="ar" lang="ar" style="font-size:22px">${esc(q.word)}</span>${q.meaningHere ? ` <span class="muted">(${esc(q.meaningHere)})</span>` : ''}:</p>
          <div class="drill-choices">${q.choices.map(c => {
            const cls = revealed ? (c === q.correct ? ' correct' : c === picked ? ' wrong' : '') : '';
            return `<button type="button" class="drill-choice${cls}" data-act="drill-pick" data-choice="${esc(c)}" ${revealed ? 'disabled' : ''}>${esc(c)}</button>`;
          }).join('')}</div>
          ${revealed ? `<div class="drill-feedback">
            <p class="${isRight ? 'fb-good' : 'fb-bad'}">${isRight ? `${ICON.check}<span>Spot on.</span>` : `Correct form: ${esc(q.correct)}`}</p>
            ${!isLastSub ? `<button type="button" class="btn primary" data-act="drill-next-q">Next example →</button>`
              : isProbe ? probeResultHtml(it) : gradeBarHtml(it.skillId, 'sarf', it.skillKey, isRight ? 3 : 1)}
          </div>` : ''}
        </div>` : `<div class="drill-feedback">${gradeBarHtml(it.skillId, 'sarf', it.skillKey, 3)}</div>`}
      </div>`;
    } else if (it.type === 'tashkil') {
      const picked = learnSession.picked;
      const revealed = learnSession.revealed;
      const isRight = picked === it.vocalized;

      bodyHtml = `<div class="learn-card">
        <div class="lc-head">
          <div>
            <span class="kicker">Tashkīl in context</span>
            <h2 class="lc-title">Vocalize <span class="ar" lang="ar">${esc(plain(it.word).replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g, ''))}</span> from syntax</h2>
          </div>
          <div class="lc-pills">
            <span class="pill">${esc(it.featLabel)}</span>
            ${it.encounterId ? `<button type="button" class="btn ghost sm drill-flag-btn" data-act="drill-flag" data-enc="${esc(it.encounterId)}" title="Exclude this example if its vocalization looks wrong">Flag mistake</button>` : ''}
          </div>
        </div>
        <p class="tashkil-sent" lang="ar">${markWord(it.unvoweledSentence, it.word)}</p>
        <p class="drill-prompt">Pick the correct vocalization in this unvoweled line:</p>
        <div class="drill-choices ar-choices">${it.choices.map(c => {
          const cls = revealed ? (c === it.vocalized ? ' correct' : c === picked ? ' wrong' : '') : '';
          return `<button type="button" class="drill-choice ar-choice${cls}" lang="ar" data-act="drill-pick" data-choice="${esc(c)}" ${revealed ? 'disabled' : ''}>${esc(c)}</button>`;
        }).join('')}</div>
        ${revealed ? `<div class="drill-feedback">
          <p class="${isRight ? 'fb-good' : 'fb-bad'}">${isRight ? `${ICON.check}<span>Exact harakat.</span>` : `Correct reading: <span class="ar" lang="ar">${esc(it.vocalized)}</span>`}</p>
          ${it.meaningHere ? `<p class="muted" style="margin:4px 0 0"><strong>Meaning here:</strong> ${esc(it.meaningHere)}</p>` : ''}
          ${it.contextNote ? `<p class="muted" style="margin:4px 0 0">${esc(it.contextNote)}</p>` : ''}
          ${gradeBarHtml(it.skillId, 'tashkil', it.skillKey, isRight ? 3 : 1)}
        </div>` : ''}
      </div>`;
    }

    view.innerHTML = `<div class="wrap learn-page">
      <div class="progress"><i style="width:${pct}%"></i></div>
      ${bodyHtml}
    </div>`;
    return;
  }

  if (learnSession && learnSession.done) {
    const doneN = learnSession.graded || 0;
    const goal = weeklyProgress();
    setBar('Learn', 'Session complete', `<button type="button" class="btn ghost sm" data-act="learn-exit">Back to Learn</button>`);
    view.innerHTML = `<div class="review"><div class="done-card">
      <div class="done-icon">${doneN ? ICON.check : ICON.learn}</div>
      <p>${doneN ? `${plural(doneN, 'item')} done. Schedules updated.` : 'Nothing left to practise right now.'}</p>
      ${goal.on && doneN ? `<p class="muted">${goal.met ? 'Weekly goal met.' : `${goal.done} of ${goal.size} sessions this week.`}</p>` : ''}
      <div class="done-actions">
        <button type="button" class="btn primary" data-act="learn-exit">Back to Learn</button>
        <a class="btn" href="#/desk">Back to Desk</a>
      </div>
    </div></div>`;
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
  const milestone = takeMilestoneNote();

  const feed = buildHomeworkFeed({ texts, cards });
  const atlas = buildRootAtlas({ cards, texts, filter: learnUi.atlasFilter });

  setBar('Learn', dueN ? `${dueN} due` : '', previewSess.items.length
    ? `<button type="button" class="btn primary" data-act="learn-start">Start session (${previewSess.items.length})</button>` : '');

  const modeOpts = [
    ['mixed', 'Mixed'],
    ['decode', 'Roots & patterns'],
    ['root', 'New roots'],
    ['sarf', 'Ṣarf'],
    ['tashkil', 'Tashkīl'],
  ];
  if (feed.missed.length) modeOpts.push(['missed', `Missed (${feed.missed.length})`]);
  const modeBtns = modeOpts.map(([m, lbl]) => `<button type="button" class="chip${learnUi.mode === m ? ' on' : ''}" data-act="learn-mode" data-mode="${m}">${esc(lbl)}</button>`).join('');

  const previewHtml = coverageState.preview?.length ? `<div class="learn-sec preview-sec">
      <p class="kicker">Before ${esc(coverageState.label)}: ${coverageState.preview.length} new root${coverageState.preview.length === 1 ? '' : 's'}</p>
      <div class="preview-roots">${coverageState.preview.map(r => `<button type="button" class="preview-root" data-q="${esc(r.letters)}" title="Open this root">
        <span class="ar" lang="ar">${esc(r.letters)}</span>
        <span class="pr-meta">${r.onPage > 1 ? `${r.onPage}× on the page` : 'on the page'}${r.inTexts ? ` · in ${r.inTexts} of your texts` : ''}</span>
        ${r.hint ? `<span class="pr-hint">${esc(r.hint.slice(0, 90))}</span>` : ''}
      </button>`).join('')}</div>
    </div>` : '';

  const homeworkHtml = (feed.missed.length || feed.recent.length || feed.unlocks.length) ? `<div class="learn-sec hw-section">
      <div class="hw-head-row">
        <p class="kicker" style="margin:0">From your homework today</p>
        ${feed.missed.length ? `<button type="button" class="btn sm primary" data-act="learn-missed">Retry missed (${feed.missed.length})</button>` : ''}
      </div>
      ${feed.missed.length ? `<div class="hw-missed-box">
        <p class="hw-sub-lbl">Missed or needed hints (${feed.missed.length})</p>
        <div class="hw-eq-list">${feed.missed.map(m => {
          const missWhy = !m.rootOk ? 'root' : m.formOk === false ? 'form' : 'pronoun trap';
          return `<button type="button" class="hw-eq-row miss" data-q="${esc(m.headword || m.word)}">
            <span class="hw-eq-word ar" lang="ar">${esc(m.word)}</span>
            <span class="hw-eq-sep">=</span>
            <span class="hw-eq-root ar" lang="ar">${esc(m.rootLetters)}</span>
            ${m.form ? `<span class="hw-eq-form">× Form ${esc(m.form)}</span>` : ''}
            ${m.gloss ? `<span class="hw-eq-gloss">→ ${esc(m.gloss)}</span>` : ''}
            <span class="study-badge miss">${esc(missWhy)}</span>
          </button>`;
        }).join('')}</div>
      </div>` : ''}
      ${feed.recent.length ? `<div class="hw-sub-block">
        <p class="hw-sub-lbl">Recent decoding equations</p>
        <div class="hw-eq-list">${feed.recent.slice(0, 6).map(d => `<button type="button" class="hw-eq-row${d.rootOk ? ' ok' : ''}" data-q="${esc(d.headword || d.word)}">
          <span class="hw-eq-word ar" lang="ar">${esc(d.word)}</span>
          <span class="hw-eq-sep">=</span>
          <span class="hw-eq-root ar" lang="ar">${esc(d.rootLetters)}</span>
          ${d.form ? `<span class="hw-eq-form">× ${esc(d.form)}${d.formWazn ? ` <span class="ar" lang="ar">${esc(d.formWazn)}</span>` : ''}</span>` : ''}
          ${d.gloss ? `<span class="hw-eq-gloss">→ ${esc(d.gloss)}</span>` : d.rootCore ? `<span class="hw-eq-gloss muted">(${esc(d.rootCore)})</span>` : ''}
          <span class="study-badge ${d.bypassed ? '' : d.rootOk ? 'ok' : 'miss'}">${d.bypassed ? 'peeked' : d.rootOk ? 'decoded' : 'missed'}</span>
        </button>`).join('')}</div>
      </div>` : ''}
      ${feed.unlocks.length ? `<div class="hw-sub-block">
        <p class="hw-sub-lbl">Words you already almost know</p>
        <div class="hw-unlocks-grid">${feed.unlocks.map(u => `<button type="button" class="hw-unlock-card" data-q="${esc(u.word)}" title="Inspect this derivative">
          <div class="hw-u-top">
            <span class="ar hw-u-word" lang="ar">${esc(u.word)}</span>
            <span class="pill" style="height:20px;font-size:11px"><span class="ar" lang="ar">${esc(u.wazn)}</span></span>
          </div>
          <p class="hw-u-why">${u.knownSib ? `Because you know <span class="ar" lang="ar">${esc(u.knownSib)}</span>` : `Root <span class="ar" lang="ar">${esc(u.letters)}</span>`} · ${esc(u.tendency)}</p>
          <p class="hw-u-gloss">${esc(u.gloss)}</p>
        </button>`).join('')}</div>
      </div>` : ''}
    </div>` : '';

  const atlasFilters = [
    ['all', `All (${atlas.counts.all})`],
    ['partial', `Partly unlocked (${atlas.counts.partial})`],
    ['weak', `Weak & doubled (${atlas.counts.weak})`],
    ['freq', `High frequency (${atlas.counts.freq})`],
  ];
  const shortRtMap = {
    sound: 'Sound', doubled: 'Doubled', hollow: 'Hollow', defective: 'Defective',
    assimilated: 'Assimilated', hamzated: 'Hamzated', quad: '4-letter', weak: 'Weak',
  };
  const atlasHtml = atlas.counts.all ? `<div class="learn-sec atlas-sec">
      <div class="hw-head-row">
        <p class="kicker" style="margin:0">Your root atlas</p>
        <div class="atlas-filters">${atlasFilters.map(([fk, lbl]) =>
          `<button type="button" class="chip sm${learnUi.atlasFilter === fk ? ' on' : ''}" data-act="atlas-filter" data-filter="${fk}">${esc(lbl)}</button>`).join('')}</div>
      </div>
      ${atlas.items.length ? `<div class="atlas-grid">${atlas.items.slice(0, 18).map(item => `<div class="atlas-card">
        <div class="atlas-top">
          <div class="atlas-root-wrap">
            <span class="ar atlas-root" lang="ar">${esc(item.letters)}</span>
            <span class="pill atlas-type-pill">${esc(shortRtMap[item.rootType] || item.rtLabel)}</span>
          </div>
          <div class="atlas-actions">
            <button type="button" class="btn sm ghost" data-q="${esc(item.letters)}">Open</button>
            <button type="button" class="btn sm" data-act="learn-focus" data-kind="atlas-root" data-key="${esc(item.root)}">Practise</button>
          </div>
        </div>
        ${item.quran ? `<p class="atlas-meta muted">Qur’an ${item.quran}×</p>` : ''}
        ${item.core ? `<p class="atlas-core">${esc(item.core)}</p>` : ''}
        ${item.savedWords.length ? `<p class="atlas-sibs">Saved: ${item.savedWords.map(s => `<span class="ar" lang="ar">${esc(s.word)}</span>`).join(' · ')}</p>` : ''}
        ${item.dictForms.length ? `<div class="atlas-forms">${item.dictForms.map(f =>
          `<span class="af-pill ${esc(f.status)}" title="Form ${esc(f.roman)}${f.word ? ` · ${f.word}` : ''}${f.sense ? ` (${f.sense})` : ''}">${esc(f.roman)}</span>`).join('')}</div>` : ''}
      </div>`).join('')}</div>`
      : `<p class="muted" style="font-size:13px">No roots match this filter yet.</p>`}
    </div>` : '';

  const hasAnything = previewSess.items.length || feed.missed.length || feed.recent.length || feed.unlocks.length || atlas.counts.all || confirmed.length || checking.length || unknownRootSpots.length;
  view.innerHTML = `<div class="learn-page">
    ${coverageHeroHtml()}
    ${milestone ? `<p class="milestone-note">First page you could read at 98%+: ${esc(milestone.title || 'a page')}. That’s what all of this is for.</p>` : ''}
    <div class="learn-hero">
      <h2>Decode from roots &amp; patterns you know</h2>
      <p>Turn on Study mode while reading or searching to extract roots and verb forms yourself before revealing the gloss.</p>
      <div class="learn-mode-pills">${modeBtns}</div>
    </div>
    ${homeworkHtml}
    ${atlasHtml}
    ${previewHtml}
    ${!hasAnything ? `<div class="state-empty centered">
      <div class="state-icon">${ICON.learn}</div>
      <h3>Decoding unlocks as you read</h3>
      <p>Keep reading and clicking words. Once a root is familiar (saved, or met on three pages), Learn starts showing you its other words to decode.</p>
      <div class="state-actions"><a class="btn primary" href="#/texts">Open a text to read</a></div>
    </div>` : ''}

    ${confirmed.length ? `<div class="learn-sec">
      <p class="kicker">Ṣarf weak spots</p>
      <div class="weak-grid">${confirmed.map(s => `<button type="button" class="weak-card" data-act="learn-focus" data-kind="sarf" data-key="${esc(s.id)}">
        <div class="wc-top"><strong>${esc(s.bucket.title)}</strong><span class="ar" lang="ar">${esc(s.bucket.arTitle)}</span></div>
        <p class="wc-ev">${esc(s.evidence)}</p>
        <span class="wc-cta">Drill this pattern →</span>
      </button>`).join('')}</div>
    </div>` : ''}

    ${checking.length ? `<div class="learn-sec">
      <p class="kicker">Checking</p>
      <p class="muted learn-sec-note">Possible slips on words whose root you knew. A quick check in your next session decides whether they’re real.</p>
      <div class="checking-list">${checking.map(s => `<button type="button" class="checking-row" data-act="learn-focus" data-kind="sarf" data-key="${esc(s.id)}">
        <strong>${esc(s.bucket.title)}</strong><span class="ar" lang="ar">${esc(s.bucket.arTitle)}</span><span class="muted">${esc(s.evidence)}</span><span class="wc-cta">Check now →</span>
      </button>`).join('')}</div>
    </div>` : ''}

    ${unknownRootSpots.length ? `<div class="learn-sec">
      <p class="kicker">Roots you keep meeting</p>
      <div class="weak-grid">${unknownRootSpots.map(r => `<button type="button" class="weak-card" data-act="learn-focus" data-kind="root" data-key="${esc(r.root)}">
        <div class="wc-top"><span class="ar wc-root" lang="ar">${esc(r.letters)}</span><span class="pill">${esc(ROOT_TYPE_META[r.rootType]?.label || 'Root')}</span></div>
        <p class="wc-ev">${esc(r.evidence)}</p>
        ${r.hwHint ? `<p class="wc-hint">${esc(r.hwHint.slice(0, 95))}</p>` : ''}
        <span class="wc-cta">Learn its core meaning →</span>
      </button>`).join('')}</div>
    </div>` : ''}
  </div>`;
}

function probeResultHtml(it) {
  const total = it.questions.length;
  const right = learnSession.probeRight || 0;
  const pass = right >= Math.ceil((total * 2) / 3);
  return `<div class="probe-result ${pass ? 'pass' : 'fail'}">
    <p>${pass ? `${right} of ${total}: not a weak spot. Your earlier clicks were about the words, not the form.` : `${right} of ${total}: worth practising. ${esc(it.bucket.title)} joins your weak spots.`}</p>
    <button type="button" class="btn primary" data-act="probe-done">Continue →</button>
  </div>`;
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
  setBar(folder ? `Browse · <bdi>${esc(folder.name)}</bdi>` : 'Browse', pool.length ? `${browse.i + 1} of ${pool.length}` : '',
    `<a class="btn ghost" href="${backHref}">${ICON.back}<span class="lbl">${folder ? 'Folder' : 'Vocabulary'}</span></a>`);
  if (!pool.length) {
    view.innerHTML = `<div class="review-page"><div class="state-empty centered">
      <div class="state-icon">${ICON.vocab}</div>
      <h3>Nothing to browse yet</h3>
      <p>Save words while reading or add cards to this folder to browse them here.</p>
      <div class="state-actions"><a class="btn" href="${backHref}">Back</a></div>
    </div></div>`;
    return;
  }
  const card = pool[browse.i];
  view.innerHTML = `<div class="review">
    <div class="progress"><i style="width:${((browse.i + 1) / pool.length) * 100}%"></i></div>
    ${cardFaceHtml(card, browse.flipped, 'Press Space to show the meaning · <kbd>←</kbd> <kbd>→</kbd> to move')}
    <div class="browse-nav">
      <button type="button" class="btn" data-act="browse-prev" ${browse.i ? '' : 'disabled'}>${ICON.back}<span>Previous</span></button>
      <span class="muted">${browse.i + 1} / ${pool.length}</span>
      <button type="button" class="btn" data-act="browse-next" ${browse.i < pool.length - 1 ? '' : 'disabled'}><span>Next</span>${ICON.next}</button>
    </div>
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
  if (t >= s - 6 * DAY) return 'Earlier this week';
  return new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}
function textSnippet(body, q) {
  const flat = body.replace(/\s+/g, ' ').trim();
  const i = q ? flat.indexOf(q) : -1;
  if (i < 0) return esc(flat.slice(0, 220)) + (flat.length > 220 ? '…' : '');
  const s = Math.max(0, flat.lastIndexOf(' ', Math.max(0, i - 70)));
  return (s ? '…' : '') + esc(flat.slice(s, i)) + `<mark>${esc(flat.slice(i, i + q.length))}</mark>` + esc(flat.slice(i + q.length, i + q.length + 160)) + '…';
}
function textRowHtml(t, q) {
  const words = (t.body.match(WORD_RE) || []).length;
  const kind = textKind(t);
  const ar = isAr(t.title);
  const note = t.note && t.note !== 'Scanned page' ? t.note : '';
  return `<div class="tx-row" data-go="#/text/${t.id}" role="link" tabindex="0">
    <div class="tx-head">
      ${textsUi.renaming === t.id
        ? `<input type="text" class="field tx-rename" id="tx-rename" value="${esc(t.title)}" dir="auto" maxlength="120" aria-label="Rename text">`
        : `<span class="tx-title"${ar ? ' lang="ar"' : ''} dir="auto">${esc(t.title)}</span>`}
      <span class="tx-kind k-${kind}">${KIND_LABEL[kind]}</span>
      <span class="tx-actions">
        <button type="button" class="icon-btn" data-act="rename-text" data-id="${t.id}" title="Rename" aria-label="Rename ${esc(t.title)}">${ICON.edit}</button>
        <button type="button" class="icon-btn" data-act="del-text" data-id="${t.id}" title="Delete" aria-label="Delete ${esc(t.title)}">${ICON.trash}</button>
      </span>
    </div>
    <div class="tx-snippet" lang="ar" dir="rtl">${textSnippet(t.body, q)}</div>
    <div class="tx-meta">${esc(note || fmtStamp(t.created))} · ${plural(words, 'word')} · ${(t.looked || []).length} looked up${t.opened - t.created > 6e4 ? ` · opened ${ago(t.opened)}` : ''}</div>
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
  const was = document.activeElement?.id;
  setBar('Texts', plural(all.length, 'text'), `<button type="button" class="btn" data-act="new-text">${ICON.plus}<span class="lbl">New text</span></button>`);
  const groups = [];
  for (const t of list) {
    const g = dateGroup(t[key]);
    if (groups.at(-1)?.g !== g) groups.push({ g, items: [] });
    groups.at(-1).items.push(t);
  }
  view.innerHTML = `<div class="lib-page">
    ${all.length ? `<div class="toolbar">
      <input type="search" class="field grow" id="t-filter" placeholder="Search titles and text" value="${esc(textsUi.q)}" dir="auto">
      <div class="segmented" role="group" aria-label="Show">${Object.keys(KIND_TABS).filter(k => k === 'all' || kinds[k]).map(k =>
        `<button type="button" data-tkind="${k}" aria-pressed="${textsUi.kind === k}">${KIND_TABS[k]} <span class="n">${kinds[k]}</span></button>`).join('')}</div>
      <select class="field" id="t-sort" aria-label="Sort">
        <option value="added" ${key === 'created' ? 'selected' : ''}>Date added</option>
        <option value="opened" ${key === 'opened' ? 'selected' : ''}>Last opened</option>
      </select>
    </div>` : ''}
    ${groups.length ? groups.map(({ g, items }) => `<p class="kicker tx-group">${esc(g)}</p><div class="tx-list">${items.map(t => textRowHtml(t, q)).join('')}</div>`).join('')
      : `<div class="state-empty centered">
        <div class="state-icon">${all.length ? ICON.search : ICON.text}</div>
        <h3>${all.length ? 'No matching texts' : 'No saved texts yet'}</h3>
        <p>${all.length ? 'Try another search query or clear the active filter.' : 'Paste any classical Arabic passage, or press <kbd>⌘⇧V</kbd> in the Mac app to scan a screenshot.'}</p>
        ${all.length ? '' : `<div class="state-actions"><button type="button" class="btn primary" data-act="new-text">${ICON.plus}<span>Paste a text</span></button></div>`}
      </div>`}
  </div>`;
  const fi = $('#t-filter');
  if (fi) {
    fi.oninput = () => { textsUi.q = fi.value; renderTexts(); };
    if (was === 't-filter') { fi.focus(); fi.setSelectionRange(fi.value.length, fi.value.length); }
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
function renderHistory() {
  const hist = liveHistory();
  const cards = liveCards();
  const glossOf = q => {
    const nq = norm(q);
    return cards.find(c => norm(c.w) === nq || norm(c.head) === nq)?.gloss || '';
  };
  setBar('History', plural(hist.length, 'lookup'), hist.length ? `<button type="button" class="btn ghost" data-act="clear-history">Clear</button>` : '');
  if (!hist.length) {
    view.innerHTML = `<div class="history-page"><div class="state-empty centered">
      <div class="state-icon">${ICON.history}</div>
      <h3>No lookup history yet</h3>
      <p>Words you click while reading or search with <kbd>⌘K</kbd> appear here for quick recall.</p>
      <div class="state-actions"><button type="button" class="btn primary" data-act="palette">${ICON.search}<span>Look up a word</span></button></div>
    </div></div>`;
    return;
  }
  const groups = [];
  for (const h of hist) {
    const g = dateGroup(h.t || Date.now());
    if (groups.at(-1)?.g !== g) groups.push({ g, items: [] });
    groups.at(-1).items.push(h);
  }
  view.innerHTML = `<div class="history-page">${groups.map(({ g, items }) => `<p class="h-group-head">${esc(g)}</p><ul class="h-list">${items.map(h => {
    const gl = h.g || glossOf(h.q);
    return `<li data-q="${esc(h.q)}" data-full="1"><span class="ar" lang="ar">${esc(h.q)}</span><span class="g">${esc(gl || 'Lookup')}</span><span class="t">${ago(h.t)}</span></li>`;
  }).join('')}</ul>`).join('')}</div>`;
}

// ---------- Palette ----------
const COMMANDS = [
  { id: 'new-text', label: 'New text', hint: 'Paste a passage to read', icon: ICON.plus },
  { id: 'go-learn', label: 'Learn weak spots', hint: 'Root essence, ṣarf & tashkīl drills', icon: ICON.review },
  { id: 'go-review', label: 'Review due cards', hint: 'Spaced repetition', icon: ICON.review },
  { id: 'go-vocab', label: 'Vocabulary', hint: 'Your saved words', icon: ICON.vocab },
  { id: 'go-texts', label: 'All texts', hint: 'Your scans and pasted passages', icon: ICON.text },
  { id: 'toggle-theme', label: 'Toggle dark mode', hint: 'Light / dark', icon: ICON.moon },
];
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
  const items = [];
  if (!q) {
    palStudyState = { q: '', input: '', feedback: '', misses: 0, challenge: null };
    liveHistory().slice(0, 5).forEach(h => items.push({ type: 'word', q: h.q, ar: h.q, g: h.g, k: 'recent' }));
    COMMANDS.forEach(c => items.push({ type: 'cmd', ...c }));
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
            <div class="psg-head">
              <span class="study-kicker">Study mode · Hans Wehr root check</span>
              <span class="muted" style="font-size:11.5px"><kbd>⇧↵</kbd> bypass</span>
            </div>
            <p class="psg-ask">What 3-letter root is <span class="ar" lang="ar">${esc(q)}</span> filed under?</p>
            <div class="psg-row">
              <input id="pal-root-inp" class="study-root-input" dir="rtl" lang="ar" type="text" autocomplete="off" autocorrect="off" spellcheck="false" value="${esc(palStudyState.input || '')}" placeholder="ف ع ل">
              <button type="button" class="btn sm primary" data-act="pal-root-check">Open</button>
              <button type="button" class="btn sm ghost" data-act="pal-bypass">Show answer</button>
            </div>
            ${palStudyState.feedback ? `<p class="study-fb bad" style="margin:6px 0 0">${esc(palStudyState.feedback)}</p>` : ''}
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
        g: `Form ${rfQuery.roman} (${rfQuery.wazn}) · ${rfQuery.sense}`,
        k: `root + Form ${rfQuery.roman}`,
      });
    }
    const rows = atLeast('index') ? suggestions(rfQuery ? rfQuery.letters : q) : [];
    const K = { p: 'particle', h: 'Hans Wehr', f: 'verb form', b: 'lexicon', w: 'Wiktionary', l: 'Lane' };
    rows.forEach(r => items.push({ type: 'word', q: r[1], ar: r[1], g: glossFor(r, () => { if (!$('#palette').hidden) updatePalette(); }), k: K[r[2]] || '' }));
    if (!isAr(q)) items.push({ type: 'word', q, ar: '', g: `Search English definitions for “${q}”`, k: 'English', icon: ICON.search });
    else if (!items.length) items.push({ type: 'word', q, ar: q, g: 'Look up', k: '' });
    if (/\s/.test(q) && isAr(q) && !rfQuery) items.push({ type: 'cmd', id: 'paste-as-text', label: 'Open as a text', hint: 'Read this passage word by word', icon: ICON.text, payload: q });
    const ql = q.toLowerCase();
    COMMANDS.filter(c => c.label.toLowerCase().includes(ql)).forEach(c => items.push({ type: 'cmd', ...c }));
  }
  palItems = items;
  palSel = 0;
  $('#palette-list').innerHTML = items.map((it, i) => it.type === 'cmd'
    ? `<li role="option" data-pi="${i}" aria-selected="${i === palSel}"><span class="p-icon">${it.icon}</span><span class="p-main"><span>${esc(it.label)}</span><span class="p-g">${esc(it.hint)}</span></span><span class="p-k">command</span></li>`
    : `<li role="option" data-pi="${i}" aria-selected="${i === palSel}">${it.ar ? `<span class="p-ar">${esc(it.ar)}</span>` : `<span class="p-icon">${it.icon || ICON.search}</span>`}<span class="p-main"><span class="p-g">${esc(it.g || '')}</span></span><span class="p-k">${esc(it.k || '')}</span></li>`).join('')
    || `<li class="p-head">${atLeast('index') ? 'No matches' : 'Loading the index…'}</li>`;
}
function movePal(d) {
  if (!palItems.length) return;
  palSel = (palSel + d + palItems.length) % palItems.length;
  $$('#palette-list li[data-pi]').forEach(li => li.setAttribute('aria-selected', String(+li.dataset.pi === palSel)));
  $(`#palette-list li[data-pi="${palSel}"]`)?.scrollIntoView({ block: 'nearest' });
}
function runPal(i) {
  const it = palItems[i];
  if (!it) return;
  closePalette();
  if (it.type === 'cmd') return command(it.id, it.payload);
  if (it.type === 'root-form') { go(`#/entry/${encodeURIComponent(it.q)}?form=${encodeURIComponent(it.form)}`); return; }
  openWord(it.q);
}
function command(id, payload) {
  if (id === 'new-text') go('#/new');
  if (id === 'go-learn') { learnSession = null; go('#/learn'); }
  if (id === 'go-review') { session = null; go('#/review'); }
  if (id === 'go-vocab') go('#/vocab');
  if (id === 'go-texts') go('#/texts');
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
const narrowInsp = () => matchMedia('(max-width: 980px)').matches;
function openInspector() {
  if (desk.classList.contains('book-mode')) {
    desk.classList.add('book-insp-open');
    applyPdfSheetAppearance();
  }
  if (narrowInsp()) { desk.classList.add('insp-open'); syncScrim(); }
}
function closeInspector() {
  desk.classList.remove('insp-open');
  if (desk.classList.contains('book-insp-open')) {
    desk.classList.remove('book-insp-open');
    if (tokens[selIndex]?.el) tokens[selIndex].el.classList.remove('on');
    selIndex = -1;
    cur = null;
    if (grammarTray) { grammarTray.hidden = true; grammarTray.innerHTML = ''; }
    applyPdfSheetAppearance();
  }
  syncScrim();
}
function syncScrim() { $('#scrim').hidden = !(desk.classList.contains('insp-open') || desk.classList.contains('side-open')); }

// ---------- Events ----------
document.addEventListener('click', e => {
  const t = e.target;
  if (!$('#settings').hidden && !t.closest('#settings, #open-settings, #sync-status')) $('#settings').hidden = true;

  const w = t.closest('.passage .w, .pdf-overlay .pdf-word');
  if (w) return selectToken(+w.dataset.i);

  const cl = t.closest('.answer.clamp .def');
  if (cl && !t.closest('[data-q]')) { cl.parentElement.classList.toggle('open'); return; }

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
    if (vocabUi.picked.has(id)) vocabUi.picked.delete(id); else vocabUi.picked.add(id);
    renderVocab();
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
  if (act === 'palette') openPalette();
  else if (act === 'toggle-focus') toggleFocus();
  else if (act === 'close-inspector') closeInspector();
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
  else if (act === 'cancel-compose') history.length > 1 ? history.back() : go('#/desk');
  else if (act === 'create-text') {
    const t2 = addText($('#c-body').value, { title: $('#c-title').value });
    if (t2) go('#/text/' + t2.id); else $('#c-body').focus();
  } else if (act === 'toggle-scan-img' && curText) {
    db.settings.showScanImage = db.settings.showScanImage === false;
    persist();
    renderReader(curText.id);
  } else if (act === 'zoom-scan-img' && curText?.imageUrl) {
    openScanLightbox(curText.imageUrl);
  } else if (act === 'close-lightbox') {
    $('#scan-lightbox')?.remove();
  } else if (act === 'import-book') {
    post({ type: 'importBook' });
  } else if (act === 'delete-book') {
    const bid = a.dataset.id;
    const b = pdfBooks.find(x => x.id === bid);
    if (b && confirm(`Remove “${b.title}” from your Qamus library?`)) {
      post({ type: 'deleteBook', bookId: bid });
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
  } else if (act === 'toggle-pdf-toc' && curBook) {
    curBook.tocOpen = !curBook.tocOpen;
    const shell = $('.pdf-reader-shell', view);
    const toc = $('#pdf-toc');
    if (shell) shell.classList.toggle('toc-open', curBook.tocOpen);
    if (toc) toc.hidden = !curBook.tocOpen;
  } else if (act === 'cycle-pdf-filter') {
    cyclePdfFilter();
  } else if (act === 'pdf-zoom-in') {
    db.settings.pdfZoom = Math.min(240, currentPdfZoom() + 15);
    persist(); applyPdfSheetAppearance();
  } else if (act === 'pdf-zoom-out') {
    db.settings.pdfZoom = Math.max(60, currentPdfZoom() - 15);
    persist(); applyPdfSheetAppearance();
  } else if (act === 'pdf-zoom-reset') {
    db.settings.pdfZoom = 100;
    persist(); applyPdfSheetAppearance();
  } else if (act === 'verify-book-page' && curBook && !curBook.verifying) {
    curBook.verifying = true;
    const vBtn = $('#pdf-verify-btn');
    if (vBtn) { vBtn.disabled = true; vBtn.querySelector('.lbl').textContent = 'Verifying…'; }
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
  else if (act === 'clear-history') {
    if (Store) {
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
  } else if (act === 'toggle-tray') {
    trayCollapsed = !trayCollapsed;
    renderGrammarTray();
  } else if (act === 'analyze' && cur?.ctx?.sentence) {
    trayCollapsed = false;
    cur.analysis = 'pending'; renderGrammarTray(); renderInspector();
    post({
      type: 'analyze',
      word: cur.ctx.word,
      sentence: cur.ctx.sentence,
      surrounding: cur.ctx.surrounding || cur.ctx.sentence,
      force: true,
      lookup: window.qamus.current(),
    });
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
      toast('No missed decodes left right now');
    }
    prefetchRootEssences(learnSession?.items || []);
    renderLearn();
  } else if (act === 'atlas-filter' && a.dataset.filter) {
    learnUi.atlasFilter = a.dataset.filter;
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
      toast('Not enough examples yet: it needs a few clicks on words whose root you know');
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
    flagEncounter(a.dataset.enc, 'user-flagged');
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
    toast('Flagged & removed from Learn');
  }
});

$('#sync-status').onclick = () => {
  const pop = $('#settings');
  pop.hidden = false;
  renderSyncUI();
  $('#sync-user-input')?.focus();
};

function renderSyncUI() {
  const st = Sync ? Sync.state : { enabled: false, user: null, status: 'local', error: '' };
  const pill = $('#sync-status');
  if (pill) {
    pill.className = 'sync-pill ' + (st.user ? st.status : 'local');
    const lbl = pill.querySelector('.sync-lbl');
    if (st.user) {
      if (st.status === 'syncing') lbl.textContent = `Syncing @${st.user}…`;
      else if (st.status === 'synced') lbl.textContent = `Synced · @${st.user}`;
      else if (st.status === 'offline') lbl.textContent = `Offline · @${st.user}`;
      else if (st.status === 'error') lbl.textContent = `Sync error · @${st.user}`;
      else lbl.textContent = `@${st.user}`;
    } else {
      lbl.textContent = 'Sync off';
    }
  }
  const box = $('#sync-settings-box');
  if (!box) return;
  if (!Sync) {
    box.innerHTML = `<span class="pop-label">Cloud Sync</span><div class="sync-meta">Sync script unavailable.</div>`;
    return;
  }
  if (st.user) {
    const folders = liveFolders();
    const saveF = targetSaveFolder();
    const when = st.lastSync ? `Last synced ${ago(st.lastSync)}` : 'Connected to alqamus.pages.dev';
    box.innerHTML = `<span class="pop-label">Cloud Sync (@${esc(st.user)})</span>
      <div class="sync-meta">${esc(st.error || when)} · ${plural(liveCards().length, 'saved word')}</div>
      ${folders.length > 1 ? `<div style="margin-top:6px"><label class="pop-label" style="display:block;margin-bottom:3px">Save new words to</label>
        <select id="sync-save-folder" class="field" style="width:100%;height:28px;font-size:12px">
          ${folders.map(f => `<option value="${esc(f.id)}" ${f.id === saveF ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
        </select></div>` : ''}
      <div class="sync-actions">
        <button type="button" class="btn sm" data-act="sync-now">Sync now</button>
        <button type="button" class="btn sm ghost" data-act="sync-signout">Sign out</button>
      </div>`;
    const sf = $('#sync-save-folder');
    if (sf) sf.onchange = e => { lsSet('qamus.lastFolder', e.target.value); toast(`Saving new words to ${folderName(e.target.value)}`); };
  } else {
    box.innerHTML = `<span class="pop-label">Sync with Phone</span>
      <form class="sync-form" id="sync-form">
        <input type="text" id="sync-user-input" placeholder="Your Qamus username" autocomplete="off" spellcheck="false">
        <button type="submit" class="btn sm primary">Connect</button>
      </form>
      <div class="sync-meta">Enter the same username you use on alqamus.pages.dev to share saved words &amp; reviews.</div>`;
    const form = $('#sync-form');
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
$('#open-settings').onclick = () => { const pop = $('#settings'); pop.hidden = !pop.hidden; if (!pop.hidden) renderSyncUI(); };
$$('#settings .seg[data-setting] button').forEach(b => b.onclick = () => {
  db.settings[b.closest('.seg').dataset.setting] = b.dataset.v;
  applySettings(); persist();
});
$$('#settings .seg[data-learn-setting="study"] button').forEach(b => b.onclick = () => {
  if ((b.dataset.v === 'on') !== getStudyMode()) toggleStudyMode();
});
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
  toast(b.dataset.v === 'fsrs' ? 'Scheduler: FSRS-5' : 'Scheduler: classic SM-2');
});
$$('#settings .seg[data-srs-setting="retention"] button').forEach(b => b.onclick = () => {
  setSrsPrefs({ retention: +b.dataset.v });
  applySettings();
  if (route().name === 'review') renderReview();
  toast(`Target retention: ${Math.round(+b.dataset.v * 100)}%`);
});
$$('#settings .seg[data-dict-setting="lisan"] button').forEach(b => b.onclick = () => {
  const on = b.dataset.v === 'on';
  setArDictEnabled('lisan', on);
  applySettings();
  toast(on ? 'Lisān al-ʿArab turned on' : 'Lisān al-ʿArab turned off');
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
  if (e.target?.id === 'study-root-inp' && cur?.studyState) cur.studyState.rootInput = e.target.value;
});
$('#insp').addEventListener('keydown', e => {
  if (e.target?.id === 'study-root-inp') {
    if (e.key === 'Enter') {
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
  if (typing || !$('#palette').hidden) return;
  if (e.key === 'Enter' && e.target.matches?.('[data-go]')) { e.preventDefault(); go(e.target.dataset.go); return; }
  if (e.key === 'Escape') {
    if ($('#scan-lightbox')) { $('#scan-lightbox').remove(); return; }
    if (!$('#settings').hidden) { $('#settings').hidden = true; return; }
    if (desk.classList.contains('insp-open') || desk.classList.contains('side-open') || desk.classList.contains('book-insp-open')) { desk.classList.remove('side-open'); closeInspector(); return; }
    if (route().name === 'entry') { history.back(); return; }
  }
  if (e.key === '/') { e.preventDefault(); openPalette(); return; }
  const r = route().name;
  if ((r === 'text' || r === 'book') && tokens.length && !e.metaKey && !e.ctrlKey && !e.altKey) {
    // RTL: left moves forward through the text, right moves back
    if (e.key === ' ' && cur?.scaffold?.gated) {
      e.preventDefault();
      resolveGate(false);
    } else if (e.key === ' ' && studyLayered()) {
      e.preventDefault();
      studyAdvance(cur.studyStep === 1 ? 'form' : 'meaning');
    } else if (e.key === 'ArrowLeft') { e.preventDefault(); selectToken(Math.min(tokens.length - 1, selIndex + 1), { scroll: true, stepped: true }); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); selectToken(Math.max(0, selIndex < 0 ? 0 : selIndex - 1), { scroll: true, stepped: true }); }
    else if (e.key === 'Enter' && cur && !cur.loading) { e.preventDefault(); go('#/entry/' + encodeURIComponent(cur.q)); }
    else if (e.key.toLowerCase() === 's') { const target = primarySaveTarget(); if (target) { e.preventDefault(); saveAnswer(target); } }
  }
  if (r === 'book' && curBook && !e.metaKey && !e.ctrlKey && !e.altKey) {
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
    else if (/^[1-4]$/.test(e.key)) grade(+e.key);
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
      toast('Page verified with Gemma 4 (cached)');
    }
  },
  onBookPageVerifyError(bookId, page, msg) {
    if (curBook && curBook.book.id === bookId && curBook.page === page) {
      curBook.verifying = false;
      const vBtn = $('#pdf-verify-btn');
      if (vBtn) { vBtn.disabled = false; vBtn.innerHTML = `${ICON.sparkle}<span class="lbl">Verify Page</span>`; }
    }
    toast('Verification failed: ' + (msg || 'Unknown error'));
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
