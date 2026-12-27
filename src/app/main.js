/* main.js — boots the app: hidden navigation, router, header controls, command palette. */
import { $, $$, esc, lib, cfg, initials, initTheme, toggleTheme, startRouter, route, navigate, href, scrollTop, debounce, fold, searchIndex, placesData } from "./core.js";
import { ICON, openLayer, closeTopLayer, emptyBox, initFx } from "./ui.js";
import { initAccount, account, onAccount } from "./account.js";
import { initMedia } from "./media.js";
import { openSettings } from "./settings.js";
import { initAudio, toggleMusic, toggleSfx, getAudioConfig, nowPlaying } from "./audio.js";
import { initArt } from "./art.js";
import { homeView, booksView, bookView } from "./views/library.js";
import { tvView, seasonView, episodeView } from "./views/tv.js";
import { charactersView, characterView, tvCharacterView, housesView, houseView, placesView } from "./views/ref.js";
import { readerView } from "./views/reader.js";
import { fanficsView } from "./views/fanfics.js";
import { storyView } from "./views/story.js";
import { networkView } from "./views/network.js";
import { cloudLibraryView } from "./views/cloud-library.js";
import { askView } from "./views/ai.js";
import { sourcesView } from "./views/sources.js";
import { tagsView } from "./views/tags.js";
import { attachTokenField, vocabulary, tokensFromQuery, filterState, matchItem, tagsOf, suggestFrom, allEpisodes } from "./tags.js";
import { listBooks } from "./books-store.js";
import { initKeys, keyboardMode } from "./keys.js";
import { SECTIONS, openSections, initHiddenNav } from "./nav.js";
import { initCloudVault, initVaultListeners } from "./cloud-vault.js";
import { schedulePrune } from "./cloud.js";

/* ---------- top-bar controls ---------- */
function paintAcctBtn() {
  const b = $("#acctBtn");
  if (!b) return;
  const a = account();
  if (a) {
    b.innerHTML = a.avatar
      ? `<img src="${esc(a.avatar)}" alt="">`
      : `<span class="ainit">${esc(initials(a.displayName || a.username))}</span>`;
    b.classList.add("hasacct");
    const label = `Profile — ${a.displayName || a.username}`;
    b.title = label; b.setAttribute("aria-label", "Open profile and settings");
  } else {
    b.innerHTML = ICON.settings;
    b.classList.remove("hasacct");
    b.title = "Settings"; b.setAttribute("aria-label", "Open settings");
  }
  b.onclick = () => openSettings(a ? "profile" : "settings");
}

/* top-bar music note + speaker: quick toggles for the soundtrack (full controls live in Settings → Preferences) */
function paintAudioBtns() {
  const c = getAudioConfig();
  const mb = $("#musicBtn"), sb = $("#soundBtn");
  if (mb) {
    const on = c.musicOn;
    mb.innerHTML = on ? ICON.music : ICON.musicOff;
    mb.classList.toggle("on", on);
    mb.setAttribute("aria-pressed", String(on));
    const np = nowPlaying();
    const track = np.title ? ` — ${np.title}` : "";
    const t = !on ? "Music off — click to play" : np.playing ? `Music on${track}` : `Music on${track} — click to start`;
    mb.title = t; mb.setAttribute("aria-label", t);
  }
  if (sb) {
    sb.innerHTML = c.sfxOn ? ICON.volume : ICON.volumeOff;
    sb.classList.toggle("on", c.sfxOn);
    sb.classList.toggle("muted", !c.sfxOn);
    sb.setAttribute("aria-pressed", String(c.sfxOn));
    const t = c.sfxOn ? "Interface sounds on" : "Interface sounds off";
    sb.title = t; sb.setAttribute("aria-label", t);
  }
}

/* ---------- router ---------- */
const view = () => document.getElementById("view");
let token = 0;

const ROUTES = [
  { segs: [], fn: homeView, title: "" },
  { segs: ["books"], fn: booksView, title: "Books" },
  { segs: ["books", "*"], fn: bookView, title: "Book" },
  { segs: ["tv"], fn: tvView, title: "TV" },
  { segs: ["tv", "*"], fn: seasonView, title: "Season" },
  { segs: ["tv", "*", "*"], fn: episodeView, title: "Episode" },
  { segs: ["characters"], fn: charactersView, title: "Characters" },
  { segs: ["characters", "tv", "*"], fn: tvCharacterView, title: "Cast" },
  { segs: ["characters", "*"], fn: characterView, title: "Character" },
  { segs: ["houses"], fn: housesView, title: "Houses" },
  { segs: ["houses", "*"], fn: houseView, title: "House" },
  { segs: ["places"], fn: placesView, title: "Places" },
  { segs: ["tags"], fn: tagsView, title: "Tags" },
  { segs: ["tags", "*"], fn: tagsView, title: "Tags" },
  { segs: ["fanfics"], fn: fanficsView, title: "Fanfictions" },
  { segs: ["fanfics", "*", "*"], fn: storyView, title: "Story workshop" },
  { segs: ["fanfics", "*"], fn: storyView, title: "Story workshop" },
  { segs: ["network"], fn: networkView, title: "Network" },
  { segs: ["network", "*"], fn: networkView, title: "Network" },
  { segs: ["library"], fn: cloudLibraryView, title: "My library" },
  { segs: ["read"], fn: async () => { navigate(href("books"), { replace: true }); }, title: "Books" },   // the shelf became Books
  { segs: ["read", "*", "*"], fn: readerView, title: "Reading" },
  { segs: ["read", "*"], fn: readerView, title: "Reading" },
  { segs: ["ask"], fn: askView, title: "Assistant" },
  { segs: ["sources"], fn: sourcesView, title: "Sources" },
];
function matchRoute(segs) {
  for (const r of ROUTES) {
    if (r.segs.length !== segs.length) continue;
    if (r.segs.every((s, i) => s === "*" || s === segs[i])) return r;
  }
  return null;
}

let lastSeg = null;
async function handleRoute() {
  const my = ++token;
  const segs = route.segs;
  const r = matchRoute(segs);
  // the top-bar tag button (there is no nav chrome to highlight: the section list reads the route when it opens)
  const tbtn = $("#tagsBtn");
  if (tbtn) {
    const on = segs[0] === "tags";
    tbtn.classList.toggle("on", on);
    tbtn.setAttribute("aria-pressed", String(on));
  }
  $("#backBtn").hidden = segs.length === 0;
  const host = view();
  if (segs[0] !== lastSeg) scrollTop();
  lastSeg = segs[0];
  document.title = (r && r.title ? r.title + " · " : "") + "Ice & Fire Library";
  const rb = document.getElementById("routebar");
  if (rb) { rb.classList.remove("done"); rb.classList.add("on"); }
  const finish = () => { if (rb) { rb.classList.remove("on"); rb.classList.add("done"); setTimeout(() => rb.classList.remove("done"), 420); } };
  if (!r) { host.innerHTML = emptyBox("That page doesn't exist.", `<a class="btn ghost" href="#/">Go home</a>`); finish(); return; }
  // each render gets its own panel: a slow route can never write into a newer view
  const panel = document.createElement("div");
  panel.innerHTML = `<p class="loading"><span class="spinner"></span>Loading…</p>`;
  host.replaceChildren(panel);
  try {
    await r.fn(panel, segs);
    if (my === token) {
      // the immersive reader is a position:fixed overlay: an opacity animation on the panel would trap it in a
      // stacking context underneath the sticky header, so that one view skips the panel fade
      if (!panel.querySelector(".rdr")) { panel.classList.remove("fadein"); void panel.offsetWidth; panel.classList.add("fadein"); }
      // keyboard travel lands at the top of the new page instead of leaving focus on the link that got us here
      if (keyboardMode()) { const h = panel.querySelector("h1"); if (h) { h.setAttribute("tabindex", "-1"); try { h.focus({ preventScroll: true }); } catch (e) { /* noop */ } } }
    }
  } catch (e) {
    console.error(e);
    if (my === token) panel.innerHTML = `<div class="errorbox" role="alert"><p><b>Something went wrong rendering this page.</b><br>${esc(e && e.message || e)}</p><button class="btn sm ghost" onclick="location.reload()">Reload</button></p></div>`;
  }
  if (my === token) finish();
}

/* ---------- command palette: a token box over everything ---------- */
let palIdx = null;
async function openPalette() {
  if (document.querySelector(".palette")) return;
  const html = `<div class="palette" role="dialog" aria-modal="true" aria-label="Search the library">
    <div class="tfield pal" data-tfield>
      <span class="tfi">${ICON.search}</span>
      <span class="tpills" data-pills></span>
      <input class="tinput" id="palQ" type="text" placeholder="Search everything — #tag or a word…" autocomplete="off" spellcheck="false" aria-label="Search query">
      <div class="tsugs" data-sug hidden></div>
    </div>
    <div class="results" id="palRes"><p class="loading" style="padding:14px"><span class="spinner"></span>Loading index…</p></div>
    <p class="small palfoot">↑↓ choose · ↵ open</p></div>`;
  openLayer(html, { className: "layer pallayer", onMount(layer) {
    const resEl = $("#palRes", layer);
    const vocabList = [], tagSet = new Set();
    let items = [], sel = 0, ready = false, cands = [];
    const field = attachTokenField(layer.querySelector("[data-tfield]"), {
      tokens: tokensFromQuery(new URLSearchParams("")), tagSet, commitOnBlur: false,
      placeholder: "Search everything — #tag or a word…",
      suggest: q => suggestFrom(vocabList, q),
      onChange: () => search(),
      onQuery: () => search(),
      onEnter: () => { if (items[sel]) go(sel); },
    });
    function draw() {
      if (!ready) return;
      if (!items.length) {
        resEl.innerHTML = `<p class="small" style="padding:14px;margin:0">No matches.${field.list().some(t => t.type === "tag") ? " Try removing a tag pill." : ""}</p>`;
        return;
      }
      resEl.innerHTML = items.map((it, i) => `<button class="res ${i === sel ? "sel" : ""}" data-i="${i}" type="button"><span class="kind">${esc(it.kind)}</span><span class="grow" style="min-width:0"><span class="t" style="display:block">${esc(it.label)}</span><span class="s" style="display:block">${esc(it.sub || "")}</span></span>${it.tags && it.tags.length ? `<span class="rtags res-tags">${it.tags.slice(0, 2).map(t => `<i>#${esc(t)}</i>`).join("")}</span>` : ""}</button>`).join("");
      $$(".res", resEl).forEach(b => {
        b.onclick = () => go(Number(b.dataset.i));
        b.onmouseenter = () => { sel = Number(b.dataset.i); $$(".res", resEl).forEach(x => x.classList.toggle("sel", Number(x.dataset.i) === sel)); };
      });
    }
    function go(i) {
      const it = items[i]; if (!it) return;
      closeTopLayer();
      if (it.action) { it.action(); return; }
      location.hash = it.href;
    }
    function quick() {
      return [
        { kind: "Open", label: "Settings & preferences", sub: "", action: () => openSettings() },
        { kind: "Open", label: "Browse all tags", sub: "Books · fandoms · episodes · characters · houses · places", href: href("tags") },
        { kind: "Toggle", label: "Switch light / dark theme", sub: "", action: toggleTheme },
        { kind: "Toggle", label: "Turn the music on / off", sub: "", action: () => { toggleMusic(); paintAudioBtns(); } },
        { kind: "Toggle", label: "Turn interface sounds on / off", sub: "", action: () => { toggleSfx(); paintAudioBtns(); } },
        ...SECTIONS.slice(1).map(([seg, label]) => ({ kind: "Go to", label, sub: "", href: href(seg) })),
      ];
    }
    function search() {
      if (!ready) return;
      const st = filterState(field.list(), field.tail());
      if (!st.tags.length && !st.texts.length) items = quick();
      else {
        const hits = cands.filter(c => matchItem(st, c.tags, c.hay));
        // relevance: what you typed in the name first, then a natural order of kinds
        const kindRank = { Book: 0, Readable: 1, Write: 2, House: 3, Character: 4, Episode: 5, Chapter: 6, Place: 7, Cast: 8 };
        const q0 = st.texts[0] || "";
        const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const wordRe = st.texts.map(t => new RegExp("(^|[^\\p{L}\\p{N}])" + escRe(t), "u"));
        const score = it => {
          const l = fold(it.label || "");
          if (!st.texts.length) return 0;
          if (l === q0) return 0;
          if (l.startsWith(q0)) return 1;
          if (st.texts.every((t, i) => wordRe[i].test(l))) return 2;   // whole word in the name — "stark" finds House Stark / Arya Stark, not Greystark
          if (st.texts.every(t => l.includes(t))) return 3;
          return 4;
        };
        hits.sort((a, b) => score(a) - score(b) || (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9));
        const seen = new Set();
        items = hits.filter(it => { const k = it.kind + "|" + it.label; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 80);
        if (st.texts.length) items.push({ kind: "Ask", label: `Ask the assistant: “${st.texts.join(" ")}”`, sub: "", href: href("ask") + "?q=" + encodeURIComponent(st.texts.join(" ")) });
        if (!st.tags.length) items.push({ kind: "Tags", label: "Open the tag browser", sub: "", href: href("tags") });
      }
      sel = 0;
      draw();
    }
    field.input.addEventListener("keydown", e => {
      if (!ready || (field.sugOpen && field.sugOpen())) return;
      if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(sel + 1, items.length - 1); draw(); const el = $$(".res", resEl)[sel]; el && el.scrollIntoView({ block: "nearest" }); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); const el = $$(".res", resEl)[sel]; el && el.scrollIntoView({ block: "nearest" }); }
    });
    Promise.all([
      lib(), searchIndex().catch(() => null), allEpisodes().catch(() => []),
      listBooks().catch(() => []), placesData().catch(() => null), vocabulary("all").catch(() => []),
    ]).then(([L, ix, eps, shelf, pd, voc]) => {
      palIdx = ix || { chapters: [], chars: [], houses: [], episodes: [], tvchars: [], places: [] };
      for (const v of voc || []) { vocabList.push(v); tagSet.add(v.tag); }
      cands = [];
      for (const b of [...L.asoiaf.mainSeries, ...L.asoiaf.prequels, ...L.asoiaf.companions]) {
        const label = (b.volume ? "Vol " + b.volume + " — " : "") + b.title;
        cands.push({ kind: "Book", label, sub: b.chapters + " chapters", href: href("books", b.folder), tags: tagsOf("book", b), hay: label + " book asoiaf" });
      }
      for (const b of shelf) {
        cands.push({ kind: "Readable", label: b.title, sub: (b.builtIn ? "" : (b.kind === "fanfic" ? "fanfic · " : "imported · ")) + (b.author ? b.author + " · " : "") + b.chapters + " chapters", href: href("read", b.id, b.lastChapter || 0), tags: tagsOf("ebook", b), hay: b.title + " " + (b.author || "") + " " + (b.builtIn ? "asoiaf available" : (b.kind === "fanfic" ? "fanfic " + (b.fandom || "") + " " + (b.tags || []).join(" ") : "available imported")) });
        // your own stories also open straight in the writing workspace (chapters, outline, bible, goals)
        if (b.kind === "fanfic") cands.push({ kind: "Write", label: b.title, sub: ["workspace", b.status || "draft", (b.author ? b.author + " · " : "") + (b.chapterWords || b.words || 0).toLocaleString("en-US") + " words"].join(" · "), href: href("fanfics", b.id), tags: tagsOf("ebook", b), hay: b.title + " " + (b.author || "") + " write workspace edit outline bible chapters fanfic" });
      }
      for (const e of eps) cands.push({ kind: "Episode", label: e.title, sub: [e.code, e.airDate].filter(Boolean).join(" · "), href: href("tv", e.season, e.episode), tags: tagsOf("episode", e), hay: [e.title, e.code, e.directedBy, e.writtenBy, (e.sceneCharacters || []).join(" "), e.description].join(" ") });
      for (const c of palIdx.tvchars || []) cands.push({ kind: "Cast", label: c.n, sub: [c.actor && "played by " + c.actor, c.f].filter(Boolean).join(" · "), href: href("characters", "tv", palIdx.tvchars.indexOf(c)), tags: [], hay: [c.n, c.actor, c.f, c.t].join(" ") });
      for (const c of palIdx.chars || []) cands.push({ kind: "Character", label: c.n, sub: [(c.a || []).slice(0, 2).join(", "), c.c, (c.h || [])[0]].filter(Boolean).join(" · "), href: href("characters", c.i), tags: tagsOf("character", c), hay: [c.n, (c.a || []).join(" "), c.c, (c.h || []).join(" ")].join(" ") });
      for (const h of palIdx.houses || []) cands.push({ kind: "House", label: h.n, sub: [h.r, (h.s || [])[0]].filter(Boolean).join(" · "), href: href("houses", h.i), tags: tagsOf("house", h), hay: [h.n, h.w || "", h.r || "", (h.s || []).join(" ")].join(" ") });
      for (const c of palIdx.chapters || []) cands.push({ kind: "Chapter", label: c.t, sub: `${c.bn}${c.p ? " · " + c.p : ""}`, href: href("books", c.b), tags: [], hay: [c.t, c.p || "", c.bn || ""].join(" ") });
      for (const s of (pd && pd.bookSeats) || []) cands.push({ kind: "Place", label: s.place, sub: [s.region, (s.houses || [])[0]].filter(Boolean).join(" · "), href: href("places"), tags: tagsOf("place", s), hay: [s.place, s.region, (s.houses || []).join(" ")].join(" ") });
      ready = true;
      search();
    }).catch(() => { ready = true; resEl.innerHTML = `<p class="small" style="padding:14px;margin:0">Couldn't load the search index. Reload to try again.</p>`; });
  } });
}

/* ---------- boot ---------- */
(async function boot() {
  initTheme();
  initAudio();
  initFx();
  try {
    await lib();
  } catch (e) {
    $("#boot").innerHTML = `<div class="errorbox" role="alert" style="max-width:420px"><p><b>Couldn't load the library index.</b><br>${esc(e.message || e)}</p><button class="btn ghost" onclick="location.reload()">Retry</button></div>`;
    return;
  }
  try { await initArt(); } catch (e) { console.warn("Art index unavailable:", e); }
  try { await initAccount(); } catch (e) { console.warn("Account storage unavailable:", e); }
  initVaultListeners();
  try { await initCloudVault(); } catch (e) { console.warn("Cloud vault unavailable:", e); }
  await initMedia();
  paintAcctBtn();
  onAccount(paintAcctBtn);
  if (cfg.get("railCollapsed", undefined) !== undefined) cfg.set("railCollapsed", undefined);   // nav chrome is hidden — drop the old flag
  $("#searchBtn").innerHTML = `${ICON.search}<span class="k">Search the library</span>`;
  $("#searchBtn").setAttribute("aria-keyshortcuts", "Control+K Meta+K");
  $("#themeBtn").onclick = toggleTheme;
  paintAudioBtns();
  $("#musicBtn").onclick = () => { toggleMusic(); paintAudioBtns(); };
  $("#soundBtn").onclick = () => { toggleSfx(); paintAudioBtns(); };
  addEventListener("audiochange", paintAudioBtns);
  // the speaker button pulses with every interface sound, so the sound channel is visibly alive
  addEventListener("sfxplay", () => {
    const sb = $("#soundBtn"); if (!sb) return;
    sb.classList.remove("ping"); void sb.offsetWidth; sb.classList.add("ping");
    clearTimeout(paintAudioBtns._ping);
    paintAudioBtns._ping = setTimeout(() => sb.classList.remove("ping"), 320);
  });
  $("#searchBtn").onclick = openPalette;
  const tbtn = $("#tagsBtn");
  if (tbtn) {
    tbtn.innerHTML = ICON.hash;
    tbtn.onclick = () => navigate(href("tags"));
  }
  $("#backBtn").innerHTML = ICON.back;
  const goBack = () => history.length > 1 ? history.back() : navigate("#/");
  $("#backBtn").onclick = goBack;
  addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); } });
  initHiddenNav({ back: goBack });
  initKeys({
    go: seg => navigate(seg),
    palette: openPalette,
    filter: () => {
      const inp = $("#view .tfield .tinput");
      if (!inp) return false;
      inp.focus();
      try { inp.select(); } catch (e) { /* noop */ }
      return true;
    },
    // ← outside the reader opens the hidden section list (focus lands on the current section's link)
    nav: () => openSections(),
  });
  $("#shell").hidden = false;
  const b = $("#boot"); if (b) b.remove();
  startRouter(handleRoute);
  addEventListener("hashchange", () => schedulePrune());
})();
