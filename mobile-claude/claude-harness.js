// Claude-Oriented Arabic Harness for Qamus Mobile & Qalam Web (BYOK + Global Shared Cache)
// Security guarantees:
// - API key is stored ONLY in browser localStorage (or sessionStorage) on this device.
// - Never written to IndexedDB, never exported, never synced to any account or Worker server.
// - Sent directly from this browser to https://api.anthropic.com via Anthropic's
//   official client-side BYOK header (`anthropic-dangerous-direct-browser-access: true`).
// - Only public book grammar cache entries and optional word flags talk to the Cloudflare Worker.

import { getDisciplineProfile } from './qalam-books.js';

const API_URL = 'https://api.anthropic.com/v1/messages';
const MODELS_URL = 'https://api.anthropic.com/v1/models';
const ANTHROPIC_VERSION = '2023-06-01';

export const HARNESS_VERSION = 'qalam-v2.0';
export const SHARED_CACHE_URL = 'https://qamus-sync.subhansajid360.workers.dev';

const LS_KEY = 'qamus.mobile.anthropicKey.v1';
const LS_STORAGE_MODE = 'qamus.mobile.keyStorageMode.v1'; // 'device' | 'session'
const LS_AI_PREFS = 'qamus.mobile.aiPrefs.v1';
const LS_ANALYSIS_CACHE = 'qamus.mobile.analysisCache.v1';

export const MODEL_PRESETS = {
  haiku_fast: {
    id: 'haiku_fast',
    label: 'Haiku 5.5 · Fast',
    short: 'Haiku 5.5',
    model: 'claude-haiku-5-5',
    extra: { thinking: { type: 'disabled' } },
    maxTokens: 1000,
    pin: 0.10,
    pout: 0.50,
    desc: '~1.5–2.5s · ultra-cheap (~$0.0002/tap)',
  },
  haiku_think: {
    id: 'haiku_think',
    label: 'Haiku 5.5 · Thinking',
    short: 'Haiku 5.5 (Think)',
    model: 'claude-haiku-5-5',
    extra: { output_config: { effort: 'low' } },
    maxTokens: 2200,
    pin: 0.10,
    pout: 0.50,
    desc: '~4–6s · light reasoning (~$0.0005/tap)',
  },
  sonnet_deep: {
    id: 'sonnet_deep',
    label: 'Sonnet 5.5 · Deep',
    short: 'Sonnet 5.5',
    model: 'claude-sonnet-5-5',
    extra: null, // computed per model ID: sonnet-5* uses thinking.type='between_tools', older uses 'disabled'
    maxTokens: 1100,
    pin: 3.00,
    pout: 15.00,
    desc: '~2–3s · strongest classical iʿrāb (~$0.004/tap)',
  },
};

export const OCR_MODEL = 'claude-haiku-5-5';

function safeStorage(kind) {
  try {
    return kind === 'session' ? globalThis.sessionStorage : globalThis.localStorage;
  } catch {
    return null;
  }
}

// ---------- Device-Only Key Storage (Zero Account Sync) ----------
export function getKeyStorageMode() {
  const ls = safeStorage('local');
  try {
    return ls?.getItem(LS_STORAGE_MODE) === 'session' ? 'session' : 'device';
  } catch {
    return 'device';
  }
}

export function setKeyStorageMode(mode) {
  const m = mode === 'session' ? 'session' : 'device';
  const existing = getApiKey();
  const ls = safeStorage('local');
  const ss = safeStorage('session');
  try {
    ls?.setItem(LS_STORAGE_MODE, m);
    ls?.removeItem(LS_KEY);
    ss?.removeItem(LS_KEY);
    if (existing) {
      (m === 'session' ? ss : ls)?.setItem(LS_KEY, existing);
    }
  } catch {}
}

export function getApiKey() {
  const ls = safeStorage('local');
  const ss = safeStorage('session');
  try {
    return (ss?.getItem(LS_KEY) || ls?.getItem(LS_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setApiKey(rawKey, mode = getKeyStorageMode()) {
  const clean = String(rawKey || '').trim();
  const ls = safeStorage('local');
  const ss = safeStorage('session');
  try {
    ls?.removeItem(LS_KEY);
    ss?.removeItem(LS_KEY);
    ls?.setItem(LS_STORAGE_MODE, mode === 'session' ? 'session' : 'device');
    if (clean) {
      (mode === 'session' ? ss : ls)?.setItem(LS_KEY, clean);
    }
  } catch {}
}

export function clearApiKey() {
  try {
    safeStorage('local')?.removeItem(LS_KEY);
    safeStorage('session')?.removeItem(LS_KEY);
  } catch {}
}

export function hasApiKey() {
  return getApiKey().length > 10;
}

export function getAiPrefs() {
  const defaults = {
    preset: 'haiku_fast',
    autoAnalyze: true,
    useSharedCache: true,
    sonnetModel: MODEL_PRESETS.sonnet_deep.model,
  };
  try {
    const saved = JSON.parse(safeStorage('local')?.getItem(LS_AI_PREFS) || 'null');
    if (saved && typeof saved === 'object') {
      const p = MODEL_PRESETS[saved.preset] ? saved.preset : defaults.preset;
      return {
        preset: p,
        autoAnalyze: saved.autoAnalyze !== false,
        useSharedCache: saved.useSharedCache !== false,
        sonnetModel: typeof saved.sonnetModel === 'string' && saved.sonnetModel.trim()
          ? saved.sonnetModel.trim()
          : defaults.sonnetModel,
      };
    }
  } catch {}
  return defaults;
}

export function saveAiPrefs(patch) {
  const next = { ...getAiPrefs(), ...patch };
  try { safeStorage('local')?.setItem(LS_AI_PREFS, JSON.stringify(next)); } catch {}
  return next;
}

// ---------- Session Spend Meter (in-memory, never leaves device) ----------
export const sessionStats = {
  taps: 0,
  cacheHits: 0,
  sharedHits: 0,
  scans: 0,
  inputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  outputTokens: 0,
  estCostUsd: 0,
};

function recordUsage(model, usage, kind = 'tap') {
  const inT = usage?.input_tokens || 0;
  const cwT = usage?.cache_creation_input_tokens || 0;
  const crT = usage?.cache_read_input_tokens || 0;
  const outT = usage?.output_tokens || 0;
  const isHaiku55 = String(model).includes('haiku-5-5');
  const pin = isHaiku55 ? 0.10 : (String(model).includes('haiku') ? 1.00 : 3.00);
  const pout = isHaiku55 ? 0.50 : (String(model).includes('haiku') ? 5.00 : 15.00);
  const cost =
    (inT / 1e6) * pin +
    (cwT / 1e6) * (pin * 1.25) +
    (crT / 1e6) * (pin * 0.10) +
    (outT / 1e6) * pout;

  if (kind === 'scan') sessionStats.scans += 1;
  else sessionStats.taps += 1;
  if (crT > 0) sessionStats.cacheHits += 1;
  sessionStats.inputTokens += inT;
  sessionStats.cacheWriteTokens += cwT;
  sessionStats.cacheReadTokens += crT;
  sessionStats.outputTokens += outT;
  sessionStats.estCostUsd += cost;
  return cost;
}

// ---------- Deterministic 0ms Footnote Extractor ----------
export function extractFootnotes(pageText) {
  if (!pageText) return '';
  const raw = String(pageText);
  const lines = raw.split(/\r?\n/);
  const out = [];
  let afterDivider = false;
  for (const r of lines) {
    const s = r.trim();
    if (!s) continue;
    if (/^[-_—─]{3,}$/.test(s)) {
      afterDivider = true;
      continue;
    }
    if (afterDivider || /^[\(\[（]?\^?[٠-٩0-9]+[\)\]）]\s*\S/.test(s)) {
      out.push(s.replace(/^\(\^([٠-٩0-9]+)\)/, '($1)'));
    }
  }
  return out.join('\n').slice(0, 2000);
}

// ---------- Printed-Harakat Helpers & Deterministic Pre/Post Validators ----------
const HARAKAT_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g;
const stripHarakat = s => String(s || '').replace(HARAKAT_RE, '');
const AR_SKELETON = s => stripHarakat(s).replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي');

export function detectGoverningPreposition(sentence, word, occurrence = 1) {
  if (!sentence || !word) return null;
  const tokens = String(sentence).match(/[\u0621-\u064A\u0671\u064B-\u065F\u0670\u0640]+/g) || [];
  const targetNorm = AR_SKELETON(word);
  let seen = 0;
  let targetIdx = -1;
  for (let i = 0; i < tokens.length; i++) {
    if (AR_SKELETON(tokens[i]) === targetNorm) {
      seen += 1;
      if (seen === (occurrence || 1)) {
        targetIdx = i;
        break;
      }
    }
  }
  if (targetIdx <= 0) return null;
  const prevRaw = tokens[targetIdx - 1];
  const prevNorm = AR_SKELETON(prevRaw);
  if (prevNorm === 'من') {
    // Only treat من as preposition when explicitly vocalized مِن / مِنْ or NOT standalone relative مَنْ.
    if (prevRaw.includes('\u0650') && !prevRaw.includes('\u064E')) return 'من';
    return null;
  }
  if (['في', 'علي', 'عن', 'الي'].includes(prevNorm)) {
    return prevNorm === 'الي' ? 'إلى' : prevNorm === 'علي' ? 'على' : prevNorm;
  }
  return null;
}

export function filterParsesWithPreposition(parses = [], prep = null) {
  if (!prep || !parses.length) return { parses, indexMap: parses.map((_, i) => i) };
  const nonVerbs = [];
  const map = [];
  parses.forEach((p, origIdx) => {
    const cat = String(p?.tag || p?.stem?.[1] || p?.segments?.find(s => s.role === 'stem')?.tag || '');
    if (!/^(PV|IV|CV)/.test(cat)) {
      nonVerbs.push(p);
      map.push(origIdx);
    }
  });
  if (!nonVerbs.length) return { parses, indexMap: parses.map((_, i) => i) };
  return { parses: nonVerbs, indexMap: map };
}

function enforceGenitiveEnding(voc, posText, arabicTag, prep) {
  if (!prep || !voc) return voc;
  const combined = `${posText} ${arabicTag}`.toLowerCase();
  const isNounOrAdj = /noun|adjective|participle|اسم|صفة|مصدر/.test(combined) && !/verb|pronoun|particle|proper|فعل|ضمير|حرف|علم/.test(combined);
  if (!isNounOrAdj) return voc;
  const bare = stripHarakat(voc);
  if (/(?:ون|ين|ان|ا|ى|ه|ها|هم|هما|هن|ك|كم|كما|كن|نا|ني)$/.test(bare)) return voc;
  if (voc.endsWith('\u064C')) return voc.slice(0, -1) + '\u064D'; // ـٌ -> ـٍ
  if (bare.startsWith('ال') && voc.endsWith('\u064F')) return voc.slice(0, -1) + '\u0650'; // الـ...ُ -> الـ...ِ
  return voc;
}

function hasPrintedPassivePattern(word) {
  const s = String(word || '');
  return /\u064F[^\u064B-\u065F]*[\u0621-\u064A]\u0650/.test(s);
}

function splitArabicLetters(s) {
  const out = [];
  for (const ch of String(s || '')) {
    if (/[\u064B-\u065F\u0670]/.test(ch)) {
      if (out.length) out[out.length - 1].marks += ch;
    } else {
      out.push({ base: ch, marks: '' });
    }
  }
  return out;
}

export function preservePrintedHarakat(modelVoc, sourceWord) {
  if (!modelVoc || !sourceWord) return modelVoc || sourceWord || '';
  if (stripHarakat(modelVoc) !== stripHarakat(sourceWord)) return modelVoc;
  const srcL = splitArabicLetters(sourceWord);
  const modL = splitArabicLetters(modelVoc);
  if (srcL.length !== modL.length) return modelVoc;

  const merged = srcL.map((sl, i) => {
    let marks = sl.marks || modL[i].marks;
    if (i === 0 && !sl.marks && (sl.base === 'ف' || sl.base === 'و') && srcL[1]?.marks.includes('\u064F') && marks === '\u064F') {
      marks = '\u064E';
    }
    return sl.base + marks;
  });
  return merged.join('');
}

function isGrammarOnlyNote(note) {
  const s = String(note || '').trim();
  if (!s) return true;
  if (/^(null|none|n\/a|-)$/i.test(s)) return true;
  const lower = s.toLowerCase();
  const hasGrammarMeta = /\b(passive|active|past tense|present tense|imperfect|imperative|nominative|accusative|genitive|jussive|subjunctive|i[ʿ']r[aā]b|mubtada|khabar|f[aā][ʿ']il|maf[ʿ']ul)\b/.test(lower);
  const hasMeaningSignal = /\b(means?|sense|figurative|metaphor|technical|fiqh|legal|ritual|idiom|rather than|instead of|usually|literally|preposition|accompanied by|indicates)\b/.test(lower);
  return hasGrammarMeta && !hasMeaningSignal;
}

export function anchorAnalysis(raw, sourceWord, meta = {}) {
  let voc = preservePrintedHarakat(raw.vocalized || sourceWord, sourceWord);
  let posEn = String(raw.posEnglish || '').trim();
  let posAr = String(raw.posArabic || '').trim();
  const role = String(raw.syntaxRole || '').trim();
  let ambiguityNote = raw.uncertaintyNote ? String(raw.uncertaintyNote).trim() : null;
  if (ambiguityNote && /^(null|none|n\/a)$/i.test(ambiguityNote)) ambiguityNote = null;

  let contextNote = raw.contextualNote ? String(raw.contextualNote).trim() : null;
  if (isGrammarOnlyNote(contextNote)) contextNote = null;

  // Guard 1: Fem. past -تْ without imperfect prefix (ي/ت/أ/ن) cannot be labeled Present/Imperfect.
  const vocSkel = AR_SKELETON(voc);
  const endsFemTa = /(?:تْ|تِ|ت)$/.test(voc);
  const strippedProclitic = vocSkel.replace(/^[وفلس]+/, '');
  if (endsFemTa && strippedProclitic.length >= 3 && !/^[يتأن]/.test(strippedProclitic)) {
    if (/imperfect|present/i.test(posEn)) {
      posEn = posEn.replace(/Imperfect|Present/gi, 'Past');
      posAr = posAr.replace(/مضارع/g, 'ماضٍ');
    }
  }

  // Guard 2: Printed passive harakat (فلُدِغَ / نُشِطَ) verification
  const isPassiveOutput =
    /passive|مجهول/i.test(`${posEn} ${posAr} ${role}`) ||
    (Array.isArray(raw.syntaxArguments) && raw.syntaxArguments.some(a => /deputy|نائب/i.test(String(a?.relation || ''))));

  if (hasPrintedPassivePattern(sourceWord) && !isPassiveOutput && /verb|فعل/i.test(`${posEn} ${posAr}`)) {
    ambiguityNote = (ambiguityNote ? ambiguityNote + ' · ' : '') +
      'Printed harakat indicate passive voice (مبني للمجهول); tap Deep to verify.';
  }

  // Guard 3: Simple genitive correction after governing preposition
  if (meta.governingPreposition) {
    voc = enforceGenitiveEnding(voc, posEn, posAr, meta.governingPreposition);
  }

  const rawIdx = typeof raw.parseIndex === 'number' && Number.isInteger(raw.parseIndex) ? raw.parseIndex : null;
  const maxParses = typeof meta.parsesLength === 'number' ? meta.parsesLength : 99;
  const validIdx = rawIdx !== null && rawIdx >= 0 && rawIdx < maxParses ? rawIdx : null;

  return {
    vocalized: voc || sourceWord,
    diacritizedLine: String(raw.vocalizedClause || '').trim(),
    clauseTranslation: String(raw.clauseTranslation || '').trim(),
    root: raw.root ? String(raw.root).trim() : null,
    partOfSpeech: posEn,
    arabicTag: posAr,
    parseIndex: validIdx,
    meaningHere: String(raw.contextualMeaning || '').trim(),
    contextNote,
    syntaxRole: role,
    actingOnIt: Array.isArray(raw.modifiersActingOnIt) ? raw.modifiersActingOnIt.filter(Boolean) : [],
    arguments: Array.isArray(raw.syntaxArguments) ? raw.syntaxArguments.filter(Boolean) : [],
    ambiguityNote,
    harnessVersion: HARNESS_VERSION,
    provider: 'claude',
    modelId: meta.modelId || '',
    presetId: meta.presetId || '',
    presetLabel: meta.presetLabel || '',
    wallSec: meta.wallSec || 0,
    cachedPrompt: !!meta.cachedPrompt,
    localCacheHit: !!meta.localCacheHit,
    sharedCacheHit: !!meta.sharedCacheHit,
    estCostUsd: meta.estCostUsd || 0,
    morphVerified: validIdx !== null,
  };
}

// ---------- Cached System Prompt (Qalam Classical Arabic + Discipline + I'rab Guardrails) ----------
export const CLAUDE_HARNESS_SYS = `You are Qamus Morpho-Syntax Analyzer (${HARNESS_VERSION}), a rigorous classical Arabic grammar, morphology, and lexical analysis engine tailored to traditional Islamic texts (fiqh, tafsīr, ḥadīth, naḥw, ʿaqīdah, uṣūl, adab).

STRICT RULES:
1. Analyze ONLY the target word in its immediate clause, grounded in the book's discipline, extracted page footnotes, and retrieved dictionary entries. No sermonizing or padding.
2. CLAUSE BOUNDARY DISCIPLINE:
   - \`clauseTranslation\` & \`vocalizedClause\`: Translate and vocalize ONLY the clause containing Target Word. If the Target Line straddles two separate clauses (e.g. across ، or ؛ or ﴿…﴾), exclude the unrelated clause.
3. FIELD DISCIPLINE:
   - \`contextualMeaning\`: <=12 words for the target word ONLY. If a page footnote or textbook discipline gives it a technical sense (e.g. قضاء = making up a missed act; مرفوع = attributed to the Prophet ﷺ; متعلّق = syntactically linked), ALWAYS honor that technical sense!
   - \`contextualNote\`: 1–2 crisp sentences ONLY if context, discipline/madhhab, fixed phrase, or governing particle shifts the MEANING from the base dictionary gloss (state base sense + specialized sense here). Meaning only — NEVER discuss voice, tense, form, or iʿrāb here! Otherwise MUST be null.
   - \`syntaxRole\`: 3–10 words with exact Arabic iʿrāb term in parentheses.
   - \`modifiersActingOnIt\`: <=2 governing particles/prepositions directly acting on the target (include \`effect\` on meaning/syntax).
   - \`syntaxArguments\`: <=2 direct grammatical partners from the clause (\`note\`: 4–12 words or null).
4. PRINTED HARAKAT & VOICE:
   - Copy explicit printed harakat on Target Word verbatim into \`vocalized\` (e.g. فلُدِغَ -> فَلُدِغَ, never alter prefix فَ to فُ).
   - Unvoweled verbs are ACTIVE unless syntax or passive harakat (ُ...ِ) require passive; active verbs get active glosses.
   - Only if the target token is clearly an OCR typo with 0 valid dictionary parses (1–2 garbled letters), set \`vocalized\` & \`root\` to the intended word in context and note the typo in \`uncertaintyNote\`. Never alter real Arabic words.
5. CLASSICAL IʿRĀB GUARDRAILS:
   - Passive verb (\`مبني للمجهول\`): promoted subject = Deputy Subject (\`نائب فاعل\`), NEVER Direct Object (\`مفعول به\`).
   - Doubly-transitive passive (\`أعطى/آتى/كسا/منح\`): nominative recipient = \`نائب فاعل\`; second object = \`مفعول به ثانٍ\`.
   - Prepositional phrase (\`جار ومجرور\`): label as \`Prepositional complement (متعلّق / جار ومجرور)\`, NEVER \`Direct Object (مفعول به)\`.
   - Negated fronted prepositional clause (\`ما + شبه جملة + نكرة\`): delayed indefinite noun = NOMINATIVE (\`مبتدأ مؤخر مرفوع\`).
   - After \`إِنَّ\`, prefixed \`لَـ\` on predicate = \`اللام المزحلقة\` before nominative \`خبر إنَّ\`.
   - Exhortative/reproachful \`أَلَّا / هَلَّا\` + past verb = \`حرف تحضيض وتوبيخ\`.
   - In terse tafsīr (e.g. Jalālayn), an interlinear lexical gloss explaining a bracketed Qurʾānic phrase acts as exegetical paraphrase (\`تفسير / بدل / خبر\`) — note both Qurʾānic context and the commentator's syntax role.
   - Set \`parseIndex\` ONLY when root, POS, voice, AND tense/mood match your analysis; otherwise null.

OUTPUT FORMAT:
Return ONLY one valid JSON object (no markdown fences, no commentary) with these exact keys:
{"clauseTranslation":string,"contextualMeaning":string,"contextualNote":string|null,"modifiersActingOnIt":[{"particle":string,"role":string,"effect":string}],"parseIndex":integer|null,"posArabic":string,"posEnglish":string,"root":string|null,"syntaxArguments":[{"relation":string,"arabic":string,"note":string|null}],"syntaxRole":string,"uncertaintyNote":string|null,"vocalized":string,"vocalizedClause":string}`;

const DIRECT_VISION_OCR_PROMPT = `Transcribe ALL Arabic text visible in this book page image verbatim, line by line.
STRICT RULES:
- Transcribe ONLY what is visibly printed in the image: keep exact spelling, hamzas, Qur'anic brackets ﴿...﴾, classical ligatures (ﷺ), and footnote numbers as plain (١), (٢).
- NEVER invent or add harakat/diacritics on letters that are printed unvoweled! ONLY include harakat/tashkeel that are visibly printed in the ink.
- For two-column poetry lines, keep each couplet on one line (first hemistich then second hemistich).
- Output ONLY the exact transcribed Arabic text (no explanations, no markdown fences, no commentary).`;

// ---------- Local LRU Analysis Cache ----------
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function loadCacheMap() {
  try {
    const arr = JSON.parse(safeStorage('local')?.getItem(LS_ANALYSIS_CACHE) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveCacheMap(arr) {
  try {
    safeStorage('local')?.setItem(LS_ANALYSIS_CACHE, JSON.stringify(arr.slice(0, 150)));
  } catch {}
}

function cacheKeyFor({ presetId, word, sentence, occurrence, bookContext }) {
  if (bookContext?.bookId && Number.isInteger(bookContext.tokenIdx) && bookContext.tokenIdx >= 0) {
    return `${HARNESS_VERSION}|${presetId}|q:${bookContext.bookId}:${bookContext.page || 1}:${bookContext.tokenIdx}`;
  }
  return `${HARNESS_VERSION}|${presetId}|${hashStr(sentence || '')}|${stripHarakat(word)}|${occurrence || 1}`;
}

export function getCachedAnalysis(params) {
  const k = cacheKeyFor(params);
  const found = loadCacheMap().find(x => x.k === k);
  return found ? { ...found.v, localCacheHit: true } : null;
}

function putCachedAnalysis(params, val) {
  const k = cacheKeyFor(params);
  const rest = loadCacheMap().filter(x => x.k !== k);
  rest.unshift({ k, t: Date.now(), v: val });
  saveCacheMap(rest);
}

export function clearAnalysisCache() {
  try { safeStorage('local')?.removeItem(LS_ANALYSIS_CACHE); } catch {}
}

// ---------- Global Shared Worker Cache + Flagging ----------
export async function fetchSharedCache({ bookId, page, tokenIdx, presetId = 'haiku_fast' }) {
  if (!bookId || !Number.isInteger(page) || page < 1 || !Number.isInteger(tokenIdx) || tokenIdx < 0) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1600);
  try {
    const u = `${SHARED_CACHE_URL}/cache/${encodeURIComponent(bookId)}/${page}/${tokenIdx}?v=${encodeURIComponent(HARNESS_VERSION)}&p=${encodeURIComponent(presetId)}`;
    const res = await fetch(u, { signal: ctrl.signal });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.cached || !data.analysis) return null;
    sessionStats.sharedHits += 1;
    return {
      ...data.analysis,
      presetLabel: data.analysis.presetLabel || data.preset || presetId,
      modelId: data.modelId || data.analysis.modelId || '',
      sharedCacheHit: true,
      localCacheHit: false,
      estCostUsd: 0,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function putSharedCache({ bookId, page, tokenIdx, word, presetId, analysis }) {
  if (!bookId || !Number.isInteger(page) || page < 1 || !Number.isInteger(tokenIdx) || tokenIdx < 0) return;
  if (!analysis || analysis.error || !analysis.vocalized || !analysis.meaningHere) return;
  const payload = {
    harnessVersion: HARNESS_VERSION,
    preset: presetId,
    word,
    analysis,
  };
  fetch(`${SHARED_CACHE_URL}/cache/${encodeURIComponent(bookId)}/${page}/${tokenIdx}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export async function flagAnalysis({ bookId = 'custom', page = 1, tokenIdx = 0, word, sentence = '', preset = '', analysis = {}, note = '' }) {
  const res = await fetch(`${SHARED_CACHE_URL}/flag`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bookId,
      page,
      tokenIdx,
      word,
      sentence,
      harnessVersion: HARNESS_VERSION,
      preset,
      analysis,
      note,
    }),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const d = await res.json(); msg = d?.error || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

// ---------- Classical Lexicon Context Gatherer ----------
const HTML_TAG_RE = /<[^>]+>/g;
const plainText = s => String(s || '').replace(HTML_TAG_RE, ' ').replace(/\s+/g, ' ').trim();

export async function gatherLexiconContext(model, word, loaders = {}) {
  const snippets = [];
  if (model?.answers?.length) {
    const hwLines = model.answers
      .slice(0, 3)
      .map(a => `${a.head || ''} (${a.label || 'Dict'}): ${plainText(a.html || a.gloss).slice(0, 200)}`)
      .filter(Boolean);
    if (hwLines.length) snippets.push(`[Qamus Lead Entries]: ${hwLines.join(' | ')}`);
  }

  const wordBare = stripHarakat(word);
  if (loaders.loadLaneEntries && model?.sources?.laneKeys?.length) {
    try {
      const k = model.sources.laneKeys[0];
      const entries = await loaders.loadLaneEntries(k);
      if (Array.isArray(entries) && entries.length) {
        const scored = entries.map(item => {
          const hwAr = stripHarakat(Array.isArray(item) ? item[0] : '');
          const body = plainText(Array.isArray(item) ? item[1] : item);
          const score = hwAr && (hwAr.includes(wordBare) || wordBare.endsWith(hwAr)) ? 2 : 0;
          return { score, hwAr, body };
        }).sort((a, b) => b.score - a.score);
        const laneTxt = scored.slice(0, 2).map(x => `${x.hwAr}: ${x.body.slice(0, 230)}`).join(' | ');
        if (laneTxt) snippets.push(`[Lane's Lexicon (${k})]: ${laneTxt.slice(0, 480)}`);
      }
    } catch {}
  }

  if (loaders.arShard && model?.sources?.arKeys) {
    for (const dictId of ['mukhtar', 'mufradat']) {
      const keys = model.sources.arKeys[dictId];
      if (!keys?.length) continue;
      try {
        const shard = await loaders.arShard(dictId, keys[0]);
        const entries = shard?.[keys[0]];
        if (Array.isArray(entries) && entries.length) {
          const txt = plainText(entries.join(' ')).slice(0, 280);
          const label = dictId === 'mukhtar' ? 'Mukhtar al-Sihah' : 'al-Mufradat';
          if (txt) snippets.push(`[${label} (${keys[0]})]: ${txt}`);
        }
      } catch {}
    }
  }

  return snippets.length
    ? snippets.join('\n')
    : '(No dictionary entry loaded — rely strictly on passage + footnotes.)';
}

// ---------- Core Anthropic Fetch ----------
async function anthropicFetch(apiKey, payload, signal) {
  const res = await fetch(API_URL, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      msg = err?.error?.message || msg;
    } catch {}
    if (res.status === 401) msg = 'Invalid Anthropic API key (401). Check your key in Claude AI Settings.';
    else if (res.status === 429) msg = 'Rate limit reached (429). Wait a moment and retry.';
    throw new Error(msg);
  }
  return res.json();
}

export async function testApiKey(apiKey) {
  const key = String(apiKey || getApiKey()).trim();
  if (!key) throw new Error('Enter an Anthropic API key first.');
  const res = await fetch(MODELS_URL, {
    method: 'GET',
    headers: {
      'x-api-key': key,
      'anthropic-version': ANTHROPIC_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true',
    },
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const d = await res.json(); msg = d?.error?.message || msg; } catch {}
    throw new Error(msg);
  }
  const data = await res.json();
  const ids = (data?.data || []).map(m => m.id);
  const latestSonnet = ids.find(id => /sonnet/i.test(id)) || MODEL_PRESETS.sonnet_deep.model;
  const hasHaiku55 = ids.some(id => id.includes('haiku-5-5'));
  saveAiPrefs({ sonnetModel: latestSonnet });
  return { ok: true, count: ids.length, latestSonnet, hasHaiku55 };
}

// ---------- Headless Analysis Runner (shared by browser UI and CLI eval scripts) ----------
export async function analyzeWordHeadless({
  apiKey,
  word,
  sentence,
  surrounding = '',
  occurrence = 1,
  pageText = '',
  model = null,
  loaders = {},
  bookContext = null,
  presetId = 'haiku_fast',
  sonnetModel = MODEL_PRESETS.sonnet_deep.model,
  signal = undefined,
}) {
  if (!apiKey) throw new Error('NO_KEY');
  const preset = MODEL_PRESETS[presetId] || MODEL_PRESETS.haiku_fast;
  const modelId = presetId === 'sonnet_deep' ? (sonnetModel || preset.model) : preset.model;

  const footnotes = extractFootnotes(pageText);
  const lexSnippet = await gatherLexiconContext(model, word, loaders);

  const govPrep = detectGoverningPreposition(sentence, word, occurrence);
  const allParses = model?.parses || [];
  const { parses: filteredParses, indexMap } = filterParsesWithPreposition(allParses, govPrep);

  const bwLines = filteredParses.map((p, i) => {
    const segs = (p.segments || []).map(s => `${s.ar} (${s.role}: ${s.gloss})`).join(' + ');
    return `[${i}] ${segs}${p.root ? ` · Root: ${p.root}` : ''}`;
  });
  const bwBlock = bwLines.length
    ? bwLines.join('\n')
    : '(None in Buckwalter table — determine morphology directly from context + dictionary.)';

  const pageBlockParts = [];
  if (bookContext?.bookId) {
    const prof = getDisciplineProfile(bookContext.discipline);
    const metaLines = [
      `Book: ${bookContext.titleEn || ''} (${bookContext.titleAr || ''})`,
      bookContext.author ? `Author: ${bookContext.author}` : '',
      bookContext.chapterHeading ? `Section: ${bookContext.chapterHeading}` : '',
      prof?.promptHint || '',
    ].filter(Boolean);
    pageBlockParts.push(`[Qalam Curriculum Context]\n${metaLines.join('\n')}`);
  }
  if (pageText && pageText.trim().length > 40) {
    pageBlockParts.push(`Current Page Text:\n${pageText.trim().slice(0, 6000)}`);
  }
  if (footnotes) {
    pageBlockParts.push(`Extracted Page Footnotes (authoritative lexical/editorial glosses):\n${footnotes}`);
  }
  const pageContextBlock = pageBlockParts.join('\n\n') || `Immediate Passage:\n${surrounding || sentence}`;

  const occNote = occurrence > 1 ? ` (specifically occurrence #${occurrence} in this line)` : '';
  const prepNote = govPrep ? `\nGoverning Preposition Detected Immediately Before Target: «${govPrep}» (word must be genitive / مجرور if declinable noun).` : '';
  const wordPrompt =
    `Immediate Passage:\n${surrounding || sentence}\n\n` +
    `Target Line:\n${sentence}\n\n` +
    `Target Word: ${word}${occNote}${prepNote}\n\n` +
    `Buckwalter Parses (pick index in \`parseIndex\`, or null if none fits):\n${bwBlock}\n\n` +
    `Retrieved Qamus Dictionary Entries:\n${lexSnippet}\n\n` +
    `Return the concise JSON analysis for "${word}" in the Target Line.`;

  const thinkingExtra = preset.extra
    ? preset.extra
    : (/sonnet-5/i.test(modelId)
      ? { thinking: { type: 'between_tools' } }
      : { thinking: { type: 'disabled' } });

  const payload = {
    model: modelId,
    max_tokens: preset.maxTokens,
    system: [
      {
        type: 'text',
        text: CLAUDE_HARNESS_SYS,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: pageContextBlock,
            cache_control: { type: 'ephemeral' },
          },
          {
            type: 'text',
            text: wordPrompt,
          },
        ],
      },
    ],
    ...thinkingExtra,
  };

  const t0 = Date.now();
  const data = await anthropicFetch(apiKey, payload, signal);
  const wallSec = Math.round((Date.now() - t0) / 10) / 100;
  const cost = recordUsage(modelId, data.usage, 'tap');

  const rawText = (data.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text || '')
    .join('')
    .trim();

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('Claude returned an unexpected non-JSON response. Tap Re-run to retry.');
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch {
    throw new Error('Could not parse grammar JSON. Tap Re-run to retry.');
  }

  // Map filtered parse index back to original model.parses index
  if (typeof parsed.parseIndex === 'number' && indexMap[parsed.parseIndex] !== undefined) {
    parsed.parseIndex = indexMap[parsed.parseIndex];
  }

  return anchorAnalysis(parsed, word, {
    modelId: data.model || modelId,
    presetId: preset.id,
    presetLabel: preset.short,
    wallSec,
    cachedPrompt: (data.usage?.cache_read_input_tokens || 0) > 0,
    estCostUsd: cost,
    governingPreposition: govPrep,
    parsesLength: allParses.length,
  });
}

// ---------- Browser Entry Point (checks Local Cache -> Global Shared Cache -> Claude API) ----------
export async function analyzeWordWithClaude({
  word,
  sentence,
  surrounding,
  occurrence = 1,
  pageText = '',
  model = null,
  loaders = {},
  bookContext = null,
  presetOverride = null,
  force = false,
  signal = undefined,
}) {
  const prefs = getAiPrefs();
  const presetId = presetOverride && MODEL_PRESETS[presetOverride] ? presetOverride : prefs.preset;

  if (!force) {
    const localHit = getCachedAnalysis({ presetId, word, sentence, occurrence, bookContext });
    if (localHit) return localHit;

    if (prefs.useSharedCache && bookContext?.bookId && Number.isInteger(bookContext.tokenIdx) && bookContext.tokenIdx >= 0) {
      const sharedHit = await fetchSharedCache({
        bookId: bookContext.bookId,
        page: bookContext.page || 1,
        tokenIdx: bookContext.tokenIdx,
        presetId,
      });
      if (sharedHit) {
        putCachedAnalysis({ presetId, word, sentence, occurrence, bookContext }, sharedHit);
        return sharedHit;
      }
    }
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('NO_KEY');
  }

  const analysis = await analyzeWordHeadless({
    apiKey,
    word,
    sentence,
    surrounding,
    occurrence,
    pageText,
    model,
    loaders,
    bookContext,
    presetId,
    sonnetModel: prefs.sonnetModel,
    signal,
  });

  putCachedAnalysis({ presetId, word, sentence, occurrence, bookContext }, analysis);

  if (prefs.useSharedCache && bookContext?.bookId && Number.isInteger(bookContext.tokenIdx) && bookContext.tokenIdx >= 0) {
    putSharedCache({
      bookId: bookContext.bookId,
      page: bookContext.page || 1,
      tokenIdx: bookContext.tokenIdx,
      word,
      presetId,
      analysis,
    });
  }

  return analysis;
}

// ---------- Direct Vision OCR (Camera Photo / Screenshot / PDF Page -> Haiku 5.5) ----------
export async function compressImageToJpeg(fileOrBlob, maxDim = 1650, quality = 0.86) {
  const url = URL.createObjectURL(fileOrBlob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not decode image.'));
      i.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1];
    return { base64, mediaType: 'image/jpeg', dataUrl, width: w, height: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function scanImageWithClaude({ base64, mediaType = 'image/jpeg', signal = undefined }) {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('NO_KEY');

  const payload = {
    model: OCR_MODEL,
    max_tokens: 4096,
    thinking: { type: 'disabled' },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: mediaType,
              data: base64,
            },
          },
          {
            type: 'text',
            text: DIRECT_VISION_OCR_PROMPT,
          },
        ],
      },
    ],
  };

  const t0 = Date.now();
  const data = await anthropicFetch(apiKey, payload, signal);
  const wallSec = Math.round((Date.now() - t0) / 10) / 100;
  const cost = recordUsage(OCR_MODEL, data.usage, 'scan');

  const rawText = (data.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text || '')
    .join('')
    .trim();

  const clean = rawText.replace(/^```(?:arabic|markdown|text)?\s*|\s*```$/g, '').trim();
  if (!clean) throw new Error('No Arabic text was detected in this image.');
  return { text: clean, wallSec, estCostUsd: cost, modelId: data.model || OCR_MODEL };
}
