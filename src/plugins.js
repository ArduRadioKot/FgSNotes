// Plugins: .js and .css files that extend the editor. On desktop they live in Documents/FgSNotes/plugins (like themes) and the
// "Установить плагин" button copies a file there; on a phone (no such folder) the file is kept in the app's storage.
// A .css plugin is simply added to the page. A .js plugin is a function body that receives one argument, `fgs` (the API below).
// Plugins start switched off when they were put into the folder by hand, and on when they were installed with the button.
// The standard plugins ship with the app (src/builtin-plugins): they start on, can be switched off, and cannot be removed.
//
//   // ==FgsPlugin==
//   // @name        Insert date
//   // @version     1.0
//   // @description Adds a button that inserts today's date
//   // ==/FgsPlugin==
//   fgs.addButton({ title: 'Вставить дату', icon: 'calendar', run: () => fgs.editor.insert(new Date().toLocaleDateString()) });
(function () {
    const tr = (key, vars) => (typeof t === 'function' ? t(key, vars) : key);
    const ENABLED = 'fgsnotes.plugins.enabled';
    const STORED = 'fgsnotes.plugins.files';
    const BUNDLES = 'fgsnotes.plugins.obsidian';
    const desktop = !!(window.electron && window.electron.getPlugins);
    const running = new Map();        // file -> { cleanups: [], preview: [], change: [], error }
    const listeners = new Set();

    const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } };
    const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or unavailable */ } };
    const BUILTIN = ['sync.js', 'calendar.js', 'exildraw.js'];
    const isBuiltin = file => BUILTIN.includes(file);
    const enabledMap = () => read(ENABLED, {});
    const isOn = (file, all = enabledMap()) => (isBuiltin(file) ? all[file] !== false : !!all[file]);
    const setEnabled = (file, on) => { const all = enabledMap(); if (on) all[file] = true; else if (isBuiltin(file)) all[file] = false; else delete all[file]; write(ENABLED, all); };
    const safeName = name => String(name).replace(/[\\/:*?"<>|\0]/g, '_').slice(0, 120);
    const changed = () => listeners.forEach(listener => listener());

    function meta(source, file) {
        const header = /==FgsPlugin==([\s\S]*?)==\/FgsPlugin==/.exec(String(source).slice(0, 4000));
        const field = name => { const match = header && new RegExp('@' + name + '\\s+(.+)').exec(header[1]); return match ? match[1].trim() : ''; };
        return { name: field('name') || file.replace(/\.(js|css)$/i, ''), version: field('version'), description: field('description'), author: field('author') };
    }

    // --- files ---------------------------------------------------------------------------------------------------------------
    // A copy of a standard plugin installed earlier from the store is left alone and ignored: the bundled one runs.
    async function files() {
        let installed = [];
        if (desktop) { try { installed = (await window.electron.getPlugins()).map(item => item.file); } catch { installed = []; } }
        else installed = [...Object.keys(read(STORED, {})), ...Object.keys(read(BUNDLES, {})).map(id => `obsidian:${id}`)];
        return [...BUILTIN, ...installed.filter(file => !isBuiltin(file))];
    }
    async function source(file) {
        if (isBuiltin(file)) {
            if (desktop) return window.electron.readBuiltinPlugin(file);
            const response = await fetch(`builtin-plugins/${file}`);
            if (!response.ok) throw new Error(tr('Файл плагина не найден'));
            return response.text();
        }
        if (desktop) return window.electron.readPlugin(file);
        const text = read(STORED, {})[file];
        if (text === undefined) throw new Error(tr('Файл плагина не найден'));
        return text;
    }

    // --- plugin buttons: the left rail, with an overflow menu --------------------------------------------------------------------
    const buttons = [];                 // { file, title, icon, run } in the order plugins registered them
    const phone = window.fgsPlatform.touchShell;
    const rail = document.querySelector('.sidebar-plugin-buttons');
    const bar = document.querySelector('.editor-tools');
    const footer = document.querySelector('.sidebar-bottom-buttons');
    let menu = null, layoutFrame = 0;
    // Every plugin icon ends up the same size: a custom SVG loses its own width/height, gets the app's icon class and a 16x16 grid if it has none.
    const iconMarkup = icon => {
        if (!/^\s*</.test(icon)) return window.icon ? window.icon(icon) : '';
        return String(icon).trim().replace(/<svg\b([^>]*)>/i, (match, attrs) => {
            attrs = attrs.replace(/\s(?:width|height|class|style)=("[^"]*"|'[^']*')/gi, '');
            if (!/\sviewBox=/i.test(attrs)) attrs += ' viewBox="0 0 16 16"';
            return `<svg class="icon"${attrs} aria-hidden="true" focusable="false">`;
        });
    };

    function railButton(entry, className) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className + ' plugin-tool';
        button.dataset.plugin = entry.file || '';
        button.title = entry.title;
        button.setAttribute('aria-label', entry.title);
        button.innerHTML = iconMarkup(entry.icon);
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', () => { if (!entry.keepMenu) closeMenu(); entry.run(); });
        return button;
    }
    function closeMenu() {
        if (!menu || menu.hidden) return;
        menu.hidden = true;
        const opener = document.querySelector('.plugin-more');
        if (opener) opener.setAttribute('aria-expanded', 'false');
    }
    function openMenu(opener, entries) {
        if (!menu) {
            menu = document.createElement('div');
            menu.className = 'theme-menu plugin-menu';
            menu.setAttribute('role', 'menu');
            menu.setAttribute('aria-label', tr('Плагины'));
            document.body.append(menu);
            document.addEventListener('mousedown', event => { if (!menu.hidden && !menu.contains(event.target) && !event.target.closest('.plugin-more')) closeMenu(); }, true);
            document.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.hidden) { closeMenu(); const more = document.querySelector('.plugin-more'); if (more) more.focus(); } });
            window.addEventListener('resize', closeMenu);
        }
        menu.setAttribute('aria-label', tr('Плагины'));
        menu.replaceChildren(Object.assign(document.createElement('div'), { className: 'theme-menu-title', textContent: tr('Плагины') }));
        for (const entry of entries) {
            const item = document.createElement('button');
            item.type = 'button';
            item.setAttribute('role', 'menuitem');
            item.innerHTML = `<span class="check">${iconMarkup(entry.icon)}</span><span class="label"></span>`;
            item.querySelector('.label').textContent = entry.title;
            item.addEventListener('click', () => { closeMenu(); entry.run(); });
            menu.append(item);
        }
        const box = opener.getBoundingClientRect();
        menu.style.left = `${Math.round(box.right + 8)}px`;
        menu.style.bottom = `${Math.max(8, Math.round(innerHeight - box.bottom))}px`;
        menu.style.top = 'auto';
        menu.hidden = false;
        opener.setAttribute('aria-expanded', 'true');
        menu.querySelector('button').focus({ preventScroll: true });
    }

    function doLayout() {
        layoutFrame = 0;
        rail.replaceChildren();
        closeMenu();
        // A plugin view may currently own the pane, leaving the tools detached.
        bar.querySelectorAll('.plugin-tool').forEach(node => node.remove());
        rail.hidden = true;
        if (!buttons.length) return;
        // Keep Calendar and Exildraw first in the group on both form factors.
        const pinned = buttons.filter(entry => entry.file === 'calendar.js' || entry.file === 'exildraw.js');
        const ordered = [...pinned, ...buttons.filter(entry => !pinned.includes(entry))];
        if (phone.matches) {          // the rail is a bottom pill on a phone: plugin buttons go to the formatting bar
            ordered.forEach(entry => bar.appendChild(railButton(entry, 'tool-button')));
            return;
        }
        // With the plugin rows hidden, the footer's auto margin is exactly the spare height.
        // Each added button takes the same space as a built-in action, including its leading gap.
        const styles = getComputedStyle(rail.parentElement);
        const step = parseFloat(styles.getPropertyValue('--rail-size')) + parseFloat(styles.rowGap);
        const available = parseFloat(getComputedStyle(footer).marginTop);
        const capacity = Math.max(1, Math.floor(available / step));
        rail.hidden = false;
        const direct = ordered.length <= capacity ? ordered : ordered.slice(0, capacity - 1);
        for (const entry of direct) rail.appendChild(railButton(entry, 'sidebar-button icon-button'));
        if (direct.length < ordered.length) {
            const overflow = ordered.slice(direct.length);
            const more = railButton({ title: `Ещё плагины (${overflow.length})`, icon: 'more', keepMenu: true, run() {} }, 'sidebar-button icon-button');
            more.classList.add('plugin-more');
            more.setAttribute('aria-haspopup', 'menu');
            more.setAttribute('aria-expanded', 'false');
            more.addEventListener('click', event => { event.stopPropagation(); if (menu && !menu.hidden) closeMenu(); else openMenu(more, overflow); });
            rail.appendChild(more);
        }
    }
    function layout() { if (!layoutFrame) layoutFrame = setTimeout(doLayout, 16); }
    const railResize = new ResizeObserver(layout);
    railResize.observe(rail.closest('.sidebar-toolbar'));
    document.querySelectorAll('.sidebar-toolbar > div > .sidebar-button').forEach(button => railResize.observe(button));
    phone.addEventListener('change', layout);

    // --- API handed to a plugin ----------------------------------------------------------------------------------------------
    // The shared editor remains the source note while a plugin tab is active.
    const noteEditor = document.getElementById('markdown-editor');
    function makeApi(file, state) {
        const track = fn => { state.cleanups.push(fn); };
        const storageKey = key => `fgsnotes.plugin.${file}.${key}`;
        const api = {
            version: 1,
            file,
            // Adds CSS to the page for as long as the plugin is on.
            addStyle(css) {
                const style = document.createElement('style');
                style.dataset.plugin = file;
                style.textContent = String(css);
                document.head.appendChild(style);
                track(() => style.remove());
            },
            // fn(previewElement) runs after every redraw of the preview.
            onPreview(fn) { state.preview.push(fn); },
            // fn(text) runs when the note changes.
            onChange(fn) { state.change.push(fn); },
            // A button on the left edge of the window (in the formatting bar on a phone). When there are more than fit, the rest move
            // into a "…" menu. icon: a built-in icon name or SVG markup. run(fgs.editor) is called on click.
            addButton({ title, icon = 'sparkles', run }) {
                const entry = { file, title: String(title), icon, run: () => { try { run(api.editor); } catch (error) { console.error(`[${file}]`, error); } } };
                buttons.push(entry);
                layout();
                track(() => { buttons.splice(buttons.indexOf(entry), 1); layout(); });
            },
            editor: {
                get: () => noteEditor.value,
                set(text) { const area = noteEditor; area.value = String(text); area.dispatchEvent(new Event('input', { bubbles: true })); },
                insert(text) { const area = noteEditor; area.focus(); const from = area.selectionStart, to = area.selectionEnd; area.setRangeText(String(text), from, to, 'end'); area.dispatchEvent(new Event('input', { bubbles: true })); },
                selection: () => { const area = noteEditor; return area.value.slice(area.selectionStart, area.selectionEnd); },
                cursor: () => { const area = noteEditor; return { from: area.selectionStart, to: area.selectionEnd }; },
                replace(from, to, text) { const area = noteEditor; area.focus(); area.setRangeText(String(text), from, to, 'end'); area.dispatchEvent(new Event('input', { bubbles: true })); }
            },
            // A tab next to the notes whose content the plugin draws itself. render(element, tab) runs once; opening the same key
            // again brings the tab forward. tab: { close(), backToNote(), setTitle(text), created }.
            openTab({ key = file, title, icon = 'file', render, onClose } = {}) {
                if (!window.FgsActions || !window.FgsActions.openViewTab) return null;
                const element = document.createElement('div');
                element.className = 'plugin-view-body';
                const tab = window.FgsActions.openViewTab({ key: `${file}:${key}`, title: title || api.file, icon, element, onClose });
                if (tab.created) {
                    if (render) { try { render(tab.element, tab); } catch (error) { console.error(`[${file}]`, error); } }
                    track(() => tab.close());
                }
                return tab;
            },
            // The open notes: [{ id, title, content, active }]; openDocument(id) switches to one, createDocument(title, text) adds one.
            documents: () => (window.FgsActions ? window.FgsActions.documents() : []),
            openDocument: id => window.FgsActions && window.FgsActions.openDocument(id),
            createDocument: (title, content) => window.FgsActions && window.FgsActions.createDocument(title, content),
            // Markdown to HTML with the app's own renderer.
            markdown: text => (window.parseMarkdown ? window.parseMarkdown(String(text)) : ''),
            // Offers `data` (text or Blob) as a file download.
            download(name, data, type = 'text/plain;charset=utf-8') {
                const blob = data instanceof Blob ? data : new Blob([data], { type });
                const url = URL.createObjectURL(blob);
                const link = Object.assign(document.createElement('a'), { href: url, download: name });
                document.body.append(link); link.click(); link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            },
            // File picker: resolves { name, type, size, data } or null. as: 'text' (default), 'dataUrl' or 'arrayBuffer'.
            pickFile({ accept = '', as = 'text' } = {}) {
                return new Promise(resolve => {
                    const input = Object.assign(document.createElement('input'), { type: 'file', accept, hidden: true });
                    document.body.append(input);
                    input.addEventListener('cancel', () => { input.remove(); resolve(null); }, { once: true });
                    input.onchange = async () => {
                        const file = input.files[0];
                        input.remove();
                        if (!file) return resolve(null);
                        const read = as === 'arrayBuffer' ? file.arrayBuffer() : as === 'dataUrl' ? new Promise(done => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(file); }) : file.text();
                        resolve({ name: file.name, type: file.type, size: file.size, data: await read });
                    };
                    input.click();
                });
            },
            // A dialog: returns { body, close }. width in px. Closes on Esc and on a click outside; onClose is called then.
            modal({ title = '', width = 720, onClose } = {}) {
                const back = document.createElement('div');
                back.className = 'plugin-modal-back';
                back.innerHTML = `<div class="plugin-modal" role="dialog" aria-modal="true"><div class="plugin-modal-head"><strong></strong><button type="button" class="icon-button" aria-label="${tr('Закрыть')}"></button></div><div class="plugin-modal-body"></div></div>`;
                const box = back.firstChild;
                box.style.width = `min(${width}px, 100%)`;
                back.querySelector('strong').textContent = title;
                back.querySelector('button').innerHTML = window.icon ? window.icon('close') : '×';
                const close = () => { document.removeEventListener('keydown', onKey, true); back.remove(); if (onClose) onClose(); };
                const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
                document.addEventListener('keydown', onKey, true);
                back.addEventListener('mousedown', event => { if (event.target === back) close(); });
                back.querySelector('button').addEventListener('click', close);
                document.body.append(back);
                track(close);
                return { body: back.querySelector('.plugin-modal-body'), close, element: box };
            },
            // Small private storage for the plugin.
            storage: {
                get(key, fallback) { try { const value = localStorage.getItem(storageKey(key)); return value === null ? fallback : JSON.parse(value); } catch { return fallback; } },
                set(key, value) { try { localStorage.setItem(storageKey(key), JSON.stringify(value)); } catch { /* storage full */ } }
            },
            // A short message in the status bar.
            notify(text) {
                const status = document.getElementById('save-status');
                if (!status) return;
                const before = status.textContent;
                status.textContent = String(text);
                setTimeout(() => { if (status.textContent === String(text)) status.textContent = before; }, 3000);
            },
            // Called when the plugin is switched off.
            onUnload: track
        };
        return api;
    }

    async function obsidianBundle(id) {
        if (desktop) return window.electron.readObsidian(id);
        const bundle = read(BUNDLES, {})[id];
        if (!bundle) throw new Error(tr('Файл плагина не найден'));
        return bundle;
    }
    async function describe(file) {
        if (file.startsWith('obsidian:')) {
            const bundle = await obsidianBundle(file.slice('obsidian:'.length));
            const manifest = bundle.manifest || {};
            return { name: manifest.name || file.slice('obsidian:'.length), version: manifest.version || '', description: manifest.description || tr('Плагин Obsidian'), author: manifest.author || '', obsidian: true };
        }
        return meta(await source(file), file);
    }
    async function startObsidian(id, api, state) {
        if (!window.FgsObsidian) throw new Error(tr('Плагин Obsidian не экспортирует класс.'));
        const bundle = await obsidianBundle(id);
        if (bundle.css) api.addStyle(bundle.css);
        const runtime = window.FgsObsidian.createRuntime({
            notes: () => api.documents().map(doc => ({ id: doc.id, title: doc.title, content: doc.content, active: doc.active })),
            editor: api.editor,
            notify: text => api.notify(text),
            addButton: spec => api.addButton(spec),
            addStyle: css => api.addStyle(css),
            onPreview: fn => api.onPreview(fn),
            storage: api.storage,
            openDocument: docId => api.openDocument(docId),
            createDocument: (title, content) => api.createDocument(title, content),
            modal: options => api.modal(options),
            openTab: options => api.openTab(options)
        });
        const plugin = await runtime.start(bundle.main, bundle.manifest || {});
        state.cleanups.push(() => runtime.cleanups.forEach(fn => { try { fn(); } catch { /* the plugin is leaving anyway */ } }));
        return plugin;
    }

    async function start(file) {
        if (running.has(file)) return;
        const state = { cleanups: [], preview: [], change: [], error: '' };
        running.set(file, state);
        try {
            const api = makeApi(file, state);
            if (file.startsWith('obsidian:')) await startObsidian(file.slice('obsidian:'.length), api, state);
            else {
                const text = await source(file);
                if (/\.css$/i.test(file)) api.addStyle(text);
                else new Function('fgs', text)(api);
            }
        } catch (error) {
            state.error = (error && error.message) || String(error);
            console.error(`[plugin ${file}]`, error);
        }
        changed();
    }
    function stop(file) {
        const state = running.get(file);
        if (!state) return;
        state.cleanups.forEach(fn => { try { fn(); } catch { /* the plugin is leaving anyway */ } });
        running.delete(file);
        changed();
    }

    function emit(event, value) {
        running.forEach((state, file) => {
            for (const fn of state[event] || []) { try { fn(value); } catch (error) { console.error(`[plugin ${file}]`, error); } }
        });
    }

    // --- install / remove ------------------------------------------------------------------------------------------------------
    async function installObsidian() {
        if (desktop) {
            const result = await window.electron.installObsidian();
            if (result && result.error) {
                const status = document.getElementById('save-status');
                if (status) status.textContent = result.error;
            }
            for (const file of (result && result.installed) || []) { setEnabled(file, true); stop(file); await start(file); }
            changed();
            return result;
        }
        return new Promise(resolve => {
            const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, hidden: true });
            input.webkitdirectory = true;
            document.body.append(input);
            input.addEventListener('cancel', () => { input.remove(); resolve({ canceled: true, installed: [] }); }, { once: true });
            input.onchange = async () => {
                const picked = [...input.files];
                input.remove();
                const entries = [];
                for (const file of picked) {
                    if (file.size > 6 * 1024 * 1024) continue;
                    const name = file.webkitRelativePath || file.name;
                    if (!/(^|\/)(manifest\.json|main\.js|styles\.css)$/.test(name)) continue;
                    entries.push({ name, text: await file.text() });
                }
                const bundle = window.FgsObsidian && window.FgsObsidian.bundleFromFiles(entries);
                if (!bundle) {
                    const status = document.getElementById('save-status');
                    if (status) status.textContent = tr('В папке нужны manifest.json и main.js');
                    resolve({ canceled: false, installed: [], error: tr('В папке нужны manifest.json и main.js') });
                    return;
                }
                const stored = read(BUNDLES, {});
                stored[bundle.id] = { manifest: bundle.manifest, main: bundle.main, css: bundle.css };
                write(BUNDLES, stored);
                const file = `obsidian:${bundle.id}`;
                setEnabled(file, true);
                stop(file);
                await start(file);
                changed();
                resolve({ canceled: false, installed: [file] });
            };
            input.click();
        });
    }
    const catalog = desktop ? null : window.FgsPluginCatalog.create((url, options) => fetch(url, options));
    async function installCommunity(entry) {
        if (desktop) return window.electron.installCommunityPlugin(entry.id);
        const confirm = tr('Установить плагин «{name}»?', { name: entry.name }) + '\n\n' +
            tr('Плагин может читать все ваши заметки. Устанавливайте только те плагины, которым доверяете.');
        if (!window.confirm(confirm)) return { canceled: true, installed: [] };
        const { id, manifest, main, css } = await catalog.download(entry.id);
        const stored = read(BUNDLES, {});
        stored[id] = { manifest, main, css };
        try { localStorage.setItem(BUNDLES, JSON.stringify(stored)); }
        catch { return { installed: [], error: tr('Не удалось сохранить плагин') }; }
        return { canceled: false, installed: [`obsidian:${id}`] };
    }

    // Electron does not implement window.prompt. A native dialog element keeps
    // focus above Settings and returns it to the opener on Escape or close.
    function openCatalog() {
        const dialog = document.createElement('dialog');
        dialog.className = 'plugin-catalog';
        dialog.setAttribute('aria-labelledby', 'catalog-title');
        const placeholder = tr('Название, автор или ID');
        dialog.innerHTML = `<header>
                <h2 id="catalog-title">${tr('Каталог плагинов Obsidian')}</h2>
                <button type="button" class="icon-button" aria-label="${tr('Закрыть')}">${icon('close')}</button>
            </header>
            <label>${icon('search')}<input type="search" autofocus placeholder="${placeholder}" aria-label="${placeholder}"></label>
            <div class="catalog-feedback"><span role="status"></span>
                <button type="button" class="button-secondary" hidden>${tr('Ещё раз')}</button>
            </div>
            <div class="catalog-results" data-i18n-skip></div>
            <footer>${tr('Не все плагины Obsidian совместимы с FgSNotes. Устанавливайте только те, которым доверяете.')}</footer>`;
        const search = dialog.querySelector('input');
        const results = dialog.querySelector('.catalog-results');
        const status = dialog.querySelector('[role="status"]');
        const retry = dialog.querySelector('.catalog-feedback button');
        const close = dialog.querySelector('header button');
        let entries = [], installed, busy = false;

        function filter() {
            const query = search.value.toLowerCase().trim();
            const matches = entries.filter(entry => [entry.name, entry.id, entry.author].some(field => field.toLowerCase().includes(query)));
            status.textContent = matches.length ? '' : tr('Нет совпадений');
            results.replaceChildren();
            results.scrollTop = 0;
            let shown = 0;
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'button-secondary catalog-more';
            more.textContent = tr('Показать ещё');
            function appendBatch() {
                const end = Math.min(shown + 40, matches.length);
                while (shown < end) {
                    const entry = matches[shown++];
                    const exists = installed.has(`obsidian:${entry.id}`);
                    const row = document.createElement('div');
                    row.className = 'catalog-entry';
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'button-secondary';
                    button.disabled = exists;
                    button.textContent = tr(exists ? 'Установлен' : 'Установить');
                    button.setAttribute('aria-label', button.textContent + ' ' + entry.name);
                    button.addEventListener('click', () => installEntry(entry, button));
                    const title = document.createElement('strong');
                    title.textContent = entry.name;
                    const detail = document.createElement('small');
                    detail.textContent = [entry.author, entry.id].filter(Boolean).join(' · ');
                    row.append(title, detail, button);
                    if (entry.description) {
                        const desc = document.createElement('p');
                        desc.textContent = entry.description;
                        row.append(desc);
                    }
                    results.append(row);
                }
                if (shown < matches.length) results.append(more);
                else more.remove();
            }
            more.addEventListener('click', appendBatch);
            appendBatch();
        }
        async function load() {
            retry.hidden = true;
            status.textContent = tr('Загрузка каталога…');
            try {
                const [items, names] = await Promise.all([desktop ? window.electron.listCommunityPlugins() : catalog.list(), files()]);
                entries = items;
                installed = new Set(names);
                filter();
            } catch {
                status.textContent = tr('Не удалось загрузить каталог. Проверьте подключение к интернету.');
                retry.hidden = false;
            }
        }
        async function installEntry(entry, button) {
            if (busy) return;
            busy = true;
            search.readOnly = results.inert = true;
            status.textContent = tr('Скачивание плагина…');
            try {
                const result = await installCommunity(entry);
                if (result.canceled) { status.textContent = ''; return; }
                if (result.error) { status.textContent = result.error; return; }
                for (const file of result.installed) {
                    installed.add(file);
                    setEnabled(file, true);
                    stop(file);
                    await start(file);
                    status.textContent = running.get(file)?.error || tr('Плагин установлен');
                }
                button.disabled = true;
                button.textContent = tr('Установлен');
                button.setAttribute('aria-label', button.textContent + ' ' + entry.name);
            } catch (error) {
                status.textContent = tr(error.message === 'size' ? 'Плагин превышает допустимый размер' : 'Не удалось скачать плагин из каталога');
            } finally {
                busy = false;
                search.readOnly = results.inert = false;
                if (dialog.open) (button.disabled ? search : button).focus({ preventScroll: true });
            }
        }
        search.addEventListener('input', () => { if (entries.length) filter(); });
        retry.addEventListener('click', load);
        close.addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        document.body.append(dialog);
        dialog.showModal();
        load();
    }
    async function install() {
        if (desktop) {
            const result = await window.electron.installPlugins();
            for (const file of result.installed || []) { setEnabled(file, true); stop(file); await start(file); }
            changed();
            return result;
        }
        return new Promise(resolve => {
            const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.js,.css,text/javascript,text/css', multiple: true, hidden: true });
            document.body.append(input);
            input.addEventListener('cancel', () => { input.remove(); resolve({ canceled: true, installed: [] }); }, { once: true });
            input.onchange = async () => {
                const picked = [...input.files];
                input.remove();
                const stored = read(STORED, {});
                const installed = [];
                for (const file of picked) {
                    if (!/\.(js|css)$/i.test(file.name) || file.size > 2 * 1024 * 1024) continue;
                    const name = safeName(file.name);
                    stored[name] = await file.text();
                    installed.push(name);
                }
                write(STORED, stored);
                for (const name of installed) { setEnabled(name, true); stop(name); await start(name); }
                changed();
                resolve({ canceled: false, installed });
            };
            input.click();
        });
    }
    async function remove(file) {
        setEnabled(file, false);
        if (desktop) await window.electron.removePlugin(file);
        else if (file.startsWith('obsidian:')) {
            const stored = read(BUNDLES, {});
            delete stored[file.slice('obsidian:'.length)];
            write(BUNDLES, stored);
        } else { const stored = read(STORED, {}); delete stored[file]; write(STORED, stored); }
        stop(file);          // redraws the list, now without the file
        changed();
    }
    async function toggle(file, on) {
        setEnabled(file, on);
        if (on) await start(file); else stop(file);
    }

    // --- the list in Settings → Плагины -----------------------------------------------------------------------------------------
    const escapeHtml = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let armed = null;
    async function draw(host) {
        const names = await files();
        const rows = await Promise.all(names.map(async file => {
            let info = { name: file, version: '', description: '' };
            try { info = await describe(file); } catch { /* unreadable file: listed by its name */ }
            const state = running.get(file);
            const error = state && state.error ? `<small class="plugin-error">${escapeHtml(state.error)}</small>` : '';
            return `<div class="setting-item plugin-row" data-file="${escapeHtml(file)}">
                <div class="setting-info">
                    <span class="setting-name">${escapeHtml(info.name)}${info.obsidian ? ` <span class="plugin-version">Obsidian</span>` : ''}${info.version ? ` <span class="plugin-version">${escapeHtml(info.version)}</span>` : ''}</span>
                    <div class="setting-desc">${escapeHtml(info.description || file)}</div>${error}
                </div>
                <div class="setting-control plugin-actions">
                    ${isBuiltin(file) ? '' : `<button type="button" class="button-secondary" data-act="remove">${armed === file ? tr('Точно удалить?') : tr('Удалить')}</button>`}
                    <label class="setting-toggle"><input type="checkbox" data-act="toggle" ${isOn(file) ? 'checked' : ''} aria-label="${tr('Включить плагин {name}', { name: escapeHtml(info.name) })}"><span class="setting-toggle-track" aria-hidden="true"></span></label>
                </div>
            </div>`;
        }));
        host.querySelector('[data-plugin-list]').innerHTML = rows.join('') || `<div class="setting-item plugin-empty"><div class="setting-info"><div class="setting-desc">${tr('Плагинов пока нет. Нажмите «Установить плагин», «Плагин Obsidian» или «Из каталога».')}</div></div></div>`;
        if (window.FgsI18n) window.FgsI18n.apply(host);
    }
    function mount(host) {
        if (host.dataset.bound) return;
        host.dataset.bound = '1';
        host.innerHTML = `<div class="setting-item">
                <div class="setting-info">
                    <span class="setting-name">${tr('Установленные плагины')}</span>
                    <div class="setting-desc">${desktop ? tr('Файлы .js и .css и папка плагина Obsidian из Documents/FgSNotes/plugins. Плагин выполняется с доступом ко всем вашим заметкам: ставьте только те, которым доверяете.') : tr('Файлы .js и .css и папка плагина Obsidian, сохранённые в приложении. Плагин выполняется с доступом ко всем вашим заметкам: ставьте только те, которым доверяете.')}</div>
                </div>
                <div class="setting-control plugin-actions">
                    ${desktop ? `<button type="button" class="button-secondary" data-act="folder">${tr('Открыть папку')}</button>` : ''}
                    <button type="button" class="button-secondary" data-act="obsidian">${tr('Плагин Obsidian')}</button>
                    <button type="button" class="button-secondary" data-act="community">${tr('Из каталога')}</button>
                    <button type="button" class="button-secondary" data-act="install">${tr('Установить плагин')}</button>
                </div>
            </div>
            <div data-plugin-list></div>`;
        const redraw = () => draw(host);
        listeners.add(redraw);
        host.addEventListener('click', async event => {
            const button = event.target.closest('button[data-act]');
            if (!button) return;
            const row = button.closest('.plugin-row');
            if (button.dataset.act === 'install') await install();
            else if (button.dataset.act === 'obsidian') await installObsidian();
            else if (button.dataset.act === 'community') openCatalog();
            else if (button.dataset.act === 'folder') window.electron.openPluginsFolder();
            else if (button.dataset.act === 'remove') {
                const file = row.dataset.file;
                if (armed !== file) { armed = file; setTimeout(() => { if (armed === file) { armed = null; redraw(); } }, 3000); return redraw(); }
                armed = null;
                await remove(file);
            }
        });
        host.addEventListener('change', event => {
            const box = event.target.closest('input[data-act="toggle"]');
            if (box) toggle(box.closest('.plugin-row').dataset.file, box.checked);
        });
        redraw();
    }

    async function init() {
        for (const file of await files()) if (isOn(file)) await start(file);
        const host = document.getElementById('plugin-manager');
        if (host) mount(host);
    }
    window.FgsPlugins = { emit, install, remove, toggle, files, buttons: () => [...buttons], iconMarkup, running: () => [...running.keys()], onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); }, parseMeta: meta };
    window.addEventListener('fgs-language', () => {
        const host = document.getElementById('plugin-manager');
        if (!host || !host.dataset.bound) return;
        const name = host.querySelector(':scope > .setting-item .setting-name');
        if (name) name.textContent = tr('Установленные плагины');
        const desc = host.querySelector(':scope > .setting-item .setting-desc');
        if (desc) desc.textContent = desktop ? tr('Файлы .js и .css и папка плагина Obsidian из Documents/FgSNotes/plugins. Плагин выполняется с доступом ко всем вашим заметкам: ставьте только те, которым доверяете.') : tr('Файлы .js и .css и папка плагина Obsidian, сохранённые в приложении. Плагин выполняется с доступом ко всем вашим заметкам: ставьте только те, которым доверяете.');
        const folder = host.querySelector('[data-act="folder"]');
        if (folder) folder.textContent = tr('Открыть папку');
        const installBtn = host.querySelector('[data-act="install"]');
        if (installBtn) installBtn.textContent = tr('Установить плагин');
        const obsidianBtn = host.querySelector('[data-act="obsidian"]');
        if (obsidianBtn) obsidianBtn.textContent = tr('Плагин Obsidian');
        const communityBtn = host.querySelector('[data-act="community"]');
        if (communityBtn) communityBtn.textContent = tr('Из каталога');
        draw(host);
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
    else setTimeout(init, 0);
})();
