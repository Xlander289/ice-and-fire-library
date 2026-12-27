# Ice & Fire Library

An offline-first reading, reference, and writing workspace for *A Song of Ice and Fire* and *Game of Thrones*, with an optional shared serial-fiction network.

![Ice & Fire Library](src/assets/thumbnail.jpg)

![Version 3.0.0](https://img.shields.io/badge/version-3.0.0-gold)
![License MIT](https://img.shields.io/badge/license-MIT-blue)
![Zero runtime dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![Node 18+](https://img.shields.io/badge/node-18%2B-green)
![2,504 files · 61 MB](https://img.shields.io/badge/bundle-2%2C504%20files%20%C2%B7%2061%20MB-lightgrey)

Browser app: 1.79 million words of bundled canon and companion text → 10 complete appearance palettes → scroll or paged reading with synchronized neural read-aloud → local media library, fanfiction studio, AO3-style tagging and automatic prose scanning → one-click Markdown / EPUB / PDF export → optional shared Network with compressed chapter bundles, cursor-paginated discovery, rankings, and a per-user offline vault.

Everything runs from static files. No build step, no package installation, no external runtime requests for the library, reader, voice, local media, or exports.

## Quick start

Requirements: Node.js 18+ (only for the optional shared Network server) and any modern browser.

```bash
node server/index.js
# open http://localhost:8080
```

The server creates `data/state.bin` (50 MiB) and `data/uploads/` on first run. Set `PORT`, `HOST`, or `STATE_FILE` to customize:

```bash
PORT=3000 STATE_FILE=/var/lib/icefire/state.bin node server/index.js
```

You can also serve the directory with any static file server (`python3 -m http.server 8080`). The offline library and local workspace work immediately; the shared Network requires `server/index.js`.

## What you get

- **Complete offline library** — all five published novels plus *Fire & Blood*, *A Knight of the Seven Kingdoms*, *The World of Ice & Fire*, *The Rise of the Dragon*, and all 8 seasons / 73 episodes, with chapter lists, 2,134 characters, houses, places, search and a local cross-reference index.
- **Reading studio** — scroll or paged reading, typography controls, 10 complete appearance palettes (dark/light × gold/ember/ice/sage/rose), highlights, notes, X-Ray, search, quote cards, progress, reading insights, and inline media (images, GIFs, video, audio) with a shared lightbox.
- **Voice & ambience** — bundled local neural TTS (Paradee 1.3, 4 English voices, ~23 MB, zero network requests at runtime), punctuation- and markdown-aware prosody, gender-locked character voices, synchronized word/line highlighting, 5 soundtrack tracks, 3 ambience loops and 10 interface sounds.
- **Writing workspace** — fanfiction dashboard, chapter studio, outline board, story bible, craft critique, word goals and streaks, snapshots, AO3-style tagging, an automatic prose content scan, and dependency-free Markdown / EPUB / PDF export.
- **Import anything** — ZIP, PDF, DOCX, HTML, EPUB, MD, TXT or a story page URL; embedded images are extracted into a local media library.
- **Assistant & image studio** — built-in offline assistant with library retrieval, optional OpenAI-compatible endpoints (BYOK or localhost), chat variants, one-click image generation, photoreal prompt builder, roleplay photo mode, humanizer and prose scoring.
- **Shared Library Network** *(optional)* — publish stories, browse with cursor pagination, tags and rankings, vote, review, comment, save to a personal synced vault, and cache compressed chapter bundles for offline reading.

Nearly everything — the library, reader, writer, imports, voice, local media, and exports — works with the network disconnected. Only the shared Network, remote AI endpoints, and public uploads need connectivity.

---

## Files

The repository is a flat, dependency-free browser app plus a small optional Node server. Every file below is shipped; there is no generated bundle or build output. 2,504 files / 61.4 MB total: 61 JavaScript files, 1,627 WebP card illustrations, 487 canon Markdown documents, 141 JSON data/index files, 18 MP3 audio files, and the vendored 23 MB neural voice runtime.

### Root & documentation

- `index.html` — standalone HTML5 shell (3.6 KB): early theme/accent/density bootstrap from `localStorage["icefire.library.v1"]` to avoid a light-theme flash, `#routebar` keyboard hint, `#boot` status veil, `#shell` top bar (account/settings, back, search, tags, music, sound, theme), `<main id="view">`, `#toasts`, `#layers`, `<noscript>` fallback, then `src/lib/platform.js` and the ES module entry `src/app/main.js`. Also documents the v1 state map in a trailing comment.
- `config.example.js` — template for `window.ICEFIRE_CONFIG`: `serverUrl`, `uploadUrl`, `corsProxy`, `textEndpoint`, `imageEndpoint`. Copy to `config.js` and include before `src/lib/platform.js`, or set the object directly in a hosting wrapper. Every key defaults to empty (offline-first).
- `package.json` — metadata only (`"type": "commonjs"`, zero `dependencies`, `start` → `node server/index.js`). No install step.
- `README.md` — this file: file-by-file map, system analysis, quick start, privacy and license.
- `CHANGELOG.md` — semantic major releases only (1.0.0 offline core, 2.0.0 voice/media/assistant, 3.0.0 Network/cloud/standalone).
- `docs/ARCHITECTURE.md` — concise RPC protocol, exact v1/v2 byte offsets of `data/state.bin`, and cache caps.
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `LICENSE` (MIT) — standard project policies and third-party runtime notices.
- `.gitignore` — excludes `data/`, `config.js`, `node_modules/`, editor and OS noise.
- `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, `.github/ISSUE_TEMPLATE/feature_request.md` — contribution templates.

### Runtime shell (`src/lib/`)

- `src/lib/platform.js` — the one classic script the app depends on (17 KB). Replaces hosted plugin globals with local equivalents under a single `window.root` object:
  - `root.kv.<name>` — IndexedDB folder API (`get`, `has`, `getMany`, `set`, `delete`, `entries`, `keys`, `setMany`, `update`) backed by one database per folder (`icefire-<name>-db`) with a cached connection and transactional completion.
  - `root.uploadPlugin(blob, opts)` — POSTs to `uploadUrl` (default same-origin `/api/upload`), returns `{url, size, error}`; when no upload endpoint is reachable, falls back to a base64 `data:` URL so offline uploads never break.
  - `root.generateText(opts)` — built-in offline assistant (streaming from local canon retrieval) by default; routes to an OpenAI-compatible `textEndpoint` when configured, with `onChunk`, `onFinish`, `stopSequences` and `.stop()`.
  - `root.generateImage(opts)` — deterministic offline procedural image generator (canvas) by default; routes to an OpenAI-compatible `imageEndpoint` when configured. Returns `{dataUrl, canvas, inputs}`.
  - `root.superFetch(url, opts)` — direct `fetch`, falling back to the optional `corsProxy` prefix on CORS failure.
  - `root.createServerSocket()` — WebSocket client for `serverUrl` (default `ws(s)://<origin>/rpc`), exposing `sock.rpc[method](payload)` with request IDs and reconnection.
  - Reads `window.ICEFIRE_CONFIG` once at load; everything else in `src/app/` is standard ES modules.

### Core, state & navigation (`src/app/`)

- `src/app/core.js` — data layer and tiny helpers (9 KB): `D = "src/"`, `$`/`$$`, `esc`, `num`, `slug`, `initials`, `clamp`, `reducedMotion`, `debounce`, `fold`, `cfg` (localStorage `icefire.library.v1`), `ACCENTS`, `THEMES`, `resolvedTheme`, `applyAppearance`, `initTheme` (system theme listener), `setTheme`, `toggleTheme`, `READER`, `applyReaderPrefs`, and lazy cached loaders (`jget`, `jopt`, `lib`, `searchIndex`, `bookData`, `seasonData`, `bookCharacters`, `bookHouses`, `tvCharacters`, `tvHouses`, `placesData`, `tvPlacesData`, `sourcesData`) plus the hash router (`route`, `navigate`, `startRouter`, `href`, `toast`). Nothing here imports a framework.
- `src/app/ui.js` — inline Lucide-style SVG icon set (`ICON`, ~70 glyphs, no external icon font) and shared DOM builders: `pageHead`, `errorBox`, `emptyBox`, `chip`, `coverHtml`, `avatarHtml`, `portraitTile`, `chunkList`, `openLayer`, `closeTopLayer`, `confirmDialog`, `initFx`. Every modal and sheet goes through `openLayer` so Esc, backdrop click and focus handling are consistent.
- `src/app/nav.js` — hidden navigation (8 KB): nine sections exist only in memory while in use (touch edge swipe, wheel/hover zone, keyboard, palette); nothing of the navigation is drawn as a sidebar or bottom bar. `SECTIONS`, `openSections`, `initHiddenNav`.
- `src/app/keys.js` — desktop keyboard control (4 KB): ↑/↓ scroll the page, ←/→ move between sections, `?` opens the shortcut sheet, `Esc` closes the top layer, `/` focuses search, `Space` advances paged reading. Nothing is printed on screen.
- `src/app/main.js` — boot sequence (19.5 KB): waits for `initArt`, `initAccount`, `initMedia`, `initCloudVault`, `applyAppearance`, `initHiddenNav`, `initKeys`, `initFx`, paints the header controls, mounts the hash router, registers all routes (`#/`, `#/books`, `#/book/...`, `#/read/...`, `#/tv`, `#/characters`, `#/houses`, `#/places`, `#/tags`, `#/fanfics`, `#/fanfics/<id>`, `#/network`, `#/library`, `#/ask`, `#/sources`), and drives the command palette.
- `src/app/account.js` — local-only account (5.8 KB): username (fixed at signup), editable display name, bio, avatar and banner, salted PBKDF2-SHA256 password hash (150,000 iterations, with a non-crypto fallback), session flag, `exportBackup()` / `importBackup(data)`. Stored in `root.kv.icefireAccount`; never uploaded.
- `src/app/settings.js` — the settings sheet (63 KB): `Profile · Preferences · Settings` tabs, close ✕ / backdrop / Esc. Profile edits banner/avatar (PNG/JPEG/WebP/GIF/AVIF; animated GIFs kept intact, still images downscaled to WebP), display name, bio. Preferences: theme, accent, density, reader typography, motion, restore defaults. Settings: account management, backup/restore, AI text/image/voice provider configuration with endpoint detection, Vault card, cache/pin controls, storage estimate, and a data-and-privacy panel. `openAuth(mode)` provides sign-up/sign-in.
- `src/app/insights.js` — local reading insights (7.8 KB): totals, streaks, reading pace (WPM), a daily heatmap, a daily goal and Markdown export of highlights/notes. Stored in `localStorage["reader.stats"]`.
- `src/app/vault.js` — whole-state backup (7.6 KB): `canonical`, `digest`, `readFolder`, `writeFolder`, `SECRET_KEY_RE`, `createVault`, `pruneSnapshots`, `vaultSummary`. Reads IndexedDB `icefire*` folders plus the settings blob, strips API keys and passwords, and packs everything into a single restorable JSON snapshot.
- `src/app/vault-ui.js` — Settings → Vault card (7 KB): snapshot creation, restore with confirmation, pruning and size readout via `vaultHtml` / `bindVault`.
- `src/app/art.js` — card art resolver (9.3 KB): one picture for every card, real art first. Prefers local `src/assets/art/` (character illustrations, book covers, house/place/season motifs), falls back to deterministic motif art keyed by a hash of the name. Exports `initArt`, `artCatalogue`, `charArt`, `charArtByName`, `houseArt`, `placeArt`, `seasonArt`, `coverArt`, `motifArt`, `artImg`.
- `src/app/tags.js` — library tag system (34 KB): **derived tags** computed from the data (book group, episode season, character house/culture/POV, house region, place region and holders, shelf status) plus **personal tags** persisted in `root.kv.icefireTags`. `normTag`, `parseTags`, `derivedTags`, `tagsOf`, `allEpisodes`, `vocabulary`, `suggestFrom`, `userTagStats`.

### Catalog & reading studio

- `src/app/books-store.js` — reader's book library (9 KB): built-in Markdown volumes under `src/ASOIAF/Main_series/Vol_N_.../text/` indexed by `src/books/index.json` (chapters fetched lazily and cached), plus user books in `root.kv.icefireBooks`. `listBooks`, `getBook`, `loadChapter`, `loadAllChapters`, `saveBook`, `saveProgress`, `deleteBook`, `storageAvailable`.
- `src/app/views/library.js` — Home, Books and Book detail (28 KB): `homeView`, `booksView`, `bookView`. Hero, continue-reading card, statistics, grids, filters, and the local/built-in bookshelf.
- `src/app/views/reader.js` — the reading studio (74 KB, the largest module): `readerView`. Scroll and paged modes, 10 palettes, typography, highlights and notes, X-Ray character/place/house sidebar, full-text search, quote-card PNG export, progress/auto-save, reading insights, synchronized read-aloud with `.tts-w` word and `.tts-line-on` line highlighting, and media `<figure class="mfig">` blocks with stable `data-p` indices so X-Ray, highlights and TTS stay aligned across headings and media.
- `src/app/paginate.js` — pure paged-layout engine (7 KB): `splitSentences`, `packPages`, `blockOffsets`, `globalOffset`, `pageOfAnchor`, `anchorOfPage`, `pageStats`. Takes text blocks and a `measure()` callback, returns pages with character anchors; no DOM or globals.
- `src/app/paged.js` — paged reading screen (14.6 KB): real page box, progress bar, page-turn keys, character-anchor position memory, font/line-height integration, media block pages that preserve HTML.
- `src/app/views/ref.js` — Characters, Houses, Places (17.5 KB): `charactersView`, `characterView`, `tvCharacterView`, `housesView`, `houseView`, `placesView`, with derived tags, card art and cross-links.
- `src/app/views/tv.js` — Seasons, Episodes and episode detail (7.2 KB): `tvView`, `seasonView`, `episodeView` over `src/Game_of_Thrones/`.
- `src/app/views/tags.js` — tag browser and tag results (15 KB): `#/tags`, `#/tags/<tag>`, `#/tags?t=a,b&q=…`; leads with AO3-style fanfiction tags and canon derived tags.
- `src/app/views/sources.js` — provenance, overview and further listening (2.3 KB).

### Writing workspace & import/export

- `src/app/writer.js` — writing brain (30 KB): story record normalization, `STATUSES`, `RATINGS`, `CH_STATUS`, `PLOT_STATUS`, `ROLE_HINTS`, `FANDOM_HINTS`, templates, `countWords` (strips media markdown), `wordsOf`, `readingMin`, goals, streaks, day logs, text snapshots, story-bible mentions (X-Ray), find & replace, compiled exports.
- `src/app/views/fanfics.js` — Fanfictions dashboard (32 KB): local story shelf, daily word goal and streak, search / status filter / sort, new-project and "Post a fanfic" entry points; hides adult works when the NSFW switch is off.
- `src/app/views/story.js` — story workspace (41 KB): chapter rail, editor, notes, X-Ray, prose check, find & replace, sprint/target, snapshots, paste/drop media insertion, and tab mounting.
- `src/app/views/story-plan.js` — planning tabs (29 KB): Outline board (acts and scene cards linked to chapters), Story Bible (characters, places, plotlines, timeline, notes), and Statistics.
- `src/app/views/story-sheets.js` — story sheets (13 KB): story settings (title, pen name, fandom, status, rating, tags, cover, delete), export sheet (Markdown / text / HTML / backup JSON with compiled prose), preview.
- `src/app/craft.js` — deterministic critique engine (12 KB): `quotes`, `attribution`, `tellFlags`, `headHop`, `pacing`, `analyse`, `severityRank`, `topNotes`. Every finding cites the exact words that caused it; no model call.
- `src/app/entities.js` — canon-aware name resolver (30 KB): `getRoster`, `warmEntities`, `resolveName`, `scan`, `scanText`, `learnGraph`, `indexStory` over 2,134 characters from `src/index/search.json`, with nickname/epithet clusters for story X-Ray.
- `src/app/fanfic-tags.js` — AO3-style tagging and content scan (16 KB): six built-in fandoms (`ASOIAF`, `GoT`, `HotD`, `Dunk & Egg`, `Fire & Blood`, `World of Ice & Fire`), crossover detection, five ratings, weighted tag vocabulary, `scanProse` with `nsfwProse`, `nsfwInfo` (rating + tag words + prose scan + author override, returning a `why` reason list), and `fanficTagList`.
- `src/app/fanfic-ui.js` — shared tagging controls (4.2 KB): multi-fandom picker, rating segments, badges, crossover chips and free-tag editor used across post/new-project/story-settings/publish sheets.
- `src/app/nsfw.js` — adult-content switch (3 KB): one user toggle (`cfg` `fanficNsfw`), reveal state, notice text and reason display; detection lives in `fanfic-tags.js`.
- `src/app/community.js` — local reading circles (13 KB): reviews and discussion threads in `root.kv.icefireCommunity`, hot/Wilson score ranking, moderation helpers, `sanitizeBody`, rate limiting, and the spoiler gate (never shows a review past the reader's progress).
- `src/app/reviews.js` — reviews UI (20 KB): star ratings, spoiler-gated review bodies, threaded replies, report flow, media attachments via `renderMarkdownMedia`.
- `src/app/fic-import.js` — story intake (22 KB): `detectFandoms`, `normalizeUrl`, `extractUrl`, `extractFile` for ZIP, PDF, DOCX, HTML, EPUB, MD, TXT or a story page URL → one Markdown story (`# Title` chapter headings) with auto-detected fandom, pen name and tags. `fetchManifestStory` resolves multi-chapter web readers through a manifest and proxy fetch; image-only summary blocks are skipped.
- `src/app/epub.js` — dependency-free EPUB (ZIP) and TXT parser (12.5 KB): `parseBookFile`. Implements ZIP central-directory reading and XML extraction in the browser, extracts embedded images into the local media library (60-image cap) and rewrites them to `media:<id>` tokens.
- `src/app/export-on-demand.js` — on-demand PDF / EPUB / MD builder (7.7 KB): `buildMarkdown`, `buildEpub` (minimal ZIP writer with CRC32), `buildPdf` (minimal PDF 1.4 writer), `buildExport`, `downloadExport`. Generated from an in-memory bundle on click; never stored as extra cloud files.

### Unified media & voice

- `src/app/media.js` — one media pipeline for chapters, comments, reviews and chat (19 KB): markdown media syntax `![alt](url "caption")`, bare media URLs, `media:<id>` tokens and safe `<img>`/`<video>`/`<audio>` tags; `renderMarkdownMedia`, `parseMediaBlocks`, `stripMediaMarkdown` (so prose counts, X-Ray, TTS and AI context ignore markdown syntax), `fileToMediaData` (canvas downscale to WebP; animated GIF/WebP preserved), persistent library in `root.kv.icefireMedia` (36 MB / 160-item cap) with `mediaToken`/`resolveToken`, delegated global lightbox with prev/next/caption/Esc/arrows/swipe, `attachMediaPicker`, `attachMediaDrop`, and public comment uploads via `root.uploadPlugin` with an always-visible privacy note.
- `src/app/prosody.js` — performance parser for TTS (21.7 KB): keeps every punctuation mark and maps `, ; : " " ! ? . ... -`, capitals, bold and italics to `pauseAfter`, `speed`, `pitch`, `gain`, `mood` and `features`; separates quoted dialogue, thought variations (`_…_`, `*…*`, `"…" she thought`, thought verbs), `NAME (mood):` tags and narration. `Registry` resolves character names against `src/index/voice-genders.json` (3,817 names/aliases) and hard-locks male→Puck/Fable, female→Heart/Isabella across dialogue and thoughts; mappings persist in `ai.voice.chars`.
- `src/app/speech-highlight.js` — word/line decoration (3.5 KB): `decorateWords`, `setActiveWord`, `clearActiveWord`, `undecorateWords`. Wraps visible words in `<span class="tts-w" data-w="N">` without changing text content, inserting virtual separators so indices align across `<p>` and media boundaries.
- `src/app/speech.js` — voice engine (14 KB): lazy single-worker Paradee 1.3 neural TTS (`~23 MB` vendored under `src/tts/`, zero external requests), prosody segments synthesized with speed/pitch/gain/echo/whisper into one WAV Blob with a sample→word timeline, `requestAnimationFrame` progress emitting `onSpeechProgress({wordIndex, lineIndex})`, browser `speechSynthesis` fallback with gender-matched voices and `onboundary` word progress, `stopSpeaking`, `getSpeechStatus`, `speechReady`, and drama-layer routing to `paradee-drama.js`.
- `src/app/audio.js` — soundtrack (14 KB): `MUSIC` (5 tracks), `AMBIENCE` (3 loops), `SFX_LIBRARY` / `SFX_KEYS` (10 interface sounds), `getAudioConfig` / `setAudioConfig`, `applyAudio`, `sfx`, `unlockAudio`, `isPlaying`, `getAudioError`. All files ship locally under `src/audio/`; nothing is streamed.

### Assistant, image studio & humanizer

- `src/app/ai.js` — one interface, three providers (24.6 KB): `PERSONAS`, `PROVIDERS`, `getConfig`/`setConfig`, `runAI`, `listModels`, `retrieveContext`, `buildContext`, `buildChatMessages`, `buildBuiltinInstruction`, one-shot `setExtraContext` / `takeExtra`. Context retrieval is word-boundary and proper-noun weighted, capped at 1,400 chars. Prompts use a prefix-cache-friendly `<SYSTEM>` / `<MESSAGES>` / `<CONTEXT>` / `TASK:` layout; streaming uses `startWith` and `stopSequences` with incremental tail stripping so no fake transcript turns leak.
- `src/app/views/ai.js` — assistant screen (50 KB): streaming chat, retry variants with `<`/`>` navigation and side-slide animation, delete-with-confirmation cascade, continue at the bottom-right of the latest reply, copy, read-aloud with word highlighting, dictation (where supported), one-click `#genImgBtn` image generation, photo studio and roleplay photo mode, extra-context chip, markdown media in bubbles, and lightbox on generated shots.
- `src/app/humanize.js` — style and prose analysis (17 KB): `styleProfile`, `corpusSummary`, `measureProse`, `scoreProse`, `deslop` (deterministic cliché cleaner), `buildStyleBrief`, `isCreativeRequest` (keeps fiction instructions off factual questions), `rewriteSystem`. Style brief distilled from the 412 ASOIAF chapters (1.77M words) into `src/index/style.json`: 11.23 mean words/sentence, 41.5% short sentences, 52% "said" attribution, 8.2% questions, 4.66 sensory markers/1k words, 0.04 slop/1k words.
- `src/app/imaging.js` — photoreal prompt studio (12.6 KB): `LOOKS` / `LOOK_IDS` (camera "looks"), `PHOTO_GUARD` (always-on anti-illustration guard), `buildShotPrompt`, `buildShotNegative`, `DIRECTOR_PROMPT`, `parsePromptList`, `directPrompt`, `generateShots`, `imageProviderLabel`. Every prompt sent to an image model is finished here.
- `src/app/photo.js` — roleplay chat → candid photograph (13.7 KB): `RoleplayState`, `parseRpJson`, `buildRpUserInput`, `makeLLM`, `makeImageFn`, `runRpImageTurn`, character registry and configuration. Direct JavaScript port of a Python reference pipeline with a 4-turn context window and structured state handoff.
- `src/app/art.js` (above) also supplies `artCatalogue` and motif fallbacks for the image studio.

### Shared Network, cloud bundles & vault

- `src/app/net.js` — Network client (11 KB): one WebSocket per page (`root.createServerSocket`), `netRpc` with timeout and exponential-backoff reconnect, `netToken`, `netName`, `netCover`, `netBundleChapters`, `netChapterText`, `clearNetCache`, `netProve` (owner moderation), `netBook`, `netState`, `onNetChange`, `NET` shortcut helpers, and `GENRE_HUE`.
- `src/app/views/network.js` — shared discovery and reading (52 KB): `#/network` front page, `#/network/browse` (keyset cursor pagination, tag facets, genre/status/NSFW/crossover filters, time windows), `#/network/rankings` (Trending, Power, Most read, Top rated, Most saved, Fresh ink), story page, chapter comments, publish sheet, review/comment modals, author avatars, 300 px cover thumbnails, and the three collapsible card actions.
- `src/app/cloud.js` — compressed bundles, resized assets and bounded caches (12.6 KB): `safeAssetUrl`, `sha256Hex`, `gzipBytes`/`gunzipBytes` (`CompressionStream`), `packBundle`/`unpackBundle`, `resizeImage` (300 px WebP/AVIF browse thumb, full-res cover, 64/128 px avatars), `uploadAsset` (with offline fallback), `cachePut`, `cacheStats`, `pruneCaches`, `pruneOrphanAvatars`. Caps: thumbnails **7 d / 40 MB**, full covers **14 d / 80 MB** (pinned entries exempt), content-hashed avatars **30 d / 15 MB** (immutable, coalesced in memory so repeat author cards share one fetch). Viewport-windowed image rendering uses blurred placeholders, fade-in and distant eviction.
- `src/app/cloud-actions.js` — three collapsible, fadable icon actions shared by browse cards, story pages and the personal library (6.9 KB): **Save to Library** (lightweight metadata + thumbnail + progress synced to username/vault), **Download** (pin full compressed bundle and full-resolution cover/images in persistent `kv` for offline reading), **Export** (expands to PDF, EPUB, MD icons built on click from the bundle).
- `src/app/cloud-vault.js` — per-user vault sync (9.7 KB): per-user isolation by `u:<userId>` (SHA-256 of username), auth via a vault key derived from the local account passHash (server stores only a salted hash), offline detection, sync outbox with UUID opIds and idempotent retries, `saveToLibrary`, `removeSaved`, `reportProgress`, `downloadForOffline`, `unpin`, `getPinnedBundle`, `getPinnedFull`, `flushOutbox`.
- `src/app/views/cloud-library.js` — personal `#/library` (6.2 KB): saved books and fanfics synced to username/vault; offline automatically shows vault-only with **Downloaded** vs. **Saved only** badges and outbox status, plus export/unpin/remove controls.

### Server (`server/`)

- `server/index.js` — zero-dependency Node 18+ static + upload + WebSocket server (6.6 KB): MIME map, path traversal guard, `/api/upload` (validated image/binary upload into `data/uploads/`), `/api/health`, `/rpc` WebSocket upgrade, `data/state.bin` durable byte array loaded at boot and written atomically via a temporary file with debounced save. `PORT`, `HOST`, `STATE_FILE` environment overrides.
- `server/ws.js` — minimal RFC 6455 implementation (3.5 KB): handshake with `Sec-WebSocket-Accept`, masked frame decode, text/binary/ping/pong/close opcodes, length 7/16/64-bit framing. No npm packages.
- `server/state-rpc.js` — authoritative RPC handlers and 50 MiB fixed-layout state (47 KB): 27 methods (see [Architecture](docs/ARCHITECTURE.md)), strict URL/size/UTF-8 validation, votes deduplicated per 20-hour bucket, rate limits, moderation via `conn.isDev`, `sweepAvatars()` orphan cleanup on a 5-minute tick, and compaction of the v2 string area when >70% full.

### Bundled data & assets

- `src/books/index.json` — catalog of bundled volumes and lazily loaded chapter paths.
- `src/ASOIAF/` — 620 files / 13.5 MB: book metadata, 487 Markdown chapter documents (~1.79M words) for the five published novels plus planned/unpublished volume folders, per-volume character/house/place JSON and per-folder READMEs.
- `src/Game_of_Thrones/` — 135 files / 0.44 MB: 8 seasons, 73 episode Markdown files, TV character and place data.
- `src/index/` — four generated cross-reference indexes (0.54 MB): `search.json` (2,134 characters and aliases), `art.json` (art mappings), `style.json` (prose style profile), `voice-genders.json` (3,817 gendered names/aliases).
- `src/assets/` — 1,646 files / 13.8 MB: `thumbnail.jpg`, `favicon.png`, and 1,627 local WebP card illustrations (`art/books/`, characters, houses, places, seasons, motifs).
- `src/audio/` — 19 files / 6.0 MB: 5 MP3 soundtrack tracks, 3 ambience loops, 10 MP3 interface sounds, and `README.md` with the rebuild recipe.
- `src/tts/` — 7 files / 23.0 MB: vendored Paradee 1.3 offline neural voice runtime (`paradee13.js`, `paradee13.bin`, `paradee-drama.js`, `kokoro.bundle.js`, `ort.wasm.min.mjs`, `lame.min.js`, `README.md` with rebuild recipe). Loaded lazily on first read-aloud.

---

## Data-driven content (the engine reads it, never hardcodes it)

All canon text, episode transcripts, characters, houses, places, art mappings, search entries, style measurements and gendered voice names live in JSON or Markdown under `src/`. `src/app/core.js` exposes lazy cached loaders (`jget`, `lib`, `searchIndex`, `bookData`, `seasonData`, `bookCharacters`, `tvCharacters`, `bookHouses`, `tvHouses`, `placesData`, `tvPlacesData`, `sourcesData`), so the browser fetches only the index it needs and loads chapters on demand. `src/books/index.json` maps every built-in volume to its Markdown chapter list; `src/app/books-store.js` fetches and caches chapters as the reader reaches them, then merges local user books from `root.kv.icefireBooks`.

The derived tag system (`src/app/tags.js`) computes tags from the data itself — book group, season, character house/culture/POV, house region, place region and holders, shelf status — instead of maintaining a separate tag database. Personal tags live in a single IndexedDB folder. `src/app/art.js` resolves a card to real local art first and a deterministic hashed motif second, so no card ever renders a broken image. `src/index/style.json` is generated from the 412 ASOIAF chapters by a profile builder; `src/index/voice-genders.json` is generated from `search.json` with ambiguous collisions dropped.

## Reading studio

`readerView` (`src/app/views/reader.js`) supports continuous scroll and a real one-page-at-a-time box (`src/app/paginate.js` + `src/app/paged.js`). Pagination is pure: it splits sentences, packs them against a DOM `measure()` callback, and stores **character anchors**, so a position survives font size, line spacing, theme or viewport changes. Highlights, notes, X-Ray, full-text search and TTS word offsets all reference the same block indices; media `<figure>` blocks receive their own page without shifting `data-p` indices.

Ten complete appearance palettes come from CSS custom properties on `:root[data-theme][data-accent]` — dark/light × gold/ember/ice/sage/rose — controlling surfaces, borders, text, ambient glow and the reader's independent paper ramp (`--r-dark-*` / `--r-lite-*`), plus compact/comfortable density tokens (`--d-*`) and reduced-motion support. Quote cards read the live CSS tokens so they match the active palette. Local insights (`src/app/insights.js`) track reading time, streaks, pace, a heatmap and a daily goal entirely in `localStorage`.

## Unified media pipeline

One markdown media syntax — `![alt](url "caption")`, bare media URLs, `media:<id>` tokens and safe `<img>`/`<video>`/`<audio>` tags — works in chapters, comments, reviews, story editor and assistant chat (`src/app/media.js`). User-added files are downscaled to WebP on a canvas (animated GIF/WebP preserved) and stored in `root.kv.icefireMedia` under a 36 MB / 160-item cap; chapters store short `media:<id>` tokens instead of base64 blobs, so chapter text stays small. `stripMediaMarkdown` keeps prose word counts, X-Ray, TTS and AI context clean. A delegated global lightbox provides prev/next/caption/Esc/arrows/swipe across every view. `epub.js` extracts embedded EPUB/HTML/ZIP images into the same library. Public Network comment attachments upload to the configured server with an always-visible privacy note right beside the attach button.

## Voice & prosody engine

`speakText` (`src/app/speech.js`) lazily starts a single Paradee 1.3 worker from `src/tts/` (~23 MB, self-contained, zero external requests). Before synthesis, `parseProsody` (`src/app/prosody.js`) keeps every punctuation mark and converts commas, semicolons, periods, `!`, `?`, ellipses, dashes, capitals, bold and italics into explicit pauses, pace, pitch, gain and mood changes. It classifies quoted dialogue, thought variations and narration, then resolves each character name against `voice-genders.json` and **hard-locks** male characters to Puck/Fable and female characters to Heart/Isabella across all their lines and thoughts. Segments are concatenated into one WAV with a sample→word timeline; `speech-highlight.js` wraps visible words in `<span class="tts-w">` and advances `.tts-w-on` / `.tts-line-on` in both chat and reader. The optional drama layer (`paradee-drama.js`) adds procedural ambience and SFX. When the neural engine is unavailable, a browser `speechSynthesis` fallback uses the same prosody segmentation and gender-matched voices. The bundled 5-track soundtrack, 3 ambience loops and 10 SFX (`src/app/audio.js`) are local MP3s.

## Writing workspace & tagging

The writing workspace is organized around a story record (`src/app/writer.js`) stored in `root.kv.icefireStories`: chapters, status, pen name, fandoms, AO3-style rating, free tags, cover, word-goal logs, snapshots and story bible. `views/fanfics.js` is the dashboard, `views/story.js` the editor, `views/story-plan.js` the Outline/Story Bible/Stats tabs, `views/story-sheets.js` the settings/export/preview sheets. `craft.js` gives countable, word-cited critiques (quotation attribution, tell flags, head hops, pacing) with no model call; `entities.js` resolves 2,134 canon names and their nicknames/epithets for story X-Ray and mention graphs.

Tagging follows the AO3 model (`src/app/fanfic-tags.js`): six built-in Ice & Fire fandoms (two or more = crossover), five ratings (Not rated / General / Teen and up / Mature / Explicit), and weighted free tags. `nsfwInfo` combines the rating, weighted tag words, a prose scan (`scanProse` / `nsfwProse`) and the author's adult/clean override, returning a `why` list so the user can see *why* a work was classified. `nsfw.js` is a single global switch; adult works are hidden on the dashboard until enabled. `fic-import.js` accepts ZIP, PDF, DOCX, HTML, EPUB, MD, TXT or a multi-chapter story URL and auto-detects fandoms, title, author and tags. `export-on-demand.js` builds Markdown, EPUB (minimal ZIP + CRC32) and PDF (minimal PDF 1.4) directly in the browser — no libraries, no pre-stored export files.

## Assistant, image studio & humanizer

`src/app/ai.js` presents one streaming interface over three providers: the built-in offline assistant (default, with local canon retrieval), any OpenAI-compatible endpoint with a user-supplied key (BYOK), or a localhost model. Context retrieval scores word-boundary and proper-noun matches and caps at 1,400 chars; extra context from the reader is **one-shot** and trimmed around the question so it cannot derail later turns. Prompts are structured as `<SYSTEM>` rules, `<MESSAGES>` transcript, `<CONTEXT>` and a final `TASK:` line for prefix caching; creative style instructions are only attached to creative requests (`isCreativeRequest`), not factual questions.

`views/ai.js` supports retry variants with `<`/`>` navigation and sideways slide, confirm-before-delete cascade, continue on the latest reply, streaming auto-scroll, copy, read-aloud, dictation, a one-click image-generation icon and roleplay photo mode. `imaging.js` finishes every image prompt with a camera "look" and an anti-illustration guard; `photo.js` turns roleplay chat into a candid photograph via a structured 4-turn state; `humanize.js` supplies a style brief measured from real ASOIAF prose, a deterministic cliché cleaner (`deslop`), and a naturalness score (`scoreProse`) with an inline badge on creative replies.

## Shared Library Network & server state

`server/state-rpc.js` holds a single durable **50 MiB fixed-layout byte array** (`data/state.bin`) with two independent regions. The v1 region starts at offset 0 and never moves:

| Region | Offset | Size / capacity |
| --- | --- | --- |
| v1 header (`LNF1`) | `0` | 256 B (magic, version, counts, bump pointer, vote ring head) |
| story slots | `256` | 512 × 640 B (never reused) |
| chapter slots | `327,936` | 8,192 × 64 B (text lives in the text area) |
| comment slots | `852,224` | 6,144 × 512 B (400 B body each; reviews + chapter comments) |
| power-stone ring | `3,997,952` | 4,096 × 12 B (votes deduped per 20-hour bucket) |
| v1 text area | `4,047,104` | bump-allocated UTF-8 chapter text |

The v2 cloud region is appended at the **end** of the array (`state.length − 8 MiB`, `magic "IFV2"`) so all v1 offsets are untouched: 400 user/avatar slots (64 B), 1,024 compressed-bundle metadata slots (64 B), 600 per-user vault slots (64 B), 600 content-hashed avatar registry slots (64 B), a 512-entry idempotent sync opId ring (32 B), and a bump-allocated compact-JSON string area that is compacted when >70% full. Writes go through an atomic temp-file rename with debounced save.

All 27 RPCs are JSON frames over one WebSocket per page (`{"id":42,"method":"genres","data":"{}"}` → `{"id":42,"result":"{...}"}`):

- **Catalog:** `genres`, `catalog`, `story`, `chapter`, `mine`
- **Publishing:** `saveStory`, `saveChapter`, `removeChapter`, `removeStory`
- **Community:** `stone`, `reviews`, `postReview`, `comments`, `postComment`, `report`, `hide`, `mod` (owner-only via `conn.isDev`)
- **Discovery:** `browse` (keyset cursor, tag facets, filters, time windows), `rankings` (Trending, Power, Most read, Top rated, Most saved, Fresh ink)
- **Cloud:** `saveBundle`, `bundle`, `setAvatar`, `avatar`, `vaultSync`, `vaultGet`, `cloudStats`, `gc` (owner-only)

All user-supplied URLs, lengths and UTF-8 bodies are validated server-side; HTML is escaped on render; text is sanitized on input. Public content is readable by every visitor; moderation (`hide`, `mod`, `gc`) requires `conn.isDev`, which is never assignable by a client.

## Compressed bundles, caches & personal vault

Rather than storing every chapter as a separate small file, `src/app/cloud.js` packs a story's chapters into one gzip-compressed bundle with a SHA-256 content hash and registers its metadata (URL, hash, size, chapter count, word count, cover thumb/full URLs and hashes) in the v2 region. Cover thumbnails are resized to 300 px WebP/AVIF; avatars are deduplicated by content hash and shared across author cards with in-memory fetch coalescing.

Three bounded LRU+TTL caches keep memory and storage predictable: browse thumbnails **7 days / 40 MB**, full-resolution covers **14 days / 80 MB** (pinned entries stay), avatars **30 days / 15 MB** (immutable). Images render inside a buffered viewport window with blurred placeholders and fade-in, and distant images are evicted without flicker. `pruneCaches` and the server's `sweepAvatars()` handle automatic browse-cache pruning and orphaned-avatar cleanup.

`cloud-vault.js` isolates every user's library by `u:<userId>` (SHA-256 of username) and derives the vault key from the local account passHash — the server stores only a salted hash, never a plaintext password. The three card actions are **Save to Library** (lightweight metadata + thumbnail + progress), **Download** (pin the full bundle and full-resolution cover/images in persistent `kv` for offline reading) and **Export** (on-demand PDF/EPUB/MD from the bundle). `#/library` shows saved books and fanfics; offline it automatically falls back to vault-only with **Downloaded** vs. **Saved only** badges and queues edits in a UUID-keyed sync outbox that retries idempotently through the 512-entry opId ring.

## Accounts, backup & privacy

Your library, local account (salted PBKDF2 password hash), reading progress, highlights, notes, private drafts, API keys and local media stay in your browser (IndexedDB `icefire*-db` folders and `localStorage["icefire.library.v1"]`). `vault.js` / `vault-ui.js` can snapshot everything into one JSON file (keys and passwords excluded) and restore it later. The shared Network is opt-in: publishing a story, uploading a cover or a public comment attachment sends that content to the configured server where other visitors can read it. AI text and image generation go only to the provider you select (built-in offline, or your configured endpoint). The local neural voice engine, bundled audio and all exports make no network requests.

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

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — RPC protocol, byte-level state layout, cache policy
- [Changelog](CHANGELOG.md) — major releases
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Voice runtime notes](src/tts/README.md) · [Audio notes](src/audio/README.md)

## License

MIT — see [LICENSE](LICENSE). Bundled third-party runtimes retain their own notices in `src/tts/`. Fan-authored stories published through the Network remain the property of their authors.
