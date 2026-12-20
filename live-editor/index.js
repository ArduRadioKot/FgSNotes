// Live Markdown editor (CodeMirror 6). Formatting is applied as you type: headings, emphasis, links, lists, tasks and
// code blocks render in place, and the Markdown marks are hidden everywhere except around the cursor.
// `attach` makes it look like the original <textarea> to the rest of the app (value, selection, events).
import { EditorState, StateField, StateEffect, Compartment } from '@codemirror/state';
import { EditorView, Decoration, ViewPlugin, WidgetType, keymap, drawSelection, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { GFM } from '@lezer/markdown';

const hide = Decoration.replace({});
const mark = className => Decoration.mark({ class: className });
const lineClass = className => Decoration.line({ class: className });

class BulletWidget extends WidgetType {
    eq() { return true; }
    toDOM() { const dot = document.createElement('span'); dot.className = 'cm-bullet'; dot.textContent = '•'; return dot; }
}
class RuleWidget extends WidgetType {
    eq() { return true; }
    toDOM() { const rule = document.createElement('span'); rule.className = 'cm-hr'; return rule; }
}
class TaskWidget extends WidgetType {
    constructor(checked) { super(); this.checked = checked; }
    eq(other) { return other.checked === this.checked; }
    toDOM(view) {
        const box = document.createElement('span');
        box.className = 'cm-task' + (this.checked ? ' cm-task-on' : '');
        box.setAttribute('role', 'checkbox');
        box.setAttribute('aria-checked', String(this.checked));
        box.addEventListener('mousedown', event => event.preventDefault());
        box.addEventListener('click', event => {
            event.preventDefault();
            const from = view.posAtDOM(box);
            view.dispatch({ changes: { from: from + 1, to: from + 2, insert: this.checked ? ' ' : 'x' } });
        });
        return box;
    }
    ignoreEvent() { return true; }
}

// --- runnable cells (```js-cell): a run bar after the opening fence and the output block under the closing one ---------------
const notebook = () => window.FgsNotebook;
const tr = key => (window.t ? window.t(key) : key);
const relabel = StateEffect.define();
const cellAt = (view, index) => notebook().cells(view.state.doc.toString())[index];
const iconHtml = name => (window.icon ? window.icon(name) : '');
class CellBar extends WidgetType {
    constructor(docId, index, auto) { super(); this.docId = docId; this.index = index; this.auto = auto; this.lang = window.FgsI18n ? window.FgsI18n.language : ''; }
    eq(other) { return other.docId === this.docId && other.index === this.index && other.auto === this.auto && other.lang === this.lang; }
    toDOM(view) {
        const bar = document.createElement('span');
        bar.className = 'cm-cellbar';
        const run = document.createElement('button');
        run.type = 'button'; run.className = 'cm-cellrun';
        const auto = document.createElement('button');
        auto.type = 'button'; auto.className = 'cm-cellauto' + (this.auto ? ' is-on' : '');
        auto.textContent = this.auto ? tr('Авто: вкл') : tr('Авто');
        auto.title = tr('Выполнять ячейку по ходу набора');
        for (const button of [run, auto]) button.addEventListener('mousedown', event => event.preventDefault());
        run.addEventListener('click', () => { const cell = cellAt(view, this.index); if (cell) notebook().run(this.docId, this.index, cell.code); });
        auto.addEventListener('click', () => {
            const cell = cellAt(view, this.index);
            if (!cell) return;
            view.dispatch({ changes: { from: cell.infoFrom, to: cell.infoTo, insert: this.auto ? '' : ' auto' } });
            if (!this.auto) notebook().autoRun(this.docId, this.index, cell.code, 0);
        });
        bar.append(run, auto);
        this.off = notebook().watch(this.docId, this.index, state => {
            run.innerHTML = iconHtml(state.running ? 'stop' : 'play');
            const title = state.running ? tr('Остановить (выполнение прервётся)') : tr('Запустить ячейку (Shift+Enter)');
            run.title = title; run.setAttribute('aria-label', title);
            bar.classList.toggle('is-running', state.running);
        });
        return bar;
    }
    destroy() { if (this.off) this.off(); }
    ignoreEvent() { return true; }
}
class CellOutput extends WidgetType {
    constructor(docId, index) { super(); this.docId = docId; this.index = index; }
    eq(other) { return other.docId === this.docId && other.index === this.index; }
    toDOM(view) {
        const box = document.createElement('div');
        box.className = 'cm-celloutput';
        this.off = notebook().mountOutput(box, this.docId, this.index, () => { const cell = cellAt(view, this.index); return cell ? cell.code : ''; });
        return box;
    }
    destroy() { if (this.off) this.off(); }
    ignoreEvent() { return true; }
}
function cellDecorations(state) {
    if (!notebook()) return Decoration.none;
    const docId = notebook().docId();
    const ranges = [];
    let index = 0;
    syntaxTree(state).iterate({
        enter(node) {
            if (node.name !== 'FencedCode') return;
            const info = node.node.getChild('CodeInfo');
            if (!info) return false;
            const words = state.doc.sliceString(info.from, info.to).trim().split(/\s+/);
            if (words[0] !== 'js-cell') return false;
            const first = state.doc.lineAt(node.from), last = state.doc.lineAt(node.to);
            ranges.push(Decoration.widget({ widget: new CellBar(docId, index, words.includes('auto')), side: 1 }).range(first.to));
            ranges.push(Decoration.widget({ widget: new CellOutput(docId, index), block: true, side: 1 }).range(last.to));
            ranges.push(lineClass('cm-cellline-last').range(last.from));
            index++;
            return false;
        }
    });
    return Decoration.set(ranges, true);
}
const cellField = StateField.define({
    create: cellDecorations,
    update: (value, tr) => (tr.docChanged || tr.effects.some(effect => effect.is(relabel)) || syntaxTree(tr.startState) !== syntaxTree(tr.state) ? cellDecorations(tr.state) : value),
    provide: field => EditorView.decorations.from(field)
});
// The cell around the cursor: Shift+Enter runs it, typing in an "auto" cell runs it again.
function cellAtCursor(state) {
    if (!notebook()) return null;
    const head = state.selection.main.head;
    return notebook().cells(state.doc.toString()).find(cell => head >= cell.from && head <= cell.to) || null;
}
const runCell = view => {
    const cell = cellAtCursor(view.state);
    if (!cell) return false;
    notebook().run(notebook().docId(), cell.index, cell.code);
    return true;
};

// --- formulas and tables: $…$, $$…$$ (KaTeX via math.js) and GFM tables render as in the preview; the source shows near the cursor ---
class MathWidget extends WidgetType {
    constructor(tex, display) { super(); this.tex = tex; this.display = display; }
    eq(other) { return other.tex === this.tex && other.display === this.display; }
    toDOM(view) {
        const wrap = document.createElement(this.display ? 'div' : 'span');
        wrap.className = this.display ? 'cm-math-block' : 'cm-math';
        const node = document.createElement(this.display ? 'div' : 'span');
        node.className = this.display ? 'math-block' : 'math';
        node.dataset.tex = this.tex;
        node.textContent = this.tex;
        wrap.append(node);
        // math.js skips nodes that are not in the page yet.
        Promise.resolve().then(() => { if (window.renderMath) window.renderMath(wrap); });
        editOnClick(view, wrap);
        return wrap;
    }
    ignoreEvent() { return true; }
}
// A click on a rendered block puts the cursor into its source, which shows it as text again.
function editOnClick(view, node) {
    node.addEventListener('mousedown', event => {
        event.preventDefault();
        const pos = view.posAtDOM(node);
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
    });
}
class ImageWidget extends WidgetType {
    constructor(image) { super(); this.image = image; }
    eq(other) {
        const { src, alt, title } = this.image;
        return other.image.src === src && other.image.alt === alt && other.image.title === title;
    }
    toDOM(view) {
        const image = document.createElement('img');
        image.className = 'cm-note-image';
        image.alt = this.image.alt;
        if (this.image.title) image.title = this.image.title;
        image.referrerPolicy = 'no-referrer';
        image.decoding = 'async';
        image.draggable = false;
        image.onload = image.onerror = () => { if (image.isConnected) view.requestMeasure(); };
        image.addEventListener('mousedown', event => {
            event.preventDefault();
            // The caret at either boundary leaves the preview visible. A click
            // puts it inside the Markdown, where the URL and alt can be edited.
            const anchor = view.posAtDOM(image, 0) + 1;
            view.dispatch({ selection: { anchor } });
            view.focus();
        });
        image.src = this.image.src;
        return image;
    }
    ignoreEvent() { return true; }
}
class TableWidget extends WidgetType {
    constructor(source) { super(); this.source = source; }
    eq(other) { return other.source === this.source; }
    toDOM(view) {
        const wrap = document.createElement('div');
        wrap.className = 'cm-table preview-content';
        wrap.innerHTML = typeof window.parseMarkdown === 'function' ? window.parseMarkdown(this.source) : '';
        editOnClick(view, wrap);
        return wrap;
    }
    ignoreEvent() { return true; }
}
class MermaidWidget extends WidgetType {
    constructor(code) { super(); this.code = code; }
    eq(other) { return other.code === this.code; }
    toDOM(view) {
        const wrap = document.createElement('div');
        wrap.className = 'cm-mermaid';
        const node = document.createElement('div');
        node.className = 'mermaid-block';
        node.dataset.code = this.code;
        node.textContent = this.code;
        wrap.append(node);
        Promise.resolve().then(() => { if (window.renderMermaid) window.renderMermaid(wrap); });
        editOnClick(view, wrap);
        return wrap;
    }
    ignoreEvent() { return true; }
}
const INLINE_MATH = /(?<![\\$])\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\d$])/g;
function inCode(state, pos) {
    for (let node = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
        if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') return true;
    }
    return false;
}
function mathDecorations(state) {
    if (state.doc.length > 200000) return Decoration.none;
    const { doc } = state;
    const near = (from, to) => state.selection.ranges.some(range => range.from <= to && range.to >= from);
    const ranges = [];
    const math = document.documentElement.dataset.math !== 'off';
    for (let n = 1; math && n <= doc.lines; n++) {
        const line = doc.line(n);
        if (/^\s*\$\$/.test(line.text) && !inCode(state, line.from)) {
            const open = line.text.indexOf('$$');
            const rest = line.text.slice(open + 2);
            let last = line, tex;
            if (rest.includes('$$')) {
                const end = rest.indexOf('$$');
                if (rest.slice(end + 2).trim()) continue;
                tex = rest.slice(0, end);
            } else {
                const parts = [rest];
                let closed = false;
                while (last.number < doc.lines) {
                    last = doc.line(last.number + 1);
                    const end = last.text.indexOf('$$');
                    if (end >= 0) {
                        closed = !last.text.slice(end + 2).trim();
                        parts.push(last.text.slice(0, end));
                        break;
                    }
                    parts.push(last.text);
                }
                // An unfinished formula must not replace the rest of the note.
                if (!closed) continue;
                tex = parts.join('\n');
            }
            tex = tex.trim();
            if (tex && !near(line.from, last.to)) ranges.push(Decoration.replace({ widget: new MathWidget(tex, true), block: true }).range(line.from, last.to));
            n = last.number;
            continue;
        }
        if (!line.text.includes('$')) continue;
        for (const match of line.text.matchAll(INLINE_MATH)) {
            const from = line.from + match.index, to = from + match[0].length;
            if (near(from, to) || inCode(state, from)) continue;
            ranges.push(Decoration.replace({ widget: new MathWidget(match[1], false) }).range(from, to));
        }
    }
    if (typeof window.parseMarkdown === 'function') {
        syntaxTree(state).iterate({
            enter(node) {
                if (node.name !== 'Table') return;
                const first = doc.lineAt(node.from), last = doc.lineAt(node.to);
                if (!near(first.from, last.to)) ranges.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(first.from, last.to)), block: true }).range(first.from, last.to));
                return false;
            }
        });
        syntaxTree(state).iterate({
            enter(node) {
                if (node.name !== 'FencedCode') return;
                const info = node.node.getChild('CodeInfo');
                if (!info) return false;
                const language = doc.sliceString(info.from, info.to).trim().split(/\s+/)[0];
                if (language !== 'mermaid') return false;
                const text = node.node.getChild('CodeText');
                if (!text || near(node.from, node.to)) return false;
                const code = doc.sliceString(text.from, text.to).replace(/\n$/, '');
                if (!code.trim()) return false;
                ranges.push(Decoration.replace({ widget: new MermaidWidget(code), block: true }).range(node.from, node.to));
                return false;
            }
        });
    }
    return Decoration.set(ranges, true);
}
const mathField = StateField.define({
    create: mathDecorations,
    update: (value, tr) => (tr.docChanged || tr.selection || syntaxTree(tr.startState) !== syntaxTree(tr.state) ? mathDecorations(tr.state) : value),
    provide: field => EditorView.decorations.from(field)
});

function buildDecorations(view) {
    const { state } = view;
    const doc = state.doc;
    const selection = state.selection.ranges;
    const near = (from, to) => selection.some(range => range.from <= to && range.to >= from);
    const lineActive = (from, to) => {
        const first = doc.lineAt(from).number, last = doc.lineAt(Math.min(to, doc.length)).number;
        return selection.some(range => doc.lineAt(range.from).number <= last && doc.lineAt(range.to).number >= first);
    };
    const ranges = [];
    const add = (from, to, decoration) => { if (to >= from) ranges.push(decoration.range(from, to)); };
    const addLine = (pos, className) => ranges.push(lineClass(className).range(doc.lineAt(pos).from));
    const eachLine = (from, to, className) => {
        for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) ranges.push(lineClass(className).range(doc.line(n).from));
    };

    for (const { from, to } of view.visibleRanges) {
        syntaxTree(state).iterate({
            from, to,
            enter(node) {
                const name = node.name;
                let match;
                if ((match = /^ATXHeading([1-6])$/.exec(name))) { addLine(node.from, 'cm-h' + match[1]); return; }
                if (name === 'SetextHeading1' || name === 'SetextHeading2') { eachLine(node.from, node.to, 'cm-h' + name.slice(-1)); return; }
                if (name === 'HeaderMark') {
                    if (!lineActive(node.from, node.to)) {
                        const line = doc.lineAt(node.from);
                        add(node.from, Math.min(line.to, node.to + (doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0)), hide);
                    }
                    return;
                }
                if (name === 'Image' || name === 'URL') {
                    if (name === 'URL' && doc.lineAt(node.from).text.trim() !== doc.sliceString(node.from, node.to)) return;
                    if (selection.some(range => range.from < node.to && range.to > node.from)) return false;
                    const image = window.markdownImage(doc.sliceString(node.from, node.to));
                    if (image) add(node.from, node.to, Decoration.replace({ widget: new ImageWidget(image) }));
                    return false;
                }
                if (name === 'StrongEmphasis') add(node.from, node.to, mark('cm-strong'));
                else if (name === 'Emphasis') add(node.from, node.to, mark('cm-em'));
                else if (name === 'Strikethrough') add(node.from, node.to, mark('cm-strike'));
                else if (name === 'InlineCode') add(node.from, node.to, mark('cm-icode'));
                else if (name === 'EmphasisMark' || name === 'StrikethroughMark') {
                    const parent = node.node.parent;
                    if (parent && !near(parent.from, parent.to)) add(node.from, node.to, hide);
                } else if (name === 'CodeMark') {
                    const parent = node.node.parent;
                    if (parent && parent.name === 'InlineCode') { if (!near(parent.from, parent.to)) add(node.from, node.to, hide); }
                    else add(node.from, node.to, mark('cm-fence-mark'));
                } else if (name === 'Link') {
                    const marks = node.node.getChildren('LinkMark');
                    if (marks.length >= 2) {
                        add(marks[0].to, marks[1].from, mark('cm-link'));
                        if (!near(node.from, node.to)) { add(marks[0].from, marks[0].to, hide); add(marks[1].from, node.to, hide); }
                    }
                } else if (name === 'Blockquote') eachLine(node.from, node.to, 'cm-quote');
                else if (name === 'QuoteMark') {
                    if (!lineActive(node.from, node.to)) add(node.from, Math.min(doc.lineAt(node.from).to, node.to + (doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0)), hide);
                } else if (name === 'ListMark') {
                    const text = doc.sliceString(node.from, node.to);
                    const next = node.node.nextSibling;
                    if (next && next.name === 'Task' && /^[-*+]$/.test(text)) {
                        // The checkbox is the marker of a task: the dash and its space go away.
                        if (!lineActive(node.from, node.to)) add(node.from, Math.min(next.from, doc.lineAt(node.from).to), hide);
                    } else if (/^[-*+]$/.test(text)) { if (!lineActive(node.from, node.to)) add(node.from, node.to, Decoration.replace({ widget: new BulletWidget() })); }
                    else add(node.from, node.to, mark('cm-listnum'));
                } else if (name === 'TaskMarker') {
                    const checked = /x/i.test(doc.sliceString(node.from, node.to));
                    if (!lineActive(node.from, node.to)) add(node.from, node.to, Decoration.replace({ widget: new TaskWidget(checked) }));
                    if (checked) add(node.to, doc.lineAt(node.to).to, mark('cm-done'));
                } else if (name === 'HorizontalRule') {
                    if (!lineActive(node.from, node.to)) add(node.from, node.to, Decoration.replace({ widget: new RuleWidget() }));
                } else if (name === 'FencedCode' || name === 'CodeBlock') {
                    eachLine(node.from, node.to, 'cm-codeline');
                    addLine(node.from, 'cm-codeline-first');
                    addLine(node.to, 'cm-codeline-last');
                    if (name === 'FencedCode') {
                        const info = node.node.getChild('CodeInfo');
                        const text = node.node.getChild('CodeText');
                        if (info) add(info.from, info.to, mark('tok-annotation'));
                        if (text && text.to - text.from < 60000 && window.tokenizeCode) {
                            const source = doc.sliceString(text.from, text.to);
                            const language = info ? doc.sliceString(info.from, info.to).trim().split(/\s+/)[0].replace(/^js-cell$/, 'js') : '';
                            for (const token of window.tokenizeCode(source, language)) add(text.from + token.start, text.from + token.end, mark('tok-' + token.type));
                        }
                    }
                    return name === 'FencedCode' ? false : undefined;
                } else if (name === 'Table') eachLine(node.from, node.to, 'cm-tableline');
            }
        });
    }
    return Decoration.set(ranges, true);
}

const liveDecorations = ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = buildDecorations(view); }
    update(update) {
        // Rebuilding hide/show widgets while Shift+arrows extends the selection rewrites the DOM under the caret
        // and the selection collapses or stops growing. Keep the current widgets until the selection is finished.
        const selecting = update.selectionSet && !update.docChanged && !update.state.selection.main.empty;
        if (selecting) return;
        const relabeled = update.transactions.some(tr => tr.effects.some(effect => effect.is(relabel)));
        if (relabeled || update.docChanged || update.selectionSet || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = buildDecorations(update.view);
    }
}, { decorations: plugin => plugin.decorations });

// Find matches (Cmd/Ctrl+F). The bar itself lives outside the editor and pushes ranges in.
const setFindMarks = StateEffect.define();
const findField = StateField.define({
    create() { return Decoration.none; },
    update(marks, tr) {
        marks = marks.map(tr.changes);
        for (const effect of tr.effects) if (effect.is(setFindMarks)) marks = effect.value;
        return marks;
    },
    provide: field => EditorView.decorations.from(field)
});

// Mod-i in the default keymap selects the parent syntax node; the app uses it for italics.
const keys = defaultKeymap.filter(binding => binding.key !== 'Mod-i');
const chrome = new Compartment();
function chromeExt() {
    return [
        placeholder(tr('editor.placeholder')),
        EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'sentences', 'aria-label': tr('Редактор Markdown'), 'aria-multiline': 'true' })
    ];
}

function attach(textarea, host) {
    const nativeValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    const selection = (start, end, direction) => direction === 'backward'
        ? { anchor: end, head: start } : { anchor: start, head: end };
    let silent = false;
    const extensions = [
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        // The toolbar floats over the document, so CSS scroll-padding alone
        // doesn't protect the caret when CodeMirror scrolls it into view.
        EditorView.scrollMargins.of(() => ({ bottom: 80 })),
        markdown({ base: markdownLanguage, extensions: [GFM] }),
        liveDecorations,
        findField,
        cellField,
        mathField,
        keymap.of([{ key: 'Shift-Enter', run: runCell }, { key: 'Mod-Enter', run: runCell }, ...keys, ...historyKeymap, indentWithTab]),
        chrome.of(chromeExt()),
        EditorView.updateListener.of(update => {
            if (update.docChanged && !silent) {
                nativeValue.set.call(textarea, update.state.doc.toString());
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                const cell = cellAtCursor(update.state);
                if (cell && cell.auto) notebook().autoRun(notebook().docId(), cell.index, cell.code);
            } else if (update.selectionSet) {
                textarea.dispatchEvent(new Event('select'));
            }
        }),
        EditorView.domEventHandlers({
            focus: () => { textarea.dispatchEvent(new FocusEvent('focus')); },
            blur: () => { textarea.dispatchEvent(new FocusEvent('blur')); },
            click: () => { textarea.dispatchEvent(new Event('click')); },
            keyup: () => { textarea.dispatchEvent(new Event('keyup')); }
        })
    ];
    const create = (doc, selection) => EditorState.create({ doc, selection, extensions });
    const initial = selection(textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection);
    const view = new EditorView({ state: create(textarea.value, initial), parent: host });
    const select = (start, end, direction) => view.dispatch({
        selection: selection(Math.min(start, end, view.state.doc.length), Math.min(end, view.state.doc.length), direction),
        scrollIntoView: true
    });
    const setFind = ranges => {
        const doc = view.state.doc.length;
        const marks = [];
        for (const range of ranges || []) {
            const from = Math.max(0, Math.min(range.from, doc));
            const to = Math.max(from, Math.min(range.to, doc));
            if (to > from) marks.push(Decoration.mark({ class: range.current ? 'cm-find-current' : 'cm-find' }).range(from, to));
        }
        view.dispatch({ effects: setFindMarks.of(Decoration.set(marks, true)) });
    };

    // The hidden <textarea> stays the app's model: reads and writes are redirected to the editor.
    const define = (key, descriptor) => Object.defineProperty(textarea, key, { configurable: true, ...descriptor });
    define('value', {
        get: () => view.state.doc.toString(),
        set: value => {
            nativeValue.set.call(textarea, String(value));
            silent = true; view.setState(create(String(value))); silent = false;
        }
    });
    define('selectionStart', { get: () => view.state.selection.main.from });
    define('selectionEnd', { get: () => view.state.selection.main.to });
    define('selectionDirection', { get: () => view.state.selection.main.anchor > view.state.selection.main.head ? 'backward' : 'forward' });
    define('setSelectionRange', { value: select });
    define('setRangeText', { value: (text, start, end, mode) => {
        const from = start === undefined ? view.state.selection.main.from : start, to = end === undefined ? view.state.selection.main.to : end;
        view.dispatch({ changes: { from, to, insert: text } });
        if (mode === 'end') select(from + text.length, from + text.length);
        else if (mode === 'select') select(from, from + text.length);
    } });
    define('focus', { value: () => view.focus() });
    define('blur', { value: () => view.contentDOM.blur() });
    define('scrollTop', { get: () => view.scrollDOM.scrollTop, set: value => { view.scrollDOM.scrollTop = value; } });
    const onLanguage = () => view.dispatch({ effects: [chrome.reconfigure(chromeExt()), relabel.of(null)] });
    window.addEventListener('fgs-language', onLanguage);

    return {
        view,
        setFind,
        destroy() {
            window.removeEventListener('fgs-language', onLanguage);
            const doc = view.state.doc.toString();
            const { from, to } = view.state.selection.main;
            const direction = textarea.selectionDirection;
            for (const key of ['value', 'selectionStart', 'selectionEnd', 'selectionDirection', 'setSelectionRange', 'setRangeText', 'focus', 'blur', 'scrollTop']) delete textarea[key];
            if (textarea.value !== doc) nativeValue.set.call(textarea, doc);
            textarea.setSelectionRange(from, to, direction);
            view.destroy();
        }
    };
}

export { attach };
