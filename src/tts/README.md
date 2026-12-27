# Local voice runtime (`src/tts/`)

Paradee 1.3 (8M int8 ONNX, 24 kHz) and the audio-drama layer, vendored so read-aloud makes zero third-party requests.

| File | Role |
| --- | --- |
| `paradee13.js` | engine (`createParadee`, `say`, `sayRaw`, `sayWav`, `floatToWavBlob`); local URLs, blob-served runtime scripts for workers |
| `paradee13.bin` | 19.7 MB `P11BNDL1` bundle: ONNX Runtime wasm/mjs, int8 model, tokenizer |
| `kokoro.bundle.js` | self-contained ESM grapheme-to-phoneme runtime |
| `ort.wasm.min.mjs` | standalone ONNX Runtime ESM glue (wasm-only entry) |
| `lame.min.js` | MP3 encoder for the classic worker |
| `paradee-drama.js` | character/mood script parser, procedural SFX and ambience beds, voice FX |

The app uses the four English voices (`fable`, `puck`, `heart`, `isabella`). Non-English phonemizers are not shipped, so those voices are unavailable and never fetched.
