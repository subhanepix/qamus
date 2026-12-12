// Phase 5 Live Running App Verification against /Applications/Qamus.app local server
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:41932/redesign/';

async function waitForServer(maxMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const r = await fetch(BASE);
      if (r.ok) return;
    } catch { /* retrying */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Live Qamus local server did not respond on 41932 within 10s');
}

await waitForServer();

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });

  // Keep sync completely offline during verification
  await page.route('https://alqamus.pages.dev/**', route => route.abort());

  await page.goto(BASE + '#/desk', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.desk-page', { timeout: 10000 });
  await page.waitForFunction(() => document.fonts.ready);

  const fontOk = await page.evaluate(() => [...document.fonts].some(f => f.family.includes('Amiri') && f.status === 'loaded'));

  const routes = [
    ['desk', '#/desk', '.desk-page'],
    ['texts', '#/texts', '.tx-row, .state-empty'],
    ['books', '#/books', '.book-grid, .state-empty'],
    ['vocab', '#/vocab', '.folder-list, .state-empty'],
    ['review', '#/review', '.drill, .state-empty'],
    ['learn', '#/learn', '.learn-page'],
    ['history', '#/history', '.history-page'],
    ['new-text', '#/new', '.composer'],
    ['styleguide', '#/styleguide', '.sg'],
  ];

  const routeResults = [];
  for (const [name, hash, sel] of routes) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await page.waitForSelector(sel, { timeout: 8000 });
    const textLen = await page.evaluate(() => (document.getElementById('view')?.innerText || '').trim().length);
    routeResults.push({ name, hash, ok: textLen > 0, textLen });
  }

  // Open a passage via sidebar or texts list and click a word + open entry + palette + settings
  await page.evaluate(() => { location.hash = '#/texts'; });
  await page.waitForSelector('.tx-row', { timeout: 8000 });
  await page.locator('.tx-row').first().click();
  await page.waitForSelector('.passage .w', { timeout: 8000 });
  await page.locator('.passage .w').first().click();
  await page.waitForSelector('#inspector .hw-word', { timeout: 8000 });
  const clickedWord = (await page.locator('#inspector .hw-word').textContent()).trim();

  // Open Command Palette & close it
  await page.locator('#open-palette').click();
  await page.waitForSelector('#palette:not([hidden])', { timeout: 3000 });
  await page.keyboard.press('Escape');

  // Open Settings & close it
  await page.locator('#open-settings').click();
  await page.waitForSelector('#settings:not([hidden])', { timeout: 3000 });
  await page.locator('#close-settings').click();

  console.log(JSON.stringify({
    liveServer: BASE,
    amiriLoaded: fontOk,
    routeResults,
    clickedWord,
    errors,
  }, null, 2));

  if (errors.length) process.exit(1);
} finally {
  await browser.close();
}
