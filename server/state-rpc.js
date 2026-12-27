// Genres = a small universal core (so any story fits) + the ASOIAF / Game of Thrones shelves this library is about.
// Must stay in sync with GENRES in src/app/views/network.js and GENRE_HUE in src/app/net.js.
const G = ["Fantasy", "Romance", "Adventure", "Mystery", "Horror", "Historical", "Action", "Drama", "Comedy", "Sci-Fi", "Poetry", "Short stories",
  "Westerosi politics", "Night's Watch", "Beyond the Wall", "Targaryen & dragons", "Dance of the Dragons", "Essos & the Free Cities", "AU & crossover"];
// AO3-style rating: 0 not rated · 1 general · 2 teen · 3 mature · 4 explicit (3 and 4 are adult)
const RATINGS = ["Not rated", "General", "Teen and up", "Mature", "Explicit"];
const NSFW_FROM = 3;
const STORY_AT = 256, STORY_SLOT = 640, MAX_STORIES = 512;
const CHAPTER_AT = STORY_AT + STORY_SLOT * MAX_STORIES, CHAPTER_SLOT = 64, MAX_CHAPTERS = 8192;
const COMMENT_AT = CHAPTER_AT + CHAPTER_SLOT * MAX_CHAPTERS, COMMENT_SLOT = 512, MAX_COMMENTS = 6144;
const VOTE_AT = COMMENT_AT + COMMENT_SLOT * MAX_COMMENTS, VOTE_SLOT = 12, MAX_VOTES = 4096;
const TEXT_AT = VOTE_AT + VOTE_SLOT * MAX_VOTES;
const H_VERSION = 4, H_STORIES = 8, H_CHAPTERS = 10, H_COMMENTS = 12, H_TEXT = 16, H_VOTEHEAD = 20, H_CREATED = 24;
// story slot
const S_FLAGS = 0, S_GENRE = 1, S_STATUS = 2, S_CREATED = 4, S_UPDATED = 8, S_AUTHOR = 12, S_READS = 20, S_STONES = 24,
  S_WORDS = 28, S_CHAPTERS = 32, S_REVIEWS = 34, S_LASTCH = 36, S_SEED = 40, S_REPORTS = 44,
  S_TLEN = 48, S_TITLE = 49, S_SLEN = 130, S_SUM = 132, S_ALEN = 432, S_AUTH = 433, S_GTLEN = 474, S_TAGS = 475,
  // AO3-style additions in the free tail of the slot (all zero = "none", so old slots read as unrated / no fandoms)
  S_TAG_OFF = 552, S_TAG_LEN = 556, S_RATING = 558, S_FLEN = 559, S_FAN = 560;
// chapter slot
const C_FLAGS = 0, C_STORY = 1, C_NO = 3, C_WORDS = 5, C_TLEN = 9, C_OFF = 10, C_LEN = 14, C_CREATED = 18, C_UPDATED = 22, C_COMMENTS = 26, C_TITLE = 28;
// comment slot
const M_FLAGS = 0, M_STARS = 1, M_KIND = 2, M_TARGET = 3, M_PARENT = 5, M_BLEN = 7, M_CREATED = 9, M_REPORTS = 13, M_ALEN = 14, M_AUTHOR = 15, M_BODY = 47;
// vote slot
const V_NET = 0, V_STORY = 4, V_BUCKET = 6;
const MAX_TEXT = 120000, MAX_BODY = 400, MAX_TITLE = 76, MAX_SUM = 290, MAX_AUTH = 38, MAX_TAGS = 76, MAX_TAGS_LONG = 700, MAX_FAN = 80;
const BUCKET_MS = 20 * 3600 * 1000;

const enc = new TextEncoder(), dec = new TextDecoder();
const now = () => Math.floor(Date.now() / 1000);
const r8 = o => state[o];
const w8 = (o, v) => { state[o] = v & 255; };
const r16 = o => state[o] | (state[o + 1] << 8);
const w16 = (o, v) => { state[o] = v & 255; state[o + 1] = (v >>> 8) & 255; };
const r32 = o => (state[o] | (state[o + 1] << 8) | (state[o + 2] << 16) | (state[o + 3] << 24)) >>> 0;
const w32 = (o, v) => { state[o] = v & 255; state[o + 1] = (v >>> 8) & 255; state[o + 2] = (v >>> 16) & 255; state[o + 3] = (v >>> 24) & 255; };
function bytesOf(s) { return enc.encode(String(s == null ? "" : s)); }
function cut(b, max) { if (b.length <= max) return b; let n = max; while (n > 0 && (b[n] & 0xC0) === 0x80) n--; return b.subarray(0, n); }
function wblob(base, str, max) { const b = cut(bytesOf(str), max); state.set(b, base); return b.length; }
function rblob(base, len, max) { return dec.decode(state.subarray(base, base + Math.min(len, max))); }
function wstr(base, lenOff, lenBytes, str, max) {
  const n = wblob(base, str, max);
  if (lenBytes === 1) w8(lenOff, n); else w16(lenOff, n);
  return n;
}
function rstr(base, lenOff, lenBytes, max) { return rblob(base, lenBytes === 1 ? r8(lenOff) : r16(lenOff), max); }
function fail(msg) { const e = new Error(msg); e.user = true; throw e; }

function init() {
  if (state[0] !== 76 || state[1] !== 78 || state[2] !== 70 || state[4] !== 1) {
    state.fill(0, 0, Math.min(TEXT_AT, state.length));
    state[0] = 76; state[1] = 78; state[2] = 70; state[3] = 49; state[4] = 1;
    w32(H_TEXT, TEXT_AT); w32(H_CREATED, now()); w16(H_CHAPTERS, 1);
  }
  if (r32(H_TEXT) < TEXT_AT || r32(H_TEXT) > state.length) w32(H_TEXT, TEXT_AT);
  if (r16(H_CHAPTERS) < 1) w16(H_CHAPTERS, 1);          // chapter slot 0 is never allocated (id 0 = "new")
}
init();

/* ---------- v2 cloud region (appended at the END of state; v1 layout untouched) ----------
   [V2_AT .. +256)          header: magic "IFV2", version, bump pointer, counts, browseRev
   [U2_AT .. +64*400)       user/avatar registry slots
   [B2_AT .. +64*1024)      compressed chapter-bundle metadata slots (one per story)
   [VT_AT .. +64*600)       per-user vault slots (rev + bump-allocated JSON)
   [A2_AT .. +64*600)       content-hashed avatar registry slots (deduped by avatarHash)
   [OP_AT .. +32*512)       idempotent sync opId ring
   [STR_AT .. V2_AT+8MiB)   bump-allocated strings / compact JSON, compacted when >70% full */
const V2_SIZE = 8 * 1024 * 1024;
const V2_AT = Math.max(TEXT_AT + 65536, state.length - V2_SIZE);
const V2_MAGIC = 0x32465649, V2_VER = 1, V2_HDR = 256;
const V2_BUMP = 0, V2_USERS = 4, V2_BUNDLES = 6, V2_VAULTS = 8, V2_AVATARS = 10, V2_OPS = 12, V2_BROWSE_REV = 16;
const U2_SLOT = 64, MAX_U2 = 400, U2_AT = V2_AT + V2_HDR;
const B2_SLOT = 64, MAX_B2 = 1024, B2_AT = U2_AT + U2_SLOT * MAX_U2;
const VT_SLOT = 64, MAX_VT = 600, VT_AT = B2_AT + B2_SLOT * MAX_B2;
const A2_SLOT = 64, MAX_A2 = 600, A2_AT = VT_AT + VT_SLOT * MAX_VT;
const OP_SLOT = 32, MAX_OP = 512, OP_AT = A2_AT + A2_SLOT * MAX_A2;
const STR_AT = OP_AT + OP_SLOT * MAX_OP, STR_END = V2_AT + V2_SIZE;
// U2: flags@0, userIdHash@1(8), avatarHash@9(16), created@25, updated@29, lastSeen@33, saves@37, off@40, len@44
const U2_FLAGS = 0, U2_UID = 1, U2_AHASH = 9, U2_CREATED = 25, U2_UPDATED = 29, U2_SEEN = 33, U2_SAVES = 37, U2_OFF = 40, U2_LEN = 44, U2_VK = 48;
// B2: flags@0, story@1, updated@3, size@7, chapters@11, words@13, hash8@17(8), off@25, len@29
const B2_FLAGS = 0, B2_STORY = 1, B2_UPDATED = 3, B2_SIZE = 7, B2_CHAPTERS = 11, B2_WORDS = 13, B2_HASH8 = 17, B2_OFF = 25, B2_LEN = 29;
// VT: flags@0, userIdHash@1(8), vaultHash@9(8), rev@17, saved@21, updated@25, off@29, len@33
const VT_FLAGS = 0, VT_UID = 1, VT_VKEY = 9, VT_REV = 17, VT_SAVED = 21, VT_UPDATED = 25, VT_OFF = 29, VT_LEN = 33;
// A2: flags@0, avatarHash@1(16), lastSeen@17, userCount@21, off@25, len@29
const A2_FLAGS = 0, A2_HASH = 1, A2_SEEN = 17, A2_COUNT = 21, A2_OFF = 25, A2_LEN = 29;
// OP: hash@0(16), rev@16, at@20, flags@24
const OP_HASH = 0, OP_REV = 16, OP_TS = 20;
const u2Base = i => U2_AT + i * U2_SLOT, b2Base = i => B2_AT + i * B2_SLOT;
const vtBase = i => VT_AT + i * VT_SLOT, a2Base = i => A2_AT + i * A2_SLOT, opBase = i => OP_AT + i * OP_SLOT;
const urlRe = /^(?:\/uploads\/[a-z0-9._-]{4,200}|https?:\/\/[^\s"'<>\\]{4,600}|data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]{4,262144})$/i;
const hashRe = /^[a-f0-9]{64}$/i;
function initV2() {
  if (r32(V2_AT) !== V2_MAGIC || r8(V2_AT + 4) !== V2_VER) {
    state.fill(0, V2_AT, STR_END);
    state[V2_AT] = 80; state[V2_AT + 1] = 86; state[V2_AT + 2] = 50; state[V2_AT + 3] = 49; // "IFV2"
    w8(V2_AT + 4, V2_VER);
    w32(V2_AT + V2_BUMP, STR_AT);
    w32(V2_AT + V2_BROWSE_REV, 1);
  }
  const bp = r32(V2_AT + V2_BUMP);
  if (bp < STR_AT || bp > STR_END) w32(V2_AT + V2_BUMP, STR_AT);
}
initV2();
const bumpPtr = () => r32(V2_AT + V2_BUMP);
function w2str(str) {
  const b = cut(bytesOf(str), 60000), off = bumpPtr();
  if (off + b.length > STR_END) compactV2();
  const at = bumpPtr();
  if (at + b.length > STR_END) fail("The Network's cloud shelves are full.");
  state.set(b, at); w32(V2_AT + V2_BUMP, at + b.length);
  return { off: at, len: b.length };
}
function r2str(off, len) { return (off >= STR_AT && len > 0 && off + len <= STR_END) ? rblob(off, len, len) : ""; }
function w2json(obj) { return w2str(JSON.stringify(obj)); }
function r2json(off, len) { try { return JSON.parse(r2str(off, len)); } catch (e) { return null; } }
function safeUrl(u) { return urlRe.test(String(u || "")) ? String(u) : ""; }
function cleanStr(s, max) {
  const t = String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return dec.decode(cut(bytesOf(t), max || 200));
}
function u2Hash(user) { return util.sha256("if:u2:" + String(user || "").toLowerCase()).subarray(0, 8); }
function opHash(uid, opId) { return util.sha256("if:op:" + String(uid) + ":" + String(opId)).subarray(0, 16); }
function sameBytes(b, off, len) { if (b.length !== len) return false; for (let k = 0; k < len; k++) if (state[off + k] !== b[k]) return false; return true; }
function bumpRev() { w32(V2_AT + V2_BROWSE_REV, (r32(V2_AT + V2_BROWSE_REV) + 1) >>> 0); }
function compactV2() {
  // Rebuild all live bump strings from their slots into the start of STR_AT (called only when nearly full).
  const keep = [];
  for (let i = 0; i < r16(V2_AT + V2_USERS); i++) {
    const b = u2Base(i); if (!(r8(b + U2_FLAGS) & 1)) continue;
    const o = r2json(r32(b + U2_OFF), r16(b + U2_LEN)); keep.push([b, U2_OFF, U2_LEN, o]);
  }
  for (let i = 0; i < r16(V2_AT + V2_BUNDLES); i++) {
    const b = b2Base(i); if (!(r8(b + B2_FLAGS) & 1)) continue;
    const o = r2json(r32(b + B2_OFF), r16(b + B2_LEN)); keep.push([b, B2_OFF, B2_LEN, o]);
  }
  for (let i = 0; i < r16(V2_AT + V2_VAULTS); i++) {
    const b = vtBase(i); if (!(r8(b + VT_FLAGS) & 1)) continue;
    const o = r2json(r32(b + VT_OFF), r16(b + VT_LEN)); keep.push([b, VT_OFF, VT_LEN, o]);
  }
  for (let i = 0; i < r16(V2_AT + V2_AVATARS); i++) {
    const b = a2Base(i); if (!(r8(b + A2_FLAGS) & 1)) continue;
    const o = r2json(r32(b + A2_OFF), r16(b + A2_LEN)); keep.push([b, A2_OFF, A2_LEN, o]);
  }
  w32(V2_AT + V2_BUMP, STR_AT);
  for (const [b, lo, ll, o] of keep) if (o) { const p = w2json(o); w32(b + lo, p.off); w16(b + ll, p.len); }
}

/* ---------- slots ---------- */
const sBase = i => STORY_AT + i * STORY_SLOT;
const cBase = i => CHAPTER_AT + i * CHAPTER_SLOT;
const mBase = i => COMMENT_AT + i * COMMENT_SLOT;
const storyUsed = i => (r8(sBase(i) + S_FLAGS) & 1) === 1;
const storyHidden = i => (r8(sBase(i) + S_FLAGS) & 2) === 2;
const chapterUsed = i => (r8(cBase(i) + C_FLAGS) & 1) === 1;
const chapterHidden = i => (r8(cBase(i) + C_FLAGS) & 2) === 2;
const commentUsed = i => (r8(mBase(i) + M_FLAGS) & 1) === 1;
const commentHidden = i => (r8(mBase(i) + M_FLAGS) & 2) === 2;
const storyCount = () => r16(H_STORIES), chapterCount = () => r16(H_CHAPTERS), commentCount = () => r16(H_COMMENTS);

function hash8(token) { const h = util.sha256("ln:" + String(token || "")); return h.subarray(0, 8); }
function tokenOk(idx, token) {
  const h = hash8(token), b = sBase(idx) + S_AUTHOR;
  for (let k = 0; k < 8; k++) if (state[b + k] !== h[k]) return false;
  return true;
}
function netKey(conn, n) { const h = util.sha256("v:" + conn.net[n]); return (h[0] | (h[1] << 8) | (h[2] << 16) | (h[3] << 24)) >>> 0; }

/* per-network rate limits (in-memory; resets on restart) */
const buckets = new Map();
function allow(conn, what, gapMs, perMin) {
  if (buckets.size > 8000) buckets.clear();
  const key = what + ":" + conn.net[3] + ":" + conn.net[2];
  const t = Date.now();
  let b = buckets.get(key);
  if (!b) { b = { last: 0, min: t, n: 0 }; buckets.set(key, b); }
  if (t - b.last < gapMs) return false;
  if (t - b.min > 60000) { b.min = t; b.n = 0; }
  if (b.n >= perMin) return false;
  b.last = t; b.n++;
  return true;
}

/* ---------- JSON views ---------- */
// AO3-style free tags: up to 16 tags of up to 40 characters. Short lists live inside the story slot
// (76 bytes); longer ones are bump-allocated in the text area and pointed at by S_TAG_OFF / S_TAG_LEN.
function readTags(b) {
  const n = r16(b + S_TAG_LEN);
  if (n) { const off = r32(b + S_TAG_OFF); return (off >= TEXT_AT && off + n <= state.length) ? rblob(off, n, MAX_TAGS_LONG) : ""; }
  return rstr(b + S_TAGS, b + S_GTLEN, 1, MAX_TAGS);
}
function writeTags(b, str) {
  const tb = bytesOf(str);
  if (tb.length <= MAX_TAGS) { state.set(tb, b + S_TAGS); w8(b + S_GTLEN, tb.length); w16(b + S_TAG_LEN, 0); w32(b + S_TAG_OFF, 0); return; }
  const off = r32(H_TEXT);
  if (off + tb.length > V2_AT) fail("The Network's shelves are full — no room for this tag list right now.");
  state.set(tb, off); w32(H_TEXT, off + tb.length);
  w32(b + S_TAG_OFF, off); w16(b + S_TAG_LEN, tb.length); w8(b + S_GTLEN, 0);
}
function fandomStr(b) { return rstr(b + S_FAN, b + S_FLEN, 1, MAX_FAN); }
function storyJson(i, full) {
  const b = sBase(i);
  const tags = readTags(b).split(",").filter(Boolean);
  const fandoms = fandomStr(b).split(",").filter(Boolean);
  const rating = Math.min(RATINGS.length - 1, r8(b + S_RATING) || 0);
  const bm = bundleMetaOf(i);
  const o = {
    id: i, title: rstr(b + S_TITLE, b + S_TLEN, 1, MAX_TITLE), author: rstr(b + S_AUTH, b + S_ALEN, 1, MAX_AUTH),
    genre: G[r8(b + S_GENRE)] || G[0], status: r8(b + S_STATUS), tags, fandoms,
    crossover: fandoms.length > 1, rating, ratingLabel: RATINGS[rating], nsfw: rating >= NSFW_FROM,
    reads: r32(b + S_READS), stones: r32(b + S_STONES), chapters: r16(b + S_CHAPTERS), reviews: r16(b + S_REVIEWS),
    words: r32(b + S_WORDS), created: r32(b + S_CREATED), updated: r32(b + S_UPDATED), lastch: r32(b + S_LASTCH), seed: r32(b + S_SEED),
    hidden: storyHidden(i), score: hotOf(i),
    coverThumb: bm ? bm.coverThumb : "", coverThumbHash: bm ? bm.coverThumbHash : "",
    coverFull: bm ? bm.coverFull : "", coverFullHash: bm ? bm.coverFullHash : "",
    bundleUrl: bm ? bm.url : "", bundleHash: bm ? bm.hash : "", hasBundle: !!bm,
    avatar: avatarOf(rstr(b + S_AUTH, b + S_ALEN, 1, MAX_AUTH)),
  };
  if (full) o.summary = rstr(b + S_SUM, b + S_SLEN, 2, MAX_SUM);
  return o;
}
function hotOf(i) {
  const b = sBase(i);
  const ageH = Math.max(0, (Date.now() / 1000 - Math.min(r32(b + S_CREATED), r32(b + S_UPDATED)))) / 3600;
  const votes = r32(b + S_STONES) * 12 + r16(b + S_REVIEWS) * 8 + r32(b + S_READS) * 0.6;
  return Math.round((votes + 6) / Math.pow(1 + ageH / 36, 0.7) * 100) / 100;
}
function chapterJson(i) {
  const b = cBase(i);
  return {
    id: i, story: r16(b + C_STORY), no: r16(b + C_NO), title: rstr(b + C_TITLE, b + C_TLEN, 1, 36),
    words: r32(b + C_WORDS), comments: r16(b + C_COMMENTS), created: r32(b + C_CREATED), updated: r32(b + C_UPDATED),
    hidden: chapterHidden(i),
  };
}
function commentJson(i) {
  const b = mBase(i), fl = r8(b + M_FLAGS);
  return {
    id: i, kind: r8(b + M_KIND), target: r16(b + M_TARGET), parent: r16(b + M_PARENT) ? r16(b + M_PARENT) - 1 : -1,
    stars: r8(b + M_STARS), spoiler: (fl & 8) === 8, review: (fl & 4) === 4, hidden: (fl & 2) === 2,
    reports: r8(b + M_REPORTS), author: rstr(b + M_AUTHOR, b + M_ALEN, 1, 32), body: rblob(b + M_BODY, r16(b + M_BLEN), MAX_BODY),
    created: r32(b + M_CREATED),
  };
}

/* ---------- chapters of a story ---------- */
function chaptersOf(si, withHidden) {
  const out = [];
  const n = chapterCount();
  for (let i = 0; i < n; i++) {
    if (!chapterUsed(i) || r16(cBase(i) + C_STORY) !== si) continue;
    if (chapterHidden(i) && !withHidden) continue;
    out.push(i);
  }
  out.sort((a, b) => r16(cBase(a) + C_NO) - r16(cBase(b) + C_NO));
  return out;
}
function recountStory(si) {
  const b = sBase(si);
  const ids = chaptersOf(si, true);
  let words = 0;
  for (const ci of ids) words += r32(cBase(ci) + C_WORDS);
  w16(b + S_CHAPTERS, ids.length); w32(b + S_WORDS, words); w32(b + S_UPDATED, now());
}

/* ================= handlers ================= */
const H = {};

H.genres = () => ({ genres: G });

H.catalog = (conn, d) => {
  const sort = String(d.sort || "hot"), genre = String(d.genre || ""), q = String(d.q || "").trim().toLowerCase();
  const nsfw = String(d.nsfw || "hide"), xo = !!d.crossover;  // nsfw: "hide" (default) safe only · "all" everything · "only" adult only
  const off = Math.max(0, Math.floor(Number(d.offset) || 0)), lim = Math.min(30, Math.max(1, Math.floor(Number(d.limit) || 24)));
  const all = [];
  for (let i = 0; i < storyCount(); i++) {
    if (!storyUsed(i) || storyHidden(i)) continue;
    const b = sBase(i);
    if (genre && G[r8(b + S_GENRE)] !== genre) continue;
    const adult = (r8(b + S_RATING) || 0) >= NSFW_FROM;
    if (nsfw !== "all" && nsfw !== "only" && adult) continue;
    if (nsfw === "only" && !adult) continue;
    const fan = fandomStr(b);
    if (xo && fan.indexOf(",") < 0) continue;
    const o = storyJson(i, false);
    if (q) {
      const hay = (o.title + " " + o.author + " " + o.genre + " " + fan + " " + o.tags.join(" ") + " " + rstr(b + S_SUM, b + S_SLEN, 2, MAX_SUM)).toLowerCase();
      if (!q.split(/\s+/).every(w => hay.indexOf(w) >= 0)) continue;
    }
    all.push(o);
  }
  if (sort === "new") all.sort((a, b) => b.updated - a.updated);
  else if (sort === "fresh") all.sort((a, b) => b.created - a.created);
  else if (sort === "top") all.sort((a, b) => b.stones - a.stones || b.reviews - a.reviews || b.reads - a.reads);
  else if (sort === "reads") all.sort((a, b) => b.reads - a.reads);
  else all.sort((a, b) => b.score - a.score);
  return { total: all.length, items: all.slice(off, off + lim) };
};

H.story = (conn, d) => {
  const i = Number(d.id);
  if (!(i >= 0 && i < storyCount()) || !storyUsed(i) || storyHidden(i)) fail("That story isn't on the Network.");
  const o = storyJson(i, true);
  o.chapterList = chaptersOf(i, false).map(chapterJson);
  return { story: o };
};

H.chapter = (conn, d) => {
  const i = Number(d.id);
  if (!(i >= 0 && i < chapterCount()) || !chapterUsed(i) || chapterHidden(i)) fail("That chapter isn't on the Network.");
  const b = cBase(i), si = r16(b + C_STORY);
  if (!storyUsed(si) || storyHidden(si)) fail("That story isn't on the Network.");
  const off = r32(b + C_OFF), len = r32(b + C_LEN);
  if (off < TEXT_AT || off + len > state.length) fail("That chapter's text is missing.");
  w32(sBase(si) + S_READS, r32(sBase(si) + S_READS) + 1);
  const o = chapterJson(i);
  o.text = rblob(off, len, MAX_TEXT);
  o.storyTitle = rstr(sBase(si) + S_TITLE, sBase(si) + S_TLEN, 1, MAX_TITLE);
  o.storyAuthor = rstr(sBase(si) + S_AUTH, sBase(si) + S_ALEN, 1, MAX_AUTH);
  o.siblings = chaptersOf(si, false).map(ci => ({ id: ci, no: r16(cBase(ci) + C_NO), title: rstr(cBase(ci) + C_TITLE, cBase(ci) + C_TLEN, 1, 36) }));
  return { chapter: o };
};

function ownStory(conn, d) {
  const i = Number(d.id) || 0;
  if (!(i >= 0 && i < storyCount()) || !storyUsed(i)) fail("Story not found.");
  if (!d.token || !tokenOk(i, d.token)) fail("Only the author can change this story.");
  return i;
}

H.saveStory = (conn, d) => {
  if (!allow(conn, "s", 900, 40)) fail("Slow down a little and try again.");
  const title = String(d.title || "").trim(), author = String(d.author || "").trim() || "Anonymous";
  const summary = String(d.summary || "").trim(), genre = Math.max(0, G.indexOf(String(d.genre || G[0])));
  const status = Math.min(2, Math.max(0, Math.floor(Number(d.status) || 0)));
  const rating = Math.min(RATINGS.length - 1, Math.max(0, Math.floor(Number(d.rating) || 0)));
  // AO3-style free tags: slashes, ampersands, brackets and apostrophes are all legal
  const tagList = [];
  for (const raw of String(d.tags || "").split(",")) {
    const t = raw.trim().toLowerCase().replace(/[^a-z0-9 \-\/&'()]/g, "").replace(/\s+/g, " ").slice(0, 40).trim();
    if (t && !tagList.includes(t)) tagList.push(t);
    if (tagList.length >= 16) break;
  }
  const tags = tagList.join(",");
  if (bytesOf(tags).length > MAX_TAGS_LONG) fail("That is a lot of tags — keep the list under about 700 characters.");
  // fandoms: two or more = a crossover (AO3 lists several fandoms on one work)
  const fanList = [];
  for (const raw of String(d.fandoms || "").split(",")) {
    const t = raw.trim().replace(/\s+/g, " ").replace(/[\u0000-\u001f]/g, "").slice(0, 40).trim();
    if (t && !fanList.includes(t)) fanList.push(t);
    if (fanList.length >= 6) break;
  }
  const fandoms = fanList.join(",");
  if (bytesOf(fandoms).length > MAX_FAN) fail("Too many fandoms — keep the list shorter.");
  if (title.length < 1) fail("Give the story a title.");
  if (bytesOf(title).length > MAX_TITLE) fail("That title is too long.");
  if (bytesOf(summary).length > MAX_SUM) fail("That summary is too long.");
  if (bytesOf(author).length > MAX_AUTH) fail("That pen name is too long.");
  const token = String(d.token || "");
  if (!token) fail("Missing author key — reload the page and try again.");
  let i = Number(d.id) || 0;
  if (!i) {
    i = storyCount();
    if (i >= MAX_STORIES) fail("The Network is full — no room for new stories.");
    if (!allow(conn, "new", 2500, 12)) fail("Slow down a little and try again.");
    w16(H_STORIES, i + 1);
    const b = sBase(i);
    w8(b + S_FLAGS, 1); w32(b + S_CREATED, now()); w32(b + S_SEED, (netKey(conn, 0) ^ now()) >>> 0);
    const h = hash8(token); for (let k = 0; k < 8; k++) state[b + S_AUTHOR + k] = h[k];
  } else ownStory(conn, d);
  const b = sBase(i);
  w8(b + S_GENRE, genre); w8(b + S_STATUS, status);
  w8(b + S_RATING, rating); wstr(b + S_FAN, b + S_FLEN, 1, fandoms, MAX_FAN);
  wstr(b + S_TITLE, b + S_TLEN, 1, title, MAX_TITLE);
  wstr(b + S_SUM, b + S_SLEN, 2, summary, MAX_SUM);
  wstr(b + S_AUTH, b + S_ALEN, 1, author, MAX_AUTH);
  writeTags(b, tags);
  w32(b + S_UPDATED, now());
  return { story: storyJson(i, true) };
};

H.saveChapter = (conn, d) => {
  if (!allow(conn, "c", 800, 60)) fail("Slow down a little and try again.");
  const token = String(d.token || "");
  let ci = Number(d.id) || 0, si = Number(d.story) || 0;
  if (ci) {
    if (!(ci > 0 && ci < chapterCount()) || !chapterUsed(ci)) fail("Chapter not found.");
    si = r16(cBase(ci) + C_STORY);
  }
  if (!(si >= 0 && si < storyCount()) || !storyUsed(si)) fail("Story not found.");
  if (!token || !tokenOk(si, token)) fail("Only the author can change this story.");
  const title = String(d.title || "").trim() || ("Chapter " + (chaptersOf(si, true).length + 1));
  const text = String(d.text || "").trim();
  if (text.length < 20) fail("Write at least a few sentences before publishing.");
  const tb = bytesOf(text);
  if (tb.length > MAX_TEXT) fail("That chapter is too long for the Network (120,000 bytes).");
  const off = r32(H_TEXT);
  if (off + tb.length > V2_AT) fail("The Network's shelves are full — no room for this chapter right now.");
  if (!ci) {
    ci = chapterCount();
    if (ci >= MAX_CHAPTERS) fail("The Network is full — no room for new chapters.");
    w16(H_CHAPTERS, ci + 1);
    let no = 1; for (const x of chaptersOf(si, true)) no = Math.max(no, r16(cBase(x) + C_NO) + 1);
    w8(cBase(ci) + C_FLAGS, 1); w16(cBase(ci) + C_STORY, si); w16(cBase(ci) + C_NO, no); w32(cBase(ci) + C_CREATED, now());
  }
  state.set(tb, off); w32(H_TEXT, off + tb.length);
  const b = cBase(ci);
  w32(b + C_OFF, off); w32(b + C_LEN, tb.length); w32(b + C_WORDS, (text.match(/\S+/g) || []).length);
  wstr(b + C_TITLE, b + C_TLEN, 1, title, 36); w32(b + C_UPDATED, now());
  recountStory(si); w32(sBase(si) + S_LASTCH, now());
  return { chapter: chapterJson(ci) };
};

H.removeChapter = (conn, d) => {
  const ci = Number(d.id) || 0;
  if (!(ci > 0 && ci < chapterCount()) || !chapterUsed(ci)) fail("Chapter not found.");
  const si = r16(cBase(ci) + C_STORY);
  ownStory(conn, { token: d.token, id: si });
  w8(cBase(ci) + C_FLAGS, 0);
  recountStory(si);
  return { ok2: true };
};

H.removeStory = (conn, d) => {
  const si = ownStory(conn, d);
  w8(sBase(si) + S_FLAGS, 0);
  return { ok2: true };
};

H.mine = (conn, d) => {
  if (!d.token) return { items: [] };
  const items = [];
  for (let i = 0; i < storyCount(); i++) {
    if (!storyUsed(i) || !tokenOk(i, d.token)) continue;
    const o = storyJson(i, false);
    o.chapterList = chaptersOf(i, true).map(chapterJson);
    items.push(o);
  }
  return { items };
};

H.stone = (conn, d) => {
  const si = Number(d.story);
  if (!(si >= 0 && si < storyCount()) || !storyUsed(si) || storyHidden(si)) fail("That story isn't on the Network.");
  const bucket = Math.floor(Date.now() / BUCKET_MS) % 65536;
  const h = netKey(conn, 3), b = sBase(si);
  let head = r16(H_VOTEHEAD);
  for (let k = 0; k < MAX_VOTES; k++) {
    const i = (head + k) % MAX_VOTES, o = VOTE_AT + i * VOTE_SLOT;
    if (r32(o + V_NET) === h && r16(o + V_STORY) === si && r16(o + V_BUCKET) === bucket) {
      return { stones: r32(b + S_STONES), counted: false };
    }
  }
  const o = VOTE_AT + head * VOTE_SLOT;
  w32(o + V_NET, h); w16(o + V_STORY, si); w16(o + V_BUCKET, bucket);
  w16(H_VOTEHEAD, (head + 1) % MAX_VOTES);
  const n = r32(b + S_STONES) + 1; w32(b + S_STONES, n);
  return { stones: n, counted: true };
};

const ZERO = [0, 0, 0, 0, 0, 0, 0, 0];
function addComment(conn, d, kind, target, gapMs, perMin) {
  if (!allow(conn, "m" + kind, gapMs, perMin)) fail("Too fast — wait a few seconds before posting again.");
  const body = String(d.body || "").trim();
  if (body.length < 2) fail("Write something first.");
  if (bytesOf(body).length > MAX_BODY) fail("Too long — keep it under 400 bytes.");
  const ci = commentCount();
  if (ci >= MAX_COMMENTS) fail("The Network's inbox is full right now.");
  w16(H_COMMENTS, ci + 1);
  const b = mBase(ci), stars = kind === 0 ? Math.min(5, Math.max(1, Math.floor(Number(d.stars) || 5))) : 0;
  let flags = 1 | (kind === 0 ? 4 : 0) | (d.spoiler ? 8 : 0);
  const parent = Number(d.parent) >= 0 ? Number(d.parent) + 1 : 0;
  w8(b + M_FLAGS, flags); w8(b + M_STARS, stars); w8(b + M_KIND, kind); w16(b + M_TARGET, target);
  w16(b + M_PARENT, parent); w16(b + M_BLEN, wblob(b + M_BODY, body, MAX_BODY)); w32(b + M_CREATED, now());
  wstr(b + M_AUTHOR, b + M_ALEN, 1, String(d.name || "").trim() || "Anonymous", 32);
  if (kind === 0) {
    const s = sBase(target); w16(s + S_REVIEWS, r16(s + S_REVIEWS) + 1);
  } else {
    const c = cBase(target); w16(c + C_COMMENTS, r16(c + C_COMMENTS) + 1);
  }
  return commentJson(ci);
}

H.postReview = (conn, d) => {
  const si = Number(d.story);
  if (!(si >= 0 && si < storyCount()) || !storyUsed(si) || storyHidden(si)) fail("That story isn't on the Network.");
  return { review: addComment(conn, d, 0, si, 3500, 20) };
};
H.postComment = (conn, d) => {
  const ci = Number(d.chapter);
  if (!(ci > 0 && ci < chapterCount()) || !chapterUsed(ci) || chapterHidden(ci)) fail("Chapter not found.");
  const si = r16(cBase(ci) + C_STORY);
  if (!storyUsed(si) || storyHidden(si)) fail("That story isn't on the Network.");
  if (Number(d.parent) >= 0) {
    const p = Number(d.parent);
    if (!(p >= 0 && p < commentCount()) || !commentUsed(p) || r8(mBase(p) + M_KIND) !== 1 || r16(mBase(p) + M_TARGET) !== ci) fail("Parent comment not found.");
  }
  return { comment: addComment(conn, d, 1, ci, 2000, 60) };
};

function listComments(kind, target, isDev) {
  const out = [], n = commentCount();
  for (let i = 0; i < n; i++) {
    if (!commentUsed(i)) continue;
    const b = mBase(i);
    if (r8(b + M_KIND) !== kind || r16(b + M_TARGET) !== target) continue;
    if (commentHidden(i) && !isDev) continue;
    out.push(commentJson(i));
  }
  out.sort((a, b) => (a.parent < 0) - (b.parent < 0) || a.created - b.created || a.id - b.id);
  return out.slice(0, 120);
}
H.reviews = (conn, d) => {
  const si = Number(d.story);
  if (!(si >= 0 && si < storyCount()) || !storyUsed(si)) fail("That story isn't on the Network.");
  return { items: listComments(0, si, conn.isDev) };
};
H.comments = (conn, d) => {
  const ci = Number(d.chapter);
  if (!(ci > 0 && ci < chapterCount()) || !chapterUsed(ci)) fail("Chapter not found.");
  return { items: listComments(1, ci, conn.isDev) };
};

H.report = (conn, d) => {
  if (!allow(conn, "r", 1500, 30)) fail("Too many reports in a row.");
  const id = Number(d.id) || 0, kind = String(d.kind || "");
  if (kind === "comment") {
    if (!(id >= 0 && id < commentCount()) || !commentUsed(id)) fail("Comment not found.");
    const b = mBase(id); w8(b + M_REPORTS, Math.min(255, r8(b + M_REPORTS) + 1));
  } else if (kind === "story") {
    if (!(id >= 0 && id < storyCount()) || !storyUsed(id)) fail("Story not found.");
    const b = sBase(id); const n = r16(b + S_REPORTS) + 1; w16(b + S_REPORTS, Math.min(65535, n));
  } else fail("Nothing to report.");
  return { reported: true };
};

/* ---------- dev moderation ---------- */
H.hide = (conn, d) => {
  if (!conn.isDev) fail("unauthorized");
  const id = Number(d.id) || 0, on = !!d.on, kind = String(d.kind || "");
  if (kind === "story") { if (!storyUsed(id)) fail("Story not found."); const b = sBase(id); w8(b + S_FLAGS, (r8(b + S_FLAGS) & ~2) | (on ? 2 : 0)); }
  else if (kind === "chapter") { if (!chapterUsed(id)) fail("Chapter not found."); const b = cBase(id); w8(b + C_FLAGS, (r8(b + C_FLAGS) & ~2) | (on ? 2 : 0)); }
  else if (kind === "comment") { if (!commentUsed(id)) fail("Comment not found."); const b = mBase(id); w8(b + M_FLAGS, (r8(b + M_FLAGS) & ~2) | (on ? 2 : 0)); }
  else fail("Unknown kind.");
  return { hidden: on };
};
H.mod = (conn) => {
  if (!conn.isDev) fail("unauthorized");
  const reported = [], stories = [];
  for (let i = 0; i < commentCount(); i++) if (commentUsed(i) && r8(mBase(i) + M_REPORTS) > 0) reported.push(commentJson(i));
  for (let i = 0; i < storyCount(); i++) if (storyUsed(i) && (r16(sBase(i) + S_REPORTS) > 0 || storyHidden(i))) stories.push(storyJson(i, false));
  return { reported, stories };
};

/* ================= v2 cloud handlers (bundles, avatars, synced vaults, keyset browse) ================= */
const hexOf = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
const hexBytes = h => { const b = new Uint8Array(h.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16); return b; };
const v2User = uidH => {
  for (let i = 0; i < r16(V2_AT + V2_USERS); i++) {
    const b = u2Base(i); if ((r8(b + U2_FLAGS) & 1) && sameBytes(uidH, b + U2_UID, 8)) return b;
  }
  return null;
};
const v2Vault = (uidH, vh) => {
  for (let i = 0; i < r16(V2_AT + V2_VAULTS); i++) {
    const b = vtBase(i); if ((r8(b + VT_FLAGS) & 1) && sameBytes(uidH, b + VT_UID, 8) && sameBytes(vh, b + VT_VKEY, 8)) return b;
  }
  return null;
};
const v2Bundle = si => {
  for (let i = 0; i < r16(V2_AT + V2_BUNDLES); i++) {
    const b = b2Base(i); if ((r8(b + B2_FLAGS) & 1) && r16(b + B2_STORY) === si) return b;
  }
  return null;
};
const v2Avatar = ah => {
  for (let i = 0; i < r16(V2_AT + V2_AVATARS); i++) {
    const b = a2Base(i); if ((r8(b + A2_FLAGS) & 1) && sameBytes(ah, b + A2_HASH, 16)) return b;
  }
  return null;
};
let bIndex = null, bIndexRev = -1;
function bundleMetaOf(si) {
  const rev = r32(V2_AT + V2_BROWSE_REV);
  if (!bIndex || bIndexRev !== rev) {
    bIndex = new Map();
    for (let i = 0; i < r16(V2_AT + V2_BUNDLES); i++) {
      const b = b2Base(i); if (r8(b + B2_FLAGS) & 1) bIndex.set(r16(b + B2_STORY), bundleJson(b));
    }
    bIndexRev = rev;
  }
  return bIndex.get(si) || null;
}
let uIndex = null, uIndexRev = -1;
function userByName(name) {
  const rev = r32(V2_AT + V2_BROWSE_REV);
  if (!uIndex || uIndexRev !== rev) {
    uIndex = new Map();
    for (let i = 0; i < r16(V2_AT + V2_USERS); i++) {
      const b = u2Base(i); if (!(r8(b + U2_FLAGS) & 1)) continue;
      const j = r2json(r32(b + U2_OFF), r16(b + U2_LEN));
      if (j && j.username) uIndex.set(j.username.toLowerCase(), { ...j, userId: hexOf(new Uint8Array(state.subarray(b + U2_UID, b + U2_UID + 8))) });
    }
    uIndexRev = rev;
  }
  return uIndex.get(String(name || "").toLowerCase()) || null;
}
function avatarOf(name) {
  const u = userByName(name); if (!u || !u.avatarHash) return null;
  const a = v2Avatar(hexBytes(u.avatarHash.slice(0, 32)));
  const j = a ? bundleJson(a) : null;
  return j ? { userId: u.userId, hash: j.hash, url64: j.url64, url128: j.url128 } : null;
}
const bundleJson = b => b ? r2json(r32(b + B2_OFF), r16(b + B2_LEN)) : null;
const vaultJson = b => b ? (r2json(r32(b + VT_OFF), r16(b + VT_LEN)) || { items: [] }) : { items: [] };
function vaultAuth(d) {
  const uid = String(d.userId || "").toLowerCase(), key = String(d.vaultKey || "");
  if (!/^[a-f0-9]{16}$/.test(uid) || key.length < 16 || key.length > 200) fail("Missing vault credentials.");
  const uidH = hexBytes(uid), vh = util.sha256("if:vk:" + uid + ":" + key).subarray(0, 8);
  return { uid, key, uidH, vh };
}
function sweepAvatars() {
  const used = new Set();
  for (let i = 0; i < r16(V2_AT + V2_USERS); i++) {
    const b = u2Base(i); if (r8(b + U2_FLAGS) & 1) used.add(hexOf(new Uint8Array(state.subarray(b + U2_AHASH, b + U2_AHASH + 16))));
  }
  let removed = 0;
  for (let i = 0; i < r16(V2_AT + V2_AVATARS); i++) {
    const b = a2Base(i); if (!(r8(b + A2_FLAGS) & 1)) continue;
    const k = hexOf(new Uint8Array(state.subarray(b + A2_HASH, b + A2_HASH + 16)));
    const n = used.has(k) ? 1 : 0;
    w16(b + A2_COUNT, n);
    if (!n && now() - r32(b + A2_SEEN) > 86400) { w8(b + A2_FLAGS, 0); w32(b + A2_OFF, 0); w16(b + A2_LEN, 0); removed++; }
  }
  return removed;
}
let saveCounts = null;
function countsOfSaves() {
  if (saveCounts) return saveCounts;
  const m = new Map();
  for (let i = 0; i < r16(V2_AT + V2_VAULTS); i++) {
    const b = vtBase(i); if (!(r8(b + VT_FLAGS) & 1)) continue;
    const j = vaultJson(b);
    for (const it of (j.items || [])) if (it.kind === "net") { const k = String(it.ref || "").replace(/^net\./, ""); if (k) m.set(k, (m.get(k) || 0) + 1); }
  }
  saveCounts = m;
  return m;
}
const SORTS = ["hot", "power", "popular", "top", "collection", "fresh", "new"];
function browseScore(i, sort, winSec) {
  const b = sBase(i), age = Math.max(0, now() - Math.min(r32(b + S_CREATED) || now(), r32(b + S_UPDATED) || now()));
  const dec = Math.pow(1 + age / (winSec || 86400), 0.35);
  const votes = r32(b + S_STONES) * 12 + r16(b + S_REVIEWS) * 8 + r32(b + S_READS) * 0.6;
  if (sort === "power") return Math.round(votes / dec * 100) / 100;
  if (sort === "popular") return Math.round(r32(b + S_READS) / dec * 100) / 100;
  if (sort === "top") return Math.round((r32(b + S_STONES) * 3 + r16(b + S_REVIEWS) * 10 + (countsOfSaves().get(String(i)) || 0) * 3) / dec * 100) / 100;
  if (sort === "collection") return (countsOfSaves().get(String(i)) || 0) * 12 + r32(b + S_STONES);
  if (sort === "fresh") return r32(b + S_CREATED);
  if (sort === "new") return r32(b + S_UPDATED);
  return hotOf(i);
}
function storyRows(d) {
  const genre = String(d.genre || ""), q = String(d.q || "").trim().toLowerCase();
  const nsfw = String(d.nsfw || "hide"), xo = !!d.crossover, win = String(d.window || "all");
  const winSec = win === "week" ? 604800 : win === "month" ? 2592000 : 0;
  const tags = String(d.tag || "").toLowerCase().split(",").map(t => t.trim()).filter(Boolean).slice(0, 6);
  const out = [];
  for (let i = 0; i < storyCount(); i++) {
    if (!storyUsed(i) || storyHidden(i)) continue;
    const b = sBase(i);
    if (genre && G[r8(b + S_GENRE)] !== genre) continue;
    const adult = (r8(b + S_RATING) || 0) >= NSFW_FROM;
    if (nsfw !== "all" && nsfw !== "only" && adult) continue;
    if (nsfw === "only" && !adult) continue;
    const fan = fandomStr(b);
    if (xo && fan.indexOf(",") < 0) continue;
    const created = r32(b + S_CREATED), updated = r32(b + S_UPDATED);
    if (winSec && Math.max(created || now(), updated || now()) < now() - winSec) continue;
    const tagStr = readTags(b).toLowerCase(), tagArr = tagStr ? tagStr.split(",") : [];
    if (tags.length && !tags.every(t => tagArr.indexOf(t) >= 0)) continue;
    if (q) {
      const hay = (rstr(b + S_TITLE, b + S_TLEN, 1, MAX_TITLE) + " " + rstr(b + S_AUTH, b + S_ALEN, 1, MAX_AUTH) + " " +
        (G[r8(b + S_GENRE)] || G[0]) + " " + fan + " " + tagStr + " " + rstr(b + S_SUM, b + S_SLEN, 2, MAX_SUM)).toLowerCase();
      if (!q.split(/\s+/).every(w => hay.indexOf(w) >= 0)) continue;
    }
    out.push({ id: i, b, created, updated, tagArr });
  }
  return { rows: out, winSec };
}
function browsePool(d, pre) {
  const sort = SORTS.includes(String(d.sort)) ? String(d.sort) : "hot";
  const { rows, winSec } = pre || storyRows(d);
  const out = rows.map(x => ({ id: x.id, sv: browseScore(x.id, sort, winSec), created: x.created, updated: x.updated, tags: x.tagArr }));
  out.sort((a, b) => b.sv - a.sv || b.updated - a.updated || a.id - b.id);
  return out;
}
function hydrate(s) {
  const o = storyJson(s.id, false);
  o.sv = s.sv; o.saves = countsOfSaves().get(String(s.id)) || 0;
  return o;
}
function tagFacets(items) {
  const m = new Map();
  for (const s of items) for (const t of (s.tags || [])) m.set(t, (m.get(t) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 24).map(([tag, count]) => ({ tag, count }));
}
function browseSignature(d) {
  return [d.sort || "hot", d.genre || "", d.tag || "", d.q || "", d.nsfw || "hide", d.crossover ? 1 : 0, d.window || "all"].join("|");
}

H.browse = (conn, d) => {
  const sig = browseSignature(d), lim = Math.min(24, Math.max(1, Math.floor(Number(d.limit) || 18)));
  const all = browsePool(d), facets = tagFacets(all);
  let start = 0;
  const cur = String(d.cursor || "");
  if (cur) {
    const p = cur.indexOf(":");
    if (p > 0 && cur.slice(0, p) === sig) {
      const last = Number(cur.slice(p + 1));
      const at = all.findIndex(s => s.id === last);
      if (at >= 0) start = at + 1;
    }
  }
  const items = all.slice(start, start + lim).map(hydrate);
  const hasMore = start + lim < all.length;
  return { items, total: all.length, hasMore, nextCursor: hasMore && items.length ? sig + ":" + all[start + lim - 1].id : "", tags: facets, rev: r32(V2_AT + V2_BROWSE_REV), sig };
};
H.rankings = (conn, d) => {
  const qp = { nsfw: String(d.nsfw || "hide"), crossover: !!d.crossover, window: String(d.window || "all") };
  const boards = [["power", "Power ranking"], ["popular", "Most read"], ["top", "Top rated"], ["collection", "Most saved"], ["fresh", "Fresh ink"]];
  const pre = storyRows(qp), pools = {}, out = [];
  for (const [key, label] of boards) { pools[key] = browsePool({ ...qp, sort: key }, pre); out.push({ key, label, items: pools[key].slice(0, 6).map(hydrate) }); }
  return { rev: r32(V2_AT + V2_BROWSE_REV), boards: out, tags: tagFacets(pools.power) };
};
H.saveBundle = (conn, d) => {
  if (!allow(conn, "bundle", 1200, 30)) fail("Slow down a little and try again.");
  const si = ownStory(conn, d), m = d.meta || {};
  const url = safeUrl(m.url), hash = String(m.hash || "");
  if (!url) fail("Bundle URL must be a Built-in upload URL.");
  if (!hashRe.test(hash)) fail("Bundle needs a content hash.");
  const chapters = Array.isArray(m.chapters) ? m.chapters.slice(0, 8192).map(c => ({ t: cleanStr(c && c.t, 80), words: Math.max(0, Math.floor(Number(c && c.words) || 0)) })) : [];
  const payload = {
    url, hash, enc: m.enc === "gzip" ? "gzip" : "raw", size: Math.max(0, Math.floor(Number(m.size) || 0)),
    chapters, words: Math.max(0, Math.floor(Number(m.words) || 0)),
    coverThumb: safeUrl(m.coverThumb), coverThumbHash: hashRe.test(String(m.coverThumbHash || "")) ? String(m.coverThumbHash) : "",
    coverFull: safeUrl(m.coverFull), coverFullHash: hashRe.test(String(m.coverFullHash || "")) ? String(m.coverFullHash) : "",
    updated: now(),
  };
  let b = v2Bundle(si);
  if (!b) {
    const n = r16(V2_AT + V2_BUNDLES);
    if (n >= MAX_B2) fail("The Network's bundle index is full.");
    b = b2Base(n); w16(V2_AT + V2_BUNDLES, n + 1);
    w8(b + B2_FLAGS, 1); w16(b + B2_STORY, si);
    const hb = hexBytes(hash.slice(0, 16));
    for (let k = 0; k < 8; k++) state[b + B2_HASH8 + k] = hb[k];
  }
  const p = w2json(payload);
  w32(b + B2_OFF, p.off); w16(b + B2_LEN, p.len);
  w32(b + B2_UPDATED, now()); w32(b + B2_SIZE, payload.size);
  w16(b + B2_CHAPTERS, chapters.length); w32(b + B2_WORDS, payload.words);
  bumpRev();
  return { bundle: { story: si, ...payload } };
};
H.bundle = (conn, d) => {
  const si = Number(d.story);
  if (!(si >= 0 && si < storyCount()) || !storyUsed(si)) fail("That story isn't on the Network.");
  return { bundle: bundleJson(v2Bundle(si)) || null };
};
H.setAvatar = (conn, d) => {
  if (!allow(conn, "avatar", 1200, 20)) fail("Slow down a little and try again.");
  const user = cleanStr(String(d.username || "").toLowerCase(), 20);
  if (!/^[a-z0-9_]{3,20}$/.test(user)) fail("Invalid username.");
  const key = String(d.vaultKey || ""); if (key.length < 16) fail("Missing vault key.");
  const uidH = u2Hash(user), uid = hexOf(uidH), vk = util.sha256("if:vk:" + uid + ":" + key).subarray(0, 8);
  const ah = String(d.avatarHash || ""), url64 = safeUrl(d.url64), url128 = safeUrl(d.url128);
  if (!hashRe.test(ah)) fail("Avatar needs a content hash.");
  if (!url64 || !url128) fail("Avatar URLs must be Built-in upload URLs.");
  const ah16 = hexBytes(ah.slice(0, 32));
  let a = v2Avatar(ah16);
  if (!a) {
    const n = r16(V2_AT + V2_AVATARS);
    if (n >= MAX_A2) fail("The avatar registry is full.");
    a = a2Base(n); w16(V2_AT + V2_AVATARS, n + 1);
    w8(a + A2_FLAGS, 1);
    for (let k = 0; k < 16; k++) state[a + A2_HASH + k] = ah16[k];
    w32(a + A2_SEEN, now());
  }
  const ap = w2json({ hash: ah, url64, url128, bytes: Math.max(0, Math.floor(Number(d.bytes) || 0)), updated: now() });
  w32(a + A2_OFF, ap.off); w16(a + A2_LEN, ap.len); w32(a + A2_SEEN, now());
  let u = v2User(uidH);
  if (u) {
    if (!sameBytes(vk, u + U2_VK, 8)) fail("Wrong vault key for this username.");
  } else {
    const n = r16(V2_AT + V2_USERS);
    if (n >= MAX_U2) fail("The user registry is full.");
    u = u2Base(n); w16(V2_AT + V2_USERS, n + 1);
    w8(u + U2_FLAGS, 1);
    for (let k = 0; k < 8; k++) state[u + U2_UID + k] = uidH[k];
    for (let k = 0; k < 8; k++) state[u + U2_VK + k] = vk[k];
    w32(u + U2_CREATED, now());
  }
  for (let k = 0; k < 16; k++) state[u + U2_AHASH + k] = ah16[k];
  w32(u + U2_UPDATED, now()); w32(u + U2_SEEN, now());
  const up = w2json({ username: user, displayName: cleanStr(d.displayName || user, 40), avatarHash: ah });
  w32(u + U2_OFF, up.off); w16(u + U2_LEN, up.len);
  sweepAvatars(); bumpRev();
  return { userId: uid, avatarHash: ah };
};
H.avatar = (conn, d) => {
  const user = cleanStr(String(d.username || "").toLowerCase(), 20);
  const u = v2User(u2Hash(user));
  if (!u) return { avatar: null };
  const a = v2Avatar(new Uint8Array(state.subarray(u + U2_AHASH, u + U2_AHASH + 16)));
  return { avatar: a ? bundleJson(a) : null, userId: hexOf(new Uint8Array(state.subarray(u + U2_UID, u + U2_UID + 8))) };
};
function sanitizeVaultItem(it) {
  const ref = cleanStr(it && it.ref, 80);
  if (!ref) return null;
  const prog = it && it.progress && typeof it.progress === "object" ? it.progress : {};
  return {
    ref, kind: (it && (it.kind === "net" || it.kind === "book" || it.kind === "fanfic")) ? it.kind : "net",
    title: cleanStr(it && it.title, 90), author: cleanStr(it && it.author, 40),
    genre: cleanStr(it && it.genre, 40), coverThumb: safeUrl(it && it.coverThumb),
    coverThumbHash: hashRe.test(String(it && it.coverThumbHash || "")) ? String(it.coverThumbHash) : "",
    coverFull: safeUrl(it && it.coverFull), coverFullHash: hashRe.test(String(it && it.coverFullHash || "")) ? String(it.coverFullHash) : "",
    bundleUrl: safeUrl(it && it.bundleUrl), bundleHash: hashRe.test(String(it && it.bundleHash || "")) ? String(it.bundleHash) : "",
    chapters: Math.max(0, Math.floor(Number(it && it.chapters) || 0)),
    progress: { ch: Math.max(0, Math.floor(Number(prog.ch) || 0)), pct: Math.min(100, Math.max(0, Number(prog.pct) || 0)), at: Math.max(0, Math.floor(Number(prog.at) || 0)) },
    pinned: !!(it && it.pinned), updated: now(),
  };
}
H.vaultSync = (conn, d) => {
  if (!allow(conn, "vault", 60, 180)) fail("Too many syncs in a row.");
  const { uid, vh } = vaultAuth(d), opId = cleanStr(d.opId, 80);
  if (!opId) fail("Missing sync op id.");
  let vt = v2Vault(hexBytes(uid), vh);
  const oh = opHash(uid, opId), head = r16(V2_AT + V2_OPS);
  for (let k = 0; k < MAX_OP; k++) {
    const o = opBase((head - 1 - k + MAX_OP) % MAX_OP);
    if (sameBytes(oh, o + OP_HASH, 16)) return { rev: r32(o + OP_REV), deduped: true, vault: vaultJson(vt) };
  }
  if (!vt) {
    const n = r16(V2_AT + V2_VAULTS);
    if (n >= MAX_VT) fail("The cloud vault is full.");
    vt = vtBase(n); w16(V2_AT + V2_VAULTS, n + 1);
    w8(vt + VT_FLAGS, 1);
    const ub = hexBytes(uid); for (let k = 0; k < 8; k++) state[vt + VT_UID + k] = ub[k];
    for (let k = 0; k < 8; k++) state[vt + VT_VKEY + k] = vh[k];
    w32(vt + VT_REV, 1);
  }
  const j = vaultJson(vt), items = Array.isArray(j.items) ? j.items : [];
  const ops = Array.isArray(d.ops) ? d.ops.slice(0, 40) : [];
  for (const op of ops) {
    if (!op || typeof op !== "object") continue;
    const ref = cleanStr(op.ref, 80); if (!ref) continue;
    const at = items.findIndex(x => x && x.ref === ref);
    if (op.t === "save") {
      const clean = sanitizeVaultItem({ ...(op.item || {}), ref }); if (!clean) continue;
      if (at >= 0) items[at] = { ...items[at], ...clean }; else items.push(clean);
    } else if (op.t === "del") {
      if (at >= 0) items.splice(at, 1);
    } else if (op.t === "pin" && at >= 0) {
      items[at].pinned = !!op.on; items[at].updated = now();
    } else if (op.t === "prog" && at >= 0) {
      items[at].progress = { ch: Math.max(0, Math.floor(Number(op.ch) || 0)), pct: Math.min(100, Math.max(0, Number(op.pct) || 0)), at: now() };
      items[at].updated = now();
    }
  }
  const trimmed = items.slice(-200);
  const p = w2json({ items: trimmed });
  w32(vt + VT_OFF, p.off); w16(vt + VT_LEN, p.len);
  w16(vt + VT_SAVED, trimmed.length); w32(vt + VT_UPDATED, now());
  const rev = (r32(vt + VT_REV) + 1) >>> 0;
  w32(vt + VT_REV, rev);
  const o = opBase(head);
  for (let k = 0; k < 16; k++) state[o + OP_HASH + k] = oh[k];
  w32(o + OP_REV, rev); w32(o + OP_TS, now());
  w16(V2_AT + V2_OPS, (head + 1) % MAX_OP);
  saveCounts = null;
  bumpRev();
  return { rev, deduped: false, vault: { items: trimmed } };
};
H.vaultGet = (conn, d) => {
  const { uid, vh } = vaultAuth(d), vt = v2Vault(hexBytes(uid), vh);
  return { rev: vt ? r32(vt + VT_REV) : 0, vault: vaultJson(vt) };
};
H.cloudStats = () => ({ users: r16(V2_AT + V2_USERS), bundles: r16(V2_AT + V2_BUNDLES), vaults: r16(V2_AT + V2_VAULTS), avatars: r16(V2_AT + V2_AVATARS), rev: r32(V2_AT + V2_BROWSE_REV) });
H.gc = conn => { if (!conn.isDev) fail("unauthorized"); saveCounts = null; return { removed: sweepAvatars() }; };
setTickInterval(300000);
self.ontick = () => { sweepAvatars(); };

self.rpc = {};
for (const k of Object.keys(H)) {
  self.rpc[k] = function ({ conn }, data) {
    let d = {};
    try { d = typeof data === "string" ? (data ? JSON.parse(data) : {}) : (data ? JSON.parse(dec.decode(data)) : {}); } catch (e) { d = {}; }
    try {
      const res = H[k](conn, d || {}) || {};
      res.ok = true;
      return JSON.stringify(res);
    } catch (e) {
      return JSON.stringify({ ok: false, error: String((e && e.message) || e) });
    }
  };
}
self.onopen = () => {};
