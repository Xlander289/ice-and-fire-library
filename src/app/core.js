/* core.js — data layer, hash router, settings, tiny helpers. No dependencies. */

import { ICON } from "./ui.js";

export const D = "src/";

/* ---------- helpers ---------- */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
export const num = n => (typeof n === "number" ? n.toLocaleString("en-US") : n);
export const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const initials = s => String(s || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0] || "").join("").toUpperCase();
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const scrollTop = () => window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
export function debounce(fn, ms = 140) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function fold(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }

/* ---------- settings (localStorage) ---------- */
const LS = "icefire.library.v1";
let settings = {};
try { settings = JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch (e) { settings = {}; }
export const cfg = {
  get(k, d) { return settings[k] === undefined ? d : settings[k]; },
  set(k, v) {
    if (v === undefined) delete settings[k]; else settings[k] = v;
    try { localStorage.setItem(LS, JSON.stringify(settings)); } catch (e) { /* private mode / quota */ }
    subs.forEach(fn => { try { fn(k); } catch (e) { /* noop */ } });
  },
  all() { return { ...settings }; },
  replace(obj) {
    settings = { ...(obj || {}) };
    try { localStorage.setItem(LS, JSON.stringify(settings)); } catch (e) { /* noop */ }
    subs.forEach(fn => { try { fn("*"); } catch (e) { /* noop */ } });
  },
  onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
};
const subs = new Set();

/* ---------- appearance: theme, accent colour, density, motion ---------- */
export const ACCENTS = [
  { id: "gold", label: "Gold", sw: "#d9a745" },
  { id: "ember", label: "Ember", sw: "#e2794f" },
  { id: "ice", label: "Ice", sw: "#79b6d1" },
  { id: "sage", label: "Sage", sw: "#8fc17b" },
  { id: "rose", label: "Rose", sw: "#dd8fae" },
];
export const THEMES = [["dark", "Dark", "moon"], ["light", "Light", "sun"], ["system", "System", "monitor"]];
const APPEARANCE_KEYS = ["theme", "accent", "density", "reduceMotion"];

export function resolvedTheme() {
  const t = cfg.get("theme", "system");
  if (t === "light" || t === "dark") return t;
  return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}
export function applyAppearance() {
  const d = document.documentElement;
  d.dataset.theme = resolvedTheme();
  d.dataset.accent = cfg.get("accent", "gold");
  d.dataset.density = cfg.get("density", "comfortable");
  if (cfg.get("reduceMotion", false)) d.dataset.motion = "reduce"; else delete d.dataset.motion;
  paintThemeBtn();
}
export function initTheme() {
  applyAppearance();
  try {
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      const t = cfg.get("theme", "system");
      if (t !== "light" && t !== "dark") applyAppearance();
    });
  } catch (e) { /* old browser */ }
  cfg.onChange(k => { if (k === "*" || APPEARANCE_KEYS.includes(k)) applyAppearance(); });
}
export function setTheme(t) { cfg.set("theme", t === "system" ? undefined : t); }
export function toggleTheme() {
  const cur = document.documentElement.dataset.theme === "light" ? "light" : "dark";
  cfg.set("theme", cur === "light" ? "dark" : "light");
}
function paintThemeBtn() {
  const b = document.getElementById("themeBtn");
  if (!b) return;
  const light = document.documentElement.dataset.theme === "light";
  b.innerHTML = light ? ICON.moon : ICON.sun;
  const t = light ? "Switch to the dark theme" : "Switch to the light theme";
  b.title = t; b.setAttribute("aria-label", t);
}

/* ---------- reader typography (used by the reader and its live preview) ---------- */
export const READER = {
  fs: () => clamp(Number(cfg.get("reader.fs", 19)) || 19, 15, 28),
  lh: () => Number(cfg.get("reader.lh", 1.75)) || 1.75,
  font: () => cfg.get("reader.font", "serif") === "sans" ? "sans" : "serif",
};
export function applyReaderPrefs(el) {
  if (!el) return;
  el.style.setProperty("--rfs", READER.fs() + "px");
  el.style.setProperty("--rlh", String(READER.lh()));
  el.classList.toggle("sans", READER.font() === "sans");
}

/* ---------- fetch cache ---------- */
const cache = new Map();
export const jget = (path) => {
  if (!path) return Promise.resolve(null);
  if (cache.has(path)) return cache.get(path);
  const p = fetch(path).then(r => { if (!r.ok) throw new Error("HTTP " + r.status + " — " + path); return r.json(); });
  p.catch(() => cache.delete(path));
  cache.set(path, p);
  return p;
};
export const jopt = async (path) => { try { return await jget(path); } catch (e) { return null; } };
let _libP = null;
/* library.json + availability: a canon volume carries `read` (its reader id) when a readable copy of its text
   ships with the library (src/books/index.json lists a book for the same folder) — this one comparison is what
   the automated "available" tag, the green glow and the Read buttons are built on. */
export const lib = () => (_libP ||= (async () => {
  const [L, ix] = await Promise.all([jget(D + "library.json"), jget(D + "books/index.json").catch(() => null)]);
  const byFolder = new Map(((ix && ix.books) || []).map(b => [b.folder, b]));
  for (const g of ["mainSeries", "prequels", "companions"]) {
    for (const v of ((L && L.asoiaf && L.asoiaf[g]) || [])) {
      const r = byFolder.get(v.folder);
      if (r) { v.read = r.id; v.readChapters = r.chapters || 0; v.readWords = r.words || 0; }
    }
  }
  return L;
})());
export const searchIndex = () => jget(D + "index/search.json");

export async function bookData(folder) {
  const base = D + folder + "/";
  const [book, chapters, chars, houses] = await Promise.all([
    jopt(base + "book.json"), jopt(base + "chapters/chapters.json"),
    jopt(base + "characters/characters.json"), jopt(base + "houses/houses.json"),
  ]);
  return {
    book, chapters: (chapters && chapters.chapters) || [], chars: (chars && chars.characters) || [],
    houses: (houses && houses.houses) || [], chapterMeta: chapters || null,
  };
}
export const seasonData = n => jget(D + `Game_of_Thrones/Seasons/Season_${n}/season.json`);
export const tvCharacters = () => jget(D + "Game_of_Thrones/characters/characters.json").then(d => d.characters || []);
export const bookCharacters = () => jget(D + "ASOIAF/characters/characters.json").then(d => d.characters || []);
export const bookHouses = () => jget(D + "ASOIAF/houses/houses.json").then(d => d.houses || []);
export const tvHouses = () => jopt(D + "Game_of_Thrones/houses/houses.json").then(d => (d && d.houses) || []);
export const placesData = () => jopt(D + "ASOIAF/places/places.json");
export const tvPlacesData = () => jopt(D + "Game_of_Thrones/places/places.json");
export const sourcesData = () => jopt(D + "ASOIAF/sources/SOURCES.json");

/* ---------- router ---------- */
export const route = { segs: [], hash: "#/", query: new URLSearchParams() };
let onRoute = () => {};
export function navigate(hash, { replace = false } = {}) {
  if (location.hash === hash) { onRoute(); return; }
  if (replace) history.replaceState(null, "", hash); else location.hash = hash;
  if (replace) { parse(); onRoute(); }
}
export function parse() {
  const h = location.hash || "";
  if (h && !h.startsWith("#/")) { // e.g. the editor's own "#edit" fragment
    route.segs = []; route.query = new URLSearchParams(); route.hash = "#/"; return;
  }
  const raw = h.replace(/^#\/?/, "");
  const [pathPart, queryPart] = raw.split("?");
  route.segs = pathPart ? pathPart.split("/").filter(Boolean).map(decodeURIComponent) : [];
  route.query = new URLSearchParams(queryPart || "");
  route.hash = location.hash || "#/";
}
export function startRouter(handler) {
  onRoute = handler;
  addEventListener("hashchange", () => { parse(); onRoute(); });
  parse();
  onRoute();
}
export const href = (...segs) => "#/" + segs.filter(s => s !== undefined && s !== null && s !== "").map(encodeURIComponent).join("/");

/* ---------- toast ---------- */
export function toast(msg, isErr = false) {
  const c = document.getElementById("toasts");
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : "");
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .3s"; setTimeout(() => el.remove(), 320); }, isErr ? 4200 : 2400);
}
