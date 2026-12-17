// Copies the Mermaid browser bundle from node_modules into src/vendor/mermaid. Run after updating mermaid.
const fs = require('fs');
const path = require('path');
const from = path.join(__dirname, '..', 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');
const target = path.join(__dirname, '..', 'src', 'vendor', 'mermaid');
fs.mkdirSync(target, { recursive: true });
fs.copyFileSync(from, path.join(target, 'mermaid.min.js'));
console.log('Mermaid copied to src/vendor/mermaid');
