// Captures the Desk's dictionary lookup for every eval case (exactly what the Mac app sends Swift),
// so the Swift eval runner grounds each prompt the same way a real click does.
// Usage: node macos/eval/capture-lookups.js <baseUrl e.g. http://127.0.0.1:8000> <out.json>
// Local only: a fresh browser context with sync switched off.
const path = require('node:path');
const fs = require('node:fs');
const repo = path.resolve(__dirname, '..', '..');
const { chromium } = require(path.join(repo, 'node_modules', '@playwright', 'test'));
const [base = 'http://127.0.0.1:8000', out = path.join(__dirname, 'lookups.json')] = process.argv.slice(2);
const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { try { localStorage.setItem('qamus.syncUrl', ''); } catch {} });
  const page = await ctx.newPage();
  await page.goto(base.replace(/\/$/, '') + '/redesign/');
  await page.waitForFunction(() => window.qamus && /ready|lexicons? ready|words/i.test(document.querySelector('#engine-status')?.textContent || '') || window.qamus, null, { timeout: 30000 });
  const result = {};
  for (const c of cases) {
    await page.evaluate(([w, s]) => window.qamus.lookup(w, s), [c.word, c.sentence]);
    await page.waitForFunction(w => {
      const cur = window.qamus.current();
      return cur && cur.context && cur.context.word === w;
    }, c.word, { timeout: 30000 });
    result[c.id] = await page.evaluate(() => window.qamus.current());
    const n = result[c.id].answers?.length || 0;
    console.log(`${c.id}: ${n} answers, kind=${result[c.id].kind}`);
  }
  fs.writeFileSync(out, JSON.stringify(result));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
