// ==FgsPlugin==
// @name        Exildraw
// @version     3.1
// @description Доска для набросков в духе Excalidraw: бесконечный холст, перо с нажимом Apple Pencil, линии, стрелки, фигуры, текст. Рисунок вставляется в заметку как SVG и открывается для правки по клику.
// @author      FgSNotes
// ==/FgsPlugin==
//
// Кнопка «Рисунок» открывает доску. «Вставить» кладёт в заметку картинку вида ![exildraw](data:image/svg+xml;base64,…).
// Сама сцена хранится внутри SVG, поэтому рисунок можно открыть и поправить.
//
// Стилус: толщина следует за нажимом. Двойной тап переключает Перо и Ластик. После стилуса касания пальцем не рисуют ~1.5 с.
// Два пальца: сдвиг и масштаб. Инструмент «Рука» или пробел: сдвиг одним пальцем или мышью.

const MARK = 'exildraw';
const INKS = [
    ['Основной', null], ['Коралловый', '#fa6864'], ['Янтарный', '#f8ae43'], ['Мятный', '#45c991'],
    ['Синий', '#579dff'], ['Фиолетовый', '#b48afb']
];
const WIDTHS = [2, 4, 7];
const TOOLS = [
    ['pen', 'Перо', '1'], ['erase', 'Ластик', '2'], ['line', 'Линия', 'L'], ['arrow', 'Стрелка', 'A'],
    ['rect', 'Прямоугольник', 'R'], ['ellipse', 'Эллипс', 'O'], ['text', 'Текст', 'T'], ['hand', 'Рука', 'H']
];
// Common stroke weight and optical size across the drawing tools.
const GLYPHS = {
    pen: '<path d="m4 15 11-11a2.1 2.1 0 0 1 3 0l2 2a2.1 2.1 0 0 1 0 3L9 20l-6 1zM13 6l5 5M4 15l5 5"/>',
    erase: '<path d="M8 20h12M6 17l-2-2a2.1 2.1 0 0 1 0-3l8-8a2.1 2.1 0 0 1 3 0l5 5a2.1 2.1 0 0 1 0 3l-8 8H9zM8 8l8 8"/>',
    line: '<path d="M5 19 19 5"/>',
    arrow: '<path d="M4.5 19.5 19 5M8.5 5H19v10.5"/>',
    rect: '<rect x="3" y="4.5" width="18" height="15" rx="2.8"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="9" ry="8"/>',
    text: '<path d="M4.5 8V4.5h15V8M12 5v14.5m-4 0h8"/>',
    hand: '<path d="M7.1 12V6a1.65 1.65 0 1 1 3.3 0v4.2-6.1a1.65 1.65 0 1 1 3.3 0v6.2-5a1.65 1.65 0 0 1 3.3 0v6.1-3.5a1.65 1.65 0 1 1 3.3 0v6.2c0 4.5-2.8 7.3-7.1 7.3-2.6 0-4.3-.9-6-3.1l-4.1-5.7c-1.6-2.2.9-3.7 2.4-2.2L7.1 12Z"/>',
    undo: '<path d="m9 5-6 6 6 6M3.5 11H15a5.5 5.5 0 0 1 5.5 5.5V19"/>',
    redo: '<path d="m15 5 6 6-6 6m5.5-6H9a5.5 5.5 0 0 0-5.5 5.5V19"/>',
    clear: '<path d="M3.5 6h17M9 6V3.5h6V6M5.5 6l.9 13c.1 1 .8 1.5 1.8 1.5h7.6c1 0 1.7-.5 1.8-1.5l.9-13M10 10v6.5m4-6.5v6.5"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    insert: '<path d="m4.5 12.5 5 5L20 6.5" stroke-width="2.3"/>',
    'zoom-out': '<path d="M5 12h14"/>',
    'zoom-in': '<path d="M5 12h14M12 5v14"/>',
    fit: '<path d="M4 9V5.5Q4 4 5.5 4H9m6 0h3.5Q20 4 20 5.5V9M4 15v3.5Q4 20 5.5 20H9m6 0h3.5q1.5 0 1.5-1.5V15"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
    grid: '<path stroke-width="3" d="M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01"/>'
};
const glyph = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS[name]}</svg>`;
const tr = (key, vars) => typeof t === 'function' ? t(key, vars) : key;
const FONT = '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
const HISTORY = 200;
const ZOOM_MIN = 0.25, ZOOM_MAX = 4, GRID = 32;
const PALM_MS = 1500;
// Earlier files stored the four built-in themes' ink as a literal colour.
const legacyInk = new Set(['#f3f4f6', '#1c1d22', '#dfe1e5', '#27282e']);
const followsTheme = el => el.autoInk ?? legacyInk.has(el.color);

// Paper and ink follow the editor theme (--card-bg / --text-color), same island as the note pane.
function themeSurface() {
    const style = getComputedStyle(document.documentElement);
    const read = name => (style.getPropertyValue(name) || '').trim();
    const paper = read('--card-bg') || '#27282c';
    const ink = read('--text-color') || '#dfe1e5';
    const dark = !String(document.documentElement.dataset.theme).endsWith('light');
    return { paper, ink, dark };
}

fgs.addStyle(`
.plugin-view:has(.exd-back) { overflow: hidden; border-radius: var(--pane-radius); background: var(--tab-fill); }
.plugin-view-body:has(> .exd-back) { position: relative; flex: 1; }
.exd-back { position: absolute; inset: 0; isolation: isolate; container: board / size; color: var(--text-color); user-select: none; -webkit-user-select: none; }
.exd-stage, .exd-paper, .exd-paper canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; -webkit-touch-callout: none; }
.exd-stage { overflow: hidden; }
.exd-live { cursor: crosshair; }
.exd-live.hand { cursor: grab; }
.exd-live.hand.dragging { cursor: grabbing; }
.exd-text {
    position: absolute; min-width: 2em; max-width: 100%; padding: 0; border: 0;
    border-radius: 2px; outline: 1px solid var(--accent-color); outline-offset: 5px;
    background: transparent; resize: none; line-height: 1.2; font-family: ${FONT}; user-select: text; -webkit-user-select: text;
}
.exd-hint { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 12px; pointer-events: none; }
.exd-hint svg { width: 138px; height: 62px; color: var(--link-color); }
.exd-hint span { color: var(--text-muted); font-weight: 500; font-size: 14px; letter-spacing: -.012em; }

/* All clusters float above a single uninterrupted paper surface. */
.exd-dock {
    --edge-space: 18px; --target: 38px; --spacing: 2px;
    position: absolute; inset-inline: var(--edge-space); display: grid;
    grid-template-columns: 1fr auto 1fr; align-items: center; gap: 10px;
    pointer-events: none;
}
.exd-top { top: var(--edge-space); }
.exd-bottom { bottom: var(--edge-space); }
.exd-dock > * { pointer-events: auto; }
.exd-panel, .exd-actions { display: flex; align-items: center; gap: var(--spacing); }
.exd-panel {
    position: relative; width: max-content; padding: 5px; border-radius: 999px;
    background: var(--raised); box-shadow: var(--shadow-float);
}
[data-liquid-glass]:not([data-liquid-glass="off"]) .exd-panel {
    background: var(--lg-sheen), color-mix(in srgb, var(--raised) 86%, transparent);
    backdrop-filter: blur(15px) saturate(1.35);
    box-shadow: var(--lg-edge), var(--lg-lift);
}
.exd-actions, .exd-view { justify-self: end; }
.exd-actions { gap: 8px; }
.exd-dock button, .exd-custom {
    position: relative; padding: 0; width: var(--target); height: var(--target); border-radius: 999px;
    color: var(--text-color); background: transparent; touch-action: manipulation;
}
.exd-dock button:disabled { opacity: .35; }
.exd-dock svg { width: 19px; height: 19px; pointer-events: none; }
.exd-tools svg { width: 21px; height: 21px; }
.exd-divider { width: 1px; height: 20px; margin-inline: 5px; background: color-mix(in srgb, currentColor 17%, transparent); }
@media (hover: hover) {
    .exd-dock button:enabled:hover { background-color: var(--fill-hover); }
    .exd-dock [data-action="clear"]:enabled:hover { color: var(--danger-color); }
    .exd-dock .exd-sw:hover::before { transform: scale(1.12); }
}
.exd-tools [aria-pressed="true"], .exd-tools [aria-pressed="true"]:enabled:hover, .exd-dock .exd-insert {
    background: linear-gradient(160deg, rgb(255 255 255 / .15), transparent 70%), var(--accent-color);
    color: var(--accent-text); box-shadow: inset 0 1px 0 rgb(255 255 255 / .34), 0 1px 4px #0002;
}
.exd-actions .exd-insert { width: auto; height: calc(var(--target) + 6px); padding: 0 17px 0 14px; gap: 6px; font-size: 13px; font-weight: 600; white-space: nowrap; }
.exd-actions .exd-insert:enabled:hover { background-color: var(--accent-color); filter: brightness(1.08); }
.exd-actions .exd-insert:disabled { opacity: .62; }
.exd-actions .exd-panel { padding: 3px; }
.exd-dock [data-action="zoom"] { width: 56px; font-variant-numeric: tabular-nums; font-weight: 550; font-size: 13px; }
.exd-view [aria-pressed="true"] { color: var(--link-color); }
.exd-palette { padding-inline: 10px; }
.exd-palette button, .exd-custom { width: min(33px, var(--target)); display: grid; place-items: center; }
.exd-sw::before, .exd-custom::before {
    content: ''; width: 22px; height: 22px; border-radius: 50%; background: var(--c);
    box-shadow: inset 0 1px 1px #fff5, inset 0 -1px 2px #0002, 0 1px 2px #0001;
}
.exd-custom { --c: conic-gradient(#fa6864, #ffca50, #45c991, #54cee8, #579dff, #b48afb, #ff67a6, #fa6864); }
.exd-custom input { position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; opacity: 0; }
.exd-custom:focus-within { outline: 2px solid var(--accent-color); }
.exd-palette .exd-sw:enabled:hover { background: transparent; }
.exd-palette .exd-sw[aria-pressed="true"]::before, .exd-custom.is-selected::before { outline: 2px solid var(--text-color); outline-offset: 2px; }
.exd-palette .exd-wd { height: min(33px, var(--target)); }
.exd-wd i { display: block; width: var(--dot); height: var(--dot); background: currentColor; border-radius: 100%; }
.exd-wd[aria-pressed="true"] { background: var(--fill-hover); }
.exd-wd[aria-pressed="true"] i { background: var(--link-color); }
.exd-confirm {
    position: absolute; inset: 0; margin: auto; height: max-content; width: min(315px, 94%);
    text-align: center; padding: 22px; background: var(--raised); border: 0; color: var(--text-color);
    border-radius: 22px; box-shadow: var(--shadow-float);
}
.exd-confirm strong { font-size: 16px; }
.exd-confirm p { color: var(--text-muted); font-size: 13px; line-height: 1.45; margin: 8px 0 18px; }
.exd-confirm form { display: flex; gap: 8px; }
.exd-confirm button { border-radius: 20px; background: var(--fill); height: 38px; flex: 1; font-size: 13px; font-weight: 550; }
.exd-confirm .exd-discard { color: var(--danger-color); }
.exd-confirm button:hover { background: var(--fill-hover); }
.exd-confirm::backdrop { background: var(--overlay); }
@media (prefers-reduced-motion: no-preference) {
    .exd-dock button, .exd-sw::before { transition: transform .16s var(--ease-out), background-color .16s, color .16s; }
    .exd-dock button:active:enabled { transform: scale(.91); }
}
@media (max-width: 720px), (hover: none) and (pointer: coarse) {
    .workspace:has(.exd-back) .sidebar-toolbar { display: none; }
    .exd-panel { background: var(--m-shine), var(--m-glass); box-shadow: var(--m-depth); backdrop-filter: blur(18px); }
}
@container board (max-width: 780px) {
    .exd-dock { --edge-space: 12px; grid-template-columns: 1fr 1fr; }
    .exd-tools, .exd-palette { grid-column: 1 / -1; justify-self: center; }
    .exd-tools { grid-row: 2; }
    .exd-actions { grid-column: 2; grid-row: 1; }
    .exd-palette { grid-row: 2; }
    .exd-view { grid-column: 2; grid-row: 1; }
}
@container board (max-width: 420px) {
    .exd-dock { --target: clamp(29px, 11.2cqw, 42px); --spacing: 0px; --edge-space: 8px; gap: 8px; }
    .exd-palette { padding-inline: 6px; }
    .exd-palette button, .exd-custom { width: min(35px, 9.1cqw); }
    .exd-divider { margin-inline: 3px; }
    .exd-actions .exd-insert { padding-inline: 12px; }
    .exd-tools svg { width: 19px; height: 19px; }
    .exd-sw::before, .exd-custom::before { width: min(22px, 6cqw); height: min(22px, 6cqw); }
}
@container board (max-width: 320px) {
    .exd-actions .exd-insert span { display: none; }
    .exd-dock { --target: 10.7cqw; }
    .exd-dock [data-action="zoom"] { width: 43px; font-size: 11px; }
}
@container board (max-height: 415px) {
    .exd-hint { display: none; }
    .exd-dock { --target: min(32px, 10.7cqw); --edge-space: 8px; gap: 6px; }
}
@media (prefers-contrast: more), (prefers-reduced-transparency: reduce) {
    .exd-panel { background: var(--raised); backdrop-filter: none; }
}
`);

const escapeXml = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const toBase64 = text => btoa(unescape(encodeURIComponent(text)));
const fromBase64 = data => decodeURIComponent(escape(atob(data)));
const round = value => Math.round(value * 10) / 10;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function textBox(element) {
    const lines = element.text.split('\n');
    return [element.x1, element.y1, element.x1 + Math.max(...lines.map(line => line.length)) * element.size * 0.62, element.y1 + lines.length * element.size * 1.2];
}
function bounds(element) {
    if (element.type === 'pen') {
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        for (const [x, y] of element.points) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
        return box;
    }
    if (element.type === 'text') return textBox(element);
    return [Math.min(element.x1, element.x2), Math.min(element.y1, element.y2), Math.max(element.x1, element.x2), Math.max(element.y1, element.y2)];
}
function sceneBounds(scene) {
    if (!scene.length) return [0, 0, 400, 300];
    return scene.map(bounds).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
}
function arrowHead(element) {
    const angle = Math.atan2(element.y2 - element.y1, element.x2 - element.x1), size = 12 + element.width * 2;
    return [-0.45, 0.45].map(turn => [element.x2 - size * Math.cos(angle + turn), element.y2 - size * Math.sin(angle + turn)]);
}
function penPath(points) {
    if (points.length === 1) return `M${points[0][0]} ${points[0][1]}l0.01 0`;
    let d = `M${points[0][0]} ${points[0][1]}`;
    for (let i = 1; i < points.length - 1; i++) {
        const mx = round((points[i][0] + points[i + 1][0]) / 2), my = round((points[i][1] + points[i + 1][1]) / 2);
        d += `Q${points[i][0]} ${points[i][1]} ${mx} ${my}`;
    }
    const last = points[points.length - 1];
    return d + `L${last[0]} ${last[1]}`;
}
function pressurePath(element) {
    const points = element.points, count = points.length;
    const raw = points.map(p => element.width / 2 * (0.35 + 1.3 * Math.pow(p[2] === undefined ? 0.5 : p[2], 0.7)));
    const radius = raw.map((_, i) => {
        let sum = 0, used = 0;
        for (let j = Math.max(0, i - 2); j <= Math.min(count - 1, i + 2); j++) { sum += raw[j]; used++; }
        return sum / used;
    });
    if (count === 1) { const [x, y] = points[0], r = round(radius[0]); return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`; }
    const left = [], right = [];
    points.forEach(([x, y], i) => {
        const a = points[Math.max(0, i - 1)], b = points[Math.min(count - 1, i + 1)];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / length * radius[i], ny = (b[0] - a[0]) / length * radius[i];
        left.push(`${round(x + nx)} ${round(y + ny)}`);
        right.unshift(`${round(x - nx)} ${round(y - ny)}`);
    });
    const end = round(radius[count - 1]), start = round(radius[0]);
    return `M${left.join('L')}A${end} ${end} 0 0 0 ${right.join('L')}A${start} ${start} 0 0 0 ${left[0]}Z`;
}

function paint(ctx, element, ink) {
    ctx.strokeStyle = ctx.fillStyle = followsTheme(element) ? ink : element.color;
    ctx.lineWidth = element.width;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    if (element.type === 'pen') {
        if (element.pressure) ctx.fill(new Path2D(pressurePath(element)));
        else ctx.stroke(new Path2D(penPath(element.points)));
    } else if (element.type === 'line' || element.type === 'arrow') {
        ctx.moveTo(element.x1, element.y1); ctx.lineTo(element.x2, element.y2);
        if (element.type === 'arrow') for (const [x, y] of arrowHead(element)) { ctx.moveTo(element.x2, element.y2); ctx.lineTo(x, y); }
        ctx.stroke();
    } else if (element.type === 'rect') ctx.strokeRect(Math.min(element.x1, element.x2), Math.min(element.y1, element.y2), Math.abs(element.x2 - element.x1), Math.abs(element.y2 - element.y1));
    else if (element.type === 'ellipse') {
        ctx.ellipse((element.x1 + element.x2) / 2, (element.y1 + element.y2) / 2, Math.abs(element.x2 - element.x1) / 2 || 1, Math.abs(element.y2 - element.y1) / 2 || 1, 0, 0, Math.PI * 2);
        ctx.stroke();
    } else if (element.type === 'text') {
        ctx.font = `${element.size}px ${FONT}`;
        ctx.textBaseline = 'top';
        element.text.split('\n').forEach((line, i) => ctx.fillText(line, element.x1, element.y1 + i * element.size * 1.2));
    }
}

function toSvg(scene, paper = '#ffffff') {
    const box = sceneBounds(scene);
    const pad = 24;
    const x = Math.floor(box[0] - pad), y = Math.floor(box[1] - pad), w = Math.max(1, Math.ceil(box[2] - box[0] + pad * 2)), h = Math.max(1, Math.ceil(box[3] - box[1] + pad * 2));
    const common = el => `stroke="${el.color}" stroke-width="${el.width}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
    const body = scene.map(el => {
        if (el.type === 'pen') return el.pressure ? `<path d="${pressurePath(el)}" fill="${el.color}"/>` : `<path d="${penPath(el.points)}" ${common(el)}/>`;
        if (el.type === 'line') return `<line x1="${el.x1}" y1="${el.y1}" x2="${el.x2}" y2="${el.y2}" ${common(el)}/>`;
        if (el.type === 'arrow') { const [a, b] = arrowHead(el); return `<path d="M${el.x1} ${el.y1}L${el.x2} ${el.y2}M${el.x2} ${el.y2}L${a[0]} ${a[1]}M${el.x2} ${el.y2}L${b[0]} ${b[1]}" ${common(el)}/>`; }
        if (el.type === 'rect') return `<rect x="${Math.min(el.x1, el.x2)}" y="${Math.min(el.y1, el.y2)}" width="${Math.abs(el.x2 - el.x1)}" height="${Math.abs(el.y2 - el.y1)}" ${common(el)}/>`;
        if (el.type === 'ellipse') return `<ellipse cx="${(el.x1 + el.x2) / 2}" cy="${(el.y1 + el.y2) / 2}" rx="${Math.abs(el.x2 - el.x1) / 2}" ry="${Math.abs(el.y2 - el.y1) / 2}" ${common(el)}/>`;
        const lines = el.text.split('\n').map((line, i) => `<tspan x="${el.x1}" dy="${i ? el.size * 1.2 : 0}">${escapeXml(line)}</tspan>`).join('');
        return `<text x="${el.x1}" y="${el.y1}" dominant-baseline="hanging" font-family='${FONT.replace(/"/g, '&quot;')}' font-size="${el.size}" fill="${el.color}">${lines}</text>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"><metadata id="${MARK}">${escapeXml(JSON.stringify(scene))}</metadata><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(paper)}"/>${body}</svg>`;
}
function fromSvg(svg) {
    const match = /<metadata id="exildraw">([\s\S]*?)<\/metadata>/.exec(svg);
    if (!match) return [];
    try { return JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).filter(Boolean); } catch { return []; }
}

function segmentDistance([x, y], [x1, y1], [x2, y2]) {
    const dx = x2 - x1, dy = y2 - y1, span = dx * dx + dy * dy;
    const k = span ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / span)) : 0;
    return Math.hypot(x - x1 - k * dx, y - y1 - k * dy);
}
function polylineDistance(point, line) {
    if (line.length === 1) return Math.hypot(point[0] - line[0][0], point[1] - line[0][1]);
    let best = Infinity;
    for (let i = 1; i < line.length; i++) best = Math.min(best, segmentDistance(point, line[i - 1], line[i]));
    return best;
}
function touches(element, point) {
    const slack = element.width / 2 + 8;
    if (element.type === 'text') {
        const [x1, y1, x2, y2] = textBox(element);
        return point[0] >= x1 - slack && point[0] <= x2 + slack && point[1] >= y1 - slack && point[1] <= y2 + slack;
    }
    if (element.type === 'pen') return polylineDistance(point, element.points) <= slack + (element.pressure ? element.width / 2 : 0);
    const { x1, y1, x2, y2 } = element;
    if (element.type === 'rect') return polylineDistance(point, [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]) <= slack;
    if (element.type === 'ellipse') {
        const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2;
        const outline = Array.from({ length: 49 }, (_, i) => [cx + rx * Math.cos(i / 48 * Math.PI * 2), cy + ry * Math.sin(i / 48 * Math.PI * 2)]);
        return polylineDistance(point, outline) <= slack;
    }
    return polylineDistance(point, [[x1, y1], [x2, y2]]) <= slack;
}

const imagePattern = () => /!\[exildraw\]\(data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)\)/g;
function drawings(text) {
    const found = [];
    for (const m of text.matchAll(imagePattern())) found.push({ from: m.index, to: m.index + m[0].length, data: m[1] });
    return found;
}

function openBoard(existing) {
    const origin = { note: fgs.documents().find(doc => doc.active) || null, cursor: fgs.editor.cursor() };
    const key = existing ? `edit:${existing.data.length}:${existing.data.slice(-24)}` : 'new';
    let cleanup = () => {};
    fgs.openTab({ key, title: tr(existing ? 'Рисунок (правка)' : 'Новый рисунок'), icon: 'drawing', onClose: () => cleanup(), render: (element, tab) => { cleanup = mountBoard(element, tab, existing, origin); } });
}

function mountBoard(host, tab, existing, origin) {
    const draftSaved = existing ? null : fgs.storage.get('draft', null);
    const saved = existing ? fromSvg(fromBase64(existing.data)) : [];
    let scene = draftSaved && draftSaved.length ? draftSaved : saved;
    let past = [], future = [];
    let surface = themeSurface();
    let tool = 'pen', color = surface.ink, width = WIDTHS[1];
    let draft = null, typing = null, frame = 0, hover = null;
    let activePointer = null, stylusSeen = false, stylusTimer = 0, spaceDown = false;
    let lastPenTap = null, gridVisible = true;
    let camera = { x: 0, y: 0, zoom: 1 };
    let pan = null, pinch = null;
    if (scene !== saved) fgs.notify(tr('Восстановлен несохранённый рисунок'));

    const back = document.createElement('div');
    back.className = 'exd-back';
    back.innerHTML = `
      <div class="exd-stage">
        <div class="exd-paper">
          <canvas class="exd-base" aria-hidden="true"></canvas>
          <canvas class="exd-live" aria-label="Холст" tabindex="0"></canvas>
        </div>
        <div class="exd-hint" aria-hidden="true">
          <svg viewBox="0 0 138 62" fill="none" stroke-linecap="round" stroke-linejoin="round">
            <path d="M7 43c9-14 40-35 47-27 8 10-45 44-27 40 15-3 42-38 48-31 6 6-20 23-10 23 8 0 24-19 31-13 3 3-4 8 8 6" stroke="currentColor" stroke-width="3.6"/>
            <g stroke="var(--text-muted)" stroke-width="2.4">
              <path d="m105 41 2.4-11.4 18.2-18.2q3-3 6 .1l2.8 2.8q3 3 0 6L116.2 38.5 105 41Zm2.4-11.4 8.8 8.9m5.2-22.9 8.8 8.9"/>
              <path d="m106 35.6 4.4 4.4" stroke="currentColor"/>
            </g>
          </svg>
          <span>Начните рисовать</span>
        </div>
      </div>
      <div class="exd-dock exd-top">
        <div class="exd-panel exd-history" role="group" aria-label="История"></div>
        <div class="exd-panel exd-tools" data-scrub role="group" aria-label="Инструменты"></div>
        <div class="exd-actions"><div class="exd-panel"></div></div>
      </div>
      <div class="exd-dock exd-bottom">
        <div class="exd-panel exd-zoom" role="group" aria-label="Масштаб"></div>
        <div class="exd-panel exd-palette" data-scrub role="group" aria-label="Цвет и толщина"></div>
        <div class="exd-panel exd-view" role="group" aria-label="Вид холста"></div>
      </div>
      <dialog class="exd-confirm" aria-label="Закрыть рисунок?">
        <strong>Закрыть рисунок?</strong>
        <p>Несохранённые изменения будут потеряны.</p>
        <form method="dialog">
          <button autofocus>Отмена</button>
          <button class="exd-discard" value="discard">Закрыть</button>
        </form>
      </dialog>`;
    const find = name => back.querySelector('.exd-' + name);
    const stage = find('stage'), paper = find('paper'), hint = find('hint'), confirmClose = find('confirm');
    const baseCanvas = find('base'), canvas = find('live');
    const base = baseCanvas.getContext('2d'), live = canvas.getContext('2d');
    let viewW = 1, viewH = 1, dpr = 1;

    // The editor deliberately skips plugin content when translating the page.
    const labels = new Map([...back.querySelectorAll('[aria-label]')].map(node => [node, [node.getAttribute('aria-label')]]));
    const captions = new Map([...back.querySelectorAll('.exd-hint span, .exd-confirm strong, .exd-confirm p, .exd-confirm button')]
        .map(node => [node, node.textContent]));
    function translateBoard() {
        for (const [node, [key, shortcut]] of labels) {
            const text = tr(key, { n: node.dataset.width });
            node.setAttribute('aria-label', text);
            if (node.matches('button, input')) node.title = text + (shortcut ? '  ·  ' + shortcut : '');
        }
        for (const [node, key] of captions) node.textContent = tr(key);
        tab.setTitle(tr(existing ? 'Рисунок (правка)' : 'Новый рисунок'));
    }
    function button(name, label, onClick, shortcut = '') {
        const node = document.createElement('button');
        node.type = 'button';
        labels.set(node, [label, shortcut]);
        if (name) {
            node.dataset.action = name;
            if (GLYPHS[name]) node.innerHTML = glyph(name);
        }
        node.addEventListener('click', onClick);
        return node;
    }
    const separator = () => Object.assign(document.createElement('span'), { className: 'exd-divider' });
    function chooseTool(next) {
        commitText();
        tool = next;
        sync();
        queueLive();
    }
    const toolButtons = TOOLS.map(([id, label, key]) => {
        const b = button(id, label, () => chooseTool(id), key);
        b.dataset.tool = id;
        b.setAttribute('aria-keyshortcuts', key);
        return b;
    });
    const undoButton = button('undo', 'Отменить действие', () => { commitText(); if (past.length) { future.push(scene); scene = past.pop(); changed(); } });
    const redoButton = button('redo', 'Повторить действие', () => { commitText(); if (future.length) { past.push(scene); scene = future.pop(); changed(); } });
    const clearButton = button('clear', 'Очистить холст', () => { commitText(); if (scene.length) commit([]); });
    const closeButton = button('close', 'Закрыть', close, 'Esc');
    const insertButton = button('insert', existing ? 'Сохранить' : 'Вставить', insert);
    insertButton.className = 'exd-insert';
    const caption = document.createElement('span');
    captions.set(caption, existing ? 'Сохранить' : 'Вставить');
    insertButton.append(caption);
    find('history').append(undoButton, redoButton, clearButton);
    find('tools').append(...toolButtons.slice(0, 2), separator(), ...toolButtons.slice(2));
    find('actions').querySelector('.exd-panel').append(closeButton);
    find('actions').append(insertButton);

    const changeZoom = factor => {
        const rect = canvas.getBoundingClientRect();
        zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
    };
    const zoomOut = button('zoom-out', 'Уменьшить', () => changeZoom(1 / 1.25));
    const zoomButton = button('zoom', 'Сбросить масштаб', () => changeZoom(1 / camera.zoom));
    const zoomIn = button('zoom-in', 'Увеличить', () => changeZoom(1.25));
    const fitButton = button('fit', 'По размеру рисунка', fitToScene);
    const gridButton = button('grid', 'Сетка', () => { gridVisible = !gridVisible; redraw(); });
    find('zoom').append(zoomOut, zoomButton, zoomIn);
    find('view').append(gridButton, fitButton);

    const custom = document.createElement('label');
    custom.className = 'exd-custom';
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.value = '#21aabe';
    labels.set(picker, ['Свой цвет']);
    custom.append(picker);
    picker.addEventListener('input', () => { color = picker.value; sync(); });
    const swatches = INKS.map(([name, ink]) => {
        const b = button('', name, () => { color = b.dataset.color; sync(); });
        b.className = 'exd-sw';
        b.dataset.scrubSet = 'color';
        b.dataset.color = ink || surface.ink;
        b.style.setProperty('--c', b.dataset.color);
        return b;
    });
    const widths = WIDTHS.map(w => {
        const b = button('', 'Толщина {n} пикс.', () => { width = w; sync(); });
        b.className = 'exd-wd';
        b.dataset.scrubSet = 'width';
        b.dataset.width = w;
        b.innerHTML = `<i style="--dot:${w * 2 + 1}px"></i>`;
        return b;
    });
    find('palette').append(...swatches, custom, separator(), ...widths);
    confirmClose.addEventListener('close', () => { if (confirmClose.returnValue === 'discard') discard(); });

    function screenToWorld(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        return [round(camera.x + (clientX - rect.left) / camera.zoom), round(camera.y + (clientY - rect.top) / camera.zoom)];
    }
    function point(event, pressured) {
        const p = screenToWorld(event.clientX, event.clientY);
        if (pressured) p.push(Math.round((event.pressure || 0.5) * 1000) / 1000);
        return p;
    }
    function setCamera(next) {
        camera = { x: next.x, y: next.y, zoom: clamp(next.zoom, ZOOM_MIN, ZOOM_MAX) };
        drawBase();
        queueLive();
        syncZoom();
    }
    function zoomAt(clientX, clientY, factor) {
        const before = screenToWorld(clientX, clientY);
        const zoom = clamp(camera.zoom * factor, ZOOM_MIN, ZOOM_MAX);
        const rect = canvas.getBoundingClientRect();
        setCamera({ zoom, x: before[0] - (clientX - rect.left) / zoom, y: before[1] - (clientY - rect.top) / zoom });
    }
    function fitToScene() {
        const box = sceneBounds(scene);
        const pad = find('top').offsetHeight + 34;
        const zoom = clamp(Math.min((viewW - 72) / Math.max(1, box[2] - box[0]),
            (viewH - 2 * pad) / Math.max(1, box[3] - box[1])), ZOOM_MIN, ZOOM_MAX);
        setCamera({ zoom, x: (box[0] + box[2]) / 2 - viewW / (2 * zoom), y: (box[1] + box[3]) / 2 - viewH / (2 * zoom) });
    }
    function resize() {
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        viewW = Math.max(1, Math.floor(rect.width));
        viewH = Math.max(1, Math.floor(rect.height));
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (const node of [baseCanvas, canvas]) {
            node.width = Math.floor(viewW * dpr);
            node.height = Math.floor(viewH * dpr);
        }
        base.setTransform(dpr, 0, 0, dpr, 0, 0);
        live.setTransform(dpr, 0, 0, dpr, 0, 0);
        redraw();
    }

    const dirty = () => scene !== saved && JSON.stringify(scene) !== JSON.stringify(saved);
    function sync() {
        for (const b of toolButtons) b.ariaPressed = String(b.dataset.tool === tool);
        for (const b of swatches) b.ariaPressed = String(b.dataset.color === color);
        for (const b of widths) b.ariaPressed = String(Number(b.dataset.width) === width);
        const customInk = !swatches.some(b => b.dataset.color === color);
        custom.classList.toggle('is-selected', customInk);
        if (customInk) custom.style.setProperty('--c', color);
        else custom.style.removeProperty('--c');
        canvas.classList.toggle('hand', tool === 'hand' || spaceDown);
        canvas.style.cursor = tool === 'hand' || spaceDown ? '' : tool === 'erase' ? 'cell' : tool === 'text' ? 'text' : 'crosshair';
        undoButton.disabled = !past.length;
        redoButton.disabled = !future.length;
        clearButton.disabled = !scene.length;
        insertButton.disabled = !scene.length && !typing;
        fitButton.disabled = !scene.length;
        gridButton.ariaPressed = String(gridVisible);
        hint.hidden = !!(scene.length || draft || typing || tool !== 'pen' || spaceDown);
        syncZoom();
    }
    function syncZoom() {
        const percent = Math.round(camera.zoom * 100) + '%';
        if (zoomButton.textContent === percent) return;
        zoomOut.disabled = camera.zoom <= ZOOM_MIN;
        zoomIn.disabled = camera.zoom >= ZOOM_MAX;
        zoomButton.textContent = percent;
    }
    function withCamera(ctx, fn) {
        ctx.save();
        ctx.clearRect(0, 0, viewW, viewH);
        ctx.translate(-camera.x * camera.zoom, -camera.y * camera.zoom);
        ctx.scale(camera.zoom, camera.zoom);
        fn(ctx);
        ctx.restore();
    }
    function drawGrid(ctx) {
        if (!gridVisible) return;
        const left = camera.x, top = camera.y, right = camera.x + viewW / camera.zoom, bottom = camera.y + viewH / camera.zoom;
        // Keep the grid legible at either end of the zoom range.
        const step = GRID / Math.pow(2, Math.round(Math.log2(camera.zoom)));
        ctx.fillStyle = surface.dark ? 'rgba(211,236,227,.18)' : 'rgba(33,62,54,.18)';
        const x0 = Math.ceil(left / step) * step, y0 = Math.ceil(top / step) * step;
        const r = .89 / camera.zoom;
        ctx.beginPath();
        for (let x = x0; x <= right; x += step) for (let y = y0; y <= bottom; y += step) {
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();
    }
    function applyTheme() {
        const next = themeSurface();
        const inkWasDefault = color === surface.ink;
        surface = next;
        if (inkWasDefault) color = surface.ink;
        if (typing?.autoInk) typing.field.style.color = typing.color = surface.ink;
        swatches[0].dataset.color = surface.ink;
        swatches[0].style.setProperty('--c', surface.ink);
        redraw();
    }
    function drawBase() {
        withCamera(base, ctx => {
            drawGrid(ctx);
            for (const el of scene) paint(ctx, el, surface.ink);
        });
    }
    function drawLive() {
        frame = 0;
        withCamera(live, ctx => {
            if (draft && !draft.erasing) paint(ctx, draft, surface.ink);
            if (hover && tool === 'pen' && !draft) {
                ctx.fillStyle = color;
                const r = width / 2 * (0.35 + 1.3 * Math.pow(hover[2] ?? 0.5, 0.7));
                ctx.beginPath();
                ctx.arc(hover[0], hover[1], Math.max(r, 1), 0, Math.PI * 2);
                ctx.fill();
            }
        });
    }
    const queueLive = () => { if (!frame) frame = requestAnimationFrame(drawLive); };
    function redraw() { drawBase(); queueLive(); sync(); }
    function changed() {
        redraw();
        if (!existing) fgs.storage.set('draft', scene.length ? scene : null);
    }
    function commit(next) {
        past.push(scene);
        if (past.length > HISTORY) past.shift();
        future = [];
        scene = next;
        changed();
    }

    function markStylus() {
        stylusSeen = true;
        clearTimeout(stylusTimer);
        stylusTimer = setTimeout(() => { stylusSeen = false; }, PALM_MS);
    }
    function panning() { return tool === 'hand' || spaceDown; }

    function commitText() {
        if (!typing) return;
        const { field, x, y, size, color: ink, autoInk } = typing;
        typing = null;
        const value = field.value.replace(/\s+$/, '');
        field.remove();
        if (value) commit([...scene, { type: 'text', x1: x, y1: y, text: value, color: ink, autoInk, width: 1, size }]);
        else sync();
    }
    function startText([x, y], event) {
        commitText();
        const field = document.createElement('textarea');
        const rect = paper.getBoundingClientRect(), size = 12 + width * 3;
        field.className = 'exd-text';
        field.setAttribute('aria-label', tr('Текст'));
        field.rows = 1; field.cols = 14;
        field.style.color = color;
        field.style.fontSize = (size * camera.zoom) + 'px';
        field.style.left = (event.clientX - rect.left) + 'px';
        field.style.top = (event.clientY - rect.top) + 'px';
        field.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { field.value = ''; commitText(); } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(); } });
        field.addEventListener('blur', () => setTimeout(() => { if (typing && typing.field === field) commitText(); }, 0));
        paper.append(field);
        typing = { field, x, y, size, color, autoInk: color === surface.ink };
        sync();
        field.focus();
    }

    function eraseAlong(from, to) {
        const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 6));
        const samples = Array.from({ length: steps + 1 }, (_, i) => [from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]);
        const kept = scene.filter(el => !samples.some(sample => touches(el, sample)));
        if (kept.length === scene.length) return;
        if (!draft.touched) { draft.touched = true; past.push(scene); if (past.length > HISTORY) past.shift(); future = []; }
        scene = kept;
        changed();
    }
    const addSample = (event, pressured) => {
        const p = point(event, pressured), last = draft.points[draft.points.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 0.6 / camera.zoom) draft.points.push(p);
        else if (pressured) last[2] = Math.max(last[2], p[2]);
    };

    canvas.addEventListener('pointerdown', event => {
        if (event.button !== 0 || activePointer !== null || pinch) return;
        if (event.pointerType === 'pen') {
            markStylus();
            const now = event.timeStamp;
            const again = lastPenTap && now - lastPenTap.time < 320 && Math.hypot(event.clientX - lastPenTap.x, event.clientY - lastPenTap.y) < 28;
            lastPenTap = again ? null : { time: now, x: event.clientX, y: event.clientY };
            if (again) {
                commitText();
                tool = tool === 'erase' ? 'pen' : 'erase';
                sync();
                return;
            }
        } else if (event.pointerType === 'touch' && stylusSeen) return;
        if (tool === 'text' && !panning()) return;
        commitText();
        if (panning()) {
            pan = { id: event.pointerId, x: event.clientX, y: event.clientY, camX: camera.x, camY: camera.y };
            canvas.classList.add('dragging');
            canvas.setPointerCapture(event.pointerId);
            return;
        }
        activePointer = event.pointerId;
        hint.hidden = true;
        canvas.setPointerCapture(event.pointerId);
        const pressured = event.pointerType === 'pen';
        const p = point(event, pressured);
        if (tool === 'erase') { draft = { erasing: true, last: p }; eraseAlong(p, p); return; }
        const style = { color, autoInk: color === surface.ink, width };
        draft = tool === 'pen' ? { type: 'pen', points: [p], ...style, ...(pressured ? { pressure: true } : {}) }
            : { type: tool, x1: p[0], y1: p[1], x2: p[0], y2: p[1], ...style };
        queueLive();
    });
    canvas.addEventListener('pointermove', event => {
        if (event.pointerType === 'pen' && !event.buttons) {
            markStylus();
            hover = point(event, true);
            queueLive();
        }
        if (pan && event.pointerId === pan.id) {
            setCamera({
                zoom: camera.zoom,
                x: pan.camX - (event.clientX - pan.x) / camera.zoom,
                y: pan.camY - (event.clientY - pan.y) / camera.zoom
            });
            return;
        }
        if (!draft || event.pointerId !== activePointer) return;
        if (draft.erasing) { const p = point(event); eraseAlong(draft.last, p); draft.last = p; return; }
        if (draft.type === 'pen') {
            const samples = event.getCoalescedEvents ? event.getCoalescedEvents() : [];
            for (const sample of samples.length ? samples : [event]) addSample(sample, !!draft.pressure);
        } else { const p = point(event); draft.x2 = p[0]; draft.y2 = p[1]; }
        queueLive();
    });
    const finish = event => {
        if (pan && event.pointerId === pan.id) {
            pan = null;
            canvas.classList.remove('dragging');
            return;
        }
        if (event.pointerId !== activePointer) return;
        activePointer = null;
        if (!draft) return;
        const done = draft;
        draft = null;
        if (!done.erasing) {
            const tiny = done.type !== 'pen' && Math.hypot(done.x2 - done.x1, done.y2 - done.y1) < 3 / camera.zoom;
            if (!tiny) commit([...scene, done]);
            else sync();
        }
        queueLive();
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('lostpointercapture', finish);
    canvas.addEventListener('pointerleave', () => { hover = null; queueLive(); });
    canvas.addEventListener('click', event => { if (tool === 'text' && !panning()) startText(point(event), event); });
    canvas.addEventListener('wheel', event => {
        event.preventDefault();
        zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.08 : 1 / 1.08);
    }, { passive: false });

    // Two-finger pan and pinch on the board.
    paper.addEventListener('touchstart', event => {
        event.stopPropagation();
        if (tool === 'text' && event.touches.length === 1) return;
        event.preventDefault();
        if (event.touches.length === 2) {
            activePointer = null; draft = null; pan = null;
            const [a, b] = event.touches;
            pinch = {
                spread: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
                midX: (a.clientX + b.clientX) / 2,
                midY: (a.clientY + b.clientY) / 2,
                zoom: camera.zoom,
                x: camera.x,
                y: camera.y
            };
        }
    }, { passive: false });
    paper.addEventListener('touchmove', event => {
        event.stopPropagation();
        if (tool === 'text' && event.touches.length === 1 && !pinch) return;
        event.preventDefault();
        if (!pinch || event.touches.length !== 2) return;
        const [a, b] = event.touches;
        const spread = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
        const midX = (a.clientX + b.clientX) / 2, midY = (a.clientY + b.clientY) / 2;
        const zoom = clamp(pinch.zoom * spread / pinch.spread, ZOOM_MIN, ZOOM_MAX);
        const rect = canvas.getBoundingClientRect();
        const worldX = pinch.x + (pinch.midX - rect.left) / pinch.zoom;
        const worldY = pinch.y + (pinch.midY - rect.top) / pinch.zoom;
        setCamera({
            zoom,
            x: worldX - (midX - rect.left) / zoom,
            y: worldY - (midY - rect.top) / zoom
        });
    }, { passive: false });
    const endPinch = () => { pinch = null; };
    paper.addEventListener('touchend', endPinch, { passive: true });
    paper.addEventListener('touchcancel', endPinch, { passive: true });
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('gesturestart', event => event.preventDefault());

    function insert() {
        commitText();
        if (!scene.length) return;
        const output = scene.map(el => followsTheme(el) ? { ...el, color: surface.ink, autoInk: true } : el);
        const markdown = `![${MARK}](data:image/svg+xml;base64,${toBase64(toSvg(output, surface.paper))})`;
        const home = origin.note && fgs.documents().find(doc => doc.id === origin.note.id);
        if (home) fgs.openDocument(home.id); else tab.backToNote();
        const text = fgs.editor.get();
        const now = existing && drawings(text).find(item => item.data === existing.data);
        if (now) fgs.editor.replace(now.from, now.to, markdown);
        else {
            const at = home && home.content === origin.note.content ? Math.min(origin.cursor.to, text.length) : text.length;
            const before = at && text[at - 1] !== '\n' ? '\n\n' : '', after = at < text.length && text[at] !== '\n' ? '\n\n' : '';
            fgs.editor.replace(at, at, before + markdown + after);
        }
        fgs.notify(tr('Рисунок сохранён в заметке'));
        discard();
    }
    function discard() {
        if (!existing) fgs.storage.set('draft', null);
        tab.close();
    }
    function close() {
        commitText();
        if (!dirty()) discard();
        else confirmClose.showModal();
    }
    function onKey(event) {
        if (!back.isConnected || !back.offsetParent || typing || confirmClose.open ||
            !back.closest('.pane-leaf.is-active') || back.closest('[inert]') || event.target.closest('.ai-panel')) return;
        if (event.code === 'Space') {
            if (event.target.closest('button, input') && event.type === 'keydown') return;
            if (event.type === 'keydown' && !spaceDown) { spaceDown = true; sync(); event.preventDefault(); }
            if (event.type === 'keyup') { spaceDown = false; sync(); }
            return;
        }
        if (event.type !== 'keydown') return;
        const key = event.key.toLowerCase(), mod = event.ctrlKey || event.metaKey;
        if (key === 'escape') { event.stopPropagation(); close(); }
        else if (mod && !event.shiftKey && key === 'z') { event.preventDefault(); event.stopPropagation(); undoButton.click(); }
        else if (mod && (key === 'y' || (event.shiftKey && key === 'z'))) { event.preventDefault(); event.stopPropagation(); redoButton.click(); }
        else if (!mod && !event.altKey) {
            const match = TOOLS.find(([, , keyName]) => keyName.toLowerCase() === key);
            if (match) { event.preventDefault(); event.stopPropagation(); chooseTool(match[0]); }
        }
    }
    function dispose() {
        window.removeEventListener('fgs-language', translateBoard);
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('keyup', onKey, true);
        themeObserver.disconnect();
        releaseGlass?.();
        clearTimeout(stylusTimer);
        cancelAnimationFrame(frame);
        resizeObserver.disconnect();
    }
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', onKey, true);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    const themeObserver = new MutationObserver(() => applyTheme());
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    host.append(back);
    translateBoard();
    window.addEventListener('fgs-language', translateBoard);
    const releaseGlass = window.FgsGlassControls?.bindSurfaces(back.querySelectorAll('.exd-panel'));
    resize();
    if (scene.length) fitToScene();
    else sync();
    return dispose;
}

function openFromCursor() {
    const { from, to } = fgs.editor.cursor();
    const under = drawings(fgs.editor.get()).find(item => from >= item.from && to <= item.to);
    openBoard(under || null);
}
fgs.addButton({ title: tr('Рисунок (Exildraw)'), icon: 'drawing', run: openFromCursor });

fgs.onPreview(preview => {
    preview.querySelectorAll(`img[alt="${MARK}"]`).forEach((img, index) => {
        img.style.cursor = 'pointer';
        img.title = tr('Нажмите, чтобы изменить рисунок');
        img.onclick = () => { const item = drawings(fgs.editor.get())[index]; if (item) openBoard(item); };
    });
});
