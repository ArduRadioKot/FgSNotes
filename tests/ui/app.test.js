// The app in a real browser (Chromium through Playwright): what the unit tests cannot see.
// Run with `npm run test:ui`; the first time, fetch the browser with `npx playwright install chromium`.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { once } = require('node:events');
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
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch();
});
after(async () => {
    try { await browser?.close(); }
    finally { server?.close(); }
});

// A fresh profile with the app open and its notes restored.
async function open({ nativePlatform, ...options } = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ru-RU', ...options });
    const page = await context.newPage();
    if (nativePlatform) await page.addInitScript(platform => {
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform, Plugins: {} };
    }, nativePlatform);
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

test('settings history restores the section, scroll and forward branch', async t => {
    const { context, page, errors } = await open({ viewport: { width: 900, height: 560 }, reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.click('#settings-button');
    const back = page.locator('#settings-back');
    const forward = page.locator('#settings-forward');
    const title = page.locator('#settings-panel-title');
    const body = page.locator('#settings-modal .settings-main-body');
    assert.ok(await back.isDisabled() && await forward.isDisabled());
    await body.evaluate(el => { el.scrollTop = 90; });
    await page.click('[data-settings-section="editor"]');
    await page.click('[data-settings-section="preview"]');
    await back.click();
    assert.equal(await title.textContent(), 'Редактор');
    await back.click();
    assert.equal(await title.textContent(), 'Внешний вид');
    assert.equal(await body.evaluate(el => el.scrollTop), 90);
    await forward.click();
    assert.equal(await title.textContent(), 'Редактор');
    await page.click('[data-settings-section="sync"]');
    assert.ok(await forward.isDisabled());
    await page.keyboard.press('Escape');
    await page.click('#settings-button');
    assert.ok(await back.isDisabled() && await forward.isDisabled());
    assert.deepEqual(errors, []);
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
    assert.equal(await page.isVisible('.settings-history'), false);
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

test('phone: long titles, note filters and action controls fit a narrow screen and a rotated phone', async t => {
    const { context, page, errors } = await open({ ...phone, viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.evaluate(() => window.FgsActions.createDocument('Итоги командной встречи за последний квартал.md', '#проект Протокол встречи'));
    const menu = page.locator('.m-header .m-icon').first();
    const fits = el => {
        const bounds = el.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1;
    };
    assert.ok(await page.locator('.m-header').evaluate(fits));
    await menu.tap();
    const drawer = page.locator('.m-drawer');
    assert.equal(await menu.getAttribute('aria-expanded'), 'true');
    const sort = drawer.getByRole('button', { name: 'Сначала новые' });
    const close = drawer.locator('.m-drawer-close');
    assert.equal(await sort.getAttribute('aria-pressed'), 'false');
    const initialClose = await close.boundingBox();
    await sort.tap();
    assert.equal(await sort.getAttribute('aria-pressed'), 'true');
    await drawer.getByRole('button', { name: '#проект', exact: true }).tap();
    assert.equal(await drawer.locator('.nl-item').count(), 1);
    for (const selector of ['.m-drawer-head', '.nl-open', '.m-drawer-foot']) {
        assert.ok(await drawer.locator(selector).evaluate(fits), selector);
    }
    // Both actions must fit inside the drawer even with wide Cyrillic glyphs on Linux.
    const head = await drawer.locator('.m-drawer-head').boundingBox();
    assert.deepEqual(await close.boundingBox(), initialClose);
    for (const button of [sort, close]) {
        const box = await button.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44 && box.x + box.width <= head.x + head.width);
    }
    await close.tap();
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    await page.tap('.m-header .m-icon:last-child');
    await page.setViewportSize({ width: 568, height: 320 });
    const sheet = page.locator('.m-sheet');
    assert.ok(await sheet.evaluate(fits));
    await sheet.locator('[data-sheet="settings"]').tap();
    await page.tap('[data-settings-section="appearance"]');
    await page.setViewportSize({ width: 320, height: 568 });
    await page.tap('#glass-disclosure');
    const summary = page.locator('.glass-summary');
    assert.ok(await summary.evaluate(fits));
    const title = await summary.locator('.setting-name').boundingBox();
    const toggle = await summary.locator('.setting-toggle').boundingBox();
    assert.ok(toggle.y < title.y + title.height && title.y < toggle.y + toggle.height);
    assert.deepEqual(errors, []);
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

test('NotebookLM sends source questions and generated notes to the selected provider and can return to Ollama', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    // Simulate the desktop bridge. No credentials, real models or network requests.
    await page.addInitScript(() => {
        let chunk;
        window.calls = [];
        window.electron = {
            loadConfig: async () => ({ 'ai-model': 'local', 'ai-url-custom': 'https://models.example/v1' }),
            saveConfig() {}, onSyncRequest() {}, syncStop() {},
            aiKeyStatus: async () => ({ keys: { openai: true } }),
            aiModels: async ({ provider }) => ({ ok: true, models: provider === 'ollama' ? ['local'] : ['first', provider + '-test'] }),
            onAiChunk(fn) { chunk = fn; return () => { chunk = null; }; },
            async aiChat({ id, provider, model, url, messages }) {
                window.calls.push({ provider, model, url, prompt: messages.at(-1).content });
                chunk({ id, delta: 'TITLE: Результат\n\nОтвет от ' + model + ' [1]' });
                return { ok: true };
            }
        };
    });
    await reopen(page);
    await page.fill('#markdown-editor', 'Источник для проверки провайдера');
    await page.click('#lm-button');
    const board = page.locator('.lm-board');
    await board.locator('[data-lm="notes"]').click();
    await board.locator('.lm-picker input').first().check();
    await board.locator('[data-lm="confirm"]').click();
    const question = board.locator('[data-lm="ask"]');
    await question.fill('Что в источнике?');
    const menu = page.locator('.lm-model-menu');
    const provider = menu.locator('select[data-model-provider]');
    const options = field => field.locator('option').evaluateAll(items => items.map(item => item.value));
    const select = async (id, model) => {
        await board.locator('[data-lm="model"]').click();
        await provider.selectOption(id);
        assert.deepEqual(await options(provider), await options(page.locator('#ai-provider')));
        await menu.locator('.model-option', { hasText: model }).click();
        assert.ok((await board.locator('.ai-model-name').textContent()).includes(model));
    };
    await select('openai', 'openai-test');
    assert.match(await board.locator('.lm-privacy').textContent(), /OpenAI/);
    assert.equal(await question.inputValue(), 'Что в источнике?');
    await question.press('Enter');
    await board.locator('.ai-scroll').getByText(/Ответ от openai-test/).waitFor();
    await select('custom', 'custom-test');
    await board.locator('[data-lm="go"]').click();
    await page.waitForSelector('#markdown-editor');
    assert.match(await page.inputValue('#markdown-editor'), /Ответ от custom-test/);
    await page.locator('.tab-select', { hasText: 'Подборка' }).click();
    await select('ollama', 'local');
    await question.fill('Уточни');
    await question.press('Enter');
    await board.locator('.ai-scroll').getByText(/Ответ от local/).waitFor();
    const calls = await page.evaluate(() => window.calls);
    assert.deepEqual(calls.map(({ provider, model }) => [provider, model]), [
        ['openai', 'openai-test'], ['custom', 'custom-test'], ['ollama', 'local']
    ]);
    assert.equal(calls[1].url, 'https://models.example/v1');
    assert.equal(calls[2].url, 'http://localhost:11434');
    for (const call of calls) assert.match(call.prompt, /Источник для проверки провайдера/);
    // A provider switch while Ollama is loading must not redirect local sources to the cloud.
    const pending = await page.evaluate(async () => {
        let finish;
        window.electron.aiModels = () => new Promise(resolve => { finish = resolve; });
        const reply = window.FgsAi.complete({ system: 'Ответь', user: 'Локальный источник' }).catch(() => null);
        window.FgsSettings.update({ 'ai-provider': 'openai' });
        finish({ ok: true, models: ['other-local'] });
        await reply;
        return { count: window.calls.length, saved: window.FgsSettings.get()['ai-model-openai'] };
    });
    assert.deepEqual(pending, { count: 3, saved: 'openai-test' });
    assert.deepEqual(errors, []);
});

test('phone NotebookLM opens settings for the selected provider and keeps the question on return', async t => {
    const { context, page, errors } = await open({ ...phone, reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.evaluate(() => {
        window.FgsAiWeb.aiKeyStatus = async () => ({ keys: { groq: true } });
        window.FgsAiWeb.aiModels = async ({ provider }) => ({ ok: true, models: [provider + '-test'] });
        document.querySelector('#lm-button').click();
    });
    await page.tap('[data-lm-pane="chat"]');
    await page.fill('[data-lm="ask"]', 'Черновик вопроса');
    await page.tap('[data-lm="model"]');
    const menu = page.locator('.lm-model-menu');
    assert.equal(await menu.locator('[data-model-provider] option[value="ollama"]').count(), 0);
    await menu.locator('[data-model-provider]').selectOption('groq');
    await menu.locator('.model-option', { hasText: 'groq-test' }).tap();
    await page.tap('[data-lm="model"]');
    await menu.locator('[data-model-settings]').tap();
    await page.waitForSelector('#ai-provider');
    await page.waitForFunction(() => document.getElementById('ai-model-field').value === 'groq-test');
    assert.equal(await page.inputValue('#ai-provider'), 'groq');
    await page.tap('.m-set-back');
    await page.tap('.m-set-close');
    assert.equal(await page.inputValue('[data-lm="ask"]'), 'Черновик вопроса');
    assert.ok(await page.isVisible('[data-lm="ask"]'));
    assert.deepEqual(errors, []);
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

test('live view keeps the selection and reading position across modes, notes and the calendar', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const view = name => page.click('.view-switch button[data-view="' + name + '"]');
    const editor = page.locator('#markdown-editor');
    const note = Array.from({ length: 150 }, (_, i) => 'Строка ' + i).join('\n\n');
    const start = note.indexOf('Строка 90');
    await view('editor');
    await editor.fill(note);
    await editor.evaluate((input, start) => {
        input.setSelectionRange(start, start + 6, 'backward');
        input.scrollTop = (input.scrollHeight - input.clientHeight) * 0.6;
    }, start);
    const check = async selector => {
        await page.waitForSelector(selector);
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
        const state = await page.evaluate(selector => {
            const pane = document.querySelector(selector);
            const input = document.getElementById('markdown-editor');
            return {
                fraction: pane.scrollTop / (pane.scrollHeight - pane.clientHeight),
                selection: [input.selectionStart, input.selectionEnd, input.selectionDirection]
            };
        }, selector);
        assert.deepEqual(state.selection, [start, start + 6, 'backward']);
        assert.ok(Math.abs(state.fraction - 0.6) < 0.07, selector + ' ' + JSON.stringify(state));
    };
    const live = '.live-host .cm-scroller';
    await view('live');
    await check(live);
    // Masking this ancestor produces a black rectangle in desktop Electron.
    assert.equal(await page.locator('.editor-surface').evaluate(el => getComputedStyle(el).maskImage), 'none');
    await page.click('.new-tab-button');
    await page.keyboard.insertText('Вторая заметка');
    await page.locator('.tab-select').first().click();
    await check(live);
    assert.ok(await page.locator('.cm-content').evaluate(el => el === document.activeElement));
    await page.click('.plugin-tool[data-plugin="calendar.js"]');
    await page.locator('.tab-select').first().click();
    await check(live);
    await view('preview');
    await check('#preview');
    await view('live');
    await check(live);
    await view('editor');
    await check('#markdown-editor');
    assert.equal(await editor.inputValue(), note);
    await view('live');
    await reopen(page);
    await page.locator('.live-host .cm-content').waitFor();
    assert.equal(await editor.inputValue(), note);
    assert.equal(await page.locator('.editor-surface').evaluate(el => getComputedStyle(el).maskImage), 'none');
    assert.deepEqual(errors, []);
});

test('live edits survive rapid switches and preview always shows the current note', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const view = name => page.click('.view-switch button[data-view="' + name + '"]');
    await view('live');
    await page.waitForSelector('.live-host .cm-content');
    await page.click('.new-tab-button');
    await page.keyboard.insertText('# Первый вариант');
    // Let the debounced preview update run while the pane is hidden.
    await page.waitForTimeout(250);
    await view('preview');
    assert.equal(await page.locator('#preview h1').textContent(), 'Первый вариант');
    await view('live');
    await page.click('.new-tab-button');
    await page.keyboard.insertText('# Вторая заметка');
    await page.evaluate(() => {
        const tabs = () => document.querySelectorAll('.tab-select');
        tabs()[1].click();
        tabs()[2].click();
        tabs()[1].click();
        window.FgsActions.view('split');
    });
    assert.equal(await page.locator('#preview h1').textContent(), 'Первый вариант');
    await page.evaluate(() => { document.documentElement.dataset.livePreview = 'on'; });
    await page.waitForSelector('.live-host .cm-content');
    await view('live');
    await page.locator('.tab-select').nth(2).click();
    await view('preview');
    assert.equal(await page.locator('#preview h1').textContent(), 'Вторая заметка');
    assert.deepEqual(errors, []);
});

test('live view leaves unfinished formulas editable and keeps new lines above the toolbar', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const editor = page.locator('#markdown-editor');
    await editor.fill('Заметка\n\n$$\nx + 1\n\nВидимый конец');
    await editor.evaluate(input => input.setSelectionRange(0, 0));
    await page.click('.view-switch button[data-view="live"]');
    const content = page.locator('.live-host .cm-content');
    await content.waitFor();
    assert.match(await content.innerText(), /Видимый конец/);
    await editor.evaluate(input => {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
    });
    await page.keyboard.insertText('\nстрока'.repeat(60) + '\nФинал');
    await page.waitForFunction(() => {
        const last = document.querySelector('.cm-line:last-child');
        return last?.textContent === 'Финал' && last.getBoundingClientRect().bottom < document.querySelector('.tool-lens').getBoundingClientRect().top;
    });
    assert.deepEqual(errors, []);
});

test('switching tabs keeps the place in the note and the tab strip', async () => {
    const { context, page, errors } = await open();
    const tab = page.locator('.tab-glass.is-on');
    await tab.waitFor();
    const bounds = await tab.boundingBox();
    const editor = await page.locator('.editor-column').boundingBox();
    const mode = await page.locator('.view-glass.is-on').boundingBox();
    assert.ok(Math.abs(bounds.y - mode.y) <= 1 && bounds.height === mode.height);
    assert.ok(bounds.y + bounds.height < editor.y);
    assert.ok(await tab.evaluate(el => parseFloat(getComputedStyle(el).borderBottomLeftRadius) >= el.offsetHeight / 2));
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
    const title = page.locator('.tab-item.active .tab-title');
    const initial = await title.boundingBox();
    await title.hover();
    assert.deepEqual(await title.boundingBox(), initial);
    assert.equal(await page.locator('.tab-item.active .close-tab').evaluate(el => getComputedStyle(el).opacity), '1');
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
    const bar = page.locator('.pane-leaf.is-active .tab-bar');
    const plus = page.locator('.pane-leaf.is-active .new-tab-button');
    assert.ok((await plus.boundingBox()).x >= (await bar.boundingBox()).x + (await bar.boundingBox()).width - 1);
    await bar.hover();
    await page.mouse.wheel(0, -180);
    await page.waitForFunction(left => document.querySelector('.tab-bar').scrollLeft < left, strip.after);
    await plus.click();
    assert.equal(await page.locator('.tab-item.active .tab-title').textContent(), 'Документ 15');
    await page.setViewportSize({ width: 800, height: 640 });
    await page.waitForFunction(() => {
        const bar = document.querySelector('.pane-leaf.is-active .tab-bar');
        const tab = bar.querySelector('.tab-item.active').getBoundingClientRect();
        const bounds = bar.getBoundingClientRect();
        return tab.left >= bounds.left && tab.right <= bounds.right;
    });
    assert.ok(await title.evaluate(el => el.scrollWidth <= el.clientWidth));
    const tail = await bar.evaluate(el => el.scrollLeft);
    await page.click('.tab-item.active .close-tab');
    assert.equal(await title.textContent(), 'Документ 14');
    await bar.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)));
    assert.ok(await bar.evaluate((el, before) => el.scrollLeft < before && el.scrollLeft > 0 &&
        Math.abs(el.scrollWidth - el.scrollLeft - el.clientWidth) <= 1 && !el.classList.contains('has-next'), tail));
    assert.deepEqual(errors, []);
    await context.close();
});

test('closing a tab slides to its left neighbour, keeps background selection and falls back to the right', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'no-preference' });
    t.after(() => context.close());
    const tabs = page.locator('.tab-item');
    const active = () => page.textContent('.tab-item.active .tab-title');
    await page.evaluate(() => {
        for (const title of ['A', 'B', 'C']) window.FgsActions.createDocument(title, title);
    });
    await tabs.nth(2).locator('.tab-select').click();
    await page.locator('.tab-glass').evaluate(lens => Promise.all(lens.getAnimations().map(anim => anim.finished)));
    const movement = await page.evaluate(() => {
        const lens = document.querySelector('.tab-glass');
        const from = lens.getBoundingClientRect().left;
        document.querySelector('.tab-item.active .close-tab').click();
        return { from, start: lens.getBoundingClientRect().left, animated: lens.getAnimations().length > 0 };
    });
    assert.ok(movement.animated && Math.abs(movement.start - movement.from) < 2);
    assert.equal(await active(), 'A');
    assert.equal(await page.inputValue('#markdown-editor'), 'A');
    await page.waitForFunction(() => !document.querySelector('.tab-glass').getAnimations().length);
    assert.ok((await page.locator('.tab-glass').boundingBox()).x < movement.from);
    await reopen(page);
    assert.equal(await active(), 'A');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await tabs.first().locator('.close-tab').click();
    assert.equal(await active(), 'A');
    await page.evaluate(() => window.FgsActions.closeTab());
    assert.equal(await active(), 'C');
    assert.equal(await page.locator('.tab-glass').evaluate(el => el.getAnimations().length), 0);
    assert.deepEqual(errors, []);
});

test('closing a reordered tab or plugin uses its own pane and preserves other panes', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.evaluate(() => {
        for (const title of ['A', 'B', 'C']) window.FgsActions.createDocument(title, title);
    });
    const tabs = page.locator('.pane-leaf.is-active .tab-item');
    const current = () => page.textContent('.pane-leaf.is-active .tab-item.active .tab-title');
    const close = () => page.evaluate(() => window.FgsActions.closeTab());
    const drag = async (item, x, y) => {
        const from = await item.boundingBox();
        await page.mouse.move(from.x + 60, from.y + 16);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 4 });
        await page.mouse.up();
        await page.waitForSelector('.tab-ghost', { state: 'detached' });
    };
    const third = await tabs.nth(2).boundingBox();
    await drag(tabs.nth(1), third.x + third.width - 15, third.y + 16);
    assert.deepEqual((await tabs.locator('.tab-title').allTextContents()).slice(1), ['B', 'A', 'C']);
    await tabs.last().locator('.tab-select').click();
    await close();
    assert.equal(await current(), 'A');
    await page.click('#lm-button');
    await page.waitForSelector('.lm-board');
    await close();
    assert.equal(await current(), 'A');
    const stage = await page.locator('.pane-body').boundingBox();
    await drag(tabs.last(), stage.x + stage.width - 20, stage.y + stage.height / 2);
    assert.equal(await page.locator('.pane-leaf').count(), 2);
    await page.evaluate(() => {
        for (const title of ['D', 'E']) window.FgsActions.createDocument(title, title);
    });
    await close();
    assert.equal(await current(), 'D');
    await page.locator('.pane-leaf:not(.is-active) .tab-item.active .close-tab').click();
    assert.equal(await current(), 'D');
    await close();
    assert.equal(await current(), 'A');
    await close();
    assert.equal(await page.locator('.pane-leaf').count(), 1);
    assert.equal(await tabs.count(), 1);
    assert.deepEqual(errors, []);
});

test('tab lenses follow the grab point, cancel cleanly, reorder and travel to another pane', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    await page.click('.new-tab-button');
    const tabs = page.locator('.tab-item');
    const order = () => tabs.evaluateAll(items => items.map(item => item.dataset.doc));
    const original = await order();
    const first = await tabs.first().boundingBox();
    const last = await tabs.last().boundingBox();
    const lens = page.locator('.tab-ghost > .drag-lens');
    const settled = () => lens.waitFor({ state: 'detached' });
    const grab = async bounds => {
        await page.mouse.move(bounds.x + 60, bounds.y + 16);
        await page.mouse.down();
    };
    await grab(first);
    await page.waitForFunction(h => document.querySelector('.tab-ghost .drag-lens')?.offsetHeight > h + 8, first.height);
    assert.equal(await page.locator('.tab-drag-label').textContent(), await tabs.first().locator('.tab-title').textContent());
    if (await page.evaluate(() => window.LiquidGlass.getState().mode !== 'low')) {
        assert.match(await lens.evaluate(el => getComputedStyle(el).backdropFilter), /url\(/);
    }
    await page.mouse.move(last.x + last.width - 30, last.y + 16, { steps: 4 });
    const moved = await page.locator('.tab-ghost').boundingBox();
    assert.ok(Math.abs(moved.x - (last.x + last.width - 90)) < 1);
    assert.deepEqual(await order(), original);
    await page.keyboard.press('Escape');
    await settled();
    await page.mouse.up();
    assert.deepEqual(await order(), original);
    assert.equal(await page.getAttribute('.tab-item.active', 'data-doc'), original[1]);
    await grab(last);
    await page.mouse.move(first.x + 50, first.y + 16);
    await page.mouse.up();
    await settled();
    assert.deepEqual(await order(), [original[1], original[0]]);
    const stage = await page.locator('.pane-body').boundingBox();
    await grab(first);
    await page.mouse.move(stage.x + 20, stage.y + stage.height / 2);
    await page.mouse.up();
    await settled();
    assert.equal(await page.locator('.pane-leaf').count(), 2);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const other = await page.locator('.pane-leaf:not(.is-active) .tab-item').boundingBox();
    await grab(other);
    await page.mouse.move(first.x + 50, first.y + 16);
    assert.equal((await lens.boundingBox()).height, first.height);
    await page.mouse.up();
    await settled();
    assert.equal(await page.locator('.pane-leaf').count(), 1);
    assert.deepEqual(await order(), original);
    assert.equal(await page.locator('.is-pane-drag, .is-drop-before, .is-drop-after, .tab-item.is-dragging, .dock-layer').count(), 0);
    assert.deepEqual(errors, []);
});

test('dragging a note onto a notebook still adds a source, and a plugin tab can be lifted', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    await page.click('#lm-button');
    const tabs = page.locator('.tab-item');
    const note = await tabs.first().boundingBox();
    const plugin = await tabs.last().boundingBox();
    await page.mouse.move(note.x + 70, note.y + 14);
    await page.mouse.down();
    await page.mouse.move(plugin.x + 70, plugin.y + 14);
    assert.equal(await page.locator('.tab-item.is-notebook-drop').count(), 1);
    await page.mouse.up();
    await page.waitForSelector('.lm-source');
    await page.mouse.down();
    await page.waitForSelector('.tab-ghost .icon');
    assert.equal(await page.locator('.tab-drag-label').textContent(), await tabs.last().locator('.tab-title').textContent());
    await page.mouse.up();
    await page.waitForSelector('.tab-ghost', { state: 'detached' });
    assert.equal(await page.locator('.lm-source').count(), 1);
    assert.deepEqual(errors, []);
});

test('FrogeeSoft is the default dark and light theme, the previous palettes stay as old choices', async () => {
    const { context, page, errors } = await open();
    const token = name => page.evaluate(prop => getComputedStyle(document.documentElement).getPropertyValue(prop).trim().toLowerCase(), name);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.equal(await token('--window-bg'), '#111312');
    assert.equal(await token('--card-bg'), '#1c1e1e');
    assert.equal(await token('--accent-color'), '#21aabe');
    assert.equal(await token('--text-color'), '#f3f4f6');
    // The theme list lives in a closed settings panel, so the choice is applied without waiting for it to be shown.
    const choose = value => page.selectOption('#theme', value, { force: true });
    await choose('light');
    assert.equal(await token('--window-bg'), '#edefee');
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

test('settings menu follows the theme and manual accent without recolouring labels', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.click('#settings-button');
    const colours = () => page.locator('#settings-modal .settings-nav-item.is-active').evaluate(row => ({
        icon: getComputedStyle(row.querySelector('.icon')).color,
        fill: getComputedStyle(row).backgroundColor,
        label: getComputedStyle(row).color
    }));
    const theme = await colours();
    // Choosing the same teal explicitly must not change the default menu.
    await page.click('[data-accent="#21aabe"]');
    assert.deepEqual(await colours(), theme);
    await page.click('[data-accent="#4cb35f"]');
    const green = await colours();
    assert.notEqual(green.icon, theme.icon);
    assert.notEqual(green.fill, theme.fill);
    assert.equal(green.label, theme.label);
    await page.click('[data-accent="default"]');
    assert.deepEqual(await colours(), theme);
    assert.deepEqual(errors, []);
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
    const materials = page.locator('#liquid-glass option:not([hidden])');
    assert.deepEqual(await materials.evaluateAll(options => options.map(o => o.value)), ['regular', 'frosted', 'ultraClear']);
    await page.selectOption('#liquid-glass', 'frosted');
    assert.equal(await mode(), 'frosted');
    await page.selectOption('#liquid-glass', 'ultraClear');
    assert.equal(await mode(), 'ultraClear');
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
    assert.equal(await mode(), 'ultraClear');
    assert.equal(await page.inputValue('#glass-window-transparency'), '65');
    assert.equal(await page.isVisible('#glass-details'), false);
    for (const [old, current] of [['subtle', 'regular'], ['vivid', 'regular'], ['clear', 'ultraClear']]) {
        await page.evaluate(id => window.FgsSettings.update({ 'liquid-glass': id }), old);
        assert.equal(await mode(), current);
        assert.equal(await page.inputValue('#liquid-glass'), current);
    }
    // An older installation may have been closed with glass off and a retired material remembered.
    await page.click('#glass-enabled');
    await reopen(page);
    assert.equal(await mode(), 'off');
    await page.click('#settings-button');
    await page.click('#glass-enabled');
    assert.equal(await mode(), 'ultraClear');
    assert.deepEqual(errors, []);
    await context.close();
});

test('switching glass off keeps the same rail, tabs, toolbar and switch geometry', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.click('#settings-button');
    const layout = () => page.evaluate(() => [
        '.sidebar-main-buttons', '.sidebar-bottom-buttons', '.tab-strip', '.view-switch',
        '.tool-lens', '.settings-window', '.settings-history', '.glass-summary .setting-toggle'
    ].map(selector => {
        const el = document.querySelector(selector);
        const { x, y, width, height } = el.getBoundingClientRect();
        return [selector, x, y, width, height, getComputedStyle(el).borderRadius];
    }));
    const before = await layout();
    assert.ok(before.every(([, , , width, height]) => width && height));
    await page.click('#glass-enabled');
    assert.deepEqual(await layout(), before);
    assert.equal(await page.locator('.lg, .glass-surface, .glass-control-canvas').count(), 0);
    for (const selector of ['.sidebar-main-buttons', '.view-glass', '.tab-glass', '.tool-lens']) {
        const painted = await page.locator(selector).first().evaluate(el => {
            const style = getComputedStyle(el);
            const ctx = document.createElement('canvas').getContext('2d');
            ctx.fillStyle = style.backgroundColor;
            ctx.fillRect(0, 0, 1, 1);
            return style.backgroundImage === 'none' && style.backdropFilter === 'none' &&
                ctx.getImageData(0, 0, 1, 1).data[3] === 255;
        });
        assert.ok(painted, selector);
    }
    assert.deepEqual(errors, []);
});

test('phone: glass is confined to the controls and a solid dock survives a restart', async t => {
    const { context, page, errors } = await open(phone);
    t.after(() => context.close());
    const filter = selector => page.locator(selector).first().evaluate(el => getComputedStyle(el).backdropFilter);
    const dock = page.locator('.m-pill');
    await dock.waitFor();
    const size = await dock.boundingBox();
    assert.equal(await page.getAttribute('html', 'data-glass-scope'), 'controls');
    for (const selector of ['.m-pill', '.m-view', '.m-header .m-icon']) assert.match(await filter(selector), /blur\(/);
    await page.tap('#settings-button');
    await page.tap('[data-settings-section="appearance"]');
    await page.tap('#glass-disclosure');
    assert.ok(await page.isVisible('#liquid-glass'));
    assert.equal(await page.isVisible('#glass-window-transparency'), false);
    await page.selectOption('#liquid-glass', 'ultraClear');
    for (const selector of ['.workspace', '.settings-window', '.m-sheet', '.m-drawer']) {
        assert.equal(await filter(selector), 'none', selector);
    }
    assert.equal(await page.locator('[data-glass="dialog"].lg').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--sg-opacity')), '1');
    await page.tap('#glass-enabled');
    assert.equal(await filter('.m-pill'), 'none');
    await reopen(page);
    assert.equal(await filter('.m-pill'), 'none');
    assert.deepEqual(await dock.boundingBox(), size);
    await page.tap('#settings-button');
    await page.tap('[data-settings-section="appearance"]');
    await page.tap('#glass-enabled');
    assert.equal(await page.getAttribute('html', 'data-liquid-glass'), 'ultraClear');
    assert.match(await filter('.m-pill'), /blur\(/);
    await page.emulateMedia({ contrast: 'more' });
    await page.waitForFunction(() => document.documentElement.dataset.liquidGlass === 'off');
    assert.equal(await filter('.m-pill'), 'none');
    assert.ok(await page.isDisabled('#glass-enabled'));
    assert.deepEqual(errors, []);
});

test('an installed tablet with a mouse keeps the touch layout and an opaque settings screen', async t => {
    const { context, page, errors } = await open({ nativePlatform: 'ios', viewport: { width: 1024, height: 768 } });
    t.after(() => context.close());
    await page.waitForSelector('.m-pill.lg');
    assert.equal(await page.isVisible('.document-bar'), false);
    await page.click('#settings-button');
    await page.click('[data-settings-section="appearance"]');
    await page.click('#glass-disclosure');
    for (const viewport of [{ width: 1024, height: 768 }, { width: 680, height: 900 }]) {
        await page.setViewportSize(viewport);
        await page.waitForSelector('.settings-window .m-set-back');
        assert.ok(await page.isVisible('#glass-quality'));
        assert.equal(await page.isVisible('#glass-window-transparency'), false);
        assert.equal(await page.isVisible('.settings-history'), false);
        const bounds = await page.locator('.settings-window').evaluate(el =>
            [el.offsetWidth, el.offsetHeight, getComputedStyle(el).backdropFilter]);
        assert.deepEqual(bounds, [viewport.width, viewport.height, 'none']);
    }
    assert.deepEqual(errors, []);
});

test('resizing transfers glass from the window to the dock and back', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    const wide = page.viewportSize();
    for (let i = 0; i < 2; i++) {
        await page.setViewportSize(phone.viewport);
        await page.waitForSelector('.m-pill.lg');
        assert.equal(await page.locator('.settings-window.lg').count(), 0);
        await page.setViewportSize(wide);
        await page.waitForSelector('.settings-window.lg', { state: 'attached' });
        assert.equal(await page.locator('.m-icon.lg, .m-pill, .m-view').count(), 0);
    }
    await page.click('#settings-button');
    await page.click('#glass-disclosure');
    assert.ok(await page.isVisible('#glass-window-transparency'));
    assert.deepEqual(errors, []);
});

test('dark glass has a quiet idle rim and splits pointer light just inside the edge', async t => {
    const { context, page, errors } = await open({ deviceScaleFactor: 2 });
    t.after(() => context.close());
    if (!await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))) return t.skip('WebGL2 unavailable');
    await page.mouse.move(600, 400);
    const sample = () => page.locator('.tab-glass[data-glass-ready] > canvas').evaluate(canvas => {
        const { width, height } = canvas;
        const ctx = canvas.getContext('2d');
        const center = Array.from(ctx.getImageData(width / 2, height / 2, 1, 1).data);
        // Inspect the upper-left arc of the rendered glass without its label or icon.
        const scale = height / canvas.offsetHeight;
        const radius = canvas.parentElement.offsetHeight / 2;
        const size = Math.round(height / 2);
        const pixels = ctx.getImageData(0, 0, size, size).data;
        let rim = 0, inside = 0, outside = 0;
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const depth = radius - Math.hypot(size - x - .5, size - y - .5) / scale;
            if (depth < 0) continue;
            const i = (y * size + x) * 4;
            const spread = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
            if (depth < .7) outside = Math.max(outside, spread);
            else if (depth < 3.2) rim = Math.max(rim, spread);
            else inside = Math.max(inside, spread);
        }
        return { center, rim, inside, outside };
    });
    const idle = await sample();
    assert.ok(Math.max(...idle.center.slice(0, 3)) <= 55 && idle.center[3] <= 200, JSON.stringify(idle));
    assert.ok(idle.rim < 16 && idle.inside < 16, JSON.stringify(idle));
    const rect = await page.locator('.tab-glass').boundingBox();
    await page.mouse.move(rect.x + 7, rect.y + 6);
    await page.waitForTimeout(420);
    const lit = await sample();
    assert.ok(lit.rim > 45 && lit.inside < 16 && lit.outside < 16, JSON.stringify(lit));
    assert.deepEqual(errors, []);
});

test('dragging the mode lens previews a segment and commits only on release', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    const group = page.locator('.view-switch');
    const lens = group.locator('.view-glass');
    const view = () => page.getAttribute('.workspace', 'data-view');
    const point = async mode => {
        const { x, y, width, height } = await group.locator(`[data-view="${mode}"]`).boundingBox();
        await page.mouse.move(x + width / 2, y + height / 2, { steps: 4 });
    };
    const settled = () => page.waitForSelector('.view-switch:not(.is-dragging) .view-glass');
    await point('split');
    const base = await lens.boundingBox();
    await page.mouse.down();
    await page.waitForFunction(h => document.querySelector('.view-glass').offsetHeight > h + 8, base.height);
    if (await page.evaluate(() => window.LiquidGlass.getState().mode !== 'low')) {
        assert.match(await lens.evaluate(el => getComputedStyle(el).backdropFilter), /url\(/);
    }
    await point('preview');
    assert.equal(await group.locator('[data-target]').getAttribute('data-view'), 'preview');
    assert.equal(await view(), 'split');
    await page.mouse.up();
    await settled();
    assert.equal(await view(), 'preview');
    assert.equal(await lens.evaluate(el => getComputedStyle(el).backdropFilter), 'none');
    assert.equal((await lens.boundingBox()).height, base.height);
    await page.mouse.down();
    await point('editor');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await settled();
    assert.equal(await view(), 'preview');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await point('preview');
    await page.mouse.down();
    await point('editor');
    assert.equal((await lens.boundingBox()).height, base.height);
    await page.mouse.up();
    assert.equal(await view(), 'editor');
    assert.equal(await group.locator('[data-target]').count(), 0);
    await group.locator('[data-view="split"]').press('Enter');
    assert.equal(await view(), 'split');
    assert.deepEqual(errors, []);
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
    await page.waitForSelector('.tab-glass[data-glass-ready]');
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
    // Holding one button must not illuminate the rest of the sidebar.
    const surface = page.locator('.sidebar-main-buttons > .glass-surface');
    const midTone = () => surface.evaluate(canvas => {
        const ctx = canvas.getContext('2d');
        const [red, , , alpha] = ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
        return red * alpha / 255;
    });
    const button = await page.locator('.sidebar-main-buttons .sidebar-button').first().boundingBox();
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.waitForTimeout(250);
    const resting = await midTone();
    await page.mouse.down();
    await page.waitForTimeout(180);
    assert.ok(Math.abs((await midTone()) - resting) < 10);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    // The glass controls move to the new pane when tabs are rebuilt. Check
    // the rendered pixels as well as CSS, which can change under a stale canvas.
    await page.evaluate(() => {
        window.FgsActions.newDocument();
        window.FgsActions.previousTab();
    });
    for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => window.FgsSettings.update({ theme }), theme);
        await page.waitForFunction(light => ['.tool-lens', '.view-glass', '.tab-glass'].every(selector => {
            const canvas = document.querySelector(selector + ' > .glass-surface');
            if (!canvas) return false;
            const [red, , , alpha] = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
            return alpha > 0 && (light ? red > 160 : red < 120);
        }), theme === 'light', { timeout: 5000 });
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

test('chat: writing tools fit a narrow pane and apply to the selected text', async t => {
    const { context, page, errors } = await open({ viewport: { width: 960, height: 620 } });
    t.after(() => context.close());
    await page.fill('#markdown-editor', 'Перед началом. Фрагмент. После.');
    await page.evaluate(() => {
        window.FgsAiWeb.aiKeyStatus = async () => ({ keys: { openai: true } });
        window.FgsAiWeb.aiChat = async ({ messages }) => {
            window.promptSent = messages.at(-1).content;
            return { ok: true };
        };
        window.FgsSettings.update({ 'ai-provider': 'openai', 'ai-model-openai': 'test' });
        document.querySelector('#markdown-editor').setSelectionRange(15, 23);
    });
    await page.keyboard.press(await page.evaluate(() => /Mac/i.test(navigator.platform) ? 'Meta+j' : 'Control+j'));
    const panel = page.locator('#ai-panel');
    await panel.evaluate(el => el.style.setProperty('--ai-w', '292px'));
    await panel.locator('.ai-tools').waitFor();
    assert.match(await panel.locator('.ai-chip-text').textContent(), /Фрагмент/);
    assert.equal(await panel.locator('.ai-shortcut, .ai-privacy').count(), 0);
    assert.match(await panel.locator('.ai-model-name').textContent(), /OpenAI/);
    assert.match(await page.textContent('#ai-privacy'), /OpenAI/);
    for (const language of ['ru', 'en']) {
        await page.evaluate(lang => window.FgsI18n.setLanguage(lang), language);
        await panel.getByRole('heading', { name: language === 'ru' ? 'Быстрые действия' : 'Quick actions' }).waitFor();
        const actions = panel.locator('.ai-tools [data-action]');
        assert.deepEqual(await actions.evaluateAll(buttons => buttons.map(b => b.dataset.action)), ['continue', 'fix', 'summary']);
        assert.ok(await actions.evaluateAll(buttons => buttons.every(button => {
            const label = button.querySelector('span');
            return button.offsetWidth && button.scrollWidth <= button.clientWidth &&
                label.scrollWidth <= label.clientWidth && label.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(label).lineHeight));
        })));
    }
    await panel.locator('[data-action="fix"]').press('Enter');
    await page.waitForFunction(() => window.promptSent);
    assert.match(await page.evaluate(() => window.promptSent), /<текст>\nФрагмент\n<\/текст>$/);
    await panel.locator('[data-head="new"]').click();
    assert.ok(await panel.locator('.ai-tools').isVisible());
    assert.deepEqual(errors, []);
});

test('tools: chat, formatting and sidebar choices persist and reset together', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const openChat = async () => {
        await page.evaluate(() => { window.FgsAiWeb.aiKeyStatus = async () => ({ keys: { openai: true } }); });
        await page.click('#ai-button');
        await page.waitForSelector('#ai-panel .ai-tools');
    };
    const option = (group, id) => page.locator(`[data-tools="${group}"] input[value="${id}"]`);
    const actions = () => page.locator('#ai-panel .ai-tools [data-action]:visible').evaluateAll(nodes => nodes.map(n => n.dataset.action));
    const verify = async customized => {
        assert.deepEqual(await actions(), customized ? ['fix', 'summary', 'translate'] : ['continue', 'fix', 'summary']);
        assert.equal(await page.isVisible('.tool-group:has([data-format="list"])'), !customized);
        assert.equal(await page.isVisible('#save-file-button'), !customized);
        assert.ok(await page.isVisible('[data-format="bold"]'));
        assert.ok(await page.isVisible('#settings-button'));
    };
    await openChat();
    await verify(false);
    await page.click('#ai-panel [data-edit-actions]');
    assert.ok(await page.isVisible('[data-settings-panel="tools"]'));
    assert.deepEqual(await page.locator('[data-tools="quick-actions"] input').evaluateAll(nodes => nodes.map(n => n.value).sort()),
        ['continue', 'fix', 'improve', 'shorten', 'summary', 'tasks', 'title', 'translate']);
    assert.equal(await option('sidebar-tools', 'settings-button').count(), 0);
    await option('quick-actions', 'continue').uncheck();
    await option('quick-actions', 'translate').check();
    for (const id of ['list', 'task', 'quote']) await option('format-tools', id).uncheck();
    await option('sidebar-tools', 'save-file-button').uncheck();
    await page.keyboard.press('Escape');
    await verify(true);
    await reopen(page);
    await openChat();
    await verify(true);
    await page.click('#settings-button');
    await page.click('[data-settings-section="tools"]');
    assert.ok(await option('quick-actions', 'translate').isChecked());
    assert.equal(await option('format-tools', 'list').isChecked(), false);
    assert.equal(await option('sidebar-tools', 'save-file-button').isChecked(), false);
    await page.click('#restore-tools');
    await page.keyboard.press('Escape');
    await verify(false);
    assert.deepEqual(errors, []);
});

test('chat: first open in a drawing, then move the same draft between plugins and a note', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    // Enable the composer without configuring an account or sending anything.
    await page.evaluate(() => {
        window.FgsAiWeb.aiKeyStatus = async () => ({ keys: { openai: true } });
        document.querySelector('#markdown-editor').setSelectionRange(0, 5);
    });
    const input = page.locator('#ai-panel .ai-form textarea');
    await page.click('.plugin-tool[data-plugin="exildraw.js"]');
    await page.click('#ai-button');
    assert.ok(await input.isVisible());
    assert.equal(await page.isVisible('#ai-panel [data-action]'), false);
    assert.ok(await page.isVisible('#ai-panel .ai-greeting'));
    await page.keyboard.type('draft text');
    assert.equal(await input.inputValue(), 'draft text');
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('.exd-back'));
    assert.equal(await page.getAttribute('#ai-button', 'aria-expanded'), 'false');
    await page.click('#ai-button');
    await page.click('.plugin-tool[data-plugin="calendar.js"]');
    assert.ok(await input.isVisible());
    assert.equal(await page.isVisible('#ai-panel [data-attach]'), false);
    await page.click('#lm-button');
    assert.ok(await page.isVisible('.lm-board'));
    assert.equal(await input.inputValue(), 'draft text');
    assert.equal(await page.inputValue('.lm-board [data-lm="ask"]'), '');
    await page.locator('.tab-item .tab-select').first().click();
    assert.ok(await page.isVisible('#ai-panel .ai-chip-ctx'));
    assert.ok(await page.isVisible('#ai-panel [data-action="continue"]'));
    assert.equal(await input.inputValue(), 'draft text');
    await page.click('#ai-panel [data-head="close"]');
    assert.equal(await page.isVisible('.chat-divider'), false);
    assert.deepEqual(errors, []);
});

test('chat: shortcut opens the unconfigured assistant and restores focus after switching tabs', async t => {
    const { context, page, errors } = await open({ viewport: { width: 840, height: 800 } });
    t.after(() => context.close());
    const shortcut = await page.evaluate(() => /Mac/i.test(navigator.platform) ? 'Meta+j' : 'Control+j');
    await page.click('#markdown-editor');
    await page.keyboard.press(shortcut);
    await page.waitForSelector('#ai-panel [data-setup]:focus');
    const note = page.locator('.editor-stage > .pane-body');
    assert.ok(await note.evaluate(el => el.scrollWidth <= el.clientWidth));
    const editor = await note.locator('.editor-column').boundingBox();
    const preview = await note.locator('.preview-column').boundingBox();
    assert.ok(editor.y + editor.height <= preview.y);
    await page.click('.plugin-tool[data-plugin="calendar.js"]');
    assert.ok(await page.isVisible('#ai-panel'));
    await page.keyboard.press(shortcut);
    assert.ok(await page.isVisible('#ai-panel [data-setup]:focus'));
    await page.keyboard.press(shortcut);
    assert.equal(await page.isVisible('#ai-panel'), false);
    assert.equal(await page.getAttribute('#ai-button', 'aria-expanded'), 'false');
    await page.locator('.tab-item .tab-select').first().click();
    await page.click('#ai-button');
    await page.waitForSelector('#ai-panel [data-setup]:focus');
    await page.click('#ai-panel [data-head="history"]');
    assert.ok(await page.isVisible('#ai-panel .ai-history'));
    assert.equal(await page.isVisible('#ai-panel .ai-offline'), false);
    await page.click('#ai-panel [data-head="history"]');
    assert.ok(await page.isVisible('#ai-panel .ai-offline'));
    assert.equal(await page.isVisible('#ai-panel .ai-composer'), false);
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('#markdown-editor:focus'));
    assert.deepEqual(errors, []);
});

test('assistant and NotebookLM share the model picker without losing typing or sending a message', async t => {
    const { context, page, errors } = await open({ viewport: { width: 1540, height: 800 } });
    t.after(() => context.close());
    await page.evaluate(() => {
        window.FgsAiWeb.aiKeyStatus = async () => ({ keys: { openai: true } });
        window.FgsAiWeb.aiModels = async () => ({ ok: true, models: ['alpha', 'beta'] });
    });
    await page.click('#lm-button');
    await page.click('#ai-button');
    await page.locator('#ai-panel textarea').fill('черновик');
    await page.click('#ai-panel .ai-model');
    await page.waitForSelector('.lm-model-menu [role=option]:focus');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.match(await page.textContent('.lm-board .ai-model-name'), /beta/);
    assert.equal(await page.inputValue('#ai-panel textarea'), 'черновик');
    await page.click('.lm-board .ai-model');
    await page.waitForSelector('.lm-model-menu [aria-selected=true]');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('.lm-model-menu'), false);
    assert.ok(await page.isVisible('.lm-board'));
    assert.ok(await page.isVisible('#ai-panel'));
    assert.deepEqual(errors, []);
});

test('calendar: a selected day survives view changes, filtering and editing', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    await page.click('.plugin-tool[data-plugin="calendar.js"]');
    const calendar = page.locator('.cal');
    const cell = calendar.locator('.cal-cell:not(.out):not(.today)').nth(8);
    const date = await cell.getAttribute('data-cell');
    await cell.click();
    assert.equal(await calendar.locator('.cal-cell.sel').getAttribute('data-cell'), date);
    // Check before saving, since saving an event also moves the calendar cursor.
    await calendar.locator('[data-calview="day"]').click();
    assert.equal(await calendar.locator('.cal-day').getAttribute('data-slot'), date);
    await calendar.locator('[data-calview="month"]').click();

    await calendar.locator('.cal-bar [data-a="new"]').click();
    const sheet = calendar.locator('.cal-sheet');
    assert.equal(await sheet.locator('#cs-date').inputValue(), date);
    await sheet.locator('input.title').fill('Встреча с командой');
    await sheet.locator('#cs-all').check();
    await sheet.locator('[data-s="save"]').click();
    const event = calendar.locator(`.cal-cell[data-cell="${date}"] [data-open]`).filter({ hasText: 'Встреча с командой' });
    assert.ok(await event.isVisible());
    const id = await event.getAttribute('data-open');
    const filter = calendar.locator('.cal-check[data-cal="my"]');
    await filter.click();
    assert.equal(await event.isVisible(), false);
    await filter.click();
    assert.ok(await event.isVisible());

    await calendar.locator('[data-calview="day"]').click();
    assert.equal(await calendar.locator('.cal-day').getAttribute('data-slot'), date);
    const saved = calendar.locator(`.cal-view [data-open="${id}"]`);
    await saved.click();
    assert.ok(await sheet.locator('#cs-all').isChecked());
    await sheet.locator('input.title').fill('Обсуждение проекта');
    await sheet.locator('[data-s="save"]').click();
    assert.match(await saved.innerText(), /Обсуждение проекта/);
    assert.deepEqual(errors, []);
});

test('phone calendar: toolbar and event sheet fit and a saved event appears in the agenda', async t => {
    const { context, page, errors } = await open(phone);
    t.after(() => context.close());
    await page.locator('.plugin-tool[data-plugin="calendar.js"]').evaluate(button => button.click());
    const calendar = page.locator('.cal');
    const bar = calendar.locator('.cal-bar');
    const fits = el => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.left >= 0 && box.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
    };
    // The glass renderer sizes each canvas on its first frame. The CSS fallback has no canvases.
    await page.waitForFunction(() => {
        const toolbar = document.querySelector('.cal-bar');
        return toolbar && [...toolbar.querySelectorAll('.glass-surface')].every(canvas => canvas.parentElement.hasAttribute('data-glass-ready'));
    });
    for (const width of [phone.viewport.width, 320]) {
        await page.setViewportSize({ ...phone.viewport, width });
        assert.ok(await calendar.evaluate(fits), `calendar at ${width}px`);
        for (const selector of ['[data-a="new"]', '[data-a="today"]', '.cal-seg', '[data-calview="month"]', '[data-calview="week"]', '[data-calview="day"]']) {
            assert.ok(await bar.locator(selector).evaluate(fits), `${selector} at ${width}px`);
        }
        assert.ok(await bar.evaluate(el => el.querySelector('.cal-seg').getBoundingClientRect().right <=
            el.querySelector('.cal-nav').getBoundingClientRect().left), `calendar controls overlap at ${width}px`);
    }
    await page.setViewportSize(phone.viewport);
    const cell = calendar.locator('.cal-cell:not(.out):not(.today)').nth(8);
    const date = await cell.getAttribute('data-cell');
    await cell.tap();
    await bar.locator('[data-a="new"]').tap();
    const sheet = calendar.locator('.cal-sheet');
    assert.ok(await sheet.evaluate(fits));
    assert.equal(await sheet.locator('#cs-date').inputValue(), date);
    await sheet.locator('input.title').fill('Прогулка');
    await sheet.locator('[data-s="save"]').tap();
    const saved = calendar.locator('.cal-agenda [data-open]').filter({ hasText: 'Прогулка' });
    await saved.tap();
    assert.equal(await sheet.locator('input.title').inputValue(), 'Прогулка');
    assert.equal(await sheet.locator('#cs-date').inputValue(), date);
    assert.ok(await sheet.evaluate(fits));
    await sheet.locator('[data-s="cancel"]').tap();
    assert.deepEqual(errors, []);
});

test('NotebookLM keeps the active section, selected sources and question when the pane narrows', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    await page.click('#lm-button');
    const board = page.locator('.lm-board');
    await board.locator('[data-lm="notes"]').click();
    await board.locator('.lm-picker input').first().check();
    await board.locator('[data-lm="confirm"]').click();
    const question = board.locator('[data-lm="ask"]');
    await question.fill('Какие выводы можно сделать?');
    await board.locator('[data-kind="study"]').click();
    const panes = board.locator('.lm-col:visible');
    assert.equal(await panes.count(), 3);
    await page.setViewportSize({ width: 1100, height: 600 });
    const geometry = await panes.evaluateAll(cols => cols.map(col => {
        const bounds = col.getBoundingClientRect();
        return [bounds.top, bounds.bottom, getComputedStyle(col).backgroundColor];
    }));
    assert.deepEqual(geometry[0], geometry[1]);
    assert.deepEqual(geometry[1], geometry[2]);
    assert.ok(geometry[0][1] < (await board.boundingBox()).y + (await board.boundingBox()).height);
    await question.focus();
    assert.equal(await board.locator('.lm-ask').evaluate(form => getComputedStyle(form).boxShadow), 'none');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.click('#ai-button');
    await page.waitForSelector('.lm-tabs');
    assert.equal(await panes.count(), 1);
    assert.ok(await board.locator('.lm-source').isVisible());
    await board.locator('[data-lm-pane="chat"]').click();
    assert.equal(await question.inputValue(), 'Какие выводы можно сделать?');
    await board.locator('[data-lm-pane="studio"]').click();
    assert.equal(await board.locator('[aria-checked=true]').getAttribute('data-kind'), 'study');
    await page.click('#ai-button');
    await page.waitForSelector('.lm-tabs', { state: 'hidden' });
    assert.equal(await panes.count(), 3);
    await page.setViewportSize({ width: 390, height: 720 });
    await page.waitForSelector('.m-header');
    await board.locator('[data-lm-pane="chat"]').click();
    assert.equal(await question.inputValue(), 'Какие выводы можно сделать?');
    assert.deepEqual(errors, []);
});

test('phone NotebookLM switches between sources, chat and studio without covering the composer', async t => {
    const { context, page, errors } = await open(phone);
    t.after(() => context.close());
    await page.locator('#lm-button').evaluate(button => button.click());
    const board = page.locator('.lm-board');
    await board.locator('[data-lm="web"]').tap();
    assert.ok(await board.locator('[data-lm="url"]').isVisible());
    await board.locator('[data-lm="url-cancel"]').tap();
    for (const [pane, action] of [['chat', 'ask'], ['studio', 'go'], ['sources', 'files']]) {
        await board.locator(`[data-lm-pane="${pane}"]`).tap();
        assert.equal(await board.locator('.lm-col:visible').count(), 1);
        await board.locator(`[data-lm="${action}"]`).click({ trial: true, timeout: 3000 });
        assert.ok(await board.locator('.lm-col:visible').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    assert.deepEqual(errors, []);
});

test('custom CSS themes apply to glass and the editor, survive reload and yield to built-in themes', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const theme = page.locator('#external-theme');
    const token = name => page.evaluate(name => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), name);
    const previews = () => page.locator('.theme-choices svg').evaluateAll(items => items.map(el => getComputedStyle(el).getPropertyValue('--window-bg')));
    const background = () => page.locator('.editor-column').evaluate(el => getComputedStyle(el).backgroundColor);
    await page.click('#settings-button');
    const original = await previews();
    const chooser = page.waitForEvent('filechooser');
    await page.click('#add-theme');
    // This light theme from the catalog defines --card-bg, but no separate --editor-bg.
    await (await chooser).setFiles(path.join(ROOT, '../website/themes/paper.css'));
    await page.waitForSelector('#remove-theme');
    assert.equal(await theme.inputValue(), 'custom:paper');
    assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
    assert.equal(await token('--lg-tint'), '#e5dcc8');
    assert.equal(await token('--accent-color'), '#a0522d');
    assert.deepEqual(await previews(), original);
    await page.click('#glass-enabled');
    assert.equal(await background(), 'rgb(251, 247, 239)');
    await reopen(page);
    assert.equal(await theme.inputValue(), 'custom:paper');
    assert.equal(await background(), 'rgb(251, 247, 239)');

    await page.click('#theme-button');
    await page.click('.theme-menu [data-kind="mode"][data-value="dark"]');
    assert.equal(await theme.inputValue(), '');
    assert.equal(await background(), 'rgb(28, 30, 30)');
    await page.keyboard.press('Escape');
    await page.click('#settings-button');
    await theme.selectOption('custom:paper');
    assert.equal(await background(), 'rgb(251, 247, 239)');
    await page.click('#remove-theme');
    await reopen(page);
    assert.equal(await theme.locator('option[value="custom:paper"]').count(), 0);
    assert.equal(await theme.inputValue(), '');
    assert.equal(await background(), 'rgb(28, 30, 30)');
    assert.deepEqual(errors, []);
});

test('community catalog retries offline, searches locally and only installs a confirmed plugin', async t => {
    const { context, page, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const headers = { 'Access-Control-Allow-Origin': '*' };
    const demo = { id: 'todo-demo', name: 'To-do', author: 'Example', repo: 'example/todo', description: 'List <items>' };
    let offline = true, downloads = 0;
    await page.route('https://raw.githubusercontent.com/**/community-plugins.json', route => {
        if (offline) return route.abort();
        return route.fulfill({ json: [demo], headers });
    });
    await page.route('https://api.github.com/repos/example/todo/releases/**', route => {
        downloads++;
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/latest')) return route.fulfill({ headers, json: { assets: [{ id: 1, name: 'manifest.json' }, { id: 2, name: 'main.js' }] } });
        if (path.endsWith('/assets/1')) return route.fulfill({ headers, json: demo });
        if (path.endsWith('/assets/2')) return route.fulfill({ headers, body: 'module.exports = class {}' });
        return route.abort();
    });
    await page.click('#settings-button');
    await page.click('[data-settings-section="plugins"]');
    const opener = page.locator('[data-act="community"]');
    await opener.click();
    const dialog = page.locator('dialog.plugin-catalog[open]');
    await dialog.locator('.catalog-feedback button').waitFor();
    assert.match(await dialog.locator('[role=status]').textContent(), /Не удалось загрузить каталог/);
    offline = false;
    await dialog.locator('.catalog-feedback button').click();
    const search = dialog.locator('input');
    const row = dialog.locator('.catalog-entry');
    await row.waitFor();
    assert.equal(await row.locator('p').textContent(), 'List <items>');
    await search.fill('not-found');
    assert.equal(await row.count(), 0);
    await search.fill('EXAMPLE');
    assert.equal(await row.count(), 1);
    await search.fill(demo.id);
    page.once('dialog', confirm => confirm.dismiss());
    await row.locator('button').click();
    await page.waitForFunction(() => !document.querySelector('.catalog-results').inert);
    assert.equal(downloads, 0);
    page.once('dialog', confirm => confirm.accept());
    await row.locator('button').click();
    await row.locator('button:disabled').waitFor();
    assert.equal(downloads, 3);
    await dialog.locator('header button').click();
    await page.waitForSelector('.plugin-row[data-file="obsidian:todo-demo"]');
    assert.equal(await page.isVisible('#settings-modal'), true);
    await opener.click();
    await row.locator('button:disabled').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await dialog.count(), 0);
    assert.equal(await page.isVisible('#settings-modal'), true);
    assert.deepEqual(errors, []);
});

test('switches follow a drag, commit once on release and cancel without closing settings', async t => {
    const { context, page, errors } = await open();
    t.after(() => context.close());
    await page.click('#settings-button');
    await page.click('[data-settings-section="editor"]');
    const wrap = page.locator('#word-wrap');
    await wrap.scrollIntoViewIfNeeded();
    await wrap.evaluate(input => {
        input.dataset.changes = '0';
        input.addEventListener('change', () => input.dataset.changes++);
    });
    const drag = async (control, delta) => {
        await control.scrollIntoViewIfNeeded();
        const rect = await control.boundingBox();
        const x = rect.x + rect.width / 2 - Math.sign(delta) * 8, y = rect.y + rect.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + delta, y, { steps: 3 });
        return { x, y };
    };
    assert.ok(await wrap.isChecked());
    const { x, y } = await drag(wrap, -8);
    const progress = await wrap.evaluate(el => Number(el.parentElement.style.getPropertyValue('--toggle-position')));
    assert.ok(progress > .4 && progress < .6);
    await page.mouse.move(x - 16, y);
    assert.ok(await wrap.isChecked());
    await page.mouse.up();
    assert.equal(await wrap.isChecked(), false);
    assert.equal(await page.evaluate(() => window.FgsSettings.get()['word-wrap']), 'off');
    await drag(wrap, 16);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.ok(await page.isVisible('#settings-modal'));
    assert.equal(await wrap.isChecked(), false);
    const start = await drag(wrap, 16);
    await page.mouse.move(start.x, start.y);
    await page.mouse.up();
    assert.equal(await wrap.getAttribute('data-changes'), '1');
    assert.equal(await page.locator('.setting-toggle.is-dragging').count(), 0);
    await wrap.click();
    assert.ok(await wrap.isChecked());

    // Plugin rows are recreated after each change. Exercise both directions without WebGL.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.click('[data-settings-section="plugins"]');
    const plugin = '.plugin-row[data-file="calendar.js"] input[data-act="toggle"]';
    for (const enabled of [false, true]) {
        await drag(page.locator(plugin), enabled ? 20 : -20);
        await page.mouse.up();
        await page.locator(plugin + (enabled ? '[checked]' : ':not([checked])')).waitFor();
        assert.equal(await page.evaluate(() => window.FgsPlugins.running().includes('calendar.js')), enabled);
        assert.equal(await page.isChecked(plugin), enabled);
    }
    assert.deepEqual(errors, []);
});

test('phone: a finger can slide the calendar switch without the desktop renderer', async t => {
    const { context, page, errors } = await open(phone);
    t.after(() => context.close());
    await page.evaluate(() => window.FgsSettings.update({ 'glass-quality': 'low' }));
    await page.locator('.plugin-tool[data-plugin="calendar.js"]').evaluate(button => button.click());
    await page.tap('.cal-bar [data-a="new"]');
    assert.equal(await page.locator('.glass-control-canvas').count(), 0);
    const allDay = page.locator('#cs-all');
    const { x, y, width, height } = await allDay.boundingBox();
    const left = [x + 8, y + height / 2], right = [x + width - 8, y + height / 2];
    await swipe(page, left, right);
    assert.ok(await allDay.isChecked());
    assert.equal(await page.isVisible('#cs-start'), false);
    await swipe(page, right, left);
    assert.equal(await allDay.isChecked(), false);
    assert.ok(await page.isVisible('#cs-start'));
    assert.deepEqual(errors, []);
});

async function elementCenter(item) {
    const rect = await item.boundingBox();
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
}

test('segment lenses follow drags across dynamic views, including settings and the notes library', async t => {
    const { page, context, errors } = await open();
    t.after(() => context.close());
    const drag = async (group, before, after, cancel = false) => {
        const bar = page.locator(group);
        const first = bar.locator(before), last = bar.locator(after);
        await first.hover();
        await page.mouse.down();
        await page.mouse.move(...await elementCenter(last), { steps: 4 });
        await bar.locator('.drag-lens').waitFor();
        assert.equal(await last.evaluate(el => el.hasAttribute('data-target')), true);
        assert.equal(await first.evaluate(el => el.matches('[aria-pressed=true],[aria-selected=true],[aria-checked=true]')), true);
        if (cancel) await page.keyboard.press('Escape');
        await page.mouse.up();
        await bar.locator('.drag-lens').waitFor({ state: 'detached' });
        assert.equal(await (cancel ? first : last).evaluate(el => el.matches('[aria-pressed=true],[aria-selected=true],[aria-checked=true]')), true);
    };
    await page.click('#notes-button');
    await drag('.nl-sections', '[data-section=notes]', '[data-section=trash]', true);
    await drag('.nl-sections', '[data-section=notes]', '[data-section=trash]');
    await page.keyboard.press('Escape');
    await page.click('#settings-button');
    await drag('.settings-nav-list', '[data-settings-section=appearance]', '[data-settings-section=tools]');
    await drag('[data-setting="toolbar-size"]', '[value=medium]', '[value=large]');
    await page.keyboard.press('Escape');
    await page.click('.plugin-tool[data-plugin="calendar.js"]');
    await drag('.cal-seg', '[data-calview=month]', '[data-calview=week]');
    await page.click('.plugin-tool[data-plugin="exildraw.js"]');
    await page.click('.exd-tools [data-tool=pen]');
    await drag('.exd-tools', '[data-tool=pen]', '[data-tool=rect]');
    assert.equal(await page.locator('[style*="--lg-selector"]').count(), 0);
    assert.deepEqual(errors, []);
});

test('bottom toolbar size, spacing and order are reflected in the editor and survive reload', async t => {
    const { page, context, errors } = await open();
    t.after(() => context.close());
    const group = key => page.locator(`[data-tools="${key}"]`);
    const grip = (key, name) => group(key).locator(`.tool-option:has(input[value="${name}"]) .tool-grip`);
    const fmt = () => page.locator('.editor-tools [data-format]:visible').evaluateAll(nodes => nodes.map(n => n.dataset.format));
    const dimensions = () => page.locator('.editor-tools .tool-group').first().evaluate(el => [el.querySelector('button').offsetHeight, getComputedStyle(el).gap]);
    const original = await fmt(), base = await dimensions();
    await page.click('#settings-button');
    await page.click('[data-settings-section=tools]');
    await page.click('[data-setting=toolbar-size] [value=large]');
    await page.click('[data-setting=toolbar-spacing] [value=wide]');
    assert.equal(await page.locator('.toolbar-sample-item').first().evaluate(el => el.offsetHeight), 44);
    const drag = async (key, from, to) => {
        await group(key).scrollIntoViewIfNeeded();
        await grip(key, from).hover();
        await page.mouse.down();
        await page.mouse.move(...await elementCenter(grip(key, to)), { steps: 6 });
        await page.mouse.up();
    };
    await drag('format-tools', 'bold', 'heading');
    await drag('quick-actions', 'summary', 'continue');
    await grip('sidebar-tools', 'save-file-button').press('Home');
    await page.keyboard.press('Escape');
    assert.equal((await fmt())[0], 'bold');
    await reopen(page);
    assert.deepEqual(await dimensions(), [44, '6px']);
    assert.equal((await fmt())[0], 'bold');
    assert.equal(await page.locator('.sidebar-main-buttons > button').first().getAttribute('id'), 'save-file-button');
    await page.click('#ai-button');
    assert.equal(await page.locator('.ai-tools [data-action]').first().getAttribute('data-action'), 'summary');
    await page.click('#settings-button');
    await page.click('[data-settings-section=tools]');
    await page.click('#restore-tools');
    await page.keyboard.press('Escape');
    assert.deepEqual(await fmt(), original);
    assert.deepEqual(await dimensions(), base);
    assert.deepEqual(errors, []);
});

test('remote images render in preview and live, support editing and paste without importing page HTML', async t => {
    const { page, context, errors } = await open();
    t.after(() => context.close());
    await page.route('https://img.example/**', route => route.fulfill({ path: path.join(ROOT, 'logo.png'), contentType: 'image/png' }));
    const first = '![План](https://img.example/map_(2).png?size=200&x=3 "Москва")';
    const url = 'https://img.example/cat.jpg?size=400';
    const source = [first, url, '`' + url + '`'].join('\n\n');
    const loaded = async (selector, count) => page.waitForFunction(([selector, count]) => {
        const images = [...document.querySelectorAll(selector)];
        return images.length === count && images.every(img => img.naturalWidth && img.width <= img.parentElement.clientWidth);
    }, [selector, count], { timeout: 5000 });
    await page.fill('#markdown-editor', source);
    await loaded('#preview img', 2);
    await page.click('.view-switch [data-view=live]');
    const photo = '.live-host .cm-note-image';
    await loaded(photo, 2);
    await page.locator(photo).first().click();
    assert.match(await page.locator('.cm-content').innerText(), /map_\(2\)/);
    await page.evaluate(() => {
        const editor = document.querySelector('#markdown-editor');
        editor.setSelectionRange(editor.value.length, editor.value.length);
        const data = new DataTransfer();
        data.setData('text/html', '<img src="https://img.example/signed?id=5" alt="Фото" onerror="alert(1)">');
        document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await loaded(photo, 3);
    await page.click('.view-switch [data-view=split]');
    await loaded('#preview img', 3);
    assert.equal(await page.inputValue('#markdown-editor'), source + '![Фото](https://img.example/signed?id=5)');
    assert.deepEqual(errors, []);
});

test('pasting a bitmap keeps the picture in the note, selecting a URL and pressing Image embeds it', async t => {
    const { page, context, errors } = await open({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    await page.route('https://img.example/**', route => route.fulfill({ path: path.join(ROOT, 'logo.png'), contentType: 'image/png' }));
    await page.fill('#markdown-editor', 'https://img.example/signed?token=hello');
    await page.locator('#markdown-editor').selectText();
    await page.click('[data-format=image]');
    await page.waitForFunction(() => document.querySelector('#preview img')?.naturalWidth, null, { timeout: 5000 });
    await page.evaluate(async () => {
        const data = new DataTransfer();
        const png = await fetch('logo.png').then(r => r.blob());
        data.items.add(new File([png], 'photo.png', { type: 'image/png' }));
        document.querySelector('#markdown-editor').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => document.querySelector('#preview img[src^="data:image/png"]')?.naturalWidth, null, { timeout: 5000 });
    assert.match(await page.inputValue('#markdown-editor'), /!\[\]\(data:image\/png;base64,/);
    assert.deepEqual(errors, []);
});

test('phone NotebookLM: dragging a pane tab changes the section once', async t => {
    const { page, context, errors } = await open(phone);
    t.after(() => context.close());
    await page.evaluate(() => document.querySelector('#lm-button').click());
    await page.waitForSelector('.lm-tabs');
    const before = page.locator('.lm-tab[aria-selected=true]');
    const destination = page.locator('.lm-tab[data-lm-pane=studio]');
    const point = async node => (await elementCenter(node)).map(Math.round);
    await swipe(page, await point(before), await point(destination));
    await page.waitForSelector('.lm-tab[data-lm-pane=studio][aria-selected=true]', { timeout: 3000 });
    assert.deepEqual(errors, []);
});
