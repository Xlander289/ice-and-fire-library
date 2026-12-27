# Architecture

## Runtime layers

1. **Browser shell** (`index.html`) — loads the stylesheet, the early theme script, `src/lib/platform.js`, and the ES module entry `src/app/main.js`.
2. **Platform runtime** (`src/lib/platform.js`) — implements the six capabilities the app needs without external plugins: IndexedDB `kv` folders, uploads with an offline data-URL fallback, a built-in text/image provider with optional OpenAI-compatible endpoints, `superFetch`, and a WebSocket RPC client.
3. **Application modules** (`src/app/`) — hash router, local account, settings, reader, writer, media pipeline, voice/prosody, AI assistant, cloud asset pipeline, and Network client. All persistent local state is in IndexedDB (`icefire*-db`) or localStorage (`icefire.library.v1`).
4. **Server** (`server/`) — `index.js` serves static files and uploads and hosts the WebSocket at `/rpc`; `ws.js` is a minimal RFC 6455 implementation; `state-rpc.js` holds the authoritative RPC handlers.

## RPC protocol

One WebSocket per page. The client sends JSON frames:

```json
{"id": 42, "method": "genres", "data": "{}"}
```

The server replies:

```json
{"id": 42, "result": "{\"ok\":true,\"genres\":[...]}"}
```

`result` is a JSON-encoded string (matching the client's `sock.rpc[method](payload)` interface). Errors return `{"id":42,"error":"..."}`. Handler methods are registered on `self.rpc` and receive `{ conn }` plus the parsed data object. `conn.net` holds network identifiers for rate limiting and vote deduplication; `conn.isDev` is true only for loopback connections.

## State layout (`data/state.bin`)

A fixed 50 MiB `Uint8Array` with two independent regions:

| Region | Offset | Contents |
| --- | --- | --- |
| v1 header | `0..256` | magic `LNF1`, version, counts, bump pointer, vote ring head |
| v1 story slots | `256` | 512 × 640 B (`327,936` end) |
| v1 chapter slots | `327,936` | 8,192 × 64 B (`852,224` end) |
| v1 comment slots | `852,224` | 6,144 × 512 B, 400 B body (`3,997,952` end) |
| v1 power-stone ring | `3,997,952` | 4,096 × 12 B (`4,047,104` end) |
| v1 text area | `4,047,104` | bump-allocated chapter text |
| v2 header | `44,040,192` (`state.length − 8 MiB`) | magic `IFV2`, version, bump pointer, counts, browse revision |
| v2 registries | `44,040,448` | 400 user/avatar slots × 64 B, 1,024 bundle slots × 64 B, 600 vault slots × 64 B, 600 hashed-avatar slots × 64 B, 512 opId ring × 32 B |
| v2 string area | `STR_AT` | bump-allocated compact JSON, compacted when >70% full |

The v2 region is appended at the end of the array; all v1 offsets remain unchanged. State is written atomically via a temporary file and debounced save.

## Caching and offline behavior

Three bounded LRU+TTL caches in `src/app/cloud.js`: browse thumbnails (7 days / 40 MB), full-resolution covers (14 days / 80 MB, pinned entries exempt), and content-hashed avatars (30 days / 15 MB, immutable, coalesced in memory). Downloaded bundles and full covers are pinned in `kv.icefireVault` per user; `#/library` falls back to vault-only with Downloaded vs. Saved-only badges and queues local edits in a sync outbox when offline.

## RPC methods (27)

| Group | Methods |
| --- | --- |
| Catalog | `genres`, `catalog`, `story`, `chapter`, `mine` |
| Publishing | `saveStory`, `saveChapter`, `removeChapter`, `removeStory` |
| Community | `stone`, `reviews`, `postReview`, `comments`, `postComment`, `report`, `hide`, `mod` |
| Discovery | `browse` (keyset cursor, tag facets, filters, windows), `rankings` (Trending, Power, Most read, Top rated, Most saved, Fresh ink) |
| Cloud & vault | `saveBundle`, `bundle`, `setAvatar`, `avatar`, `vaultSync`, `vaultGet`, `cloudStats`, `gc` |

`hide`, `mod` and `gc` require `conn.isDev`. All handlers validate URL shape, UTF-8 byte length and rate limits; errors return `{ok:false, error}` without aborting the socket.
