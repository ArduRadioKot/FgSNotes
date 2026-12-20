// Builds the web bundle for Capacitor: a copy of src/ with index.html, without desktop-only files.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const source = path.join(root, 'src');
const target = path.join(root, 'www');
const skip = new Set(['icon.icns', 'MarkDownEditor.html']);
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

function copy(dir, relative = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = path.posix.join(relative, entry.name);
        if (skip.has(entry.name) && !relative) continue;
        if (entry.isDirectory()) {
            fs.mkdirSync(path.join(target, rel), { recursive: true });
            copy(path.join(dir, entry.name), rel);
        } else {
            fs.copyFileSync(path.join(dir, entry.name), path.join(target, rel));
        }
    }
}
copy(source);

// Serve the same controls on phones. Only the window material is desktop-only.
fs.copyFileSync(path.join(source, 'MarkDownEditor.html'), path.join(target, 'index.html'));
console.log(`Web bundle ready: ${path.relative(root, target)}/ (${fs.readdirSync(target).length} entries)`);
