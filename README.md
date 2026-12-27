# Ice & Fire Library

An offline-first reading, reference, and writing workspace for *A Song of Ice and Fire* and *Game of Thrones*, with an optional shared serial-fiction network.

![Ice & Fire Library](src/assets/thumbnail.jpg)

![Version 3.0.0](https://img.shields.io/badge/version-3.0.0-gold)
![License MIT](https://img.shields.io/badge/license-MIT-blue)
![Zero runtime dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![Node 18+](https://img.shields.io/badge/node-18%2B-green)

## What you get

- **Complete offline library** — all five published novels plus *Fire & Blood*, *A Knight of the Seven Kingdoms*, *The World of Ice & Fire*, *The Rise of the Dragon*, and all 8 seasons / 73 episodes, with chapter lists, characters, houses, places, search and a local cross-reference index.
- **Reading studio** — scroll or paged reading, typography controls, 10 complete appearance palettes (dark/light × gold/ember/ice/sage/rose), highlights, notes, X-Ray, search, quote cards, progress, and inline media (images, GIFs, video, audio) with a shared lightbox.
- **Voice & ambience** — bundled local neural TTS (Paradee 1.3, 4 English voices, ~20 MB, zero network requests at runtime), punctuation- and markdown-aware prosody, gender-locked character voices, synchronized word/line highlighting, 5 soundtrack tracks, 3 ambience loops and 10 interface sounds.
- **Writing workspace** — fanfiction dashboard, chapter studio, outline board, story bible, craft critique, word goals and streaks, snapshots, AO3-style tagging, an automatic prose content scan, and dependency-free Markdown / EPUB / PDF export.
- **Import anything** — ZIP, PDF, DOCX, HTML, EPUB, MD, TXT or a story page URL; embedded images are extracted into a local media library.
- **Assistant & image studio** — built-in offline assistant with library retrieval, optional OpenAI-compatible endpoints (BYOK or localhost), chat variants, one-click image generation, photoreal prompt builder, humanizer and prose scoring.
- **Shared Library Network** *(optional)* — publish stories, browse with cursor pagination, tags and rankings, vote, review, comment, save to a personal synced vault, and cache compressed chapter bundles for offline reading.

Nearly everything — the library, reader, writer, imports, voice, local media, and exports — works with the network disconnected. Only the shared Network, remote AI endpoints, and public uploads need connectivity.

## Quick start

Requirements: Node.js 18+ (only for the optional server) and any modern browser. No build step and no package installation.

```bash
node server/index.js
# open http://localhost:8080
```

The server creates `data/state.bin` (50 MiB) and `data/uploads/` on first run. Set `PORT`, `HOST`, or `STATE_FILE` to customize:

```bash
PORT=3000 STATE_FILE=/var/lib/icefire/state.bin node server/index.js
```

You can also open `index.html` through any static file server (for example `python3 -m http.server 8080`). The offline library and local workspace work immediately; the shared Network requires `server/index.js`.

## Configuration

Copy `config.example.js` to `config.js` and include it before `src/lib/platform.js`, or set `window.ICEFIRE_CONFIG` in your own hosting wrapper:

| Key | Default | Purpose |
| --- | --- | --- |
| `serverUrl` | same origin `/rpc` | WebSocket endpoint for the shared Network |
| `uploadUrl` | same origin `/api/upload` | Upload endpoint for covers, avatars and bundles |
| `corsProxy` | none | Optional prefix used by URL import for cross-origin pages |
| `textEndpoint` | offline built-in | Optional OpenAI-compatible `/chat/completions` base URL |
| `imageEndpoint` | offline built-in | Optional OpenAI-compatible `/images/generations` base URL |

To point the browser at a separate server, set `serverUrl: "wss://your-host/rpc"` and `uploadUrl: "https://your-host/api/upload"` (and enable CORS on the upload endpoint).

## Architecture

```
index.html                 standalone HTML5 shell
src/lib/platform.js        browser-native storage, uploads, AI fallback, WebSocket RPC
src/app/                   ES modules — router, reader, writer, voice, Network client, UI
src/assets/                covers, portraits, 1,660 WebP card illustrations
src/audio/                 soundtrack, ambience and sound effects
src/tts/                   vendored Paradee 1.3 offline voice runtime
src/ASOIAF/, src/Game_of_Thrones/, src/index/, src/books/
                           bundled bibliographic data and full text
server/index.js            static + upload + WebSocket server (Node built-ins only)
server/ws.js               minimal RFC 6455 implementation
server/state-rpc.js        authoritative RPC handlers and 50 MiB fixed layout
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the RPC protocol and state layout.

## Privacy

Your library, account, reading progress, highlights, notes, private drafts, API keys, and local media stay in your browser (IndexedDB / localStorage). The shared Network is opt-in: publishing a story, posting a public comment/review attachment, or uploading a cover sends that content to the configured server where other visitors can read it. AI text and image generation go only to the provider you select (built-in offline, or your configured endpoint). Local neural voice synthesis makes no network requests.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Code of conduct](CODE_OF_CONDUCT.md)

## License

MIT — see [LICENSE](LICENSE). Bundled third-party runtimes retain their own notices in `src/tts/`. Fan-authored stories published through the Network remain the property of their authors.
