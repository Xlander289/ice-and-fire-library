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
| v1 story slots | `256` | 512 × 640 B |
| v1 chapter slots | calculated | 8192 × 64 B |
| v1 comment slots | calculated | 6144 × 512 B |
| v1 power-stone ring | calculated | 4096 × 12 B |
| v1 text area | `TEXT_AT` | bump-allocated chapter text |
| v2 header | `state.length − 8 MiB` | magic `IFV2`, version, bump pointer, counts, browse revision |
| v2 registries | calculated | users/avatars, bundles, per-user vaults, hashed avatars, idempotent opId ring |
| v2 string area | `STR_AT` | bump-allocated compact JSON, compacted when near capacity |

The v2 region is appended at the end of the array; all v1 offsets remain unchanged. State is written atomically via a temporary file and debounced save.

## Caching and offline behavior

Three bounded LRU+TTL caches in `src/app/cloud.js`: browse thumbnails (7 days / 40 MB), full-resolution covers (14 days / 80 MB, pinned entries exempt), and content-hashed avatars (30 days / 15 MB, immutable, coalesced in memory). Downloaded bundles and full covers are pinned in `kv.icefireVault` per user; `#/library` falls back to vault-only with Downloaded vs. Saved-only badges and queues local edits in a sync outbox when offline.
