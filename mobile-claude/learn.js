// Qamus Independence & Active-Learning Engine
// Zero-latency (<1 ms) local learning layer over engine.js + user history/cards.
// Powers:
//   1. Word Profile Classification (Multi-sense / Structural / Core / Uncommon / Sticky)
//   2. Progressive Hints & "You Should Know This" Recall Gate (anti-crutch scaffolding)
//   3. Root-Family Mastery Map (known siblings + Form I–X pattern deductions)
//   4. Page Independence Score & Page Recall Strip
//
// Counting rules (what makes a word "sticky" or gated):
//   - Only clicks count as lookups. Stepping through a text with the arrow keys never does.
//   - A lookup is counted once per page per day, so re-clicking a word on the same page is not "another" lookup.
//   - A word becomes sticky after lookups on 3 separate page/day occasions without being recalled.
//   - Function words (particles) are never gated or marked sticky.
//   - A word is gated at most once per day.
//
// Storage: localStorage (per-origin cache) and, inside the Mac app, ~/Library/Application Support/Qamus/learn.json
// (written through the native bridge, read back via GET /api/learn), so it survives a local-server port change.

import { state, norm, VERB_PATTERNS, shortGloss, plain, analyze, stripHead, rootLabel } from '../engine.js';
import { scheduleReview, formatInterval } from '../fsrs.js';
import {
  PATTERNS, VERB_FORM_PATTERNS, patternById, patternOf, vocalizeWithPattern, similarPatterns, isSoundTriliteral,
} from './patterns.js';
import {
  rootType, ROOT_TYPE_META, featuresFor, BUCKETS, bucketsFor, featuresComplete, resolveRootLetters, chooseRootLetters,
  describeFeatures, makeSarfDistractors, makeTashkilDistractors, displayRootLetters, formFromLemma, normalizeRootLetters,
  bucketMarkedness,
} from './sarf.js';

const LEARN_KEY = 'qamus.learn.v2';
const LEGACY_KEY = 'qamus.learn.v1';
const VERSION = 2;
const MAX_WORDS = 1500;
const MAX_SESSIONS = 60;
const MAX_HITS = 30;
const MAX_ENCOUNTERS = 2000;
const MAX_FLAGGED = 200;
const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;

const PREPS = new Set(['في', 'على', 'عن', 'الى', 'إلى', 'من', 'ب', 'ل', 'مع']);
const FORM_ROMAN_RE = /\bForm\s+(XI|IX|X|IV|V?I{1,3})\b/i;
const DIAC_RE = /[ؐ-ًؚ-ٰٟـ]/g;

const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export const hitKey = (pageKey, t = Date.now()) => `${pageKey || 'lookup'}|${dayKey(t)}`;

function emptyDb() {
  return {
    v: VERSION, words: {}, roots: {}, sessions: [], encounters: [], skills: {}, flaggedLog: [],
    probes: {}, attribV: 0, coverageLog: [], goalLog: [], decodeSeen: [], decodeLog: [], decodeStats: { byType: {}, byForm: {} }, milestones: {}, seen: {}, readPages: {}, lastRead: null,
    settings: { scaffold: 'smart', studyMode: false, weeklyGoal: { on: true, size: 5 } },
  };
}

function sanitize(raw) {
  const db = emptyDb();
  if (!raw || typeof raw !== 'object') return db;
  db.words = raw.words && typeof raw.words === 'object' ? raw.words : {};
  db.roots = raw.roots && typeof raw.roots === 'object' ? raw.roots : {};
  db.sessions = Array.isArray(raw.sessions) ? raw.sessions.filter(s => s && s.basis === 'uniq') : [];
  db.encounters = Array.isArray(raw.encounters) ? raw.encounters.filter(e => e && e.word).slice(-MAX_ENCOUNTERS).map(e => {
    let next = { ...e };
    if (next.rootLetters) {
      const cleanLetters = normalizeRootLetters(next.rootLetters);
      const cleanRoot = compactRoot(cleanLetters);
      const cleanType = rootType(cleanLetters);
      if (cleanLetters !== next.rootLetters || cleanRoot !== next.root || cleanType !== next.rootType) {
        next.rootLetters = cleanLetters;
        next.root = cleanRoot;
        next.rootType = cleanType;
        if (next.feats) next.buckets = bucketsFor(next.feats, next.rootType);
      }
    }
    if (next.feats) next.buckets = bucketsFor(next.feats, next.rootType);
    const lemma = next.rawParse?.stem?.[4] || '';
    if (next.feats?.form === 'IV' && /^\u0671/.test(lemma)) {
      const fixedForm = formFromLemma(lemma);
      if (fixedForm && fixedForm !== 'IV') {
        const nextFeats = { ...next.feats, form: fixedForm };
        next.feats = nextFeats;
        next.buckets = bucketsFor(nextFeats, next.rootType);
      }
    }
    return next;
  }) : [];
  db.skills = raw.skills && typeof raw.skills === 'object' ? raw.skills : {};
  db.flaggedLog = Array.isArray(raw.flaggedLog) ? raw.flaggedLog.slice(-MAX_FLAGGED) : [];
  db.settings.scaffold = ['smart', 'always', 'off'].includes(raw.settings?.scaffold) ? raw.settings.scaffold : 'smart';
  db.settings.studyMode = !!raw.settings?.studyMode;
  const wg = raw.settings?.weeklyGoal;
  db.settings.weeklyGoal = { on: wg?.on !== false, size: [3, 5, 7].includes(wg?.size) ? wg.size : 5 };
  db.probes = raw.probes && typeof raw.probes === 'object' ? raw.probes : {};
  db.attribV = raw.attribV || 0;
  db.coverageLog = Array.isArray(raw.coverageLog) ? raw.coverageLog.slice(-120) : [];
  db.goalLog = Array.isArray(raw.goalLog) ? raw.goalLog.filter(Number.isFinite).slice(-200) : [];
  db.decodeSeen = Array.isArray(raw.decodeSeen) ? raw.decodeSeen.slice(-800) : [];
  db.decodeLog = Array.isArray(raw.decodeLog) ? raw.decodeLog.filter(Boolean).slice(-120) : [];
  db.decodeStats = {
    byType: raw.decodeStats?.byType && typeof raw.decodeStats.byType === 'object' ? { ...raw.decodeStats.byType } : {},
    byForm: raw.decodeStats?.byForm && typeof raw.decodeStats.byForm === 'object' ? { ...raw.decodeStats.byForm } : {},
  };
  db.milestones = raw.milestones && typeof raw.milestones === 'object' ? raw.milestones : {};
  db.seen = raw.seen && typeof raw.seen === 'object' ? raw.seen : {};
  db.readPages = raw.readPages && typeof raw.readPages === 'object' ? raw.readPages : {};
  db.lastRead = raw.lastRead || null;
  db.savedAt = raw.savedAt || 0;
  return db;
}

// v1 counted every arrow-key step as a lookup and logged every PDF page flip as a "100% unassisted" session.
// Keep what can be trusted: one hit per page the word was seen on, sticky recomputed, sessions dropped.
function migrateV1(raw) {
  const db = sanitize({ settings: raw.settings });
  for (const [k, w] of Object.entries(raw.words || {})) {
    if (!w) continue;
    const pages = Array.isArray(w.pages) ? w.pages : [];
    const day = dayKey(w.lastAt || Date.now());
    const hits = (pages.length ? pages : ['lookup']).slice(-MAX_HITS).map(p => `${p}|${day}`);
    const rec = { ...w, hits, lookups: hits.length, recalled: w.recalled || 0, forgot: w.forgot || 0 };
    rec.sticky = stickyRule(rec);
    db.words[k] = rec;
  }
  for (const [k, r] of Object.entries(raw.roots || {})) {
    if (r) db.roots[k] = { ...r, lookups: Math.min(r.lookups || 0, (r.seen || []).length || 1) };
  }
  return db;
}

function loadLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(LEARN_KEY) || 'null');
    if (raw) return sanitize(raw);
    const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
    if (legacy) return migrateV1(legacy);
  } catch {}
  return emptyDb();
}

export const learnDb = loadLocal();
let saveTimer = 0;
let nativeSaver = null;

function replaceDb(next) {
  learnDb.v = VERSION;
  learnDb.words = next.words;
  learnDb.roots = next.roots;
  learnDb.sessions = next.sessions;
  learnDb.encounters = next.encounters;
  learnDb.skills = next.skills;
  learnDb.flaggedLog = next.flaggedLog || [];
  learnDb.probes = next.probes || {};
  learnDb.attribV = next.attribV || 0;
  learnDb.coverageLog = next.coverageLog || [];
  learnDb.goalLog = next.goalLog || [];
  learnDb.decodeSeen = next.decodeSeen || [];
  learnDb.decodeLog = next.decodeLog || [];
  learnDb.decodeStats = next.decodeStats || { byType: {}, byForm: {} };
  learnDb.milestones = next.milestones || {};
  learnDb.seen = next.seen || {};
  learnDb.readPages = next.readPages || {};
  learnDb.lastRead = next.lastRead || null;
  learnDb.settings = next.settings;
  learnDb.savedAt = next.savedAt || 0;
}

function flushLearn() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const keys = Object.keys(learnDb.words);
  if (keys.length > MAX_WORDS) {
    keys
      .sort((a, b) => (learnDb.words[a].lastAt || 0) - (learnDb.words[b].lastAt || 0))
      .slice(0, keys.length - MAX_WORDS)
      .forEach(k => delete learnDb.words[k]);
  }
  if (learnDb.sessions.length > MAX_SESSIONS) learnDb.sessions.length = MAX_SESSIONS;
  if (learnDb.encounters.length > MAX_ENCOUNTERS) {
    learnDb.encounters = learnDb.encounters.slice(-MAX_ENCOUNTERS);
  }
  if (learnDb.flaggedLog.length > MAX_FLAGGED) {
    learnDb.flaggedLog = learnDb.flaggedLog.slice(-MAX_FLAGGED);
  }
  if (Array.isArray(learnDb.decodeLog) && learnDb.decodeLog.length > 120) {
    learnDb.decodeLog = learnDb.decodeLog.slice(-120);
  }
  learnDb.savedAt = Date.now();
  const json = JSON.stringify(learnDb);
  try { localStorage.setItem(LEARN_KEY, json); localStorage.removeItem(LEGACY_KEY); } catch {}
  try { nativeSaver?.(json); } catch {}
}

export function persistLearn() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushLearn, 400);
}

/**
 * Inside the Mac app: load the durable copy from the app's file (newest wins) and route saves to it.
 * `fetchJson()` resolves to the parsed file or null; `save(json)` writes it.
 */
export async function attachNativeStore({ fetchJson, save }) {
  nativeSaver = save;
  let remote = null;
  try { remote = await fetchJson(); } catch {}
  if (remote && typeof remote === 'object') {
    const fromFile = remote.v === VERSION ? sanitize(remote) : migrateV1(remote);
    if ((fromFile.savedAt || 0) >= (learnDb.savedAt || 0)) {
      replaceDb(fromFile);
      try { localStorage.setItem(LEARN_KEY, JSON.stringify(learnDb)); } catch {}
      return true;
    }
  }
  // No file yet (or this origin's copy is newer): seed the file from what this origin has.
  if (Object.keys(learnDb.words).length || learnDb.sessions.length || learnDb.encounters.length || Object.keys(learnDb.skills).length) flushLearn();
  return false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { if (saveTimer) flushLearn(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) flushLearn(); });
}

export function getScaffoldMode() {
  return learnDb.settings?.scaffold || 'smart';
}

export function setScaffoldMode(mode) {
  if (!['smart', 'always', 'off'].includes(mode)) return;
  learnDb.settings.scaffold = mode;
  persistLearn();
}

export function getStudyMode() {
  return !!learnDb.settings?.studyMode;
}

export function setStudyMode(on) {
  learnDb.settings.studyMode = !!on;
  persistLearn();
}

export function getWeeklyGoal() {
  const g = learnDb.settings?.weeklyGoal || {};
  return { on: g.on !== false, size: [3, 5, 7].includes(g.size) ? g.size : 5 };
}

export function setWeeklyGoal({ on, size } = {}) {
  const cur = getWeeklyGoal();
  learnDb.settings.weeklyGoal = {
    on: on === undefined ? cur.on : !!on,
    size: [3, 5, 7].includes(size) ? size : cur.size,
  };
  persistLearn();
}

// The app's saved cards, for rules that need them outside a render (what counts as a root you know).
let cardsProvider = () => [];
export function setCardsProvider(fn) {
  if (typeof fn === 'function') cardsProvider = fn;
}

export function compactRoot(r) {
  return norm(String(r || '')).replace(/\s+/g, '');
}

function stickyRule(rec) {
  if (rec.proper) return false;
  return (rec.hits?.length || 0) >= 3 && (rec.recalled || 0) < (rec.forgot || 0) + 2;
}

// ---------- Lookup & Recall Event Tracking ----------
/** Record a real click on a word. Call this only for clicks, not keyboard stepping, and not for particles. */
export function recordWordLookup({ word, headword, rootLetters, pageKey }) {
  const key = norm(word || headword || '');
  if (!key || key.length < 2) return null;
  const now = Date.now();
  const prev = learnDb.words[key] || {
    w: headword || word, root: '', lookups: 0, hits: [], pages: [],
    firstAt: now, lastAt: 0, recalled: 0, forgot: 0, sticky: false,
  };
  prev.hits ||= [];
  prev.pages ||= [];
  const hk = hitKey(pageKey, now);
  const isNewHit = !prev.hits.includes(hk);
  if (isNewHit) {
    prev.hits.push(hk);
    if (prev.hits.length > MAX_HITS) prev.hits = prev.hits.slice(-MAX_HITS);
  }
  prev.lookups = prev.hits.length;
  prev.w = headword || prev.w || word;
  if (rootLetters) prev.root = compactRoot(rootLetters);
  prev.lastAt = now;
  if (pageKey && !prev.pages.includes(pageKey)) {
    prev.pages.push(pageKey);
    if (prev.pages.length > 20) prev.pages = prev.pages.slice(-20);
  }
  prev.sticky = stickyRule(prev);
  learnDb.words[key] = prev;

  if (prev.root) {
    const rk = prev.root;
    const rRec = learnDb.roots[rk] || { letters: rootLetters || rk, lookups: 0, recalled: 0, forgot: 0, lastAt: 0, seen: [] };
    if (isNewHit) rRec.lookups += 1;
    rRec.lastAt = now;
    if (!rRec.seen.includes(key)) {
      rRec.seen.push(key);
      if (rRec.seen.length > 24) rRec.seen = rRec.seen.slice(-24);
    }
    learnDb.roots[rk] = rRec;
  }
  persistLearn();
  return prev;
}

export function recordRecallOutcome({ word, rootLetters, remembered }) {
  const key = norm(word || '');
  if (!key) return null;
  const now = Date.now();
  const rec = learnDb.words[key] || {
    w: word, root: compactRoot(rootLetters || ''), lookups: 0, hits: [], pages: [], firstAt: now, lastAt: now, recalled: 0, forgot: 0, sticky: false,
  };
  if (remembered) rec.recalled = (rec.recalled || 0) + 1;
  else rec.forgot = (rec.forgot || 0) + 1;
  rec.sticky = remembered ? stickyRule(rec) : (stickyRule(rec) || (rec.forgot || 0) >= 2);
  rec.lastRecallAt = now;
  learnDb.words[key] = rec;

  const rk = compactRoot(rootLetters || rec.root);
  if (rk) {
    const rRec = learnDb.roots[rk] || { letters: rootLetters || rk, lookups: 0, recalled: 0, forgot: 0, lastAt: now, seen: [key] };
    if (remembered) rRec.recalled = (rRec.recalled || 0) + 1;
    else rRec.forgot = (rRec.forgot || 0) + 1;
    learnDb.roots[rk] = rRec;
  }
  persistLearn();
  return rec;
}

export function isStickyWord(word) {
  return !!learnDb.words[norm(word || '')]?.sticky;
}

export function getWordStats(word) {
  return learnDb.words[norm(word || '')] || null;
}

// ---------- Pillar 1: Word Profile Classification ----------
export function detectVerbForm(model) {
  if (!model) return null;
  for (const a of (model.answers || [])) {
    const m = String(a.label || '').match(FORM_ROMAN_RE);
    if (m && VERB_PATTERNS[m[1].toUpperCase()]) {
      const roman = m[1].toUpperCase();
      return { roman, ...VERB_PATTERNS[roman] };
    }
  }
  const rid = model.roots?.[0]?.id;
  if (rid && model.query) {
    const forms = state.formsBy.get(rid) || [];
    const qn = norm(model.query);
    for (const f of forms) {
      const roman = f[1];
      if (f[2] && norm(f[2]) === qn && VERB_PATTERNS[roman]) {
        return { roman, ...VERB_PATTERNS[roman] };
      }
    }
  }
  return null;
}

// Preposition or particle + attached pronoun (به، عليه، منها، إليهم…). The dictionary engine sometimes resolves
// these to a one-letter "root" (به -> ب "abbreviation of باب"), so they're caught by shape as well.
const PRON = '(?:ه|ها|هما|هم|هن|ك|كما|كم|كن|ي|نا)';
const PARTICLE_PRONOUN_RE = new RegExp(`^(?:[وف]?)(?:ب|ل|ك|في|على|علي|عن|من|مما|ممن|الي|إلي|الى|مع|لدي|لدى|عند|حتى|إن|ان|أن|لكن|ليت|لعل|كأن)${PRON}$`);

// Demonstratives, relatives and independent pronouns, with an optional و/ف and ك/ب/ل in front (وكذلك، بهذا، فإنه…).
// The engine files these under a "root" (كذلك -> ذ ل ك), so without this they'd be labelled Uncommon vocabulary.
const FUNCTION_WORD_RE = /^[وف]?[كبل]?(?:ذلك|ذاك|ذلكم|تلك|هذا|هذه|هذان|هذين|هاتان|هاتين|هؤلاء|اولئك|أولئك|اولاء|الذي|التي|الذين|اللذان|اللذين|اللتان|اللتين|اللاتي|اللائي|هو|هي|هما|هم|هن|انت|أنت|انتم|أنتم|انا|أنا|نحن|ما|ماذا|من|كذا|هكذا|كيف|اين|أين|متى|حيث|اذ|إذ|اذا|إذا|لما|ثم|بل|او|أو|ام|أم|قد|لقد|لم|لن|لا|ليس|كل|بعض|غير|سوى|عند|بين|قبل|بعد|فوق|تحت|حين|حتى|كان|كانت|ايضا|أيضا|لكن|لكنه|لكنها|انما|إنما)$/;

export function isParticleModel(model, word = '') {
  if (model?.answers?.[0]?.source === 'particle') return true;
  if (model?.sources?.particles?.length > 0 && !model?.roots?.[0]) return true;
  const letters = String(model?.roots?.[0]?.letters || '').replace(/\s+/g, '');
  if (letters && letters.length < 2) return true;
  const w = norm(word || model?.query || '');
  return !!w && (PARTICLE_PRONOUN_RE.test(w) || /^[وف]?(?:منا|عنا|انا|إنا|اننا|إننا|لنا)$/.test(w) || FUNCTION_WORD_RE.test(w));
}

export function isProperWord(word) {
  return !!learnDb.words[norm(word || '')]?.proper;
}

/**
 * How many distinct senses the dictionary gives for THIS word (its lead entry, before the idioms and the next
 * verb form), and how many different prepositions change its meaning. This is about the word, not the root:
 * كتب has many forms, but مكتبة still has one main sense.
 */
function answerForWord(model, word) {
  const answers = model?.answers || [];
  const w = norm(word || model?.word || '');
  if (w) {
    const bare = [w, w.replace(/^ال/, ''), w.replace(/^[وف]?(?:[بلك]?ال|[بلك])/, '')];
    const hit = answers.find(a => a.source !== 'particle' && bare.includes(norm(a.head)));
    if (hit) return hit;
  }
  return answers[0];
}

export function senseProfile(model, word) {
  const a = answerForWord(model, word);
  if (!a) return { senses: 0, preps: 0 };
  const html = String(a.html || a.gloss || '');
  const head = html.split(/<b>\s*[IVX]+\s*<\/b>|│|\|/)[0];
  const text = plain(head).replace(DIAC_RE, '');
  const senses = text.split(';').map(s => s.trim()).filter(s => /[a-z]{3}/i.test(s)).length;
  const preps = new Set();
  for (const m of text.matchAll(/\(([^()]*)\)/g)) {
    for (const tok of m[1].split(/[\s,،]+/)) {
      const t = tok.replace(/ـ/g, '');
      if (PREPS.has(t)) preps.add(t === 'إلى' ? 'الى' : t);
    }
  }
  return { senses, preps: preps.size };
}

export function classifyWordProfile(model, word, cards = []) {
  if (!model || model.kind !== 'roots') return null;
  const r0 = model.roots?.[0] || null;
  const quran = r0?.quran || 0;
  const derivs = r0?.words || 0;
  const forms = r0?.forms || 0;
  const stats = getWordStats(word) || getWordStats(model.word);
  const lookups = stats?.lookups || 0;
  const pageCount = stats?.pages?.length || 0;
  const isSticky = !!stats?.sticky;
  const formInfo = detectVerbForm(model);
  const isParticle = isParticleModel(model, word);
  const { senses, preps } = senseProfile(model, word);

  let tier = 'standard';
  let badge = '';
  let tone = '';
  let guidance = '';

  if (isParticle) {
    tier = 'dynamic';
    badge = 'Structural';
    tone = 'dynamic';
    guidance = 'Function word: learn what it does to the words around it (its عمل), and you will read it everywhere.';
  } else if (preps >= 3 || senses >= 8) {
    tier = 'dynamic';
    badge = 'Multi-sense';
    tone = 'dynamic';
    guidance = preps >= 3
      ? `Its meaning shifts with the preposition after it (${preps} different ones in the dictionary). Read the sentence; don’t memorise one gloss.`
      : `The dictionary gives ${senses} distinct senses. Learn its core idea and let the sentence pick the sense.`;
  } else if (quran >= 15 || pageCount >= 3) {
    tier = 'core';
    badge = 'Core';
    tone = 'core';
    guidance = pageCount >= 3
      ? `You’ve met this on ${pageCount} different pages. It’s part of your reading now: worth knowing cold.`
      : `Common classical root (Qur’an ${quran}×). High payoff to know well.`;
  } else if (quran <= 2 && derivs <= 4 && forms <= 2 && senses <= 2) {
    tier = 'rare';
    badge = 'Uncommon';
    tone = 'rare';
    guidance = 'Uncommon word with one clear meaning. Learn it if it comes up again.';
  }

  const alreadySaved = cards.some(c => norm(c.head) === norm(model.word) || norm(c.w) === norm(word));
  let saveNudge = '';
  if (!alreadySaved && !isParticle && lookups >= 2 && tier !== 'rare') {
    saveNudge = `Looked up ${lookups}×${pageCount >= 2 ? ` across ${pageCount} pages` : ''}. Worth saving to lock it in.`;
  }

  return { tier, badge, tone, guidance, saveNudge, lookups, pageCount, isSticky, isParticle, formInfo, quran, derivs, forms, senses, preps };
}

// ---------- Pillar 3: Root-Family Mastery Map ----------
export function buildRootFamily(model, cards = [], targetWord = '') {
  const r0 = model?.roots?.[0];
  if (!r0) return null;
  const rid = r0.id;
  const rootEntry = state.byId.get(rid);
  if (!rootEntry) return null;

  const compact = compactRoot(r0.letters);
  const knownCards = cards.filter(c => { const cr = compactRoot(c.root || ''); return cr && cr === compact; });
  const knownKeySet = new Set(knownCards.map(c => norm(c.head || c.w)));
  const targetNorm = norm(targetWord || model.word || '');
  const headNorm = norm(model.word || '');

  // Known sibling words: other words from this root you've saved, never the word being looked up itself.
  const knownSiblings = knownCards
    .filter(c => { const n = norm(c.head || c.w); return n !== targetNorm && n !== headNorm && norm(c.w) !== targetNorm; })
    .slice(0, 6)
    .map(c => ({ word: c.head || c.w, gloss: shortGloss(c.gloss || '', 42), mastered: (c.reps || 0) >= 2 }));

  const kids = [rootEntry, ...(state.kids.get(rid) || [])];
  const forms = state.formsBy.get(rid) || [];
  const familyChips = [];
  const seen = new Set();
  for (const e of kids.slice(0, 8)) {
    const n = norm(e[1]);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    familyChips.push({ word: e[1], tr: e[6] || '', isCurrent: n === targetNorm || n === headNorm, isKnown: knownKeySet.has(n) });
  }

  return {
    letters: r0.letters,
    compact,
    quran: r0.quran || 0,
    totalDerivatives: kids.length,
    totalForms: forms.length,
    knownCount: knownCards.length,
    knownSiblings,
    familyChips,
    formInfo: detectVerbForm(model),
  };
}

// ---------- Pillar 2: Progressive Hint & "You Should Know This" Decision Engine ----------
/** Call BEFORE recordWordLookup, so the counts are what you had before this click. */
export function computeScaffoldPlan({ model, word, ctx, cards = [], profile, rootFamily, pageKey }) {
  const mode = getScaffoldMode();
  if (mode === 'off' || !ctx?.sentence || !model || model.kind !== 'roots' || profile?.isParticle) {
    return { gated: false, reason: 'direct' };
  }

  const wNorm = norm(word || '');
  const mNorm = norm(model.word || '');
  const today = startOfDay();
  const savedCard = cards.find(c => norm(c.w) === wNorm || norm(c.head) === mNorm || norm(c.head) === wNorm) || null;
  const stats = getWordStats(word) || getWordStats(model.word);
  // Already tested on this word today: don't quiz again until tomorrow.
  if (stats?.lastRecallAt && stats.lastRecallAt >= today) return { gated: false, reason: 'tested-today' };
  if (stats?.proper) return { gated: false, reason: 'proper-noun' };

  const here = hitKey(pageKey);
  const priorElsewhere = (stats?.hits || []).filter(k => k !== here).length;
  const isSticky = !!stats?.sticky;
  const savedBeforeToday = !!savedCard && (savedCard.created || 0) < today;

  const formInfo = profile?.formInfo || rootFamily?.formInfo || null;
  const knownSibs = rootFamily?.knownSiblings || [];
  const rootLetters = model.roots?.[0]?.letters || '';
  const parse0 = model.parses?.[0] || null;
  const leadLabel = model.answers?.[0]?.label || '';

  // Case A: "You should know this": saved before today, sticky, or looked up on 2+ other pages/days.
  if (savedBeforeToday || isSticky || priorElsewhere >= 2) {
    const bits = [];
    if (savedCard) {
      const days = Math.max(0, Math.floor((Date.now() - (savedCard.created || Date.now())) / 86400000));
      bits.push(savedCard.reps >= 2 ? `in your vocabulary (${savedCard.reps} reviews)` : `saved ${days}d ago`);
    }
    if (priorElsewhere >= 1) bits.push(`looked up ${priorElsewhere}× before`);
    if (isSticky && !bits.length) bits.push('a word you keep looking up');
    return {
      gated: true,
      kind: 'should_know',
      title: savedCard?.reps >= 2 ? 'You know this one' : 'You’ve seen this before',
      subtitle: `${bits.join(' · ')}. Try recalling it before peeking.`,
      rootLetters, formInfo, knownSibs, parse0, leadLabel,
      savedCardId: savedCard?.id || null,
      hintLevel: 0,
    };
  }

  // Case B: "Deduce from your known root": not uncommon, and you've saved another word from the same root.
  const hasKnownKin = knownSibs.length > 0;
  const isDeducible = (hasKnownKin && profile?.tier !== 'rare') || (mode === 'always' && !!rootLetters && profile?.tier !== 'rare');
  if (isDeducible) {
    const kinStr = knownSibs.slice(0, 2).map(s => `${s.word}${s.gloss ? ` (${s.gloss})` : ''}`).join(' · ');
    const formStr = formInfo ? `Form ${formInfo.roman} (${formInfo.wazn} · ${formInfo.sense})` : '';
    return {
      gated: true,
      kind: 'deduce_root',
      title: hasKnownKin ? 'Work it out from a word you know' : 'Try deducing before peeking',
      subtitle: hasKnownKin
        ? `You already know ${kinStr}${formStr ? ` + ${formStr}` : ''}.`
        : `${formStr || 'Use the root and the sentence'} to guess the sense first.`,
      rootLetters, formInfo, knownSibs, parse0, leadLabel,
      savedCardId: null,
      hintLevel: 1,
    };
  }

  return { gated: false, reason: 'direct' };
}

// ---------- Pillar 4: Page Independence Score & Page Recall ----------
// Score = share of the page's distinct words you read without clicking. Only clicks count.
export function computePageIndependence({ uniqueWords, tappedUniqueCount }) {
  const total = Math.max(1, uniqueWords || 0);
  const taps = Math.max(0, Math.min(total, tappedUniqueCount || 0));
  return { total, taps, pct: Math.round(((total - taps) / total) * 100) };
}

export function pageTapped(pageKey) {
  return learnDb.sessions.find(s => s.pageKey === pageKey)?.tapped || [];
}

/** Record a click on a page. The page enters the average only once you've looked something up on it. */
export function recordPageTap({ pageKey, title, uniqueWords, wordNorm }) {
  if (!pageKey || !wordNorm || (uniqueWords || 0) < 10) return null;
  const idx = learnDb.sessions.findIndex(s => s.pageKey === pageKey);
  const prev = idx >= 0 ? learnDb.sessions[idx] : null;
  const tapped = prev?.tapped ? [...prev.tapped] : [];
  if (!tapped.includes(wordNorm)) tapped.push(wordNorm);
  const { pct } = computePageIndependence({ uniqueWords, tappedUniqueCount: tapped.length });
  const rec = { basis: 'uniq', pageKey, title: String(title || '').slice(0, 60), uniqueWords, taps: tapped.length, tapped: tapped.slice(0, 400), pct, at: Date.now() };
  if (idx >= 0) learnDb.sessions.splice(idx, 1);
  learnDb.sessions.unshift(rec);
  if (learnDb.sessions.length > MAX_SESSIONS) learnDb.sessions.length = MAX_SESSIONS;
  persistLearn();
  return rec;
}

export function independenceSummary(cards = []) {
  const all = learnDb.sessions.filter(s => s.basis === 'uniq');
  const recent = all.slice(0, 12);
  const avgPct = recent.length ? Math.round(recent.reduce((a, s) => a + (s.pct || 0), 0) / recent.length) : null;
  let delta = null;
  if (all.length >= 4) {
    const half = Math.min(5, Math.floor(all.length / 2));
    const newer = all.slice(0, half).reduce((a, s) => a + s.pct, 0) / half;
    const older = all.slice(half, half * 2).reduce((a, s) => a + s.pct, 0) / half;
    delta = Math.round(newer - older);
  }
  const stickyWords = Object.values(learnDb.words)
    .filter(w => w.sticky)
    .sort((a, b) => (b.lookups || 0) - (a.lookups || 0));
  const unlockedRoots = new Set(cards.map(c => compactRoot(c.root || '')).filter(Boolean)).size;
  return { avgPct, delta, sessionsCount: all.length, stickyWords, unlockedRoots };
}

/** The 3 highest-leverage words clicked on this page (Sticky > Multi-sense > Core; Uncommon last). */
export function selectPageRecallItems(tappedLog = [], maxItems = 3) {
  const byNorm = new Map();
  for (const item of tappedLog) {
    const k = norm(item.word || '');
    if (!k || !item.gloss) continue;
    byNorm.set(k, item);
  }
  const scored = [...byNorm.values()].map(item => {
    let sc = 0;
    if (item.isSticky) sc += 10;
    if (item.tier === 'dynamic') sc += 6;
    else if (item.tier === 'core') sc += 5;
    else if (item.tier === 'standard') sc += 3;
    else if (item.tier === 'rare') sc += 1;
    if ((item.lookups || 0) >= 2) sc += 3;
    if (item.contextual) sc += 1;
    return { ...item, _sc: sc };
  });
  scored.sort((a, b) => b._sc - a._sc);
  return scored.slice(0, maxItems);
}

/** A gate was opened without a test result (e.g. revealing a root deduction): don't ask again today. */
export function markGateSeen(word) {
  const key = norm(word || '');
  const rec = key && learnDb.words[key];
  if (!rec) {
    if (key) learnDb.words[key] = { w: word, root: '', lookups: 0, hits: [], pages: [], firstAt: Date.now(), lastAt: Date.now(), recalled: 0, forgot: 0, sticky: false, lastRecallAt: Date.now() };
  } else {
    rec.lastRecallAt = Date.now();
  }
  persistLearn();
}

/** The model tagged this word as a name: never quiz on it or mark it sticky. */
export function markProperNoun(word) {
  const key = norm(word || '');
  if (!key) return;
  const rec = learnDb.words[key] || { w: word, root: '', lookups: 0, hits: [], pages: [], firstAt: Date.now(), lastAt: Date.now(), recalled: 0, forgot: 0 };
  rec.proper = true;
  rec.sticky = false;
  learnDb.words[key] = rec;
  persistLearn();
}

// ---------- Diagnostic Encounters, SM-2 Skills & Learn Session Builder ----------

function trimSentence(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 220);
}

function unvoweledText(s) {
  return String(s || '').replace(DIAC_RE, '');
}

// Hans Wehr glosses start with transliteration and plural notes ("ṭaliba, ṭilba desire, wish"). Quiz options must all
// look alike, or the one clean phrase gives the answer away: keep plain English words only, first sense, ≤ maxWords.
const TRANSLIT_RE = /[āīūēōḥḍṣṭẓġḡšḏṯḵḳẖčʿʾ‘ʼ\u0600-\u06FF]/i;
const TRANSLIT_WORD_RE = /[āīūēōḥḍṣṭẓġḡšḏṯḵḳẖčʿʾ‘ʼ’'\u0600-\u06FF]/i;
// First Latin letters a Hans Wehr transliteration can start with, per Arabic first letter (diacritics stripped).
const TRANSLIT_FIRST = {
  'ا': 'aiu', 'أ': 'aiu', 'إ': 'i', 'آ': 'a', 'ء': 'aiu', 'ب': 'b', 'ت': 't', 'ث': 't', 'ج': 'gj', 'ح': 'h', 'خ': 'kh',
  'د': 'd', 'ذ': 'd', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 's', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'aiu',
  'غ': 'g', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'wu', 'ي': 'yi',
};
const ROMAN_TOKEN_RE = /^(?:II|III|IV|V|VI|VII|VIII|IX|X)$/;
const asciiFold = w => w.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[‘’'ʿʾ`]/g, '');

function normalizeDictText(raw, { rootEntry = false, translit = '' } = {}) {
  let src = String(raw || '');
  if (rootEntry) {
    const formTags = [...src.matchAll(/<b>\s*(?:II|III|IV|V|VI|VII|VIII|IX|X)\s*<\/b>/g)];
    for (const m of formTags) {
      if (m.index > 0 && hasValidEnglishBefore(src.slice(0, m.index), translit)) {
        src = src.slice(0, m.index);
        break;
      }
    }
  }
  return plain(src)
    .split('│')[0]
    .replace(/--\s*/g, '; ')
    .replace(/\([^)]*\bpl\.[^)]*\)/gi, '; ')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[(\[][^)\]]*$/g, ' ')
    .replace(/\bo\.\s*s\.?(?=\s|$|[.,;:])/gi, 'oneself')
    .replace(/\bs\.\s*o(?:\.(?:[’'][so])?|[’'][so])?(?=\s|$|[.,;:])/gi, m => /[’']/.test(m) ? 'someone’s' : 'someone')
    .replace(/\bs[.;]\s*th(?:\.(?:[’']s)?)?(?=\s|$|[.,;:])/gi, m => /[’']/.test(m) ? 'something’s' : 'something')
    .replace(/(^|\s)O\s+(?=[a-z\u0600-\u06FF])/g, '$1')
    .replace(/\s+([,;.])/g, '$1');
}

function hasValidEnglishBefore(slice, translit) {
  const clean = normalizeDictText(slice, { rootEntry: false, translit });
  return parseDictClauses(clean, translit, 1, 6).length > 0;
}

function isBadSenseClause(clause) {
  const c = String(clause || '').trim();
  if ((c.length < 3 && !/^(?:ax|ox)$/i.test(c)) || !/[a-z]{2}/i.test(c)) return true;
  if (/^(?:=|do\.?$|ditto\b|see\b|cf\.?\b|var\.?\b|pass\.?\b)/i.test(c)) return true;
  if (/\s*=\s*(?:I|II|III|IV|V|VI|VII|VIII|IX|X|[a-z]+)$/.test(c)) return true;
  if (/^[a-z'‘’-]+(?:\s+[a-z'‘’-]+)?\s*=/.test(c)) return true;
  if (/^(?:al-|el-)[a-z-]+(?:\s+[a-z-]+){0,1}$/i.test(c)) return true;
  return false;
}

export function cleanGloss(g, maxWords = 6, { keepTranslit = false, head = '' } = {}) {
  // Drop (…) and […] notes, including one a truncated gloss left open ("(هـ s.th., esp. the Koran"); stop at │.
  let t = plain(String(g || '')).split('│')[0].replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[(\[][^)\]]*$/, ' ');
  const words = t.split(/\s+/).filter(Boolean);
  // A plain-ASCII headword transliteration ("qadam pl. …", "madrasa pl. …") is followed by "pl." or Arabic.
  if (!keepTranslit && words.length > 1 && (/^pl\.?$/i.test(words[1]) || /[؀-ۿ]/.test(words[1]))) words.shift();
  // Hans Wehr glosses open with "[Form] transliteration [vowel class]": "II tamadhaba to follow", "dahaba a to go".
  if (!keepTranslit && head) {
    const first = TRANSLIT_FIRST[String(head).replace(DIAC_RE, '')[0]] || '';
    let dropped = false;
    let afterRoman = false;
    const isTranslitToken = w => /^[a-z‘’'ʿʾ`āīūḍḥṣṭẓġšḏṯ-]+$/i.test(w);
    while (words.length > 1) {
      const w0 = words[0].replace(/[.,;:]+$/, '');
      if (ROMAN_TOKEN_RE.test(w0)) { words.shift(); afterRoman = true; continue; }
      if (/[\u0600-\u06FF]/.test(w0)) { words.shift(); continue; }
      // "II tamadhaba to follow": a Form numeral is always followed by that form's transliteration.
      if (afterRoman && isTranslitToken(w0) && !/^to$/i.test(w0)) { words.shift(); afterRoman = false; dropped = true; continue; }
      if (!dropped && first && isTranslitToken(w0) && first.includes(asciiFold(w0)[0]?.toLowerCase())) {
        words.shift(); dropped = true; continue;
      }
      if (dropped && /^[aiu]$/.test(w0)) { words.shift(); continue; }
      // "maut and mauta death": a second transliteration joined by and/or.
      if (dropped && /^(and|or)$/i.test(w0) && words.length > 2) {
        words.shift();
        while (words.length > 1 && /[\u0600-\u06FF]/.test(words[0])) words.shift();
        if (words.length > 1 && isTranslitToken(words[0].replace(/[.,;:]+$/, ''))) words.shift();
        continue;
      }
      break;
    }
  }
  // Drop the leading transliteration / plural block, then any stray transliterated or Arabic tokens.
  const kept = [];
  let skipPlural = 0;
  for (const w of words) {
    const bare = w.replace(/[.,;:]+$/, '');
    // "pl. كتب kutub": the plural's transliteration can be plain ASCII, so skip the token after it.
    if (/^pl$/i.test(bare)) { skipPlural = 1; continue; }
    if (skipPlural && !/[؀-ۿ]/.test(bare)) { skipPlural = 0; if (/;$/.test(w) && kept.length) break; continue; }
    if (keepTranslit && !/[؀-ۿ]/.test(bare)) { kept.push(w); if (/;$/.test(w)) break; continue; }
    // Also skip Hans Wehr's imperfect-vowel class letter (qara’a "a") before the first real word.
    if (!bare || TRANSLIT_RE.test(bare) || /^-/.test(bare) || /^\d+$/.test(bare) || /^(pl|coll|n\.un|f|m|dual|s\.o|s\.th|esp|also)\.?$/i.test(bare)
      || (!kept.length && (/^[aiu]$/.test(bare) || /^(and|or)$/i.test(bare)))) {
      if (/;$/.test(w) && kept.length) break;
      continue;
    }
    kept.push(w);
    if (/;$/.test(w)) break;
  }
  t = kept.join(' ').split(';')[0].replace(/^[\s,.:]+|[\s,.:;]+$/g, '');
  const parts = t.split(/\s+/).filter(Boolean);
  const out = parts.slice(0, maxWords).join(' ').replace(/[\s,]*(?:\b(?:II|III|IV|V|VI|VII|VIII|IX|X)\b)?…?$/, '').replace(/,$/, '')
    .replace(/(?:[\s,]+(?:the|of|to|a|an|or|and|for|with|in|on|be))+$/i, '').replace(/,$/, '');
  // Same case for every option: lower-case the first letter unless it starts a proper noun or acronym.
  return /^[A-Z][a-z]/.test(out) && !/^(Allah|God|Koran|Qur|Prophet|Islam)/.test(out) ? out[0].toLowerCase() + out.slice(1) : out;
}

function shuffleChoices(arr) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Encounter feature schema. Encounters recorded before v2 took person/number/clitics from Buckwalter parse #0 (not
// the reading in the sentence) and roots from the dictionary's lead hit; they are re-derived before any drill.
const FEATS_VERSION = 2;

// ---- Matching Gemma's reading to a Buckwalter parse -------------------------------------------------------------
// Letters split into [base, marks]; hamza seats, wasla and alif maqṣūra folded so spelling variants still line up.
function vocalClusters(s) {
  const out = [];
  for (const ch of String(s || '')) {
    if (/[ً-ْٰ]/.test(ch)) { if (out.length) out[out.length - 1].m += ch; }
    else if (/[ء-يٱ]/.test(ch)) out.push({ b: ch, m: '' });
  }
  return out;
}
const foldBase = c => c.replace(/[أإآٱءؤئ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const vowelOf = m => (m.match(/[ً-ِْ]/) || [''])[0];

/** -1 if the two vocalizations contradict each other (different letters, or both mark a letter differently). */
function vocalAgreement(parseVoc, gemmaVoc) {
  const P = vocalClusters(parseVoc);
  const G = vocalClusters(gemmaVoc);
  if (!P.length || P.length !== G.length) return -1;
  let score = 0;
  for (let i = 0; i < P.length; i++) {
    if (foldBase(P[i].b) !== foldBase(G[i].b)) return -1;
    const pv = vowelOf(P[i].m);
    const gv = vowelOf(G[i].m);
    // Buckwalter writes every proclitic لـ with kasra; after فَ / وَ the command lām is لْ (فَلْيَكْتُبْ).
    const lamAmr = i <= 1 && P[i].b === 'ل' && pv === '\u0650' && gv === '\u0652';
    if (pv && gv && !lamAmr) { if (pv !== gv) return -1; score += 1; }
    const ps = P[i].m.includes('ّ');
    const gs = G[i].m.includes('ّ');
    if (ps && gs) score += 1;
    else if (ps !== gs && (G[i].m || '').length && (P[i].m || '').length) return -1;
  }
  return score;
}

const parseVocal = p => `${p?.pre?.[0] || ''}${p?.stem?.[0] || ''}${p?.suf?.[0] || ''}`;

function parseRootLetters(p) {
  let r = '';
  try { r = rootLabel(p.stem); } catch { r = ''; }
  return resolveRootLetters(r, p?.stem?.[4] || '');
}

/** Does the parse's category agree with Gemma's part-of-speech label? */
function parseFitsLabel(p, analysis) {
  if (!analysis) return true;
  const cat = String(p?.stem?.[1] || '');
  const en = String(analysis.partOfSpeech || '').toLowerCase();
  const ar = String(analysis.arabicTag || '');
  const isVerb = (/\bverb\b/.test(en) && !/verbal noun/.test(en)) || (/فعل/.test(ar) && !/مصدر|اسم/.test(ar));
  const isNoun = !isVerb && (/\bnoun\b|participle|adjective|proper/.test(en) || /اسم|مصدر|صفة/.test(ar));
  if (isVerb) {
    if (!/^(PV|IV|CV)/.test(cat)) return false;
    if (/imperative/.test(en) && !/^CV/.test(cat)) return false;
    if (/\bpast\b/.test(en) && !/^PV/.test(cat)) return false;
    if (/present|imperfect/.test(en) && !/^IV/.test(cat)) return false;
    if (/passive/.test(en) !== /_Pass/.test(cat) && /passive|active/.test(en)) return false;
  }
  if (isNoun && /^(PV|IV|CV)/.test(cat)) return false;
  return true;
}

/**
 * The Buckwalter parses consistent with the reading Gemma gave for this word in this sentence. When several remain
 * (Gemma's vowels don't decide), features they disagree on are left out of the drill.
 */
function parsesForReading(word, vocalized, analysis) {
  if (!state.M) return [];
  let parses = [];
  try { parses = analyze(String(word || '').replace(DIAC_RE, '')) || []; } catch { parses = []; }
  const scored = [];
  for (const p of parses.slice(0, 24)) {
    if (!parseFitsLabel(p, analysis)) continue;
    const sc = vocalized ? vocalAgreement(parseVocal(p), vocalized) : 0;
    if (sc < 0) continue;
    scored.push({ p, sc });
  }
  if (!scored.length) return [];
  const best = Math.max(...scored.map(x => x.sc));
  return scored.filter(x => x.sc === best).map(x => ({ ...x.p, root: parseRootLetters(x.p) }));
}

const FEAT_KEYS = ['tense', 'voice', 'person', 'number', 'gender', 'form'];

/** Features for an encounter from the parses that fit Gemma's reading; disagreeing fields become null. */
function featuresForReading(word, vocalized, analysis) {
  const cands = parsesForReading(word, vocalized, analysis);
  const voc = vocalized || word;
  if (!cands.length) return { feats: featuresFor(null, analysis, voc), parse: null, homographs: [] };
  const all = cands.map(p => featuresFor(p, analysis, voc));
  const feats = { ...all[0] };
  for (const k of FEAT_KEYS) if (all.some(f => f[k] !== feats[k])) feats[k] = null;
  if (all.some(f => (f.attachedPronoun || null) !== (feats.attachedPronoun || null))) feats.attachedPronoun = null;
  if (all.some(f => (f.proclitics || []).join('+') !== (feats.proclitics || []).join('+'))) feats.proclitics = [];
  // Other readings with the same vowels (any parse Gemma's vowels don't rule out) can't be wrong answers.
  const homographs = [];
  let parses = [];
  try { parses = analyze(String(word || '').replace(DIAC_RE, '')) || []; } catch { parses = []; }
  for (const p of parses.slice(0, 24)) {
    if (vocalized && vocalAgreement(parseVocal(p), vocalized) < 0) continue;
    const f = featuresFor(p, null, voc);
    if (f.tense === feats.tense) homographs.push({ person: f.person, number: f.number, gender: f.gender, voice: f.voice });
  }
  return { feats, parse: cands[0], homographs };
}

// ---- Who to blame for a click --------------------------------------------------------------------------------------
// A click means *something* tripped you: the word (its root), its form, an attached particle, or its sense here. The
// root is by far the likeliest culprit when you don't know it yet, so a click only counts as a ṣarf slip once the root
// is familiar AND the form is one that actually exercises a rule (bucketMarkedness > 0).
const KNOWN_ROOT_PAGES = 3;
const ATTRIB_VERSION = 1;
const CLITIC_BUCKETS = new Set(['proclitics', 'attached-pron']);

/**
 * Was this root one you knew at time `t`? Yes if you'd saved a word from it, passed it in Learn, or clicked words
 * from it on 3+ other pages before then.
 */
export function rootKnownAt(root, t = Date.now(), { cards = null, excludePage = '' } = {}) {
  const r = compactRoot(root);
  if (!r || r.length < 2) return false;
  for (const c of cards || cardsProvider() || []) {
    if (compactRoot(c.root || '') === r && (c.created || 0) < t) return true;
  }
  const sk = learnDb.skills[`root:${r}`];
  if (sk && (sk.reps || 0) >= 1 && (sk.last || 0) < t) return true;
  const pages = new Set();
  for (const e of learnDb.encounters || []) {
    if (!e || e.at >= t || e.root !== r || !e.pageKey || e.pageKey === excludePage) continue;
    pages.add(e.pageKey);
    if (pages.size >= KNOWN_ROOT_PAGES) return true;
  }
  // Live clicks also count pages from the lookup log (it predates encounters and has no per-page times).
  if (Date.now() - t < 60000) {
    for (const w of Object.values(learnDb.words || {})) {
      if (w?.root !== r) continue;
      for (const pg of w.pages || []) if (pg && pg !== excludePage) pages.add(pg);
      if (pages.size >= KNOWN_ROOT_PAGES) return true;
    }
  }
  return false;
}

export const isRootKnown = (root, cards = null) => rootKnownAt(root, Date.now() + 1, { cards });

/** The likeliest reason this click happened, unless you said so yourself. */
function inferTrip(enc) {
  if (enc.tripExplicit) return enc.trip;
  if (!enc.rootKnown) return 'word';
  const marked = (enc.buckets || []).filter(b => bucketMarkedness(b, enc.feats, enc.rootType) >= 0.5);
  if (marked.some(b => !CLITIC_BUCKETS.has(b))) return 'form';
  if (marked.length) return 'prefix';
  if (enc.contextNote) return 'meaning';
  return 'word';
}

function refreshAttribution(enc, cards = null) {
  enc.rootKnown = !!enc.knownHeadword || rootKnownAt(enc.root, enc.at, { cards, excludePage: enc.pageKey });
  enc.trip = inferTrip(enc);
  enc.attribV = ATTRIB_VERSION;
}

/** One-time re-score of old clicks under the fairer rules. Nothing is deleted; only `trip` / `rootKnown` change. */
function rescoreAttribution(cards = null) {
  if ((learnDb.attribV || 0) >= ATTRIB_VERSION) return false;
  const list = cards && cards.length ? cards : cardsProvider();
  for (const e of learnDb.encounters || []) {
    if (!e) continue;
    if (e.tripExplicit && !e.tripSource) e.tripSource = 'chip';
    refreshAttribution(e, list);
  }
  learnDb.attribV = ATTRIB_VERSION;
  persistLearn();
  return true;
}

/** Records a rich contextual click encounter for Learn diagnostics (zero extra AI calls). */
export function recordEncounter({
  word, headword, rootLetters = '', rawParse = null, model = null,
  sentence = '', pageKey = '', gate = null, isKnownHeadword = false, parseAmbiguous = false,
}) {
  if (!word) return null;
  const now = Date.now();
  const id = 'enc_' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  // Provisional until Gemma reads the word in its sentence: nothing here is drilled before enrichEncounter runs.
  const parse = rawParse ? { ...rawParse, root: parseRootLetters(rawParse) } : null;
  const cleanLetters = normalizeRootLetters(parse?.root || rootLetters);
  const root = compactRoot(cleanLetters);
  const rType = rootType(cleanLetters);
  const feats = featuresFor(parse, null, word);
  const buckets = bucketsFor(feats, rType);

  const rec = {
    id,
    at: now,
    fv: FEATS_VERSION,
    word: String(word),
    headword: String(headword || word),
    root,
    rootLetters: cleanLetters,
    rootType: rType,
    feats,
    buckets,
    rawParse: parse,
    homographs: [],
    sentence: trimSentence(sentence),
    pageKey: String(pageKey || ''),
    meaningHere: '',
    vocalized: /[ً-ْ]/.test(word) ? String(word) : '',
    contextNote: '',
    trip: 'word',
    tripExplicit: false,
    knownHeadword: !!isKnownHeadword,
    gate: gate || null,
    analyzed: false,
    verified: false,
    parseAmbiguous: !!parseAmbiguous,
    flagged: false,
  };
  refreshAttribution(rec);
  learnDb.encounters.push(rec);
  if (learnDb.encounters.length > MAX_ENCOUNTERS) {
    learnDb.encounters = learnDb.encounters.slice(-MAX_ENCOUNTERS);
  }
  persistLearn();
  return rec.id;
}

/** Updates an encounter when Gemma 4 finishes analyzing it: features come from the reading Gemma chose. */
export function enrichEncounter(encounterId, analysis) {
  if (!encounterId || !analysis || typeof analysis !== 'object' || analysis.error || analysis.partial) return null;
  const enc = learnDb.encounters.find(e => e.id === encounterId);
  if (!enc) return null;

  // The dictionary's lead gloss may belong to another word with the same letters: only keep Gemma's.
  enc.meaningHere = analysis.meaningHere ? String(analysis.meaningHere).slice(0, 140) : '';
  if (analysis.vocalized && analysis.vocalized !== '—') enc.vocalized = String(analysis.vocalized);
  if (analysis.contextNote) enc.contextNote = String(analysis.contextNote).slice(0, 260);

  const { feats, parse, homographs } = featuresForReading(enc.word, enc.vocalized, analysis);
  enc.feats = feats;
  enc.rawParse = parse;
  enc.homographs = homographs;
  enc.proper = !!feats.proper;
  enc.fv = FEATS_VERSION;

  const letters = chooseRootLetters(parse?.root || '', analysis.root || '') || enc.rootLetters;
  const cleanLetters = normalizeRootLetters(letters);
  const cRoot = compactRoot(cleanLetters);
  if (cRoot.length >= 2) {
    enc.rootLetters = cleanLetters;
    enc.root = cRoot;
    enc.rootType = rootType(cleanLetters);
  }
  enc.analyzed = true;
  enc.camelAgreement = analysis.camelAgreement || null;
  enc.morphVerified = !!analysis.morphVerified;
  const posOk = Boolean(String(analysis.partOfSpeech || '').trim() || String(analysis.arabicTag || '').trim());
  const rootLen = (enc.root || '').length;
  enc.verified = analysis.camelAgreement !== 'check'
    && (analysis.morphVerified === true || (Boolean(enc.meaningHere) && rootLen >= 2 && rootLen <= 4 && posOk));

  enc.buckets = bucketsFor(enc.feats, enc.rootType);
  refreshAttribution(enc);
  persistLearn();
  return enc;
}

/** Re-derives pre-v2 encounters (from Gemma's stored vowels) so old, wrongly-featured clicks are fixed, not drilled. */
function upgradeLegacyEncounters() {
  if (!state.M) return;
  let changed = false;
  for (const enc of learnDb.encounters || []) {
    if (!enc || enc.fv >= FEATS_VERSION) continue;
    changed = true;
    enc.fv = FEATS_VERSION;
    // Read by the old pipeline (forced-past imperatives, iʿrāb vowel dropped): keep for root counts and root quizzes
    // (Gemma's meaning in the sentence), never for form or vowel drills.
    enc.legacy = true;
    if (learnDb.words[norm(enc.word)]?.proper) enc.proper = true;
    if (!enc.analyzed || !enc.vocalized || !/[ً-ْ]/.test(enc.vocalized)) {
      enc.analyzed = false;
      enc.verified = false;
      continue;
    }
    // Keep the old verb / noun call (it came from Gemma), re-read everything else from the matching parse.
    const pseudo = enc.feats?.tense === 'noun' ? { partOfSpeech: 'Noun' }
      : ['past', 'present', 'imperative'].includes(enc.feats?.tense)
        ? { partOfSpeech: `Verb · ${enc.feats.tense === 'past' ? 'Past' : enc.feats.tense === 'present' ? 'Present' : 'Imperative'}${enc.feats.voice ? ` ${enc.feats.voice === 'passive' ? 'Passive' : 'Active'}` : ''}` }
        : null;
    const { feats, parse, homographs } = featuresForReading(enc.word, enc.vocalized, pseudo);
    if (!parse) {
      enc.feats = { ...feats, person: null, number: null, gender: null, mood: null, attachedPronoun: null, proclitics: [] };
    } else {
      enc.feats = feats;
    }
    if (enc.proper) enc.feats.proper = true;
    enc.rawParse = parse;
    enc.homographs = homographs;
    const letters = chooseRootLetters(parse?.root || '', enc.rootLetters || '');
    if (letters) {
      enc.rootLetters = normalizeRootLetters(letters);
      enc.root = compactRoot(enc.rootLetters);
      enc.rootType = rootType(enc.rootLetters);
    }
    // A root that is still only a dictionary key (no parse confirmed it) isn't trusted for root drills.
    if (!parse) enc.rootUnconfirmed = true;
    enc.buckets = bucketsFor(enc.feats, enc.rootType);
  }
  if (changed) persistLearn();
}

// The ending has to be written for a "vocalize from the syntax" drill to have an answer: the last letter carries a
// mark, or is a long vowel / alif that takes none.
function endingVocalized(voc) {
  const cs = vocalClusters(voc);
  if (!cs.length) return false;
  const last = cs[cs.length - 1];
  if (/[ً-ْ]/.test(last.m)) return true;
  if (/[اى]/.test(last.b)) return true;
  if (/[وي]/.test(last.b) && cs.length > 1 && /[ُِ]/.test(cs[cs.length - 2].m)) return true;
  return false;
}

/** Strict verification gate: only Gemma-verified readings with complete, current features become quiz cards. */
export function isDrillEligible(enc, kind = 'any') {
  if (!enc || enc.flagged || enc.proper || enc.feats?.proper) return false;
  if ((enc.fv || 0) < FEATS_VERSION) return false;
  if (!enc.analyzed || !enc.verified) return false;
  if (enc.camelAgreement === 'check') return false;
  if (kind === 'root') {
    if (enc.rootUnconfirmed) return false;
    if (!enc.root || enc.root.length < 2 || enc.rootType === 'quadriliteral') return false;
  }
  if (enc.legacy && kind !== 'root') return false;
  if (kind === 'sarf') {
    if (!featuresComplete(enc.feats)) return false;
  }
  if (kind === 'tashkil') {
    if (!enc.vocalized || !/[ً-ْ]/.test(enc.vocalized) || !endingVocalized(enc.vocalized)) return false;
    if (!enc.feats || enc.feats.tense === 'other') return false;
  }
  return true;
}

/** Excludes a bad encounter from all future Learn sessions and logs it for inspection. */
export function unflagEncounter(encounterId) {
  const enc = learnDb.encounters.find(e => e.id === encounterId);
  if (!enc) return false;
  delete enc.flagged;
  const at = learnDb.flaggedLog.findLastIndex(x => x.id === encounterId);
  if (at >= 0) learnDb.flaggedLog.splice(at, 1);
  persistLearn();
  return true;
}
export function flagEncounter(encounterId, reason = 'user-flagged') {
  if (!encounterId) return false;
  const enc = learnDb.encounters.find(e => e.id === encounterId);
  if (!enc) return false;
  enc.flagged = true;
  learnDb.flaggedLog.push({
    id: enc.id,
    at: Date.now(),
    word: enc.word,
    vocalized: enc.vocalized || '',
    root: enc.root || '',
    form: enc.feats?.form || null,
    reason: String(reason || 'user-flagged'),
  });
  if (learnDb.flaggedLog.length > MAX_FLAGGED) {
    learnDb.flaggedLog = learnDb.flaggedLog.slice(-MAX_FLAGGED);
  }
  persistLearn();
  return true;
}

/** `source` is 'chip' (you tapped what tripped you) or 'reveal' (how far you opened the study-mode reveal). */
export function setEncounterTrip(encounterId, trip, source = 'chip') {
  if (!['word', 'prefix', 'form', 'meaning'].includes(trip)) return null;
  const enc = learnDb.encounters.find(e => e.id === encounterId);
  if (!enc) return null;
  // A chip you tapped outranks what the reveal implied.
  if (source === 'reveal' && enc.tripExplicit && enc.tripSource === 'chip') return enc;
  enc.trip = trip;
  enc.tripExplicit = true;
  enc.tripSource = source === 'reveal' ? 'reveal' : 'chip';
  persistLearn();
  return enc;
}

export function getEncounter(encounterId) {
  return encounterId ? learnDb.encounters.find(e => e.id === encounterId) || null : null;
}

/** FSRS-5 scheduler for Learn skills (`root:<r>`, `sarf:<bucket>`, `tashkil:<id>`), kept out of synced cards. */
export function scheduleSkill(skillId, kind, key, grade, dry = false) {
  const now = Date.now();
  const base = learnDb.skills[skillId] || {
    id: skillId, kind, key, reps: 0, ivl: 0, ease: 2.5, due: 0, lapses: 0, last: 0,
  };
  const next = scheduleReview(base, grade, { now, dry });
  const s = { ...base, ...next, ivl: next.interval };
  if (!dry) {
    learnDb.skills[skillId] = s;
    persistLearn();
  }
  return s;
}

export function previewSkillInterval(skillId, kind, key, grade) {
  const next = scheduleSkill(skillId, kind, key, grade, true);
  return formatInterval(next.ivl, grade === 1);
}

function countRootFreqAcrossTexts(texts = []) {
  const counts = new Map();
  if (!state.M || !texts.length) return counts;
  const wordRootCache = new Map();
  for (const t of texts.slice(0, 30)) {
    const words = String(t.body || '').match(/[\u0621-\u065F\u0670]+/g) || [];
    const seenOnText = new Set();
    for (const w of words.slice(0, 600)) {
      const wn = norm(w);
      if (wn.length < 2) continue;
      let rk = wordRootCache.get(wn);
      if (rk === undefined) {
        rk = '';
        try {
          const ps = analyze(w);
          const p0 = ps?.[0];
          const rid = p0?.stem?.[5]?.[0];
          if (rid != null) rk = norm(state.byId.get(rid)?.[1] || '');
          else if (p0?.stem?.[3] >= 0) rk = norm(state.M.roots[p0.stem[3]]?.[0]?.replace(/\(\d\)|\/.*$|-/g, '') || '');
        } catch {}
        wordRootCache.set(wn, rk);
      }
      if (rk && !seenOnText.has(rk)) {
        seenOnText.add(rk);
        counts.set(rk, (counts.get(rk) || 0) + 1);
      }
    }
  }
  return counts;
}

function hwHintForRoot(rk) {
  if (!state.HW) return '';
  const entries = (state.hwNorm.get(rk) || []).filter(e => e[3]);
  const e = entries[0] || (state.hwNorm.get(rk) || [])[0];
  if (!e) return '';
  return `${e[1]}${e[6] ? ` (${e[6]})` : ''}: ${shortGloss(stripHead(e), 140)}`;
}

// A click is a ṣarf slip for a bucket only when it was the form (or, for clitic buckets, the prefix/suffix) that
// tripped you, by your own say-so or because the root was already familiar (see inferTrip).
const sarfTripFits = (e, bucketId) => (CLITIC_BUCKETS.has(bucketId) ? e.trip === 'prefix' || e.trip === 'form' : e.trip === 'form');
const PROBE_PASS_DAYS = 30;

// The same word clicked again in the same sentence is one slip, not two.
function dedupeEncounters(list) {
  const byKey = new Map();
  for (const e of list) {
    const k = `${norm(e.word)}|${(e.sentence || '').slice(0, 60)}`;
    const prev = byKey.get(k);
    if (!prev) byKey.set(k, e);
    else {
      const keep = e.at >= prev.at ? { ...e } : { ...prev };
      keep.tripExplicit = e.tripExplicit || prev.tripExplicit;
      byKey.set(k, keep);
    }
  }
  return [...byKey.values()];
}

export function rankWeakSpots({ texts = [], cards = [], limit = 4 } = {}) {
  const now = Date.now();
  upgradeLegacyEncounters();
  rescoreAttribution(cards);
  const encs = learnDb.encounters || [];

  // 1. Ṣarf bucket ranking (verified, complete, non-flagged encounters only), weighted by how much each click really
  // exercised the bucket's rule. A bucket is "suspected" until a quick probe in Learn confirms or dismisses it.
  const sarfSpots = BUCKETS.map(b => {
    const probe = learnDb.probes?.[b.id] || null;
    let hits = dedupeEncounters(encs.filter(e => (e.buckets || []).includes(b.id) && isDrillEligible(e, 'sarf') && sarfTripFits(e, b.id)))
      .map(e => ({ e, w: bucketMarkedness(b.id, e.feats, e.rootType) }))
      .filter(x => x.w > 0);
    // Passing the probe clears the slate: only slips after it count again.
    if (probe?.status === 'dismissed') hits = hits.filter(x => x.e.at > probe.at);
    if (!hits.length) return null;
    const recentWeek = hits.filter(x => now - x.e.at <= WEEK_MS).length;
    const explicit = hits.filter(x => x.e.tripExplicit).length;
    let score = 0;
    for (const { e, w } of hits) {
      const recency = now - e.at <= WEEK_MS ? 1.5 : 0.7;
      const said = e.tripExplicit ? (e.tripSource === 'reveal' ? 1.5 : 2.0) : 1.0;
      score += recency * said * w;
    }
    const status = probe?.status === 'confirmed' ? 'confirmed' : 'suspected';
    // One plain slip is not a suspicion: wait for real weight, or one you flagged yourself.
    if (status === 'suspected' && score < 1.4 && !explicit) return null;
    return {
      kind: 'sarf',
      id: b.id,
      skillId: `sarf:${b.id}`,
      bucket: b,
      status,
      total: hits.length,
      recentWeek,
      explicit,
      score,
      evidence: status === 'confirmed'
        ? `Confirmed by a check · ${hits.length} slip${hits.length === 1 ? '' : 's'}${recentWeek ? ` (${recentWeek} this week)` : ''}`
        : `${hits.length} possible slip${hits.length === 1 ? '' : 's'} on words whose root you knew`,
      encounters: hits.map(x => x.e).sort((x, y) => y.at - x.at),
    };
  }).filter(Boolean).sort((a, b) => (a.status === b.status ? 0 : a.status === 'confirmed' ? -1 : 1) || b.score - a.score || b.total - a.total);

  // 2. Root ranking (combines click counts, distinct pages, sticky words, and text corpus frequency).
  // Only roots confirmed by a verified reading: the dictionary's lead root for a click can be another word's.
  const textFreq = texts.length ? countRootFreqAcrossTexts(texts) : new Map();
  const byRoot = new Map();

  for (const e of encs) {
    if (!isDrillEligible(e, 'root')) continue;
    let cur = byRoot.get(e.root);
    if (!cur) {
      cur = { root: e.root, letters: e.rootLetters || [...e.root].join(' '), clicks: 0, explicit: 0, recentWeek: 0, pages: new Set(), encounters: [], stickyWords: 0 };
      byRoot.set(e.root, cur);
    }
    cur.clicks += 1;
    if (now - e.at <= WEEK_MS) cur.recentWeek += 1;
    if (e.tripExplicit && (e.trip === 'word' || e.trip === 'meaning')) cur.explicit += 1;
    if (e.pageKey) cur.pages.add(e.pageKey);
    cur.encounters.push(e);
  }

  for (const w of Object.values(learnDb.words || {})) {
    if (!w.root || !w.sticky) continue;
    const cur = byRoot.get(w.root);
    if (cur) cur.stickyWords += 1;
  }

  const rootSpots = [...byRoot.values()].map(r => {
    const pageCount = Math.max(r.pages.size, r.encounters.length ? 1 : 0);
    const inTexts = textFreq.get(r.root) || 0;
    const score = r.clicks * 1.4 + pageCount * 1.8 + r.stickyWords * 2.5 + Math.min(6, inTexts) * 0.8 + r.explicit * 1.2 + (r.recentWeek ? 1 : 0);
    const bits = [`${r.clicks} click${r.clicks === 1 ? '' : 's'}`];
    if (pageCount >= 2) bits.push(`across ${pageCount} pages`);
    if (inTexts >= 2) bits.push(`in ${inTexts} texts`);
    if (r.stickyWords) bits.push(`${r.stickyWords} sticky`);
    return {
      kind: 'root',
      root: r.root,
      letters: displayRootLetters(r.letters),
      skillId: `root:${r.root}`,
      rootType: rootType(r.letters),
      clicks: r.clicks,
      recentWeek: r.recentWeek,
      pageCount,
      inTexts,
      stickyWords: r.stickyWords,
      score,
      hwHint: hwHintForRoot(r.root),
      evidence: bits.join(' · '),
      encounters: [...r.encounters].reverse(),
    };
  }).filter(r => r.clicks >= 2 || r.stickyWords > 0 || r.explicit > 0).sort((a, b) => b.score - a.score || b.clicks - a.clicks);

  return {
    sarfSpots: sarfSpots.slice(0, limit),
    rootSpots: rootSpots.slice(0, limit),
    allSarfSpots: sarfSpots,
    allRootSpots: rootSpots,
  };
}

const ROMAN_FORMS = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
// Skeleton that keeps shadda (عَلَّمَ ≠ عَلِمَ) but drops short vowels and the case ending.
const skeletonKey = w => String(w || '').replace(/[ً-ِْٰـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي');
const bareKey = w => skeletonKey(w).replace(/ّ/g, '');

function buildRootItem(spot) {
  const sightings = [];
  const seenW = new Set();
  for (const e of spot.encounters || []) {
    if (!isDrillEligible(e, 'root')) continue;
    const lemma = e.rawParse?.stem?.[4] || '';
    const k = norm(lemma || e.headword || e.word) + '|' + (e.feats?.form || e.feats?.tense || '');
    if (!k || seenW.has(k)) continue;
    seenW.add(k);
    sightings.push({
      encounterId: e.id,
      word: e.vocalized || e.word,
      headword: e.headword || e.word,
      lemma,
      form: e.feats?.form || null,
      isVerb: ['past', 'present', 'imperative'].includes(e.feats?.tense),
      gloss: e.meaningHere || '',
      sentence: e.sentence || '',
    });
  }

  const derivPool = [];
  const rEntries = state.hwNorm?.get(spot.root) || [];
  const rid = rEntries.find(e => e[3])?.[0] ?? rEntries[0]?.[0];
  const rootE = rid != null ? state.byId.get(rid) : null;
  const rootOwn = rootE ? { word: rootE[1], gloss: shortGloss(stripHead(rootE), 80), form: 'I', kind: 'verb' } : null;
  if (rid != null) {
    for (const kid of (state.kids.get(rid) || []).slice(0, 12)) {
      const g = shortGloss(stripHead(kid), 80);
      if (kid[1] && g) derivPool.push({ word: kid[1], gloss: g, kind: 'noun' });
    }
    for (const f of (state.formsBy.get(rid) || []).slice(0, 8)) {
      const g = f[3] ? shortGloss(f[3], 80) : '';
      if (f[2] && g) derivPool.push({ word: f[2], gloss: g, form: f[1], kind: 'verb' });
    }
  }

  const quizTarget = sightings.find(s => s.sentence && s.gloss) || null;
  let quiz = null;
  if (quizTarget && !(quizTarget.isVerb && !quizTarget.form)) {
    // The right answer is the dictionary sense of the word you met, picked by its verb form (verbs) or its exact
    // spelling (nouns). If that isn't unambiguous, the answer is Gemma's meaning in your sentence.
    let own = null;
    const sameSpelling = [];
    if (quizTarget.isVerb) {
      if (quizTarget.form === 'I') own = rootOwn;
      else if (ROMAN_FORMS.includes(quizTarget.form)) own = derivPool.find(d => d.kind === 'verb' && d.form === quizTarget.form) || null;
    } else {
      const key = bareKey(quizTarget.lemma || quizTarget.headword);
      for (const d of derivPool) if (d.kind === 'noun' && bareKey(d.word) === key) sameSpelling.push(d);
      if (sameSpelling.length === 1) own = sameSpelling[0];
    }
    // The question is what the word means in YOUR sentence, so the answer is Gemma's meaning there. The dictionary
    // sense of the same form is shown on reveal; it is never offered as a wrong answer.
    const bareOpt = x => String(x || '').replace(/^to\s+/i, '').trim();
    const correct = bareOpt(cleanGloss(quizTarget.gloss, 6, { keepTranslit: true }));
    const dictSense = own ? bareOpt(cleanGloss(own.gloss, 8, { head: own.word })) : '';
    const contentWords = x => String(x || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 4 && !/^(that|with|from|into|upon|something|someone)$/.test(w)).map(w => w.slice(0, 5));
    const taken = new Set([...contentWords(correct), ...contentWords(dictSense)]);
    const distractors = [];
    const used = new Set([correct]);
    for (const d of [rootOwn, ...derivPool].filter(Boolean)) {
      if (d === own) continue;
      // Never offer another reading of the same letters as "wrong": it might be the right one here.
      if (sameSpelling.includes(d)) continue;
      if (quizTarget.isVerb && d.kind === 'verb' && d.form === quizTarget.form) continue;
      if (!quizTarget.isVerb && bareKey(d.word) === bareKey(quizTarget.lemma || quizTarget.headword)) continue;
      const g = bareOpt(cleanGloss(d.gloss, 6, { head: d.word }));
      if (!g || used.has(g) || /^[a-z]+ [aiu]\b/.test(g)) continue;
      // A near-synonym of the answer ("call" next to "to call") isn't a fair wrong answer.
      const cw = contentWords(g);
      if (!cw.length || cw.some(w => taken.has(w))) continue;
      used.add(g);
      cw.forEach(w => taken.add(w));
      distractors.push(g);
      if (distractors.length >= 3) break;
    }
    if (correct && distractors.length >= 2) {
      quiz = {
        encounterId: quizTarget.encounterId || null,
        promptWord: quizTarget.word,
        sentence: quizTarget.sentence || '',
        correct,
        meaningHere: quizTarget.gloss || '',
        dictSense,
        choices: shuffleChoices([correct, ...distractors.slice(0, 3)]),
      };
    }
  }

  return {
    type: 'root',
    skillId: spot.skillId,
    skillKey: spot.root,
    root: spot.root,
    letters: spot.letters,
    rootType: spot.rootType,
    rtMeta: ROOT_TYPE_META[spot.rootType] || ROOT_TYPE_META.sound,
    evidence: spot.evidence,
    hwHint: spot.hwHint,
    sightings: sightings.slice(0, 4),
    derivatives: derivPool.slice(0, 6),
    quiz,
  };
}

// Same letters and vowels, different reading: تَكْتُبُ is "she writes" and "you (m.) write"; تَكْتُبَانِ is 3rd f.
// dual and 2nd dual. Neither may be offered as a wrong answer for the other.
function sarfHomographs(e) {
  const f = e.feats || {};
  const out = [...(e.homographs || [])];
  const voc = String(e.vocalized || e.word || '').replace(DIAC_RE, '');
  const taPrefix = f.tense === 'present' && /^(?:[وف]?(?:س|ل)?)ت/.test(voc);
  if (taPrefix && f.number === 'sg' && ((f.person === 3 && f.gender === 'f') || (f.person === 2 && f.gender === 'm'))) {
    out.push({ person: 3, gender: 'f' }, { person: 2, gender: 'm' });
  }
  if (taPrefix && f.number === 'dual') out.push({ person: 3, gender: 'f' }, { person: 2, gender: null });
  return out;
}

function buildSarfItem(spot) {
  const questions = [];
  const seenW = new Set();
  for (const e of spot.encounters || []) {
    if (!isDrillEligible(e, 'sarf') || !e.feats || !e.sentence) continue;
    const wk = norm(e.word) + '|' + e.sentence.slice(0, 30);
    if (seenW.has(wk)) continue;
    seenW.add(wk);
    const correct = describeFeatures(e.feats);
    const dist = makeSarfDistractors(e.feats, { homographs: sarfHomographs(e) });
    if (correct && dist.length >= 2) {
      questions.push({
        encounterId: e.id,
        word: e.vocalized || e.word,
        sentence: e.sentence,
        meaningHere: e.meaningHere || '',
        correct,
        choices: shuffleChoices([correct, ...dist.slice(0, 3)]),
      });
    }
    if (questions.length >= 4) break;
  }
  return {
    type: 'sarf',
    skillId: spot.skillId,
    skillKey: spot.id,
    bucket: spot.bucket,
    evidence: spot.evidence,
    questions,
  };
}

function buildTashkilItem(enc) {
  if (!isDrillEligible(enc, 'tashkil')) return null;
  const voc = String(enc.vocalized || '').trim();
  if (!voc || !/[ً-ْ]/.test(voc) || !enc.sentence) return null;
  const dist = makeTashkilDistractors(voc, [], enc.feats);
  if (dist.length < 2) return null;
  return {
    type: 'tashkil',
    encounterId: enc.id,
    skillId: `tashkil:${norm(enc.word)}`,
    skillKey: norm(enc.word),
    word: enc.word,
    vocalized: voc,
    sentence: enc.sentence || '',
    unvoweledSentence: unvoweledText(enc.sentence),
    meaningHere: enc.meaningHere || '',
    contextNote: enc.contextNote || '',
    featLabel: describeFeatures(enc.feats),
    choices: shuffleChoices([voc, ...dist.slice(0, 3)]),
  };
}

// ---------- Probes: confirm a suspected ṣarf weakness before teaching it ----------
function buildProbeItem(spot) {
  // Only words whose root you already know: then a miss can only be the form.
  const known = (spot.encounters || []).filter(e => isRootKnown(e.root));
  const it = buildSarfItem({ ...spot, encounters: known });
  if (it.questions.length < 2) return null;
  return { ...it, type: 'probe', questions: it.questions.slice(0, 3) };
}

/** Two of three right (or both of two) clears the suspicion; anything less confirms it. */
export function recordProbeResult(bucketId, right, total) {
  if (!bucketId || !total) return null;
  const pass = right >= Math.ceil((total * 2) / 3);
  learnDb.probes[bucketId] = { status: pass ? 'dismissed' : 'confirmed', at: Date.now(), right, total };
  persistLearn();
  return learnDb.probes[bucketId];
}

// ---------- Decode: work out a word you've never met from a root you know + its pattern ----------
const NEW_PATTERNS_PER_DAY = 3;
const rootKeyCache = new Map();

/** The HW root key (and first Buckwalter parse) for a written word. */
function parseOfWord(w) {
  const wn = norm(w);
  if (rootKeyCache.has(wn)) return rootKeyCache.get(wn);
  let out = { root: '', parse: null };
  try {
    const ps = analyze(w);
    const p0 = ps?.[0] || null;
    let rk = '';
    const rid = p0?.stem?.[5]?.[0];
    if (rid != null) rk = norm(state.byId.get(rid)?.[1] || '');
    else if (p0?.stem?.[3] >= 0) rk = norm(state.M.roots[p0.stem[3]]?.[0]?.replace(/\(\d\)|\/.*$|-/g, '') || '');
    out = { root: compactRoot(rk), parse: p0 };
  } catch {}
  rootKeyCache.set(wn, out);
  return out;
}

function hwRootEntry(rk) {
  if (!state.HW) return null;
  let list = state.hwNorm.get(rk) || [];
  let hit = list.find(e => e[3] && e[0] === e[4]) || list.find(e => e[3]) || null;
  if (!hit && rk.length === 3 && rk[1] === rk[2]) {
    list = state.hwNorm.get(rk.slice(0, 2)) || [];
    hit = list.find(e => e[3] && e[0] === e[4]) || list.find(e => e[3]) || null;
  }
  return hit;
}

/** Roots you know (saved, passed, or met on 3+ pages), most recently active first. */
export function knownRoots(cards = null) {
  const list = cards || cardsProvider() || [];
  const cand = new Map();
  const bump = (r, t) => { const k = compactRoot(r); if (k.length >= 2) cand.set(k, Math.max(cand.get(k) || 0, t || 0)); };
  for (const c of list) bump(c.root, c.created);
  for (const e of learnDb.encounters || []) bump(e.root, e.at);
  for (const [id, sk] of Object.entries(learnDb.skills || {})) if (id.startsWith('root:')) bump(id.slice(5), sk.last);
  return [...cand.entries()].filter(([r]) => isRootKnown(r, list)).sort((a, b) => b[1] - a[1]).map(([r]) => r);
}

/** HW root ids whose definitions a Learn session needs: load these (engine `loadHw`) before building one. */
export function learnRootIds(cards = null) {
  const ids = [];
  for (const r of knownRoots(cards).slice(0, 40)) {
    const e = hwRootEntry(r);
    if (e) ids.push(e[0]);
  }
  for (const r of Object.keys(learnDb.roots || {}).slice(-20)) {
    const e = hwRootEntry(r);
    if (e) ids.push(e[0]);
  }
  return [...new Set(ids)];
}

function textWordIndex(texts = []) {
  const idx = new Map();
  for (const t of texts.slice(0, 40)) {
    const body = String(t.body || '');
    const sentences = body.split(/(?<=[.!?؟۔\n])\s+/);
    for (const sen of sentences) {
      for (const w of sen.match(/[ء-ٰٟ]+/g) || []) {
        const k = norm(w).replace(/^(?:وال|فال|بال|كال|لل|ال)/, '');
        if (k.length >= 3 && !idx.has(k)) idx.set(k, sen.trim().slice(0, 220));
      }
    }
  }
  return idx;
}

function trimClauseWords(clause, maxWords = 6) {
  const cleaned = String(clause || '').replace(/[\s,.:;]+$/, '');
  const senses = cleaned.split(/,\s*/).map(x => x.trim()).filter(Boolean);
  const kept = [];
  let n = 0;
  for (const s of senses) {
    const len = s.split(/\s+/).length;
    if (kept.length && n + len > maxWords) break;
    kept.push(s);
    n += len;
    if (kept.length >= 3) break;
  }
  return kept.join(', ').replace(/(?:[\s,]+(?:the|of|to|a|an|or|and|for|with|in|on|be))+$/i, '').trim();
}

/**
 * Clean Hans Wehr definition clauses split on semicolons, without headword transliteration
 * or plural blocks ("ma‘lam pl. معالم ma‘ālim place, abode; track, trace; landmark").
 */
function parseDictClauses(t, translit = '', maxClauses = 4, maxWordsPerClause = 6) {
  const toks = t.split(/\s+/).filter(Boolean);
  const head = asciiFold(String(translit || '')).toLowerCase();
  const clauses = [];
  let cur = [];
  let plural = false;
  let skipNext = 0;

  const pushCur = () => {
    const c = trimClauseWords(cur.join(' '), maxWordsPerClause);
    if (c && !isBadSenseClause(c) && !clauses.includes(c)) clauses.push(c);
    cur = [];
  };

  for (let i = 0; i < toks.length && clauses.length < maxClauses; i++) {
    const w = toks[i];
    const bare = w.replace(/[.,;:]+$/, '');
    const nextBare = (toks[i + 1] || '').replace(/[.,;:]+$/, '');
    if (!bare) continue;
    if (!cur.length && !clauses.length && (asciiFold(bare).toLowerCase() === head || TRANSLIT_WORD_RE.test(bare) || /\d/.test(bare))) continue;
    // "badana u", "baḥuṯa u", "bajasa u i": Form I transliteration followed by imperfect vowel class.
    if (!cur.length && !clauses.length && /^[aiu]$/.test(nextBare) && /^[a-z'‘’ʼ-]+$/i.test(bare)) continue;
    if (/^pl$/i.test(bare)) {
      if (cur.length) pushCur();
      plural = true;
      continue;
    }
    // An Arabic word in the plural / idiom block is followed by its (possibly plain-ASCII) transliteration.
    if (/[؀-ۿ]/.test(bare)) { if (plural || !cur.length) skipNext = 1; continue; }
    if (skipNext) { skipNext = 0; continue; }
    if (/\d/.test(bare) || /^-/.test(bare) || TRANSLIT_RE.test(bare) || ROMAN_TOKEN_RE.test(bare) || /^(coll|n\.un|f|m|dual|esp|also|pass|intr|tr|specif)\.?$/i.test(bare)) continue;
    plural = false;
    // Colon-idiom fragments ("s. al-qalam", "yaum al-k.", "r. al-jaww") before the first English word.
    if (!cur.length && (/^[a-z]\.$/i.test(w) || /^(?:al|el)-/i.test(bare) || (/^yaum$/i.test(bare) && /^(?:al|el)-/i.test(nextBare)))) continue;
    if (!cur.length && /^(and|or)$/i.test(bare)) continue;
    // Hans Wehr's vowel class after a Form I verb ("kataba u to write"): not part of the meaning.
    if (!cur.length && !clauses.length && /^[aiu]$/.test(bare)) continue;
    if (cur.length && /^do\.?$/i.test(bare)) { pushCur(); continue; }

    cur.push(w.replace(/[;.]+$/, ''));
    const endClause = /[;]$/.test(w) || (/\.$/.test(w) && !/\b(?:s\.o|s\.th|o\.s|e\.g|i\.e|etc)\.$/i.test(w));
    if (endClause) pushCur();
  }
  if (clauses.length < maxClauses) pushCur();
  return clauses.slice(0, maxClauses);
}

/**
 * Clean Hans Wehr definition clauses split on semicolons, without headword transliteration
 * or plural blocks ("ma‘lam pl. معالم ma‘ālim place, abode; track, trace; landmark").
 */
export function hwSenses(raw, translit = '', maxClauses = 4, maxWordsPerClause = 6, { rootEntry = false } = {}) {
  const t = normalizeDictText(raw, { rootEntry, translit });
  return parseDictClauses(t, translit, maxClauses, maxWordsPerClause);
}

/**
 * The first sense or two of a Hans Wehr definition, without the headword's transliteration or the plural block
 * ("kātib pl. -ūn, كتاب kuttāb, كتبة kataba writer; scribe" → "writer").
 */
export function hwGloss(raw, translit = '', maxWords = 6, opts = {}) {
  return hwSenses(raw, translit, 1, maxWords, opts)[0] || '';
}

export function hwRootGloss(rootEntry, maxWords = 8) {
  if (!rootEntry) return '';
  return hwGloss(stripHead(rootEntry), rootEntry[6] || '', maxWords, { rootEntry: true });
}

const PARROT_GENERIC = {
  place: new Set(['place', 'abode', 'locality', 'spot', 'site', 'location', 'area', 'ground', 'room', 'seat', 'time', 'period', 'season', 'point']),
  tool: new Set(['tool', 'instrument', 'implement', 'device', 'apparatus', 'utensil']),
  doer: new Set(['doer', 'agent', 'actor', 'performer', 'maker']),
  act: new Set(['act', 'action', 'deed', 'state', 'condition', 'instance']),
  instance: new Set(['act', 'action', 'deed', 'state', 'condition', 'instance']),
};

function isParrotClause(clause, group) {
  const set = PARROT_GENERIC[group];
  if (!set || !clause) return false;
  const terms = clause.split(/,\s*/).map(t => t.toLowerCase().replace(/^(?:a|an|the)\s+/, '').trim()).filter(Boolean);
  return terms.length > 0 && terms.every(t => set.has(t));
}

/**
 * Selects a concrete dictionary gloss for Decode drills, demoting generic pattern-template
 * filler ("place, abode, locality" for مَفْعَل) behind concrete later senses when available.
 */
export function selectDecodeGloss(raw, translit = '', patternId = '') {
  const clauses = hwSenses(raw, translit, 5, 6);
  const rawDef = plain(String(raw || '')).split('│')[0].replace(/\s+/g, ' ').trim().slice(0, 360);
  if (!clauses.length) return { gloss: '', altSenses: '', isParrot: false, rawDef };

  const group = patternId ? patternById(patternId)?.group : '';
  const nonParrotIdx = clauses.findIndex(c => !isParrotClause(c, group));
  let idx = 0;
  let isParrot = false;
  if (isParrotClause(clauses[0], group)) {
    if (nonParrotIdx > 0) idx = nonParrotIdx;
    else isParrot = true;
  }

  let gloss = clauses[idx];
  // If the promoted concrete clause is very short (e.g. "track, trace") and another concrete
  // clause follows (e.g. "landmark, mark, distinguishing mark"), include its lead sense too.
  if (idx > 0 && gloss.split(/\s+/).length <= 2 && clauses[idx + 1] && !isParrotClause(clauses[idx + 1], group)) {
    const nextLead = clauses[idx + 1].split(/,\s*/)[0]?.trim();
    if (nextLead && (gloss + ', ' + nextLead).split(/\s+/).length <= 5) {
      gloss = `${gloss}, ${nextLead}`;
    }
  }
  const altSenses = clauses.filter((_, i) => i !== idx).slice(0, 3).join('; ');
  return { gloss, altSenses, isParrot, rawDef };
}

const skelKey = s => norm(String(s || '')).replace(DIAC_RE, '').replace(/ة$/, 'ه');

/** Every real derivative of a sound root whose pattern we can name, with its dictionary gloss. */
export function patternedFamily(rk) {
  const root = hwRootEntry(rk);
  if (!root || !isSoundTriliteral(rk)) return [];
  const out = [];
  const seen = new Set();
  for (const k of state.kids.get(root[0]) || []) {
    const pid = patternOf(k[6], rk);
    if (!pid || !k[2]) continue;
    const voc = vocalizeWithPattern(pid, rk);
    if (!voc || skelKey(voc) !== skelKey(k[1])) continue;
    const sel = selectDecodeGloss(stripHead(k), k[6], pid);
    const key = pid + '|' + norm(k[1]);
    if (!sel.gloss || seen.has(key)) continue;
    seen.add(key);
    out.push({
      patternId: pid,
      word: voc,
      bare: k[1],
      translit: k[6] || '',
      gloss: sel.gloss,
      altSenses: sel.altSenses,
      isParrot: sel.isParrot,
      rawDef: sel.rawDef,
      kind: 'noun',
    });
  }
  for (const f of state.formsBy.get(root[0]) || []) {
    const vp = VERB_FORM_PATTERNS[f[1]];
    if (!vp || !f[2] || !f[3]) continue;
    const sel = selectDecodeGloss(f[3], '', vp.id);
    if (!sel.gloss) continue;
    out.push({
      patternId: vp.id,
      word: f[2],
      bare: f[2].replace(DIAC_RE, ''),
      translit: '',
      gloss: sel.gloss,
      altSenses: sel.altSenses,
      isParrot: sel.isParrot,
      rawDef: sel.rawDef,
      kind: 'verb',
    });
  }
  // Note unvocalized homographs (e.g. مَعْلَم "landmark" vs مُعَلِّم "teacher").
  const byBare = new Map();
  for (const d of out) {
    const bn = norm(d.bare);
    if (!byBare.has(bn)) byBare.set(bn, []);
    byBare.get(bn).push(d);
  }
  for (const d of out) {
    const twins = (byBare.get(norm(d.bare)) || []).filter(o => o.patternId !== d.patternId && o.gloss !== d.gloss);
    if (twins.length) {
      const pref = twins.find(o => o.patternId.startsWith('mufa') || o.patternId === 'faail') || twins[0];
      d.homographNote = { word: pref.word, translit: pref.translit, gloss: pref.gloss };
    } else {
      d.homographNote = null;
    }
  }
  return out;
}

const glossWords = x => String(x || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 4 && !/^(that|with|from|into|upon|something|someone|which|being)$/.test(w)).map(w => w.slice(0, 5));

function pickDistinctGlosses(correct, pool, n = 3) {
  const taken = new Set(glossWords(correct));
  const used = new Set([correct]);
  const out = [];
  for (const g of pool) {
    if (!g || used.has(g)) continue;
    const cw = glossWords(g);
    if (!cw.length || cw.some(w => taken.has(w))) continue;
    used.add(g);
    cw.forEach(w => taken.add(w));
    out.push(g);
    if (out.length >= n) break;
  }
  return out;
}

/** worked (first meeting: a full worked example) → guided (root given) → solo. */
export function decodeStage(patternId) {
  const sk = learnDb.skills[`pattern:${patternId}`];
  if (!sk || !sk.seen) return 'worked';
  return (sk.reps || 0) >= 2 ? 'solo' : 'guided';
}

export function decodeCandidates({ cards = [], texts = [] } = {}) {
  const roots = knownRoots(cards).filter(r => isSoundTriliteral(r)).slice(0, 40);
  const cardWords = new Set(cards.flatMap(c => [norm(c.head || ''), norm(c.w || '')]).filter(Boolean));
  const clicked = new Set(Object.keys(learnDb.words || {}));
  for (const e of learnDb.encounters || []) { clicked.add(norm(e.headword || '')); clicked.add(norm(e.word || '')); }
  const used = new Set(learnDb.decodeSeen || []);
  const inText = textWordIndex(texts);
  const byPattern = new Map();
  const families = new Map();
  for (const rk of roots) {
    const fam = patternedFamily(rk);
    families.set(rk, fam);
    for (const d of fam) {
      const k = norm(d.bare);
      // Never a word you've met as a card or a click: that's Review's job, not Learn's.
      if (cardWords.has(k) || clicked.has(k) || used.has(k)) continue;
      const sentence = inText.get(k) || '';
      const arr = byPattern.get(d.patternId) || [];
      arr.push({ ...d, root: rk, sentence, inTexts: !!sentence });
      byPattern.set(d.patternId, arr);
    }
  }
  const scoreCand = c => (c.inTexts ? 4 : 0) + (c.isParrot ? -2 : 1) + (c.homographNote ? -1 : 0);
  for (const arr of byPattern.values()) arr.sort((a, b) => scoreCand(b) - scoreCand(a));
  return { roots, byPattern, families, inText };
}

export function buildDecodeItem(cand, ctx) {
  const p = patternById(cand.patternId);
  if (!p) return null;
  const fam = ctx.families.get(cand.root) || [];
  // Wrong meanings: same root in another pattern, and the same pattern on another root you know.
  const sameRoot = fam.filter(d => d.patternId !== cand.patternId).map(d => d.gloss);
  const samePattern = [];
  for (const [rk, f] of ctx.families) {
    if (rk === cand.root) continue;
    for (const d of f) if (d.patternId === cand.patternId) samePattern.push(d.gloss);
  }
  const mix = [];
  for (let i = 0; i < Math.max(sameRoot.length, samePattern.length); i++) {
    if (sameRoot[i]) mix.push(sameRoot[i]);
    if (samePattern[i]) mix.push(samePattern[i]);
  }
  const meaningWrong = pickDistinctGlosses(cand.gloss, mix, 3);
  if (meaningWrong.length < 2) return null;

  const shared = r => [...r].filter(c => cand.root.includes(c)).length;
  const rootWrong = ctx.roots.filter(r => r !== cand.root).sort((a, b) => shared(b) - shared(a)).slice(0, 3);
  if (rootWrong.length < 2) return null;
  const patWrong = similarPatterns(cand.patternId, 3);
  const stage = decodeStage(cand.patternId);
  const hwRoot = hwRootEntry(cand.root);
  const cleanRootCore = hwRoot ? hwRootGloss(hwRoot, 8) : '';
  const hwHint = hwHintForRoot(cand.root);
  return {
    type: 'decode',
    skillId: `pattern:${cand.patternId}`,
    skillKey: cand.patternId,
    rootSkillId: `root:${cand.root}`,
    stage,
    word: cand.word,
    bare: cand.bare,
    kind: cand.kind,
    translit: cand.translit,
    root: cand.root,
    letters: displayRootLetters([...cand.root].join(' ')),
    rootCore: cleanRootCore || hwHint,
    hwHint,
    pattern: { id: p.id, wazn: p.wazn, tendency: p.tendency, examples: p.examples || [] },
    gloss: cand.gloss,
    altSenses: cand.altSenses || '',
    rawDef: cand.rawDef || '',
    homographNote: cand.homographNote || null,
    sentence: cand.sentence || '',
    inTexts: !!cand.inTexts,
    rootChoices: shuffleChoices([cand.root, ...rootWrong].map(r => ({ key: r, label: displayRootLetters([...r].join(' ')) }))),
    patternChoices: shuffleChoices([p, ...patWrong].map(x => ({ key: x.id, label: x.wazn }))),
    meaningChoices: shuffleChoices([cand.gloss, ...meaningWrong]),
  };
}

/** One root, several patterns: pick the word that fits a meaning. */
function buildContrastItem(ctx) {
  // Rotate: roots used least recently first, and a different hidden cell each time the same root returns.
  const lastUsed = rk => learnDb.skills[`root:${rk}`]?.last || 0;
  const order = [...ctx.roots].sort((a, b) => lastUsed(a) - lastUsed(b));
  for (const rk of order) {
    const allFam = ctx.families.get(rk) || [];
    const fam = allFam.filter(d => d.kind === 'noun');
    const byPid = new Map();
    const seenWords = new Set();
    for (const d of fam) {
      if (byPid.has(d.patternId)) continue;
      const gw = glossWords(d.gloss);
      if (!gw.length || gw.some(w => seenWords.has(w))) continue;
      gw.forEach(w => seenWords.add(w));
      byPid.set(d.patternId, d);
    }
    const rows = [...byPid.values()].slice(0, 4);
    if (rows.length < 3) continue;
    const sk = learnDb.skills[`root:${rk}`];
    const turns = (sk?.reps || 0) + (sk?.lapses || 0) + (sk?.seen ? 1 : 0);
    const hidden = rows[(rows.length - 1 + turns) % rows.length];
    const familyPids = new Set(allFam.map(r => r.patternId));
    const hiddenGroup = patternById(hidden.patternId)?.group;
    const fakePool = shuffleChoices(
      PATTERNS.filter(p => !familyPids.has(p.id) && p.group !== hiddenGroup)
        .map(p => vocalizeWithPattern(p.id, rk))
        .filter(Boolean),
    );
    const fakes = fakePool.slice(0, 3);
    if (fakes.length < 2) continue;
    return {
      type: 'contrast',
      skillId: `root:${rk}`,
      skillKey: rk,
      root: rk,
      letters: displayRootLetters([...rk].join(' ')),
      rows: rows.map(r => ({
        wazn: patternById(r.patternId)?.wazn || '', word: r.word, gloss: r.gloss, hidden: r === hidden,
        tendency: patternById(r.patternId)?.tendency || '',
      })),
      correct: hidden.word,
      choices: shuffleChoices([hidden.word, ...fakes]),
    };
  }
  return null;
}

/** Ends a session in real reading: a sentence of yours with a word in a pattern you just practised. */
function buildReadItem(practised, ctx) {
  if (!practised.size) return null;
  for (const [k, sen] of ctx.inText) {
    const { root } = parseOfWord(k);
    if (!root || !isSoundTriliteral(root)) continue;
    for (const pid of practised) {
      const w = vocalizeWithPattern(pid, root);
      if (w && norm(w) === k) {
        const p = patternById(pid);
        const fam = patternedFamily(root).find(d => d.patternId === pid);
        if (!fam || !fam.gloss) continue;
        if (fam.homographNote && !/[ً-ْ]/.test(k)) continue;
        return {
          type: 'read', skillId: '', skillKey: '', word: w, bare: k, sentence: sen,
          pattern: { wazn: p.wazn, tendency: p.tendency }, gloss: fam.gloss,
          letters: displayRootLetters([...root].join(' ')),
        };
      }
    }
  }
  return null;
}

/** Marks a decode attempt: the pattern and the root are scheduled separately, never the word. */
export function gradeDecode(item, { rootRight = true, patternRight = true, meaningRight = true } = {}) {
  const pid = item.skillKey;
  const now = Date.now();
  if (item.stage === 'worked') {
    // A worked example is studied, not tested: it opens the pattern and brings it back tomorrow.
    const base = learnDb.skills[item.skillId] || { id: item.skillId, kind: 'pattern', key: pid, reps: 0, ivl: 0, ease: 2.5, due: 0, lapses: 0, last: 0 };
    learnDb.skills[item.skillId] = { ...base, seen: true, seenAt: now, due: now + DAY_MS, last: now };
  } else {
    const grade = patternRight && meaningRight ? 3 : patternRight || meaningRight ? 2 : 1;
    const prev = learnDb.skills[item.skillId] || {};
    const next = scheduleSkill(item.skillId, 'pattern', pid, grade);
    learnDb.skills[item.skillId] = { ...next, seen: true, seenAt: prev.seenAt || now };
    if (item.stage === 'solo') scheduleSkill(item.rootSkillId, 'root', item.root, rootRight ? 3 : 1);
  }
  const k = norm(item.bare || item.word);
  if (k && !learnDb.decodeSeen.includes(k)) learnDb.decodeSeen.push(k);
  if (learnDb.decodeSeen.length > 800) learnDb.decodeSeen = learnDb.decodeSeen.slice(-800);
  persistLearn();
}

export function buildLearnSession({ texts = [], cards = [], mode = 'mixed', focus = null, maxItems = 12 } = {}) {
  const now = Date.now();
  const { allSarfSpots, allRootSpots } = rankWeakSpots({ texts, cards, limit: 12 });
  const isDue = skillId => {
    const s = learnDb.skills[skillId];
    return !s || (s.due || 0) <= now;
  };
  const fresh = over => ({
    mode, focus: null, items: [], idx: 0, subIdx: 0, picked: null, revealed: false, done: false, graded: 0,
    step: 0, answers: {}, probeRight: 0, ...over,
  });

  if (focus?.kind === 'sarf') {
    const sp = allSarfSpots.find(s => s.id === focus.key);
    const it = sp ? (sp.status === 'confirmed' ? buildSarfItem(sp) : buildProbeItem(sp)) : null;
    return fresh({ mode: 'sarf', focus, items: it && it.questions.length ? [it] : [] });
  }
  if (focus?.kind === 'root') {
    const sp = allRootSpots.find(r => r.root === focus.key);
    return fresh({ mode: 'root', focus, items: sp ? [buildRootItem(sp)] : [] });
  }
  if (focus?.kind === 'atlas-root') {
    const rk = compactRoot(focus.key || '');
    const sp = allRootSpots.find(r => r.root === rk) || (rk ? {
      root: rk, letters: displayRootLetters([...rk].join(' ')), rootType: rootType(rk),
      evidence: 'From your Root Atlas', hwHint: hwHintForRoot(rk), encounters: (learnDb.encounters || []).filter(e => e.root === rk).slice(-6),
    } : null);
    const items = [];
    if (sp) items.push(buildRootItem(sp));
    const ctx = decodeCandidates({ cards, texts });
    const cand = [...ctx.byPattern.values()].flat().filter(c => c.root === rk).slice(0, 3);
    for (const c of cand) {
      const di = buildDecodeItem(c, ctx);
      if (di) items.push(di);
    }
    return fresh({ mode: 'root', focus, items: items.filter(Boolean) });
  }
  if (mode === 'missed') {
    const feed = buildHomeworkFeed({ texts, cards });
    const items = [];
    const ctx = decodeCandidates({ cards, texts });
    for (const m of feed.missed.slice(0, maxItems)) {
      const famCands = [...ctx.byPattern.values()].flat().filter(c => c.root === m.root);
      const di = famCands[0] && buildDecodeItem(famCands[0], ctx);
      if (di) { items.push(di); continue; }
      const rk = m.root;
      if (rk.length >= 2) {
        items.push(buildRootItem({
          root: rk, letters: m.rootLetters || displayRootLetters([...rk].join(' ')),
          rootType: m.rootType || rootType(rk),
          evidence: `You missed it in ${m.word}`,
          hwHint: hwHintForRoot(rk),
          encounters: (learnDb.encounters || []).filter(e => e.root === rk).slice(-6),
        }));
      }
    }
    return fresh({ mode: 'missed', items: items.filter(Boolean).slice(0, maxItems) });
  }

  const orderByDue = arr => [...arr.filter(it => isDue(it.skillId)), ...arr.filter(it => !isDue(it.skillId))];

  // Decode: patterns due for review first, then a few new ones a day.
  const ctx = decodeCandidates({ cards, texts });
  const introducedToday = Object.values(learnDb.skills).filter(sk => sk.kind === 'pattern' && (sk.seenAt || 0) >= startOfDay(now)).length;
  let newBudget = Math.max(0, NEW_PATTERNS_PER_DAY - introducedToday);
  const decodeItems = [];
  const pids = [...ctx.byPattern.keys()].sort((a, b) => {
    const sa = learnDb.skills[`pattern:${a}`];
    const sb = learnDb.skills[`pattern:${b}`];
    return (sa?.due ?? Infinity) - (sb?.due ?? Infinity);
  });
  const usedRoots = new Map();
  for (const pid of pids) {
    const sk = learnDb.skills[`pattern:${pid}`];
    const isNew = !sk?.seen;
    if (isNew && newBudget <= 0) continue;
    if (!isNew && (sk.due || 0) > now) continue;
    // Spread a session over several roots.
    const cand = ctx.byPattern.get(pid).find(c => (usedRoots.get(c.root) || 0) < 2) || null;
    const it = cand && buildDecodeItem(cand, ctx);
    if (!it) continue;
    usedRoots.set(cand.root, (usedRoots.get(cand.root) || 0) + 1);
    decodeItems.push(it);
    if (isNew) newBudget -= 1;
    if (decodeItems.length >= 6) break;
  }
  const contrast = decodeItems.length ? buildContrastItem(ctx) : null;

  const probeItems = allSarfSpots.filter(s => s.status === 'suspected').map(buildProbeItem).filter(Boolean).slice(0, 2);
  const sarfItems = orderByDue(allSarfSpots.filter(s => s.status === 'confirmed').map(buildSarfItem).filter(it => it.questions.length > 0)).slice(0, 2);
  // Roots you keep clicking but don't know yet: taught through their core meaning.
  const rootItems = orderByDue(allRootSpots.filter(r => !isRootKnown(r.root, cards)).map(buildRootItem).filter(it => it.quiz || it.sightings.length)).slice(0, 2);
  const tashkilItems = [];
  const seenTash = new Set();
  for (const e of [...(learnDb.encounters || [])].reverse()) {
    const k = norm(e.word);
    if (!k || seenTash.has(k)) continue;
    const ti = buildTashkilItem(e);
    if (ti) { seenTash.add(k); tashkilItems.push(ti); }
    if (tashkilItems.length >= 2) break;
  }

  let items = [];
  if (mode === 'root') items = rootItems;
  else if (mode === 'sarf') items = [...probeItems, ...sarfItems];
  else if (mode === 'tashkil') items = orderByDue(tashkilItems);
  else if (mode === 'decode') items = [...decodeItems, contrast].filter(Boolean);
  else {
    const queues = [decodeItems.slice(), rootItems.slice(), probeItems.slice(), sarfItems.slice(), tashkilItems.slice()];
    let contrastPlaced = false;
    while (items.length < maxItems - 1 && queues.some(q => q.length)) {
      for (const q of queues) {
        if (q.length && items.length < maxItems - 1) items.push(q.shift());
        if (!contrastPlaced && contrast && items.length >= 3) { items.push(contrast); contrastPlaced = true; }
      }
    }
    if (contrast && !contrastPlaced && items.length) items.push(contrast);
    const practised = new Set(decodeItems.map(it => it.skillKey));
    const read = buildReadItem(practised, ctx);
    if (read && items.length) items.push(read);
  }

  return fresh({ items: items.slice(0, maxItems) });
}

export function learnDueCount({ texts = [], cards = [] } = {}) {
  // Count what a session can actually drill, so the sidebar badge matches "Start session (n)".
  const now = Date.now();
  const session = buildLearnSession({ texts, cards, maxItems: 50 });
  return session.items.filter(it => {
    if (!it.skillId) return false;
    const sk = learnDb.skills[it.skillId];
    return !sk || (sk.due || 0) <= now;
  }).length;
}

// ---------- Reading coverage: how much of a page you can read on your own (an estimate) ----------
// A word counts as known when you've read past it on 2+ pages without clicking it (since your last click), when it's a
// card you've reviewed twice, or (partly) when its root is familiar and you've passed its pattern in Learn.
const MAX_SEEN = 15000;
const MIN_DWELL_MS = 20000;

const isFunctionWord = k => k.length < 2 || PREPS.has(k) || isParticleModel(null, k);

/** Called when you leave a page: words you read past (no click) count toward "known". */
export function recordPageRead({ pageKey, words = [], tapped = [], dwellMs = 0 } = {}) {
  if (!pageKey || !words.length) return false;
  const tappedSet = new Set(tapped);
  if (dwellMs < MIN_DWELL_MS && !tappedSet.size) return false;
  const today = dayKey();
  learnDb.readPages ||= {};
  if (learnDb.readPages[pageKey] === today) return false;
  learnDb.readPages[pageKey] = today;
  const keys = Object.keys(learnDb.readPages);
  if (keys.length > 600) for (const k of keys.slice(0, keys.length - 600)) delete learnDb.readPages[k];
  const now = Date.now();
  learnDb.seen ||= {};
  for (const w of new Set(words)) {
    if (!w || isFunctionWord(w)) continue;
    const rec = learnDb.seen[w] || [0, 0, 0, 0];
    if (tappedSet.has(w)) { rec[2] += 1; rec[3] = now; }
    else { rec[0] += 1; rec[1] = now; }
    learnDb.seen[w] = rec;
  }
  const all = Object.keys(learnDb.seen);
  if (all.length > MAX_SEEN) {
    const lastTouch = k => Math.max(learnDb.seen[k][1], learnDb.seen[k][3]);
    all.sort((a, b) => lastTouch(a) - lastTouch(b)).slice(0, all.length - MAX_SEEN).forEach(k => delete learnDb.seen[k]);
  }
  learnDb.lastRead = { pageKey, at: now };
  persistLearn();
  return true;
}

const stripEnding = v => String(v || '').replace(/[ً-ْ]+$/, '').replace(/ة$/, 'ه');

/** Which drilled pattern a parsed word is in, if any. */
function patternOfParse(parse, root) {
  if (!parse?.stem || !isSoundTriliteral(root)) return null;
  const cat = String(parse.stem[1] || '');
  if (/^(PV|IV|CV)/.test(cat)) {
    const f = formFromLemma(parse.stem[4] || '', root);
    return f && VERB_FORM_PATTERNS[f] ? VERB_FORM_PATTERNS[f].id : null;
  }
  const voc = stripEnding(parse.stem[0]);
  for (const p of PATTERNS) {
    if (stripEnding(vocalizeWithPattern(p.id, root)) === voc) return p.id;
  }
  return null;
}

export function estimateCoverage(words = [], { cards = null } = {}) {
  const list = cards || cardsProvider() || [];
  const cardIdx = new Map();
  for (const c of list) for (const k of [norm(c.w || ''), norm(c.head || '')]) if (k) cardIdx.set(k, c);
  const known = new Set(knownRoots(list));
  const unknownRoots = new Map();
  const uniq = [...new Set(words.map(w => norm(w)).filter(k => k && /[ء-ي]/.test(k)))];
  let sum = 0;
  let total = 0;
  for (const k of uniq) {
    total += 1;
    if (isFunctionWord(k)) { sum += 1; continue; }
    const card = cardIdx.get(k);
    if (card && (card.reps || 0) >= 2) { sum += 1; continue; }
    const sw = learnDb.seen?.[k];
    if (sw && sw[1] > (sw[3] || 0)) {
      if (sw[0] >= 2) { sum += 1; continue; }
      if (sw[0] >= 1) { sum += 0.5; continue; }
    }
    const { root, parse } = state.M ? parseOfWord(k) : { root: '', parse: null };
    if (root && known.has(root)) {
      const pid = patternOfParse(parse, root);
      const passed = pid && (learnDb.skills[`pattern:${pid}`]?.reps || 0) >= 1;
      sum += passed ? 0.75 : 0.5;
      continue;
    }
    if (root) unknownRoots.set(root, (unknownRoots.get(root) || 0) + 1);
  }
  return { pct: total ? Math.round((sum / total) * 100) : null, total, unknownRoots };
}

/** The few roots on a page that would lift your coverage most: unknown, frequent there and in your texts. */
export function previewNewRoots(words = [], { cards = null, texts = [], n = 3 } = {}) {
  const { unknownRoots } = estimateCoverage(words, { cards });
  const freq = texts.length ? countRootFreqAcrossTexts(texts) : new Map();
  return [...unknownRoots.entries()]
    .filter(([r]) => r.length >= 3 && hwRootEntry(r))
    .map(([r, c]) => ({ root: r, letters: displayRootLetters([...r].join(' ')), onPage: c, inTexts: freq.get(r) || 0, hint: hwHintForRoot(r) }))
    .sort((a, b) => (b.onPage * 2 + b.inTexts) - (a.onPage * 2 + a.inTexts))
    .slice(0, n);
}

/** One sample a day (the latest wins), for the 30-day trend. */
// A harder text gives a lower number, so each day's estimate remembers the text or book it was for.
const coverageSource = key => String(key || '').split(':').slice(0, 2).join(':');
export function logCoverage(pct, key = '') {
  if (!Number.isFinite(pct)) return;
  const d = dayKey();
  const last = learnDb.coverageLog[learnDb.coverageLog.length - 1];
  if (last && last.d === d) Object.assign(last, { pct, src: coverageSource(key) });
  else learnDb.coverageLog.push({ d, t: Date.now(), pct, src: coverageSource(key) });
  if (learnDb.coverageLog.length > 120) learnDb.coverageLog = learnDb.coverageLog.slice(-120);
  persistLearn();
}

// The last estimate, unless it was for a different text or book.
export function lastCoverage(key) {
  const last = learnDb.coverageLog.at(-1);
  return last && last.src === coverageSource(key) ? last.pct : null;
}

export function coverageTrend(days = 30, key = '') {
  const since = Date.now() - days * DAY_MS;
  const src = coverageSource(key);
  return learnDb.coverageLog.filter(x => (x.t || 0) >= since && (!src || x.src === src));
}

/** The first page you could read at 98%+: noted once, quietly. Returns true the one time it happens. */
export function noteFluentPage({ pageKey, title = '', pct }) {
  if (!(pct >= 98) || learnDb.milestones.firstFluent) return false;
  learnDb.milestones.firstFluent = { pageKey, title: String(title).slice(0, 80), at: Date.now(), pct, shown: false };
  persistLearn();
  return true;
}

export function takeMilestoneNote() {
  const m = learnDb.milestones.firstFluent;
  if (!m || m.shown) return null;
  m.shown = true;
  persistLearn();
  return m;
}

// ---------- Weekly goal (optional; a missed day costs nothing) ----------
const weekStart = (t = Date.now()) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};

export function recordSessionDone() {
  learnDb.goalLog.push(Date.now());
  if (learnDb.goalLog.length > 200) learnDb.goalLog = learnDb.goalLog.slice(-200);
  persistLearn();
}

export function weeklyProgress() {
  const g = getWeeklyGoal();
  const ws = weekStart();
  const done = learnDb.goalLog.filter(t => t >= ws).length;
  return { ...g, done, met: done >= g.size };
}

// ---------- Active Decode (Study Mode Step-by-Step + Digital Hans Wehr + Homework Atlas) ----------

const HAMZA_FOLD_RE = /[أإآٱؤئء]/g;
const PROCLITIC_STRIP_RE = /^[وفبلكس]/;
const ALL_ROMAN_FORMS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const PRONOUN_MEANINGS = {
  نا: 'us / our', هم: 'them (m.)', هما: 'them (dual)', هن: 'them (f.)',
  كم: 'you (pl.)', كما: 'you (dual)', كن: 'you (f.pl.)',
  ها: 'her / it', ه: 'him / it', ك: 'you (sg.)', ني: 'me', ي: 'my / me',
};

function bareLettersOnly(s) {
  return String(s || '').replace(DIAC_RE, '').replace(/[^ء-ي]/g, '');
}

function foldHamza(s) {
  return bareLettersOnly(s).replace(HAMZA_FOLD_RE, 'ا').replace(/ى/g, 'ي');
}

/**
 * Checks if a user's root guess matches the target 2–4 letter root.
 * Accepts spaced/unspaced input, vocalized letters, hamza variants (أ/إ/آ/ء -> ا),
 * and doubled-root shorthand (e.g. "حل" for geminate "ح ل ل").
 */
export function checkRootGuess(input, expectedLetters) {
  const exp = compactRoot(normalizeRootLetters(expectedLetters));
  const gotRaw = bareLettersOnly(input);
  if (!gotRaw || exp.length < 2) return false;
  if (gotRaw === exp) return true;
  if (foldHamza(gotRaw) === foldHamza(exp)) return true;
  // Geminate shorthand: typing ح ل for ح ل ل, or typing ح ل ل for HW 2-letter key ح ل
  if (exp.length === 3 && exp[1] === exp[2] && gotRaw.length === 2) {
    if (foldHamza(gotRaw) === foldHamza(exp.slice(0, 2))) return true;
  }
  if (exp.length === 2 && gotRaw.length === 3 && gotRaw[1] === gotRaw[2]) {
    if (foldHamza(gotRaw.slice(0, 2)) === foldHamza(exp)) return true;
  }
  return false;
}

/** Gives a single crisp diagnostic hint tailored to what went wrong in a root guess. */
export function explainRootMiss(input, expectedLetters, word = '') {
  const exp = compactRoot(normalizeRootLetters(expectedLetters));
  const got = bareLettersOnly(input);
  const wBare = bareLettersOnly(word);
  if (!got) return 'Type or pick the 3 base consonants (ignore prefixes & pronouns).';
  if (exp.length < 2) return 'Try isolating the core 3 consonants.';

  const expFold = foldHamza(exp);
  const gotFold = foldHamza(got);

  // Typed an extra prefix letter from the surface word (e.g. أ/ا/ي/ت/ن/م/س/و)
  if (gotFold.length >= 3 && wBare.startsWith(got[0]) && gotFold[0] !== expFold[0]
      && ['ا', 'ي', 'ت', 'ن', 'م', 'س', 'و', 'ف', 'ب', 'ل', 'ك'].includes(gotFold[0])
      && expFold.includes(gotFold[1])) {
    return `Watch the extra prefix «${got[0]}» — strip it before reading the root.`;
  }

  // Hollow root confusion: typed ا instead of و/ي in 2nd radical
  if (exp.length >= 3 && (exp[1] === 'و' || exp[1] === 'ي') && got[1] === 'ا') {
    return '«ا» in the middle hides a weak و or ي — check the imperfect or maṣdar.';
  }

  // Defective root confusion: final ا/ى instead of و/ي
  if (exp.length >= 3 && (exp[2] === 'و' || exp[2] === 'ي') && (got.endsWith('ا') || got.endsWith('ى'))) {
    return 'Final «ا/ى» points to a weak 3rd radical (و or ي).';
  }

  // Assimilated و dropped or assimilated into تّ (اتصل / يصل -> وصل)
  if (exp[0] === 'و' && !got.startsWith('و') && (wBare.startsWith('ات') || wBare.startsWith('مت') || /^[يتنأ]/.test(wBare))) {
    return 'Initial «و» often hides in Form VIII (اتّـ) or drops in present/imperative.';
  }

  // Geminate un-split warning when user included trailing pronoun letters
  if (exp.length === 3 && exp[1] === exp[2] && /ن|ت|ك|ه/.test(got.slice(-1)) && !exp.endsWith(got.slice(-1))) {
    return 'This root has a doubled 2nd/3rd consonant — peel the ending first.';
  }

  return 'Peel tense prefixes (ي/ت/أ/ن/است) and attached pronouns first — only the 3 base consonants belong in the root.';
}

function subjectLabelShort(feats) {
  if (!feats?.person) return '';
  if (feats.person === 1) return feats.number === 'pl' ? 'we (نحن)' : 'I (أنا)';
  if (feats.person === 2) {
    if (feats.number === 'pl') return feats.gender === 'f' ? 'you f.pl (أنتن)' : 'you pl (أنتم)';
    if (feats.number === 'dual') return 'you two (أنتما)';
    return feats.gender === 'f' ? 'you f.sg (أنتِ)' : 'you m.sg (أنتَ)';
  }
  if (feats.number === 'pl') return feats.gender === 'f' ? 'they f. (هن)' : 'they m. (هم)';
  if (feats.number === 'dual') return 'they two (هما)';
  return feats.gender === 'f' ? 'she / it (هي)' : 'he / it (هو)';
}

/**
 * Detects tricky conjugation & clitic traps — notably geminate Form I/IV verbs with
 * attached ـنَا (أحلّنا = هو + ـنَا "He ... us" vs نحن أحللنا "we ..."), passive vowels,
 * and attached object pronouns that mimic subject endings.
 */
export function detectConjugationTrap({ word = '', vocalized = '', parse = null, feats = null, rootLetters = '', form = null } = {}) {
  const rk = compactRoot(normalizeRootLetters(rootLetters));
  const wBare = bareLettersOnly(word);
  const sufBare = bareLettersOnly(parse?.suf?.[0] || '');
  const isDoubled = rk.length === 3 && rk[1] === rk[2];
  const attached = feats?.attachedPronoun || (sufBare && PRONOUN_MEANINGS[sufBare] ? sufBare : null);
  const isPast = feats?.tense === 'past' || /^PV/.test(String(parse?.stem?.[1] || ''));

  // Priority trap: Past verb (especially Form I/IV doubled root) ending in ـنَا object vs نحن subject
  if (isPast && (attached === 'نا' || (!parse && wBare.endsWith('نا')))) {
    const subj = subjectLabelShort(feats) || 'he / it (هو)';
    const correct = `${subj} + object «ـنَا» (us)`;
    const choices = isDoubled
      ? shuffleChoices([
          correct,
          'we (نحن subject — no object)',
          'they (هم) + object «ـنَا»',
        ])
      : shuffleChoices([
          correct,
          'we (نحن subject)',
          'she (هي) + object «ـنَا»',
        ]);
    const doubledNote = isDoubled
      ? `In a doubled root (${displayRootLetters(rootLetters)}), «we» would separate the geminate with sukūn (فَعَلْنَا / أَحْلَلْنَا). Keeping the shadda before «ـنَا» means ${subj} acted on us.`
      : 'Notice the stem keeps its 3rd-person ending before object pronoun «ـنَا» (“us”).';
    return {
      kind: isDoubled ? 'geminate-na' : 'object-na',
      prompt: 'Careful with «ـنَا» at the end — who is the subject?',
      correct,
      choices,
      trapNote: doubledNote,
    };
  }

  // Other attached object pronouns on a verb (هم، كم، ها، ه، ك، ني)
  if (isPast && attached && PRONOUN_MEANINGS[attached] && feats?.person) {
    const subj = subjectLabelShort(feats);
    const correct = `${subj} + object «ـ${attached}» (${PRONOUN_MEANINGS[attached]})`;
    const altSubj = feats.person === 3 ? 'I / we' : 'he / they';
    return {
      kind: 'verb-object',
      prompt: `Spot the subject + attached pronoun «ـ${attached}»:`,
      correct,
      choices: shuffleChoices([
        correct,
        `${altSubj} (no object pronoun)`,
        `Passive + «ـ${attached}»`,
      ]),
      trapNote: `Stem marks subject (${subj}); «ـ${attached}» attaches as direct object (${PRONOUN_MEANINGS[attached]}).`,
    };
  }

  // Passive voice trap
  if (feats?.voice === 'passive') {
    const correct = 'Passive (مبني للمجهول) — subject receives the action';
    return {
      kind: 'passive',
      prompt: 'Notice the vocalization pattern (u–i / u–a):',
      correct,
      choices: shuffleChoices([
        correct,
        'Active (مبني للمعلوم) — subject performs the action',
        form === 'IV' ? 'Active Form I' : 'Form V reflexive',
      ]),
      trapNote: 'Internal passive vocalization shifts the grammatical subject to the recipient.',
    };
  }

  return null;
}

function buildRootDistractors(targetRk, targetType, modelRoots = []) {
  const out = [];
  const seen = new Set([targetRk]);
  // Never offer another real candidate root of this same word as a "wrong" distractor.
  for (const r of modelRoots) {
    const cr = compactRoot(normalizeRootLetters(r.letters));
    if (cr.length >= 2) seen.add(cr);
  }
  const minLen = targetRk.length >= 3 ? 3 : 2;
  const tryPush = cand => {
    const c = compactRoot(cand);
    if (c.length < minLen || seen.has(c)) return;
    // Never include a 2-letter geminate shorthand as a distinct distractor for a doubled root
    if (targetRk.length === 3 && targetRk[1] === targetRk[2] && c === targetRk.slice(0, 2)) return;
    if (state.HW && !hwRootEntry(c)) return;
    seen.add(c);
    out.push(c);
  };

  // Swap 1 consonant with و/ي or أ prefix confusions (true pedagogical distractors)
  if (targetRk.length === 3) {
    const [a, b, c] = [...targetRk];
    for (const v of ['و', 'ي', 'ا', 'أ', 'م', 'ن']) {
      tryPush(v + b + c);
      tryPush(a + v + c);
      tryPush(a + b + v);
    }
    if (b === c) tryPush('أ' + a + b); // e.g. أ ح ل for ح ل ل
  }

  // Top up from real Hans Wehr roots with shared consonants
  if (out.length < 3 && state.HW) {
    const scored = [];
    for (const e of state.HW.entries) {
      if (!e[3] || !e[1]) continue;
      const rk = compactRoot(e[1]);
      if (rk.length < 3 || seen.has(rk)) continue;
      const overlap = [...rk].filter(ch => targetRk.includes(ch)).length;
      if (overlap >= 1) scored.push([overlap, rk]);
      if (scored.length >= 24) break;
    }
    scored.sort((x, y) => y[0] - x[0]).forEach(([, rk]) => { if (out.length < 3) tryPush(rk); });
  }

  // Deterministic fallback for unit tests without full HW loaded
  for (const fb of ['كتب', 'علم', 'عمل', 'قول', 'نزل', 'خرج']) {
    if (out.length >= 3) break;
    if (seen.has(fb)) continue;
    seen.add(fb);
    out.push(fb);
  }
  return out.slice(0, 3);
}

function makePeelHint(parse, word, expectedRoot) {
  const segs = parse?.segments;
  if (segs && segs.length > 1) {
    const parts = segs.map(s => {
      if (s.role === 'stem') return '⸢stem⸣';
      return `${s.ar} (${s.role})`;
    });
    return parts.join(' + ');
  }
  // Surface affix hint without revealing root directly
  const bare = bareLettersOnly(word);
  const rk = compactRoot(normalizeRootLetters(expectedRoot));
  if (bare.length >= 4 && rk.length === 3) {
    const pre = bare.startsWith('است') ? 'استـ' : bare.startsWith('ال') ? 'الـ' : /^[يتمأونسفبلك]/.test(bare) && bare[0] !== rk[0] ? `${bare[0]}ـ` : '';
    const sufMatch = bare.match(/(هما|هم|هن|كما|كم|كن|ون|ين|ات|ان|نا|ها|ني)$/);
    const suf = sufMatch ? `ـ${sufMatch[1]}` : '';
    if (pre || suf) return `${pre ? `${pre} (prefix) + ` : ''}⸢stem⸣${suf ? ` + ${suf} (suffix)` : ''}`;
  }
  return 'Strip tense prefixes (ي/ت/أ/ن/است) and trailing pronouns (ـنَا/ـهُمْ/ـكَ).';
}

/**
 * Builds an adaptive 2-step decode challenge for Study Mode when clicking a word.
 */
export function buildStudyChallenge({ word = '', model = null, rootFamily = null, encounter = null, analysis = null, ctx = null, cards = null, preferredRoot = '' } = {}) {
  const w = ctx?.word || word || model?.word || '';
  if (!w || !model || model.kind !== 'roots' || isParticleModel(model, w)) return { active: false };
  const validRoots = [...new Set(
    (model.roots || [])
      .map(r => compactRoot(normalizeRootLetters(r.letters)))
      .filter(r => r.length >= 2 && r.length <= 4),
  )];
  const r0 = model.roots?.[0];
  let rawLetters = preferredRoot
    || chooseRootLetters(encounter?.rootLetters || r0?.letters || '', analysis?.root || '')
    || r0?.letters || '';
  // When clicked text has shadda (e.g. أحلّنا) and analysis hasn't returned yet, prefer parse root with shadda.
  if (!preferredRoot && !analysis?.root && /ّ/.test(w) && state.M) {
    const shParse = analyze(w).find(p => String(p.stem?.[0] || '').includes('ّ') && p.stem?.[5]?.[0] != null);
    const shRoot = shParse && state.byId.get(shParse.stem[5][0])?.[1];
    if (shRoot) rawLetters = [...shRoot].join(' ');
  }
  const rk = compactRoot(normalizeRootLetters(rawLetters));
  const len = rk.length;
  // Loanwords / 5+ letter items have no 3-letter root puzzle
  if (len < 2 || len > 4) return { active: false };
  if (!validRoots.includes(rk)) validRoots.unshift(rk);

  const cleanLetters = displayRootLetters([...rk].join(' '));
  const rType = rootType(cleanLetters);
  const rtMeta = ROOT_TYPE_META[rType] || ROOT_TYPE_META.sound;
  learnDb.decodeStats ||= { byType: {}, byForm: {} };
  const typeStat = learnDb.decodeStats.byType[rType] || { ok: 0, tries: 0 };
  const ratio = typeStat.tries ? typeStat.ok / typeStat.tries : 0;
  // Adaptive scaffolding: non-sound roots start with choices until 3 tries, or anytime accuracy < 65%
  const adaptiveRootMode = (typeStat.tries < 3 && rType !== 'sound') || (typeStat.tries >= 3 && ratio < 0.65)
    ? 'choices' : 'type';

  const distractors = buildRootDistractors(rk, rType, model.roots || []);
  const rootChoices = shuffleChoices([rk, ...distractors]).map(r => ({
    key: r,
    label: displayRootLetters([...r].join(' ')),
  }));

  // Pick the most morphologically informative Buckwalter parse (prefer matching vocalized/form if available)
  const rawParses = model.parses?.length ? model.parses : (state.M ? analyze(w).map(p => ({
    raw: p,
    segments: [
      p.pre?.[0] ? { ar: p.pre[0], role: 'prefix', gloss: p.pre[2] || '' } : null,
      { ar: p.stem?.[0] || '', role: 'stem', gloss: p.stem?.[2] || '' },
      p.suf?.[0] ? { ar: p.suf[0], role: 'suffix', gloss: p.suf[2] || '' } : null,
    ].filter(Boolean),
    lemma: p.stem?.[4] || '',
  })) : []);

  const p0 = model.parses?.[0] || rawParses[0] || null;
  const vocSrc = String(analysis?.vocalized || w || '');
  const rawList = state.M ? (analyze(w).length ? analyze(w) : analyze(bareLettersOnly(w) || w)) : [];
  const parseRootOf = p => {
    const rid = p?.stem?.[5]?.[0];
    if (rid != null) return compactRoot(norm(state.byId.get(rid)?.[1] || ''));
    if (p?.stem?.[3] >= 0) return compactRoot(norm(state.M?.roots?.[p.stem[3]]?.[0]?.replace(/\(\d\)|\/.*$|-/g, '') || ''));
    return '';
  };
  const sameRootParses = rawList.filter(p => checkRootGuess(parseRootOf(p), cleanLetters));
  const rawPool = sameRootParses.length ? sameRootParses : rawList;
  const wantsShadda = /ّ/.test(vocSrc);
  const rawP0 = (wantsShadda && rawPool.find(p => String(p.stem?.[0] || '').includes('ّ')))
    || rawPool.find(p => formFromLemma(p.stem?.[4] || '', rk))
    || rawPool[0]
    || null;
  const feats = rawP0 ? featuresFor(rawP0, analysis, w) : (encounter?.feats || null);

  let expectedForm = encounter?.feats?.form || feats?.form || rootFamily?.formInfo?.roman || null;
  if (!expectedForm && rawP0) {
    expectedForm = detectVerbForm(w, rawP0.stem?.[4] || '', cleanLetters, analysis?.partOfSpeech || '');
  }
  if (!expectedForm) {
    expectedForm = detectVerbForm(w, model.word || '', cleanLetters, analysis?.partOfSpeech || '');
  }
  if (expectedForm && !ALL_ROMAN_FORMS.includes(expectedForm)) expectedForm = null;

  // Noun pattern check if no verb form
  let expectedPatternId = null;
  if (!expectedForm && isSoundTriliteral(rk) && model.answers?.[0]?.tr) {
    expectedPatternId = patternOf(model.answers[0].tr, rk);
  }
  const expectedPat = expectedPatternId ? patternById(expectedPatternId) : null;
  const patternChoices = expectedPat
    ? shuffleChoices([expectedPat, ...similarPatterns(expectedPatternId, 3)]).map(p => ({ id: p.id, wazn: p.wazn, name: p.name }))
    : [];

  const formInfo = expectedForm && VERB_PATTERNS[expectedForm]
    ? { roman: expectedForm, ...VERB_PATTERNS[expectedForm] }
    : (rootFamily?.formInfo || null);

  const conjChallenge = detectConjugationTrap({
    word: w,
    vocalized: analysis?.vocalized || encounter?.vocalized || '',
    parse: rawP0 || p0,
    feats,
    model,
    rootLetters: cleanLetters,
    form: expectedForm,
  });

  // Step 3 semantic bridge (shown immediately after decode unlocks, right above meaning)
  const rMatch = (model.roots || []).find(r => checkRootGuess(r.letters, cleanLetters)) || r0;
  const hwRoot = rMatch?.id ? state.byId.get(rMatch.id) : hwRootEntry(rk);
  const rootCore = hwRoot ? hwRootGloss(hwRoot, 12) : hwHintForRoot(rk);
  const knownSibs = (rootFamily?.knownSiblings || []).slice(0, 3);
  const sibPart = knownSibs.length
    ? `You know ${knownSibs.slice(0, 2).map(s => `${s.word}${s.gloss ? ` (${s.gloss})` : ''}`).join(' & ')}`
    : rootCore ? `Root core: ${rootCore}` : '';
  const formPart = formInfo
    ? `Form ${formInfo.roman} (${formInfo.wazn}) → ${formInfo.sense}`
    : expectedPat
      ? `${expectedPat.wazn} → ${expectedPat.tendency}`
      : '';
  const bridgeSentence = [sibPart, formPart].filter(Boolean).join(' · ');

  return {
    active: true,
    word: w,
    root: rk,
    validRoots,
    rootLetters: cleanLetters,
    rootType: rType,
    rtLabel: rtMeta.label,
    rtAr: rtMeta.ar,
    adaptiveRootMode,
    rootChoices,
    peelHint: makePeelHint(p0, w, cleanLetters),
    expectedForm,
    expectedPatternId,
    patternChoices,
    formInfo,
    expectedPat,
    conjChallenge,
    rootCore,
    knownSibs,
    bridgeSentence,
    trapNote: conjChallenge?.trapNote || '',
  };
}

/** Logs an active decode attempt & updates adaptive per-root-type / per-form accuracy stats. */
export function recordDecodeAttempt({
  word = '', headword = '', rootLetters = '', rootOk = false,
  form = '', formOk = null, conjOk = null, rootType: rt = '', bypassed = false,
  formExpected = '', sentence = '', gloss = '',
} = {}) {
  const rk = compactRoot(normalizeRootLetters(rootLetters));
  if (!word || rk.length < 2) return null;
  const rType = rt || rootType(rootLetters);
  learnDb.decodeStats ||= { byType: {}, byForm: {} };
  learnDb.decodeLog ||= [];

  if (!bypassed) {
    const bt = (learnDb.decodeStats.byType[rType] ||= { ok: 0, tries: 0 });
    bt.tries += 1;
    if (rootOk) bt.ok += 1;

    const fk = formExpected || form || '';
    if (fk && formOk !== null && formOk !== undefined) {
      const bf = (learnDb.decodeStats.byForm[fk] ||= { ok: 0, tries: 0 });
      bf.tries += 1;
      if (formOk) bf.ok += 1;
      scheduleSkill(`pattern:form_${fk}`, 'pattern', fk, formOk ? 3 : 1);
    }

    const grade = rootOk && formOk !== false && conjOk !== false ? 3 : rootOk ? 2 : 1;
    scheduleSkill(`root:${rk}`, 'root', rk, grade);
  }

  const now = Date.now();
  const rec = {
    id: `dec_${now}_${Math.random().toString(36).slice(2, 6)}`,
    at: now,
    word: String(word),
    headword: String(headword || word),
    root: rk,
    rootLetters: displayRootLetters([...rk].join(' ')),
    rootType: rType,
    form: formExpected || form || '',
    rootOk: !!rootOk,
    formOk: formOk == null ? null : !!formOk,
    conjOk: conjOk == null ? null : !!conjOk,
    bypassed: !!bypassed,
    gloss: String(gloss || '').slice(0, 90),
    sentence: trimSentence(sentence),
  };

  // Deduplicate immediate identical retry within 15s (keep newest result)
  const prev = learnDb.decodeLog[learnDb.decodeLog.length - 1];
  if (prev && norm(prev.word) === norm(rec.word) && (now - prev.at) < 15000) {
    learnDb.decodeLog[learnDb.decodeLog.length - 1] = rec;
  } else {
    learnDb.decodeLog.push(rec);
  }
  if (learnDb.decodeLog.length > 120) learnDb.decodeLog = learnDb.decodeLog.slice(-120);
  persistLearn();
  return rec;
}

/**
 * Returns Hybrid Homework Companion feed for #/learn:
 *  - recent: latest decoded equations (Root × Form -> Meaning)
 *  - missed: failed/confused decodes not yet succeeded later
 *  - unlocks: "Words You Already Almost Know" (un-met derivatives of known roots)
 */
export function buildHomeworkFeed({ texts = [], cards = null } = {}) {
  const list = cards || cardsProvider() || [];
  learnDb.decodeLog ||= [];
  const logs = [...learnDb.decodeLog].reverse();
  const enrich = d => {
    const vp = d.form ? VERB_PATTERNS[d.form] : null;
    const hw = hwRootEntry(d.root);
    const rootCore = hw ? hwRootGloss(hw, 8) : '';
    return {
      ...d,
      formWazn: vp?.wazn || '',
      formSense: vp?.sense || '',
      rootCore,
    };
  };

  const recent = logs.slice(0, 12).map(enrich);

  // Latest outcome per normalized word so once resolved a missed decode leaves the retry list
  const latestByWord = new Map();
  for (const d of logs) {
    const k = norm(d.word);
    if (k && !latestByWord.has(k)) latestByWord.set(k, d);
  }
  const missed = [...latestByWord.values()]
    .filter(d => !d.bypassed && (!d.rootOk || d.formOk === false || d.conjOk === false))
    .slice(0, 8)
    .map(enrich);

  // "Words You Already Almost Know" — derivatives of roots you already know via a saved sibling
  const unlocks = [];
  if (state.M && state.HW) {
    const knownByRoot = new Map();
    for (const c of list) {
      const rk = compactRoot(c.root || '');
      if (rk.length >= 2 && !knownByRoot.has(rk)) knownByRoot.set(rk, { word: c.w || c.head, gloss: c.gloss || '' });
    }
    const ctx = decodeCandidates({ cards: list, texts });
    const seenUnlock = new Set();
    for (const arr of ctx.byPattern.values()) {
      for (const c of arr) {
        if (seenUnlock.has(c.root)) continue;
        const p = patternById(c.patternId);
        if (!p) continue;
        seenUnlock.add(c.root);
        const sib = knownByRoot.get(c.root) || null;
        unlocks.push({
          word: c.word,
          bare: c.bare,
          translit: c.translit,
          root: c.root,
          letters: displayRootLetters([...c.root].join(' ')),
          wazn: p.wazn,
          tendency: p.tendency,
          gloss: c.gloss,
          knownSib: sib?.word || '',
          knownSibGloss: sib?.gloss ? shortGloss(sib.gloss, 42) : '',
          inTexts: !!c.inTexts,
          sentence: c.sentence || '',
        });
        if (unlocks.length >= 4) break;
      }
      if (unlocks.length >= 4) break;
    }
  }

  return { recent, missed, unlocks };
}

/** Builds a filterable Root Atlas covering every root the student has saved, encountered, or decoded. */
export function buildRootAtlas({ cards = null, texts = [], filter = 'all' } = {}) {
  const list = cards || cardsProvider() || [];
  learnDb.decodeLog ||= [];
  const meta = new Map();
  const touch = (rawRoot, at = 0) => {
    const rk = compactRoot(rawRoot);
    if (rk.length < 2 || rk.length > 4) return null;
    let m = meta.get(rk);
    if (!m) {
      m = {
        root: rk,
        letters: displayRootLetters([...rk].join(' ')),
        rootType: rootType(rk),
        lastAt: 0,
        savedWords: [],
        encounters: 0,
        knownForms: new Set(),
        seenForms: new Set(),
        weakForms: new Set(),
        missedCount: 0,
      };
      meta.set(rk, m);
    }
    if (at > m.lastAt) m.lastAt = at;
    return m;
  };

  for (const c of list) {
    const m = touch(c.root || '', c.created || 0);
    if (!m) continue;
    const w = c.w || c.head || '';
    if (w && !m.savedWords.some(x => norm(x.word) === norm(w))) m.savedWords.push({ word: w, gloss: shortGloss(c.gloss || '', 36) });
    const f = detectVerbForm(w, c.head || w, m.letters);
    if (f) m.knownForms.add(f);
  }
  for (const e of learnDb.encounters || []) {
    const m = touch(e.root || e.rootLetters || '', e.at || 0);
    if (!m) continue;
    m.encounters += 1;
    if (e.feats?.form) m.seenForms.add(e.feats.form);
  }
  for (const d of learnDb.decodeLog) {
    const m = touch(d.root || '', d.at || 0);
    if (!m) continue;
    if (d.form) {
      if (d.formOk === false) m.weakForms.add(d.form);
      else if (d.rootOk && d.formOk) m.knownForms.add(d.form);
      else m.seenForms.add(d.form);
    }
    if (!d.bypassed && (!d.rootOk || d.formOk === false || d.conjOk === false)) m.missedCount += 1;
  }

  const allItems = [];
  for (const m of meta.values()) {
    const hw = hwRootEntry(m.root);
    const rid = hw?.[0];
    const quran = hw?.[5] || 0;
    const dictForms = rid ? (state.formsBy.get(rid) || []).map(f => ({
      roman: f[1],
      word: f[2] || '',
      sense: VERB_PATTERNS[f[1]]?.sense || '',
      status: m.weakForms.has(f[1]) ? 'weak' : m.knownForms.has(f[1]) ? 'known' : m.seenForms.has(f[1]) ? 'seen' : 'unseen',
    })) : [];
    const partial = m.savedWords.length > 0 && dictForms.some(f => f.status === 'unseen');
    const weak = m.rootType !== 'sound' || m.missedCount > 0 || m.weakForms.size > 0;
    const freq = quran >= 10 || m.encounters >= 3;
    const core = hw ? hwRootGloss(hw, 10) : '';
    allItems.push({
      root: m.root,
      letters: m.letters,
      rootType: m.rootType,
      rtLabel: ROOT_TYPE_META[m.rootType]?.label || 'Sound',
      core,
      rid,
      quran,
      encounters: m.encounters,
      savedWords: m.savedWords.slice(0, 3),
      dictForms: dictForms.slice(0, 8),
      partial,
      weak,
      freq,
      lastAt: m.lastAt,
    });
  }

  allItems.sort((a, b) => (b.lastAt - a.lastAt) || (b.savedWords.length - a.savedWords.length) || (b.quran - a.quran));
  const counts = {
    all: allItems.length,
    partial: allItems.filter(x => x.partial).length,
    weak: allItems.filter(x => x.weak).length,
    freq: allItems.filter(x => x.freq).length,
  };
  const filtered = filter === 'partial' ? allItems.filter(x => x.partial)
    : filter === 'weak' ? allItems.filter(x => x.weak)
    : filter === 'freq' ? allItems.filter(x => x.freq)
    : allItems;

  return { counts, items: filtered.slice(0, 60) };
}

/** Form I–X semantic map rows for a Hans Wehr root id. */
export function getRootFormsSummary(rid, highlightForm = '') {
  if (!rid || !state.formsBy) return [];
  const raw = state.formsBy.get(rid) || [];
  return raw.map(f => ({
    roman: f[1],
    arabic: f[2] || '',
    wazn: VERB_PATTERNS[f[1]]?.wazn || '',
    sense: VERB_PATTERNS[f[1]]?.sense || '',
    gloss: f[3] ? hwGloss(f[3], '', 8) : '',
    html: f[3] || '',
    active: highlightForm && highlightForm.toUpperCase() === f[1],
  }));
}
