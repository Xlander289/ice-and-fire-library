/* tags.js — the library's tag system.
   - Derived tags come from the data itself (book group, episode season, character house / culture / POV,
     house region, place region and holders, shelf status).
   - Personal tags are kept per item in IndexedDB key-value store (folder `icefireTags`, key `i:<itemKey>`).
   - attachTokenField() is the shared writing box: pills live inside the box, a comma turns what you typed
     into a pill, `#` makes it a tag pill, a word that matches a known tag becomes a tag pill automatically.
   - buildFilterBar() is the search bar used by every listing: token field + a `#` button that opens the
     tag drawer (the full tag cloud stays collapsed behind the icon).
   - tagRow() / openTagEditor() show and edit the tags of a single item. */
import { esc, $, $$, fold, href, lib, searchIndex, seasonData, placesData, route, parse, toast, clamp } from "./core.js";
import { ICON } from "./ui.js";
import { listBooks, booksStamp } from "./books-store.js";
import { fanficTagList } from "./fanfic-tags.js";

/* ---------- normalising ---------- */
export const TAG_MAX = 40;
export function normTag(s) {
  return String(s == null ? "" : s).toLowerCase().replace(/^#+/, "").replace(/[,\u0000-\u001f]+/g, " ").replace(/[#]+/g, " ").replace(/\s+/g, " ").trim().slice(0, TAG_MAX);
}
export const parseTags = str => String(str || "").split(",").map(normTag).filter(Boolean);
const textNorm = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim().toLowerCase().slice(0, 64);
export const stripThe = s => String(s || "").trim().replace(/^the\s+/i, "").toLowerCase();
const houseWord = h => { const n = String(h || "").replace(/^house\s+/i, "").trim().split(/\s+/)[0]; return n && n.toLowerCase() !== "of" ? n.toLowerCase() : ""; };

/* ---------- personal tags (IndexedDB key-value store) ---------- */
let userMap = null;            // Map key -> [tag]
let loadP = null;
let userStamp = 0;
const vocabCache = new Map();
const kvFolder = () => { try { return window.root.kv.icefireTags; } catch (e) { return null; } };
function fire(key) { try { window.dispatchEvent(new CustomEvent("tagschange", { detail: { key } })); } catch (e) { /* noop */ } }
export function loadUserTags(force = false) {
  if (userMap && !force) return Promise.resolve(userMap);
  if (loadP && !force) return loadP;
  loadP = (async () => {
    const map = new Map();
    try {
      const f = kvFolder();
      if (f) {
        for (const k of await f.keys()) {
          if (!String(k).startsWith("i:")) continue;
          const v = await f.get(k);
          if (Array.isArray(v) && v.length) map.set(String(k).slice(2), [...new Set(v.map(normTag).filter(Boolean))]);
        }
      }
    } catch (e) { /* storage unavailable — personal tags still work for this visit */ }
    userMap = map;
    fire("*");
    return map;
  })();
  return loadP;
}
export function userTags(key) { return (userMap && userMap.get(key)) || []; }
export function setUserTags(key, tags) {
  const clean = [...new Set((tags || []).map(normTag).filter(Boolean))];
  if (!userMap) userMap = new Map();
  if (clean.length) userMap.set(key, clean); else userMap.delete(key);
  userStamp++; vocabCache.clear();
  const f = kvFolder();
  if (f) { try { (clean.length ? f.set("i:" + key, clean) : f.delete("i:" + key)).catch(() => {}); } catch (e) { /* noop */ } }
  fire(key);
  return clean;
}
export function userTagStats() {
  const m = new Map();
  if (userMap) for (const tags of userMap.values()) for (const t of tags) m.set(t, (m.get(t) || 0) + 1);
  return [...m.entries()].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
}

/* ---------- derived tags ---------- */
const BOOK_HINTS = [
  [/knight of the seven kingdoms/i, ["tales", "dunk & egg", "prequel"]],
  [/fire\s*(&|and)\s*blood/i, ["history", "targaryen", "prequel"]],
  [/world of ice/i, ["history", "worldbook", "companion"]],
  [/rise of the dragon/i, ["history", "targaryen", "companion"]],
];
export function keyOf(kind, item) {
  switch (kind) {
    case "book": return "book:" + (item.folder || item.id || "");
    case "fanfic": return "ebook:" + item.id;
    case "ebook": return "ebook:" + item.id;
    case "episode": return "ep:" + item.season + ":" + item.episode;
    case "character": return "char:" + (item.i != null ? item.i : item.id);
    case "house": return "house:" + (item.i != null ? item.i : item.id);
    case "place": return "place:" + (item.n || item.place || "");
  }
  return kind + ":?";
}
export function derivedTags(kind, item) {
  const out = [];
  if (!item) return out;
  if (kind === "fanfic") return derivedTags("ebook", item);   // a fanfic is a shelf item: same derived AO3 tags, stored under the reader key
  if (kind === "book") {
    out.push("asoiaf");
    if (item.volume) out.push("main series", "adapted", "vol " + item.volume);
    // automated availability: the volume's full text ships with the library (see core.js lib())
    if (item.read) out.push("available", "cloud");
    const title = item.title || item.name || "";
    for (const [re, tags] of BOOK_HINTS) if (re.test(title)) out.push(...tags);
  } else if (kind === "ebook") {
    // a copy in the reader store: built in (ships with the library), imported (uploaded here) or written here
    if (item.builtIn) { out.push("novel", "asoiaf"); }
    // fanfictions are not "available" library copies: they carry their AO3-style tags instead —
    // fandoms, "crossover" (two or more fandoms) and the adult-content tags ("nsfw", "explicit", "mature")
    else if (item.kind === "fanfic") {
      out.push("fanfic", "written", ...fanficTagList(item));
      // the author's own free tags are tags of the work too (AO3): normalised, deduped by the Set below
      const free = Array.isArray(item.tags) ? item.tags : String(item.tags || "").split(",");
      for (const t of free) { const n = normTag(t); if (n) out.push(n); }
      if (item.status) out.push(String(item.status).toLowerCase());
    }
    else { out.push("novel", "imported", "available"); }
    const pct = Number(item.lastPct) || 0;
    if (item.lastAt && pct >= 0.995) out.push("finished");
    else if (item.lastAt) out.push("reading");
    else out.push("unread");
  } else if (kind === "episode") {
    out.push("season " + item.season);
    if (Number(item.episode) === 1) out.push("premiere");
    if (item._finale) out.push("finale");
  } else if (kind === "character") {
    if ((item.pov || item.povBooks || []).length) out.push("pov");
    const g = String(item.g || item.gender || "").toLowerCase();
    if (g === "female" || g === "male") out.push(g);
    const cult = stripThe(item.c || item.culture || "");
    if (cult && cult !== "unknown") out.push(cult);
    for (const h of (item.h || item.allegianceNames || []).slice(0, 3)) { const w = houseWord(h); if (w) out.push(w); }
  } else if (kind === "house") {
    const r = stripThe(item.r || item.region || "");
    if (r && r !== "none") out.push(r);
  } else if (kind === "place") {
    const r = stripThe(item.r || item.region || "");
    if (r && r !== "none") out.push(r);
    for (const h of (item.hous || item.houses || []).slice(0, 2)) { const w = houseWord(h); if (w) out.push(w); }
  }
  return [...new Set(out.filter(Boolean))];
}
export function tagsOf(kind, item) { return [...new Set([...derivedTags(kind, item), ...userTags(keyOf(kind, item))])]; }

/* ---------- data helpers ---------- */
let epCache = null;
export async function allEpisodes() {
  if (epCache) return epCache;
  const seasons = [1, 2, 3, 4, 5, 6, 7, 8];
  const data = await Promise.all(seasons.map(n => seasonData(n).catch(() => null)));
  epCache = data.filter(Boolean).flatMap(s => {
    const eps = s.episodes || [];
    return eps.map((e, i) => ({ ...e, season: e.season || s.season, _finale: i === eps.length - 1 }));
  });
  return epCache;
}
/* ---------- vocabulary: [{ tag, n, kinds }] for a scope ---------- */
const VOCAB_KINDS = ["book", "fanfic", "ebook", "episode", "character", "house", "place"];
export async function vocabulary(scope = "all") {
  await loadUserTags();
  const kindsWanted = Array.isArray(scope) ? scope : (scope === "all" ? VOCAB_KINDS : [scope]);
  const ck = kindsWanted.join("+") + "@" + userStamp + "#" + booksStamp();
  if (vocabCache.has(ck)) return vocabCache.get(ck);
  const kinds = kindsWanted;
  const counts = new Map();
  const add = (kind, item) => { for (const t of tagsOf(kind, item)) { let c = counts.get(t); if (!c) { c = { tag: t, n: 0, kinds: {} }; counts.set(t, c); } c.n++; c.kinds[kind] = (c.kinds[kind] || 0) + 1; } };
  if (kinds.includes("book")) { const L = await lib(); for (const b of [...L.asoiaf.mainSeries, ...L.asoiaf.prequels, ...L.asoiaf.companions]) add("book", b); }
  if (kinds.includes("ebook") || kinds.includes("fanfic")) {
    let books = []; try { books = await listBooks(); } catch (e) { /* storage unavailable */ }
    for (const b of books) {
      if (b.kind === "fanfic") { if (kinds.includes("fanfic")) add("fanfic", b); }
      else if (kinds.includes("ebook")) add("ebook", b);
    }
  }
  if (kinds.includes("episode")) { for (const e of await allEpisodes()) add("episode", e); }
  if (kinds.includes("character")) { const ix = await searchIndex(); for (const c of ix.chars || []) add("character", c); }
  if (kinds.includes("house")) { const ix = await searchIndex(); for (const h of ix.houses || []) add("house", h); }
  if (kinds.includes("place")) { const pd = await placesData().catch(() => null); for (const s of (pd && pd.bookSeats) || []) add("place", s); }
  const list = [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
  vocabCache.set(ck, list);
  return list;
}
export function suggestFrom(list, q) {
  q = normTag(q);
  if (!q) return (list || []).slice(0, 8);
  const starts = [], has = [];
  for (const v of list || []) { if (v.tag.startsWith(q)) { starts.push(v); if (starts.length >= 8) break; } else if (v.tag.includes(q) && has.length < 8) has.push(v); }
  return [...starts, ...has].slice(0, 8);
}

/* ---------- token state ---------- */
export function tokensFromQuery(query) {
  if (!query) return [];
  return [
    ...parseTags(query.get("t") || "").map(v => ({ type: "tag", value: v })),
    ...parseTags(query.get("q") || "").map(v => ({ type: "text", value: v })),
  ];
}
export function queryFromTokens(tokens) {
  const t = [], q = [];
  for (const x of tokens || []) (x.type === "tag" ? t : q).push(x.value);
  const p = new URLSearchParams();
  if (t.length) p.set("t", t.join(","));
  if (q.length) p.set("q", q.join(","));
  const s = p.toString();
  return s ? "?" + s : "";
}
/* keep the address bar in step with the pills (refresh / share brings the same filter back) */
export function writeQuery(tokens, base) {
  const path = base || (location.hash.split("?")[0] || "#/");
  try { history.replaceState(null, "", path + queryFromTokens(tokens)); } catch (e) { /* noop */ }
  try { parse(); } catch (e) { /* noop */ }
}
export function filterState(tokens, tail) {
  const tags = [], texts = [];
  for (const x of tokens || []) (x.type === "tag" ? tags : texts).push(x.value);
  const t = textNorm(tail);
  if (t) texts.push(t);
  return { tags, texts };
}
export function matchItem(state, tags, hay) {
  if (state.tags.length) { for (const t of state.tags) if (!tags.includes(t)) return false; }
  if (state.texts.length) {
    const h = fold(hay);
    for (const t of state.texts) if (!h.includes(fold(t))) return false;
  }
  return true;
}
export const prettyTokens = tokens => tokens.map(t => t.type === "tag" ? "#" + t.value : "“" + t.value + "”").join(" ");

/* ---------- token field ---------- */
let tfSeq = 0;
/**
 * Wires a `.tfield` element: pills render inside the box, a comma commits everything typed so far,
 * blur / Enter commits the rest, Backspace on an empty box removes the last pill.
 * opts: { tokens, placeholder, tagSet, suggest(query) -> [{tag,n}], onChange(tokens), onQuery(tail),
 *         onEnter(), commitOnBlur = true, icon }
 */
export function attachTokenField(rootEl, opts = {}) {
  if (!rootEl) return null;
  const pillsEl = rootEl.querySelector("[data-pills]");
  const input = rootEl.querySelector("input.tinput") || rootEl.querySelector("input");
  const sugEl = rootEl.querySelector("[data-sug]");
  const hasSug = typeof opts.suggest === "function" && !!sugEl;
  let tokens = (opts.tokens || []).map(t => t && t.type === "tag" ? { type: "tag", value: normTag(t.value) } : t && t.value ? { type: "text", value: textNorm(t.value) } : null).filter(t => t && t.value);
  let sugItems = [], sugIdx = -1, sugOpen = false;
  const id = rootEl.id || ("tf" + (++tfSeq));
  rootEl.id = id;
  const knownTag = t => !!(opts.tagSet && opts.tagSet.has(t));
  const list = () => tokens.map(t => ({ type: t.type, value: t.value }));
  const emit = () => { opts.onChange && opts.onChange(list()); };

  function addSeg(raw) {
    const s = String(raw == null ? "" : raw).trim();
    if (!s) return false;
    const explicit = s.startsWith("#");
    const tag = normTag(s);
    const asTag = !!tag && (opts.forceTags || explicit || knownTag(tag));
    const value = asTag ? tag : textNorm(s);
    if (!value) return false;
    const type = asTag ? "tag" : "text";
    if (tokens.some(x => x.type === type && x.value === value)) return false;
    tokens.push({ type, value });
    return true;
  }
  function paint() {
    if (pillsEl) pillsEl.innerHTML = tokens.map((t, i) =>
      // NB: the remove button carries data-px (not data-x) — sheets wire their close buttons through [data-x],
      // so a data-x here would close the whole sheet when a pill's × is clicked
      `<span class="tpill ${t.type}" data-i="${i}"><span class="tpill-t">${t.type === "tag" ? `<i>#</i>` : ""}${esc(t.value)}</span><button type="button" class="tpx" data-px="${i}" tabindex="-1" aria-label="Remove ${esc(t.value)}">${ICON.close}</button></span>`).join("");
    input.placeholder = tokens.length ? "" : (opts.placeholder || "");
    rootEl.classList.toggle("has-pills", tokens.length > 0);
    paintSug();
  }
  function closeSug() { sugOpen = false; sugIdx = -1; sugItems = []; if (sugEl) { sugEl.hidden = true; sugEl.innerHTML = ""; } }
  function paintSugActive() { if (sugEl) $$("[data-sug]", sugEl).forEach((b, i) => b.classList.toggle("sel", i === sugIdx)); }
  function paintSug() {
    if (!hasSug) return;
    const q = textNorm(input.value).replace(/^#+/, "");
    let items = [];
    try { items = opts.suggest(q) || []; } catch (e) { items = []; }
    items = items.filter(it => it && it.tag && !tokens.some(t => t.type === "tag" && t.value === it.tag)).slice(0, 8);
    const fresh = q && !knownTag(normTag(q)) && normTag(q) ? { tag: normTag(q), n: "", fresh: true } : null;
    if (!items.length && !fresh) { closeSug(); return; }
    if (!q && !opts.sugEmpty) { closeSug(); return; }
    sugItems = fresh ? items.concat(fresh) : items;
    if (!sugItems.length) { closeSug(); return; }
    sugIdx = -1; sugOpen = true;
    sugEl.hidden = false;
    sugEl.innerHTML = sugItems.map((it, i) => `<button type="button" class="tsug${it.fresh ? " new" : ""}" data-sug="${i}" tabindex="-1"><span>${it.fresh ? "New tag: " : ""}#${esc(it.tag)}</span><b>${it.fresh ? "" : (it.n ? it.n : "")}</b></button>`).join("");
  }
  function pickSug(i) {
    const it = sugItems[i];
    if (!it) return;
    input.value = "";
    if (it.fresh) { if (normTag(it.tag)) tokens.push({ type: "tag", value: normTag(it.tag) }); }
    else addSeg("#" + it.tag);
    closeSug(); paint(); emit(); input.focus();
  }
  function removeAt(i) { if (i < 0 || i >= tokens.length) return; tokens.splice(i, 1); paint(); emit(); input.focus(); }
  function commitInput() {
    const v = input.value;
    if (!v.trim()) { closeSug(); paintSug(); return false; }
    const changed = addSeg(v);
    input.value = "";
    closeSug();
    if (changed) { paint(); emit(); } else paint();
    return changed;
  }

  input.addEventListener("input", () => {
    const v = input.value;
    if (v.includes(",")) {
      const parts = v.split(",");
      const tail = parts.pop();
      let changed = false;
      for (const p of parts) changed = addSeg(p) || changed;
      input.value = tail.replace(/^\s+/, "");
      if (changed) { paint(); emit(); }
    }
    paintSug();
    opts.onQuery && opts.onQuery(input.value);
  });
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" && sugOpen) { e.preventDefault(); sugIdx = Math.min(sugIdx + 1, sugItems.length - 1); paintSugActive(); return; }
    if (e.key === "ArrowUp" && sugOpen) { e.preventDefault(); sugIdx = Math.max(sugIdx - 1, -1); paintSugActive(); return; }
    if (e.key === "Tab" && sugOpen && sugItems[sugIdx >= 0 ? sugIdx : 0]) { e.preventDefault(); pickSug(sugIdx >= 0 ? sugIdx : 0); return; }
    if (e.key === "Enter" && sugOpen && sugIdx >= 0 && sugItems[sugIdx]) { e.preventDefault(); pickSug(sugIdx); return; }
    if (e.key === "Enter") { e.preventDefault(); commitInput(); opts.onEnter && opts.onEnter(); return; }
    if (e.key === "Backspace" && !input.value && tokens.length) { e.preventDefault(); removeAt(tokens.length - 1); return; }
    if (e.key === "ArrowLeft" && !input.value && !sugOpen && tokens.length && pillsEl) {
      // step back into the pills: their × buttons become reachable without a pointer
      const btns = $$(".tpx", pillsEl);
      if (btns.length) { e.preventDefault(); btns[btns.length - 1].focus(); }
      return;
    }
    if (e.key === "Escape" && sugOpen) { e.stopPropagation(); closeSug(); }
  });
  input.addEventListener("blur", () => {
    setTimeout(() => {
      if (!document.body.contains(input)) return;
      closeSug();
      if (opts.commitOnBlur !== false) commitInput(); else paintSug();
    }, 110);
  });
  if (pillsEl) pillsEl.addEventListener("click", e => {
    const b = e.target.closest("[data-px]");
    if (!b) return;
    e.preventDefault();
    removeAt(Number(b.dataset.px));
  });
  if (pillsEl) pillsEl.addEventListener("keydown", e => {
    const b = e.target.closest && e.target.closest(".tpx");
    if (!b) return;
    const btns = $$(".tpx", pillsEl), i = btns.indexOf(b);
    if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); btns[i - 1].focus(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); if (i < btns.length - 1) btns[i + 1].focus(); else input.focus(); }
    else if (e.key === "Delete" || e.key === "Backspace" || e.key === " ") { e.preventDefault(); removeAt(Number(b.dataset.px)); }
    else if (e.key === "Escape") { e.stopPropagation(); input.focus(); }
  });
  if (sugEl) sugEl.addEventListener("mousedown", e => {
    const b = e.target.closest("[data-sug]");
    if (!b) return;
    e.preventDefault();
    pickSug(Number(b.dataset.sug));
  });
  rootEl.addEventListener("mousedown", e => {
    if (e.target === rootEl || e.target === pillsEl || (e.target.classList && e.target.classList.contains("tpill-t"))) { e.preventDefault(); input.focus(); }
  });
  rootEl.addEventListener("click", e => { if (e.target === rootEl || e.target.closest(".tfi")) input.focus(); });

  paint();
  return {
    el: rootEl, input, list,
    tail: () => input.value,
    tokens: list,
    state: () => filterState(list(), input.value),
    set(next) { tokens = (next || []).map(t => ({ type: t.type === "tag" ? "tag" : "text", value: t.type === "tag" ? normTag(t.value) : textNorm(t.value) })).filter(t => t.value); input.value = ""; paint(); emit(); },
    add(token) { if (token && token.type === "tag") { if (normTag(token.value) && !tokens.some(t => t.type === "tag" && t.value === normTag(token.value))) { tokens.push({ type: "tag", value: normTag(token.value) }); paint(); emit(); } } else if (addSeg(token && token.value)) { paint(); emit(); } },
    toggleTag(tag) {
      tag = normTag(tag); if (!tag) return;
      const i = tokens.findIndex(t => t.type === "tag" && t.value === tag);
      if (i >= 0) tokens.splice(i, 1); else tokens.push({ type: "tag", value: tag });
      paint(); emit();
    },
    clear() { tokens = []; input.value = ""; paint(); emit(); },
    focus() { input.focus(); },
    commit: commitInput,
    sugOpen: () => sugOpen,
  };
}

/* ---------- filter bar for listing pages (token field + collapsed tag drawer) ---------- */
/* ---------- tag boxes inside forms (story tags, new project, …) ----------
   Same box, same pills as the filter bar: a comma (or Enter, or leaving the box) turns whatever
   you typed into a pill that sits inside the field, and a pasted "a, b, c" arrives as three pills. */
export function tagFieldHtml(opts = {}) {
  const id = opts.id ? ` id="${esc(opts.id)}"` : "";
  const attrs = opts.attrs ? " " + opts.attrs : "";
  return `<div class="tfield tf-tags" data-tfield>
      <span class="tfi" aria-hidden="true">${ICON.hash}</span>
      <span class="tpills" data-pills></span>
      <input class="tinput"${id}${attrs} type="text" placeholder="${esc(opts.placeholder || "Type a tag…")}" autocomplete="off" spellcheck="false" aria-label="${esc(opts.label || "Tags")}">
      <div class="tsugs" data-sug hidden></div>
    </div>`;
}
/* the suggestion list is the whole library's tag vocabulary, fetched the first time a tag box gets focus */
let formVocab = null;
function formSuggestVocab() {
  const grab = () => vocabulary("all").then(v => { formVocab = v; }).catch(() => { /* vocabulary is optional */ });
  if (!formVocab) attachFormVocabListener();
  return formVocab || [];
}
let formVocabListening = false;
function attachFormVocabListener() {
  if (formVocabListening) return;
  formVocabListening = true;
  window.addEventListener("tagschange", () => { formVocab = null; vocabulary("all").then(v => { formVocab = v; }).catch(() => { /* noop */ }); });
}
export function attachTagField(target, opts = {}) {
  const rootEl = target && target.closest ? (target.dataset && target.dataset.tfield !== undefined ? target : target.closest("[data-tfield]")) : null;
  if (!rootEl) return null;
  const seed = opts.tags || (opts.value ? parseTags(opts.value) : []);
  const rawIn = rootEl.querySelector("input");
  // an empty box keeps the hint that was written into the markup; it only clears while pills are in the box
  const ph = opts.placeholder || (rawIn && rawIn.getAttribute("placeholder")) || "Type a tag…";
  attachFormVocabListener();
  /* the first focus or keystroke starts the vocabulary fetch; when it lands the open list repaints itself */
  const warmVocab = () => { if (formVocab) return; vocabulary("all").then(v => {
    formVocab = v;
    if (rawIn && rawIn.value.trim() && document.activeElement === rawIn) rawIn.dispatchEvent(new Event("input", { bubbles: true }));
  }).catch(() => { /* vocabulary is optional */ }); };
  const custom = typeof opts.suggest === "function" ? opts.suggest : null;
  if (rawIn && !custom) { rawIn.addEventListener("focus", warmVocab); rawIn.addEventListener("keydown", warmVocab); }
  const field = attachTokenField(rootEl, {
    tokens: seed.map(v => ({ type: "tag", value: v })), forceTags: true,
    placeholder: ph, onChange: opts.onChange,
    suggest: custom ? q => custom(q) : q => { warmVocab(); return suggestFrom(formSuggestVocab(), q); },
  });
  const commit = () => { try { field.commit(); } catch (e) { /* noop */ } };
  const list = () => field.list().filter(t => t.type === "tag").map(t => t.value);
  return {
    field, el: rootEl, input: field.input, tokens: field.list, commit, list,
    /* whatever is still half-typed counts as a tag, so nothing is lost when a sheet's Save is clicked */
    value() { commit(); return list().join(", "); },
    set(tags) { field.set((tags || []).map(v => ({ type: "tag", value: v }))); },
    clear() { field.set([]); },
    focus() { field.focus(); },
  };
}

export async function buildFilterBar(host, opts = {}) {
  if (!host) return null;
  const scope = opts.scope || "all";
  const vocab = await vocabulary(scope);
  const tagSet = new Set(vocab.map(v => v.tag));
  const tokens0 = opts.tokens || tokensFromQuery(route.query);
  const id = "td" + (++tfSeq);
  host.innerHTML = `
    <div class="searchbar tagbar">
      <div class="tfield search" data-tfield>
        <span class="tfi">${ICON.search}</span>
        <span class="tpills" data-pills></span>
        <input class="tinput" type="text" placeholder="${esc(opts.placeholder || "Search — #tag or a word…")}" autocomplete="off" spellcheck="false" aria-label="${esc(opts.placeholder || "Search")}">
        <div class="tsugs" data-sug hidden></div>
      </div>
      <button class="iconbtn tagtoggle" type="button" title="Browse tags" aria-label="Browse tags" aria-expanded="false" aria-controls="${id}">${ICON.hash}<span class="tbadge" hidden></span></button>
    </div>
    <div class="tagdrawer" id="${id}" hidden>
      <div class="tagdrawer-top"><b>${ICON.tag} Tags</b><span class="grow"></span><button class="btn sm ghost tagclear" type="button" hidden>Clear</button><a class="btn sm ghost" href="${href("tags")}">All tags ${ICON.chevron}</a></div>
      <div class="tagcloud" data-cloud></div>
    </div>`;
  const btn = host.querySelector(".tagtoggle"), drawer = host.querySelector(".tagdrawer"), cloud = host.querySelector("[data-cloud]"), badge = host.querySelector(".tbadge"), clearBtn = host.querySelector(".tagclear");
  const field = attachTokenField(host.querySelector("[data-tfield]"), {
    tokens: tokens0, tagSet, placeholder: opts.placeholder,
    suggest: q => suggestFrom(vocab, q),
    onChange: () => { paintCloud(); writeQuery(field.list(), opts.qBase); opts.onChange && opts.onChange(); },
    onQuery: opts.onQuery !== undefined ? opts.onQuery : (() => { paintCloud(); opts.onChange && opts.onChange(); }),
    commitOnBlur: true,
  });
  function paintCloud() {
    const active = field.list().filter(t => t.type === "tag").map(t => t.value);
    const act = new Set(active);
    const rest = vocab.filter(v => !act.has(v.tag));
    const show = [...active.map(t => { const v = vocab.find(x => x.tag === t); return { tag: t, n: v ? v.n : "" }; }), ...rest].slice(0, opts.cloudSize || 44);
    cloud.innerHTML = show.map((v, i) => `<button type="button" class="tgchip${act.has(v.tag) ? " on" : ""}" data-tag="${esc(v.tag)}" aria-pressed="${act.has(v.tag)}" style="--i:${Math.min(i, 16)}">#${esc(v.tag)}${v.n !== "" ? `<b>${v.n}</b>` : ""}</button>`).join("")
      || `<p class="small" style="margin:0">No tags yet.</p>`;
    badge.hidden = !active.length; badge.textContent = active.length || "";
    clearBtn.hidden = !field.list().length;
  }
  /* a tag added/removed anywhere (detail row, shelf card, reader) must show up in this cloud */
  const onTags = async () => {
    if (!document.body.contains(host)) { window.removeEventListener("tagschange", onTags); return; }
    try {
      const v = await vocabulary(scope);
      vocab.length = 0; for (const x of v) vocab.push(x);
      tagSet.clear(); for (const x of v) tagSet.add(x.tag);
    } catch (e) { /* keep the old vocabulary */ }
    paintCloud();
  };
  window.addEventListener("tagschange", onTags);
  cloud.addEventListener("click", e => { const b = e.target.closest("[data-tag]"); if (b) field.toggleTag(b.dataset.tag); });
  clearBtn.addEventListener("click", () => field.clear());
  btn.addEventListener("click", e => {
    const open = drawer.hidden;
    drawer.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    btn.classList.toggle("on", open);
    if (open) {
      paintCloud();
      // opened from the keyboard: carry focus into the cloud so the arrows work straight away
      if (e && e.detail === 0) { const first = drawer.querySelector(".tagcloud .tgchip"); if (first) first.focus(); }
    }
  });
  drawer.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    e.stopPropagation(); e.preventDefault();
    drawer.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    btn.classList.remove("on");
    btn.focus();
  });
  paintCloud();
  return { field, tokens: field.list, state: () => field.state(), clear: () => field.clear(), el: host, vocab };
}

/* ---------- tag row + editor popover ---------- */
export function tagRow(host, kind, item, opts = {}) {
  if (!host) return () => {};
  const key = keyOf(kind, item);
  const draw = () => {
    if (!document.body.contains(host)) { window.removeEventListener("tagschange", onT); return; }
    const mine = userTags(key);
    const derived = opts.derived === false ? [] : derivedTags(kind, item);
    const seen = new Set(mine);
    const others = derived.filter(t => !seen.has(t));
    host.classList.add("tagrow");
    host.innerHTML = `<span class="tagrow-lab" title="Tags" aria-hidden="true">${ICON.hash}</span>`
      + mine.map(t => `<span class="tgchip mine"><a href="${href("tags", t)}">#${esc(t)}</a><button type="button" class="tgx" data-x="${esc(t)}" aria-label="Remove tag ${esc(t)}" title="Remove tag">${ICON.close}</button></span>`).join("")
      + others.map(t => `<a class="tgchip soft" href="${href("tags", t)}">#${esc(t)}</a>`).join("")
      + (!mine.length && !others.length ? `<span class="small tagrow-empty">No tags yet</span>` : "")
      + `<button type="button" class="tgchip add" data-add aria-label="Edit tags" title="Edit tags">${ICON.plus}<span>${mine.length ? "Edit" : "Tag"}</span></button>`;
    host.querySelector("[data-add]").onclick = e => openTagEditor(e.currentTarget, kind, item, draw);
    host.querySelectorAll(".tgx").forEach(b => b.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      setUserTags(key, userTags(key).filter(t => t !== b.dataset.x));
      toast("Tag removed");
      draw();
    });
  };
  const onT = e => { if (!e.detail || !e.detail.key || e.detail.key === key || e.detail.key === "*") draw(); };
  window.addEventListener("tagschange", onT);
  draw();
  return draw;
}

export function openTagEditor(anchor, kind, item, onDone) {
  if (document.querySelector(".tagpop")) { document.querySelector(".tagpop").remove(); return; }
  const key = keyOf(kind, item);
  const vocabList = [];
  const tagSet = new Set();
  const pop = document.createElement("div");
  pop.className = "pop tagpop";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Edit tags");
  pop.innerHTML = `<div class="pophead"><b>${ICON.tag} Tags</b><button type="button" class="icobtn sm" data-close aria-label="Close">${ICON.close}</button></div>
    <div class="tfield" data-tfield>
      <span class="tpills" data-pills></span>
      <input class="tinput" type="text" placeholder="Add a tag…" autocomplete="off" spellcheck="false" aria-label="Add a tag">
      <div class="tsugs" data-sug hidden></div>
    </div>
    <div class="popfoot"><span class="small" data-count></span><span class="grow"></span><button type="button" class="btn sm gold" data-done>Done</button></div>`;
  const layers = document.getElementById("layers") || document.body;
  layers.appendChild(pop);
  pop.style.position = "fixed"; pop.style.visibility = "hidden"; pop.style.left = "0px"; pop.style.top = "0px";
  const countEl = pop.querySelector("[data-count]");
  const paintCount = () => { const n = userTags(key).length; countEl.textContent = n ? `${n} personal tag${n === 1 ? "" : "s"}` : "No personal tags yet"; };
  let field = null;
  const apply = () => {
    setUserTags(key, field.list().filter(t => t.type === "tag").map(t => t.value));
    paintCount();
    if (onDone) onDone();
  };
  field = attachTokenField(pop.querySelector("[data-tfield]"), {
    tokens: userTags(key).map(v => ({ type: "tag", value: v })), tagSet, placeholder: "Add a tag…",
    forceTags: true, suggest: q => suggestFrom(vocabList, q), onChange: apply, onEnter: () => { field.input.value = ""; },
  });
  vocabulary(kind).then(list => { for (const v of list) { vocabList.push(v); tagSet.add(v.tag); } }).catch(() => {});
  paintCount();
  // closing always keeps what is still sitting in the box (typing a word then clicking Done / outside must not lose it)
  const close = () => {
    const hadFocus = pop.contains(document.activeElement);
    try { field.commit(); } catch (e) { /* noop */ }
    try { pop.remove(); } catch (e) { /* noop */ }
    document.removeEventListener("pointerdown", onDoc, true); document.removeEventListener("keydown", onKey, true);
    if (onDone) onDone();
    if (hadFocus) {
      // the row that opened the editor may have re-rendered — find its Edit button again
      const back = anchor && anchor.isConnected ? anchor : document.querySelector(".tagrow [data-add], #bookGroups [data-tags], #tlTags [data-add]");
      if (back) { try { back.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
    }
  };
  // Tab stays inside the popover: field → suggestions → remove buttons → Done → Close
  pop.addEventListener("keydown", e => {
    if (e.key !== "Tab") return;
    const f = [...pop.querySelectorAll('button:not([disabled]),input:not([disabled]),a[href]')].filter(el => el.getClientRects().length && !el.hidden);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (!pop.contains(cur)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
    if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  });
  const onDoc = e => { if (!pop.contains(e.target) && e.target !== anchor) close(); };
  const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } };
  pop.querySelector("[data-close]").onclick = close;
  pop.querySelector("[data-done]").onclick = close;
  setTimeout(() => { document.addEventListener("pointerdown", onDoc, true); document.addEventListener("keydown", onKey, true); }, 0);
  // place under the anchor, flipping above when there is no room
  const r = anchor.getBoundingClientRect();
  const w = Math.min(360, innerWidth - 16), h = pop.offsetHeight;
  let left = clamp(r.left, 8, Math.max(8, innerWidth - w - 8));
  let top = r.bottom + 8;
  if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 8);
  pop.style.width = w + "px"; pop.style.left = left + "px"; pop.style.top = top + "px"; pop.style.visibility = "";
  setTimeout(() => field.focus(), 20);
}
