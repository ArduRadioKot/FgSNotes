import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const read = file => readFileSync(file, 'utf8')
mkdirSync('dist', { recursive: true })
const cli = JSON.parse(read('node_modules/@tailwindcss/cli/package.json')).bin.tailwindcss
execFileSync(process.execPath, ['node_modules/@tailwindcss/cli/' + cli, '-i', 'demo/catalog.css', '-o', 'dist/catalog.css', '--minify'])
const snippets = {}
for (const example of read('demo/examples.tsx').split(/(?=^export function )/m).slice(1)) {
    const name = example.match(/^export function (\w+)/)[1]
    const imports = [
        example.includes('useState') && "import { useState } from 'react'",
        example.includes('flushSync') && "import { flushSync } from 'react-dom'",
        "import * as UI from '@fgsnotes/glass-ui'",
        example.includes('UI.toast') && '// Добавьте <UI.GlassToaster /> один раз в корне приложения.',
    ]
    snippets[name] = imports.filter(Boolean).join('\n') + '\n\n' + example.trim()
}

// A local image can be sampled by the glass renderer, even in a file:// demo.
const scenes = [
    ['#081e2f','#004947','#0fa398','#9ff8c7'], ['#251937','#602449','#d46152','#ffcb8b'], ['#09162d','#213d78','#6089bf','#bfeaff'],
    ['#d3f0e2','#8dd3c6','#4cafa8','#fafdfc'], ['#ffebd4','#ffcb99','#e9897c','#fffbee'], ['#eff8ff','#b3ccf1','#658ed0','#fff'],
].map(([base,shade,tone,rim]) => {
    const ribbons = Array.from({length: 7}, (_,i) => {
        const y = 148 + i * 55
        return '<path d="M -10 '+y+' C 240 '+(y-360+i*38)+' 550 '+(790-i*47)+' 1110 '+(i*65-230)+' V 640 H -10 Z" fill="url(#fold)" stroke="'+rim+'" stroke-opacity=".25"/>'
    })
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="540" viewBox="0 0 1100 540">
    <defs>
      <linearGradient id="fold" x2=".28" y2=".68"><stop stop-color="${tone}"/><stop offset=".31" stop-color="${shade}"/><stop offset="1" stop-color="${base}"/></linearGradient>
      <radialGradient id="glow"><stop stop-color="${rim}" stop-opacity=".85"/><stop offset="1" stop-color="${tone}" stop-opacity="0"/></radialGradient>
    </defs>
    <path fill="${base}" d="M0 0h1100v540H0z"/><ellipse fill="url(#glow)" cx="630" cy="0" rx="620" ry="500"/>
    ${ribbons.join('')}<ellipse fill="url(#glow)" cx="40" cy="490" rx="530" ry="530"/>
    </svg>`
    return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
})
const result = await build({
    entryPoints: ['demo/catalog.tsx'], bundle: true, minify: true, write: false,
    target: 'chrome120', jsx: 'automatic', legalComments: 'inline',
    define: { snippets: JSON.stringify(snippets), scenes: JSON.stringify(scenes), 'process.env.NODE_ENV': '"production"' },
})
const notices = ['components', ...['react','react-dom','scheduler','@ui-sdk/react','@ui-sdk/core','tailwindcss'].map(pkg => 'node_modules/'+pkg)]
    .map(folder => folder + '\n' + read(folder + '/LICENSE')).join('\n\n')
const script = result.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')
writeFileSync('dist/index.html', `<!doctype html>
<html lang="ru" class="dark" data-theme="dark"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Glass UI · FgSNotes</title>
<style>${read('dist/catalog.css')}</style></head>
<body><div id="catalog"></div><script>${script}</script>
<!-- ${notices.replaceAll('--','- -')} -->
</body></html>`)
console.log(Object.keys(snippets).length + ' examples in glass-ui/dist/index.html')
