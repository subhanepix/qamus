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
import {
  rootType, ROOT_TYPE_META, featuresFor, BUCKETS, bucketsFor, featuresComplete, resolveRootLetters, chooseRootLetters,
  describeFeatures, makeSarfDistractors, makeTashkilDistractors, displayRootLetters, formFromLemma, normalizeRootLetters,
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
  return { v: VERSION, words: {}, roots: {}, sessions: [], encounters: [], skills: {}, flaggedLog: [], settings: { scaffold: 'smart' } };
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
const TRANSLIT_RE = /[āīūēōḥḍṣṭẓġšḏṯʿʾ‘’'ʼ\u0600-\u06FF]/i;
// First Latin letters a Hans Wehr transliteration can start with, per Arabic first letter (diacritics stripped).
const TRANSLIT_FIRST = {
  'ا': 'aiu', 'أ': 'aiu', 'إ': 'i', 'آ': 'a', 'ء': 'aiu', 'ب': 'b', 'ت': 't', 'ث': 't', 'ج': 'gj', 'ح': 'h', 'خ': 'kh',
  'د': 'd', 'ذ': 'd', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 's', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'aiu',
  'غ': 'g', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'wu', 'ي': 'yi',
};
const ROMAN_TOKEN_RE = /^(?:II|III|IV|V|VI|VII|VIII|IX|X)$/;
const asciiFold = w => w.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[‘’'ʿʾ`]/g, '');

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

  const weakIds = new Set(rankWeakSpots({ limit: 4 }).sarfSpots.map(s => s.id));
  let inferredTrip = 'word';
  if (isKnownHeadword && (feats.proclitics?.length || feats.attachedPronoun)) inferredTrip = 'prefix';
  else if (buckets.some(b => weakIds.has(b))) inferredTrip = 'form';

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
    trip: inferredTrip,
    tripExplicit: false,
    gate: gate || null,
    analyzed: false,
    verified: false,
    parseAmbiguous: !!parseAmbiguous,
    flagged: false,
  };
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
  if (!enc.tripExplicit && analysis.contextNote) {
    enc.trip = 'meaning';
  }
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

export function setEncounterTrip(encounterId, trip) {
  if (!['word', 'prefix', 'form', 'meaning'].includes(trip)) return null;
  const enc = learnDb.encounters.find(e => e.id === encounterId);
  if (!enc) return null;
  enc.trip = trip;
  enc.tripExplicit = true;
  persistLearn();
  return enc;
}

export function getEncounter(encounterId) {
  return encounterId ? learnDb.encounters.find(e => e.id === encounterId) || null : null;
}

/** SM-2 scheduler for Learn skills (`root:<r>`, `sarf:<bucket>`, `tashkil:<id>`), kept out of synced cards. */
export function scheduleSkill(skillId, kind, key, grade, dry = false) {
  const now = Date.now();
  const base = learnDb.skills[skillId] || {
    id: skillId, kind, key, reps: 0, ivl: 0, ease: 2.5, due: 0, lapses: 0, last: 0,
  };
  const s = { ...base };
  if (grade === 1) {
    s.reps = 0;
    s.lapses = (s.lapses || 0) + (dry ? 0 : 1);
    s.ivl = 0;
    s.due = now + 10 * 60000;
    s.ease = Math.round(Math.max(1.3, s.ease - 0.2) * 100) / 100;
    s.last = now;
  } else {
    s.reps = (s.reps || 0) + 1;
    let ivl;
    if (s.reps === 1) ivl = grade === 4 ? 3 : 1;
    else if (s.reps === 2) ivl = grade === 2 ? 2 : grade === 3 ? 4 : 7;
    else ivl = Math.round(s.ivl * (grade === 2 ? 1.2 : grade === 3 ? s.ease : s.ease * 1.35));
    s.ease = Math.round(Math.max(1.3, s.ease + (grade === 2 ? -0.15 : grade === 4 ? 0.15 : 0)) * 100) / 100;
    s.ivl = Math.max(1, ivl);
    s.due = now + s.ivl * DAY_MS;
    s.last = now;
  }
  if (!dry) {
    learnDb.skills[skillId] = s;
    persistLearn();
  }
  return s;
}

export function previewSkillInterval(skillId, kind, key, grade) {
  const next = scheduleSkill(skillId, kind, key, grade, true);
  const d = next.due - Date.now();
  return d < 36e5 ? `${Math.round(d / 6e4)}m` : d < DAY_MS ? `${Math.round(d / 36e5)}h` : `${Math.round(d / DAY_MS)}d`;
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

// A sarf slip only counts when the learner didn't say it was the word or its meaning that tripped them.
const sarfTripFits = (e, bucketId) => !e.tripExplicit || e.trip === 'form'
  || (e.trip === 'prefix' && (bucketId === 'proclitics' || bucketId === 'attached-pron'));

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
  const encs = learnDb.encounters || [];

  // 1. Ṣarf bucket ranking (verified, complete, non-flagged encounters only)
  const sarfSpots = BUCKETS.map(b => {
    const hits = dedupeEncounters(encs.filter(e => (e.buckets || []).includes(b.id) && isDrillEligible(e, 'sarf') && sarfTripFits(e, b.id)));
    // One click is not a weak spot: wait for a second slip, or one you tagged yourself as a form/prefix problem.
    if (hits.length < 2 && !hits.some(e => e.tripExplicit)) return null;
    const recentWeek = hits.filter(e => now - e.at <= WEEK_MS).length;
    const explicit = hits.filter(e => e.tripExplicit).length;
    let score = 0;
    for (const e of hits) {
      const recency = now - e.at <= WEEK_MS ? 1.5 : 0.7;
      const chipBoost = e.tripExplicit ? 2.0 : 1.0;
      const tripMatch = (e.trip === 'form' || (b.id === 'proclitics' && e.trip === 'prefix') || (b.id === 'attached-pron' && e.trip === 'prefix')) ? 1.4 : 1.0;
      score += recency * chipBoost * tripMatch;
    }
    return {
      kind: 'sarf',
      id: b.id,
      skillId: `sarf:${b.id}`,
      bucket: b,
      total: hits.length,
      recentWeek,
      explicit,
      score,
      evidence: `Tripped you ${hits.length}×${recentWeek ? ` (${recentWeek} this week)` : ''}`,
      encounters: [...hits].sort((x, y) => y.at - x.at),
    };
  }).filter(Boolean).sort((a, b) => b.score - a.score || b.total - a.total);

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
    unvoweledSentence: unvoweledText(enc.sentence),
    meaningHere: enc.meaningHere || '',
    contextNote: enc.contextNote || '',
    featLabel: describeFeatures(enc.feats),
    choices: shuffleChoices([voc, ...dist.slice(0, 3)]),
  };
}

export function buildLearnSession({ texts = [], cards = [], mode = 'mixed', focus = null, maxItems = 10 } = {}) {
  const now = Date.now();
  const { allSarfSpots, allRootSpots } = rankWeakSpots({ texts, cards, limit: 12 });
  const isDue = skillId => {
    const s = learnDb.skills[skillId];
    return !s || (s.due || 0) <= now;
  };

  if (focus?.kind === 'sarf') {
    const sp = allSarfSpots.find(s => s.id === focus.key);
    const items = sp ? [buildSarfItem(sp)].filter(it => it.questions.length > 0) : [];
    return { mode: 'sarf', focus, items, idx: 0, subIdx: 0, picked: null, revealed: false, done: false, graded: 0 };
  }
  if (focus?.kind === 'root') {
    const sp = allRootSpots.find(r => r.root === focus.key);
    const items = sp ? [buildRootItem(sp)] : [];
    return { mode: 'root', focus, items, idx: 0, subIdx: 0, picked: null, revealed: false, done: false, graded: 0 };
  }

  const rootItems = allRootSpots.map(buildRootItem).filter(it => it.quiz || it.sightings.length);
  const sarfItems = allSarfSpots.map(buildSarfItem).filter(it => it.questions.length > 0);
  const tashkilItems = [];
  const seenTash = new Set();
  for (const e of [...(learnDb.encounters || [])].reverse()) {
    const k = norm(e.word);
    if (!k || seenTash.has(k)) continue;
    const ti = buildTashkilItem(e);
    if (ti) {
      seenTash.add(k);
      tashkilItems.push(ti);
    }
    if (tashkilItems.length >= 6) break;
  }

  const orderByDue = arr => [
    ...arr.filter(it => isDue(it.skillId)),
    ...arr.filter(it => !isDue(it.skillId)),
  ];

  let items = [];
  if (mode === 'root') items = orderByDue(rootItems);
  else if (mode === 'sarf') items = orderByDue(sarfItems);
  else if (mode === 'tashkil') items = orderByDue(tashkilItems);
  else {
    const rQ = orderByDue(rootItems);
    const sQ = orderByDue(sarfItems);
    const tQ = orderByDue(tashkilItems);
    while (items.length < maxItems && (rQ.length || sQ.length || tQ.length)) {
      if (sQ.length && items.length < maxItems) items.push(sQ.shift());
      if (rQ.length && items.length < maxItems) items.push(rQ.shift());
      if (tQ.length && items.length < maxItems) items.push(tQ.shift());
    }
  }

  return {
    mode,
    focus: null,
    items: items.slice(0, maxItems),
    idx: 0,
    subIdx: 0,
    picked: null,
    revealed: false,
    done: false,
    graded: 0,
  };
}

export function learnDueCount({ texts = [], cards = [] } = {}) {
  // Count what a session can actually drill, so the sidebar badge matches "Start session (n)".
  const now = Date.now();
  const session = buildLearnSession({ texts, cards, maxItems: 50 });
  return session.items.filter(it => {
    const sk = learnDb.skills[it.skillId];
    return !sk || (sk.due || 0) <= now;
  }).length;
}
