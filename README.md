# FgSNotes

[![Electron](https://img.shields.io/badge/Electron-36.4.0-47848F?style=flat-square&logo=electron)](https://electronjs.org/) [![License](https://img.shields.io/badge/License-GPL2-blue.svg?style=flat-square)](LICENSE) [![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey.svg?style=flat-square)](https://github.com/ArduRadioKot/FgSNotes)

FgSNotes is a desktop Markdown editor built with Electron. The application combines an editor and a live preview, so you can see the rendered document while working on it.

![FgSNotes interface](images/landing1.png)

## Features

- create, open, and save Markdown files;
- work with multiple documents in tabs;
- switch between Editor, Split, and Preview modes;
- preview Markdown in real time;
- use the formatting toolbar for headings, emphasis, lists, quotes, links, images, and code blocks;
- configure the font, text size, line spacing, tab size, and word wrapping;
- switch the interface and preview themes;
- resize the editor and preview panels;
- write formulas in LaTeX (`$E=mc^2$` inline, `$$ ... $$` as a block), typeset locally by KaTeX;
- draw diagrams with Mermaid: a fenced block whose language is `mermaid` is rendered in the preview and in the live editor;
- build a NotebookLM note from files, open notes and web pages (see below);
- rewrite, fix, translate or continue text with an AI chat: a local model (Ollama, LM Studio; desktop only) or your own key for OpenAI, Claude, Gemini, OpenRouter, Groq or a custom server.

## AI assistant

A chat that drops down next to the editor (`Ctrl / Cmd + J`). With a selection it works on the selection, otherwise on the whole note.
Pick an action (continue, improve, fix mistakes, shorten, translate, summary, to-do list, headings) or ask anything; answers stream in,
can replace the selection, be inserted or copied, and chats are kept in a history.

**Providers** (Settings → ИИ):

| Where            | Providers                                                           | Needs                                                       |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| On this computer | [Ollama](https://ollama.com), LM Studio                             | nothing (no key, no internet after the model is downloaded) |
| Hosted           | OpenAI ChatGPT, Anthropic Claude, Google Gemini, OpenRouter, Groq   | your API key                                                |
| Anything else    | custom server speaking the OpenAI API (vLLM, llama.cpp, a proxy...) | address, optional key                                       |

Local providers keep your text on the computer. Hosted ones send the attached text to the provider: the settings say which is which.
API keys are stored in the main process only, encrypted with the system keychain (Electron `safeStorage`) when it is available, and are never
shown or sent back to the page. All requests go through the main process (`providers.js`, `ollama.js`), because a `file://` page cannot call these APIs (CORS).

Ollama has a guided installer (download link, one-click start, model download with progress, a field for any model name).
**On a phone** (the Capacitor app) the assistant is a full-screen sheet opened from the sparkles button in the bottom bar (`src/ai/web-backend.js`). It works two ways:

- **On the device**: small models run inside the app with transformers.js and ONNX Runtime Web (WebGPU when the phone has it, WebAssembly otherwise): Qwen 3.5 0.8B and 2B, Mistral Ministral 3 3B, Phi-3.5 mini. A model is downloaded once (0.5-2.7 GB), then works offline and the text never leaves the phone.
  The engine (`device-engine/`, built by `npm run device:build`, which `npm run web:build` runs for you) is loaded only when a model is used. Not verified on real phones yet; the larger models need 6-8 GB of RAM.
- **In the cloud**: OpenAI, Claude, Gemini, OpenRouter, Groq or an `https` server, with your own key (kept in the app's storage, without system encryption).

Ollama and LM Studio are desktop-only: the phone does not connect to a computer over the network.

## Diagrams

A fenced block with the language `mermaid` is a diagram, not a code sample. The preview and the live editor draw it locally (Mermaid, loaded on the first diagram):

````markdown
```mermaid
flowchart LR
  Note --> Preview
```
````

## NotebookLM

The book button on the sidebar opens a notebook of sources. On a phone it is «Заметка NotebookLM» in the action menu. A new notebook starts empty. Open notes are not attached on their own.

- Drop `.md` and `.txt` files, or drop a note tab onto the notebook.
- **Добавить заметки** picks open notes.
- **Добавить сайт** takes a page address (`http://` or `https://`). The desktop app fetches the page and keeps its text as a source. In the browser build the site has to allow the request.

Chat and Studio answer only from those sources and cite them as `[1]`, `[2]`. Studio writes a new Markdown note: a briefing, a study guide, an FAQ, a timeline, key insights, or an outline.

## Runnable JavaScript cells

A fenced block with the language `js-cell` is a notebook cell, not a code sample. Run it with the ▶ button or `Shift+Enter`
(`Ctrl/⌘+Shift+R` inserts a new cell); the result appears in a block right under the cell. Cells of one note share variables.
Write ` ```js-cell auto ` (or press **Авто** on the cell) to run it again while you type. Cells work in the preview and in the live editor.

## Plugins

Plugins are `.js` or `.css` files in `Documents/FgSNotes/plugins`, found like themes. **Settings → Плагины → Установить плагин** picks a file
and copies it into that folder; a file put there by hand starts switched off. A plugin runs with access to all notes, so install only
what you trust. A `.js` plugin is a function body that receives `fgs`:

```js
// ==FgsPlugin==
// @name        Insert date
// @version     1.0
// @description Adds a button that inserts today's date
// ==/FgsPlugin==
fgs.addButton({
  title: "Insert date",
  icon: "history",
  run: (editor) => editor.insert(new Date().toLocaleDateString()),
});
```

`fgs.addStyle(css)`, `fgs.addButton({ title, icon, run })` (a button on the left edge; extra ones fall into a "…" menu), `fgs.onPreview(el => …)`, `fgs.onChange(text => …)`,
`fgs.editor` (`get`, `set`, `insert`, `selection`, `cursor`, `replace`), `fgs.documents()` / `openDocument(id)` / `createDocument(title, text)`, `fgs.markdown(text)`,
`fgs.download(name, data)`, `fgs.pickFile({ accept, as })`, `fgs.modal({ title, width })`, `fgs.openTab({ title, icon, render })`, `fgs.storage` (`get`, `set`), `fgs.notify(text)`, `fgs.onUnload(fn)`.
The full reference is in `website/docs-plugins.html`. Ready-made plugins live in `plugins-examples/` (Exildraw sketch board, Word/HTML/PDF export, calendar,
search across notes, OCR, importers and more); `node scripts/build-plugins-site.js` publishes them to the plugin store on the website.
On a phone, plugins are kept in the app's storage instead of a folder.

## Running from Source

Node.js and npm are required.

```bash
npm install
npm start
```

The application window starts with `npm start`.

## Tests

```bash
npm test
```

Tests are located in the `tests/` directory and use Node.js's built-in test runner.

## Building

To create a local unpacked build:

```bash
npm run dist
```

The following commands create installers and archives:

```bash
npm run build:mac       # macOS, arm64 and x64
npm run build:win       # Windows, x64 and ia32
npm run build:linux     # Linux, x64
npm run build:all       # all supported platforms
```

The build commands use Electron Builder. Output is written to the `dist/` directory.

macOS installers are named by architecture (`FgSNotes-<version>-arm64.dmg`, `FgSNotes-<version>-x64.dmg`). **On an Apple Silicon Mac (M1 and newer) install the `arm64` one.**
The `x64` build runs there under Rosetta and starts several times slower; the app notices this and shows a one-time hint.

## Keyboard Shortcuts

All shortcuts can be changed in Settings → Горячие клавиши: click a shortcut, press the new combination (Esc cancels, Backspace clears it).
A shortcut taken by another action is moved to the new one, and the old action is left without one. Keys are matched by position, so shortcuts also work on a Russian layout.
(On Windows and Linux `Cmd` below is `Ctrl`.)

| Action                                    | Default                                                       |
| ----------------------------------------- | ------------------------------------------------------------- |
| New document / Open / Save                | `Cmd N` / `Cmd O` / `Cmd S`                                   |
| Close tab / next / previous               | `Cmd Alt W` / `Ctrl Tab` / `Ctrl Shift Tab`                   |
| Bold / italic / underline / strikethrough | `Cmd B` / `Cmd I` / `Cmd U` / `Cmd Shift X`                   |
| Heading / list / task list / quote        | `Cmd Shift H` / `Cmd Shift L` / `Cmd Shift T` / `Cmd Shift .` |
| Link / code block                         | `Cmd K` / `Cmd Shift E`                                       |
| Editor / Live / Side by side / Preview    | `Cmd 1` / `Cmd 2` / `Cmd 3` / `Cmd 4`                         |
| Settings / light-dark theme               | `Cmd ,` / `Cmd Shift D`                                       |
| AI assistant                              | `Cmd J`                                                       |

`Tab` and `Shift Tab` in the editor indent and outdent (the current line on a list, every selected line otherwise); `Esc`, then `Tab` leaves the field.

## Project Structure

```text
main.js                 Electron main process
preload.js              Secure bridge between processes
ollama.js               Ollama client (models, streaming chat, install helpers)
providers.js            OpenAI-compatible / Claude / Gemini / Ollama behind one interface
keystore.js             API keys, encrypted with the system keychain
src/MarkDownEditor.html Application markup
src/editor.js           Document and preview handling
src/markdown.js         Markdown processing
src/settings.js         Editor settings
src/theme.js            Interface themes
src/resize.js           Panel resizing
src/highlight.js        Syntax highlighting
src/math.js             LaTeX formulas (KaTeX, src/vendor/katex)
src/mermaid.js          Mermaid diagrams (src/vendor/mermaid)
src/notebooklm.js       Notebook of sources: files, notes and web pages
src/ai.js               AI assistant panel and its settings
src/shortcuts.js        Keyboard shortcuts: actions, defaults, the settings editor
src/about.js            About page, external links
src/styles/            Application styles, one file per area
tests/                  Automated tests
```

## License

The project is distributed under the license specified in [LICENSE](LICENSE).

## Mobile app (Capacitor)

The same web code runs as an iOS and Android app. Capacitor config: `capacitor.config.json`, native projects: `ios/` and `android/`.

```bash
npm run cap:sync   # build www/ from src/ and copy it into both native projects
npm run ios        # sync and open Xcode
npm run android    # sync and open Android Studio
```

Phones and tablets use a single pane with a bottom action bar. Liquid Glass applies to the controls while the window stays opaque. Turn it off in **Settings → Appearance** to keep the same layout with solid colors. Saving opens the system share sheet (Save to Files). The theme store is available on desktop.

Building for iOS requires Xcode. For Android, use Android Studio with the Android SDK.

### Install on an iPhone over a cable

1. `npm run ios` (builds the web part, syncs it and opens Xcode).
2. In Xcode choose the **App** target → **Signing & Capabilities**: tick _Automatically manage signing_ and pick your team (a free Apple ID works).
3. Connect the iPhone, unlock it, tap **Trust**, and turn on **Settings → Privacy & Security → Developer Mode** (the phone restarts).
4. Choose your iPhone at the top of Xcode and press **Run**.
5. First launch: **Settings → General → VPN & Device Management** → your Apple ID → **Trust**. With a free Apple ID the build stops working after 7 days; run it again to renew.

Icons and splash screens for iOS and Android are generated from `src/icon.png` with `npm run icons` (needs ImageMagick), then `npm run cap:sync`.
