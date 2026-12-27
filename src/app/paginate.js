/* paginate.js — promoted from night/engine/paginate.js. Paged-reading layout: paged reading for long chapters, the #1 gap in COMPETITIVE.md.
   Pure logic: no DOM, no globals. You give it blocks of text and a measure() callback; it gives back pages.
   Fragments keep their character offsets in the original block, so a resize re-paginates and lands the
   reader on the same word instead of the same page number.

   packPages(blocks, { maxHeight, measure(text, kind, startsBlock), gap })
     blocks: [{ text, kind? }]   kind is free-form ("p", "h2", "quote", "break"); default "p"
     measure returns the pixel height a fragment will take
   → { pages: [{ fragments: [{ block, start, end, text, kind, startsBlock }], used }], height: maxHeight }

   splitSentences(text) → [{ text, start, end }] — sentence spans that re-join to the input exactly.
   pageOfAnchor(pages, offset) → { page, fragment } for a global character offset (see anchors). */

export const ELLIPSIS = "\u2026";

/* ---------- sentence spans (exact slices, never normalised) ---------- */
export function splitSentences(text) {
  const s = String(text == null ? "" : text);
  const out = [];
  let start = 0;
  const endRe = /([.!?\u2026]+["'\u201d\u2019)\]]*|\u2014\s*["'\u201d])/;
  let m;
  const re = new RegExp(endRe.source, "g");
  while ((m = re.exec(s))) {
    let end = m.index + m[0].length;
    // swallow the whitespace after the stop so a fragment never starts with a lone space
    while (end < s.length && /\s/.test(s[end])) end++;
    if (end > start) out.push({ text: s.slice(start, end), start, end });
    start = end;
    re.lastIndex = end;
  }
  if (start < s.length) out.push({ text: s.slice(start), start, end: s.length });
  return out;
}

/* the last word break at or before n (whitespace kept on the left slice, so head + tail === text) */
function lastWordBreak(text, n) {
  for (let i = n; i > 0; i--) if (/\s/.test(text[i - 1])) return i;
  return 0;
}

/* the best split point at or before n: a sentence end if one exists past the midpoint, else a word break */
function splitPoint(text, n) {
  if (n >= text.length) return text.length;
  const min = Math.max(1, Math.floor(n * 0.4));
  let best = 0;
  for (const sp of splitSentences(text)) {
    if (sp.end > n) break;
    if (sp.end >= min) best = sp.end;
  }
  if (best) return best;
  const w = lastWordBreak(text, n);
  return w > 0 ? w : n;
}

/* how much text fits in `room` px, measured by height(bytes) → px, for a block whose "startsBlock" flag changes the style */
function fitPrefix(text, room, h) {
  if (room <= 0) return 0;
  if (h(text) <= room) return text.length;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (h(text.slice(0, mid)) <= room) lo = mid; else hi = mid - 1;
  }
  if (lo <= 0) return 0;
  const cut = splitPoint(text, lo);
  return cut > 0 ? cut : lo;
}

export function packPages(blocks, opts = {}) {
  const maxHeight = Number(opts.maxHeight) || 600;
  const gap = Number(opts.gap) || 0;
  if (typeof opts.measure !== "function") throw new Error("packPages: opts.measure(text, kind, startsBlock) is required");
  const measure = opts.measure;
  const pages = [];
  let page = { fragments: [], used: 0 };
  pages.push(page);
  const open = () => { page = { fragments: [], used: 0 }; pages.push(page); };

  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi] || {};
    const kind = b.kind || "p";
    const full = String(b.text == null ? "" : b.text);
    if (!full) continue;
    if (b.kind === "media") {
      if (page.fragments.length || b.alwaysStart) open();
      page.fragments.push({ block: bi, start: 0, end: full.length, text: full, kind: "media", html: b.html || "", startsBlock: true });
      page.used = maxHeight;
      open();
      continue;
    }
    let pos = 0;
    let guard = 0;
    while (pos < full.length) {
      if (++guard > 100000) throw new Error("packPages: runaway split");
      const rest = full.slice(pos);
      const startsBlock = pos === 0;
      const prev = page.fragments[page.fragments.length - 1];
      const gapHere = prev && prev.block !== bi ? gap : 0;
      // free space the measurer can still use; for a continuation fragment the style is the block's body style
      const styleStarts = startsBlock && (!!b.alwaysStart || !prev);
      const h = t => measure(t, kind, styleStarts);
      const room = maxHeight - page.used - gapHere;
      if (h(rest) <= room) {
        page.fragments.push({ block: bi, start: pos, end: full.length, text: rest, kind, startsBlock });
        page.used += gapHere + h(rest);
        pos = full.length;
        continue;
      }
      if (page.fragments.length) { open(); continue; }   // try the whole thing on a fresh page first
      // the page is empty and the block still doesn't fit: cut it
      let cut = fitPrefix(rest, room, h);
      if (cut <= 0) {
        // even the shortest text is taller than a page: put one word down and move on (never loop)
        const m = /^\s*\S+/.exec(rest);
        cut = m ? m[0].length : rest.length;
      }
      const head = rest.slice(0, cut);
      page.fragments.push({ block: bi, start: pos, end: pos + cut, text: head, kind, startsBlock });
      page.used += gapHere + h(head);
      pos += cut;
      if (pos < full.length) open();
    }
  }
  // drop a trailing empty page (a block that ended exactly at the page bottom)
  while (pages.length > 1 && !pages[pages.length - 1].fragments.length) pages.pop();
  return { pages, height: maxHeight };
}

/* ---------- anchors: remember a word, not a page number ---------- */
export function blockOffsets(blocks) {
  const offs = [];
  let at = 0;
  for (const b of blocks) { offs.push(at); at += String((b && b.text) || "").length; }
  return offs;
}
export function globalOffset(blocks, offsets, block, pos) {
  return (offsets[block] || 0) + pos;
}
/* first fragment at or after the global offset */
export function pageOfAnchor(pages, blocks, offsets, offset) {
  const target = Math.max(0, Number(offset) || 0);
  for (let p = 0; p < pages.length; p++) {
    for (const f of pages[p].fragments) {
      const a = (offsets[f.block] || 0) + f.start, b = (offsets[f.block] || 0) + f.end;
      if (b > target) return { page: p, fragment: f, at: Math.max(a, target) };
    }
  }
  return { page: Math.max(0, pages.length - 1), fragment: null, at: target };
}
/* where the top of page `p` sits in the document — store this (not the page number) as you close the book */
export function anchorOfPage(pages, offsets, p) {
  const pg = pages[p];
  if (!pg || !pg.fragments.length) return 0;
  const f = pg.fragments[0];
  return (offsets[f.block] || 0) + f.start;
}

/* ---------- stats for the reader footer ---------- */
export function pageStats(pages) {
  const chars = pages.map(p => p.fragments.reduce((n, f) => n + f.text.length, 0));
  return { pages: pages.length, chars, avg: chars.length ? Math.round(chars.reduce((a, b) => a + b, 0) / chars.length) : 0 };
}
