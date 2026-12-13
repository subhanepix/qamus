// A template written in plain quotes prints "${ICON.ret}" on the button instead of the icon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const file of ['app.js', 'learn.js', 'motion.js']) {
  test(`${file} has no markup placeholders inside plain quotes`, () => {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    const bad = src.split('\n').flatMap((line, i) => (/'<[^'`]*\$\{[^'`]*'/.test(line) ? [`${file}:${i + 1}`] : []));
    assert.deepEqual(bad, []);
  });
}
