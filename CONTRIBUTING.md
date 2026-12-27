# Contributing

Thanks for helping improve the library.

## Getting started

1. Start the local server with `node server/index.js` and open `http://localhost:8080`.
2. Use `npm run health` to verify the RPC server is up.
3. Keep changes focused; the front end is plain ES modules with no build step.

## Project conventions

- Front-end modules live in `src/app/`; shared runtime shims in `src/lib/`; bundled data and media in `src/`.
- Authoritative server handlers live in `server/state-rpc.js`; the fixed byte layout is versioned and additive — never shift existing offsets.
- Keep all assets local whenever possible; runtime network requests should be opt-in and disclosed in the UI.
- Validate at desktop (1440×900) and mobile (390×844) widths, and check the browser console.

## Before opening a pull request

- Describe the motivation and the behavior change, and note any data-layout changes.
- Include reproduction steps for fixes and screenshots for visual changes.
- Do not commit `data/`, local configuration, or generated scratch files.

By contributing you agree that your work is licensed under the MIT license.
