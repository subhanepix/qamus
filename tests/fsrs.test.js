const test = require('node:test');
const assert = require('node:assert/strict');

let F;

test.before(async () => {
  F = await import('../fsrs.js');
});

test('FSRS-5 new cards produce monotonic intervals and set stability/difficulty/state', () => {
  const now = 1_800_000_000_000;
  const r1 = F.scheduleFsrs({}, 1, { now });
  const r2 = F.scheduleFsrs({}, 2, { now });
  const r3 = F.scheduleFsrs({}, 3, { now });
  const r4 = F.scheduleFsrs({}, 4, { now });

  assert.equal(r1.interval, 0);
  assert.equal(r1.reps, 0);
  assert.equal(r1.lapses, 1);
  assert.equal(r1.due, now + F.AGAIN_MS);
  assert.ok(r1.stability > 0 && r1.difficulty >= 1 && r1.difficulty <= 10);

  assert.ok(r2.interval >= 1);
  assert.ok(r3.interval >= r2.interval);
  assert.ok(r4.interval > r3.interval);
  assert.equal(r3.state, 2);
  assert.ok(r4.difficulty < r2.difficulty, 'Easy starts easier than Hard');
});

test('FSRS-5 auto-migrates existing SM-2 cards without resetting long intervals', () => {
  const now = 1_800_000_000_000;
  const oldSm2 = {
    reps: 5,
    interval: 21,
    ease: 2.6,
    lapses: 0,
    last: now - 21 * F.DAY_MS,
  };
  const next = F.scheduleFsrs(oldSm2, 3, { now, retention: 0.9 });
  assert.ok(next.interval > 21, `migrated 21d Good review should expand, got ${next.interval}d`);
  assert.equal(next.reps, 6);
  assert.ok(next.stability > 21);
  assert.equal(next.ease, 2.6, 'preserves ease for SM-2 fallback');
});

test('FSRS-5 desired retention shortens intervals at 95% and lengthens at 85%', () => {
  const now = 1_800_000_000_000;
  const rev = { reps: 3, stability: 12, difficulty: 5, ease: 2.5, lapses: 0, last: now - 12 * F.DAY_MS };
  const lo = F.scheduleFsrs(rev, 3, { now, retention: 0.85 });
  const mid = F.scheduleFsrs(rev, 3, { now, retention: 0.90 });
  const hi = F.scheduleFsrs(rev, 3, { now, retention: 0.95 });

  assert.ok(hi.interval < mid.interval && mid.interval < lo.interval,
    `expected 95% (${hi.interval}d) < 90% (${mid.interval}d) < 85% (${lo.interval}d)`);
});

test('FSRS-5 lapse reduces stability cleanly and increments lapses', () => {
  const now = 1_800_000_000_000;
  const rev = { reps: 4, stability: 30, difficulty: 5, ease: 2.5, lapses: 1, last: now - 30 * F.DAY_MS };
  const lapsed = F.scheduleFsrs(rev, 1, { now });
  assert.equal(lapsed.interval, 0);
  assert.equal(lapsed.reps, 0);
  assert.equal(lapsed.lapses, 2);
  assert.equal(lapsed.state, 3);
  assert.ok(lapsed.stability < 30 && lapsed.stability >= 0.1);
});

test('SM-2 fallback preserves classic multipliers via scheduleReview', () => {
  const now = 1_800_000_000_000;
  const step1 = F.scheduleReview({}, 3, { algo: 'sm2', now });
  assert.equal(step1.interval, 1);
  assert.equal(step1.stability, undefined);
  const step2 = F.scheduleReview(step1, 3, { algo: 'sm2', now });
  assert.equal(step2.interval, 6);
});

test('formatInterval renders minutes, days, months, and years concisely', () => {
  assert.equal(F.formatInterval(0, true), '<10m');
  assert.equal(F.formatInterval(4, false), '4d');
  assert.equal(F.formatInterval(60, false), '2mo');
  assert.equal(F.formatInterval(400, false), '1.1y');
});
