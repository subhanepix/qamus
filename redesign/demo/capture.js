// Captures the Qamus Desk demo screenshots (desktop + phone, light + dark).
// Usage (with `node tests/serve.js 8000` running): node redesign/demo/capture.js "$PWD" http://127.0.0.1:8000
// Every context is fresh and local-only (qamus.syncUrl = ''), so no real sync account is touched.
const path = require('node:path');
const fs = require('node:fs');
const [repo, base] = process.argv.slice(2);
const { chromium, devices } = require(path.join(repo, 'node_modules', '@playwright', 'test'));
const OUT = path.join(repo, 'redesign', 'demo', 'shots');
fs.mkdirSync(OUT, { recursive: true });

const URL = base.replace(/\/$/, '') + '/redesign/';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function ready(page) {
  await page.waitForSelector('#engine-status.ready', { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
}
async function openText(page, titlePart) {
  const id = await page.evaluate(t => JSON.parse(localStorage.getItem('qamus.desk.v1')).texts.find(x => x.title.includes(t)).id, titlePart);
  await page.evaluate(i => { location.hash = '#/text/' + i; }, id);
  await page.waitForSelector('.passage .w');
}
async function tapWord(page, word) {
  await page.evaluate(w => [...document.querySelectorAll('.passage .w')].find(e => e.textContent === w).click(), word);
  await page.waitForFunction(w => window.qamus.current()?.context?.word === w, word, { timeout: 15000 });
  await sleep(450);
}
async function shot(page, name) {
  await page.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.hidden = true; });
  await sleep(350);
  await page.screenshot({ path: path.join(OUT, name + '.png') });
  console.log('saved', name);
}
// Builds some history and a few saved words so the Desk, Vocab and Review views have content.
async function seed(page) {
  await openText(page, 'المكتبة');
  for (const w of ['يقرأُ', 'كتابًا', 'القاموسَ', 'مفتاحُ', 'جذرِها']) {
    await tapWord(page, w);
    if (w !== 'جذرِها') await page.keyboard.press('s');
  }
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/desk'; });
}

(async () => {
  const browser = await chromium.launch();
  const init = () => { try { localStorage.setItem('qamus.syncUrl', ''); } catch {} };

  // ---------- Desktop ----------
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
    await ctx.addInitScript(init);
    const page = await ctx.newPage();
    await page.goto(URL + '#/desk');
    await ready(page);
    await seed(page);
    const tag = scheme === 'dark' ? '-dark' : '';

    await page.waitForSelector('.tiles');
    await shot(page, `desktop-desk${tag}`);

    await openText(page, 'المكتبة');
    await tapWord(page, 'يقرأُ');
    await shot(page, `desktop-reader${tag}`);

    if (scheme === 'light') {
      await openText(page, 'الفاتحة');
      await tapWord(page, 'الْمُسْتَقِيمَ');
      await shot(page, 'desktop-reader-quran');

      await page.evaluate(() => { location.hash = '#/entry/' + encodeURIComponent('كتاب'); });
      await page.waitForSelector('.entry-view details.src[open] .entry', { timeout: 20000 });
      await shot(page, 'desktop-entry');

      await page.evaluate(() => { location.hash = '#/desk'; });
      await page.keyboard.press('Meta+k');
      await page.keyboard.type('كتا');
      await page.waitForSelector('#palette-list li[data-pi]');
      await shot(page, 'desktop-palette');
      await page.keyboard.press('Escape');

      await page.evaluate(() => { location.hash = '#/vocab'; });
      await page.waitForSelector('.v-row');
      await shot(page, 'desktop-vocab');

      await page.evaluate(() => { location.hash = '#/review'; });
      await page.waitForSelector('.card');
      await page.keyboard.press('Space');
      await page.waitForSelector('.grades');
      await shot(page, 'desktop-review');
    }
    await ctx.close();
  }

  // ---------- Phone ----------
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ ...devices['iPhone 14'], colorScheme: scheme });
    await ctx.addInitScript(init);
    const page = await ctx.newPage();
    await page.goto(URL + '#/desk');
    await ready(page);
    await seed(page);
    const tag = scheme === 'dark' ? '-dark' : '';

    await page.waitForSelector('.tiles');
    await shot(page, `phone-desk${tag}`);

    await openText(page, 'المكتبة');
    await shot(page, `phone-reader${tag}`);

    await tapWord(page, 'مفتاحُ');
    await shot(page, `phone-lookup${tag}`);

    if (scheme === 'light') {
      await page.evaluate(() => { document.querySelector('#scrim').click(); location.hash = '#/review'; });
      await page.waitForSelector('.card');
      await page.click('.card');
      await page.waitForSelector('.grades');
      await shot(page, 'phone-review');

      await page.evaluate(() => { location.hash = '#/vocab'; });
      await page.waitForSelector('.v-row');
      await shot(page, 'phone-vocab');
    }
    await ctx.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
