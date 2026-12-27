/* cloud.js — compressed cloud bundles, resized assets, and bounded LRU+TTL caches.
   Caps: 300px browse thumbnails 7d/40MB; full-res covers 14d/80MB (pinned entries stay);
   content-hashed avatars 30d/15MB (immutable, in-memory coalesced). Local-only by default. */
import { cfg } from "./core.js";

export const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
export const LIMITS = {
  thumb: { ttl: 7 * 86400e3, cap: 40 * 1024 * 1024, label: "Browse thumbnails" },
  full: { ttl: 14 * 86400e3, cap: 80 * 1024 * 1024, label: "Full covers" },
  avatar: { ttl: 30 * 86400e3, cap: 15 * 1024 * 1024, label: "Avatars" },
};
const ASSET_RE = /^(?:\/uploads\/[a-z0-9._-]{4,200}|https?:\/\/[^\s"'<>\\]{4,600}|data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]{4,300000})$/i;
export const safeAssetUrl = u => ASSET_RE.test(String(u || "")) ? String(u) : "";
export const sha256Hex = async data => {
  const buf = typeof data === "string" ? new TextEncoder().encode(data)
    : data instanceof ArrayBuffer ? data : new Uint8Array(data);
  try {
    const h = await crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
  } catch (e) {
    let h = 2166136261 >>> 0, h2 = 0x9e3779b9 >>> 0;
    for (let i = 0; i < buf.byteLength; i++) { h = Math.imul(h ^ buf[i], 16777619) >>> 0; h2 = Math.imul(h2 ^ buf[i], 2246822519) >>> 0; }
    return (h.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).repeat(4);
  }
};
const SEP = "\n\u0000IFCH\u0000\n";

export async function gzipBytes(bytes) {
  if (typeof CompressionStream !== "function") return { bytes: new Uint8Array(bytes), enc: "raw" };
  try {
    const cs = new CompressionStream("gzip");
    const w = cs.writable.getWriter();
    w.write(bytes); w.close();
    return { bytes: new Uint8Array(await new Response(cs.readable).arrayBuffer()), enc: "gzip" };
  } catch (e) { return { bytes: new Uint8Array(bytes), enc: "raw" }; }
}
export async function gunzipBytes(bytes, enc) {
  if (enc !== "gzip") return new Uint8Array(bytes);
  const ds = new DecompressionStream("gzip");
  const w = ds.writable.getWriter();
  w.write(bytes); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

/** Pack chapter text into one compressed bundle with a content hash. */
export async function packBundle(chapters) {
  const list = (chapters || []).map(c => (typeof c === "string" ? c : (c && typeof c.x === "string" ? c.x : String((c && c.t) || ""))));
  const text = list.join(SEP);
  const raw = new TextEncoder().encode(text);
  const { bytes, enc } = await gzipBytes(raw);
  const hash = await sha256Hex(bytes);
  return {
    bytes, enc, hash, size: bytes.length,
    words: (text.match(/\S+/g) || []).length,
    chapters: list.map(t => ({ words: (t.match(/\S+/g) || []).length })),
  };
}
export async function unpackBundle(bytes, hash, enc = "gzip") {
  if (hash) { const got = await sha256Hex(bytes); if (got !== hash) throw new Error("Bundle content hash doesn't match — cache invalidated."); }
  const out = await gunzipBytes(bytes, enc);
  return new TextDecoder().decode(out).split(SEP);
}

/** Resize an image via canvas to WebP (or AVIF where supported, else JPEG). */
export async function resizeImage(file, maxDim, prefer = "image/webp", quality = 0.82) {
  let img;
  try { img = await createImageBitmap(file); } catch (e) {
    img = await new Promise((res, rej) => {
      const el = new Image();
      const url = URL.createObjectURL(file);
      el.onload = () => { URL.revokeObjectURL(url); res(el); };
      el.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Couldn't read that image.")); };
      el.src = url;
    });
  }
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  if (img.close) img.close();
  const toBlob = mime => new Promise(res => c.toBlob(res, mime, quality));
  let blob = await toBlob(prefer);
  if (!blob || blob.type !== prefer) blob = await toBlob("image/webp");
  if (!blob) blob = await toBlob("image/jpeg");
  return blob || new Blob([file], { type: "image/jpeg" });
}

export async function uploadAsset(blob) {
  if (!root.uploadPlugin) throw new Error("File hosting isn't available here.");
  let out = null;
  for (let i = 0; i < 3; i++) {
    out = await root.uploadPlugin(blob);
    if (out && !out.error && out.url) break;
    await new Promise(r => setTimeout(r, 400 * (i + 1)));
  }
  if (!out || out.error || !out.url) throw new Error((out && out.error) || "Couldn't upload that file.");
  return { url: String(out.url), size: Number(out.size) || blob.size, hash: await sha256Hex(await blob.arrayBuffer()) };
}

/* ---------- bounded caches (IndexedDB blobs + localStorage metadata index) ---------- */
const META_KEY = "icefire.cloud.meta";
const blobFolder = () => root.kv.icefireCloud;
let meta = null;
let inflight = new Map();
const objUrls = new Map();

function loadMeta() {
  if (meta) return meta;
  try { meta = JSON.parse(localStorage.getItem(META_KEY) || "{}"); } catch (e) { meta = {}; }
  for (const k of Object.keys(meta)) if (!LIMITS[k]) delete meta[k];
  return meta;
}
function saveMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) { /* ignore */ } }
function keyOf(kind, url, hash) { return hash && /^[a-f0-9]{64}$/i.test(hash) ? hash : "u:" + (url || "").slice(-120); }
function usage(kind) { const m = loadMeta()[kind] || {}; return Object.values(m).reduce((a, e) => a + (e.bytes || 0), 0); }

export function cacheStats() {
  const m = loadMeta(), out = {};
  for (const k of Object.keys(LIMITS)) {
    const e = Object.values(m[k] || {});
    out[k] = { count: e.length, bytes: e.reduce((a, x) => a + (x.bytes || 0), 0), cap: LIMITS[k].cap };
  }
  return out;
}
export function pruneCaches(kind) {
  const m = loadMeta(), kinds = kind ? [kind] : Object.keys(LIMITS);
  let removed = 0;
  for (const k of kinds) {
    const bucket = m[k] || {}, lim = LIMITS[k], t = Date.now();
    const entries = Object.entries(bucket).sort((a, b) => a[1].at - b[1].at);
    let total = entries.reduce((a, [, e]) => a + (e.bytes || 0), 0);
    for (const [key, e] of entries) {
      const expired = t - e.at > lim.ttl;
      const over = total > lim.cap;
      if (expired || over) {
        if (e.pinned && !expired) continue;
        delete bucket[key];
        total -= e.bytes || 0;
        removed++;
        blobFolder().delete(k + ":" + key).catch(() => {});
        const u = objUrls.get(k + ":" + key);
        if (u) { try { URL.revokeObjectURL(u); } catch (err) {} objUrls.delete(k + ":" + key); }
      }
    }
    m[k] = bucket;
  }
  saveMeta();
  return removed;
}
/** Remove avatar cache entries no longer referenced by any visible card or live user. */
export function pruneOrphanAvatars(activeHashes) {
  const m = loadMeta(), bucket = m.avatar || {}, keep = new Set(activeHashes || []);
  let removed = 0;
  for (const key of Object.keys(bucket)) {
    if (keep.has(key)) continue;
    delete bucket[key]; removed++;
    blobFolder().delete("avatar:" + key).catch(() => {});
    const u = objUrls.get("avatar:" + key);
    if (u) { try { URL.revokeObjectURL(u); } catch (e) {} objUrls.delete("avatar:" + key); }
  }
  m.avatar = bucket; saveMeta();
  return removed;
}
export async function cachePut(kind, url, hash, blob, { pinned = false } = {}) {
  const m = loadMeta(), key = keyOf(kind, url, hash), full = kind + ":" + key;
  const buf = await blob.arrayBuffer(), bytes = buf.byteLength;
  try { await blobFolder().set(full, { buf, type: blob.type || "image/webp" }); } catch (e) { return ""; }
  m[kind] = m[kind] || {};
  m[kind][key] = { bytes, at: Date.now(), pinned: !!pinned, type: blob.type || "image/webp" };
  saveMeta();
  pruneCaches(kind);
  const u = URL.createObjectURL(blob);
  objUrls.set(full, u);
  return u;
}
export async function cacheGet(kind, url, hash) {
  const m = loadMeta(), key = keyOf(kind, url, hash), full = kind + ":" + key;
  const e = (m[kind] || {})[key];
  if (!e) return null;
  if (Date.now() - e.at > LIMITS[kind].ttl) { pruneCaches(kind); return null; }
  const rec = await blobFolder().get(full).catch(() => null);
  if (!rec) return null;
  e.at = Date.now(); saveMeta();
  return new Blob([rec.buf], { type: rec.type || e.type || "image/webp" });
}
export async function cacheClear(kind) {
  const m = loadMeta(), kinds = kind ? [kind] : Object.keys(LIMITS);
  for (const k of kinds) {
    for (const key of Object.keys(m[k] || {})) {
      blobFolder().delete(k + ":" + key).catch(() => {});
      const u = objUrls.get(k + ":" + key);
      if (u) { try { URL.revokeObjectURL(u); } catch (e) {} objUrls.delete(k + ":" + key); }
    }
    m[k] = {};
  }
  saveMeta();
}

/** Coalesced, content-hashed image fetch: repeat cards with the same hash share one network request. */
export async function cloudImageUrl(kind, url, hash, { pinned = false, width = 0 } = {}) {
  if (!safeAssetUrl(url)) return "";
  const key = keyOf(kind, url, hash), full = kind + ":" + key;
  if (objUrls.has(full)) return objUrls.get(full);
  if (inflight.has(full)) return inflight.get(full);
  const p = (async () => {
    const hit = await cacheGet(kind, url, hash);
    if (hit) { const u = URL.createObjectURL(hit); objUrls.set(full, u); return u; }
    let src = url;
    if (width && /^https:\/\/user\.uploads\.dev\//.test(src)) src += (src.includes("?") ? "&" : "?") + "w=" + width;
    const r = await fetch(src, { mode: "cors" });
    if (!r.ok) throw new Error("Asset " + r.status);
    const blob = await r.blob();
    return cachePut(kind, url, hash, blob, { pinned });
  })();
  inflight.set(full, p);
  try { return await p; } finally { inflight.delete(full); }
}

/* ---------- buffered viewport rendering with blurred placeholders ---------- */
export function viewportImages(host, { margin = 700 } = {}) {
  if (!host) return () => {};
  const imgs = [...host.querySelectorAll("img[data-cl-src]")];
  const loaded = new Set();
  let dead = false;
  async function show(img) {
    const src = img.getAttribute("data-cl-src");
    if (!src || loaded.has(img) || dead) return;
    const kind = img.dataset.clKind || "thumb", hash = img.dataset.clHash || "";
    const pinned = img.dataset.clPinned === "1";
    img.dataset.clBusy = "1";
    try {
      const u = await cloudImageUrl(kind, src, hash, { pinned, width: kind === "thumb" ? 300 : 0 });
      if (dead || !u) return;
      img.src = u;
      loaded.add(img);
      img.classList.add("cl-loaded");
      if (img.complete && img.naturalWidth) img.classList.add("cl-ready");
      else img.addEventListener("load", () => img.classList.add("cl-ready"), { once: true });
    } catch (e) {
      img.src = src; loaded.add(img);
      img.classList.add("cl-loaded");
      img.addEventListener("load", () => img.classList.add("cl-ready"), { once: true });
    }
    finally { delete img.dataset.clBusy; }
  }
  function hide(img) {
    if (!loaded.has(img)) return;
    loaded.delete(img);
    img.classList.remove("cl-loaded", "cl-ready");
    img.removeAttribute("src");
  }
  function scan() {
    const h = innerHeight || 900;
    for (const img of imgs) {
      const r = img.getBoundingClientRect();
      if (r.bottom >= -margin && r.top <= h + margin) show(img); else hide(img);
    }
  }
  let io = null;
  if (typeof IntersectionObserver === "function") {
    io = new IntersectionObserver(entries => {
      for (const en of entries) {
        const img = en.target;
        if (en.isIntersecting) show(img);
        else if (loaded.has(img) && Math.abs(img.getBoundingClientRect().top - innerHeight) > margin) hide(img);
      }
    }, { rootMargin: margin + "px 0px" });
    imgs.forEach(img => io.observe(img));
  } else {
    addEventListener("scroll", scan, { passive: true });
    addEventListener("resize", scan, { passive: true });
    scan();
  }
  return () => {
    dead = true;
    if (io) io.disconnect();
    else { removeEventListener("scroll", scan); removeEventListener("resize", scan); }
  };
}

/** Automatic browse-cache pruning on idle / route change. */
let pruneTimer = 0;
export function schedulePrune() {
  clearTimeout(pruneTimer);
  pruneTimer = setTimeout(() => { pruneCaches(); }, 8000);
}
export function cloudCacheInfo() { return { stats: cacheStats(), inflight: inflight.size }; }
