# Changelog

All notable changes are organized by major release. Semantic versioning is used.

## 3.0.0

- **Shared Library Network** — authoritative WebSocket RPC server with a durable 50 MiB fixed-layout state, genres, ratings, reviews, chapter comments, power stones, and moderation.
- **Cloud discovery** — cursor-paginated browsing, tag facets, time windows, five ranking boards, and adult/crossover filters.
- **Compressed cloud bundles & personal vault** — gzip + SHA-256 chapter bundles, resized WebP/AVIF cover thumbnails and content-hashed avatars, bounded LRU+TTL caches, viewport-windowed media with blurred placeholders, idempotent per-user vault sync, offline vault-only mode with a sync outbox, and Downloaded vs. Saved-only badges.
- **Three card actions** — Save to Library, Download (pin bundle and full-resolution cover for offline reading), and on-demand Export to PDF, EPUB, or Markdown.
- **Standalone distribution** — zero-dependency Node server, browser-native platform runtime, configurable endpoints, and offline-first local fallbacks.

## 2.0.0

- **Unified media pipeline** — one markdown media syntax across chapters, comments, reviews, the writing workspace and assistant chat; local media library with token references, lightbox, paste/drop, and EPUB/HTML/ZIP image extraction.
- **Neural voice system** — bundled Paradee 1.3 offline TTS, punctuation and markdown prosody, dialogue/thought/narration detection, gender-locked character voices, and synchronized word/line highlighting.
- **Assistant controls** — retry variants with navigation, delete-with-confirmation cascade, continue, streaming auto-scroll, one-click image generation, photoreal photo studio, roleplay photo mode, humanizer and prose scoring.
- **Appearance system** — ten complete palettes across dark/light themes, compact/comfortable density, and reduced-motion support.

## 1.0.0

- **Offline-first library** — full text of the published novels, companion volumes, TV seasons, episodes, characters, houses and places with a local search index.
- **Reading studio** — scroll and paged reading, typography, highlights, notes, X-Ray, search, quote cards, progress and local reading insights.
- **Writing workspace** — fanfiction dashboard, chapter studio, outline board, story bible, craft critique, word goals, snapshots, AO3-style tagging, automatic prose content scan, and Markdown/EPUB/PDF export.
- **Local account & settings** — salted PBKDF2 account, profile, backup/restore, appearance preferences, and AI provider configuration.
