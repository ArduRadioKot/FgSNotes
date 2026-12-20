const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, validId } = require('../src/plugin-catalog');

const demo = { id: 'todo.test', name: 'To-do', repo: 'example/todo' };
const release = 'https://api.github.com/repos/example/todo/releases';
const assets = [
    { id: 1, name: 'manifest.json' },
    { id: 2, name: 'main.js', browser_download_url: 'https://other.invalid/main.js' }
];
function fixture({ manifest = demo, main = 'module.exports = class {}', files = assets } = {}) {
    const calls = [];
    const catalog = create(async (url, options) => {
        calls.push(url);
        assert.equal(options.credentials, 'omit');
        if (url.endsWith('community-plugins.json')) return Response.json([
            demo, { ...demo, id: '..' }, { ...demo, repo: 'example/../other' }
        ]);
        if (url === release + '/latest') return Response.json({ assets: files });
        if (url === release + '/assets/1') return Response.json(manifest);
        if (url === release + '/assets/2') return new Response(main);
        if (url === release + '/assets/3') return new Response('body {}');
        assert.fail(url);
    });
    return { calls, catalog };
}

test('only catalogue entries with a safe folder name and repository can be downloaded', async () => {
    for (const id of ['', '.', '..', '.hidden', 'foo/bar', 'foo\\bar', 'c:', 'aux', 'NUL.txt', 'x.', '__proto__']) {
        assert.equal(validId(id), false, id);
    }
    const { catalog, calls } = fixture();
    assert.deepEqual((await catalog.list()).map(entry => entry.id), [demo.id]);
    await assert.rejects(() => catalog.download('unknown'), /unknown/);
    assert.equal(calls.length, 1);
    const bundle = await catalog.download(demo.id);
    assert.equal(bundle.manifest.id, demo.id);
    assert.equal(bundle.css, '');
    assert.deepEqual(calls.slice(1), [release + '/latest', release + '/assets/1', release + '/assets/2']);
    const styled = fixture({ files: assets.concat({ id: 3, name: 'styles.css' }) }).catalog;
    await styled.list();
    assert.equal((await styled.download(demo.id)).css, 'body {}');
});

test('catalogue rejects a mismatched manifest, missing script and oversized assets', async () => {
    for (const [options, error] of [
        [{ manifest: { id: 'other' } }, /manifest/],
        [{ files: assets.slice(0, 1) }, /missing/],
        [{ files: [{ ...assets[0], size: 100000 }, assets[1]] }, /size/],
        [{ main: 'x'.repeat(6 * 1024 * 1024 + 1) }, /size/]
    ]) {
        const { catalog } = fixture(options);
        await catalog.list();
        await assert.rejects(() => catalog.download(demo.id), error);
    }
});
