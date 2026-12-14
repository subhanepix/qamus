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

export const HARNESS_VERSION = 'qalam-v2.3';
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
    preset: 'haiku_think',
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

export function detectImmediateGovernor(sentence, word, occurrence = 1) {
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
  const prevBare = stripHarakat(prevRaw).replace(/^[وف]/, '');

  if (prevNorm === 'من') {
    if (prevRaw.includes('\u0650') && !prevRaw.includes('\u064E')) return { kind: 'prep', token: 'من', targetIdx, tokens };
    return null;
  }
  if (['في', 'علي', 'عن', 'الي'].includes(prevNorm)) {
    const tok = prevNorm === 'الي' ? 'إلى' : prevNorm === 'علي' ? 'على' : prevNorm;
    return { kind: 'prep', token: tok, targetIdx, tokens };
  }
  if (['إن', 'أن', 'لعل', 'لكن', 'كأن'].includes(prevBare)) {
    // Avoid mislabeling subjunctive أَنْ before an imperfect verb
    const looksImperfect = /^[يتأن]/.test(targetNorm) && word.length >= 3 && !prevRaw.includes('\u0651');
    if (!(prevBare === 'أن' && (prevRaw.includes('\u0652') || looksImperfect))) {
      return { kind: 'inna_sister', token: prevBare, targetIdx, tokens };
    }
  }
  if (hasPrintedPassivePattern(prevRaw) || ['يتوهم', 'يقدر', 'يسمي', 'يكتب', 'يروي', 'يقال', 'قيل'].includes(prevNorm)) {
    return { kind: 'passive_verb', token: prevRaw, targetIdx, tokens };
  }
  return { kind: 'none', token: null, targetIdx, tokens };
}

export function detectGoverningPreposition(sentence, word, occurrence = 1) {
  const gov = detectImmediateGovernor(sentence, word, occurrence);
  return gov?.kind === 'prep' ? gov.token : null;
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
  return merged.join('').replace(/\u064B([\u0627\u0649])\u064B/g, '\u064B$1');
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

function reconcileVocalizedWithClause(voc, clause, sourceWord, governor) {
  if (!clause) return voc;
  const skel = AR_SKELETON(sourceWord);
  const clauseToks = String(clause).match(/[\u0621-\u064A\u0671\u064B-\u065F\u0670\u0640]+/g) || [];
  const match = clauseToks.find(t => AR_SKELETON(t) === skel);
  if (!match) return voc;
  const markCount = s => (String(s || '').match(/[\u064B-\u065F\u0670]/g) || []).length;
  // Reconcile when governor case agrees with clause token or clause has fuller internal vocalization
  const endsWith = (s, ch) => String(s || '').endsWith(ch);
  const govPrefersClause =
    (governor?.kind === 'inna_sister' && (endsWith(match, '\u064E') || endsWith(match, '\u064B')) && endsWith(voc, '\u064F')) ||
    (governor?.kind === 'prep' && (endsWith(match, '\u0650') || endsWith(match, '\u064D')) && (endsWith(voc, '\u064F') || endsWith(voc, '\u064E')));
  if (govPrefersClause || (markCount(match) > markCount(voc) && stripHarakat(match) === stripHarakat(sourceWord))) {
    return preservePrintedHarakat(match, sourceWord);
  }
  return voc;
}

export function anchorAnalysis(raw, sourceWord, meta = {}) {
  let voc = preservePrintedHarakat(raw.vocalized || sourceWord, sourceWord);
  let posEn = String(raw.posEnglish || '').trim();
  let posAr = String(raw.posArabic || '').trim();
  let role = String(raw.syntaxRole || '').trim();
  let ambiguityNote = raw.uncertaintyNote ? String(raw.uncertaintyNote).trim() : null;
  if (ambiguityNote && (/^(null|none|n\/a)$/i.test(ambiguityNote) || /parseIndex|Buckwalter/i.test(ambiguityNote))) {
    ambiguityNote = null;
  }

  let contextNote = raw.contextualNote ? String(raw.contextualNote).trim() : null;
  if (isGrammarOnlyNote(contextNote)) contextNote = null;

  const governor = meta.governor || null;
  const govPrep = meta.governingPreposition || (governor?.kind === 'prep' ? governor.token : null);
  const diacritizedLine = String(raw.vocalizedClause || '').trim();
  voc = reconcileVocalizedWithClause(voc, diacritizedLine, sourceWord, governor);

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
  if (govPrep) {
    voc = enforceGenitiveEnding(voc, posEn, posAr, govPrep);
  }

  // Guard 4: Noun/participle immediately after إن/أن/لعل/لكن cannot stay nominative مبتدأ مرفوع
  const combinedPos = `${posEn} ${posAr}`.toLowerCase();
  const isNounAdj = /noun|participle|adjective|اسم|مصدر|صفة/.test(combinedPos) && !/verb|particle|فعل|حرف/.test(combinedPos);
  if (governor?.kind === 'inna_sister' && isNounAdj) {
    if (voc.endsWith('\u064F')) voc = voc.slice(0, -1) + '\u064E';
    else if (voc.endsWith('\u064C')) voc = voc.slice(0, -1) + '\u064B';
    if (/مبتدأ|Topic|Subject of the nominal/i.test(role)) {
      role = `Noun of ${governor.token}, accusative (اسم ${governor.token} منصوب)`;
    }
  }

  // Guard 5: Reject untranslated Arabic stuffed into English clauseTranslation
  let clauseTranslation = String(raw.clauseTranslation || '').trim();
  const arCount = (clauseTranslation.match(/[\u0600-\u06FF]/g) || []).length;
  const enCount = (clauseTranslation.match(/[A-Za-z]/g) || []).length;
  if (arCount > enCount) clauseTranslation = '';

  // Guard 6: Filter placeholders & misplaced following prepositions out of modifiersActingOnIt, deduplicate syntaxArguments
  const sentTokens = meta.sentence
    ? (String(meta.sentence).match(/[\u0621-\u064A\u0671\u064B-\u065F\u0670\u0640]+/g) || [])
    : (governor?.tokens || []);
  const skelWord = AR_SKELETON(sourceWord);
  const tIdx = sentTokens.length
    ? sentTokens.findIndex(t => AR_SKELETON(t) === skelWord)
    : (typeof governor?.targetIdx === 'number' ? governor.targetIdx : -1);
  const beforeWindow = tIdx > 0 ? sentTokens.slice(Math.max(0, tIdx - 4), tIdx).map(AR_SKELETON) : [];
  const afterWindow = tIdx >= 0 ? sentTokens.slice(tIdx + 1, tIdx + 4).map(AR_SKELETON) : [];

  const rawArgs = Array.isArray(raw.syntaxArguments) ? raw.syntaxArguments.filter(Boolean) : [];
  const seenArgSkel = new Set();
  const cleanArgs = [];
  for (const ag of rawArgs) {
    const k = AR_SKELETON(ag.arabic || ag.relation || '');
    if (!k || seenArgSkel.has(k)) continue;
    seenArgSkel.add(k);
    cleanArgs.push(ag);
  }

  const rawMods = Array.isArray(raw.modifiersActingOnIt) ? raw.modifiersActingOnIt.filter(Boolean) : [];
  const cleanMods = [];
  for (const m of rawMods) {
    const pText = String(m.particle || '').trim();
    const rText = String(m.role || '').trim();
    const eText = String(m.effect || '').trim();
    if (/^(none|n\/a|not applicable|none applicable|-)$/i.test(rText) || /no governing|not a particle|not governing|without affecting|does not govern|non-governing/i.test(`${rText} ${pText} ${eText}`)) continue;
    const pSkel = AR_SKELETON(pText.replace(/[\s()ـ.,،:]+/g, ''));
    // If particle is a standalone preposition that follows Target Word rather than precedes it, move it to syntaxArguments instead
    if (tIdx >= 0 && ['في', 'علي', 'عن', 'الي', 'من', 'ب', 'ل'].includes(pSkel)) {
      const appearsBefore = beforeWindow.some(bt => bt === pSkel || (pSkel.length === 1 && bt.startsWith(pSkel)));
      const appearsAfter = afterWindow.some(at => at === pSkel || (pSkel.length === 1 && at.startsWith(pSkel)));
      if (!appearsBefore && appearsAfter) {
        if (cleanArgs.length < 2 && !seenArgSkel.has(pSkel)) {
          seenArgSkel.add(pSkel);
          cleanArgs.push({ relation: rText || 'Prepositional complement', arabic: pText, note: eText || null });
        }
        continue;
      }
    }
    cleanMods.push(m);
  }

  // Guard 7: Five Verbs (الأفعال الخمسة) ending in ـانِ / ـونَ / ـينَ cannot be labeled مرفوع بالألف لأنه مثنى
  if (/verb|فعل/i.test(`${posEn} ${posAr}`) && /بالألف لأنه مثنى|مرفوع بالألف/i.test(role)) {
    role = 'Indicative present verb (فعل مضارع مرفوع بثبوت النون من الأفعال الخمسة)';
  }

  const rawIdx = typeof raw.parseIndex === 'number' && Number.isInteger(raw.parseIndex) ? raw.parseIndex : null;
  const maxParses = typeof meta.parsesLength === 'number' ? meta.parsesLength : 99;
  const validIdx = rawIdx !== null && rawIdx >= 0 && rawIdx < maxParses ? rawIdx : null;

  return {
    vocalized: voc || sourceWord,
    diacritizedLine,
    clauseTranslation,
    root: raw.root ? String(raw.root).trim() : null,
    partOfSpeech: posEn,
    arabicTag: posAr,
    parseIndex: validIdx,
    meaningHere: String(raw.contextualMeaning || '').trim(),
    contextNote,
    syntaxRole: role,
    actingOnIt: cleanMods,
    arguments: cleanArgs,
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
1. Analyze ONLY the target word in its immediate clause, grounded in the book's discipline, extracted page footnotes, and retrieved dictionary entries. Never write meta-commentary about prompts, Buckwalter parses, or missing dictionaries.
2. CLAUSE BOUNDARY, TRANSLATION & SELF-CONSISTENCY:
   - \`clauseTranslation\`: ALWAYS crisp, natural **ENGLISH ONLY** (<=28 words) translating ONLY the single clause containing Target Word. NEVER output untranslated Arabic as \`clauseTranslation\`.
   - \`vocalizedClause\`: Fully vocalize EVERY word in that single clause with complete iʿrāb case/mood endings (no unvoweled nouns/pronoun suffixes). Ensure the Target Word's own ending inside \`vocalized\` matches \`vocalizedClause\` and \`syntaxRole\` identically!
   - Keep \`vocalizedClause\`'s wording VERBATIM to the clause words (never alter e.g. \`أوائل\` into \`أوَّلَ\`); only add harakat.
   - Keep \`posEnglish\` concise (<=28 chars, e.g. \`broken plural noun\`, \`active participle\`, \`passive present verb\`) and \`posArabic\` concise (<=22 chars, e.g. \`فعل مضارع\`, \`اسم مصدر\`, \`اسم فاعل\`).
3. FIELD DISCIPLINE:
   - \`contextualMeaning\`: <=12 words for Target Word ONLY, honoring any page footnote or technical sense (e.g. قضاء = making up a missed act; متعلّق = syntactically linked).
   - \`contextualNote\`: 1–2 crisp sentences ONLY if context, discipline, fixed phrase, or governing particle shifts the MEANING from the base gloss (state base sense + specialized sense here). Meaning only — NEVER discuss voice, tense, form, or iʿrāb here; otherwise null.
   - \`syntaxRole\`: 3–10 words with exact Arabic iʿrāb term in parentheses.
   - \`modifiersActingOnIt\`: ONLY governing words/particles that **PRECEDE or attach to the front of** Target Word and directly determine its case/mood (\`في/على/إلى/بـ/لـ\`, \`إنَّ/أنَّ/لعلَّ/لكنَّ\`, \`كان/لا تكن/ليس\`, \`لم/لن/لا الناهية\`, explicit preceding \`مضاف\`). NEVER place a preposition that follows Target Word here, and NEVER return "None applicable" or non-existent affixes — return \`[]\` when nothing precedes and governs it.
   - \`syntaxArguments\`: <=2 unique grammatical partners directly paired with Target Word (subject, object, \`مضاف إليه\`, \`نعت\`, or following prepositional complement \`جار ومجرور\`). Never repeat the same Arabic word twice.
   - \`uncertaintyNote\`: MUST be \`null\` unless Target Word itself is an OCR typo or genuinely two-way ambiguous in context. Never explain why \`parseIndex\` is \`null\`.
4. PRINTED HARAKAT & VOICE:
   - Copy explicit printed harakat on Target Word verbatim into \`vocalized\` (e.g. فلُدِغَ -> فَلُدِغَ).
   - Unvoweled verbs are ACTIVE unless syntax or passive harakat require passive. Impersonal academic verbs without an explicit human agent before a maṣdar/noun (e.g. لَا يُتَوَهَّمُ تَوَاطُؤُهُمْ، يُقَدَّرُ، يُسَمَّى، يُكْتَبُ) are PASSIVE (مبني للمجهول) taking نائب فاعل مرفوع.
   - Vocalize case endings on pronominally suffixed nouns clearly (e.g. تَوَاطُؤُهُمْ, not تَوَاطُؤهُم).
5. CLASSICAL IʿRĀB GUARDRAILS:
   - Passive verb (\`مبني للمجهول\`, e.g. \`يُتَوَهَّمُ / يُقَدَّرُ / يُسَمَّى / يُكْتَبُ\`): promoted nominative subject = Deputy Subject (\`نائب فاعل مرفوع\`), NEVER \`فاعل\` or \`مفعول به\`.
   - Five Verbs (\`الأفعال الخمسة\`): Indicative imperfect verbs with dual/plural subject pronouns (\`يدخلانِ\`, \`يدينونَ\`, \`تكتبينَ\`) are ALWAYS \`مرفوع وعلامة رفعه ثبوت النون (من الأفعال الخمسة)\`, NEVER \`مرفوع بالألف لأنه مثنى\` (which applies ONLY to dual nouns).
   - Nested iḍāfah & maṣdar chains: In chains like \`خشيةَ تضخُّمِ حواشي الكتابِ\` or \`أوائلَ المستنبطين\`, never skip the intervening noun or mistake a maṣdar for a verb (\`تضخُّمِ\` is a genitive maṣdar governed by \`خشيةَ\`, so \`حواشي\` is \`مضاف إليه مجرور بالكسرة المقدرة\`; \`أوائلَ\` is \`مفعول به\`, so \`المستنبطين\` is \`مضاف إليه مجرور بالياء\`).
   - Non-governing \`وَ / فَ\` conjunctions (\`عاطفة\`) or causal particles not directly changing case belong in \`syntaxArguments\`, NOT \`modifiersActingOnIt\`.
   - Definite noun (\`الـ...\`) CANNOT be \`مضاف\`: a following definite agreeing modifier (\`العواملِ الداخلةِ\`) is Adjective (\`نعت مجرور\`), NEVER \`مضاف إليه\`.
   - Defective broken plurals (\`حواشي / معاني / ليالي / جواري\`) in genitive iḍāfah/definite position are genitive with **implied kasrah on yāʾ (\`مجرور وعلامة جره الكسرة المقدرة على الياء\`)**, NEVER \`مجرور بالياء\`.
   - Noun/participle immediately after \`إِنَّ / أَنَّ / لَعَلَّ / لَكِنَّ\`: ALWAYS Accusative (\`اسم أنَّ منصوب\`), NEVER \`مبتدأ مرفوع\`.
   - Doubly-transitive passive: recipient = \`نائب فاعل\`; second object = \`مفعول به ثانٍ\`.
   - Prepositional phrase (\`جار ومجرور\`): label as \`Prepositional complement (متعلّق / جار ومجرور)\`, NEVER \`Direct Object (مفعول به)\`.
   - Negated fronted prepositional clause (\`ما + شبه جملة + نكرة\`): delayed noun = \`مبتدأ مؤخر مرفوع\`.
   - Set \`parseIndex\` ONLY when root, POS, voice, AND tense/mood match your analysis; otherwise \`null\`.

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

  const governor = detectImmediateGovernor(sentence, word, occurrence);
  const govPrep = governor?.kind === 'prep' ? governor.token : null;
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
  const prepNote = governor?.kind === 'prep'
    ? `\nImmediate Governor Detected Before Target: preposition «${governor.token}» (declinable noun must be genitive / مجرور).`
    : (governor?.kind === 'inna_sister'
      ? `\nImmediate Governor Detected Before Target: «${governor.token}» (if Target Word is its noun subject, it MUST be accusative / اسم ${governor.token} منصوب with fatḥah, never nominative مبتدأ).`
      : (governor?.kind === 'passive_verb'
        ? `\nImmediate Preceding Verb «${governor.token}» is classically PASSIVE (مبني للمجهول) when no explicit human agent precedes it (e.g. لَا يُتَوَهَّمُ تَوَاطُؤُهُمْ / يُقَدَّرُ / يُسَمَّى): its promoted nominative noun is نائب فاعل مرفوع (NOT active مفعول به) unless an explicit human subject is stated in the clause.`
        : ''));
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
    sentence,
    governor,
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
