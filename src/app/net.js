/* net.js — client for the Library Network (the shared serial-fiction server in index.html).
   One WebSocket per page (root.createServerSocket), RPC calls with a timeout and reconnect with backoff.
   Everything the Network stores is public: stories, chapters, reviews, chapter comments and power stones.
   The browser's author key (a random 32-hex token kept in localStorage) proves ownership of your stories. */
import { esc } from "./core.js";
import { cacheGet, cachePut, sha256Hex, unpackBundle } from "./cloud.js";

const LS_TOKEN = "icefire.net.token", LS_NAME = "icefire.net.name";
const RPC_TIMEOUT = 15000;

const S = { sock: null, status: "idle", error: "", tries: 0, timer: 0, subs: new Set() };

export function netState() { return { status: S.status, error: S.error }; }
export function onNetChange(fn) { S.subs.add(fn); return () => S.subs.delete(fn); }
function emit() {
  for (const f of [...S.subs]) { try { f(netState()); } catch (e) { /* subscriber error */ } }
  try { window.dispatchEvent(new CustomEvent("netchange")); } catch (e) { /* no window */ }
}
function wake() { for (const f of [...S.subs]) { try { f(netState()); } catch (e) { /* noop */ } } }

function schedule(ms) {
  clearTimeout(S.timer);
  const wait = ms || Math.min(20000, 700 * Math.pow(1.7, S.tries));
  S.tries = Math.min(8, S.tries + 1);
  S.timer = setTimeout(() => { S.timer = 0; if (!S.sock) ensure(); }, wait);
}

function ensure() {
  if (S.sock) return S.sock;
  if (typeof root === "undefined" || !root || typeof root.createServerSocket !== "function") {
    S.status = "error"; S.error = "The Network isn't available on this page."; emit(); return null;
  }
  S.status = "connecting"; S.error = ""; emit();
  let sock;
  try { sock = root.createServerSocket(); } catch (e) { S.status = "error"; S.error = String((e && e.message) || e); emit(); return null; }
  S.sock = sock;
  sock.addEventListener("open", () => {
    if (S.sock !== sock) return;
    S.status = "open"; S.error = ""; S.tries = 0; emit();
  });
  sock.addEventListener("close", ev => {
    if (S.sock !== sock) return;
    S.sock = null;
    const code = ev && ev.code;
    if (code === 4403) { S.status = "blocked"; S.error = "The Network is unavailable on this page."; emit(); return; }
    if (code === 4429) { S.status = "wait"; S.error = "The Network is busy — retrying in a moment."; schedule(14000); emit(); return; }
    S.status = "closed"; S.error = "Connection lost — reconnecting…"; schedule(); emit();
  });
  sock.addEventListener("error", () => { /* close follows */ });
  return sock;
}

/** Resolves with an open socket (connecting first if needed). */
async function socketReady() {
  const deadline = Date.now() + 12000;
  for (;;) {
    if (S.status === "blocked") throw new Error(S.error);
    const sock = S.sock || ensure();
    if (sock && S.status === "open") return sock;
    if (Date.now() > deadline) throw new Error(S.status === "connecting" ? "The Network is taking too long to answer." : (S.error || "The Network is unreachable."));
    await new Promise(res => {
      const t = setTimeout(res, 220);
      const f = () => { clearTimeout(t); S.subs.delete(f); res(); };
      S.subs.add(f);
    });
  }
}

let seq = 0;
export async function netRpc(method, args = {}) {
  const sock = await socketReady();
  let timer;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("The Network didn't answer in time.")), RPC_TIMEOUT); });
  let raw;
  seq++;
  try {
    raw = await Promise.race([sock.rpc[method](JSON.stringify(args || {})), timeout]);
  } catch (e) {
    if (e && e.name === "InvalidStateError") { S.sock = null; S.status = "closed"; ensure(); }
    throw new Error((e && e.message) || "The Network didn't answer.");
  } finally { clearTimeout(timer); }
  let j;
  if (raw instanceof ArrayBuffer) j = JSON.parse(new TextDecoder().decode(raw));
  else { try { j = JSON.parse(raw); } catch (e) { throw new Error("Bad reply from the Network."); } }
  if (!j || j.ok === false) throw new Error((j && j.error) || "The Network refused that.");
  return j;
}

/* ---------- author identity (this browser) ---------- */
export function netToken() {
  let t = "";
  try { t = localStorage.getItem(LS_TOKEN) || ""; } catch (e) { /* private mode */ }
  if (!/^[a-f0-9]{32}$/.test(t)) {
    const a = new Uint8Array(16);
    try { crypto.getRandomValues(a); } catch (e) { for (let i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256); }
    t = [...a].map(x => x.toString(16).padStart(2, "0")).join("");
    try { localStorage.setItem(LS_TOKEN, t); } catch (e) { /* ignore */ }
  }
  return t;
}
export function netName() { try { return localStorage.getItem(LS_NAME) || ""; } catch (e) { return ""; } }
export function setNetName(n) { try { localStorage.setItem(LS_NAME, String(n || "").trim().slice(0, 32)); } catch (e) { /* ignore */ } }

/* ---------- covers: a deterministic painted cover from the story seed ---------- */
// One hue per Network genre (keep in sync with GENRES in views/network.js and G in index.html).
const GENRE_HUE = {
  Fantasy: 38, Romance: 338, Adventure: 170, Mystery: 252, Horror: 4, Historical: 28, Action: 12, Drama: 220, Comedy: 48,
  "Sci-Fi": 196, Poetry: 306, "Short stories": 130,
  "Westerosi politics": 44, "Night's Watch": 210, "Beyond the Wall": 188, "Targaryen & dragons": 356,
  "Dance of the Dragons": 320, "Essos & the Free Cities": 162, "AU & crossover": 284,
};
export function netCover(seed, title, genre) {
  const s = (Number(seed) || 1) >>> 0;
  const base = GENRE_HUE[genre] ?? (s % 360);
  const hue = (base + (s % 21) - 10 + 360) % 360, hue2 = (hue + 34) % 360;
  const words = String(title || "").trim().split(/\s+/).filter(Boolean);
  const initials = (((words[0] || "?")[0] || "") + (words[1] ? words[1][0] : (words[0] && words[0][1] ? words[0][1] : ""))).toUpperCase();
  const id = "ntg" + s.toString(36);
  const ring = (r, op) => `<circle cx="100" cy="104" r="${r}" fill="none" stroke="hsl(${hue2} 62% 70% / ${op})" stroke-width="1.1"/>`;
  return `<span class="ntc" aria-hidden="true"><svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 46% 17%)"/><stop offset="1" stop-color="hsl(${hue2} 54% 7%)"/></linearGradient></defs>
    <rect width="200" height="300" fill="url(#${id})"/>
    <path d="M0 232 Q 50 214 100 230 T 200 226 L 200 300 L 0 300 Z" fill="hsl(${hue2} 40% 5% / .55)"/>
    <path d="M0 256 Q 60 244 120 258 T 200 250 L 200 300 L 0 300 Z" fill="hsl(${hue} 40% 4% / .6)"/>
    ${ring(62, ".42")}${ring(50, ".24")}${ring(38, ".14")}
    <text x="100" y="126" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="56" fill="hsl(${hue2} 64% 74%)">${esc(initials)}</text>
    <rect x="12" y="12" width="176" height="276" fill="none" stroke="hsl(${hue2} 62% 72% / .34)" stroke-width="1"/>
    <text x="100" y="274" text-anchor="middle" font-family="Georgia, serif" font-size="10" letter-spacing="2.4" fill="hsl(${hue2} 50% 78% / .85)">${esc(String(genre || "").toUpperCase())}</text>
  </svg></span>`;
}

/* ---------- chapter text cache (60 s) ---------- */
const CH_CACHE = new Map();
export async function netChapterText(cid) {
  const hit = CH_CACHE.get(cid);
  if (hit && Date.now() - hit.at < 60000) return hit.ch;
  const j = await netRpc("chapter", { id: cid });
  CH_CACHE.set(cid, { at: Date.now(), ch: j.chapter });
  return j.chapter;
}
export function clearNetCache() { CH_CACHE.clear(); }

/** Fetch a compressed chapter bundle (content-hash verified, cached under the 14d/80MB full budget). */
export async function netBundleChapters(meta, { pinnedBytes = null } = {}) {
  if (!meta || !meta.url) return null;
  const raw = pinnedBytes ? new Uint8Array(pinnedBytes.bytes || pinnedBytes) : null;
  let bytes = raw;
  if (!bytes) {
    const hit = await cacheGet("full", meta.url, meta.hash).catch(() => null);
    if (hit) {
      const b = new Uint8Array(await hit.arrayBuffer());
      if (!meta.hash || await sha256Hex(b) === meta.hash) bytes = b;
    }
  }
  if (!bytes) {
    const r = await fetch(meta.url, { mode: "cors" });
    if (!r.ok) throw new Error("Cloud bundle " + r.status);
    bytes = new Uint8Array(await r.arrayBuffer());
    if (meta.hash && await sha256Hex(bytes) !== meta.hash) throw new Error("Bundle content hash mismatch — cache invalidated.");
    await cachePut("full", meta.url, meta.hash, new Blob([bytes], { type: "application/gzip" }));
  }
  return unpackBundle(bytes, meta.hash, meta.enc || "gzip");
}

/* ---------- dev moderation: prove this browser can edit the generator ---------- */
export async function netProve() {
  try { const sock = await socketReady(); return !!(await sock.proveDev()); }
  catch (e) { return false; }
}

/** A reader-compatible book record for a network story ("net.<id>"). Chapters load on demand. */
export async function netBook(storyId) {
  const j = await netRpc("story", { id: Number(storyId) });
  const s = j.story;
  return {
    id: "net." + s.id, kind: "net", netId: s.id, builtIn: false, title: s.title, author: s.author, summary: s.summary,
    genre: s.genre, fandoms: s.fandoms || [], netRating: s.ratingLabel || "", nsfw: !!s.nsfw, crossover: !!s.crossover, netTags: s.tags || [],
    chapters: (s.chapterList || []).map(c => ({ t: c.title, cid: c.id, words: c.words, no: c.no })),
  };
}

/* ---------- typed helpers ---------- */
export const NET = {
  genres: () => netRpc("genres"),
  catalog: o => netRpc("catalog", o || {}),
  story: id => netRpc("story", { id: Number(id) }),
  chapter: id => netRpc("chapter", { id: Number(id) }),
  stone: story => netRpc("stone", { story: Number(story) }),
  reviews: story => netRpc("reviews", { story: Number(story) }),
  comments: chapter => netRpc("comments", { chapter: Number(chapter) }),
  postReview: o => netRpc("postReview", { ...o, token: netToken(), name: o.name || netName() || "Anonymous" }),
  postComment: o => netRpc("postComment", { ...o, name: o.name || netName() || "Anonymous" }),
  report: (kind, id) => netRpc("report", { kind, id: Number(id) }),
  mine: () => netRpc("mine", { token: netToken() }),
  saveStory: o => netRpc("saveStory", { ...o, token: netToken() }),
  saveChapter: o => netRpc("saveChapter", { ...o, token: netToken() }),
  removeChapter: id => netRpc("removeChapter", { id: Number(id), token: netToken() }),
  removeStory: id => netRpc("removeStory", { id: Number(id), token: netToken() }),
  hide: (kind, id, on) => netRpc("hide", { kind, id: Number(id), on: !!on }),
  mod: () => netRpc("mod", {}),
  browse: o => netRpc("browse", o || {}),
  rankings: o => netRpc("rankings", o || {}),
  bundle: story => netRpc("bundle", { story: Number(story) }),
  saveBundle: o => netRpc("saveBundle", o),
  setAvatar: o => netRpc("setAvatar", o),
  avatar: username => netRpc("avatar", { username: String(username || "") }),
  vaultSync: o => netRpc("vaultSync", o || {}),
  vaultGet: o => netRpc("vaultGet", o || {}),
  cloudStats: () => netRpc("cloudStats"),
  gc: () => netRpc("gc", {}),
};
