const defaultSettings = {
    'language': '',
    'theme': 'dark',
    'font-size': 'medium',
    'font-family': 'mono',
    'line-height': '1.6',
    'liquid-glass': 'regular',
    'glass-quality': 'auto',
    'live-preview': 'auto',
    'accent': 'default',
    'glass-window-transparency': '30',
    'tab-size': '4',
    'word-wrap': 'on',
    'format-tools': null,
    'toolbar-size': 'medium',
    'toolbar-spacing': 'regular',
    'sidebar-tools': null,
    'quick-actions': ['continue', 'fix', 'summary'],
    'quick-actions-order': null,
    'format-tools-order': null,
    'sidebar-tools-order': null,
    'preview-theme': 'default',
    'math-support': 'on',
    'table-of-contents': 'on',
    'todo-list': 'on',
    'code-highlight': 'on',
    'external-theme': '',
    'ai-enabled': 'on',
    'shortcuts': '',
    'ai-thinking': 'on',
    'ai-provider': 'ollama',
    'ai-url': 'http://localhost:11434',
    'ai-model': '',
    'ai-url-lmstudio': 'http://localhost:1234/v1',
    'ai-url-custom': '',
    'ai-model-lmstudio': '',
    'ai-model-openai': '',
    'ai-model-anthropic': '',
    'ai-model-gemini': '',
    'ai-model-openrouter': '',
    'ai-model-groq': '',
    'ai-model-custom': '',
    'ai-model-claude-code': '',
    'ai-model-codex': ''
};

async function loadSettings() {
    if (window.electron) {
        try {
            const config = await window.electron.loadConfig();
            return { ...defaultSettings, ...config };
        } catch (error) {
            console.error('Error loading config from main process:', error);
            return { ...defaultSettings, ...window.electron.bootConfig };
        }
    } else {
        try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem('fgsnotes.settings')) }; }
        catch { return { ...defaultSettings }; }
    }
}

function saveSettings(settings) {
    if (window.electron) {
        window.electron.saveConfig(settings);
    } else {
        localStorage.setItem('fgsnotes.settings', JSON.stringify(settings));
    }
}

// Themes added by hand (a .css file picked on the device) are kept as text, so they work without the desktop themes folder.
const customThemesKey = 'fgsnotes.customThemes';
function loadCustomThemes() {
    try { return Object.assign(Object.create(null), JSON.parse(localStorage.getItem(customThemesKey))); }
    catch { return Object.create(null); }
}
function saveCustomThemes(themes) {
    try { localStorage.setItem(customThemesKey, JSON.stringify(themes)); return true; }
    catch { return false; }
}

// The catalogue uses color-scheme. Older themes only set --bg-color and --card-bg.
function customThemeScheme(root, fallback) {
    const style = getComputedStyle(root);
    const background = style.getPropertyValue('--bg-color').trim();
    if (background && background !== style.getPropertyValue('--window-bg').trim()) {
        root.style.setProperty('--window-bg', background);
        root.style.setProperty('--syn-mark', 'var(--text-muted)');
        root.dataset.legacyTheme = '';
    }
    if (['light', 'dark'].includes(style.colorScheme)) return style.colorScheme;
    const card = style.getPropertyValue('--card-bg').trim();
    let scheme = fallback;
    // Normalise short hex, rgb() and named colours without parsing CSS by hand.
    if (CSS.supports('color', card)) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = card;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        scheme = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55 ? 'light' : 'dark';
    }
    root.style.colorScheme = scheme;
    return scheme;
}

function applyPalette(settings, custom) {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    if (root.hasAttribute('data-legacy-theme')) {
        root.style.removeProperty('--window-bg');
        root.style.removeProperty('--syn-mark');
        delete root.dataset.legacyTheme;
    }
    root.style.removeProperty('color-scheme');
    root.toggleAttribute('data-custom-theme', custom);
    const base = ['dark', 'light', 'legacy-dark', 'legacy-light'].includes(settings.theme) ? settings.theme : 'dark';
    const fallback = base.endsWith('light') ? 'light' : 'dark';
    // Sparse CSS files inherit the chosen base, never the previous file's mode.
    if (custom && root.dataset.theme !== fallback) root.dataset.theme = fallback;
    // Match native vibrancy, glass controls, diagrams and syntax defaults to the actual palette.
    root.dataset.theme = custom ? customThemeScheme(root, fallback) : base;
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--window-bg').trim();
    localStorage.setItem('theme', root.dataset.theme);
    applyAccent(settings.accent, root.dataset.theme);
    window.electron?.setNativeTheme?.(root.dataset.theme);
}

// Accent colour picked by the person: overrides the theme's accent and the tokens derived from it.
function applyAccent(value, theme) {
    const root = document.documentElement;
    ['--accent-color', '--accent-text', '--link-color', '--selection'].forEach(name => root.style.removeProperty(name));
    // The "from theme" swatch shows whatever accent the current theme defines.
    root.style.setProperty('--accent-base', getComputedStyle(root).getPropertyValue('--accent-color').trim());
    if (!/^#[0-9a-f]{6}$/i.test(String(value))) return;
    const rgb = [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16));
    const mix = (target, amount) => '#' + rgb.map((channel, i) => Math.round(channel * (1 - amount) + target * amount).toString(16).padStart(2, '0')).join('');
    const luminance = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    root.style.setProperty('--accent-color', value);
    root.style.setProperty('--accent-text', luminance > 0.6 ? '#111111' : '#ffffff');
    const light = String(theme).endsWith('light');
    root.style.setProperty('--link-color', light ? mix(0, 0.25) : mix(255, 0.3));
    root.style.setProperty('--selection', value + (light ? '40' : '59'));
}

// A drawing tab takes the note panes out of the DOM until the note is shown again.
const notePanes = { editor: document.getElementById('markdown-editor'), preview: document.getElementById('preview') };
function applySettings(settings) {
    const { editor, preview } = notePanes;
    const fontSizeMap = {
        small: '13px',
        medium: '14px',
        large: '16px'
    };
    
    const fontFamilyMap = {
        system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        mono: 'var(--mono-font)',
        serif: 'Georgia, "Times New Roman", serif',
        sans: 'Arial, Helvetica, sans-serif'
    };
    
    const fontSize = fontSizeMap[settings['font-size']] || fontSizeMap.medium;
    const fontFamily = fontFamilyMap[settings['font-family']] || fontFamilyMap.mono;
    const lineHeight = settings['line-height'] || '1.6';
    
    
    editor.style.cssText = `
        font-size: ${fontSize};
        font-family: ${fontFamily};
        line-height: ${lineHeight};
        tab-size: ${settings['tab-size']};
        white-space: ${settings['word-wrap'] === 'on' ? 'pre-wrap' : 'pre'};
    `;
    
    preview.style.cssText = `
        font-size: ${fontSize};
        font-family: var(--ui-font);
        line-height: ${lineHeight};
    `;
    
    const previewThemes = {
        default: '',
        github: 'preview-theme-github',
        dark: 'preview-theme-dark'
    };
    
    preview.className = 'preview-content ' + (previewThemes[settings['preview-theme']] || '');

    // The assistant needs the desktop app (it talks to Ollama through the main process).
    const aiAvailable = !!(window.electron && window.electron.aiChat) || !!window.FgsAiWeb;
    document.documentElement.dataset.aiAvailable = aiAvailable ? 'on' : 'off';
    document.documentElement.dataset.ai = aiAvailable && settings['ai-enabled'] === 'on' ? 'on' : 'off';
    if (window.FgsI18n) {
        const chosen = settings.language === 'en' || settings.language === 'ru' ? settings.language : window.FgsI18n.language;
        if (settings.language !== chosen) settings.language = chosen;
        if (window.FgsI18n.language !== chosen) window.FgsI18n.setLanguage(chosen);
    }
    window.dispatchEvent(new CustomEvent('fgs-settings', { detail: settings }));

    // Formulas are typeset by math.js (KaTeX); this flag turns it on and off.
    document.documentElement.dataset.math = settings['math-support'] === 'on' ? 'on' : 'off';
    if (window.renderMath) window.renderMath(preview);
    if (window.renderMermaid) window.renderMermaid(preview);
    document.documentElement.dataset.toc = settings['table-of-contents'] === 'off' ? 'off' : 'on';
    const tasks = settings['todo-list'] === 'off' ? 'off' : 'on';
    if (document.documentElement.dataset.tasks !== tasks) {
        document.documentElement.dataset.tasks = tasks;
        preview.querySelectorAll('.todo-item input[type="checkbox"]').forEach((box, index) => {
            box.disabled = tasks === 'off';
            if (tasks === 'on') box.dataset.task = String(index); else delete box.dataset.task;
        });
    }

    document.documentElement.dataset.livePreview = ['auto', 'on', 'off'].includes(settings['live-preview']) ? settings['live-preview'] : 'auto';
    // Highlighting is built in (highlight.js module); editor.js reacts to this flag.
    document.documentElement.dataset.codeHighlight = settings['code-highlight'] === 'on' ? 'on' : 'off';

    editor.wrap = settings['word-wrap'] === 'on' ? 'soft' : 'off';

    applyGlass(settings);
}

// A plugin tab temporarily detaches the toolbar. Keep its material in sync even then.
const formattingLens = document.querySelector('.tool-lens');

// Keep hidden tools in their chosen slots. Unrecognised IDs are harmless and
// tools introduced in a later release follow the saved list in factory order.
function orderedTools(items, order) {
    if (!Array.isArray(order)) return items;
    const byId = new Map(items.map(item => [item.id, item]));
    return [...new Set([...order, ...byId.keys()])].map(id => byId.get(id)).filter(Boolean);
}

function bindToolOrder(group, announce) {
    const rows = () => [...group.children];
    const scroller = group.closest('.settings-main-body');
    let picked, dragging = false, skipClick = false;
    function pick(row) {
        picked?.querySelector('.tool-grip').setAttribute('aria-pressed', 'false');
        picked = row;
        picked?.querySelector('.tool-grip').setAttribute('aria-pressed', 'true');
        if (row) announce.textContent = t('Выберите новое место для кнопки.');
    }
    function place(row, index) {
        const order = rows();
        const start = order.indexOf(row);
        pick(null);
        if (index === start || index < 0 || index >= order.length) return;
        order.splice(start, 1);
        order.splice(index, 0, row);
        window.FgsSettings.update({ [group.dataset.tools + '-order']: order.map(item => item.querySelector('input').value) });
        const handle = row.querySelector('.tool-grip');
        handle.focus({ preventScroll: true });
        handle.scrollIntoView({ block: 'nearest' });
        announce.textContent = t('«{name}», позиция {index} из {total}', {
            name: row.querySelector('span').textContent, index: index + 1, total: order.length
        });
    }
    // Click a handle, then the destination, as an alternative to dragging.
    group.addEventListener('click', event => {
        if (skipClick && event.detail) { event.preventDefault(); return; }
        const row = event.target.closest('.tool-option');
        if (!row) return;
        if (picked) {
            event.preventDefault();
            place(picked, rows().indexOf(row));
        } else if (event.target.closest('.tool-grip')) pick(row);
    });
    group.addEventListener('keydown', event => {
        if (event.key === 'Escape' && picked) {
            event.stopPropagation();
            pick(null);
            return;
        }
        if (dragging || !event.target.matches('.tool-grip')) return;
        const list = rows();
        const row = event.target.closest('.tool-option');
        const i = list.indexOf(row);
        const columns = list.filter(item => item.offsetTop === list[0].offsetTop).length;
        const next = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - columns, ArrowDown: i + columns, Home: 0, End: list.length - 1 };
        if (!Object.hasOwn(next, event.key)) return;
        event.preventDefault();
        place(row, next[event.key]);
    });
    document.addEventListener('pointerdown', event => {
        if (picked && !group.contains(event.target)) pick(null);
    }, true);
    group.addEventListener('focusout', event => {
        if (picked && event.relatedTarget && !group.contains(event.relatedTarget)) pick(null);
    });

    group.addEventListener('pointerdown', event => {
        skipClick = false;
        // A mouse can also drag the label. On touch, leave it for scrolling.
        const handle = event.target.closest(event.pointerType === 'mouse' ? '.tool-grip, label' : '.tool-grip');
        if (!handle || event.target.matches('input') || event.button !== 0 || !event.isPrimary || dragging) return;
        const { pointerId, clientX, clientY } = event;
        const list = rows();
        const row = handle.parentElement;
        const start = list.indexOf(row);
        const boxes = list.map(item => item.getBoundingClientRect());
        const origin = boxes[start], viewport = scroller.getBoundingClientRect(), scroll = scroller.scrollTop;
        const first = boxes[0], last = boxes.at(-1), right = Math.max(...boxes.map(box => box.right));
        const minScroll = scroll + Math.min(0, first.top - viewport.top - 8);
        const maxScroll = scroll + Math.max(0, last.bottom - viewport.bottom + 8);
        const listeners = new AbortController();
        const options = { signal: listeners.signal };
        let frame, x = clientX, y = clientY, target = start;
        handle.setPointerCapture(pointerId);

        // Keep the grab point under the pointer. The other rows slide out of
        // the way without reparenting the captured handle until release.
        function paint() {
            cancelAnimationFrame(frame);
            const edge = 36;
            const travel = Math.max(0, y - viewport.bottom + edge) - Math.max(0, viewport.top + edge - y);
            const top = scroller.scrollTop;
            const step = Math.max(-12, Math.min(12, travel / 3));
            if (step) scroller.scrollTop = Math.max(minScroll, Math.min(maxScroll, top + step));
            const dy = scroller.scrollTop - scroll;
            if (scroller.scrollTop !== top) frame = requestAnimationFrame(paint);
            const dx = Math.min(right - origin.right, Math.max(first.left - origin.left, x - clientX));
            const ty = Math.min(last.bottom - origin.bottom, Math.max(first.top - origin.top, y - clientY + dy));
            row.style.transform = `translate(${dx}px,${ty}px)`;
            let distance = Infinity, nearest = start;
            boxes.forEach((box, i) => {
                const d = Math.hypot(x - box.left - box.width / 2, y + dy - box.top - box.height / 2);
                if (d < distance) { distance = d; nearest = i; }
            });
            if (target === nearest) return;
            target = nearest;
            list.forEach((item, i) => {
                if (i === start) return;
                const slot = i < start && i >= target ? i + 1 : i > start && i <= target ? i - 1 : i;
                item.style.transform = `translate(${boxes[slot].left - boxes[i].left}px,${boxes[slot].top - boxes[i].top}px)`;
            });
        }
        function finish(save) {
            listeners.abort();
            cancelAnimationFrame(frame);
            if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
            if (!save) skipClick = true;
            if (!dragging) return;
            dragging = false;
            const from = row.getBoundingClientRect();
            group.classList.remove('is-sorting');
            row.classList.remove('is-moving');
            list.forEach(item => item.style.removeProperty('transform'));
            if (save) place(row, target);
            if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
                const to = row.getBoundingClientRect();
                row.animate([{ transform: `translate(${from.left - to.left}px,${from.top - to.top}px)` }, { transform: 'none' }],
                    { duration: 160, easing: 'cubic-bezier(.2, 0, 0, 1)' });
            }
        }
        handle.addEventListener('pointermove', move => {
            if (move.pointerId !== pointerId) return;
            x = move.clientX;
            y = move.clientY;
            if (!dragging) {
                if (Math.hypot(x - clientX, y - clientY) < 4) return;
                pick(null);
                skipClick = dragging = true;
                group.classList.add('is-sorting');
                row.classList.add('is-moving');
            }
            paint();
        }, options);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            handle.addEventListener(type, e => {
                if (e.pointerId === pointerId) finish(type === 'pointerup');
            }, options);
        }
        window.addEventListener('blur', () => finish(false), options);
        window.addEventListener('resize', () => finish(false), options);
        window.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            finish(false);
        }, { ...options, capture: true });
    });
}

// Keep the actual toolbar buttons as the source for labels, icons and keyboard
// shortcuts. A null preference follows the built-in set, [] hides the whole set.
function bindToolPreferences() {
    const format = [...formattingLens.querySelectorAll('[data-format]')];
    const sidebar = [...document.querySelectorAll('.sidebar-toolbar > div > button[data-icon]:not(#settings-button)')];
    const describe = button => ({ id: button.dataset.format || button.id, icon: button.dataset.icon, button, slot: button.parentElement });
    const announce = document.createElement('span');
    announce.className = 'tool-announcement';
    announce.setAttribute('role', 'status');
    document.querySelector('[data-settings-panel="tools"]').append(announce);
    const groups = {
        'quick-actions': window.FgsAi?.quickActions.map(action => ({ ...action })) || [],
        'format-tools': format.map(describe),
        'sidebar-tools': sidebar.map(describe)
    };
    for (const [key, items] of Object.entries(groups)) {
        const group = document.querySelector(`[data-tools="${key}"]`);
        if (!items.length) {
            group.hidden = group.previousElementSibling.hidden = true;
            continue;
        }
        for (const item of items) {
            item.row = document.createElement('div');
            item.row.className = 'tool-option';
            item.row.innerHTML = `<label><input type="checkbox">${icon(item.icon)}<span></span></label>
                <button type="button" class="tool-grip" aria-pressed="false" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End"></button>`;
            item.input = item.row.querySelector('input');
            item.input.value = item.id;
            item.caption = item.row.querySelector('span');
            item.grip = item.row.querySelector('.tool-grip');
            group.append(item.row);
        }
        bindToolOrder(group, announce);
        group.addEventListener('change', () => {
            const selected = [...group.querySelectorAll('input:checked')].map(input => input.value);
            window.FgsSettings.update({ [key]: selected });
        });
    }
    function translate() {
        for (const items of Object.values(groups)) {
            for (const item of items) {
                item.caption.textContent = item.button?.getAttribute('aria-label') || t(item.label);
                item.grip.setAttribute('aria-label', t('Переместить «{name}»', { name: item.caption.textContent }));
                item.grip.title = t('Перетащите, нажмите или используйте стрелки');
            }
        }
    }
    translate();
    window.addEventListener('fgs-language', translate);
    window.addEventListener('fgs-settings', ({ detail }) => {
        for (const [key, items] of Object.entries(groups)) {
            const enabled = Array.isArray(detail[key]) ? detail[key] : defaultSettings[key];
            const group = document.querySelector(`[data-tools="${key}"]`);
            const ordered = orderedTools(items, detail[key + '-order']);
            if (ordered.some((item, i) => group.children[i] !== item.row)) {
                group.replaceChildren(...ordered.map(item => item.row));
                // Use existing positions so separators, plugin controls and the
                // permanent Settings button stay in place across group boundaries.
                ordered.forEach(({ button }, index) => {
                    if (!button) return;
                    const slot = items[index].slot;
                    slot.insertBefore(button, slot.querySelector('.sidebar-plugin-buttons, #settings-button'));
                });
            }
            for (const item of items) {
                item.input.checked = !enabled || enabled.includes(item.id);
                if (item.button) item.button.hidden = !item.input.checked;
            }
        }
        for (const group of formattingLens.querySelectorAll('.tool-group')) {
            group.hidden = !group.querySelector('button:not([hidden])');
        }
        formattingLens.closest('.tools-dock').hidden = format.every(button => button.hidden);
    });
    document.getElementById('restore-tools').addEventListener('click', () => {
        const keys = [...Object.keys(groups).flatMap(key => [key, key + '-order']), 'toolbar-size', 'toolbar-spacing'];
        window.FgsSettings.update(Object.fromEntries(keys.map(key => [key, defaultSettings[key]])));
    });
}
// Use the same dimensions and group separators in the sample and in the editor.
// Read the (possibly detached) strip only after the tool order has been applied.
function bindToolbarAppearance() {
    const preview = document.querySelector('.toolbar-preview');
    const groups = document.querySelectorAll('.tool-segments[data-setting]');
    for (const group of groups) {
        group.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (button) window.FgsSettings.update({ [group.dataset.setting]: button.value });
        });
    }
    window.addEventListener('fgs-settings', ({ detail }) => {
        for (const group of groups) {
            const key = group.dataset.setting;
            const options = [...group.querySelectorAll('button')];
            const selected = options.find(b => b.value === detail[key])?.value || defaultSettings[key];
            document.documentElement.setAttribute('data-' + key, selected);
            for (const b of options) b.setAttribute('aria-pressed', String(b.value === selected));
        }
        const samples = [];
        for (const section of formattingLens.querySelectorAll('.tool-group:not([hidden])')) {
            const sample = document.createElement('span');
            sample.className = 'toolbar-sample-group';
            for (const tool of section.querySelectorAll('[data-format]:not([hidden])')) {
                const item = document.createElement('span');
                item.className = 'toolbar-sample-item';
                item.classList.toggle('is-bold', tool.dataset.format === 'bold');
                item.innerHTML = icon(tool.dataset.icon);
                sample.append(item);
            }
            samples.push(sample);
        }
        preview.replaceChildren(...samples);
        preview.hidden = !samples.length;
        preview.nextElementSibling.hidden = !!samples.length;
    });
}

const solidSurfaces = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
const glassToggle = document.getElementById('glass-enabled');
const glassDisclosure = document.getElementById('glass-disclosure');
const glassDetails = document.getElementById('glass-details');
function expandGlassDetails(expanded) {
    glassDetails.hidden = !expanded;
    glassDisclosure.setAttribute('aria-expanded', String(expanded));
}
function glassPreset(value) {
    // Both the current selection and the last enabled material can come from older versions.
    const legacy = { medium: 'regular', strong: 'frosted', dark: 'regular', subtle: 'regular', vivid: 'regular', clear: 'ultraClear' };
    const name = legacy[value] || value;
    return window.LiquidGlass && Object.hasOwn(window.LiquidGlass.presets, name) ? name : 'off';
}
// The dock is created lazily and moves out of the DOM when the window widens.
// Retain the mounted nodes so their filters can be released even after removal.
const mobileGlass = new Set();
function syncMobileGlass() {
    const glass = window.LiquidGlass;
    if (!glass) return;
    const { glassScope, liquidGlass } = document.documentElement.dataset;
    const active = glassScope === 'controls' && liquidGlass !== 'off';
    const hosts = active ? document.querySelectorAll('.m-pill, .m-view, .m-icon, .settings-main-header .close-modal') : [];
    for (const host of mobileGlass) {
        if (active && host.isConnected) continue;
        glass.destroy(host);
        mobileGlass.delete(host);
    }
    for (const host of hosts) {
        if (mobileGlass.has(host)) continue;
        glass.attach(host, {
            overrides: { refraction: .36, displacement: 9, edgeWidth: 7, specular: .32,
                highlight: .14, press: 0, distortionAnimation: 0 }
        });
        mobileGlass.add(host);
    }
}
document.addEventListener('fgs-mobile-controls', syncMobileGlass);

function applyGlass(settings) {
    const root = document.documentElement;
    const glass = window.LiquidGlass;
    const requested = glassPreset(settings['liquid-glass']);
    const mobile = window.fgsPlatform.touchShell.matches;
    const scope = mobile ? 'controls' : 'window';
    const available = !!glass && !solidSurfaces.matches;
    const enabled = available && requested !== 'off';
    const preset = enabled ? requested : 'off';
    const quality = settings['glass-quality'] || 'auto';
    const value = Number(settings['glass-window-transparency']);
    const transparency = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 30;
    root.style.setProperty('--sg-opacity', mobile ? '1' : String(1 - 0.6 * transparency / 100));
    glassToggle.checked = enabled;
    glassToggle.disabled = !available;
    glassDisclosure.disabled = !enabled;
    if (!enabled) expandGlassDetails(false);
    document.getElementById('glass-restricted').hidden = !solidSurfaces.matches;
    document.querySelector('#glass-description > span:first-child').hidden = solidSurfaces.matches;
    document.getElementById('liquid-glass').value = requested;
    document.getElementById('liquid-glass').disabled = !enabled;
    document.getElementById('glass-quality').value = quality;
    const slider = document.getElementById('glass-window-transparency');
    slider.value = transparency;
    slider.setAttribute('aria-valuetext', transparency + '%');
    document.getElementById('glass-transparency-value').value = transparency + '%';
    slider.closest('.setting-item').hidden = mobile;
    slider.disabled = mobile || !enabled;
    document.getElementById('glass-quality').disabled = !enabled;
    // A transparency change only needs a new tint. Keep the existing refraction maps.
    if (root.dataset.glassScope === scope && root.dataset.liquidGlass === preset &&
        (!enabled || glass.getState().quality === quality)) return;
    root.dataset.glassScope = scope;
    root.dataset.liquidGlass = preset;
    if (!glass) return;
    if (mobile || !enabled) glass.detachAll('[data-glass="dialog"]');
    if (enabled) glass.configure({ preset, quality }, { persist: false });
    syncMobileGlass();
    if (!enabled) {
        glass.destroy(formattingLens);
        return;
    }
    glass.attach(formattingLens);
    if (mobile) return;
    glass.attachAll('[data-glass="dialog"]', {
        // Only move the edge reflection. The fields and their backdrop stay still.
        overrides: { refraction: 0.4, displacement: 16, edgeWidth: 14, blur: 22, highlight: 0,
            dispersion: 0, specular: 0.48, press: 0, distortionAnimation: 0 }
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    const settingsModal = document.getElementById('settings-modal');
    window.FgsGlassControls?.bindSettings(settingsModal);
    const settingsButton = document.getElementById('settings-button');
    const closeModal = document.querySelector('.close-modal');
    const resetSettingsButton = document.getElementById('reset-settings');
    const panelTitle = document.getElementById('settings-panel-title');
    const navItems = [...document.querySelectorAll('.settings-nav-item')];
    const SECTION_ICONS = { appearance: 'palette', editor: 'edit', tools: 'sliders', preview: 'eye', plugins: 'extensions', sync: 'refresh', mcp: 'link', shortcuts: 'keyboard', ai: 'sparkles', about: 'info' };
    navItems.forEach(item => { if (!item.querySelector('.icon')) item.insertAdjacentHTML('afterbegin', icon(SECTION_ICONS[item.dataset.settingsSection] || 'settings')); });
    resetSettingsButton.insertAdjacentHTML('afterbegin', icon('history'));
    // The section list is a tablist: arrow keys, Home and End move between sections and open them.
    document.querySelector('#settings-modal .settings-nav-list').addEventListener('keydown', event => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step && event.key !== 'Home' && event.key !== 'End') return;
        const shown = navItems.filter(item => item.offsetParent !== null);
        const at = shown.indexOf(document.activeElement);
        if (at < 0) return;
        event.preventDefault();
        const next = event.key === 'Home' ? shown[0] : event.key === 'End' ? shown.at(-1) : shown[(at + step + shown.length) % shown.length];
        next.click();
        next.focus();
    });
    const panels = [...document.querySelectorAll('.settings-panel')];

    // Wide windows show the actual palette of each option. The compact picker
    // and the quick theme menu use the same select and change handler.
    const themeSelect = document.getElementById('theme');
    const themeChoices = settingsModal.querySelector('.theme-choices');
    const previews = [...themeSelect.options].map(option => {
        const label = document.createElement('label');
        label.innerHTML = `
            <input type="radio" name="theme-choice">
            <svg viewBox="0 0 96 54" aria-hidden="true" focusable="false">
                <rect width="96" height="54" fill="var(--window-bg)"/>
                <rect x="4" y="6" width="9" height="42" rx="4.5" fill="var(--border-color)"/>
                <circle cx="8.5" cy="12" r="2.5" fill="var(--accent-color)"/>
                <path d="M8.5 20v.1m0 7v.1m0 7v.1m0 7v.1" stroke="var(--text-muted)" stroke-linecap="round" stroke-width="3"/>
                <rect x="17" y="6" width="75" height="42" rx="5" fill="var(--editor-bg)"/>
                <g stroke-linecap="round">
                    <path d="M25 15h31" stroke="var(--syn-heading)" stroke-width="4"/>
                    <path d="M25 24h59m-59 6h37m-37 9h43" stroke="var(--text-muted)" opacity=".6" stroke-width="2.5"/>
                    <path d="M69 30h12" stroke="var(--syn-number)" stroke-width="2.5"/>
                </g>
            </svg>
            <span data-i18n-skip></span>`;
        const input = label.querySelector('input');
        input.value = option.value;
        // Catalogue themes target [data-theme] as well as :root.
        label.querySelector('svg').dataset.themePreview = option.value;
        themeChoices.append(label);
        return { input, option, caption: label.querySelector('span') };
    });
    themeChoices.addEventListener('change', event => {
        themeSelect.value = event.target.value;
        themeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    let currentSettings;
    const externalThemeSelect = document.getElementById('external-theme');
    const addThemeButton = document.getElementById('add-theme');
    const removeThemeButton = document.getElementById('remove-theme');
    const themeInfo = externalThemeSelect.closest('.setting-item').querySelector('.setting-info');
    const themeError = document.createElement('div');
    themeError.className = 'setting-desc';
    themeError.setAttribute('role', 'status');
    themeError.hidden = true;
    themeInfo.append(themeError);
    function showThemeError(message) {
        themeError.textContent = t(message);
        themeError.hidden = false;
    }

    // Keep the compact selector and the four desktop swatches mutually exclusive
    // with an imported theme. Selecting the previous built-in palette must work too.
    const customOption = new Option('', '');
    customOption.disabled = customOption.hidden = true;
    customOption.dataset.i18nSkip = '';
    themeSelect.append(customOption);
    function syncThemeControls() {
        const external = currentSettings['external-theme'] || '';
        themeSelect.value = external ? '' : currentSettings.theme;
        for (const { input, option } of previews) input.checked = option.selected;
        externalThemeSelect.value = external;
        removeThemeButton.hidden = !external.startsWith('custom:');
    }

    let activeSheet, pendingSheet, selectedTheme;
    function activateSheet(sheet) {
        activeSheet?.remove();
        activeSheet = sheet;
        if (sheet && !sheet.isConnected) document.head.append(sheet);
        applyPalette(currentSettings, !!sheet);
    }
    function themeUnavailable() {
        pendingSheet?.remove();
        pendingSheet = null;
        currentSettings['external-theme'] = '';
        selectedTheme = currentSettings.theme;
        activateSheet(null);
        syncThemeControls();
        saveSettings(currentSettings);
        showThemeError('Не удалось открыть тему. Проверьте CSS-файл.');
    }
    async function loadFolderTheme(file) {
        const link = document.createElement('link');
        pendingSheet = link;
        try {
            if (!/^[^/\\]+\.css$/i.test(file)) throw new Error('Invalid theme name');
            const directory = await window.electron.getThemesPath();
            if (pendingSheet !== link) return;
            const url = new URL('file:///');
            url.pathname = directory.replaceAll('%', '%25') + '/' + encodeURIComponent(file);
            link.rel = 'stylesheet';
            link.onload = () => {
                if (pendingSheet !== link) return;
                pendingSheet = null;
                link.id = 'external-theme-link';
                activateSheet(link);
            };
            link.onerror = () => { if (pendingSheet === link) themeUnavailable(); };
            link.href = url.href;
            document.head.append(link);
        } catch { if (pendingSheet === link) themeUnavailable(); }
    }
    window.addEventListener('fgs-settings', () => {
        syncThemeControls();
        const external = currentSettings['external-theme'];
        const choice = external || currentSettings.theme;
        if (selectedTheme === choice) {
            applyAccent(currentSettings.accent, document.documentElement.dataset.theme);
            return;
        }
        selectedTheme = choice;
        pendingSheet?.remove();
        pendingSheet = null;
        themeError.hidden = true;
        if (!external) return activateSheet(null);
        if (!external.startsWith('custom:')) return loadFolderTheme(external);
        const css = loadCustomThemes()[external.slice(7)];
        if (!css) return themeUnavailable();
        const style = document.createElement('style');
        style.id = 'external-theme-style';
        style.textContent = css;
        activateSheet(style);
    });

    function readControlValue(element) {
        if (!element) return undefined;
        if (element.type === 'checkbox') {
            return element.checked ? 'on' : 'off';
        }
        return element.value;
    }

    function writeControlValue(element, value) {
        if (!element) return;
        if (element.type === 'checkbox') {
            element.checked = value === 'on';
            return;
        }
        element.value = value;
    }

    function syncAccentControls(settings) {
        const value = String(settings['accent'] || 'default').toLowerCase();
        const picker = document.querySelector('.accent-picker');
        if (!picker) return;
        const known = [...picker.querySelectorAll('.accent-swatch')].some(swatch => swatch.dataset.accent === value);
        picker.querySelectorAll('.accent-swatch').forEach(swatch => {
            const active = swatch.dataset.accent === value;
            swatch.classList.toggle('is-active', active);
            swatch.setAttribute('aria-checked', String(active));
        });
        const custom = picker.querySelector('.accent-custom');
        custom.classList.toggle('is-active', /^#[0-9a-f]{6}$/.test(value) && !known);
        if (/^#[0-9a-f]{6}$/.test(value)) custom.querySelector('input').value = value;
    }
    function syncControlsFromSettings(settings) {
        syncAccentControls(settings);
        Object.keys(defaultSettings).forEach(key => {
            if (['liquid-glass', 'theme', 'external-theme'].includes(key)) return;
            writeControlValue(document.getElementById(key), settings[key]);
        });
    }

    const settingsBody = settingsModal.querySelector('.settings-main-body');
    const back = document.getElementById('settings-back');
    const forward = document.getElementById('settings-forward');
    const visits = [];
    let visit = -1;
    function navigate(step) {
        const next = visits[visit + step];
        if (!next) return;
        visits[visit].top = settingsBody.scrollTop;
        visit += step;
        // Go through the tab so sections with their own refresh handlers run too.
        next.item.click();
        settingsBody.scrollTop = next.top;
    }
    back.addEventListener('click', () => navigate(-1));
    forward.addEventListener('click', () => navigate(1));

    function showSettingsSection(sectionId) {
        const activeNav = navItems.find(item => item.dataset.settingsSection === sectionId) || navItems[0];
        const targetId = activeNav.dataset.settingsSection;
        if (visits[visit]?.item !== activeNav) {
            if (visit >= 0) visits[visit].top = settingsBody.scrollTop;
            visits.splice(++visit, Infinity, { item: activeNav, top: 0 });
        }
        back.disabled = visit <= 0;
        forward.disabled = visit === visits.length - 1;

        navItems.forEach(item => {
            const isActive = item === activeNav;
            item.classList.toggle('is-active', isActive);
            item.setAttribute('aria-selected', String(isActive));
            item.tabIndex = isActive ? 0 : -1;          // one stop in the tab order; arrows move inside the list
        });

        panels.forEach(panel => {
            const isActive = panel.dataset.settingsPanel === targetId;
            panel.classList.toggle('is-active', isActive);
            panel.hidden = !isActive;
        });

        settingsBody.scrollTop = 0;
        if (activeNav.offsetWidth) activeNav.scrollIntoView({ block: 'nearest' });
        if (panelTitle) {
            panelTitle.textContent = activeNav.textContent.trim();
        }
    }

    bindToolPreferences();
    bindToolbarAppearance();
    // Electron keeps the window's original launch arguments across reloads.
    // Read the latest settings from the main process on a subsequent load.
    const reload = performance.getEntriesByType('navigation')[0]?.type === 'reload';
    currentSettings = (window.electron?.bootConfig && !reload)
        ? { ...defaultSettings, ...window.electron.bootConfig }
        : await loadSettings();
    applySettings(currentSettings);
    solidSurfaces.addEventListener('change', () => applyGlass(currentSettings));
    window.fgsPlatform.touchShell.addEventListener('change', () => applyGlass(currentSettings));
    syncControlsFromSettings(currentSettings);

    // Theme list: files from the themes folder (desktop) plus themes added by hand
    let folderThemes = [];
    function refreshThemeList() {
        const custom = Object.keys(loadCustomThemes());
        externalThemeSelect.replaceChildren(
            new Option(t('Нет'), ''),
            ...folderThemes.map(name => new Option(name, name)),
            ...custom.map(name => new Option(t('{name} (добавлена)', { name }), 'custom:' + name))
        );
        syncThemeControls();
    }
    refreshThemeList();
    async function scanThemeFolder() {
        if (!window.electron?.getThemesList) return;
        try {
            const names = await window.electron.getThemesList();
            if (names.length === folderThemes.length && names.every((name, i) => name === folderThemes[i])) return;
            folderThemes = names;
            refreshThemeList();
            if (!themeMenu.hidden) { renderThemeMenu(); placeThemeMenu(); }
        } catch { showThemeError('Не удалось прочитать папку с темами.'); }
    }
    addThemeButton?.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.css,text/css';
        input.hidden = true;
        document.body.append(input);
        input.addEventListener('cancel', () => input.remove(), { once: true });
        input.onchange = async () => {
            const file = input.files[0];
            input.remove();
            if (!file) return;
            let css;
            try { css = await file.text(); } catch { /* Report unreadable files below. */ }
            if (!/\.css$/i.test(file.name) || !css?.trim()) return showThemeError('Не удалось открыть тему. Проверьте CSS-файл.');
            const name = file.name.replace(/\.css$/i, '').trim() || 'theme';
            const themes = loadCustomThemes();
            themes[name] = css;
            if (!saveCustomThemes(themes)) return showThemeError('Не удалось сохранить темы. Проверьте свободное место.');
            currentSettings = { ...currentSettings, 'external-theme': 'custom:' + name, accent: 'default' };
            selectedTheme = null; // Importing the same file again updates its contents.
            syncAccentControls(currentSettings);
            refreshThemeList();
            applySettings(currentSettings);
            saveSettings(currentSettings);
        };
        input.click();
    });
    removeThemeButton?.addEventListener('click', () => {
        const value = externalThemeSelect.value;
        if (!value.startsWith('custom:')) return;
        const themes = loadCustomThemes();
        delete themes[value.slice(7)];
        if (!saveCustomThemes(themes)) return showThemeError('Не удалось сохранить темы. Проверьте свободное место.');
        currentSettings = { ...currentSettings, 'external-theme': '' };
        refreshThemeList();
        applySettings(currentSettings);
        saveSettings(currentSettings);
    });

    glassDisclosure.addEventListener('click', () => expandGlassDetails(glassDetails.hidden));
    glassToggle.addEventListener('change', () => {
        const previous = glassPreset(currentSettings['glass-last-preset']);
        const restore = previous === 'off' ? defaultSettings['liquid-glass'] : previous;
        window.FgsSettings.update({ 'liquid-glass': glassToggle.checked ? restore : 'off' });
    });

    document.querySelectorAll('.setting-control select, .setting-control input[type="range"], .setting-toggle input[type="checkbox"]').forEach(input => {
        input.addEventListener(input.type === 'range' ? 'input' : 'change', (e) => {
            const key = e.target.id;
            if (!(key in defaultSettings)) return;
            currentSettings = {
                ...currentSettings,
                [key]: readControlValue(e.target)
            };
            if (key === 'theme') currentSettings['external-theme'] = '';
            // A new theme brings its own accent; the picked accent would hide it.
            if (key === 'external-theme' && currentSettings.accent !== 'default') { currentSettings.accent = 'default'; syncAccentControls(currentSettings); }
            if (key === 'glass-window-transparency') applyGlass(currentSettings);
            else applySettings(currentSettings);
            saveSettings(currentSettings);
        });
    });


    // Quick theme switcher: a menu with light/dark and every external theme, so nobody has to dig through the settings.
    const themeButton = document.getElementById('theme-button');
    const themeMenu = document.createElement('div');
    themeMenu.className = 'theme-menu';
    themeMenu.setAttribute('role', 'menu');
        themeMenu.setAttribute('aria-label', t('Тема оформления'));
    themeMenu.hidden = true;
    document.body.append(themeMenu);
    const escapeText = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function renderThemeMenu() {
        const item = (kind, value, label, checked) => `<button type="button" role="menuitemradio" aria-checked="${checked}" data-kind="${kind}" data-value="${escapeText(value)}"><span class="check">${checked ? icon('check') : ''}</span><span class="label">${escapeText(label)}</span></button>`;
        const mode = ['dark', 'light', 'legacy-dark', 'legacy-light'].includes(currentSettings['theme']) ? currentSettings['theme'] : 'dark';
        const picked = currentSettings['external-theme'] || '';
        const modes = previews.map(({ option }) => item('mode', option.value, option.textContent, !picked && option.value === mode)).join('');
        const themes = [...externalThemeSelect.options].map(option => item('theme', option.value, option.value ? option.textContent.replace(/\.css$/i, '') : t('Без сторонней темы'), !!picked && option.value === picked)).join('');
        themeMenu.innerHTML = `<div class="theme-menu-title">${t('Режим')}</div>${modes}<div class="theme-menu-title">${t('Сторонние темы')}</div>${themes}<button type="button" class="theme-menu-more" data-kind="more">${t('Добавить или удалить…')}</button>`;
    }
    function closeThemeMenu() { themeMenu.hidden = true; themeButton?.setAttribute('aria-expanded', 'false'); }
    function placeThemeMenu() {
        const touch = window.fgsPlatform && window.fgsPlatform.touchShell.matches;
        if (!themeButton || touch) {
            themeMenu.style.left = '';
            themeMenu.style.top = '';
            themeMenu.style.bottom = '';
            return;
        }
        const rect = themeButton.getBoundingClientRect();
        const gap = 8;
        const width = themeMenu.offsetWidth || 260;
        const height = themeMenu.offsetHeight || 200;
        let left = rect.right + gap;
        let top = rect.bottom - height;
        if (top < 8) top = 8;
        if (top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - height - 8);
        if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width - gap);
        themeMenu.style.left = Math.round(left) + 'px';
        themeMenu.style.top = Math.round(top) + 'px';
        themeMenu.style.bottom = 'auto';
    }
    function openThemeMenu() {
        refreshThemeList();
        scanThemeFolder();
        renderThemeMenu();
        themeMenu.hidden = false;
        themeButton?.setAttribute('aria-expanded', 'true');
        placeThemeMenu();
        (themeMenu.querySelector('[aria-checked="true"]') || themeMenu.querySelector('button')).focus({ preventScroll: true });
    }
    themeButton?.addEventListener('click', event => { event.stopPropagation(); if (themeMenu.hidden) openThemeMenu(); else closeThemeMenu(); });
    themeMenu.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const { kind, value } = button.dataset;
        if (kind === 'more') {
            closeThemeMenu();
            settingsButton.click();
            showSettingsSection('appearance');
            return;
        }
        const select = document.getElementById(kind === 'mode' ? 'theme' : 'external-theme');
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        // On a phone the menu is a bottom sheet: close it after a choice. On desktop it stays open to compare themes.
        if (window.fgsPlatform.touchShell.matches) { closeThemeMenu(); return; }
        renderThemeMenu();
        placeThemeMenu();
        themeMenu.querySelector(`[data-kind="${kind}"][data-value="${CSS.escape(value)}"]`)?.focus({ preventScroll: true });
    });
    // Rebuilding the menu detaches the clicked button before the event reaches document.
    document.addEventListener('click', event => { if (!themeMenu.hidden && !event.composedPath().includes(themeMenu)) closeThemeMenu(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !themeMenu.hidden) { closeThemeMenu(); themeButton?.focus(); } });
    window.addEventListener('resize', () => { if (!themeMenu.hidden) placeThemeMenu(); });

    const chooseAccent = value => {
        currentSettings = { ...currentSettings, accent: value };
        syncAccentControls(currentSettings);
        applySettings(currentSettings);
        saveSettings(currentSettings);
    };
    document.querySelectorAll('.accent-swatch').forEach(swatch => swatch.addEventListener('click', () => chooseAccent(swatch.dataset.accent)));
    document.getElementById('accent-custom')?.addEventListener('input', event => chooseAccent(event.target.value.toLowerCase()));

    // A small API for the modules that own a settings panel of their own (ai.js).
    window.FgsSettings = {
        get: () => currentSettings,
        update(patch) {
            if (patch['liquid-glass'] === 'off' && currentSettings['liquid-glass'] !== 'off') {
                patch = { ...patch, 'glass-last-preset': currentSettings['liquid-glass'] };
            }
            if ('theme' in patch && !('external-theme' in patch)) patch = { ...patch, 'external-theme': '' };
            currentSettings = { ...currentSettings, ...patch };
            applySettings(currentSettings);
            saveSettings(currentSettings);
        },
        open(section) { settingsButton.click(); showSettingsSection(section); }
    };

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            showSettingsSection(item.dataset.settingsSection);
        });
    });

    settingsButton.addEventListener('click', () => {
        scanThemeFolder();
        syncControlsFromSettings(currentSettings);
        visits.length = 0;
        visit = -1;
        showSettingsSection(
            document.querySelector('.settings-nav-item.is-active')?.dataset.settingsSection || 'appearance'
        );
        settingsModal.classList.add('show');
        document.querySelector('.workspace').inert = true;
        closeModal.focus();
    });

    closeModal.addEventListener('click', () => {
        closeSettings();
    });

    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) {
            closeSettings();
        }
    });

    // Resetting throws away every choice at once, so it asks first, right where the button was.
    const resetConfirm = document.createElement('div');
    resetConfirm.className = 'settings-reset-confirm';
    resetConfirm.hidden = true;
    resetConfirm.setAttribute('role', 'group');
    resetConfirm.innerHTML = '<p id="reset-confirm-text" data-i18n-skip></p><div class="settings-reset-actions"><button type="button" class="button-secondary" data-reset="cancel" data-i18n-skip></button><button type="button" class="settings-reset-go" data-reset="go" data-i18n-skip></button></div>';
    resetConfirm.setAttribute('aria-labelledby', 'reset-confirm-text');
    resetSettingsButton.after(resetConfirm);
    const showResetConfirm = open => {
        resetSettingsButton.hidden = open;
        resetConfirm.hidden = !open;
        if (open) {
            resetConfirm.querySelector('p').textContent = t('Вернуть все настройки к исходным? Заметки не изменятся.');
            resetConfirm.querySelector('[data-reset="cancel"]').textContent = t('Отмена');
            resetConfirm.querySelector('[data-reset="go"]').textContent = t('Сбросить настройки');
            resetConfirm.querySelector('[data-reset="cancel"]').focus();
        } else resetSettingsButton.focus();
    };
    resetSettingsButton.addEventListener('click', () => showResetConfirm(true));
    resetConfirm.addEventListener('click', event => {
        const act = event.target.closest('[data-reset]')?.dataset.reset;
        if (!act) return;
        if (act === 'go') {
            currentSettings = { ...defaultSettings };
            syncControlsFromSettings(currentSettings);
            applySettings(currentSettings);
            saveSettings(currentSettings);
        }
        showResetConfirm(false);
    });

    function closeSettings() {
        expandGlassDetails(false);
        resetConfirm.hidden = true;                 // a half-made reset never waits for the next visit
        resetSettingsButton.hidden = false;
        settingsModal.classList.remove('show');
        document.querySelector('.workspace').inert = false;
        settingsButton.focus();
    }

    settingsModal.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeSettings();
            return;
        }
        if (event.key !== 'Tab') return;
        const controls = [...settingsModal.querySelectorAll('button, select, input, textarea')]
            .filter(element => !element.disabled && element.tabIndex >= 0 && element.offsetParent !== null);
        const first = controls[0];
        const last = controls.at(-1);
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    function syncLanguageChrome() {
        const active = document.querySelector('.settings-nav-item.is-active');
        if (active && panelTitle) panelTitle.textContent = active.textContent.trim();
        document.getElementById('language').value = window.FgsI18n.language;
        customOption.textContent = t('Из файла');
        if (!window.electron?.getThemesList) themeInfo.querySelector('.setting-desc').textContent = t('Выберите CSS-файл с темой.');
        for (const { caption, option } of previews) caption.textContent = option.textContent;
        themeMenu.setAttribute('aria-label', t('Тема оформления'));
        refreshThemeList();
        if (!themeMenu.hidden) renderThemeMenu();
    }
    window.addEventListener('fgs-language', syncLanguageChrome);
    syncLanguageChrome();
    scanThemeFolder();
    const bootLanguage = window.electron && window.electron.bootConfig && window.electron.bootConfig.language;
    if (bootLanguage !== currentSettings.language) saveSettings(currentSettings);
});
