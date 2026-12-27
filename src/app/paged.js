/* paged.js — promoted from night/app/paged-reader.js (the paged reading screen, built on paginate.js).
   One page at a time in a real page box, a progress bar, page-turn keys, and a position stored as a
   character anchor so a font-size change, a rotation or a resize never loses your place.

   const r = mountPagedReader(host, {
     blocks: [{ text, kind }],      // chapter paragraphs (kind "h2" for a sub-heading)
     width, height,                 // page box in px (or omit and call r.fit())
     font: "serif" | "sans", size: 19, lineHeight: 1.62, gap: 14,
     startAnchor: 0, storageKey: "…", onChange(position)
   });
   r.next() · r.prev() · r.open(anchor) · r.fit() · r.setFont() · r.setSize() · setLineHeight() · setWidth()
   r.repaginate() · r.position() · r.pages() · r.stats() · r.destroy()

   Colours come from CSS variables when the host has them (--rbg --rfg --rline --rmut --rpanel --racc,
   which is what the reader themes set), with the original night-palette fallbacks. */

import { packPages, blockOffsets, pageOfAnchor, anchorOfPage, pageStats, globalOffset, splitSentences } from "./paginate.js";

export { packPages, blockOffsets, pageOfAnchor, anchorOfPage, pageStats, globalOffset, splitSentences };
const STACKS = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};
const fontById = id => ({ id, stack: STACKS[id] || STACKS.serif });

const CSS = `
.np-reader{ display:flex; flex-direction:column; gap:10px; font-family:Georgia,'Times New Roman',serif; color:var(--rfg,#eee4cd); background:var(--rbg,#17120c); border:1px solid var(--rline,#352a1a); border-radius:16px; padding:14px 16px 10px; box-sizing:border-box; }
.np-bar{ display:flex; align-items:center; gap:10px; font-size:.78rem; color:var(--rmut,#958868); }
.np-bar b{ color:var(--racc,var(--acc-b,#e0b354)); font-weight:600; letter-spacing:.02em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.np-bar .np-n{ margin-left:auto; font-variant-numeric:tabular-nums; white-space:nowrap; }
.np-page{ position:relative; overflow:hidden; }
.np-page h2{ margin:0 0 .5em; font-size:1.5em; line-height:1.2; color:var(--racc,var(--acc-b,#f7d98e)); font-weight:600; }
.np-page p{ margin:0 0 1em; text-align:justify; hyphens:auto; }
.np-page p:last-child{ margin-bottom:0; }
.np-measure{ position:absolute; left:-9999px; top:0; visibility:hidden; pointer-events:none; }
.np-foot{ display:flex; align-items:center; gap:10px; padding-top:8px; border-top:1px solid var(--rline,#2a2114); }
.np-foot button{ min-width:42px; height:34px; border-radius:10px; border:1px solid var(--rline,#4a3a22); background:var(--rpanel,#1f1810); color:var(--rfg,#eee4cd); font-size:1rem; cursor:pointer; }
.np-foot button:hover:not(:disabled){ border-color:var(--racc,var(--acc-d,#8a6a2c)); color:var(--racc,var(--acc-b,#f7d98e)); }
.np-foot button:disabled{ opacity:.35; cursor:default; }
.np-bar-p{ flex:1; height:4px; border-radius:2px; background:var(--rline,#2a2114); overflow:hidden; }
.np-bar-p i{ display:block; height:100%; background:var(--racc,var(--acc-b,#e0b354)); transition:width .2s ease; }
.np-foot .np-pct{ font-size:.74rem; color:var(--rmut,#958868); min-width:52px; text-align:right; font-variant-numeric:tabular-nums; }
.np-reader:focus-visible{ outline:2px solid var(--racc,var(--acc-b,#e0b354)); outline-offset:2px; }
@media (prefers-reduced-motion:reduce){ .np-bar-p i{ transition:none; } }
`;
let styleEl = null;
/* one stylesheet for the whole document: every colour is a var() with the night palette as its fallback,
   so a plain host looks like the prototype and the reader's themes repaint it without touching the sheet */
export function ensureStyle(doc = document) {
  if (styleEl && doc.head.contains(styleEl)) return styleEl;
  styleEl = doc.createElement("style");
  styleEl.id = "np-reader-style";
  styleEl.textContent = CSS;
  doc.head.appendChild(styleEl);
  return styleEl;
}

export function mountPagedReader(host, opts = {}) {
  if (!host) throw new Error("mountPagedReader: host element required");
  const doc = host.ownerDocument || document;
  ensureStyle(doc);
  const blocks = (opts.blocks || []).map(b => ({ text: String((b && b.text) || ""), kind: (b && b.kind) || "p", html: (b && b.html) || "" }));
  const offsets = blockOffsets(blocks);
  let font = fontById(opts.font || "serif") || null;
  const state = {
    size: Number(opts.size) || 19, lineHeight: Number(opts.lineHeight) || 1.62, gap: Number(opts.gap) || 14,
    width: Number(opts.width) || 0, height: Number(opts.height) || 0,
    pages: null, page: 0, anchor: Number(opts.startAnchor) || 0, destroyed: false,
  };
  const key = opts.storageKey || "";
  if (key && !state.anchor) { try { state.anchor = Number(localStorage.getItem(key)) || 0; } catch (e) { /* noop */ } }

  const escAttr = s => String(s == null ? "" : s).replace(/[<>&"]/g, "");
  host.innerHTML = `<div class="np-reader" tabindex="0" role="group" aria-label="${escAttr(opts.title || "Chapter")} — paged reader">
    <div class="np-bar"><b>${escAttr(opts.title || "Chapter")}</b><span class="np-n" data-n></span></div>
    <div class="np-page" data-page></div>
    <div class="np-foot">
      <button type="button" data-prev aria-label="Previous page" title="Previous page">\u2039</button>
      <div class="np-bar-p" aria-hidden="true"><i data-p></i></div>
      <button type="button" data-next aria-label="Next page" title="Next page">\u203a</button>
      <span class="np-pct" data-pct></span>
    </div>
  </div>`;
  const root = host.querySelector(".np-reader");
  const pageEl = root.querySelector("[data-page]");
  const nEl = root.querySelector("[data-n]");
  const pctEl = root.querySelector("[data-pct]");
  const barEl = root.querySelector("[data-p]");
  const prevBtn = root.querySelector("[data-prev]");
  const nextBtn = root.querySelector("[data-next]");

  /* the measurer is a copy of the page box off-screen, so heights come from the browser's own text layout */
  const meas = doc.createElement("div");
  meas.className = "np-measure";
  meas.style.fontFamily = font ? font.stack : "Georgia, serif";
  meas.style.fontSize = state.size + "px";
  meas.style.lineHeight = String(state.lineHeight);
  host.appendChild(meas);
  let cachedMeasure = new Map();
  const measure = (text, kind) => {
    const k = kind + "\u0001" + text.length + "\u0001" + text.slice(0, 24) + text.slice(-8);
    const hit = cachedMeasure.get(k);
    if (hit !== undefined) return hit;
    const el = doc.createElement(kind === "h2" ? "h2" : "p");
    el.style.cssText = "margin:0;padding:0;" + (kind === "h2" ? "font-size:1.5em;line-height:1.2;" : "");
    el.textContent = text;
    meas.style.width = (state.width || 600) + "px";
    meas.appendChild(el);
    const h = el.getBoundingClientRect().height || Math.ceil(text.length / 60) * state.size * state.lineHeight;
    meas.removeChild(el);
    cachedMeasure.set(k, h);
    return h;
  };

  function repaginate(keepAnchor) {
    if (state.destroyed) return;
    cachedMeasure = new Map();
    const w = state.width || host.clientWidth - 34 || 360;
    meas.style.width = w + "px";
    meas.style.fontFamily = font ? font.stack : "Georgia, serif";
    meas.style.fontSize = state.size + "px";
    meas.style.lineHeight = String(state.lineHeight);
    pageEl.style.height = (state.height || 0) + "px";
    pageEl.style.fontSize = state.size + "px";
    pageEl.style.lineHeight = String(state.lineHeight);
    pageEl.style.fontFamily = font ? font.stack : "Georgia, 'Times New Roman', serif";
    root.style.fontFamily = font ? font.stack : "Georgia, 'Times New Roman', serif";
    const maxH = state.height || Math.max(220, Math.round((typeof innerHeight === "number" ? innerHeight : 640) * 0.62));
    state.pages = packPages(blocks, { maxHeight: maxH, measure, gap: state.gap });
    const stats = pageStats(state.pages.pages);
    state.page = 0;
    if (keepAnchor !== false) {
      const at = pageOfAnchor(state.pages.pages, blocks, offsets, state.anchor);
      state.page = at.page;
    }
    paint(stats);
  }

  function paint(stats) {
    const pages = state.pages.pages;
    const pg = pages[state.page] || { fragments: [] };
    /* escape once, then build the page from fragments; a heading keeps its <h2>, body text flows in one block */
    const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    let html = "", open = false, openKind = "";
    for (const f of pg.fragments) {
      if (f.kind === "media") {
        if (open) { html += `</${openKind}>`; open = false; }
        html += `<div class="np-media">${f.html || ""}</div>`;
        continue;
      }
      const kind = f.kind === "h2" ? "h2" : "p";
      if (!open || kind !== openKind) { if (open) html += `</${openKind}>`; html += `<${kind}>`; open = true; openKind = kind; }
      else if (f.startsBlock) html += " ";
      html += esc(f.text);
    }
    if (open) html += `</${openKind}>`;
    pageEl.innerHTML = html || `<p><em>End of chapter.</em></p>`;
    nEl.textContent = `Page ${state.page + 1} of ${pages.length}`;
    const pct = pages.length > 1 ? Math.round((state.page / (pages.length - 1)) * 100) : 100;
    pctEl.textContent = pct + "%";
    barEl.style.width = pct + "%";
    prevBtn.disabled = state.page <= 0;
    nextBtn.disabled = state.page >= pages.length - 1;
    if (key) { try { localStorage.setItem(key, String(state.anchor)); } catch (e) { /* noop */ } }
    try { opts.onChange && opts.onChange(position()); } catch (e) { /* noop */ }
  }

  function position() {
    const pages = state.pages ? state.pages.pages : [];
    return { page: state.page, pages: pages.length, anchor: state.anchor, pct: pages.length > 1 ? Math.round((state.page / (pages.length - 1)) * 100) : 100 };
  }
  function go(n) {
    if (!state.pages) return false;
    const pages = state.pages.pages;
    const next = Math.max(0, Math.min(pages.length - 1, n));
    if (next === state.page) return false;
    state.page = next;
    state.anchor = anchorOfPage(pages, offsets, state.page);
    paint();
    return true;
  }

  function onKey(e) {
    if (state.destroyed) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); go(state.page + 1); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(state.page - 1); }
    else if (e.key === "Home") { e.preventDefault(); go(0); }
    else if (e.key === "End") { e.preventDefault(); go(state.pages ? state.pages.pages.length - 1 : 0); }
  }
  const prevClick = () => go(state.page - 1);
  const nextClick = () => go(state.page + 1);
  root.addEventListener("keydown", onKey);
  prevBtn.addEventListener("click", prevClick);
  nextBtn.addEventListener("click", nextClick);
  pageEl.addEventListener("click", e => { if (e.target === pageEl) root.focus(); });

  let resizeT = null;
  const onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (!state.destroyed) repaginate(true); }, 120); };
  if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("resize", onResize);

  repaginate(true);

  const api = {
    el: root,
    next: () => go(state.page + 1),
    prev: () => go(state.page - 1),
    open(anchor) {
      state.anchor = Math.max(0, Number(anchor) || 0);
      if (state.pages) {
        const at = pageOfAnchor(state.pages.pages, blocks, offsets, state.anchor);
        state.page = at.page;
      }
      paint();
      return position();
    },
    setSize(px) { state.size = Math.max(12, Math.min(34, Number(px) || 19)); repaginate(true); return state.size; },
    setLineHeight(lh) { state.lineHeight = Math.max(1.1, Math.min(2.6, Number(lh) || 1.62)); repaginate(true); return state.lineHeight; },
    setWidth(px) { state.width = Math.max(200, Number(px) || 600); repaginate(true); return state.width; },
    setHeight(px) { state.height = Math.max(140, Number(px) || 400); repaginate(true); return state.height; },
    setFont(id) { font = fontById(id || "serif") || font; meas.style.fontFamily = font ? font.stack : "Georgia, serif"; repaginate(true); return id; },
    /* change any of font / size / lineHeight without laying the chapter out yet (fit() repaginates once) */
    configure(o = {}) {
      if (o.font !== undefined) { font = fontById(o.font || "serif") || font; meas.style.fontFamily = font ? font.stack : "Georgia, serif"; }
      if (o.size !== undefined) state.size = Math.max(12, Math.min(34, Number(o.size) || 19));
      if (o.lineHeight !== undefined) state.lineHeight = Math.max(1.1, Math.min(2.6, Number(o.lineHeight) || 1.62));
      return { font: font && font.id, size: state.size, lineHeight: state.lineHeight };
    },
    /* size the page box from the host element's content box, then lay the chapter out again */
    fit() {
      if (state.destroyed) return null;
      const hs = getComputedStyle(host), cs = getComputedStyle(root);
      const px = (el, s, p) => parseFloat(p) || 0;
      const hostPadV = px(host, hs, hs.paddingTop) + px(host, hs, hs.paddingBottom);
      const hostPadH = px(host, hs, hs.paddingLeft) + px(host, hs, hs.paddingRight);
      const boxPadV = px(root, cs, cs.paddingTop) + px(root, cs, cs.paddingBottom) + px(root, cs, cs.borderTopWidth) + px(root, cs, cs.borderBottomWidth);
      const boxPadH = px(root, cs, cs.paddingLeft) + px(root, cs, cs.paddingRight) + px(root, cs, cs.borderLeftWidth) + px(root, cs, cs.borderRightWidth);
      const gap = parseFloat(cs.rowGap || cs.gap) || 10;
      const barH = root.querySelector(".np-bar") ? root.querySelector(".np-bar").offsetHeight : 18;
      const footH = root.querySelector(".np-foot") ? root.querySelector(".np-foot").offsetHeight : 44;
      const availW = Math.floor(host.clientWidth - hostPadH - boxPadH);
      const availH = Math.floor(host.clientHeight - hostPadV - boxPadV - barH - footH - gap * 2 - 4);
      state.width = Math.max(220, availW || 600);
      state.height = Math.max(140, availH || 420);
      repaginate(true);
      return { width: state.width, height: state.height };
    },
    repaginate, position,
    pages: () => (state.pages ? state.pages.pages : []),
    stats: () => (state.pages ? pageStats(state.pages.pages) : null),
    destroy() {
      state.destroyed = true;
      clearTimeout(resizeT);
      root.removeEventListener("keydown", onKey);
      if (typeof window !== "undefined" && window.removeEventListener) window.removeEventListener("resize", onResize);
      host.innerHTML = "";
    },
  };
  return api;
}
