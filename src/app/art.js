/* art.js — one picture for every card, real art first.
 *
 * Sources, in order of preference:
 *   1. REAL ART, fetched at build time and stored locally (src/assets/art/…):
 *        books/  – character illustrations from A Wiki of Ice and Fire page images (1,355 characters)
 *        tv/     – Game of Thrones cast stills in costume from the show wiki (47 of 53; the rest keep their photos)
 *        sigils/ – real coats of arms for 182 houses
 *        lands/  – real castle / region artwork for 143 places
 *        poster/ – the eight real season posters
 *      src/index/art.json maps each entity to its file; files shared by several entities (e.g. the Reach)
 *      are stored once.
 *   2. The entity's own photo when the record carries one (remaining TV cast photos, uploaded covers).
 *   3. A small AI-painted fallback pool for the few entities that have nothing anywhere on the web
 *      (779 minor characters, 262 houses, 84 places): 24 portraits, 12 banners, 8 landscapes,
 *      4 text-free covers, 4 motifs — hashed per entity, each file under 10 KB.
 *
 * Everything is emitted with width/height + loading="lazy" decoding="async", so cards never shift and
 * pictures are only fetched as they scroll near the viewport.
 */
import { esc, jget, D } from "./core.js";

const A = "src/assets/art/";
const POOLS = {
  // 24 painted head-and-shoulders portraits, 240 × 360 — fallback only
  portraits: { dir: "portraits/", ext: "webp", w: 240, h: 360, names: ["p01", "p02", "p03", "p04", "p05", "p06", "p07", "p08", "p09", "p10", "p11", "p12", "p13", "p14", "p15", "p16", "p17", "p18", "p19", "p20", "p21", "p22", "p23", "p24"] },
  // 12 heraldic banners, 384 × 256 — fallback only
  houses: { dir: "houses/", ext: "webp", w: 384, h: 256, names: ["wolf", "lion", "stag", "falcon", "rose", "kraken", "dragon", "sun", "bear", "tower", "weirwood", "trout"] },
  // 8 landscapes, 360 × 240 — fallback only (and for regions outside the book index)
  places: { dir: "places/", ext: "webp", w: 360, h: 240, names: ["winterfell", "kings-landing", "the-wall", "braavos", "dragonstone", "riverrun", "highgarden", "dothraki-sea"] },
  // 4 text-free covers for stories that have not uploaded one, 240 × 360
  covers: { dir: "covers/", ext: "webp", w: 240, h: 360, names: ["c1", "c2", "c3", "c4"] },
  // 4 still-life motifs for outline cards and story-bible rows, 192 × 192
  motifs: { dir: "motifs/", ext: "webp", w: 192, h: 192, names: ["plot", "event", "timeline", "notes"] },
};
/* Gender-aware fallback subsets so a female character never gets a bearded sellsword (and vice versa). */
const SUB = {
  f: { portraits: ["p01", "p04", "p06", "p09", "p11", "p15", "p18", "p21", "p23"] },
  m: { portraits: ["p02", "p03", "p05", "p07", "p08", "p10", "p12", "p13", "p14", "p16", "p17", "p19", "p20", "p22", "p24"] },
};
function genderKey(g) { const s = String(g || "").toLowerCase(); return s[0] === "f" ? "f" : s[0] === "m" ? "m" : ""; }

/* ---------- the real-art manifest ---------- */
let REAL = null;            // { c,h,p,s,tv = real files · f,hf = fallback pool picks with no near neighbours repeated }
let NAME2ID = null;         // lower-cased character / house name → id
const SIZES = { books: [220, 330], tv: [240, 360], sigils: [300, 200], lands: [360, 240], poster: [360, 540] };

/** Load the manifest once (called at boot, before the first view renders). Safe to call repeatedly. */
export async function initArt() {
  if (REAL) return REAL;
  const [a, idx] = await Promise.all([
    jget(D + "index/art.json").catch(() => ({})),
    jget(D + "index/search.json").catch(() => ({})),
  ]);
  REAL = { c: a.c || {}, h: a.h || {}, p: a.p || {}, s: a.s || {}, tv: a.tv || {}, f: a.f || {}, hf: a.hf || {} };
  NAME2ID = new Map();
  for (const c of idx.chars || []) NAME2ID.set(String(c.n || "").toLowerCase(), String(c.i));
  for (const h of idx.houses || []) NAME2ID.set("h|" + String(h.n || "").toLowerCase(), String(h.i));
  return REAL;
}
export const artReady = () => initArt();

function real(rel, kind) {
  const [w, h] = SIZES[kind] || [240, 360];
  return { src: A + rel, w, h, gif: false, real: true };
}

/** Every fallback file — used by the test suite to prove all of them resolve and to measure the budget. */
export function artCatalogue() {
  const out = [];
  for (const [pool, p] of Object.entries(POOLS)) for (const n of p.names) out.push({ pool, src: A + p.dir + n + "." + p.ext, w: p.w, h: p.h, gif: false });
  return out;
}

/** FNV-1a + murmur3 finaliser — stable across sessions and browsers. */
export function hashArt(str) {
  const s = String(str ?? "");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
  return h >>> 0;
}

function art(pool, name) {
  const p = POOLS[pool];
  return { src: A + p.dir + name + "." + p.ext, w: p.w, h: p.h, gif: false };
}
function pick(pool, key, gender) {
  const p = POOLS[pool];
  const g = genderKey(gender);
  const names = (g && SUB[g][pool]) || p.names;
  return art(pool, names[hashArt(pool + "|" + key) % names.length]);
}

/* TV-cast names that differ from the book spelling — the show's still is still the right face. */
const TV_ALIAS = {
  "Ned Stark": ["Eddard Stark"], "Rob Stark": ["Robb Stark"], "Jamie Lannister": ["Jaime Lannister"],
  "Viserys Targaryn": ["Viserys Targaryen"], "Ramsey Bolton": ["Ramsay Bolton"], "The Hound": ["Sandor Clegane"],
  "The High Sparrow": ["High Septon"], "Khal Drogo": ["Drogo"], "Daario": ["Daario Naharis"],
  "Gendry Baratheon": ["Gendry"], "Yara Greyjoy": ["Asha Greyjoy"], "Lord Bronn": ["Bronn"],
  "Talisa Stark": ["Talisa Maegyr", "Jeyne Westerling"], "Brandon Stark": ["Bran Stark"],
};

/** Map of lower-cased book character name → TV still, built once per view from tvCharacters(). */
export function tvArtMap(tv) {
  const m = new Map();
  for (const t of tv || []) {
    if (!t || !t.img) continue;
    const nm = t.name || [t.firstName, t.lastName].filter(Boolean).join(" ");
    if (!nm) continue;
    m.set(nm.toLowerCase(), t.img);
    for (const al of TV_ALIAS[nm] || []) m.set(al.toLowerCase(), t.img);
    if (t.firstName && t.lastName) m.set((t.firstName + " " + t.lastName).toLowerCase(), t.img);
  }
  return m;
}

/** Art for a book/TV character row (`{ i, n, g }` or a full record with `name`): book art → TV still → fallback pool. */
export function charArt(c, tvMap) {
  const name = c.n || c.name || (c.aliases || [])[0] || "?";
  const id = c.i != null ? c.i : c.id != null ? c.id : null;
  if (REAL && id != null) { const rel = REAL.c[String(id)]; if (rel) return real(rel, "books"); }
  const tv = tvMap && tvMap.get(String(name).toLowerCase());
  if (tv) return { src: tv, w: 240, h: 360, gif: false, photo: true };
  const g = c.g || c.gender;
  if (REAL && id != null && REAL.f[String(id)]) return art("portraits", REAL.f[String(id)]);
  return pick("portraits", (id != null ? id : "") + "|" + name, g);
}
/** Art for a name alone (story-bible rows, character tag results): look the name up in the index first. */
export function charArtByName(name, tvMap, gender) {
  const key = String(name || "").toLowerCase();
  const id = NAME2ID && NAME2ID.get(key);
  if (id && REAL.c[id]) return real(REAL.c[id], "books");
  const tv = tvMap && tvMap.get(key);
  if (tv) return { src: tv, w: 240, h: 360, gif: false, photo: true };
  return pick("portraits", String(name || "?"), gender);
}

/** Real coat of arms when the wiki has one, otherwise a painted banner. */
export function houseArt(h) {
  const id = h && h.id != null ? h.id : null;
  if (REAL && id != null && REAL.h[String(id)]) return real(REAL.h[String(id)], "sigils");
  if (REAL && h && h.name) { const hid = NAME2ID && NAME2ID.get("h|" + String(h.name).toLowerCase()); if (hid && REAL.h[hid]) return real(REAL.h[hid], "sigils"); }
  if (REAL && id != null && REAL.hf[String(id)]) return art("houses", REAL.hf[String(id)]);
  return pick("houses", (id != null ? id : "") + "|" + (h && h.name != null ? h.name : h || ""));
}
/** Real castle / region artwork when available, otherwise a painted landscape. */
export function placeArt(name) {
  const key = String(name || "?");
  if (REAL && REAL.p[key]) return real(REAL.p[key], "lands");
  return pick("places", key);
}
/** The season's real poster (falls back to a landscape if a poster ever goes missing). */
export function seasonArt(n) {
  const k = String(Number(n));
  if (REAL && REAL.s[k]) return real(REAL.s[k], "poster");
  return pick("places", "season|" + k);
}
export function coverArt(key) { return pick("covers", String(key || "untitled")); }
export function motifArt(kind) {
  const k = POOLS.motifs.names.includes(kind) ? kind : "plot";
  return art("motifs", k);
}

/** <img> for an art object: always sized, lazy + async (heroes pass eager). */
export function artImg(a, { alt = "", cls = "", eager = false, draggable = false } = {}) {
  if (!a || !a.src) return "";
  return `<img${cls ? ` class="${cls}"` : ""} src="${esc(a.src)}" alt="${esc(alt)}" width="${a.w}" height="${a.h}" loading="${eager ? "eager" : "lazy"}" decoding="async"${draggable ? "" : ` draggable="false"`}>`;
}
