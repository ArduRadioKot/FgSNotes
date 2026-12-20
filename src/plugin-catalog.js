// Shared by Electron's main process and the web app. Only catalogue IDs cross
// the desktop bridge. The renderer cannot supply download URLs or file paths.
(function () {
    const directory = 'https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json';
    const mb = 1024 * 1024;
    const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,79}$/.test(id)
        && !id.endsWith('.') && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)|^(?:__proto__|prototype|constructor)$/i.test(id);
    const validRepo = repo => typeof repo === 'string' && /^[\w-]+\/[\w-][\w.-]*$/.test(repo);

    function create(request) {
        let entries = new Map();
        async function read(url, limit, accept = 'application/json') {
            const response = await request(url, {
                headers: { Accept: accept }, credentials: 'omit', referrerPolicy: 'no-referrer',
                signal: AbortSignal.timeout(20000)
            });
            if (!response.ok || !response.body) throw new Error('download');
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let size = 0, text = '';
            try {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) return text + decoder.decode();
                    size += value.byteLength;
                    if (size > limit) throw new Error('size');
                    text += decoder.decode(value, { stream: true });
                }
            } finally { await reader.cancel().catch(() => {}); }
        }
        async function list() {
            const items = JSON.parse(await read(directory, 6 * mb));
            const next = new Map();
            for (const item of items) {
                if (!validId(item?.id) || !validRepo(item.repo) || typeof item.name !== 'string') continue;
                next.set(item.id, {
                    id: item.id, name: item.name, repo: item.repo,
                    author: String(item.author || ''), description: String(item.description || '')
                });
            }
            if (!next.size) throw new Error('catalog');
            entries = next;
            return [...entries.values()];
        }
        async function download(id) {
            const entry = entries.get(id);
            if (!entry) throw new Error('unknown');
            const api = `https://api.github.com/repos/${entry.repo}/releases`;
            const release = JSON.parse(await read(api + '/latest', mb));
            const asset = (name, limit, optional = false) => {
                const file = release.assets.find(item => item.name === name);
                if (!file && optional) return '';
                if (!Number.isSafeInteger(file?.id) || file.id <= 0) throw new Error('missing');
                if (file.size > limit) throw new Error('size');
                return read(api + '/assets/' + file.id, limit, 'application/octet-stream');
            };
            const manifest = JSON.parse(await asset('manifest.json', 64 * 1024));
            if (manifest?.id !== id) throw new Error('manifest');
            const main = await asset('main.js', 6 * mb);
            if (!main.trim()) throw new Error('missing');
            return { id, manifest, main, css: await asset('styles.css', 2 * mb, true) };
        }
        return { list, lookup: id => entries.get(id), download };
    }

    const api = { create, validId };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.FgsPluginCatalog = api;
})();
