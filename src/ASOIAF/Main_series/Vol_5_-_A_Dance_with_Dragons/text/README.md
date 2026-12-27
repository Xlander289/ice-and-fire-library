# A Dance with Dragons — full text

Plain Markdown, one file per chapter, plus `chapters.json` (manifest). Generated from the owner-supplied EPUB by `tools/export-book-text.js`.

- `chapters.json` — `{ id, book, author, volume, count, chapters: [{ n, title, pov, words, file }] }`; `file` is relative to this volume folder.
- `NNN-slug.md` — chapter text: first line `# Title`, then paragraphs separated by blank lines (inner headings use `## `).
- Read it in the app: Reader → "A Dance with Dragons". Any generator can fetch `chapters.json` and then the chapter files.
