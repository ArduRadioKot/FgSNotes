// Mermaid diagrams: markdown.js leaves <div class="mermaid-block" data-code="...">.
// The library (a local copy in vendor/mermaid, loaded on the first diagram) draws the SVG.
(function () {
    let loading = null;
    let serial = 0;
    let readyTheme = '';
    const cache = new Map();

    function load() {
        if (window.mermaid) return Promise.resolve(window.mermaid);
        if (loading) return loading;
        loading = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'vendor/mermaid/mermaid.min.js';
            script.onload = () => (window.mermaid ? resolve(window.mermaid) : reject(new Error('Mermaid failed to load')));
            script.onerror = () => { loading = null; reject(new Error('Mermaid failed to load')); };
            document.head.appendChild(script);
        });
        return loading;
    }

    function theme() {
        return String(document.documentElement.dataset.theme || '').endsWith('light') ? 'neutral' : 'dark';
    }

    function configure(mermaid) {
        const next = theme();
        if (readyTheme === next) return;
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: next, fontFamily: 'inherit' });
        readyTheme = next;
        cache.clear();
    }

    async function draw(mermaid, node) {
        const code = node.dataset.code || '';
        const key = theme() + '\n' + code;
        let svg = cache.get(key);
        if (svg === undefined) {
            configure(mermaid);
            const id = 'fgsmermaid' + (++serial);
            try {
                const drawn = await mermaid.render(id, code);
                svg = drawn && drawn.svg ? drawn.svg : '';
            } catch { svg = ''; }
            const leftover = document.getElementById(id);
            if (leftover) leftover.remove();
            if (cache.size > 40) cache.clear();
            cache.set(key, svg);
        }
        if (!node.isConnected) return;
        if (!svg) { node.classList.add('mermaid-error'); return; }
        node.innerHTML = svg;
        node.classList.add('mermaid-done');
    }

    function run(container) {
        const nodes = [...container.querySelectorAll('.mermaid-block')].filter(node => !node.querySelector('svg') && !node.classList.contains('mermaid-error'));
        if (!nodes.length) return;
        load().then(mermaid => nodes.forEach(node => { if (node.isConnected && node.dataset.code) draw(mermaid, node); })).catch(() => {});
    }

    window.renderMermaid = function (container) {
        if (container) run(container);
    };
})();
