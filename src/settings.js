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
            return defaultSettings; // Fallback to default settings on error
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
    try { return JSON.parse(localStorage.getItem(customThemesKey)) || {}; } catch { return {}; }
}
function saveCustomThemes(themes) {
    try { localStorage.setItem(customThemesKey, JSON.stringify(themes)); } catch { /* storage full or unavailable */ }
}

// Themes written for the old interface set --bg-color (the main background) and know nothing about --window-bg.
// When a loaded theme does that, its --bg-color becomes the window colour and the colour scheme follows its brightness.
function adaptLegacyTheme() {
    const root = document.documentElement;
    if (root.dataset.legacyTheme !== undefined) {
        root.style.removeProperty('--window-bg');
        root.style.removeProperty('color-scheme');
        root.style.removeProperty('--syn-mark');
        delete root.dataset.legacyTheme;
    }
    const style = getComputedStyle(root);
    const background = style.getPropertyValue('--bg-color').trim();
    if (!background || background === style.getPropertyValue('--window-bg').trim()) return;
    root.dataset.legacyTheme = '';
    root.style.setProperty('--window-bg', background);
    root.style.setProperty('--syn-mark', 'var(--text-muted)');   // old themes have no syntax tokens; the muted text colour keeps Markdown marks readable
    const card = style.getPropertyValue('--card-bg').trim().replace('#', '');
    const hex = card.length === 3 ? card.replace(/./g, '$&$&') : card;
    if (/^[0-9a-f]{6}$/i.test(hex)) {
        const [r, g, b] = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16));
        root.style.setProperty('color-scheme', (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55 ? 'light' : 'dark');
    }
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

    // External theme: a file from the themes folder (desktop), or CSS added by hand and kept in storage (any platform)
    const externalThemeLink = document.getElementById('external-theme-link');
    const inlineTheme = document.getElementById('external-theme-style');
    const externalThemeFileName = settings['external-theme'];

    if (externalThemeFileName && externalThemeFileName.startsWith('custom:')) {
        if (externalThemeLink) externalThemeLink.remove();
        const css = loadCustomThemes()[externalThemeFileName.slice(7)];
        if (css) {
            const style = inlineTheme || Object.assign(document.createElement('style'), { id: 'external-theme-style' });
            style.textContent = css;
            if (!inlineTheme) document.head.appendChild(style);
        } else if (inlineTheme) inlineTheme.remove();
        adaptLegacyTheme();
    } else if (externalThemeFileName && externalThemeFileName !== '') {
        if (inlineTheme) inlineTheme.remove();
        if (window.electron && window.electron.getThemesPath) {
            window.electron.getThemesPath().then(themesPath => {
                const themePath = `file://${themesPath}/${externalThemeFileName}`;
                const previous = document.getElementById('external-theme-link');
                if (previous && previous.href === encodeURI(themePath)) return;   // already loaded
                // A fresh <link> per theme: changing href on an existing one does not fire "load" reliably,
                // and the old theme stays until the new one has arrived.
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.onload = () => {
                    if (previous) previous.remove();
                    link.id = 'external-theme-link';
                    adaptLegacyTheme();
                };
                link.onerror = () => link.remove();
                link.href = themePath;
                document.head.appendChild(link);
            }).catch(error => {
                console.error('Error getting themes path:', error);
            });
        } else {
            console.error('Electron API or getThemesPath not available for external theme.');
        }
    } else {
        if (externalThemeLink) externalThemeLink.remove();
        if (inlineTheme) inlineTheme.remove();
        adaptLegacyTheme();
    }
    
    editor.wrap = settings['word-wrap'] === 'on' ? 'soft' : 'off';

    const theme = ['dark', 'light', 'legacy-dark', 'legacy-light'].includes(settings['theme']) ? settings['theme'] : 'dark';
    // Every colour changes at once: with transitions on, each control would fade on its own and the switch would smear.
    if (document.documentElement.dataset.theme !== theme) {
        document.documentElement.dataset.theme = theme;
        document.documentElement.classList.add('theme-switching');
        requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('theme-switching')));
    }
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--window-bg').trim();
    localStorage.setItem('theme', theme);
    applyAccent(settings['accent'], theme);
    if (window.electron && window.electron.setNativeTheme) window.electron.setNativeTheme(theme);

    applyGlass(settings);
}

// A plugin tab temporarily detaches the toolbar. Keep its material in sync even then.
const formattingLens = document.querySelector('.tool-lens');
const solidSurfaces = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
const glassToggle = document.getElementById('glass-enabled');
const glassDisclosure = document.getElementById('glass-disclosure');
const glassDetails = document.getElementById('glass-details');
function expandGlassDetails(expanded) {
    glassDetails.hidden = !expanded;
    glassDisclosure.setAttribute('aria-expanded', String(expanded));
}
function glassPreset(value) {
    const legacy = { medium: 'regular', strong: 'frosted', dark: 'regular' };
    const name = legacy[value] || value;
    return window.LiquidGlass && Object.hasOwn(window.LiquidGlass.presets, name) ? name : 'off';
}
function applyGlass(settings) {
    const root = document.documentElement;
    const glass = window.LiquidGlass;
    const requested = glassPreset(settings['liquid-glass']);
    const available = !!glass && !window.fgsPlatform.touchShell.matches && !solidSurfaces.matches;
    const enabled = available && requested !== 'off';
    const preset = enabled ? requested : 'off';
    const quality = settings['glass-quality'] || 'auto';
    const value = Number(settings['glass-window-transparency']);
    const transparency = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 30;
    root.style.setProperty('--sg-opacity', String(1 - 0.6 * transparency / 100));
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
    slider.disabled = !enabled;
    document.getElementById('glass-quality').disabled = !enabled;
    // A transparency change only needs a new tint. Keep the existing refraction maps.
    if (root.dataset.liquidGlass === preset && (!enabled || glass.getState().quality === quality)) return;
    root.dataset.liquidGlass = preset;
    if (!glass) return;
    if (!enabled) {
        glass.destroy(formattingLens);
        glass.detachAll('[data-glass="dialog"]');
        return;
    }
    glass.configure({ preset, quality }, { persist: false });
    glass.attach(formattingLens);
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
    // Every section carries a small icon tile, as in System Settings.
    const SECTION_ICONS = { appearance: 'palette', editor: 'edit', preview: 'eye', plugins: 'code', sync: 'refresh', mcp: 'link', shortcuts: 'check-square', ai: 'sparkles', about: 'info' };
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
        label.querySelector('svg').dataset.theme = option.value;
        themeChoices.append(label);
        return { input, option, caption: label.querySelector('span') };
    });
    themeChoices.addEventListener('change', event => {
        themeSelect.value = event.target.value;
        themeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    window.addEventListener('fgs-settings', ({ detail }) => {
        themeSelect.value = detail.theme;
        for (const { input, option } of previews) input.checked = option.selected;
    });

    let currentSettings;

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
            if (key === 'liquid-glass') return; // applyGlass also resolves old preset names.
            writeControlValue(document.getElementById(key), settings[key]);
        });
    }

    function showSettingsSection(sectionId) {
        const activeNav = navItems.find(item => item.dataset.settingsSection === sectionId) || navItems[0];
        const targetId = activeNav.dataset.settingsSection;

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

        settingsModal.querySelector('.settings-main-body').scrollTop = 0;
        if (panelTitle) {
            panelTitle.textContent = activeNav.textContent.trim();
        }
    }

    currentSettings = (window.electron && window.electron.bootConfig)
        ? { ...defaultSettings, ...window.electron.bootConfig }
        : await loadSettings();
    applySettings(currentSettings);
    solidSurfaces.addEventListener('change', () => applyGlass(currentSettings));
    window.fgsPlatform.touchShell.addEventListener('change', () => applyGlass(currentSettings));
    syncControlsFromSettings(currentSettings);

    // Theme list: files from the themes folder (desktop) plus themes added by hand
    const externalThemeSelect = document.getElementById('external-theme');
    const addThemeButton = document.getElementById('add-theme');
    const removeThemeButton = document.getElementById('remove-theme');
    let folderThemes = [];
    function refreshThemeList() {
        if (!externalThemeSelect) return;
        const custom = Object.keys(loadCustomThemes());
        const labelOf = (value, label) => !value ? t('Нет') : label.endsWith(' (добавлена)') ? t('{name} (добавлена)', { name: label.slice(0, -' (добавлена)'.length) }) : label;
        externalThemeSelect.replaceChildren(...[['', 'Нет'], ...folderThemes.map(name => [name, name]), ...custom.map(name => ['custom:' + name, name + ' (добавлена)'])]
            .map(([value, label]) => Object.assign(document.createElement('option'), { value, textContent: labelOf(value, label) })));
        writeControlValue(externalThemeSelect, currentSettings['external-theme']);
        if (externalThemeSelect.value !== (currentSettings['external-theme'] || '')) externalThemeSelect.value = '';
        removeThemeButton.hidden = !String(externalThemeSelect.value).startsWith('custom:');
    }
    if (window.electron && window.electron.getThemesList && externalThemeSelect) {
        try { folderThemes = await window.electron.getThemesList(); } catch { folderThemes = []; }
    }
    refreshThemeList();
    externalThemeSelect?.addEventListener('change', () => { removeThemeButton.hidden = !externalThemeSelect.value.startsWith('custom:'); });
    addThemeButton?.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.css,text/css';
        input.hidden = true;
        document.body.append(input);
        input.addEventListener('cancel', () => input.remove(), { once: true });
        input.onchange = () => {
            const file = input.files[0];
            input.remove();
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                const name = file.name.replace(/\.css$/i, '').replace(/[^\w .\-а-яё]/gi, '_').slice(0, 60) || 'theme';
                const themes = loadCustomThemes();
                themes[name] = String(reader.result).slice(0, 500000);
                saveCustomThemes(themes);
                currentSettings = { ...currentSettings, 'external-theme': 'custom:' + name, accent: 'default' };
                syncAccentControls(currentSettings);
                refreshThemeList();
                applySettings(currentSettings);
                saveSettings(currentSettings);
            };
            reader.readAsText(file);
        };
        input.click();
    });
    removeThemeButton?.addEventListener('click', () => {
        const value = externalThemeSelect.value;
        if (!value.startsWith('custom:')) return;
        const themes = loadCustomThemes();
        delete themes[value.slice(7)];
        saveCustomThemes(themes);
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
        const modes = [...document.getElementById('theme').options].map(option => item('mode', option.value, option.textContent, option.value === mode)).join('');
        const themes = [...externalThemeSelect.options].map(option => item('theme', option.value, option.value ? option.textContent.replace(/\.css$/i, '') : t('Без сторонней темы'), option.value === picked)).join('');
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
        renderThemeMenu();
        themeMenu.hidden = false;
        themeButton?.setAttribute('aria-expanded', 'true');
        placeThemeMenu();
        (themeMenu.querySelector('[aria-checked="true"][data-kind="theme"]') || themeMenu.querySelector('button')).focus({ preventScroll: true });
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
        if (kind === 'theme') removeThemeButton.hidden = !String(select.value).startsWith('custom:');
        // On a phone the menu is a bottom sheet: close it after a choice. On desktop it stays open to compare themes.
        if (window.fgsPlatform.touchShell.matches) { closeThemeMenu(); return; }
        renderThemeMenu();
        placeThemeMenu();
        themeMenu.querySelector(`[data-kind="${kind}"][data-value="${CSS.escape(value)}"]`)?.focus({ preventScroll: true });
    });
    document.addEventListener('click', event => { if (!themeMenu.hidden && !themeMenu.contains(event.target)) closeThemeMenu(); });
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
        syncControlsFromSettings(currentSettings);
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
        for (const { caption, option } of previews) caption.textContent = option.textContent;
        themeMenu.setAttribute('aria-label', t('Тема оформления'));
        refreshThemeList();
        if (!themeMenu.hidden) renderThemeMenu();
    }
    window.addEventListener('fgs-language', syncLanguageChrome);
    syncLanguageChrome();
    const bootLanguage = window.electron && window.electron.bootConfig && window.electron.bootConfig.language;
    if (bootLanguage !== currentSettings.language) saveSettings(currentSettings);
});
