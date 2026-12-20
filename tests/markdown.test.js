const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseMarkdown } = require('../src/markdown');

test('unordered and ordered lists end before the next section', () => {
    const html = parseMarkdown('- First\n- Second\n\n## Heading\n\n1. One\n2. Two');
    assert.match(html, /<ul><li>First<\/li><li>Second<\/li><\/ul>\n<h2/);
    assert.match(html, /<ol start="1"><li>One<\/li><li>Two<\/li><\/ol>/);
});
test('code stays literal instead of becoming headings, links or HTML', () => {
    assert.equal(parseMarkdown('```js\n# literal\n**bold**\n<script>alert(1)</script>\n```'), '<pre><code class="language-js"># literal\n**bold**\n&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>');
});
test('images are parsed before links and unsafe URLs are excluded', () => {
    assert.match(parseMarkdown('![Description](https://example.com/image.png)'), /<img src="https:\/\/example.com\/image.png" alt="Description"/);
    assert.doesNotMatch(parseMarkdown('[click](javascript:alert(1))'), /href=/);
});
test('task lists preserve checked state and nested lists', () => {
    const html = parseMarkdown('- [x] Done\n- [ ] Pending\n  - Child');
    assert.match(html, /disabled checked><span>Done<\/span>/);
    assert.match(html, /disabled><span>Pending<\/span><ul><li>Child<\/li><\/ul>/);
});
test('table of contents uses existing unique heading targets', () => {
    const html = parseMarkdown('[toc]\n\n# Same\n\n## Same');
    assert.match(html, /href="#heading-1"/);
    assert.match(html, /id="heading-1"/);
    assert.match(html, /href="#heading-2"/);
    assert.match(html, /id="heading-2"/);
});
test('tables preserve empty cells and inline formatting', () => {
    const html = parseMarkdown('| A | B |\n| --- | --- |\n| **yes** | |');
    assert.match(html, /<td><strong>yes<\/strong><\/td><td><\/td>/);
});

test('LaTeX: inline and block formulas keep their source, prices stay text', () => {
    const inline = parseMarkdown('Area $a_1*b_2$ costs $5 or $10');
    assert.match(inline, /<span class="math" data-tex="a_1\*b_2">/);
    assert.match(inline, /costs \$5 or \$10/);
    assert.match(parseMarkdown('$$\n\\int_0^1 x\\,dx\n$$'), /<div class="math-block" data-tex="\\int_0\^1 x\\,dx">/);
    assert.match(parseMarkdown('$$E=mc^2$$'), /<div class="math-block" data-tex="E=mc\^2">/);
});
test('LaTeX: formulas inside code stay literal', () => {
    assert.doesNotMatch(parseMarkdown('`$x$`'), /class="math"/);
});

test('js-cell fences become runnable notebook cells, plain js stays a code sample', () => {
    const cell = parseMarkdown('```js-cell\nconsole.log(1 < 2)\n```');
    assert.match(cell, /<div class="nb-cell" data-code="console\.log\(1 &lt; 2\)">/);
    const plain = parseMarkdown('```js\nlet a = 1\n```');
    assert.doesNotMatch(plain, /nb-cell/);
    assert.match(plain, /<pre><code class="language-js">/);
});

test('js-cell info string may carry the auto flag', () => {
    assert.match(parseMarkdown('```js-cell auto\n1+1\n```'), /<div class="nb-cell" data-auto="1" data-code="1\+1">/);
    assert.doesNotMatch(parseMarkdown('```js-cell\n1+1\n```'), /data-auto/);
});

test('a mermaid fence becomes a diagram block, and the source stays escaped', () => {
    const html = parseMarkdown('```mermaid\nflowchart LR\n  A-->B\n  X["<b>"]\n```');
    assert.match(html, /<div class="mermaid-block" data-code="flowchart LR\n  A--&gt;B\n  X\[&quot;&lt;b&gt;&quot;\]">/);
    assert.doesNotMatch(html, /<pre>/);
    assert.doesNotMatch(parseMarkdown('```js\nflowchart\n```'), /mermaid-block/);
});

test('embedded base64 pictures are allowed, other data URLs are not', () => {
    assert.match(parseMarkdown('![x](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)'), /<img src="data:image\/svg\+xml;base64,PHN2Zz48L3N2Zz4="/);
    assert.doesNotMatch(parseMarkdown('![x](data:text/html;base64,PGI+)'), /<img/);
    assert.doesNotMatch(parseMarkdown('[x](data:image/png;base64,AAAA)'), /<a /);
});

test('images support web addresses with parentheses, titles, queries and direct URLs', () => {
    const source = '![План](https://img.example/map_(2).png?a=1&b=2 "Вид")';
    assert.match(parseMarkdown(source), /src="https:\/\/img.example\/map_\(2\).png\?a=1&amp;b=2" alt="План" title="Вид"/);
    assert.match(parseMarkdown('![](<https://assets.example/my photo.webp>)'), /my%20photo.webp/);
    const url = 'https://img.example/photo.AVIF?size=640';
    assert.match(parseMarkdown(url), /<img .*referrerpolicy="no-referrer"/);
    assert.doesNotMatch(parseMarkdown('Это ' + url + '\n' + '`' + url + '`'), /<img/);
    assert.doesNotMatch(parseMarkdown('[Открыть](' + url + ')'), /<img/);
    for (const src of ['file:///private.txt', 'javascript:alert(1)', 'data:text/html;base64,QQ==', 'https://user:pass@img.example/a.png']) {
        assert.doesNotMatch(parseMarkdown('![x](' + src + ')'), /<img/);
    }
});
