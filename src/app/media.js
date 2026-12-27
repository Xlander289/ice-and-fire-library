/* media.js — one media pipeline for chapters, comments, reviews and chat.
   Markdown media: ![alt](url "caption"), bare media URLs, media:<id> tokens, and
   <img>/<video>/<audio> tags from imports. Files the user adds live in IndexedDB key-value store
   (root.kv.icefireMedia) and are referenced by compact media:<id> tokens so chapter
   text and chat history stay small. Public Network comment attachments use uploadPlugin. */
import { esc, toast } from "./core.js";
import { ICON, openLayer } from "./ui.js";

const TOKEN = /^media:([A-Za-z0-9_-]{4,48})$/;
const DATA_URL = /^data:(image\/(?:png|jpe?g|webp|gif|avif)|video\/(?:mp4|webm|ogg)|audio\/(?:mpeg|mp3|wav|ogg|webm));base64,[A-Za-z0-9+/=\s]+$/i;
const MEDIA_EXT = /\.(?:png|jpe?g|webp|gif|avif|mp4|webm|ogv|mp3|wav|ogg|m4a)(?:\?[^\s)\]"']*)?$/i;
const MD_IMG = /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g;
const BARE_URL = /https?:\/\/[^\s<>"')\]]+/gi;
const HTML_TAG = /<\s*(img|video|audio)\b([^>]*)>/gi;
const DATA_INLINE = /data:(?:image|video|audio)\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi;
const TOKEN_INLINE = /(?<![\w:/])media:([A-Za-z0-9_-]{4,48})\b/gi;
const ATTR_RE = /([a-z][a-z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

export const MAX_IMAGE = 8 * 1024 * 1024;
export const MAX_FILE = 12 * 1024 * 1024;
const LIB_BYTES = 36 * 1024 * 1024;
const LIB_ITEMS = 160;

const folder = () => root.kv.icefireMedia;
const CACHE = new Map();
let initP = null;

/* ---------- persistent local media library ---------- */
export function initMedia() {
  if (initP) return initP;
  initP = (async () => {
    try {
      for (const k of await folder().keys()) {
        if (!k.startsWith("m:")) continue;
        const rec = await folder().get(k);
        if (rec && rec.url) CACHE.set(k.slice(2), rec);
      }
    } catch (e) { /* storage unavailable */ }
    installLightboxClick();
  })();
  return initP;
}
export const getMedia = id => CACHE.get(String(id || "")) || null;
export const mediaToken = rec => (rec && rec.id ? "media:" + rec.id : "");
export function resolveToken(tok) {
  const m = TOKEN.exec(String(tok || "").trim());
  return m ? (CACHE.get(m[1])?.url || "") : "";
}
export const mediaKeys = () => [...CACHE.keys()];
export async function mediaStats() {
  await initMedia();
  let bytes = 0;
  for (const r of CACHE.values()) bytes += (r.size || 0) + (r.url ? r.url.length : 0);
  return { count: CACHE.size, bytes };
}
export async function deleteMedia(id) {
  await initMedia();
  const key = "m:" + String(id || "");
  try { await folder().delete(key); } catch (e) { /* ignore */ }
  CACHE.delete(String(id || ""));
}
export async function purgeMedia() {
  await initMedia();
  const all = [...CACHE.values()].sort((a, b) => (a.created || 0) - (b.created || 0));
  let bytes = all.reduce((n, r) => n + (r.size || 0) + (r.url ? r.url.length : 0), 0);
  while (all.length && (bytes > LIB_BYTES || CACHE.size > LIB_ITEMS)) {
    const old = all.shift();
    if (!CACHE.has(old.id)) continue;
    await deleteMedia(old.id);
    bytes -= (old.size || 0) + (old.url ? old.url.length : 0);
  }
}

function fileToDataUrl(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}
/** Downscale still images to WebP; GIFs and small/animated WebP keep their frames. */
export async function fileToMediaData(file, { maxDim = 1200 } = {}) {
  if (!file) throw new Error("No file chosen.");
  const type = String(file.type || "").toLowerCase();
  const isImage = /^image\/(?:png|jpe?g|webp|gif|avif)$/.test(type);
  const isVideo = /^video\/(?:mp4|webm)$/.test(type);
  const isAudio = /^audio\/(?:mpeg|mp3|wav|ogg|webm)$/.test(type);
  if (!isImage && !isVideo && !isAudio) throw new Error("Choose an image (PNG, JPEG, WebP, GIF or AVIF), a short video, or audio.");
  const cap = isImage ? MAX_IMAGE : MAX_FILE;
  if (file.size > cap) throw new Error(`That file is larger than ${Math.round(cap / 1024 / 1024)} MB — pick a smaller one.`);
  let raw = await fileToDataUrl(file);
  if (isImage && type !== "image/gif" && !(type === "image/webp" && raw.length < 900000)) {
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = raw; });
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      const scale = Math.min(1, maxDim / Math.max(w, h));
      if (scale < 1 || raw.length >= 700000) {
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        let out = c.toDataURL("image/webp", 0.86);
        if (!/^data:image\/webp/.test(out)) out = c.toDataURL("image/jpeg", 0.88);
        if (out.length < raw.length) raw = out;
      }
    } catch (e) { /* keep the original */ }
  }
  return { url: raw, type: type || "image/png", size: file.size, name: file.name || "" };
}
export async function saveMediaFile(file, opts = {}) {
  await initMedia();
  const d = await fileToMediaData(file, opts);
  const id = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const rec = { id, url: d.url, type: d.type, size: d.size, name: d.name, alt: d.name.replace(/\.[^.]+$/, "") || "image", created: Date.now() };
  await folder().set("m:" + id, rec);
  CACHE.set(id, rec);
  await purgeMedia();
  return rec;
}
/** Import-time helper: store a raw data URL / blob bytes without a File object. */
export async function saveMediaUrl(url, name = "", type = "") {
  await initMedia();
  const id = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const rec = { id, url, type, size: Math.ceil(url.length * 0.75), name, alt: name.replace(/\.[^.]+$/, ""), created: Date.now() };
  await folder().set("m:" + id, rec);
  CACHE.set(id, rec);
  await purgeMedia();
  return rec;
}

/* ---------- URL safety + classification ---------- */
export function mediaUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  if (TOKEN.test(s)) return resolveToken(s);
  if (DATA_URL.test(s)) return s.replace(/\s+/g, "");
  if (/^https?:\/\/[^\s<>"']+$/i.test(s)) return s;
  if (/^src\/[A-Za-z0-9_./-]+$/.test(s)) return s;
  return "";
}
export function mediaKind(url) {
  const s = String(url || "").toLowerCase();
  if (/^data:video\//.test(s) || /\.(?:mp4|webm|ogv)(?:\?|$)/.test(s)) return "video";
  if (/^data:audio\//.test(s) || /\.(?:mp3|wav|ogg|m4a)(?:\?|$)/.test(s)) return "audio";
  if (/^data:image\/gif/.test(s) || /\.gif(?:\?|$)/.test(s)) return "gif";
  return "image";
}
export function isMediaUrl(raw) {
  return !!mediaUrl(raw) && (TOKEN.test(String(raw).trim()) || DATA_URL.test(String(raw).trim()) || MEDIA_EXT.test(String(raw).trim().split("?")[0]));
}

/* ---------- markdown → safe figures ---------- */
function attrsOf(raw) {
  const a = {};
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(raw))) a[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return a;
}
export function mediaFigure(url, { alt = "", caption = "", cls = "", lazy = true } = {}) {
  const src = mediaUrl(url);
  if (!src) return "";
  const kind = mediaKind(src);
  const a = esc(alt || caption || "");
  const cap = esc(caption || "");
  const attr = `data-mmedia="1"${cap ? ` data-mcaption="${cap}"` : ""}`;
  let inner;
  if (kind === "video") inner = `<video ${attr} controls preload="metadata" playsinline src="${esc(src)}" aria-label="${a}"></video>`;
  else if (kind === "audio") inner = `<audio ${attr} controls preload="metadata" src="${esc(src)}" aria-label="${a}"></audio>`;
  else inner = `<img ${attr} class="mfig-img" src="${esc(src)}" alt="${a}"${lazy ? ' loading="lazy"' : ""} decoding="async" draggable="false">`;
  return `<figure class="mfig${kind === "gif" ? " gif" : ""}${cls ? " " + cls : ""}">${inner}${cap ? `<figcaption class="mfig-cap">${cap}</figcaption>` : ""}</figure>`;
}

/** Turn any text containing markdown media, tokens, bare URLs or safe HTML tags into HTML. */
export function renderMarkdownMedia(text, { cls = "", lazy = true, para = false } = {}) {
  const src = String(text || "");
  const re = new RegExp(`${MD_IMG.source}|${HTML_TAG.source}|${BARE_URL.source}|${DATA_INLINE.source}|${TOKEN_INLINE.source}`, "gi");
  let out = "", at = 0, m;
  const pushText = part => {
    if (!part) return;
    const t = esc(part).replace(/\n/g, "<br>");
    out += para ? `<p class="mtext">${t}</p>` : t;
  };
  while ((m = re.exec(src))) {
    pushText(src.slice(at, m.index));
    at = re.lastIndex;
    if (m[1] !== undefined) {                       // ![alt](url "caption")
      const fig = mediaFigure(m[2], { alt: m[1], caption: m[3] || m[1], cls, lazy });
      out += fig || esc(m[0]);
    } else if (m[4] !== undefined) {                // <img|video|audio ...>
      const a = attrsOf(m[5]);
      const fig = mediaFigure(a.src || a.poster || "", { alt: a.alt || "", caption: a.title || "", cls, lazy });
      out += fig || esc(m[0]);
    } else if (m[6] !== undefined) {                // bare URL
      const clean = m[6].replace(/[.,;:!?]+$/, "");
      out += isMediaUrl(clean)
        ? (mediaFigure(clean, { cls, lazy }) || esc(m[0]))
        : `<a href="${esc(clean)}" target="_blank" rel="noopener">${esc(clean)}</a>`;
    } else if (/^data:/i.test(m[0])) {              // raw data URL
      out += mediaFigure(m[0], { cls, lazy }) || esc(m[0]);
    } else {                                        // media:<id>
      const id = m[0].slice(6), url = resolveToken(m[0]);
      out += url ? mediaFigure(url, { alt: getMedia(id)?.alt || "", cls, lazy }) : "";
    }
  }
  pushText(src.slice(at));
  return out;
}

/** Split raw chapter markdown into prose and media pieces, preserving reading order. */
export function parseMediaBlocks(raw) {
  const src = String(raw || "");
  const re = new RegExp(`${MD_IMG.source}|${HTML_TAG.source}|${BARE_URL.source}|${DATA_INLINE.source}|${TOKEN_INLINE.source}`, "gi");
  const pieces = [];
  let at = 0, m;
  const pushText = part => {
    if (!part) return;
    const t = part.replace(/\n+/g, " ").trim();
    if (t) pieces.push({ kind: "text", text: t });
  };
  while ((m = re.exec(src))) {
    pushText(src.slice(at, m.index));
    at = re.lastIndex;
    let url = "", alt = "", caption = "";
    if (m[1] !== undefined) { url = m[2]; alt = m[1]; caption = m[3] || m[1]; }
    else if (m[4] !== undefined) { const a = attrsOf(m[5]); url = a.src || ""; alt = a.alt || ""; caption = a.title || ""; }
    else if (m[6] !== undefined) { url = m[6].replace(/[.,;:!?]+$/, ""); if (!isMediaUrl(url)) { pushText(m[0]); continue; } }
    else if (/^data:/i.test(m[0])) { url = m[0]; }
    else { url = resolveToken(m[0]); alt = getMedia(m[0].slice(6))?.alt || ""; }
    const resolved = mediaUrl(url);
    if (resolved) pieces.push({ kind: "media", url: resolved, alt, caption, kindOf: mediaKind(resolved) });
  }
  pushText(src.slice(at));
  return pieces;
}
/** Remove all media markup — used for word counts, X-Ray, TTS and AI context. */
export function stripMediaMarkdown(raw) {
  const src = String(raw || "");
  const re = new RegExp(`${MD_IMG.source}|${HTML_TAG.source}|${BARE_URL.source}|${DATA_INLINE.source}|${TOKEN_INLINE.source}`, "gi");
  return src.replace(re, m => {
    if (/^https?:\/\//i.test(m) && !isMediaUrl(m)) return m;
    return " ";
  }).replace(/\n{3,}/g, "\n\n").replace(/[ \t]+/g, " ").trim();
}

/* ---------- lightbox ---------- */
let lightboxClick = false;
function installLightboxClick() {
  if (lightboxClick) return;
  lightboxClick = true;
  document.addEventListener("click", e => {
    const el = e.target.closest && e.target.closest("[data-mmedia]");
    if (!el || !el.isConnected) return;
    const scope = el.closest(".rdr-page, .chat, .sheetbody, .cm-list, .rev, .aigrid, .msg") || document;
    const nodes = [...scope.querySelectorAll("[data-mmedia]")].filter(n => /^(IMG|VIDEO)$/.test(n.tagName));
    const idx = nodes.indexOf(el);
    const items = nodes.map(n => ({
      url: n.dataset.mmedia && n.dataset.mmedia !== "1" ? n.dataset.mmedia : (n.currentSrc || n.src || ""),
      caption: n.dataset.mcaption || n.closest("figure")?.querySelector("figcaption")?.textContent || n.alt || "",
    }));
    if (!items.length) return;
    e.preventDefault();
    openLightbox(items, Math.max(0, idx));
  });
}
export function openLightbox(items, index = 0) {
  const list = (items || []).filter(i => i && i.url);
  if (!list.length) return null;
  let i = Math.max(0, Math.min(index, list.length - 1));
  return openLayer(`<div class="lbox" id="mediaLightbox" role="dialog" aria-modal="true" aria-label="Media viewer">
    <button class="lb-x" type="button" data-close aria-label="Close" title="Close">${ICON.close}</button>
    <div class="lb-stage"><img id="lbImg" alt=""><video id="lbVid" controls playsinline hidden></video></div>
    <div class="lb-bar"><span class="lb-cap" id="lbCap"></span><span class="grow"></span><span class="lb-count" id="lbCount"></span>
      <button class="lb-nav" type="button" id="lbPrev" aria-label="Previous media" title="Previous">${ICON.back}</button>
      <button class="lb-nav" type="button" id="lbNext" aria-label="Next media" title="Next">${ICON.chevron}</button>
    </div></div>`, { className: "layer lblayer", onMount(layer, close) {
    const img = layer.querySelector("#lbImg"), vid = layer.querySelector("#lbVid");
    const cap = layer.querySelector("#lbCap"), cnt = layer.querySelector("#lbCount");
    const prev = layer.querySelector("#lbPrev"), next = layer.querySelector("#lbNext");
    layer.querySelector("[data-close]").onclick = close;
    const paint = () => {
      const it = list[i], kind = mediaKind(it.url);
      cap.textContent = it.caption || "";
      cnt.textContent = list.length > 1 ? `${i + 1} / ${list.length}` : "";
      prev.hidden = next.hidden = list.length < 2;
      if (kind === "video") { img.hidden = true; vid.hidden = false; vid.src = it.url; vid.poster = ""; }
      else if (kind === "audio") { img.hidden = true; vid.hidden = true; }
      else { vid.hidden = true; vid.removeAttribute("src"); img.hidden = false; img.src = it.url; img.alt = it.caption || ""; }
    };
    const step = d => { if (list.length < 2) return; i = (i + d + list.length) % list.length; paint(); };
    prev.onclick = () => step(-1); next.onclick = () => step(1);
    const onKey = e => { if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1); };
    document.addEventListener("keydown", onKey);
    let x0 = null;
    layer.querySelector(".lb-stage").addEventListener("touchstart", e => { x0 = e.touches[0]?.clientX ?? null; }, { passive: true });
    layer.querySelector(".lb-stage").addEventListener("touchend", e => {
      if (x0 === null || list.length < 2) return;
      const dx = (e.changedTouches[0]?.clientX ?? x0) - x0;
      if (Math.abs(dx) > 48) step(dx < 0 ? 1 : -1);
      x0 = null;
    }, { passive: true });
    paint();
    return () => document.removeEventListener("keydown", onKey);
  } });
}

/* ---------- file picker / paste / drop ---------- */
export function attachMediaPicker(button, onPick, opts = {}) {
  if (!button) return () => {};
  const input = document.createElement("input");
  input.type = "file";
  input.hidden = true;
  input.multiple = !!opts.multiple;
  input.accept = opts.accept || "image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg";
  (button.parentElement || document.body).appendChild(input);
  button.onclick = () => input.click();
  input.onchange = async () => {
    const files = [...input.files];
    input.value = "";
    for (const f of files) {
      try { await onPick(await saveMediaFile(f, opts)); }
      catch (e) { toast(e.message || "Couldn't add that file.", true); }
    }
  };
  return () => input.remove();
}
export function attachMediaDrop(el, onPick, opts = {}) {
  if (!el) return () => {};
  const onDrop = async e => {
    const files = [...(e.dataTransfer?.files || [])].filter(f => /^(image|video|audio)\//.test(f.type || ""));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      try { await onPick(await saveMediaFile(f, opts)); }
      catch (err) { toast(err.message || "Couldn't add that file.", true); }
    }
  };
  const onPaste = async e => {
    const files = [...(e.clipboardData?.files || [])].filter(f => /^(image|video|audio)\//.test(f.type || ""));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      try { await onPick(await saveMediaFile(f, opts)); }
      catch (err) { toast(err.message || "Couldn't add that file.", true); }
    }
  };
  el.addEventListener("drop", onDrop);
  el.addEventListener("paste", onPaste);
  return () => { el.removeEventListener("drop", onDrop); el.removeEventListener("paste", onPaste); };
}

/* ---------- public uploads (Library Network comments & reviews) ---------- */
export const PUBLIC_MEDIA_NOTE = "Images you attach are uploaded to the configured upload host and visible to everyone.";
function dataUrlToBlob(dataUrl) {
  const [head, body] = String(dataUrl || "").split(",");
  const mime = (/^data:([^;]+)/.exec(head || "") || [, "image/png"])[1];
  const bytes = Uint8Array.from(atob(body || ""), c => c.charCodeAt(0));
  return new Blob([bytes], { type: mime });
}
export async function uploadPublicMedia(file, { maxDim = 1024 } = {}) {
  if (!root.uploadPlugin) throw new Error("Public image uploads aren't available here.");
  const d = await fileToMediaData(file, { maxDim });
  const res = await root.uploadPlugin(dataUrlToBlob(d.url));
  if (!res || res.error || !res.url) throw new Error(res?.error === "over_daily_allowance" ? "Upload limit reached for today." : "Couldn't upload that image.");
  const alt = (d.name.replace(/\.[^.]+$/, "") || "image").replace(/[[\]]/g, "").slice(0, 60);
  return { url: res.url, alt, md: `![${alt}](${res.url})` };
}
export function attachPublicMedia(button, onInsert, opts = {}) {
  if (!button) return () => {};
  const input = document.createElement("input");
  input.type = "file";
  input.hidden = true;
  input.accept = "image/png,image/jpeg,image/webp,image/gif,image/avif";
  (button.parentElement || document.body).appendChild(input);
  button.onclick = () => input.click();
  input.onchange = async () => {
    const f = input.files && input.files[0];
    input.value = "";
    if (!f) return;
    const old = button.innerHTML, wasDisabled = button.disabled;
    button.disabled = true; button.innerHTML = `<span class="spinner"></span>`;
    try { await onInsert(await uploadPublicMedia(f, opts)); }
    catch (e) { toast(e.message || "Couldn't upload that image.", true); }
    finally { button.disabled = wasDisabled; button.innerHTML = old; }
  };
  return () => input.remove();
}
