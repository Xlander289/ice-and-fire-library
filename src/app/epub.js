/* epub.js — dependency-free EPUB (ZIP) and TXT parser. Runs entirely in the browser. */

const td = new TextDecoder("utf-8");
const clean = s => String(s || "").replace(/\s+/g, " ").trim();
import { saveMediaFile, mediaToken } from "./media.js";

/* ---------- minimal ZIP reader ---------- */
const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

function readZipDirectory(d) {
  let eocd = -1;
  for (let i = d.length - 22; i >= Math.max(0, d.length - 70000); i--) {
    if (d[i] === 0x50 && d[i + 1] === 0x4b && d[i + 2] === 0x05 && d[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a ZIP/EPUB file (no end-of-central-directory record).");
  const count = u16(d, eocd + 10);
  const cdOff = u32(d, eocd + 16);
  const entries = new Map();
  let p = cdOff;
  for (let k = 0; k < count; k++) {
    if (u32(d, p) !== 0x02014b50) break;
    const method = u16(d, p + 10);
    const compSize = u32(d, p + 20);
    const nameLen = u16(d, p + 28), extraLen = u16(d, p + 30), commentLen = u16(d, p + 32);
    const lho = u32(d, p + 42);
    const name = td.decode(d.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, { method, compSize, lho });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
async function inflateRaw(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("Your browser can't unzip EPUBs (no DecompressionStream). Update your browser or import a TXT file.");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function zipRead(d, entry) {
  const nl = u16(d, entry.lho + 26), el = u16(d, entry.lho + 28);
  const start = entry.lho + 30 + nl + el;
  // local header sizes can be zeroed when the central directory has the real ones
  const raw = d.subarray(start, entry.compSize ? start + entry.compSize : d.length);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return await inflateRaw(raw);
  throw new Error("Unsupported ZIP compression method " + entry.method);
}

/* ---------- HTML → blocks (text + inline media) ---------- */
async function blocksOf(html, resolveSrc = null) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out = [];
  const isBlock = el => el.querySelector("p,div,section,article,ul,ol,li,blockquote,h1,h2,h3,h4,h5,h6,table,pre,img,video,audio");
  const mediaOf = async el => {
    const tag = el.tagName.toLowerCase();
    let src = el.getAttribute("src") || el.getAttribute("data-src") || "";
    if (!src && (tag === "video" || tag === "audio")) src = (el.querySelector("source") || {}).getAttribute?.("src") || "";
    if (!src) return;
    if (/^data:/i.test(src) && (src.length < 64 || /width=["']?[12]["']?/i.test(el.outerHTML))) return;  // 1x1 spacer / tracking pixel
    if (/\.(?:svg|ico)$/i.test(src.split("?")[0])) return;     // chrome icons
    const url = resolveSrc ? await resolveSrc(src, el) : src;
    if (!url) return;
    const alt = clean(el.getAttribute("alt") || el.getAttribute("title") || "");
    out.push({ m: `![${alt.replace(/[[\]]/g, "")}](${url}${alt ? ` "${alt}"` : ""})` });
  };
  const walk = async (node, depth = 0) => {
    for (const el of node.children) {
      const tag = el.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "svg" || tag === "head" || tag === "picture") continue;
      if (tag === "img" || tag === "video" || tag === "audio") { await mediaOf(el); continue; }
      if (/^h[1-6]$/.test(tag)) { const t = clean(el.textContent); if (t) out.push({ h: t, lvl: Number(tag[1]) }); continue; }
      if (tag === "p" || tag === "blockquote" || tag === "pre") {
        const t = clean(el.textContent);
        if (t && t.length < 6000) out.push({ p: t }); else if (t) out.push(...t.match(/.{1,1200}(\s|$)/g).map(x => ({ p: x.trim() })));
        for (const m of el.querySelectorAll("img,video,audio")) await mediaOf(m);
        continue;
      }
      if (tag === "li") { const t = clean(el.textContent); if (t) out.push({ p: "• " + t }); else await walk(el, depth + 1); continue; }
      if (tag === "div" || tag === "section" || tag === "article" || tag === "body" || tag === "main" || tag === "ul" || tag === "ol" || tag === "figure" || tag === "table") {
        if (!isBlock(el)) {
          const t = clean(el.textContent); if (t) out.push({ p: t });
          for (const m of el.querySelectorAll("img,video,audio")) await mediaOf(m);
        }
        else await walk(el, depth + 1);
        continue;
      }
      const t = clean(el.textContent); if (t) out.push({ p: t });
    }
  };
  await walk(doc.body || doc.documentElement);
  return out;
}
function blocksToText(blocks) { return blocks.map(b => (b.m ? b.m : b.h ? "## " + b.h : b.p)).join("\n\n"); }
function firstHeading(blocks) { const h = blocks.find(b => b.h); return h ? h.h : ""; }

/* ---------- EPUB ---------- */
async function parseEpub(buf, fileName) {
  const dir = readZipDirectory(buf);
  const readText = async name => { const e = dir.get(name); if (!e) return null; return td.decode(await zipRead(buf, e)); };
  const container = await readText("META-INF/container.xml");
  if (!container) throw new Error("Invalid EPUB: missing META-INF/container.xml");
  const cdoc = new DOMParser().parseFromString(container, "application/xml");
  const rootfile = cdoc.querySelector("rootfile") || [...cdoc.getElementsByTagName("rootfile")][0];
  const opfPath = rootfile && rootfile.getAttribute("full-path");
  if (!opfPath) throw new Error("Invalid EPUB: no package document.");
  const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const opfXml = await readText(opfPath);
  const opf = new DOMParser().parseFromString(opfXml, "application/xml");
  const all = (doc, tag) => [...doc.getElementsByTagName(tag)];
  const metaText = tag => { const el = opf.getElementsByTagName(tag)[0]; return el ? clean(el.textContent) : ""; };
  const title = metaText("dc:title") || metaText("title") || fileName.replace(/\.epub$/i, "");
  const author = metaText("dc:creator") || metaText("creator") || "";

  const resolve = href => {
    const raw = decodeURIComponent(href.split("#")[0]);
    if (/^[a-z]+:\/\//i.test(raw)) return raw;
    const parts = (opfDir + raw).split("/");
    const stack = [];
    for (const p of parts) { if (p === "..") stack.pop(); else if (p !== "." && p !== "") stack.push(p); }
    return stack.join("/");
  };
  const manifest = new Map();
  for (const item of all(opf, "item")) manifest.set(item.getAttribute("id"), { href: resolve(item.getAttribute("href") || ""), type: item.getAttribute("media-type") || "", props: item.getAttribute("properties") || "" });
  const spine = all(opf, "itemref").map(r => manifest.get(r.getAttribute("idref"))).filter(Boolean).filter(i => /html|xml/.test(i.type) || /\.x?html?$/i.test(i.href));

  // table of contents: EPUB3 nav first, then NCX
  const toc = new Map();
  try {
    const navItem = [...manifest.values()].find(i => /nav/.test(i.props));
    if (navItem) {
      const navHtml = await readText(navItem.href);
      const nd = new DOMParser().parseFromString(navHtml || "", "text/html");
      const nav = nd.querySelector("nav[epub\\:type='toc'], nav#toc, nav") || nd.body;
      for (const a of nav.querySelectorAll("a")) {
        const href = a.getAttribute("href") || ""; const label = clean(a.textContent);
        if (!href) continue;
        const base = navItem.href.includes("/") ? navItem.href.slice(0, navItem.href.lastIndexOf("/") + 1) : "";
        const key = resolve(base + href.split("#")[0]);
        if (label && !toc.has(key)) toc.set(key, label);
      }
    }
  } catch (e) { /* ignore TOC issues */ }
  if (!toc.size) {
    try {
      const ncx = [...manifest.values()].find(i => /dtbncx/.test(i.type) || /\.ncx$/i.test(i.href));
      if (ncx) {
        const xml = await readText(ncx.href);
        const nd = new DOMParser().parseFromString(xml || "", "application/xml");
        const base = ncx.href.includes("/") ? ncx.href.slice(0, ncx.href.lastIndexOf("/") + 1) : "";
        for (const np of [...nd.getElementsByTagName("navPoint")]) {
          const label = clean((np.getElementsByTagName("text")[0] || {}).textContent || "");
          const src = np.getElementsByTagName("content")[0];
          if (src && label) { const key = resolve(base + (src.getAttribute("src") || "").split("#")[0]); if (!toc.has(key)) toc.set(key, label); }
        }
      }
    } catch (e) { /* ignore */ }
  }

  const mediaCache = new Map();
  let mediaCount = 0;
  const resolveMedia = async src => {
    const raw = decodeURIComponent(String(src || "").split("#")[0].trim());
    if (/^[a-z]+:\/\//i.test(raw) || /^data:/i.test(raw)) return raw;
    const parts = (opfDir + raw).split("/");
    const stack = [];
    for (const p of parts) { if (p === "..") stack.pop(); else if (p !== "." && p !== "") stack.push(p); }
    const path = stack.join("/");
    if (mediaCache.has(path)) return mediaCache.get(path);
    const entry = dir.get(path);
    if (!entry || mediaCount >= 60) return "";
    const item = [...manifest.values()].find(i => i.href === path);
    const type = (item && item.type) || (/\.gif$/i.test(path) ? "image/gif" : /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : /\.jpe?g$/i.test(path) ? "image/jpeg" : "");
    if (!/^image\/(?:png|jpe?g|webp|gif|avif)$/.test(type)) return "";
    mediaCount++;
    try {
      const bytes = await zipRead(buf, entry);
      const rec = await saveMediaFile(new Blob([bytes], { type }), { maxDim: 1200 });
      const tok = mediaToken(rec);
      mediaCache.set(path, tok);
      return tok;
    } catch (e) { return ""; }
  };

  const chapters = [];
  for (let i = 0; i < spine.length; i++) {
    const item = spine[i];
    let html = null;
    try { html = await readText(item.href); } catch (e) { continue; }
    if (!html) continue;
    // only chapters: skip pure cover/nav pages with almost no text
    const blocks = await blocksOf(html, resolveMedia);
    const text = blocksToText(blocks);
    if (text.replace(/## /g, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").length < 40) continue;
    if (/nav/.test(item.props)) continue;
    const t = toc.get(item.href) || firstHeading(blocks) || `Chapter ${chapters.length + 1}`;
    chapters.push({ t, x: text });
  }
  if (!chapters.length) throw new Error("No readable chapters were found in this EPUB.");
  return { title, author, chapters, source: "epub" };
}

/* ---------- TXT ---------- */
function parseTxt(buf, fileName) {
  let text = td.decode(buf).replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
  const lines = text.split("\n");
  const headingRe = /^\s*(chapter\s+[0-9ivxlcdm]+|part\s+[0-9ivxlcdm]+|book\s+[0-9ivxlcdm]+|prologue|epilogue|interlude|appendix|afterword)\b.*$/i;
  const marks = [];
  lines.forEach((l, i) => { const t = l.trim(); if (t && t.length <= 80 && headingRe.test(t)) marks.push(i); });
  const chapters = [];
  if (marks.length >= 2) {
    const finish = (from, to, title) => {
      const body = lines.slice(from, to).join("\n").trim();
      if (body.length > 40) chapters.push({ t: title, x: body });
    };
    if (marks[0] > 0) finish(0, marks[0], "Front matter");
    marks.forEach((m, k) => finish(m, marks[k + 1] ?? lines.length, lines[m].trim().replace(/\s+/g, " ")));
  } else {
    // split into ~14k-char chunks at paragraph boundaries
    let cur = [], size = 0, n = 1;
    for (const l of lines) {
      cur.push(l); size += l.length + 1;
      if (size > 14000 && l.trim() === "") {
        chapters.push({ t: `Part ${n++}`, x: cur.join("\n").trim() }); cur = []; size = 0;
      }
    }
    if (cur.join("").trim().length > 40) chapters.push({ t: `Part ${n}`, x: cur.join("\n").trim() });
  }
  if (!chapters.length) throw new Error("The file looks empty.");
  return { title: fileName.replace(/\.txt$/i, ""), author: "", chapters, source: "txt" };
}

/* ---------- entry ---------- */
export async function parseBookFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const isZip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;
  if (isZip || /\.epub$/i.test(file.name)) return await parseEpub(buf, file.name);
  return parseTxt(buf, file.name);
}
export { blocksOf };
export { readZipDirectory, zipRead, parseEpub, td as decodeText };
