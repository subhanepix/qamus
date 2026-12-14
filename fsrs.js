// Qamus Spaced-Repetition Schedulers: FSRS-5 (default) + classic SM-2 fallback.
// Shared across the live web app (app.js), the Mac Reading Desk (redesign/app.js),
// and Learn skill scheduling (redesign/learn.js).
//
// Ratings use standard 1..4 throughout: 1 = Again, 2 = Hard, 3 = Good, 4 = Easy.

export const DEFAULT_RETENTION = 0.9;
export const AGAIN_MS = 10 * 60000;
export const DAY_MS = 86400000;

// Official FSRS-5 default 19 weights
export const FSRS_W = [
  0.40255, 1.18385, 3.173, 15.69105,
  7.1949, 0.5345, 1.4604, 0.0046,
  1.54575, 0.1192, 1.01925, 1.9395,
  0.11, 0.29605, 2.2698, 0.2315,
  2.9898, 0.51655, 0.6621,
];

const FACTOR = 19 / 81;
const DECAY = -0.5;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const round2 = x => Math.round(x * 100) / 100;
const round4 = x => Math.round(x * 10000) / 10000;

export function clampRetention(r) {
  const n = Number(r);
  return clamp(Number.isFinite(n) ? n : DEFAULT_RETENTION, 0.70, 0.99);
}

function s0(g) {
  return FSRS_W[clamp(g, 1, 4) - 1];
}

function d0(g) {
  return clamp(FSRS_W[4] - Math.exp(FSRS_W[5] * (g - 1)) + 1, 1, 10);
}

export function forgettingCurve(elapsedDays, stability) {
  const s = Math.max(0.01, stability || 0.01);
  return Math.pow(1 + FACTOR * (Math.max(0, elapsedDays) / s), DECAY);
}

export function nextIntervalDays(stability, retention = DEFAULT_RETENTION) {
  const r = clampRetention(retention);
  return (Math.max(0.1, stability) / FACTOR) * (Math.pow(r, 1 / DECAY) - 1);
}

function nextDifficulty(prevD, g) {
  const delta = -FSRS_W[6] * (g - 3);
  const dPrime = prevD + delta * ((10 - prevD) / 9);
  return clamp(FSRS_W[7] * d0(4) + (1 - FSRS_W[7]) * dPrime, 1, 10);
}

function recallStability(d, s, r, g) {
  const hardPenalty = g === 2 ? FSRS_W[15] : 1;
  const easyBonus = g === 4 ? FSRS_W[16] : 1;
  return s * (
    Math.exp(FSRS_W[8])
    * (11 - d)
    * Math.pow(s, -FSRS_W[9])
    * (Math.exp(FSRS_W[10] * (1 - r)) - 1)
    * hardPenalty
    * easyBonus
    + 1
  );
}

function lapseStability(d, s, r) {
  const next = FSRS_W[11]
    * Math.pow(d, -FSRS_W[12])
    * (Math.pow(s + 1, FSRS_W[13]) - 1)
    * Math.exp(FSRS_W[14] * (1 - r));
  return clamp(next, 0.1, Math.max(0.1, s));
}

function shortTermStability(s, g) {
  return Math.max(0.1, s * Math.exp(FSRS_W[17] * (g - 3 + FSRS_W[18])));
}

/** Seeds FSRS memory state cleanly for cards imported/migrated from SM-2. */
function seedMemoryState(prev) {
  if (Number.isFinite(prev?.stability) && prev.stability > 0 && Number.isFinite(prev?.difficulty)) {
    return {
      isNew: false,
      stability: prev.stability,
      difficulty: clamp(prev.difficulty, 1, 10),
      state: Number.isFinite(prev.state) ? prev.state : ((prev.reps || 0) > 0 ? 2 : 1),
    };
  }
  const prevIvl = prev?.interval || prev?.ivl || 0;
  if ((prev?.reps || 0) > 0 || prevIvl > 0 || (prev?.lapses || 0) > 0) {
    const ease = Number.isFinite(prev?.ease) ? prev.ease : 2.5;
    return {
      isNew: false,
      stability: Math.max(0.5, prevIvl || 1),
      difficulty: clamp(7.2 - (ease - 1.3) * 3.0, 1, 10),
      state: prevIvl > 0 ? 2 : 1,
    };
  }
  return { isNew: true, stability: 0, difficulty: d0(3), state: 0 };
}

function computeRawStep(mem, rating, elapsedDays, retention) {
  if (mem.isNew) {
    const st = s0(rating);
    const df = d0(rating);
    if (rating === 1) return { stability: st, difficulty: df, state: 1, rawDays: 0 };
    return { stability: st, difficulty: df, state: 2, rawDays: nextIntervalDays(st, retention) };
  }
  const nextD = nextDifficulty(mem.difficulty, rating);
  if (rating === 1) {
    const r = forgettingCurve(elapsedDays, mem.stability);
    const st = elapsedDays < 1
      ? Math.min(mem.stability, shortTermStability(mem.stability, 1))
      : lapseStability(nextD, mem.stability, r);
    return { stability: st, difficulty: nextD, state: 3, rawDays: 0 };
  }
  let nextS;
  if (elapsedDays < 1) {
    nextS = shortTermStability(mem.stability, rating);
  } else {
    const r = forgettingCurve(elapsedDays, mem.stability);
    nextS = recallStability(nextD, mem.stability, r, rating);
  }
  return { stability: nextS, difficulty: nextD, state: 2, rawDays: nextIntervalDays(nextS, retention) };
}

export function scheduleFsrs(prev = {}, rating = 3, opts = {}) {
  const g = clamp(Math.round(rating), 1, 4);
  const now = opts.now ?? Date.now();
  const retention = clampRetention(opts.retention);
  const dry = !!opts.dry;
  const computeDue = days => (opts.dayStart ? opts.dayStart(now, days) : now + days * DAY_MS);

  const mem = seedMemoryState(prev);
  const last = prev?.last || 0;
  const elapsedDays = last > 0 ? Math.max(0, (now - last) / DAY_MS) : 0;
  const baseEase = Number.isFinite(prev?.ease) ? prev.ease : 2.5;
  const lapses = prev?.lapses || 0;

  if (g === 1) {
    const res = computeRawStep(mem, 1, elapsedDays, retention);
    return {
      due: now + AGAIN_MS,
      interval: 0,
      ease: round2(Math.max(1.3, baseEase - 0.2)),
      reps: 0,
      lapses: lapses + (dry ? 0 : 1),
      last: now,
      stability: round4(res.stability),
      difficulty: round4(res.difficulty),
      state: res.state,
      updatedAt: now,
    };
  }

  const r2 = computeRawStep(mem, 2, elapsedDays, retention);
  const r3 = computeRawStep(mem, 3, elapsedDays, retention);
  const r4 = computeRawStep(mem, 4, elapsedDays, retention);

  const hardIvl = Math.max(1, Math.round(r2.rawDays));
  const goodIvl = Math.max(hardIvl, Math.round(r3.rawDays));
  const easyIvl = Math.max(goodIvl + 1, Math.round(r4.rawDays));

  const picked = g === 2 ? r2 : g === 3 ? r3 : r4;
  const interval = g === 2 ? hardIvl : g === 3 ? goodIvl : easyIvl;

  return {
    due: computeDue(interval),
    interval,
    ease: round2(baseEase),
    reps: (prev?.reps || 0) + 1,
    lapses,
    last: now,
    stability: round4(picked.stability),
    difficulty: round4(picked.difficulty),
    state: picked.state,
    updatedAt: now,
  };
}

export function scheduleSm2(prev = {}, rating = 3, opts = {}) {
  const g = clamp(Math.round(rating), 1, 4);
  const now = opts.now ?? Date.now();
  const dry = !!opts.dry;
  const computeDue = days => (opts.dayStart ? opts.dayStart(now, days) : now + days * DAY_MS);

  const reps = prev?.reps || 0;
  const prevIvl = prev?.interval ?? prev?.ivl ?? 0;
  const baseEase = Number.isFinite(prev?.ease) ? prev.ease : 2.5;
  const lapses = prev?.lapses || 0;

  if (g === 1) {
    return {
      due: now + AGAIN_MS,
      interval: 0,
      ease: round2(Math.max(1.3, baseEase - 0.2)),
      reps: 0,
      lapses: lapses + (dry ? 0 : 1),
      last: now,
      updatedAt: now,
    };
  }

  const raw = grade1to4 => {
    const idx = grade1to4 - 2; // 0=Hard, 1=Good, 2=Easy
    if (reps === 0) return [1, 1, 4][idx];
    if (reps === 1) return [3, 6, 8][idx];
    return Math.round(Math.max(1, prevIvl) * [1.2, baseEase, baseEase * 1.3][idx]);
  };
  const hard = Math.max(1, raw(2));
  const good = Math.max(hard, raw(3));
  const easy = Math.max(good + 1, raw(4));
  const interval = [hard, good, easy][g - 2];
  const nextEase = round2(Math.max(1.3, baseEase + (g === 2 ? -0.15 : g === 4 ? 0.15 : 0)));

  return {
    due: computeDue(interval),
    interval,
    ease: nextEase,
    reps: reps + 1,
    lapses,
    last: now,
    updatedAt: now,
  };
}

export function scheduleReview(prev = {}, rating = 3, opts = {}) {
  if (opts.algo === 'sm2') return scheduleSm2(prev, rating, opts);
  return scheduleFsrs(prev, rating, opts);
}

export function formatInterval(days, isAgain = false) {
  if (isAgain || !days) return '<10m';
  if (days >= 365) return `${Math.round(days / 36.5) / 10}y`;
  if (days >= 30) return `${Math.round(days / 3) / 10}mo`;
  return `${days}d`;
}
