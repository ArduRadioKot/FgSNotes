// Switches the live Markdown editor on and off. "auto" means: on for phones, off on desktop (where the preview pane exists).
(function () {
  // editor.js builds the editor surface on DOMContentLoaded, so wait for it.
  function init() {
    const root = document.documentElement;
    const textarea = document.getElementById('markdown-editor');
    const surface = document.querySelector('.editor-surface');
    if (!textarea || !surface) return;
    const phone = window.fgsPlatform.touchShell;
    let live = null, host = null, styleWatcher = null, loading = null;

    // The CodeMirror bundle is large and only the live view needs it, so it is fetched on first use.
    function loadBundle() {
        if (window.FgsLiveEditor) return Promise.resolve();
        if (!loading) loading = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'live-editor.js';
            script.onload = resolve;
            script.onerror = () => { loading = null; reject(new Error('live-editor.js failed to load')); };
            document.head.appendChild(script);
        });
        return loading;
    }

    const workspace = document.querySelector('.workspace');
    // Live on: always ("on"), on a phone or in the "Живой" view ("auto"); never when the setting is off.
    const wanted = () => {
        const mode = root.dataset.livePreview || 'auto';
        if (mode === 'off') return false;
        return mode === 'on' || phone.matches || workspace.dataset.view === 'live';
    };
    // Font size and line height from the settings are written to the textarea; the editor inherits them from its host.
    const copyStyle = () => {
        host.style.fontSize = textarea.style.fontSize;
        host.style.lineHeight = textarea.style.lineHeight;
    };
    function enable() {
        host = document.createElement('div');
        host.className = 'live-host';
        surface.prepend(host);
        copyStyle();
        styleWatcher = new MutationObserver(copyStyle);
        styleWatcher.observe(textarea, { attributes: true, attributeFilter: ['style'] });
        live = window.FgsLiveEditor.attach(textarea, host);
        root.dataset.live = '';
    }
    function disable() {
        styleWatcher.disconnect();
        live.destroy();
        host.remove();
        live = host = null;
        delete root.dataset.live;
    }
    function sync() {
        if (root.dataset.livePreview === 'off' && workspace.dataset.view === 'live') document.querySelector('.view-switch button[data-view="editor"]').click();
        const next = wanted();
        if (next === !!live) return;
        if (next && !window.FgsLiveEditor) { loadBundle().then(sync, () => {}); return; }
        const focused = live ? live.view.hasFocus : document.activeElement === textarea;
        window.dispatchEvent(new CustomEvent('fgs-live-will-change'));
        if (next) enable();
        else disable();
        if (focused && workspace.dataset.view !== 'preview') textarea.focus({ preventScroll: true });
        window.dispatchEvent(new CustomEvent('fgs-live-change'));
    }
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-live-preview'] });
    new MutationObserver(sync).observe(workspace, { attributes: true, attributeFilter: ['data-view'] });
    phone.addEventListener('change', sync);
    window.FgsLive = {
        active: () => !!live,
        setFind(ranges) { if (live && live.setFind) live.setFind(ranges); }
    };
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
  else setTimeout(init, 0);
})();
