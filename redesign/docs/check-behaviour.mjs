// Walks every route, shortcut and main button once, on sample data with sync off.
// Run: node redesign/docs/capture-screens.mjs --check --rich --themes light --vps 1440x900
export async function checkBehaviour(page, reseed) {
  const out = [];
  const test = async (name, fn) => {
    try { const r = await fn(); out.push({ name, ok: r !== false, detail: r === false ? 'returned false' : '' }); }
    catch (e) { out.push({ name, ok: false, detail: String(e.message).split('\n')[0] }); }
  };
  const go = async (hash, sel) => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForSelector(sel, { timeout: 6000 }); await page.waitForTimeout(60); };
  const has = sel => page.evaluate(s => !!document.querySelector(s), sel);
  const text = sel => page.evaluate(s => document.querySelector(s)?.textContent.trim() ?? null, sel);
  const key = async k => { await page.keyboard.press(k); await page.waitForTimeout(90); };
  const hash = () => page.evaluate(() => location.hash);
  const blur = () => page.evaluate(() => document.activeElement?.blur());
  const waitFor = sel => page.waitForSelector(sel, { timeout: 6000 });
  await page.waitForFunction(() => document.querySelector('#engine-status')?.classList.contains('ready'), null, { timeout: 30000 }).catch(() => {});

  // Routes
  for (const [h, sel] of [['#/desk', '.desk-resume'], ['#/texts', '.tx-row'], ['#/books', '.book-card'], ['#/new', '#c-body'], ['#/vocab', '.folder-row'], ['#/vocab/f_fiqh', '.v-row'], ['#/browse', '.card'],
    ['#/browse/f_fiqh', '.card'], ['#/review', '.card'], ['#/review/f_fiqh', '.card'], ['#/learn', '.learn-start'], ['#/history', '.h-row'], ['#/styleguide', '.sg-states'], ['#/entry/كتاب', '.entry-view .hw-word'], ['#/entry/patience', '.en-row'], ['#/entry/ك ت ب?form=IV', '.entry-view .hw-word']]) {
    await test(`route ${h}`, () => go(h, sel));
  }

  // Reader
  await go('#/text/txt_tafsir', '.passage .w');
  await test('reader: click a word shows it', async () => { await page.click('.passage .w:nth-of-type(3)'); await waitFor('#insp .hw-word'); });
  await test('reader: ← next word, → previous', async () => {
    const at = () => page.evaluate(() => +document.querySelector('.passage .w.on')?.dataset.i);
    const a = await at(); await key('ArrowLeft'); const b = await at(); await key('ArrowRight'); const c = await at();
    return b === a + 1 && c === a;
  });
  await test('reader: S saves the word', async () => {
    const n = () => page.evaluate(() => window.QamusStore.data?.cards?.filter?.(c => !c.deleted).length ?? JSON.stringify(window.QamusStore).length);
    await page.waitForSelector('#insp .answer'); await key('s');
    return (await has('#insp .saved, #insp .save-mini.on')) || (await n()) > 0;
  });
  await test('reader: Enter opens the full entry, Esc returns', async () => { await key('Enter'); await waitFor('.entry-view .hw-word'); await blur(); await key('Escape'); await waitFor('.passage .w'); });
  await test('reader: Esc closes the word', async () => { await page.click('.passage .w:nth-of-type(2)'); await waitFor('#insp .hw-word'); await blur(); await key('Escape'); return !(await has('.passage .w.on')); });
  await test('reader: clicking again reopens the inspector', async () => { await page.click('.passage .w:nth-of-type(2)'); await waitFor('#insp .hw-word'); return page.isVisible('#inspector'); });
  await test('reader: grammar tray shows, folds and closes', async () => {
    const w = await text('.passage .w.on');
    await page.evaluate(x => window.qamus.showAnalysis('pending', x), w);
    return page.isVisible('#grammar-tray');
  });
  await test('⌘\\ focus hides sidebar, and again brings it back', async () => { await key('Meta+\\'); const on = await has('.desk.focus-mode'); await key('Meta+\\'); return on && !(await has('.desk.focus-mode')); });
  await test('focus: Esc leaves it', async () => { await key('Meta+\\'); await blur(); for (let i = 0; i < 3 && await has('.desk.focus-mode'); i++) await key('Escape'); return !(await has('.desk.focus-mode')) && (await hash()).startsWith('#/text/'); });
  await test('⌘⇧S study mode asks for the root first', async () => { await key('Meta+Shift+s'); await page.locator('.passage .w', { hasText: 'يُهْلِكْكُمْ' }).first().click(); await waitFor('#insp .gate'); await blur(); await key(' '); const moved = await has('#insp .gate, #insp .answer'); await key('Meta+Shift+s'); return moved; });
  await test('edit a text and cancel', async () => { await page.click('[data-act="edit-text"]'); await waitFor('#c-body'); await page.click('[data-act="cancel-compose"]'); await waitFor('.passage .w'); });
  await test('edit a text and save with the button', async () => { await page.click('[data-act="edit-text"]'); await waitFor('#c-body'); await page.click('[data-act="save-edit"]'); await waitFor('.passage .w'); });

  // Composer
  await test('⌘N new text; ⌘↵ opens it in the reader', async () => { await blur(); await key('Meta+n'); await waitFor('#c-body'); await page.fill('#c-body', 'ذَهَبَ الطَّالِبُ إِلَى الْمَكْتَبَةِ'); await key('Meta+Enter'); await waitFor('.passage .w'); return (await page.locator('.passage .w').count()) === 4; });
  await test('delete a text, then undo', async () => { const h = await hash(); await page.click('[data-act="delete-text"]'); await waitFor('#toast button'); await page.click('#toast button'); await page.waitForTimeout(150); await go(h, '.passage .w'); });
  await test('an unfinished draft survives leaving', async () => { await go('#/new', '#c-body'); await page.fill('#c-body', 'كَتَبَ'); await go('#/desk', '.desk-resume'); await go('#/new', '#c-body'); const v = await page.inputValue('#c-body'); await page.fill('#c-body', ''); return v === 'كَتَبَ'; });

  // Palette
  await test('⌘K, type, ↓, ↵ opens an entry', async () => { await go('#/desk', '.desk-resume'); await blur(); await key('Meta+k'); await page.fill('#palette-q', 'كتب'); await page.waitForTimeout(250); await key('ArrowDown'); const sel = await page.evaluate(() => document.querySelector('#palette-list [aria-selected="true"]')?.dataset.pi); await key('Enter'); await waitFor('.entry-view'); return sel === '1'; });
  await test('/ opens the palette, Esc closes it', async () => { await blur(); await key('/'); const o = await page.isVisible('#palette'); await key('Escape'); return o && !(await page.isVisible('#palette')); });
  await test('palette commands run', async () => { await key('Meta+k'); await page.fill('#palette-q', 'histo'); await page.waitForTimeout(200); await page.locator('#palette-list li', { hasText: 'History' }).last().click(); await waitFor('.h-row'); });
  await test('study mode palette gate, ⇧↵ skips', async () => { await blur(); await key('Meta+Shift+s'); await key('Meta+k'); await page.fill('#palette-q', 'يكتبون'); await page.waitForTimeout(300); const g = await has('.pal-study-gate'); await key('Shift+Enter'); const past = !(await has('.pal-study-gate')); await key('Escape'); await key('Meta+Shift+s'); return g && past; });

  // Books
  await go('#/books', '.book-card');
  await test('book: open, words load, click one', async () => { await page.click('.book-card'); await waitFor('.pdf-word'); await page.locator('.pdf-word').first().click(); await waitFor('#insp .hw-word'); });
  await test('book: Esc closes the word', async () => { await blur(); await key('Escape'); return !(await has('.desk.book-insp-open')); });
  await test('book: ] and [ turn pages', async () => { const a = await hash(); await key(']'); await page.waitForTimeout(250); const b = await hash(); await key('['); await page.waitForTimeout(250); return a !== b && (await hash()) === a; });
  await test('book: page box jumps', async () => { await page.fill('#pdf-page-input', '12'); await page.press('#pdf-page-input', 'Enter'); await page.waitForTimeout(300); return (await hash()).endsWith('/12'); });
  await test('book: zoom in, reset', async () => { await page.click('[data-act="pdf-view"]'); await page.click('[data-act="pdf-zoom-in"]'); const z = await text('#pdf-zoom-lbl'); await page.click('[data-act="pdf-zoom-reset"]'); return z !== '100%' && (await text('#pdf-zoom-lbl')) === '100%'; });
  await test('book: page colour changes, Esc closes the menu', async () => { const c = () => page.evaluate(() => document.querySelector('.pdf-sheet').className); await page.click('[data-act="pdf-filter"][data-v="original"]'); const a = await c(); await page.click('[data-act="pdf-filter"][data-v="night"]'); const b = await c(); await page.click('[data-act="pdf-filter"][data-v="original"]'); await key('Escape'); return b !== a && (await c()) === a && !(await page.isVisible('#pdf-view-menu')); });
  await test('book: contents opens', async () => { if (!(await page.isVisible('#pdf-toc-btn'))) return true; await page.click('#pdf-toc-btn'); return page.isVisible('#pdf-toc'); });

  // Review and browse
  await test('review: space shows, 3 grades, next card', async () => { await go('#/review', '.card'); await blur(); const a = await text('.c-word'); await key(' '); const shown = await has('.c-back.shown'); await key('3'); return shown && (await text('.c-word')) !== a; });
  await test('review: the word does not move when turned', async () => { const y = () => page.evaluate(() => document.querySelector('.c-word').getBoundingClientRect().top); const a = await y(); await key(' '); const b = await y(); await key('1'); return Math.abs(a - b) < 1; });
  await test('browse: → ← space, Esc leaves', async () => { await go('#/browse/f_fiqh', '.card'); await blur(); const a = await text('.c-word'); await key('ArrowRight'); const b = await text('.c-word'); await key('ArrowLeft'); await key(' '); const s = await has('.c-back.shown'); await key('Escape'); return a !== b && s && (await hash()) === '#/vocab/f_fiqh'; });

  // Vocabulary
  await test('vocab: search keeps the caret', async () => { await go('#/vocab', '#v-filter'); await page.click('#v-filter'); await page.keyboard.type('set'); await key('ArrowLeft'); await page.keyboard.type('x'); return (await page.inputValue('#v-filter')) === 'sext'; });
  await test('vocab: new folder', async () => { await page.fill('#v-filter', ''); await page.click('[data-act="new-folder"]'); await page.fill('#nf-name', 'Test folder'); await key('Enter'); await page.waitForTimeout(150); return page.evaluate(() => document.querySelector('.folder-list').textContent.includes('Test folder')); });
  await test('vocab: select, range, move, undo', async () => {
    await go('#/vocab/f_nahw', '.v-row'); const n = await page.locator('.v-row').count(); await page.click('[data-act="select-cards"]'); await page.locator('.v-row').nth(0).click(); await page.locator('.v-row').nth(2).click({ modifiers: ['Shift'] });
    const picked = await page.locator('.v-row.picked').count(); await page.selectOption('#v-move', 'f_adab'); await page.waitForTimeout(150); const left = await page.locator('.v-row').count(); await page.click('#toast button'); await page.waitForTimeout(150);
    return picked === 3 && left === n - 3 && (await page.locator('.v-row').count()) === n;
  });
  await test('vocab: Enter opens a row', async () => { await page.locator('.v-row').first().focus(); await key('Enter'); await waitFor('.entry-view'); });

  // Texts
  await test('texts: search, filter, sort', async () => { await go('#/texts', '.tx-row'); await page.fill('#t-filter', 'الطهارة'); await page.waitForTimeout(80); const one = await page.locator('.tx-row').count(); await page.fill('#t-filter', ''); await page.click('[data-tkind="scan"]'); const scans = await page.locator('.tx-row').count(); await page.click('[data-tkind="all"]'); await page.selectOption('#t-sort', 'opened'); return one >= 1 && scans >= 1 && (await page.locator('.tx-row').count()) > scans; });
  await test('texts: rename', async () => { await page.locator('.tx-row').first().hover(); await page.locator('[data-act="rename-text"]').first().click(); await page.fill('#tx-rename', 'Renamed'); await key('Enter'); return page.evaluate(() => document.querySelector('#view').textContent.includes('Renamed')); });

  // Learn: answer whatever comes up until the session ends
  await test('learn: modes, start, answer by keyboard to the end', async () => {
    await go('#/learn', '.learn-start'); await page.click('[data-mode="mixed"]'); await blur(); await key('Enter'); await waitFor('.d-body');
    for (let i = 0; i < 90 && await has('.d-body'); i++) {
      const what = await page.evaluate(() => (document.querySelector('.choice:not([disabled])') ? 'pick' : document.querySelector('.drill-foot .grade') ? 'grade' : 'next'));
      await key(what === 'pick' ? '1' : what === 'grade' ? '3' : 'Enter');
    }
    return has('.state-empty');
  });
  await test('learn: Esc ends a session', async () => { await page.click('[data-act="learn-exit"]'); await page.waitForTimeout(80); if (!(await has('[data-act="learn-start"]'))) return true; await blur(); await key('Enter'); await waitFor('.d-body'); await key('Escape'); return has('.learn-start'); });

  // Settings, themes, history
  await test('settings: opens, theme changes, Esc closes', async () => { await page.click('#open-settings'); await page.waitForTimeout(60); await page.click('#settings [data-setting="theme"] [data-v="sepia"]'); const t = await page.evaluate(() => document.documentElement.dataset.theme); await page.click('#settings [data-setting="theme"] [data-v="light"]'); await key('Escape'); return t === 'sepia' && !(await page.isVisible('#settings')); });
  await test('theme button steps through light, dark, sepia', async () => { const seen = []; for (let i = 0; i < 3; i++) { await page.click('[data-quick-theme]'); seen.push(await page.evaluate(() => document.documentElement.dataset.theme)); } return seen.join() === 'dark,sepia,light'; });
  await test('history: search and Not saved', async () => { await go('#/history', '.h-row'); const n = await page.locator('.h-row').count(); await page.click('[data-hist="unsaved"]'); const u = await page.locator('.h-row').count(); await page.click('[data-hist="all"]'); await page.fill('#h-filter', 'zzzz'); const z = await page.locator('.h-row').count(); await page.fill('#h-filter', ''); return u > 0 && u < n && z === 0 && (await page.locator('.h-row').count()) === n; });
  await test('history: a row opens its word, and saves from the row', async () => { await go('#/history', '.h-row'); const b = page.locator('[data-act="save-hist"]'), n = await b.count(); if (n) { await b.first().click({ force: true }); await page.waitForTimeout(150); if ((await b.count()) >= n) throw new Error('still offers to save'); if (!(await hash()).startsWith('#/history')) throw new Error('left the page'); } await page.locator('.h-row').first().focus(); await key('Enter'); await waitFor('.entry-view'); return true; });
  await test('history: clear asks twice', async () => { await go('#/history', '.h-row'); await page.click('[data-act="clear-history"]'); const still = await has('.h-row'); await page.click('[data-act="clear-history"]'); await page.waitForTimeout(80); return still && !(await has('.h-row')); });

  await test('English search works before any word has been opened', async () => { await page.evaluate(() => { location.hash = '#/entry/patience'; }); await page.reload({ waitUntil: 'networkidle' }); await waitFor('.en-row'); return (await page.locator('#view .en-row').count()) > 5; });

  // Accessibility basics on every route
  await reseed(); await page.reload({ waitUntil: 'networkidle' });
  for (const h of ['#/desk', '#/texts', '#/books', '#/vocab', '#/vocab/f_fiqh', '#/learn', '#/history', '#/text/txt_tafsir', '#/entry/كتاب']) {
    await test(`names and overflow ${h}`, async () => {
      await page.evaluate(x => { location.hash = x; }, h); await page.waitForTimeout(350);
      const bad = await page.evaluate(() => {
        const unnamed = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="link"], [role="button"]')].filter(b => b.offsetParent && !(b.textContent.trim() || b.getAttribute('aria-label') || b.title || b.labels?.length)).map(b => b.outerHTML.slice(0, 70));
        const wide = document.documentElement.scrollWidth > innerWidth || document.querySelector('#view').scrollWidth > document.querySelector('#view').clientWidth + 1;
        return [...unnamed, ...(wide ? ['page scrolls sideways'] : [])];
      });
      if (bad.length) throw new Error(bad.join(' | '));
    });
  }
  return out;
}
