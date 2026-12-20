// Move the selection from its visible position, even if a previous switch is still in flight.
function createLens(container, lens, itemSelector) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let motion;
    function place(from) {
        if (container.classList.contains('is-dragging')) return;
        const active = container.querySelector(itemSelector);
        const shown = !!active?.offsetWidth;
        lens.classList.toggle('is-on', shown);
        if (!shown) {
            motion?.cancel();
            return;
        }
        // Layout follows the new button immediately. Animate only the highlight's transform.
        const width = active.offsetWidth;
        Object.assign(lens.style, { left: active.offsetLeft + 'px', top: active.offsetTop + 'px', width: width + 'px', height: active.offsetHeight + 'px' });
        if (from?.width && lens.animate && !reduced.matches) {
            motion?.cancel();
            const target = lens.getBoundingClientRect();
            const offset = from.left - target.left + (from.width - width) / 2;
            if (Math.abs(offset) > 1) {
                motion = lens.animate([
                    { transform: `translateX(${offset}px) scaleX(${from.width / width})` },
                    { transform: `translateX(${offset * .48}px) scaleX(${(from.width / width + 1) * .55})`, offset: .48 },
                    { transform: 'translateX(0) scaleX(1)' }
                ], { duration: 310, easing: 'cubic-bezier(.22, .82, .25, 1)' });
            }
        }
    }
    new ResizeObserver(() => place()).observe(container);
    new MutationObserver(() => place()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-liquid-glass'] });
    return { place, current: () => lens.getBoundingClientRect() };
}

// Scrub the view switch without changing the document layout under a held pointer.
// The pointer owns the lens until release. A tap still uses the native button click.
function bindViewSwitch(group, lens, selection, select) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const measure = button => ({ button, x: button.offsetLeft + button.offsetWidth / 2, width: button.offsetWidth });
    const current = () => group.querySelector('button[aria-pressed="true"]');
    let frame, target, held = false, suppressClick = false;
    function highlight(button) {
        if (button === target) return;
        target?.removeAttribute('data-target');
        target = button;
        if (target) target.dataset.target = '';
    }
    function rest() {
        cancelAnimationFrame(frame);
        highlight(null);
        group.classList.remove('is-dragging');
        selection.place();
        lens.dispatchEvent(new Event('lensmove'));
    }
    group.addEventListener('click', event => {
        if (suppressClick && event.detail) return;
        const button = event.target.closest('button[data-view]');
        if (button) select(button);
    });
    group.addEventListener('pointerdown', event => {
        const pressed = event.target.closest('button[data-view]');
        if (!pressed || held || event.button !== 0 || !event.isPrimary) return;
        if (target) rest();
        suppressClick = false;
        const { pointerId, clientX } = event;
        const items = [...group.querySelectorAll('button[data-view]')].filter(button => button.offsetWidth).map(measure);
        const origin = items.find(item => item.button === pressed);
        if (!origin) return;
        const height = pressed.offsetHeight, middle = pressed.offsetTop + height / 2;
        const lift = !reduced.matches && document.documentElement.dataset.liquidGlass !== 'off';
        const listeners = new AbortController();
        const options = { signal: listeners.signal };
        let x = origin.x, width = origin.width, rise = 0;
        try { pressed.setPointerCapture(pointerId); } catch { return; }
        held = true;
        const timer = setTimeout(() => move(clientX), 100);

        function paint() {
            const w = width + rise * 14, h = height + rise * 12;
            Object.assign(lens.style, { left: (x - w / 2) + 'px', top: (middle - h / 2) + 'px', width: w + 'px', height: h + 'px' });
            lens.dispatchEvent(new Event('lensmove'));
        }
        function animate(duration, draw) {
            cancelAnimationFrame(frame);
            const start = performance.now();
            function tick(now) {
                const t = Math.max(0, Math.min(1, (now - start) / duration));
                draw(1 - (1 - t) ** 3);
                if (t < 1) frame = requestAnimationFrame(tick);
            }
            frame = requestAnimationFrame(tick);
        }
        function move(client) {
            if (!target) {
                clearTimeout(timer);
                suppressClick = true;
                lens.getAnimations().forEach(animation => animation.cancel());
                group.classList.add('is-dragging');
                if (lift) animate(155, amount => { rise = amount; paint(); });
            }
            // Blend adjacent widths at the grab point. Beyond the end segments,
            // compress extra travel instead of letting the lens leave the track.
            const raw = origin.x + client - clientX;
            const clamped = Math.max(items[0].x, Math.min(items.at(-1).x, raw));
            const right = items.findIndex(item => item.x >= clamped);
            const b = items[right], a = items[right - 1] || b;
            const fraction = a === b ? 0 : (clamped - a.x) / (b.x - a.x);
            const nearest = fraction < .5 ? a : b;
            highlight(nearest.button);
            x = lift ? clamped + 7 * Math.tanh((raw - clamped) / 35) : nearest.x;
            width = lift ? a.width + (b.width - a.width) * fraction : nearest.width;
            paint();
        }
        function finish(commit) {
            held = false;
            listeners.abort();
            clearTimeout(timer);
            if (pressed.hasPointerCapture(pointerId)) pressed.releasePointerCapture(pointerId);
            if (!commit) suppressClick = true;
            if (!target) return;
            if (commit && target !== current() && target.offsetWidth) {
                if (document.activeElement === pressed) target.focus({ preventScroll: true });
                select(target);
            }
            if (!lift || !group.offsetWidth) return rest();
            highlight(current());
            const end = measure(target), start = { x, width, rise };
            animate(210, amount => {
                x = start.x + (end.x - start.x) * amount;
                width = start.width + (end.width - start.width) * amount;
                rise = start.rise * (1 - amount);
                if (amount === 1) rest();
                else paint();
            });
        }
        window.addEventListener('pointermove', e => {
            if (e.pointerId === pointerId && (target || Math.abs(e.clientX - clientX) >= 4)) move(e.clientX);
        }, options);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            // A pane rebuild can detach the original button before release.
            window.addEventListener(type, e => {
                if (e.pointerId === pointerId) finish(type === 'pointerup');
            }, { ...options, capture: true });
        }
        window.addEventListener('blur', () => finish(false), options);
        window.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            finish(false);
        }, { ...options, capture: true });
    });
}

const markdownFormats = {
    heading: ['## ', '', 'Заголовок', true], bold: ['**', '**', 'текст'],
    italic: ['*', '*', 'текст'], strike: ['~~', '~~', 'текст'],
    underline: ['<u>', '</u>', 'текст'], list: ['- ', '', 'Элемент списка', true],
    task: ['- [ ] ', '', 'Новая задача', true], quote: ['> ', '', 'Цитата', true],
    link: ['[', '](https://example.com)', 'текст ссылки'],
    image: ['![', '](https://example.com/image.png)', 'Описание изображения'],
    code: ['```\n', '\n```', 'код', true], cell: ['```js-cell\n', '\n```', 'console.log("Привет!");', true], sup: ['<sup>', '</sup>', 'текст'], sub: ['<sub>', '</sub>', 'текст']
};
window.insertMarkdown = function(start, end, placeholder = '', block = false) {
    const editor = document.getElementById('markdown-editor');
    const selectionStart = editor.selectionStart;
    const selectionEnd = editor.selectionEnd;
    const selected = editor.value.slice(selectionStart, selectionEnd) || placeholder;
    const prefix = block && selectionStart > 0 && editor.value[selectionStart - 1] !== '\n' ? '\n' : '';
    const suffix = block && selectionEnd < editor.value.length && editor.value[selectionEnd] !== '\n' ? '\n' : '';
    editor.focus();
    const replacement = prefix + start + selected + end + suffix;
    // Chromium's editing command keeps toolbar actions in the native undo history.
    const before = editor.value;
    if (!document.execCommand('insertText', false, replacement) || editor.value === before) {
        editor.setSelectionRange(selectionStart, selectionEnd);
        editor.setRangeText(replacement, selectionStart, selectionEnd, 'end');
    }
    editor.setSelectionRange(selectionStart + prefix.length + start.length, selectionStart + prefix.length + start.length + selected.length);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
};

document.addEventListener('DOMContentLoaded', () => {
    const editor = document.getElementById('markdown-editor');
    const preview = document.getElementById('preview');
    const workspace = document.querySelector('.workspace');

    // Syntax highlighting: a mirror <pre> sits under the transparent textarea and repeats its text with coloured spans.
    const surface = document.createElement('div');
    surface.className = 'editor-surface';
    const mirror = document.createElement('pre');
    mirror.className = 'editor-highlight';
    mirror.setAttribute('aria-hidden', 'true');
    editor.parentNode.insertBefore(surface, editor);
    surface.append(mirror, editor);
    const highlightLimit = 300000;
    const mirrorStyleProps = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontFamily', 'fontSize', 'lineHeight', 'letterSpacing', 'tabSize', 'whiteSpace', 'overflowWrap', 'wordBreak'];
    function highlightEnabled() {
        return document.documentElement.dataset.live === undefined && document.documentElement.dataset.codeHighlight !== 'off' && editor.value.length < highlightLimit;
    }
    function syncMirror() {
        const style = getComputedStyle(editor);
        mirrorStyleProps.forEach(prop => { mirror.style[prop] = style[prop]; });
        // The textarea scrollbar takes width away from the text; the mirror must wrap at the same width.
        mirror.style.width = editor.clientWidth + 'px';
        mirror.style.height = editor.clientHeight + 'px';
        mirror.scrollTop = editor.scrollTop;
        mirror.scrollLeft = editor.scrollLeft;
    }
    // Chromium does not paint ::selection on a transparent textarea when the selection was made from the keyboard
    // (Shift+arrows, Cmd/Ctrl+A). The same ranges are drawn on the mirror, which already shows the coloured text.
    let cachedKey = '', cachedHtml = '';
    function sourceHtml() {
        const highlighted = highlightEnabled();
        const key = (highlighted ? '1:' : '0:') + editor.value;
        if (key !== cachedKey) {
            cachedKey = key;
            cachedHtml = (highlighted ? highlightMarkdown(editor.value) : escapeHTML(editor.value)) + '\n';
        }
        return { highlighted, html: cachedHtml };
    }
    function overlayMarks() {
        const marks = window.FgsFind && window.FgsFind.ranges ? window.FgsFind.ranges().slice() : [];
        const from = editor.selectionStart, to = editor.selectionEnd;
        if (to > from) {
            const current = marks.find(range => range.className === 'hl-find-current');
            if (!current || current.from !== from || current.to !== to) marks.push({ from, to, className: 'hl-selection' });
        }
        return marks;
    }
    function renderHighlight() {
        if (window.FgsFind && window.FgsFind.sync) window.FgsFind.sync();
        if (document.documentElement.dataset.live !== undefined) {
            surface.classList.remove('is-highlighted', 'marks-aligned');
            mirror.innerHTML = '';
            cachedKey = '';
            if (window.FgsLive && window.FgsFind && window.FgsFind.open && window.FgsFind.open()) window.FgsLive.setFind(window.FgsFind.ranges());
            return;
        }
        const marks = overlayMarks();
        const source = sourceHtml();
        const showMirror = source.highlighted || marks.length > 0;
        surface.classList.toggle('is-highlighted', showMirror);
        if (!showMirror) { mirror.innerHTML = ''; surface.classList.remove('marks-aligned'); syncMirror(); return; }
        // The trailing newline keeps the last empty line the same height as in the textarea.
        mirror.innerHTML = source.html;
        if (marks.length && window.markTextRanges) window.markTextRanges(mirror, marks);
        const aligned = !marks.length || mirror.textContent.replace(/\n$/, '') === editor.value;
        surface.classList.toggle('marks-aligned', aligned && marks.length > 0);
        if (!aligned) mirror.innerHTML = source.html;
        syncMirror();
    }
    let paintFrame = 0, paintTimer = 0;
    function schedulePaint() {
        // Large notes (especially with embedded drawings) recolour the whole mirror; coalesce past a frame.
        if (editor.value.length > 80000) {
            if (paintTimer) return;
            paintTimer = setTimeout(() => {
                paintTimer = 0;
                if (paintFrame) return;
                paintFrame = requestAnimationFrame(() => { paintFrame = 0; renderHighlight(); });
            }, 80);
            return;
        }
        if (paintFrame) return;
        paintFrame = requestAnimationFrame(() => { paintFrame = 0; renderHighlight(); });
    }
    document.addEventListener('selectionchange', () => { if (document.activeElement === editor) schedulePaint(); });
    // The selection grows on keydown, after this listener, so paint on the next turn (and on keyup, for good measure).
    editor.addEventListener('keydown', event => {
        const arrows = event.shiftKey && /^(Arrow|Home|End|Page)/.test(event.key);
        const selectAll = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a';
        if (arrows || selectAll) setTimeout(schedulePaint, 0);
    });
    editor.addEventListener('keyup', () => { if (editor.selectionStart !== editor.selectionEnd) schedulePaint(); });
    editor.addEventListener('mouseup', schedulePaint);
    window.FgsEditorOverlay = { repaint: schedulePaint };
    new ResizeObserver(syncMirror).observe(editor);
    new MutationObserver(syncMirror).observe(editor, { attributes: true, attributeFilter: ['style'] });
    new MutationObserver(() => { renderHighlight(); updatePreview(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-code-highlight'] });
    editor.addEventListener('scroll', syncMirror);
    const editorColumn = document.querySelector('.editor-column');
    let scrollLock = false;
    // The pane that actually scrolls: the textarea, or the live editor's scroller when that one is on.
    function activeEditor() {
        const live = document.querySelector('.live-host .cm-scroller');
        return document.documentElement.dataset.live !== undefined && live ? live : editor;
    }
    function scrollFraction(el) {
        const span = el.scrollHeight - el.clientHeight;
        return span > 0 ? el.scrollTop / span : 0;
    }
    function copyScroll(from, to) {
        const span = to.scrollHeight - to.clientHeight;
        const next = span > 0 ? scrollFraction(from) * span : 0;
        if (Math.abs(to.scrollTop - next) < 1) return;
        to.scrollTop = next;
    }
    function syncSplitScroll(from, to) {
        if (scrollLock || workspace.dataset.view !== 'split' || !from || !to) return;
        // A shorter preview resets its scrollTop when it is rebuilt. That
        // synthetic scroll must not pull the typing position back to the top.
        if (from.scrollHeight <= from.clientHeight) return;
        scrollLock = true;
        copyScroll(from, to);
        scrollLock = false;
    }
    editorColumn.addEventListener('scroll', event => {
        const source = activeEditor();
        if (event.target === source) syncSplitScroll(source, preview);
    }, true);
    preview.addEventListener('scroll', () => syncSplitScroll(preview, activeEditor()));

    const tabBar = document.querySelector('.tab-bar');
    const newTabButton = document.querySelector('.new-tab-button');
    let documents = [];
    let activeDocumentIndex = 0;
    let layout = null;
    let activePane = null;
    const viewIds = () => documents.filter(isView).map(doc => doc.id);
    let lastNoteId = null;                    // the note the text editor currently holds (a plugin tab may be in front)
    // Plugin tabs ("views") hold an element a plugin drew instead of text. They stay at the end of the list and are never saved.
    const isView = doc => !!(doc && doc.view);
    const viewHost = document.createElement('section');
    viewHost.className = 'plugin-view';
    viewHost.hidden = true;
    document.querySelector('.editor-wrapper').after(viewHost);
    const notesOnly = () => documents.filter(doc => !isView(doc));
    function insertNote(doc) {
        const firstView = documents.findIndex(isView);
        const at = firstView < 0 ? documents.length : firstView;
        documents.splice(at, 0, doc);
        return at;
    }
    let nextDocumentId = 1;
    let saveTimer;
    // For sync (sync.js): every note has a uid shared by all devices, the time of its last edit and the versions it has
    // been through; closed notes are kept for a while as tombstones so other devices close them too.
    let removedNotes = [];
    // Closed notes with their text stay here for 30 days and can be reopened ("Недавно закрытые").
    let trash = [];
    const TRASH_AGE = 30 * 86400000;
    let restored = false;               // nothing is written until the saved notes have been read
    const toTrash = doc => { if (doc.content.trim()) trash = trash.filter(note => note.uid !== doc.uid).concat({ uid: doc.uid, title: doc.title, content: doc.content, closedAt: Date.now(), ver: doc.ver || {} }); };
    const listChanged = () => window.dispatchEvent(new CustomEvent('fgs-list-changed'));
    const newUid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
    const noteChanged = () => window.dispatchEvent(new CustomEvent('fgs-notes-changed'));
    const nextVersion = ver => (window.FgsSync ? window.FgsSync.bump(ver) : ver || {});

    function updateCursor() {
        const lines = editor.value.slice(0, editor.selectionStart).split('\n');
        document.getElementById('cursor-position').textContent = t('Стр {line}, стлб {col}', { line: lines.length, col: lines.at(-1).length + 1 });
    }
    function plural(value, forms) {
        const mod100 = value % 100, mod10 = value % 10;
        return forms[mod100 > 10 && mod100 < 20 ? 2 : mod10 === 1 ? 0 : mod10 >= 2 && mod10 <= 4 ? 1 : 2];
    }
    function previewVisible() {
        const view = workspace.dataset.view;
        return view === 'split' || view === 'preview';
    }
    function updateStats() {
        const text = editor.value;
        const trimmed = text.trim();
        const words = trimmed ? trimmed.split(/\s+/).length : 0;
        // UTF-16 length is enough for the status bar while typing; full code-point walk is deferred with the preview.
        const characters = text.length;
        const countWord = (value, forms) => (window.FgsI18n && window.FgsI18n.language === 'en' ? t(value === 1 ? forms[0] : forms[2]) : plural(value, forms));
        document.getElementById('word-count').textContent = `${words} ${countWord(words, ['слово', 'слова', 'слов'])}`;
        document.getElementById('character-count').textContent = `${characters} ${countWord(characters, ['символ', 'символа', 'символов'])}`;
        updateCursor();
    }
    // Rebuild the Markdown preview. Typing schedules this; tab switches and restores call it immediately.
    function updatePreview() {
        if (previewTimer) { clearTimeout(previewTimer); previewTimer = 0; }
        if (previewFrame) { cancelAnimationFrame(previewFrame); previewFrame = 0; }
        if (paintTimer) { clearTimeout(paintTimer); paintTimer = 0; }
        if (paintFrame) { cancelAnimationFrame(paintFrame); paintFrame = 0; }
        renderPreviewNow();
        renderHighlight();
        updateStats();
    }
    function renderNote(target, text) {
        target.toggleAttribute('data-large-note', text.length >= highlightLimit);
        target.innerHTML = text.trim()
            ? parseMarkdown(text)
            : `<div class="empty-preview">${icon('file')}<h2>${t('Заметка пока пуста')}</h2><p>${t('Здесь появится текст с оформлением Markdown.')}</p></div>`;
    }
    function renderPreviewNow() {
        // Typing inside a notebook cell already updated the note; rebuilding would throw away the cell being edited.
        const linked = workspace.dataset.view === 'split';
        const showPreview = previewVisible();
        // A hidden pane still contains the previous render, possibly from another tab.
        previewStale = !showPreview;
        if (linked) scrollLock = true;
        try {
            const keepCells = window.FgsNotebook && window.FgsNotebook.takeSkip();
            if (showPreview && !keepCells) {
                renderNote(preview, editor.value);
                if (document.documentElement.dataset.codeHighlight !== 'off') {
                    preview.querySelectorAll('pre code').forEach(block => {
                        block.innerHTML = highlightCode(block.textContent, (block.className.match(/language-([\w+-]+)/) || [])[1]);
                    });
                }
                if (window.renderMath) window.renderMath(preview);
                if (window.renderMermaid) window.renderMermaid(preview);
                if (document.documentElement.dataset.tasks !== 'off') {
                    preview.querySelectorAll('.todo-item input[type="checkbox"]').forEach((box, index) => { box.disabled = false; box.dataset.task = String(index); });
                }
                if (window.FgsNotebook && documents[activeDocumentIndex]) window.FgsNotebook.render(preview, documents[activeDocumentIndex].id);
            }
            if (window.FgsPlugins) {
                if (showPreview) window.FgsPlugins.emit('preview', preview);
                window.FgsPlugins.emit('change', editor.value);
            }
            if (linked) copyScroll(activeEditor(), preview);
        } finally { if (linked) scrollLock = false; }
    }
    let previewTimer = 0, previewFrame = 0, previewStale = false;
    function schedulePreview() {
        previewStale = true;
        schedulePaint();
        updateStats();
        clearTimeout(previewTimer);
        previewTimer = setTimeout(() => {
            previewTimer = 0;
            if (previewFrame) cancelAnimationFrame(previewFrame);
            previewFrame = requestAnimationFrame(() => {
                previewFrame = 0;
                renderPreviewNow();
            });
        }, 120);
    }
    // Where each "- [ ]" box sits in the note, in the order the preview draws them. Code blocks and formulas are skipped, as the preview skips them.
    function taskMarks(text) {
        const found = [];
        let fence = false, math = false, at = 0;
        for (const line of text.split('\n')) {
            if (math) { if (line.includes('$$')) math = false; }
            else if (/^```/.test(line)) fence = !fence;
            else if (!fence && /^\s*\$\$/.test(line)) math = !line.replace(/^\s*\$\$/, '').includes('$$');
            else if (!fence) {
                const task = /^((?:\s*>)*\s*(?:[-+*]|\d+\.)\s+\[)[ xX]\]\s/.exec(line);
                if (task) found.push(at + task[1].length);
            }
            at += line.length + 1;
        }
        return found;
    }
    preview.addEventListener('change', event => {
        const box = event.target.closest && event.target.closest('.todo-item input[data-task]');
        if (!box) return;
        const at = taskMarks(editor.value)[Number(box.dataset.task)];
        if (at === undefined) return;
        editor.setRangeText(box.checked ? 'x' : ' ', at, at + 1, 'preserve');
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    function persistWorkspace() {
        clearTimeout(saveTimer);
        if (!restored) return;
        const notes = notesOnly();
        const activeNote = isView(documents[activeDocumentIndex]) ? notes.findIndex(doc => doc.id === lastNoteId) : activeDocumentIndex;
        const status = document.getElementById('save-status');
        const layoutSnap = layout ? window.FgsPanes.persist(layout, activePane, viewIds()) : null;
        window.FgsStore.save(JSON.stringify({ savedAt: Date.now(), documents: notes, activeDocumentIndex: Math.max(0, activeNote), nextDocumentId, removed: removedNotes, trash, layout: layoutSnap })).then(
            () => { status.textContent = t('Черновик сохранён'); },
            error => { status.textContent = t('Не удалось сохранить черновик'); console.error('Draft storage failed:', error); }
        );
    }
    // Where the reader was in each note. Kept off the saved document, so sync does not carry a scroll position.
    const places = new Map();
    const readingPane = () => workspace.dataset.view === 'preview' ? preview : activeEditor();
    function scrollPosition() {
        const pane = readingPane();
        return {
            view: workspace.dataset.view, live: pane !== editor && pane !== preview,
            top: pane.scrollTop, left: pane.scrollLeft, fraction: scrollFraction(pane)
        };
    }
    let scrollRestore = 0;
    function restoreScroll(place) {
        const pane = readingPane();
        const version = ++scrollRestore;
        const sameLayout = place && place.view === workspace.dataset.view && place.live === (pane !== editor && pane !== preview);
        const apply = () => {
            if (version !== scrollRestore || pane !== readingPane()) return;
            // Text reflows when switching renderers or splitting the window.
            pane.scrollTop = sameLayout ? place.top : (place?.fraction || 0) * (pane.scrollHeight - pane.clientHeight);
            pane.scrollLeft = sameLayout ? place.left : 0;
            if (pane === editor) syncMirror();
            if (workspace.dataset.view === 'split') copyScroll(pane, preview);
        };
        apply();
        // CodeMirror measures wrapped lines and reveals its selection on the next frame.
        requestAnimationFrame(() => requestAnimationFrame(apply));
    }
    function rememberPlace() {
        const doc = documents[activeDocumentIndex];
        if (!doc || isView(doc)) return;
        places.set(doc.id, {
            start: editor.selectionStart, end: editor.selectionEnd, direction: editor.selectionDirection,
            ...scrollPosition()
        });
    }
    function restorePlace(doc) {
        const place = places.get(doc.id);
        const length = editor.value.length;
        const start = place ? Math.min(place.start, length) : 0;
        const end = place ? Math.min(Math.max(place.end, start), length) : 0;
        editor.setSelectionRange(start, end, place?.direction);
        updatePreview();
        restoreScroll(place);
    }
    let livePosition;
    window.addEventListener('fgs-live-will-change', () => {
        livePosition = workspace.dataset.view === 'preview' ? null : scrollPosition();
    });
    window.addEventListener('fgs-live-change', () => {
        renderHighlight();
        updateCursor();
        if (livePosition) restoreScroll(livePosition);
        livePosition = null;
    });
    function saveCurrentDocument() {
        rememberPlace();
        const doc = documents[activeDocumentIndex];
        if (doc && !isView(doc) && doc.content !== editor.value) { doc.content = editor.value; doc.updatedAt = Date.now(); doc.ver = nextVersion(doc.ver); }
    }
    function loadDocument(index) {
        const shown = documents[index];
        // A plugin tab fills its own group. The text editor stays with whichever group shows a note.
        viewHost.hidden = true;
        if (isView(shown)) {
            ++scrollRestore;
            workspace.dataset.pluginView = '';
            if (shown.element) shown.element.hidden = false;
            shown.element.dispatchEvent(new CustomEvent('plugin-view-show'));
            document.title = `${shown.title} - FgSNotes`;
            return;
        }
        delete workspace.dataset.pluginView;
        lastNoteId = shown.id;
        editor.value = documents[index].content;
        restorePlace(shown);
        document.title = `${documents[index].title} - FgSNotes`;
    }
    function addNewTab() {
        saveCurrentDocument();
        const id = nextDocumentId++;
        activeDocumentIndex = insertNote({ id, uid: newUid(), updatedAt: Date.now(), ver: nextVersion(), title: t('Документ {n}', { n: id }), content: '' });
        renderTabs();
        loadDocument(activeDocumentIndex);
        persistWorkspace();
        noteChanged();
        setView(workspace.dataset.view === 'preview' ? 'editor' : workspace.dataset.view);
        editor.focus();
    }
    const tabGlass = document.createElement('span');
    tabGlass.className = 'tab-glass';
    tabGlass.setAttribute('aria-hidden', 'true');
    // Mount before the asynchronous document restore so the glass renderer can bind once.
    tabBar.prepend(tabGlass);
    const tabLens = createLens(tabBar, tabGlass, '.tab-item.active');
    function switchTab(index) {
        if (index === activeDocumentIndex) return;
        saveCurrentDocument();
        activeDocumentIndex = index;
        const from = tabLens.current();
        renderTabs();
        tabLens.place(from);
        loadDocument(index);
        persistWorkspace();
    }
    function closeTab(index) {
        if (documents.length === 1) return;
        saveCurrentDocument();
        const closing = documents[index];
        if (isView(closing)) { closing.element.remove(); if (closing.onClose) try { closing.onClose(); } catch (error) { console.error(error); } }
        else {
            if (window.FgsNotebook) window.FgsNotebook.forget(closing.id);
            toTrash(closing);
            removedNotes = removedNotes.filter(note => note.uid !== closing.uid).concat({ uid: closing.uid, deleted: true, updatedAt: Date.now(), ver: nextVersion(closing.ver) });
        }
        const wasCurrent = index === activeDocumentIndex;
        const group = layout && window.FgsPanes.leafOf(layout, closing.id);
        const neighbor = wasCurrent && group ? group.tabs.find(id => id !== closing.id) : null;
        documents.splice(index, 1);
        if (neighbor && documents.some(doc => doc.id === neighbor)) activeDocumentIndex = documents.findIndex(doc => doc.id === neighbor);
        else if (wasCurrent) activeDocumentIndex = Math.min(index, documents.length - 1);
        else if (index < activeDocumentIndex) activeDocumentIndex--;
        renderTabs();
        loadDocument(activeDocumentIndex);
        persistWorkspace();
        if (!isView(closing)) { noteChanged(); listChanged(); }
        const focusTab = document.querySelector('.pane-leaf.is-active .tab-item.active .tab-select');
        if (focusTab) focusTab.focus();
    }
    let ignoreTabClick = false;
    const editorContainer = document.querySelector('.editor-container');
    // These nodes leave the document while a plugin tab is open. A fresh query would miss them, so the note editor would not come back.
    const editorWrap = document.querySelector('.editor-wrapper');
    const toolsDock = document.querySelector('.tools-dock');
    let paneGrid = null;
    function ensureLayout() {
        const ids = documents.map(doc => doc.id);
        const preferred = documents[activeDocumentIndex] && documents[activeDocumentIndex].id;
        if (!layout) layout = window.FgsPanes.leaf(ids, preferred);
        const fixed = window.FgsPanes.reconcile(layout, ids, preferred, viewIds(), activePane);
        layout = fixed.tree;
        activePane = fixed.activePane;
    }
    function paneTabs() {
        const group = layout && window.FgsPanes.findLeaf(layout, activePane);
        return group ? group.tabs : documents.map(doc => doc.id);
    }
    function buildTab(doc, group) {
        const index = documents.indexOf(doc);
        const on = group.active === doc.id;
        const tab = document.createElement('div');
        tab.className = 'tab-item' + (on ? ' active' : '');
        tab.dataset.doc = String(doc.id);
        tab.dataset.pane = group.id;
        const select = document.createElement('button');
        select.className = 'tab-select';
        select.innerHTML = icon(doc.icon || 'markdown');
        select.setAttribute('aria-pressed', on);
        select.title = doc.title;
        const title = document.createElement('span');
        title.className = 'tab-title';
        title.dataset.i18nSkip = '';
        title.textContent = doc.title;
        select.append(title);
        select.addEventListener('click', event => {
            if (ignoreTabClick) { ignoreTabClick = false; return; }
            switchTab(index);
            if (event.detail && !isView(doc) && workspace.dataset.view !== 'preview' && !window.fgsPlatform.touchShell.matches) {
                editor.focus({ preventScroll: true });
            }
        });
        select.addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const order = group.tabs;
            const at = order.indexOf(doc.id);
            const next = event.key === 'Home' ? order[0] : event.key === 'End' ? order[order.length - 1] : order[(at + (event.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length];
            switchTab(documents.findIndex(item => item.id === next));
            const focus = document.querySelector('.pane-leaf.is-active .tab-item.active .tab-select');
            if (focus) focus.focus();
        });
        const close = document.createElement('button');
        close.className = 'close-tab';
        close.innerHTML = icon('close');
        close.setAttribute('aria-label', t('Закрыть') + ' ' + doc.title);
        close.title = documents.length === 1 ? t('Оставьте хотя бы один документ открытым') : t('Закрыть документ');
        close.disabled = documents.length === 1;
        close.addEventListener('click', () => closeTab(index));
        tab.append(select, close);
        return tab;
    }
    // Scroll of each tab strip, keyed by pane. paint() detaches the bar, and a fresh read then comes back as 0.
    const tabScroll = new Map();
    function captureTabScroll() {
        document.querySelectorAll('.pane-leaf').forEach(leaf => {
            const bar = leaf.querySelector('.tab-bar');
            if (bar && leaf.dataset.pane) tabScroll.set(leaf.dataset.pane, bar.scrollLeft);
        });
    }
    // Keep the tab strip where it was; only nudge when the active tab sits outside the visible range.
    // replaceChildren resets scrollLeft, and scrollIntoView would jump the whole page/bar from that reset.
    function ensureTabVisible(bar) {
        const tab = bar.querySelector('.tab-item.active');
        if (!tab || !bar.clientWidth) return;
        const inset = Math.min(18, Math.max(0, (bar.clientWidth - tab.offsetWidth) / 2));
        const left = tab.offsetLeft - inset;
        const right = tab.offsetLeft + tab.offsetWidth + inset;
        const viewLeft = bar.scrollLeft;
        const viewRight = viewLeft + bar.clientWidth;
        if (left < viewLeft) bar.scrollLeft = Math.max(0, left);
        else if (right > viewRight) bar.scrollLeft = right - bar.clientWidth;
        markTabEdges(bar);
    }
    // Soften only the edges that actually clip a title. Scrolling by hand must
    // not pull the reader back to the selected document.
    function markTabEdges(bar) {
        const left = bar.scrollLeft;
        const remaining = bar.scrollWidth - bar.clientWidth - left;
        bar.classList.toggle('has-previous', left > 1);
        bar.classList.toggle('has-next', remaining > 1);
    }
    const tabSizes = new ResizeObserver(entries => entries.forEach(entry => ensureTabVisible(entry.target)));
    function fillTabs(bar, group) {
        const primary = bar === tabBar;
        bar.onwheel = scrollTabs;
        bar.onscroll = () => markTabEdges(bar);
        tabSizes.observe(bar);
        const keep = tabScroll.has(group.id) ? tabScroll.get(group.id) : 0;
        pendingScroll.push({ bar, keep });
        if (primary) bar.replaceChildren(tabGlass);
        else bar.replaceChildren();
        group.tabs.forEach(id => {
            const doc = documents.find(item => item.id === id);
            if (doc) bar.append(buildTab(doc, group));
        });
        if (!primary) {
            const plus = newTabButton.cloneNode(true);
            plus.addEventListener('click', () => { activePane = group.id; addNewTab(); });
            bar.after(plus);
        }
    }
    function scrollTabs(event) {
        const bar = event.currentTarget;
        if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY || bar.scrollWidth <= bar.clientWidth) return;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bar.clientWidth : 1;
        bar.scrollLeft += event.deltaY * unit;
        event.preventDefault();
    }
    // paint() builds the strip before it is in the document, where scrollLeft cannot be set. Apply it once the strip is attached.
    const pendingScroll = [];
    function settleTabScroll() {
        pendingScroll.splice(0).forEach(({ bar, keep }) => {
            if (!bar.isConnected) return;
            if (keep > 0) { void bar.offsetWidth; bar.scrollLeft = keep; }
            ensureTabVisible(bar);
        });
    }
    function snapshotOf(doc) {
        const node = document.createElement('div');
        node.className = 'preview-content pane-snapshot';
        renderNote(node, doc.content);
        if (doc.content.trim() && document.documentElement.dataset.codeHighlight !== 'off') {
            node.querySelectorAll('pre code').forEach(block => {
                block.innerHTML = highlightCode(block.textContent, (block.className.match(/language-([\w+-]+)/) || [])[1]);
            });
        }
        if (window.renderMath) window.renderMath(node);
        if (window.renderMermaid) window.renderMermaid(node);
        return node;
    }
    function dropTab(docId, hit) {
        saveCurrentDocument();
        const views = viewIds();
        const next = hit.edge === 'center'
            ? window.FgsPanes.move(layout, docId, hit.paneId, hit.index, views)
            : (window.FgsPanes.split(layout, docId, hit.paneId, hit.edge, views) || window.FgsPanes.move(layout, docId, hit.paneId, hit.index, views));
        if (!next || next === layout) return;
        layout = next;
        activeDocumentIndex = Math.max(0, documents.findIndex(doc => doc.id === docId));
        activePane = window.FgsPanes.leafOf(layout, docId).id;
        renderTabs();
        loadDocument(activeDocumentIndex);
        persistWorkspace();
        listChanged();
    }
    function renderTabs() {
        if (!documents.length || !window.FgsPanes) return;
        ensureLayout();
        if (!paneGrid) {
            paneGrid = document.createElement('div');
            paneGrid.className = 'pane-grid';
            editorContainer.insertBefore(paneGrid, document.querySelector('.status-bar'));
            window.FgsPanes.bindDrag(editorContainer, {
                title: id => { const doc = documents.find(item => item.id === id); return doc ? doc.title : ''; },
                tabs: paneId => { const group = window.FgsPanes.findLeaf(layout, paneId); return group ? group.tabs : []; },
                canSplit: (docId, paneId) => window.FgsPanes.canSplit(layout, docId, paneId),
                suppressClick: () => { ignoreTabClick = true; setTimeout(() => { ignoreTabClick = false; }, 0); },
                drop: dropTab,
                // A note tab dropped on Notebook LM becomes a source. Dropping it on that tab opens the notebook.
                foreignAt: (x, y, docId) => {
                    const doc = documents.find(item => item.id === docId);
                    const lm = window.FgsNotebookLM;
                    if (!doc || isView(doc) || !lm) return null;
                    const board = lm.boardAt(x, y);
                    if (board) return { board };
                    const node = document.elementFromPoint(x, y);
                    const tab = node && node.closest && node.closest('.tab-item');
                    if (!tab) return null;
                    const target = documents.find(item => item.id === Number(tab.dataset.doc));
                    if (!target || !isView(target) || !String(target.viewKey || '').startsWith('lm:') || !target.element) return null;
                    return { board: target.element, tab };
                },
                foreignShow: hit => { if (window.FgsNotebookLM) window.FgsNotebookLM.mark(hit); },
                foreignDrop: (docId, hit) => {
                    saveCurrentDocument();
                    const doc = documents.find(item => item.id === docId);
                    if (!doc || !window.FgsNotebookLM || !window.FgsNotebookLM.take(hit.board, { id: doc.id, title: doc.title, content: doc.content })) return;
                    if (!hit.tab) return;
                    const index = documents.findIndex(item => item.element === hit.board);
                    if (index >= 0) switchTab(index);
                }
            });
        }
        const documentBar = document.querySelector('.document-bar:has(.view-switch)');
        captureTabScroll();
        tabSizes.disconnect();
        window.FgsPanes.paint(paneGrid, layout, {
            activePane,
            documentBar,
            tabBar,
            editor: editorWrap,
            tools: toolsDock,
            doc: id => documents.find(item => item.id === id),
            isView,
            snapshot: snapshotOf,
            tabsLabel: t('Открытые документы'),
            sashLabel: t('Граница панелей'),
            fillTabs,
            onFocus: id => { const index = documents.findIndex(doc => doc.id === id); if (index >= 0) switchTab(index); },
            onResize: (id, ratio, save) => { layout = window.FgsPanes.setRatio(layout, id, ratio); if (save) persistWorkspace(); },
            filled: () => { window.FgsAssistant?.attach(); settleTabScroll(); tabLens.place(); }
        });
    }
    // A file from the picker or dropped on the window becomes a new tab.
    function openText(name, content) {
        saveCurrentDocument();
        activeDocumentIndex = insertNote({ id: nextDocumentId++, uid: newUid(), updatedAt: Date.now(), ver: nextVersion(), title: name, content: String(content).replace(/\r\n?/g, '\n') });
        renderTabs();
        loadDocument(activeDocumentIndex);
        persistWorkspace();
        noteChanged();
    }
    function openFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.md,.markdown,.txt,text/markdown,text/plain';
        input.hidden = true;
        document.body.append(input);
        input.addEventListener('cancel', () => input.remove(), { once: true });
        input.onchange = () => {
            const file = input.files[0];
            input.remove();
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => openText(file.name, reader.result);
            reader.onerror = () => { document.getElementById('save-status').textContent = t('Не удалось открыть файл'); };
            reader.readAsText(file);
        };
        input.click();
    }
    function saveFile() {
        if (isView(documents[activeDocumentIndex])) return;
        saveCurrentDocument();
        persistWorkspace();
        const doc = documents[activeDocumentIndex];
        const fileName = /\.(md|markdown|txt)$/i.test(doc.title) ? doc.title : `${doc.title}.md`;
        if (window.fgsPlatform && window.fgsPlatform.native) {
            window.fgsPlatform.saveText(fileName, doc.content).catch(error => {
                if (!/cancel/i.test(String(error && error.message))) document.getElementById('save-status').textContent = t('Не удалось сохранить файл');
            });
            return;
        }
        const blob = new Blob([doc.content], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    const viewSwitch = document.querySelector('.view-switch');
    const viewGlass = document.createElement('span');
    viewGlass.className = 'view-glass';
    viewGlass.setAttribute('aria-hidden', 'true');
    viewSwitch.prepend(viewGlass);
    const viewLens = createLens(viewSwitch, viewGlass, 'button[aria-pressed="true"]');
    function setView(view) {
        if (!['editor', 'live', 'split', 'preview'].includes(view)) view = 'split';
        // A phone has no room for two panes: show one at a time.
        if ((view === 'split' || view === 'live') && document.documentElement.dataset.mobile !== undefined) view = 'editor';
        // "Off" in the settings removes the live mode altogether.
        if (view === 'live' && document.documentElement.dataset.livePreview === 'off') view = 'editor';
        const position = restored && workspace.dataset.view !== view ? scrollPosition() : null;
        const from = viewLens.current();
        workspace.dataset.view = view;
        document.querySelectorAll('.view-switch button').forEach(button => button.setAttribute('aria-pressed', button.dataset.view === view));
        viewLens.place(from);
        document.querySelectorAll('[data-format]').forEach(button => { button.disabled = view === 'preview'; });
        localStorage.setItem('editorView', view);
        // Preview was skipped while hidden; rebuild when the pane becomes visible again.
        if (previewVisible() && previewStale) updatePreview();
        if (position) restoreScroll(position);
        else if (view === 'split') syncSplitScroll(activeEditor(), preview);
    }
    bindViewSwitch(viewSwitch, viewGlass, viewLens, button => {
        setView(button.dataset.view);
        if (workspace.dataset.view !== 'preview' && !window.fgsPlatform.touchShell.matches) editor.focus({ preventScroll: true });
    });
    document.querySelectorAll('[data-format]').forEach(button => {
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', () => applyFormat(button.dataset.format));
    });
    // Chromium can leave the caret behind the floating tools as the last line
    // wraps. Scroll the end padding into view only when typing at the very end.
    let revealFrame = 0;
    editor.addEventListener('input', event => {
        ++scrollRestore;
        schedulePreview();
        if (event.isTrusted && !revealFrame && !window.fgsPlatform.touchShell.matches) {
            revealFrame = requestAnimationFrame(() => {
                revealFrame = 0;
                if (document.activeElement !== editor || editor.selectionStart !== editor.textLength) return;
                const end = editor.scrollHeight - editor.clientHeight;
                if (end - editor.scrollTop > 24) editor.scrollTop = end;
            });
        }
        saveCurrentDocument();
        document.getElementById('save-status').textContent = t('Сохранение…');
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { persistWorkspace(); noteChanged(); }, 300);
    });
    ['click', 'keyup', 'select'].forEach(event => editor.addEventListener(event, updateCursor));
    // Everything a shortcut can trigger. shortcuts.js owns the key bindings and calls these.
    if (window.FgsNotebook) window.FgsNotebook.setDocument(() => documents[activeDocumentIndex] && documents[activeDocumentIndex].id);
    window.FgsActions = {
        newDocument: addNewTab,
        newWindow: () => {
            if (window.electron && window.electron.newWindow) window.electron.newWindow();
            else window.open(location.href, '_blank');
        },
        open: openFile,
        save: saveFile,
        closeTab: () => closeTab(activeDocumentIndex),
        nextTab: () => { const order = paneTabs(); if (!order.length) return; const at = Math.max(0, order.indexOf(documents[activeDocumentIndex] && documents[activeDocumentIndex].id)); switchTab(documents.findIndex(doc => doc.id === order[(at + 1) % order.length])); },
        previousTab: () => { const order = paneTabs(); if (!order.length) return; const at = Math.max(0, order.indexOf(documents[activeDocumentIndex] && documents[activeDocumentIndex].id)); switchTab(documents.findIndex(doc => doc.id === order[(at - 1 + order.length) % order.length])); },
        view: setView,
        // For plugins: the open notes.
        documents: () => { saveCurrentDocument(); return notesOnly().map(doc => ({ id: doc.id, title: doc.title, content: doc.content, active: doc.id === lastNoteId })); },
        openDocument: id => { const index = documents.findIndex(doc => doc.id === id && !isView(doc)); if (index >= 0) switchTab(index); },
        // A tab whose content is an element drawn by a plugin. Opening the same key again just brings the tab forward.
        openViewTab: ({ key, title, icon: iconName = 'file', element, onClose }) => {
            const existing = documents.findIndex(doc => isView(doc) && doc.viewKey === key);
            const handle = id => ({
                id,
                close: () => { const i = documents.findIndex(doc => doc.id === id); if (i >= 0) closeTab(i); },
                backToNote: () => { const i = documents.findIndex(doc => doc.id === lastNoteId); if (i >= 0) switchTab(i); },
                setTitle: text => { const doc = documents.find(item => item.id === id); if (doc) { doc.title = String(text); renderTabs(); } }
            });
            if (existing >= 0) { switchTab(existing); return { ...handle(documents[existing].id), created: false, element: documents[existing].element }; }
            saveCurrentDocument();
            const id = nextDocumentId++;
            documents.push({ id, title: String(title), content: '', view: true, viewKey: key, icon: iconName, element, onClose });
            viewHost.append(element);
            activeDocumentIndex = documents.length - 1;
            renderTabs();
            loadDocument(activeDocumentIndex);
            return { ...handle(id), created: true, element };
        },
        createDocument: (title, content) => {
            addNewTab();
            documents[activeDocumentIndex].title = String(title || documents[activeDocumentIndex].title);
            renderTabs();
            editor.value = String(content || '');
            editor.dispatchEvent(new Event('input', { bubbles: true }));
        },
        // For sync.js: every note and tombstone, and a merged list to adopt. Views (plugin tabs) are never synced.
        syncNotes: () => {
            saveCurrentDocument();
            return [...notesOnly().map(({ uid, title, content, updatedAt, ver }) => ({ uid, title, content, updatedAt: updatedAt || 0, ver: ver || {} })), ...removedNotes];
        },
        applySyncNotes: notes => applySyncNotes(notes),
        // For the notes list (notes.js): the open notes, pinning, closing, and the recently closed ones.
        notes: () => { saveCurrentDocument(); return notesOnly().map(doc => ({ id: doc.id, uid: doc.uid, title: doc.title, content: doc.content, updatedAt: doc.updatedAt || 0, pinned: !!doc.pinned, active: doc.id === lastNoteId })); },
        setPinned: (id, on) => { const doc = notesOnly().find(item => item.id === id); if (doc) { doc.pinned = !!on; persistWorkspace(); listChanged(); } },
        closeDocument: id => { const index = documents.findIndex(doc => doc.id === id); if (index >= 0) closeTab(index); },
        canClose: () => documents.length > 1,
        trash: () => trash.slice().reverse(),
        restoreNote: uid => {
            const item = trash.find(note => note.uid === uid);
            if (!item) return;
            saveCurrentDocument();
            // The restored note must win over the "closed" mark other devices already have, so it continues from that mark.
            const mark = removedNotes.find(note => note.uid === uid);
            trash = trash.filter(note => note.uid !== uid);
            removedNotes = removedNotes.filter(note => note.uid !== uid);
            const open = documents.findIndex(doc => doc.uid === uid);
            activeDocumentIndex = open >= 0 ? open : insertNote({ id: nextDocumentId++, uid, title: item.title, content: item.content, updatedAt: Date.now(), ver: nextVersion(mark ? mark.ver : item.ver) });
            renderTabs();
            loadDocument(activeDocumentIndex);
            persistWorkspace();
            noteChanged();
            listChanged();
        },
        forgetNote: uid => { trash = trash.filter(note => uid !== undefined && note.uid !== uid); persistWorkspace(); listChanged(); },
        canFormat: () => workspace.dataset.view !== 'preview',
        format: name => { if (window.FgsActions.canFormat() && markdownFormats[name]) applyFormat(name); }
    };

    // Adopt the merged list from sync: update notes in place, add new ones, close the ones closed elsewhere.
    // The note on screen keeps the caret and scroll; nothing here counts as a local edit.
    function applySyncNotes(notes) {
        saveCurrentDocument();
        const active = documents[activeDocumentIndex];
        let tabsChanged = false, activeChanged = false;
        const incoming = new Map(notes.map(note => [note.uid, note]));
        removedNotes = notes.filter(note => note.deleted);
        for (let i = documents.length - 1; i >= 0; i--) {
            const doc = documents[i];
            if (isView(doc)) continue;
            const next = incoming.get(doc.uid);
            if (!next) continue;
            if (next.deleted) {
                if (notesOnly().length === 1) { removedNotes = removedNotes.filter(note => note.uid !== doc.uid); continue; }   // one note always stays open
                if (window.FgsNotebook) window.FgsNotebook.forget(doc.id);
                toTrash(doc);
                documents.splice(i, 1);
                if (doc === active) activeChanged = true;
                tabsChanged = true;
                continue;
            }
            if (doc.title !== next.title) tabsChanged = true;
            if (doc.content !== next.content && doc === active) activeChanged = true;
            Object.assign(doc, { title: next.title, content: next.content, updatedAt: next.updatedAt, ver: next.ver });
        }
        const known = new Set(documents.map(doc => doc.uid));
        for (const note of notes) {
            if (note.deleted || known.has(note.uid)) continue;
            insertNote({ id: nextDocumentId++, uid: note.uid, title: note.title, content: note.content, updatedAt: note.updatedAt, ver: note.ver });
            tabsChanged = true;
        }
        const still = documents.indexOf(active);
        activeDocumentIndex = still >= 0 ? still : Math.min(activeDocumentIndex, documents.length - 1);
        if (tabsChanged) renderTabs();
        if (still < 0) loadDocument(activeDocumentIndex);
        else if (activeChanged && !isView(active)) {
            const { selectionStart, selectionEnd } = editor, top = editor.scrollTop;
            editor.value = active.content;
            editor.setSelectionRange(Math.min(selectionStart, editor.value.length), Math.min(selectionEnd, editor.value.length));
            editor.scrollTop = top;
            updatePreview();
            document.title = `${active.title} - FgSNotes`;
        } else if (tabsChanged && !isView(active)) document.title = `${active.title} - FgSNotes`;
        persistWorkspace();
    }

    // Drop a .md or .txt file anywhere on the window to open it in a new tab. A plugin that handles a drop itself
    // (it calls preventDefault) keeps it; any other dropped file is refused instead of replacing the page.
    const textFile = file => /\.(md|markdown|mdown|mkd|txt|text)$/i.test(file.name) || /^text\//.test(file.type);
    const hasFiles = event => !!(event.dataTransfer && [...event.dataTransfer.types].includes('Files'));
    let dragDepth = 0;
    const setDropping = on => {
        if (!on) { delete workspace.dataset.dropping; return; }
        editorWrap.dataset.dropLabel = t('Отпустите, чтобы открыть файл');
        workspace.dataset.dropping = '';
    };
    window.addEventListener('dragenter', event => { if (hasFiles(event) && !workspace.inert) { dragDepth++; setDropping(true); } });
    window.addEventListener('dragleave', event => { if (hasFiles(event) && --dragDepth <= 0) { dragDepth = 0; setDropping(false); } });
    window.addEventListener('dragover', event => {
        if (!hasFiles(event)) return;
        if (!event.defaultPrevented) { event.preventDefault(); event.dataTransfer.dropEffect = workspace.inert ? 'none' : 'copy'; }
    });
    window.addEventListener('drop', async event => {
        dragDepth = 0;
        setDropping(false);
        if (!hasFiles(event) || event.defaultPrevented) return;
        event.preventDefault();
        if (workspace.inert) return;
        const files = [...event.dataTransfer.files];
        const texts = files.filter(file => textFile(file) && file.size <= 10 * 1024 * 1024);
        const status = document.getElementById('save-status');
        if (!texts.length) { status.textContent = t('Открыть можно файлы .md и .txt'); return; }
        for (const file of texts) {
            try { openText(file.name, await file.text()); }
            catch { status.textContent = t('Не удалось открыть файл'); }
        }
        if (texts.length < files.length) status.textContent = t('Открыты только файлы .md и .txt');
        editor.focus();
    });

    // Tab writes an indent instead of moving the focus; Shift+Tab takes one away. On a list line, or with several lines selected,
    // whole lines move. Esc then Tab still leaves the field, so the keyboard is never trapped. (The live editor has its own Tab.)
    let tabLeaves = false;
    function shiftLines(outdent) {
        const text = editor.value;
        const size = Math.max(1, Math.min(8, parseInt(getComputedStyle(editor).tabSize, 10) || 4));
        const start = editor.selectionStart, end = editor.selectionEnd;
        const lineStart = text.lastIndexOf('\n', start - 1) + 1;
        const stop = end > start && text[end - 1] === '\n' ? end - 1 : end;
        let blockEnd = text.indexOf('\n', stop);
        if (blockEnd < 0) blockEnd = text.length;
        const onList = /^\s*(?:[-+*]|\d+[.)])\s/.test(text.slice(lineStart, blockEnd));
        const several = text.slice(start, end).includes('\n');
        const replace = (from, to, value) => {
            editor.focus();
            editor.setSelectionRange(from, to);
            const before = editor.value;
            // The editing command keeps the browser's undo history; if it reports success but changes nothing (no focus), write directly.
            if (!document.execCommand('insertText', false, value) || editor.value === before) { editor.setSelectionRange(from, to); editor.setRangeText(value, from, to, 'end'); }
        };
        if (!outdent && start === end && !onList) {
            // Up to the next tab stop, as a code editor does.
            const column = start - lineStart;
            replace(start, end, ' '.repeat(size - (column % size)));
        } else if (!(onList || several) && start === end) {
            // Shift+Tab on a plain line: remove the spaces before the caret, if any.
            const before = text.slice(lineStart, start);
            const spaces = Math.min(size, (before.match(/ +$/) || [''])[0].length || (before.endsWith('\t') ? 1 : 0));
            if (spaces) replace(start - spaces, start, '');
        } else {
            const lines = text.slice(lineStart, blockEnd).split('\n');
            let first = 0, total = 0;
            const changed = lines.map((line, index) => {
                let delta;
                if (!outdent) { delta = line.trim() ? size : 0; line = ' '.repeat(delta) + line; }
                else { const removed = line.startsWith('\t') ? 1 : Math.min(size, (line.match(/^ */) || [''])[0].length); line = line.slice(removed); delta = -removed; }
                if (index === 0) first = delta;
                total += delta;
                return line;
            });
            replace(lineStart, blockEnd, changed.join('\n'));
            editor.setSelectionRange(Math.max(lineStart, start + first), Math.max(lineStart, end + total));
        }
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    editor.addEventListener('keydown', event => {
        if (event.key === 'Escape') { tabLeaves = true; return; }
        if (event.key !== 'Tab' || event.metaKey || event.ctrlKey || event.altKey) { if (!['Shift', 'Tab'].includes(event.key)) tabLeaves = false; return; }
        if (tabLeaves) { tabLeaves = false; return; }
        event.preventDefault();
        shiftLines(event.shiftKey);
    });
    // On the way out the newest text is also written where it lands at once (see store.js). A phone app is not closed,
    // it is hidden and may be dropped later, so the same happens whenever it leaves the screen.
    const saveNow = () => { saveCurrentDocument(); persistWorkspace(); window.FgsStore.flush(); };
    window.addEventListener('beforeunload', saveNow);
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
    newTabButton.addEventListener('click', addNewTab);
    document.getElementById('new-file-button').addEventListener('click', addNewTab);
    document.getElementById('new-window-button').addEventListener('click', () => window.FgsActions.newWindow());
    document.getElementById('open-file-button').addEventListener('click', openFile);
    document.getElementById('save-file-button').addEventListener('click', saveFile);

    // The starter note is interface text. Until the person edits it, a language change rewrites it.
    let WELCOME_LINES = null;
    const welcomeIn = dict => (WELCOME_LINES || []).map(line => (dict && dict[line] != null ? dict[line] : line)).join('\n');
    const welcomeNow = () => (WELCOME_LINES || []).map(line => t(line)).join('\n');
    const isPristineWelcome = text => {
        const value = String(text || '').replace(/\r\n?/g, '\n');
        if (!value || !WELCOME_LINES) return false;
        const pack = window.FgsI18n;
        return value === welcomeIn(pack && pack.RU) || value === welcomeIn(pack && pack.EN);
    };
    function applyWelcomeLanguage() {
        if (!WELCOME_LINES) return;
        const title = t('Начните здесь.md');
        const content = welcomeNow();
        const knownTitle = titleName => titleName === 'Начните здесь.md' || titleName === (window.FgsI18n && window.FgsI18n.EN && window.FgsI18n.EN['Начните здесь.md']);
        documents.forEach(doc => {
            if (isView(doc) || !isPristineWelcome(doc.content)) return;
            if (doc.content !== content) doc.content = content;
            if (knownTitle(doc.title)) doc.title = title;
        });
        const shown = documents[activeDocumentIndex];
        const plain = text => String(text || '').replace(/\r\n?/g, '\n');
        if (shown && !isView(shown) && isPristineWelcome(editor.value) && plain(editor.value) !== content) {
            editor.value = shown.content;
            editor.setSelectionRange(0, 0);
            document.title = `${shown.title} - FgSNotes`;
        }
    }
    window.addEventListener('fgs-language', () => {
        applyWelcomeLanguage();
        updatePreview();
        renderTabs();
        updateCursor();
        const status = document.getElementById('save-status');
        if (status) status.textContent = t('Черновик сохранён');
    });
    // The saved notes come from storage a moment after the page is built (store.js); until then there are no tabs.
    function restore(text) {
        let saved = null;
        try {
            saved = text ? JSON.parse(text) : null;
            if (saved && Array.isArray(saved.documents)) {
                documents = saved.documents.filter(doc => Number.isFinite(doc.id) && typeof doc.title === 'string' && typeof doc.content === 'string');
                activeDocumentIndex = Math.max(0, Math.min(Number(saved.activeDocumentIndex) || 0, documents.length - 1));
                if (Array.isArray(saved.removed)) removedNotes = saved.removed.filter(note => note && typeof note.uid === 'string' && note.deleted);
                if (Array.isArray(saved.trash)) trash = saved.trash.filter(note => note && typeof note.uid === 'string' && typeof note.content === 'string' && Date.now() - note.closedAt < TRASH_AGE);
            }
        } catch (error) { console.error('Could not restore workspace:', error); }
        if (!documents.length) {
            // Recover all legacy drafts, including gaps left by closed tabs.
            Object.keys(localStorage).filter(key => /^editorContent_doc\d+$/.test(key)).sort((a, b) => Number(a.replace('editorContent_doc', '')) - Number(b.replace('editorContent_doc', ''))).forEach(key => {
                const id = Number(key.replace('editorContent_doc', ''));
                documents.push({ id, title: t('Документ {n}', { n: id }), content: localStorage.getItem(key) });
            });
        }
        nextDocumentId = Math.max(0, ...documents.map(doc => doc.id)) + 1;
        if (saved && saved.layout && window.FgsPanes) {
            const back = window.FgsPanes.restore(saved.layout, documents.map(doc => doc.id));
            layout = back.tree;
            activePane = back.activePane;
            const shown = documents[activeDocumentIndex];
            const home = shown && window.FgsPanes.leafOf(layout, shown.id);
            if (home) activePane = home.id;
        }
        documents.forEach(doc => { if (!doc.uid) doc.uid = newUid(); if (!doc.updatedAt) doc.updatedAt = 0; delete doc.hist; });
        WELCOME_LINES = [
                '# Хорошие идеи начинаются с заметки',
                '',
                'Пишите слева, а оформление появляется справа. Ниже то, что умеет FgSNotes, на живых примерах. Меняйте их прямо здесь.',
                '',
                '## Разметка',
                '',
                'Выделите слово и нажмите **Ctrl / ⌘ B**, получится **жирный**, а **Ctrl / ⌘ I** даст *курсив*. Ещё есть ~~зачёркнутый~~ текст, `код в строке` и [ссылки](https://github.com/ArduRadioKot/FgSNotes).',
                '',
                '- Одна вкладка, одна идея',
                '- Вложенные списки работают:',
                '  - так',
                '  - и так',
                '',
                '1. Первый шаг',
                '2. Второй шаг',
                '',
                '> Не обязательно сразу писать идеально. Важно начать.',
                '',
                '## Задачи',
                '',
                '- [x] Открыть FgSNotes',
                '- [ ] Записать первую мысль',
                '- [ ] Превратить её в план',
                '',
                '## Таблицы и код',
                '',
                '| Режим | Что делает |',
                '| --- | --- |',
                '| Редактор | Только текст |',
                '| Живой | Оформление прямо в тексте |',
                '| Рядом | Текст и предпросмотр |',
                '',
                '```js',
                'const greeting = "Привет, FgSNotes!";',
                'console.log(greeting);',
                '```',
                '',
                '## Формулы',
                '',
                'В строке: $E = mc^2$. Отдельным блоком:',
                '',
                '$$',
                '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
                '$$',
                '',
                '## Чат с ИИ',
                '',
                'Выделите абзац и нажмите **Ctrl / ⌘ J**: чат исправит ошибки, сократит, переведёт или продолжит текст. Он работает на вашем компьютере через Ollama, заметки никуда не уходят. Попробуйте на этой строке: *этот тект написан с ашибками*.',
                '',
                '## Сочетания клавиш',
                '',
                '**Ctrl / ⌘ F**: поиск по заметке  ',
                '**Ctrl / ⌘ N**: новая вкладка  ',
                '**Ctrl / ⌘ S**: сохранить файл  ',
                '**Ctrl / ⌘ J**: чат с ИИ',
                '',
                'Черновики открытых вкладок сохраняются на этом устройстве автоматически.'
        ];
        if (!documents.length) {
            const intro = welcomeNow();
            // The same uid on every device, so the welcome note does not multiply when they sync.
            documents.push({ id: nextDocumentId++, uid: 'welcome-' + ((window.FgsI18n && window.FgsI18n.language) || 'ru'), updatedAt: 0, title: t('Начните здесь.md'), content: intro });
        }
        lastNoteId = documents[activeDocumentIndex].id;
        editor.value = documents[activeDocumentIndex].content;
        applyWelcomeLanguage();
        renderTabs();
        editor.setSelectionRange(0, 0);
        editor.scrollTop = 0;
        document.title = `${documents[activeDocumentIndex].title} - FgSNotes`;
        setView(localStorage.getItem('editorView') || 'split');
        // Preview, highlighting and math wait a tick so the window can paint before the heavy first render.
        setTimeout(() => {
            preview.scrollTop = 0;
            updatePreview();
        }, 0);
        restored = true;
        window.FgsStore.markRestored();
        listChanged();
    }
    window.FgsStore.load().then(restore);
});
function applyFormat(name) {
    const spec = markdownFormats[name];
    if (!spec) return;
    const copy = spec.slice();
    copy[2] = t(copy[2]);
    window.insertMarkdown(...copy);
}
