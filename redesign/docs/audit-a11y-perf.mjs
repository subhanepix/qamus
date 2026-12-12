// Phase 5 Accessibility, Contrast, Layout Integrity & Performance Audit
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve('.');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (p === '/api/books') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('[]');
        return;
      }
      const rel = (p === '/' || p === '/redesign' || p === '/redesign/') ? '/redesign/index.html' : p;
      const fp = path.join(ROOT, rel);
      if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function luminance(r, g, b) {
  const s = [r, g, b].map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
}

function contrastRatio(c1, c2) {
  const l1 = luminance(...c1), l2 = luminance(...c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const server = await startServer();
const baseUrl = `http://127.0.0.1:${server.address().port}/redesign/`;
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.route('https://alqamus.pages.dev/**', route => route.abort());
  await page.goto(baseUrl + '#/desk', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.desk-resume, #text-list a', { timeout: 15000 });
  await page.locator('.desk-resume, #text-list a').first().click();
  await page.waitForSelector('.passage .w', { timeout: 15000 });
  await page.waitForFunction(() => document.fonts.ready);

  // 1. Contrast ratio audit across Light, Dark, Sepia
  const parseRgb = async (theme, varName, bgVarName) => {
    return page.evaluate(([t, fg, bg]) => {
      document.documentElement.dataset.theme = t;
      const probe = document.createElement('div');
      probe.style.color = `var(${fg})`;
      probe.style.backgroundColor = `var(${bg})`;
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const ext = str => (str.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number);
      const out = { fg: ext(cs.color), bg: ext(cs.backgroundColor) };
      probe.remove();
      return out;
    }, [theme, varName, bgVarName]);
  };

  const contrastResults = [];
  for (const theme of ['light', 'dark', 'sepia']) {
    for (const [fg, bg, min] of [
      ...['--ink-1', '--ink-2', '--ink-3', '--known', '--due', '--miss'].flatMap(f => ['--bg', '--bg-side', '--bg-panel', '--bg-raised'].map(g => [f, g, 4.5])),
      ['--solid-ink', '--solid', 4.5],
      ['--ink-1', '--mark', 4.5],
      ['--focus', '--bg', 3],
    ]) {
      const { fg: c1, bg: c2 } = await parseRgb(theme, fg, bg);
      const ratio = +contrastRatio(c1, c2).toFixed(2);
      contrastResults.push({ theme, pair: `${fg} on ${bg}`, ratio, pass: ratio >= min });
    }
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

  // 2. Click a word, verify word-click latency & no overflow/clipping
  const t0 = await page.evaluate(() => performance.now());
  await page.locator('.passage .w').first().click();
  await page.waitForSelector('#inspector .hw-word', { timeout: 10000 });
  const clickMs = +(await page.evaluate(start => performance.now() - start, t0)).toFixed(1);

  const hwBox = await page.evaluate(() => {
    const hw = document.querySelector('#inspector .hw-word');
    const r = hw.getBoundingClientRect();
    const cs = getComputedStyle(hw);
    return {
      top: r.top, height: r.height,
      lineHeight: parseFloat(cs.lineHeight),
      fontSize: parseFloat(cs.fontSize),
      scrollH: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    };
  });

  // 3. Keyboard navigation: ArrowLeft steps word, Meta+k opens palette, Escape closes
  const beforeWord = await page.locator('#inspector .hw-word').textContent();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(120);
  const afterArrowWord = await page.locator('#inspector .hw-word').textContent();

  await page.keyboard.press('Meta+k');
  await page.waitForTimeout(80);
  const palOpen = await page.evaluate(() => !document.getElementById('palette').hidden);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  const palClosed = await page.evaluate(() => document.getElementById('palette').hidden);

  // 4. Tab focus-ring check + missing aria-label check on icon buttons
  const a11yAudit = await page.evaluate(() => {
    const iconBtns = [...document.querySelectorAll('button.icon-btn, #open-palette, #open-settings')].filter(b => b.offsetParent !== null);
    const unlabeled = iconBtns.filter(b => {
      const txt = (b.textContent || '').trim();
      const lbl = b.getAttribute('aria-label') || b.getAttribute('title') || '';
      return !txt && !lbl;
    }).map(b => b.outerHTML.slice(0, 80));
    const btn = document.querySelector('.btn');
    btn?.focus();
    return { unlabeledCount: unlabeled.length, unlabeled };
  });

  // 5. Scroll smoothness & FPS proxy on stage-body
  const scrollPerf = await page.evaluate(() => new Promise(resolve => {
    const sb = document.querySelector('.stage-body');
    const frames = [];
    let prev = performance.now();
    let step = 0;
    function tick(now) {
      frames.push(now - prev);
      prev = now;
      sb.scrollTop = (step % 2 ? 0 : 120);
      if (++step < 20) requestAnimationFrame(tick);
      else {
        sb.scrollTop = 0;
        const avgFrameMs = +(frames.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, frames.length - 1)).toFixed(2);
        resolve({ avgFrameMs, maxFrameMs: +Math.max(...frames.slice(1)).toFixed(2) });
      }
    }
    requestAnimationFrame(tick);
  }));

  // 6. Reduced motion respect check
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const rmDur = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dur-base').trim());

  console.log(JSON.stringify({
    errors,
    contrastFailures: contrastResults.filter(x => !x.pass),
    contrastCount: contrastResults.length,
    clickMs,
    hwBox,
    keyboardArrowChangedWord: beforeWord !== afterArrowWord,
    paletteOpenClose: palOpen && palClosed,
    a11yAudit,
    scrollPerf,
    reducedMotionDur: rmDur,
  }, null, 2));
} finally {
  await browser.close();
  server.close();
}
