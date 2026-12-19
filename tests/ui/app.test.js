// The app in a real browser (Chromium through Playwright): what the unit tests cannot see.
// Run with `npm run test:ui`; the first time, fetch the browser with `npx playwright install chromium`.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '../../src');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
let server, browser, origin;

before(async () => {
    server = http.createServer((request, response) => {
        const file = path.join(ROOT, decodeURIComponent(new URL(request.url, 'http://x').pathname));
        if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
        response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(response);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch();
});
after(async () => { await browser.close(); server.close(); });

// A fresh profile with the app open and its notes restored.
async function open(options = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ru-RU', ...options });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/MarkDownEditor.html`);
    await page.evaluate(() => window.FgsStore.restored);
    await page.waitForSelector('.tab-item', { state: 'attached' });
    return { context, page, errors };
}
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const reopen = async page => { await page.reload(); await page.evaluate(() => window.FgsStore.restored); await page.waitForSelector('.tab-item', { state: 'attached' }); };
const titles = page => page.evaluate(() => window.FgsActions.notes().map(note => note.title));
// One finger moved across the screen, through the browser's own touch input.
async function swipe(page, from, to, steps = 8) {
    const client = await page.context().newCDPSession(page);
    const point = (x, y) => [{ x, y, id: 1 }];
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(...from) });
    for (let i = 1; i <= steps; i++) {
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps) });
        await page.waitForTimeout(16);
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(450);
}

test('typed text survives a restart, and a note larger than localStorage can hold is kept', async () => {
    const { context, page, errors } = await open();
    await page.click('.new-tab-button');
    await page.click('#markdown-editor');
    await page.keyboard.type('Список покупок');
    await page.evaluate(() => window.FgsActions.createDocument('Большая.md', 'x'.repeat(6 * 1024 * 1024)));
    await page.waitForFunction(() => document.getElementById('save-status').textContent.includes('сохран'));
    await page.waitForTimeout(600);
    await reopen(page);
    const notes = await page.evaluate(() => window.FgsActions.notes().map(note => ({ title: note.title, size: note.content.length, text: note.content.slice(0, 20) })));
    assert.equal(notes.length, 3);
    assert.equal(notes[1].text, 'Список покупок');
    assert.equal(notes[2].size, 6 * 1024 * 1024);
    assert.deepEqual(errors, []);
    await context.close();
});

test('notes saved by an older version in localStorage are moved over', async () => {
    const context = await browser.newContext({ locale: 'ru-RU' });
    await context.addInitScript(() => {
        if (localStorage.getItem('seeded')) return;
        localStorage.setItem('seeded', '1');
        localStorage.setItem('fgsnotes.workspace.v1', JSON.stringify({ documents: [{ id: 1, uid: 'old', title: 'Старая.md', content: 'из прошлой версии' }], activeDocumentIndex: 0, nextDocumentId: 2 }));
    });
    const page = await context.newPage();
    await page.goto(`${origin}/MarkDownEditor.html`);
    await page.evaluate(() => window.FgsStore.restored);
    assert.deepEqual(await titles(page), ['Старая.md']);
    await page.click('#markdown-editor');
    await page.keyboard.type('!');
    await page.waitForFunction(() => localStorage.getItem('fgsnotes.workspace.v1') === null);
    await reopen(page);
    assert.equal(await page.evaluate(() => window.FgsActions.notes()[0].content), 'из прошлой версии!');
    await context.close();
});

test('a change made right before the app closes is not lost', async () => {
    const { context, page } = await open();
    await page.click('#markdown-editor');
    await page.keyboard.type('успел');
    await reopen(page);                     // at once: the 300 ms autosave has not fired yet
    assert.equal((await page.evaluate(() => window.FgsActions.notes()[0].content)).includes('успел'), true);
    await context.close();
});

test('a closed note waits in the trash and comes back with its text', async () => {
    const { context, page, errors } = await open();
    await page.evaluate(() => window.FgsActions.createDocument('Поход.md', 'Купить палатку'));
    await page.click('.tab-item.active .close-tab');
    assert.equal((await titles(page)).includes('Поход.md'), false);
    await page.click('#notes-button');
    await page.click('.notes-window .nl-nav[data-section="trash"]');
    assert.equal(await page.textContent('.notes-window .nl-list .nl-title'), 'Поход');
    await page.click('.notes-window .nl-restore');
    assert.equal(await page.isVisible('.notes-window'), false);
    assert.equal(await page.inputValue('#markdown-editor'), 'Купить палатку');
    assert.equal(await page.evaluate(() => window.FgsActions.trash().length), 0);
    await reopen(page);
    assert.equal((await titles(page)).includes('Поход.md'), true);
    assert.deepEqual(errors, []);
    await context.close();
});

test('the notes window: search, tags, pinning and order', async () => {
    const { context, page, errors } = await open();
    await page.evaluate(() => {
        window.FgsActions.createDocument('Работа.md', 'Отчёт к пятнице #работа');
        window.FgsActions.createDocument('Отпуск.md', 'Билеты и отель #отдых');
    });
    await page.click('#notes-button');
    const rows = () => page.$$eval('.notes-window .nl-scroll > .nl-list .nl-title', nodes => nodes.map(node => node.textContent));
    assert.deepEqual(await rows(), ['Начните здесь', 'Работа', 'Отпуск']);
    await page.fill('.notes-window .nl-search input', 'отель');
    assert.deepEqual(await rows(), ['Отпуск']);
    await page.fill('.notes-window .nl-search input', '');
    await page.click('.notes-window .nl-tag:text("#работа")');
    assert.deepEqual(await rows(), ['Работа']);
    await page.click('.notes-window .nl-tag:text("Все")');
    await page.click('.notes-window .nl-item:nth-child(3) .nl-pin');
    assert.deepEqual(await rows(), ['Отпуск', 'Начните здесь', 'Работа']);
    await page.click('.notes-window .nl-sort');
    assert.deepEqual(await rows(), ['Отпуск', 'Работа', 'Начните здесь']);
    await page.click('.notes-window .nl-item:nth-child(2) .nl-open');
    assert.equal(await page.isVisible('.notes-window'), true);
    await page.click('.notes-window .nl-go');
    assert.equal(await page.inputValue('#markdown-editor'), 'Отчёт к пятнице #работа');
    await reopen(page);
    assert.equal(await page.evaluate(() => window.FgsActions.notes().find(note => note.title === 'Отпуск.md').pinned), true);
    assert.deepEqual(errors, []);
    await context.close();
});

test('settings open, switch section and close with Escape', async () => {
    const { context, page, errors } = await open();
    await page.click('#settings-button');
    assert.equal(await page.isVisible('.settings-window'), true);
    await page.click('.settings-nav-item[data-settings-section="sync"]');
    assert.equal(await page.isVisible('#sync-enabled + .setting-toggle-track'), true);
    for (const section of ['sync', 'ai', 'editor']) {
        await page.click(`.settings-nav-item[data-settings-section="${section}"]`);
        const note = page.locator('.settings-panel.is-active > .settings-note');
        await note.waitFor();
        const inset = await note.evaluate(el => el.parentElement.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
        assert.ok(inset >= 12, `${section} footer has only ${inset}px below the text`);
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('.settings-window'), false);
    assert.deepEqual(errors, []);
    await context.close();
});

test('phone: the drawer follows an edge swipe and the title swipes between notes', async () => {
    const { context, page, errors } = await open(phone);
    await page.evaluate(() => { window.FgsActions.createDocument('Вторая.md', 'текст'); document.querySelector('.tab-item .tab-select').click(); });
    const drawerOpen = () => page.evaluate(() => document.documentElement.classList.contains('m-drawer-open'));
    await swipe(page, [6, 400], [280, 404]);
    assert.equal(await drawerOpen(), true);
    assert.equal(await page.locator('.m-drawer .nl-item').count(), 2);
    await swipe(page, [300, 500], [60, 504]);
    assert.equal(await drawerOpen(), false);
    const title = () => page.textContent('.m-title');
    assert.equal(await title(), 'Начните здесь');
    await swipe(page, [280, 30], [110, 32]);
    assert.equal(await title(), 'Вторая');
    await swipe(page, [110, 30], [280, 32]);
    assert.equal(await title(), 'Начните здесь');
    assert.deepEqual(errors, []);
    await context.close();
});

test('phone: the actions sheet opens from the dock, makes a note and is dragged away', async () => {
    const { context, page, errors } = await open(phone);
    const sheetOpen = () => page.evaluate(() => document.documentElement.classList.contains('m-sheet-open'));
    await swipe(page, [150, 800], [152, 700]);
    assert.equal(await sheetOpen(), true);
    await page.tap('.m-tile[data-sheet="new"]');
    await page.waitForFunction(() => window.FgsActions.notes().length === 2);
    assert.equal(await sheetOpen(), false);
    await page.tap('.m-header .m-icon:last-child');
    assert.equal(await sheetOpen(), true);
    await page.waitForTimeout(450);         // let it slide in before taking hold of it
    const top = await page.evaluate(() => document.querySelector('.m-sheet-head').getBoundingClientRect().top);
    await swipe(page, [195, top + 10], [196, top + 330]);
    assert.equal(await sheetOpen(), false);
    assert.deepEqual(errors, []);
    await context.close();
});

test('phone: settings open as a list of sections, a section opens its page and Back returns', async () => {
    const { context, page, errors } = await open(phone);
    const where = () => page.evaluate(() => document.querySelector('.settings-window').dataset.mPage);
    await page.tap('#settings-button');
    assert.equal(await where(), 'list');
    assert.equal(await page.isVisible('.settings-main'), false);
    await page.tap('.settings-nav-item[data-settings-section="editor"]');
    assert.equal(await where(), 'detail');
    assert.equal(await page.textContent('#settings-panel-title'), 'Редактор');
    assert.equal(await page.isVisible('.settings-nav'), false);
    await page.tap('.m-set-back');
    assert.equal(await where(), 'list');
    await page.tap('.m-set-close');
    assert.equal(await page.isVisible('.settings-window'), false);
    await page.tap('#settings-button');
    assert.equal(await where(), 'list');        // not the section left open last time
    assert.deepEqual(errors, []);
    await context.close();
});

test('NotebookLM tab starts empty, then takes a file and a chosen note', async () => {
    const { context, page, errors } = await open();
    await page.click('#lm-button');
    await page.waitForSelector('.lm-board');
    assert.equal(await page.locator('.lm-format').count(), 6);
    assert.equal(await page.getAttribute('.lm-format.is-on', 'data-kind'), 'briefing');
    assert.equal(await page.locator('.lm-source').count(), 0);
    assert.match(await page.textContent('.lm-lead'), /не подключаются/);
    const boards = () => page.locator('.tab-item', { hasText: 'Подборка' }).count();
    assert.equal(await boards(), 1);
    await page.click('#lm-button');
    assert.equal(await boards(), 2);
    const board = page.locator('.lm-board:not([hidden])');
    await board.locator('[data-lm="notes"]').click();
    await board.locator('.lm-picker').waitFor();
    assert.equal(await board.locator('.lm-picker-list input:checked').count(), 0);
    await board.locator('.lm-picker-list input:not(:disabled)').first().check();
    await board.locator('[data-lm="confirm"]').click();
    assert.equal(await board.locator('.lm-source').count(), 1);
    await page.route('https://example.com/article', route => route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<html><head><title>Статья</title></head><body><article><p>Текст страницы про клетки.</p></article></body></html>'
    }));
    await board.locator('[data-lm="web"]').click();
    await board.locator('[data-lm="url"]').fill('https://example.com/article');
    await board.locator('[data-lm="url-form"]').evaluate(form => form.requestSubmit());
    await page.waitForFunction(() => document.querySelectorAll('.lm-board:not([hidden]) .lm-source').length === 2);
    assert.match(await board.locator('.lm-source').nth(1).textContent(), /Статья/);
    assert.match(await board.locator('.lm-source').nth(1).textContent(), /Сайт/);
    await page.keyboard.press('Escape');
    assert.equal(await boards(), 1);
    assert.deepEqual(errors, []);
    await context.close();
});

test('another window opens, and a third one after it', async () => {
    const { context, page, errors } = await open();
    const first = page.waitForEvent('popup');
    await page.click('#new-window-button');
    const second = await first;
    await second.waitForSelector('.tab-item');
    const next = page.waitForEvent('popup');
    await page.click('#new-window-button');
    const third = await next;
    await third.waitForSelector('.tab-item');
    assert.equal(context.pages().length, 3);
    assert.deepEqual(errors, []);
    await context.close();
});

test('split view scrolls the note and the preview together', async () => {
    const { context, page, errors } = await open();
    await page.click('.view-switch button[data-view="split"]');
    const lines = ['START', ...Array.from({ length: 80 }, (_, index) => 'line ' + index), 'END'];
    await page.fill('#markdown-editor', lines.join('\n\n'));
    await page.waitForFunction(() => document.getElementById('preview').textContent.includes('END'));
    const tops = () => page.evaluate(() => {
        const editor = document.getElementById('markdown-editor');
        const preview = document.getElementById('preview');
        const live = document.querySelector('.live-host .cm-scroller');
        const source = document.documentElement.dataset.live !== undefined && live ? live : editor;
        return {
            editor: source.scrollTop,
            preview: preview.scrollTop,
            editorMax: source.scrollHeight - source.clientHeight,
            previewMax: preview.scrollHeight - preview.clientHeight
        };
    });
    // Scroll events arrive with the next frame, and the pane they move answers one frame later.
    const scroll = async (selector, top) => {
        await page.evaluate(([selector, top]) => new Promise(done => {
            const pane = document.querySelector(selector);
            pane.scrollTop = top === 'end' ? pane.scrollHeight : top;
            requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)));
        }), [selector, top]);
        return tops();
    };
    await page.evaluate(() => document.getElementById('markdown-editor').setSelectionRange(0, 0));
    let at = await scroll('#markdown-editor', 0);
    assert.ok(at.editorMax > 50 && at.previewMax > 50);
    assert.ok(at.preview < 2, JSON.stringify(at));
    at = await scroll('#markdown-editor', 'end');
    assert.ok(at.editor > at.editorMax - 2 && at.preview > at.previewMax * 0.9, JSON.stringify(at));
    at = await scroll('#preview', 0);
    assert.ok(at.preview < 2 && at.editor < 2, JSON.stringify(at));
    await page.evaluate(() => { document.documentElement.dataset.livePreview = 'on'; });
    await page.waitForSelector('.live-host .cm-scroller');
    at = await scroll('.live-host .cm-scroller', 'end');
    assert.ok(at.editor > at.editorMax * 0.9 && at.preview > at.previewMax * 0.9, JSON.stringify(at));
    at = await scroll('#preview', 0);
    assert.ok(at.preview < 2 && at.editor < 2, JSON.stringify(at));
    assert.deepEqual(errors, []);
    await context.close();
});

test('a short preview does not scroll the last line being typed behind the tools', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const editor = page.locator('#markdown-editor');
    await editor.fill(Array(45).fill('строка').join('\n'));
    await editor.press('Enter');
    await page.keyboard.insertText('Финал');
    await page.waitForFunction(() => document.getElementById('preview').textContent.includes('Финал'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const { lastLine, dock } = await editor.evaluate(input => ({
        lastLine: input.getBoundingClientRect().top + input.scrollHeight - input.scrollTop - parseFloat(getComputedStyle(input).paddingBottom),
        dock: document.querySelector('.tool-lens').getBoundingClientRect().top
    }));
    assert.ok(lastLine < dock);
    assert.deepEqual(errors, []);
});

test('switching tabs keeps the place in the note and the tab strip', async () => {
    const { context, page, errors } = await open();
    const tab = page.locator('.tab-glass.is-on');
    await tab.waitFor();
    const bounds = await tab.boundingBox();
    const editor = await page.locator('.editor-column').boundingBox();
    assert.ok(Math.abs(bounds.y + bounds.height - editor.y) <= 1);
    assert.equal(await tab.evaluate(el => getComputedStyle(el).borderBottomLeftRadius), '0px');
    assert.equal(await page.locator('.editor-column').evaluate(el => getComputedStyle(el).boxShadow), 'none');
    const lines = ['START', ...Array.from({ length: 60 }, (_, index) => 'line ' + index), 'END'];
    await page.fill('#markdown-editor', lines.join('\n\n'));
    const back = await page.evaluate(() => {
        const editor = document.getElementById('markdown-editor');
        editor.focus();
        editor.scrollTop = 800;
        editor.setSelectionRange(120, 140);
        const top = editor.scrollTop;
        document.querySelector('.new-tab-button').click();
        editor.value = 'second note';
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('.tab-item .tab-select').click();
        return { top, back: editor.scrollTop, start: editor.selectionStart, end: editor.selectionEnd };
    });
    assert.equal(back.back, back.top);
    assert.equal(back.start, 120);
    assert.equal(back.end, 140);
    for (let i = 0; i < 12; i++) await page.click('.new-tab-button');
    const strip = await page.evaluate(() => {
        const bar = document.querySelector('.pane-leaf.is-active .tab-bar');
        bar.scrollLeft = 500;
        const kept = bar.scrollLeft;
        const tabs = [...bar.querySelectorAll('.tab-item')];
        const visible = tabs.findIndex(tab => tab.offsetLeft >= kept + 40 && tab.offsetLeft + tab.offsetWidth <= kept + bar.clientWidth - 40);
        tabs[visible].querySelector('.tab-select').click();
        return { kept, after: bar.scrollLeft, visible };
    });
    assert.ok(strip.visible > 0, JSON.stringify(strip));
    assert.ok(Math.abs(strip.after - strip.kept) < 2, JSON.stringify(strip));
    assert.deepEqual(errors, []);
    await context.close();
});

test('FrogeeSoft is the default dark and light theme, the previous palettes stay as old choices', async () => {
    const { context, page, errors } = await open();
    const token = name => page.evaluate(prop => getComputedStyle(document.documentElement).getPropertyValue(prop).trim().toLowerCase(), name);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.equal(await token('--window-bg'), '#101312');
    assert.equal(await token('--card-bg'), '#1b1f1e');
    assert.equal(await token('--accent-color'), '#21aabe');
    assert.equal(await token('--text-color'), '#f3f4f6');
    // The theme list lives in a closed settings panel, so the choice is applied without waiting for it to be shown.
    const choose = value => page.selectOption('#theme', value, { force: true });
    await choose('light');
    assert.equal(await token('--window-bg'), '#ecefed');
    assert.equal(await token('--accent-color'), '#127587');
    assert.equal(await token('--text-color'), '#1c1d22');
    await choose('legacy-dark');
    assert.equal(await token('--window-bg'), '#17181a');
    assert.equal(await token('--card-bg'), '#27282c');
    await choose('legacy-light');
    assert.equal(await token('--window-bg'), '#e8ebf1');
    assert.equal(await token('--card-bg'), '#fff');
    await page.click('#theme-button');
    assert.equal(await page.locator('.theme-menu [data-kind="mode"]').count(), 4);
    assert.deepEqual(errors, []);
    await context.close();
});

test('settings navigation keeps its icons and translates with the panel title', async () => {
    const { context, page, errors } = await open({ viewport: { width: 800, height: 600 } });
    await page.click('#settings-button');
    const active = page.locator('.settings-nav-item.is-active');
    for (const [language, title] of [['en', 'Appearance'], ['ru', 'Внешний вид']]) {
        await page.selectOption('#language', language);
        assert.equal((await active.textContent()).trim(), title);
        assert.equal(await active.locator('.icon').count(), 1);
        assert.equal(await page.textContent('#settings-panel-title'), title);
    }
    assert.deepEqual(errors, []);
    await context.close();
});

test('plugin actions share the main glass toolbar and overflow in a short window', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    const buttons = page.locator('.sidebar-plugin-buttons .plugin-tool');
    await page.waitForSelector('.sidebar-plugin-buttons [data-plugin="sync.js"]');
    const names = () => buttons.evaluateAll(items => items.map(button => button.dataset.plugin));
    const original = await names();
    assert.deepEqual(original, ['calendar.js', 'exildraw.js', 'sync.js']);
    const toolbar = page.locator('.sidebar-main-buttons');
    assert.equal(await toolbar.locator('.plugin-tool').count(), original.length);
    assert.equal(await toolbar.locator('.sidebar-plugin-buttons .glass-surface').count(), 0);
    const spacing = await toolbar.evaluate(group => {
        const boxes = [...group.querySelectorAll('.sidebar-button')].filter(button => button.offsetHeight)
            .map(button => button.getBoundingClientRect());
        return boxes.slice(1).map((box, i) => box.top - boxes[i].bottom);
    });
    assert.ok(spacing.every(gap => gap === spacing[0]));
    await page.setViewportSize({ width: 900, height: 525 });
    await page.click('.plugin-more');
    assert.equal(await page.locator('.plugin-menu [role="menuitem"]').count() + await buttons.count() - 1, original.length);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('.plugin-menu'), false);
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForSelector('.sidebar-plugin-buttons [data-plugin="sync.js"]');
    assert.deepEqual(await names(), original);
    assert.deepEqual(errors, []);
});

test('desktop glass works immediately, keeps tuning optional and remembers an explicit opt-out', async () => {
    const { context, page, errors } = await open();
    const mode = () => page.getAttribute('html', 'data-liquid-glass');
    const filter = selector => page.locator(selector).evaluate(node => getComputedStyle(node).backdropFilter);
    assert.equal(await mode(), 'regular');
    assert.match(await filter('.tool-lens'), /blur\(/);
    assert.equal(await filter('.editor-column'), 'none');
    await page.click('#settings-button');
    assert.equal(await page.isChecked('#glass-enabled'), true);
    assert.equal(await page.isVisible('#glass-details'), false);
    await page.click('#glass-disclosure');
    assert.equal(await page.getAttribute('#glass-disclosure', 'aria-expanded'), 'true');
    await page.selectOption('#liquid-glass', 'clear');
    await page.selectOption('#glass-quality', 'high');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.settings-window')).backdropFilter.includes('url('));
    await page.locator('#glass-window-transparency').fill('65');
    assert.equal(await page.textContent('#glass-transparency-value'), '65%');
    await page.selectOption('#glass-quality', 'low');
    assert.match(await filter('.tool-lens'), /^blur\(/);
    assert.equal(await page.locator('feDisplacementMap').count(), 0);
    assert.equal(await page.locator('.glass-surface').count(), 0);
    await page.click('#glass-enabled');
    assert.equal(await page.isVisible('#glass-details'), false);
    assert.equal(await page.isDisabled('#glass-disclosure'), true);
    assert.equal(await filter('.settings-window'), 'none');
    assert.equal(await page.isDisabled('#glass-window-transparency'), true);
    await reopen(page);
    assert.equal(await mode(), 'off');
    assert.equal(await filter('.tool-lens'), 'none');
    await page.click('#settings-button');
    await page.locator('#glass-enabled').press('Space');
    assert.equal(await mode(), 'clear');
    assert.equal(await page.inputValue('#glass-window-transparency'), '65');
    assert.equal(await page.isVisible('#glass-details'), false);
    assert.deepEqual(errors, []);
    await context.close();
});

test('the toolbar glint follows the pointer while both scrollports extend behind it', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    const lens = page.locator('.tool-lens');
    const box = await lens.boundingBox();
    for (const selector of ['#markdown-editor', '#preview']) {
        const area = await page.locator(selector).evaluate(node => ({
            edge: node.getBoundingClientRect().bottom, pane: node.parentElement.getBoundingClientRect().bottom,
            space: parseFloat(getComputedStyle(node).paddingBottom)
        }));
        assert.ok(Math.abs(area.edge - area.pane) <= 1 && area.edge > box.y + box.height, selector);
        assert.ok(area.edge - area.space < box.y, selector);
    }
    if (!await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))) {
        assert.equal(await page.locator('.glass-surface').count(), 0);
        return;
    }
    await page.waitForSelector('.view-glass[data-glass-ready]');
    await page.waitForSelector('.sidebar-main-buttons[data-glass-ready]');
    await page.waitForSelector('.tool-lens[data-glass-ready]');
    for (const part of [0.35, 0.65]) {
        await page.mouse.move(box.x + box.width * part, box.y + 4);
        // Compare two patches of the actual WebGL output, excluding the HTML hover fill.
        await page.waitForFunction(fraction => {
            const canvas = document.querySelector('.tool-lens .glass-surface');
            const peak = at => {
                const pixels = canvas.getContext('2d').getImageData(canvas.width * at - 5, 6, 10, 12).data;
                let max = 0;
                for (let i = 0; i < pixels.length; i += 4) max = Math.max(max, pixels[i] * pixels[i + 3] / 255);
                return max;
            };
            return peak(fraction) > peak(1 - fraction) + 35;
        }, part, { timeout: 5000 });
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForSelector('.glass-surface', { state: 'detached' });
    assert.deepEqual(errors, []);
});

test('glass controls follow native keyboard events and keep working without WebGL2', async () => {
    const { context, page, errors } = await open();
    const check = async () => {
        await page.click('#settings-button');
        await page.click('#glass-disclosure');
        const range = page.locator('#glass-window-transparency');
        const before = Number(await range.inputValue());
        await range.press('ArrowRight');
        assert.equal(await page.textContent('#glass-transparency-value'), (before + 1) + '%');
        await page.click('[data-settings-section="editor"]');
        const toggle = page.locator('#word-wrap');
        const wasChecked = await toggle.isChecked();
        await toggle.press('Space');
        assert.equal(await toggle.isChecked(), !wasChecked);
        assert.equal(await page.evaluate(() => window.FgsSettings.get()['word-wrap']), wasChecked ? 'off' : 'on');
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.glass-control-canvas').count(), 0);
    };
    await check();
    await context.addInitScript(() => {
        const context = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            return type === 'webgl2' ? null : context.call(this, type, ...args);
        };
    });
    await reopen(page);
    await check();
    assert.deepEqual(errors, []);
    await context.close();
});

test('high contrast removes glass without overwriting the preset, and reading hides formatting', async () => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce', contrast: 'more' });
    assert.equal(await page.locator('.lg').count(), 0);
    await page.emulateMedia({ contrast: 'no-preference', reducedMotion: 'reduce' });
    await page.waitForSelector('.tool-lens.lg');
    await page.click('.view-switch [data-view="preview"]');
    assert.equal(await page.isVisible('.editor-tools'), false);
    await page.click('.view-switch [data-view="editor"]');
    assert.equal(await page.isVisible('.editor-tools'), true);
    const aligned = await page.evaluate(() => {
        const lens = document.querySelector('.view-glass');
        const rect = lens.getBoundingClientRect();
        const active = document.querySelector('.view-switch [aria-pressed="true"]').getBoundingClientRect();
        return lens.getAnimations().length === 0 && Math.abs(rect.left - active.left) <= 1 && Math.abs(rect.width - active.width) <= 1;
    });
    assert.equal(aligned, true);
    assert.deepEqual(errors, []);
    await context.close();
});

test('a mermaid block is drawn in the preview', async () => {
    const { context, page, errors } = await open();
    await page.fill('#markdown-editor', '```mermaid\nflowchart LR\n  A-->B\n```');
    await page.waitForSelector('.preview-content .mermaid-block svg');
    assert.match(await page.locator('.preview-content .mermaid-block svg').innerHTML(), /A/);
    assert.deepEqual(errors, []);
    await context.close();
});

async function drawStroke(page, y) {
    const box = await page.locator('.exd-live').boundingBox();
    await page.mouse.move(box.x + box.width * .4, box.y + box.height * y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .6, box.y + box.height * (y + .1), { steps: 6 });
    await page.mouse.up();
}

test('drawing: insert a stroke and a shape, then edit the embedded SVG in place', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    const board = page.locator('.exd-back');
    const action = name => board.locator(`[data-action="${name}"]`);
    const readScene = async () => {
        const note = await page.inputValue('#markdown-editor');
        const images = [...note.matchAll(/!\[exildraw\]\(data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)\)/g)];
        assert.equal(images.length, 1);
        const svg = Buffer.from(images[0][1], 'base64').toString('utf8');
        return page.evaluate(source => {
            const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
            return JSON.parse(doc.querySelector('metadata#exildraw').textContent);
        }, svg);
    };

    await page.click('.new-tab-button');
    await page.click('.plugin-tool[data-plugin="exildraw.js"]');
    await board.locator('[data-tool="pen"]').click();
    const swatch = board.locator('.exd-sw[data-color]:not([aria-pressed="true"])').first();
    const ink = await swatch.getAttribute('data-color');
    await swatch.click();
    await board.locator('.exd-wd[data-width="7"]').click();
    assert.equal(await board.locator('.exd-sw[aria-pressed="true"]').getAttribute('data-color'), ink);
    await drawStroke(page, .35);
    const rect = board.locator('[data-tool="rect"]');
    await rect.click();
    assert.equal(await rect.getAttribute('aria-pressed'), 'true');
    await drawStroke(page, .55);
    await action('undo').click();
    assert.ok(await action('redo').isEnabled());
    await action('redo').click();
    await action('insert').click();
    const original = await readScene();
    assert.deepEqual(original.map(el => el.type), ['pen', 'rect']);
    assert.equal(original[0].color, ink);
    assert.equal(original[0].width, 7);
    assert.ok(original[0].points.length > 1);

    await page.click('#preview img[alt="exildraw"]');
    await board.locator('[data-tool="text"]').click();
    await board.locator('.exd-live').click();
    await board.locator('.exd-text').fill('Набросок & план');
    await board.locator('.exd-text').press('Enter');
    await page.evaluate(() => window.FgsSettings.update({ theme: 'light' }));
    assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
    const themedInk = await board.locator('.exd-sw').first().getAttribute('data-color');
    await action('insert').click();
    const updated = await readScene();
    assert.deepEqual(updated.slice(0, -1), original);
    assert.equal(updated.at(-1).text, 'Набросок & план');
    assert.equal(updated.at(-1).color, themedInk);
    assert.deepEqual(errors, []);
});

test('drawing: a narrow tab keeps a full canvas, grid and zoom controls', async t => {
    const { context, page, errors } = await open({ viewport: { width: 780, height: 720 }, reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.click('.plugin-tool[data-plugin="exildraw.js"]');
    const board = page.locator('.exd-back');
    const action = name => board.locator(`[data-action="${name}"]`);
    const zoom = async () => parseInt(await action('zoom').textContent(), 10);
    const insets = await board.locator('.exd-live').evaluate(canvas => {
        const tab = canvas.closest('.plugin-view').getBoundingClientRect();
        const bounds = canvas.getBoundingClientRect();
        return ['left', 'top', 'right', 'bottom'].map(side => Math.abs(tab[side] - bounds[side]));
    });
    assert.ok(insets.every(px => px <= 1), `Canvas insets: ${insets}`);
    const grid = action('grid');
    const before = await grid.getAttribute('aria-pressed');
    await grid.click();
    assert.equal(await grid.getAttribute('aria-pressed'), before === 'true' ? 'false' : 'true');
    await drawStroke(page, .4);
    await action('zoom-in').click();
    assert.ok(await zoom() > 100);
    await action('zoom').click();
    assert.equal(await zoom(), 100);
    await action('zoom-out').click();
    const reduced = await zoom();
    assert.ok(reduced < 100);
    await action('fit').click();
    assert.ok(await zoom() > reduced);
    assert.deepEqual(errors, []);
});

test('phone drawing: the dock yields to the palette and cancelling close keeps the drawing', async t => {
    const { context, page, errors } = await open(phone);
    t.after(() => context.close());
    await page.waitForSelector('.plugin-tool[data-plugin="exildraw.js"]', { state: 'attached' });
    await page.tap('.m-header .m-icon:last-child');
    await page.getByRole('button', { name: /Exildraw/ }).tap();
    const board = page.locator('.exd-back');
    await board.waitFor();
    assert.equal(await page.isVisible('.sidebar-toolbar'), false);
    const fits = await board.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return [...el.querySelectorAll('.exd-dock button')].every(button => {
            const box = button.getBoundingClientRect();
            return box.left >= bounds.left && box.right <= bounds.right && box.bottom <= bounds.bottom;
        });
    });
    assert.ok(fits);
    await swipe(page, [110, 340], [254, 411]);
    await board.locator('[data-action="close"]').tap();
    await board.getByRole('button', { name: 'Отмена' }).tap();
    await board.locator('[data-action="insert"]').tap();
    await page.waitForSelector('.sidebar-toolbar');
    assert.match(await page.inputValue('#markdown-editor'), /!\[exildraw\]/);
    assert.deepEqual(errors, []);
});
